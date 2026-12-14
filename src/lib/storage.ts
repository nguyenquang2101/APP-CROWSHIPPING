import crypto from "crypto";
import fs from "fs/promises";
import path from "path";

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];
export type UploadCategory =
  | "seal-photos"
  | "student-cards"
  | "checkpoints"
  | "invoices"
  | "disputes";

const MIME_TO_EXT: Record<AllowedImageMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export interface UploadResult {
  url: string;
  key: string;
  mimeType: AllowedImageMime;
  sizeBytes: number;
  provider: "local" | "cloud";
}

export interface StorageProvider {
  readonly name: "local" | "cloud";
  save(params: { buffer: Buffer; key: string; mimeType: AllowedImageMime }): Promise<UploadResult>;
}

export class StorageValidationError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "StorageValidationError";
    this.statusCode = statusCode;
  }
}

export const LOCAL_UPLOAD_ROOT = path.join(process.cwd(), "storage", "uploads");

/**
 * Local filesystem provider for development & single-node staging.
 * Files are saved outside public/ and streamed safely through GET /api/uploads/[...segments].
 * At cloud deployment time, swap getStorageProvider() to an S3/R2/Supabase Storage implementation
 * without modifying any UI component or business API.
 */
class LocalStorageProvider implements StorageProvider {
  readonly name = "local" as const;

  async save(params: {
    buffer: Buffer;
    key: string;
    mimeType: AllowedImageMime;
  }): Promise<UploadResult> {
    const absoluteTarget = path.resolve(LOCAL_UPLOAD_ROOT, params.key);
    const normalizedRoot = path.resolve(LOCAL_UPLOAD_ROOT) + path.sep;
    if (!absoluteTarget.startsWith(normalizedRoot)) {
      throw new StorageValidationError("Đường dẫn lưu trữ không hợp lệ", 400);
    }

    await fs.mkdir(path.dirname(absoluteTarget), { recursive: true });
    await fs.writeFile(absoluteTarget, params.buffer);

    return {
      url: `/api/uploads/${params.key.replace(/\\/g, "/")}`,
      key: params.key.replace(/\\/g, "/"),
      mimeType: params.mimeType,
      sizeBytes: params.buffer.byteLength,
      provider: "local",
    };
  }
}

let activeProvider: StorageProvider | null = null;

export function getStorageProvider(): StorageProvider {
  if (!activeProvider) {
    // Future deployment switch: if (process.env.STORAGE_PROVIDER === "supabase" | "s3") ...
    activeProvider = new LocalStorageProvider();
  }
  return activeProvider;
}

function matchesImageMagicBytes(buf: Buffer, mimeType: AllowedImageMime): boolean {
  if (buf.byteLength < 12) return false;
  if (mimeType === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === "image/webp") {
    return buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
  }
  return false;
}

export function ownerTag(owner: string) {
  return crypto.createHash("sha256").update(owner).digest("hex").slice(0, 24);
}

export async function uploadImage(
  file: File,
  category: UploadCategory = "seal-photos",
  owner?: string,
): Promise<UploadResult> {
  if (!file || typeof file.arrayBuffer !== "function") {
    throw new StorageValidationError("Không tìm thấy tệp ảnh tải lên");
  }

  if (file.size === 0) {
    throw new StorageValidationError("Tệp ảnh trống, vui lòng chọn ảnh hợp lệ");
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new StorageValidationError(
      `Dung lượng ảnh vượt quá giới hạn tối đa 5 MB (ảnh hiện tại: ${(file.size / (1024 * 1024)).toFixed(2)} MB).`,
    );
  }

  const mimeType = file.type as AllowedImageMime;
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(mimeType)) {
    throw new StorageValidationError(
      "Định dạng ảnh không hợp lệ. Chỉ chấp nhận JPEG (.jpg), PNG (.png) hoặc WebP (.webp).",
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.byteLength > MAX_IMAGE_SIZE_BYTES) {
    throw new StorageValidationError("Dung lượng ảnh vượt quá giới hạn tối đa 5 MB.");
  }

  if (!matchesImageMagicBytes(buffer, mimeType)) {
    throw new StorageValidationError("Nội dung tệp không khớp định dạng ảnh JPEG/PNG/WebP hợp lệ.");
  }

  const ext = MIME_TO_EXT[mimeType];
  const filename = `${owner ? ownerTag(owner) + "-" : ""}${Date.now()}-${crypto.randomUUID()}.${ext}`;
  const key = `${category}/${filename}`;

  const provider = getStorageProvider();
  return provider.save({ buffer, key, mimeType });
}
