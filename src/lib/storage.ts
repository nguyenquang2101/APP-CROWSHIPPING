import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { get as getBlob, put as putBlob } from "@vercel/blob";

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
  read(key: string): Promise<Buffer | null>;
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

function normalizeKey(key: string): string {
  return key.replace(/\\/g, "/").replace(/^\/+/, "");
}

/**
 * Local filesystem provider for development & single-node staging.
 * Files are saved outside public/ and streamed safely through GET /api/uploads/[...segments].
 */
class LocalStorageProvider implements StorageProvider {
  readonly name = "local" as const;

  async save(params: {
    buffer: Buffer;
    key: string;
    mimeType: AllowedImageMime;
  }): Promise<UploadResult> {
    if (process.env.VERCEL === "1") {
      throw new StorageValidationError(
        "Chưa cấu hình Cloud Storage (Vercel Blob hoặc Supabase Storage) trên môi trường Vercel Production.",
        503,
      );
    }
    const cleanKey = normalizeKey(params.key);
    const absoluteTarget = path.resolve(LOCAL_UPLOAD_ROOT, cleanKey);
    const normalizedRoot = path.resolve(LOCAL_UPLOAD_ROOT) + path.sep;
    if (!absoluteTarget.startsWith(normalizedRoot)) {
      throw new StorageValidationError("Đường dẫn lưu trữ không hợp lệ", 400);
    }

    await fs.mkdir(path.dirname(absoluteTarget), { recursive: true });
    await fs.writeFile(absoluteTarget, params.buffer);

    return {
      url: `/api/uploads/${cleanKey}`,
      key: cleanKey,
      mimeType: params.mimeType,
      sizeBytes: params.buffer.byteLength,
      provider: "local",
    };
  }

  async read(key: string): Promise<Buffer | null> {
    const cleanKey = normalizeKey(key);
    const absoluteTarget = path.resolve(LOCAL_UPLOAD_ROOT, cleanKey);
    const normalizedRoot = path.resolve(LOCAL_UPLOAD_ROOT) + path.sep;
    if (!absoluteTarget.startsWith(normalizedRoot)) {
      return null;
    }
    try {
      return await fs.readFile(absoluteTarget);
    } catch {
      return null;
    }
  }
}

/**
 * Private Vercel Blob storage provider for Vercel serverless deployments.
 * All files remain private in the Blob store and are delivered exclusively through
 * our RBAC/IDOR-protected `/api/uploads/[...segments]` route.
 */
class VercelBlobStorageProvider implements StorageProvider {
  readonly name = "cloud" as const;

  async save(params: {
    buffer: Buffer;
    key: string;
    mimeType: AllowedImageMime;
  }): Promise<UploadResult> {
    const cleanKey = normalizeKey(params.key);
    await putBlob(cleanKey, params.buffer, {
      access: "private",
      contentType: params.mimeType,
      addRandomSuffix: false,
      allowOverwrite: true,
    });

    return {
      url: `/api/uploads/${cleanKey}`,
      key: cleanKey,
      mimeType: params.mimeType,
      sizeBytes: params.buffer.byteLength,
      provider: "cloud",
    };
  }

  async read(key: string): Promise<Buffer | null> {
    const cleanKey = normalizeKey(key);
    try {
      const result = await getBlob(cleanKey, { access: "private" });
      if (!result || result.statusCode !== 200 || !result.stream) {
        return null;
      }
      const ab = await new Response(result.stream).arrayBuffer();
      return Buffer.from(ab);
    } catch {
      return null;
    }
  }
}

/**
 * Private Supabase Storage provider via official REST API (zero extra SDK needed).
 */
class SupabaseStorageProvider implements StorageProvider {
  readonly name = "cloud" as const;
  private readonly baseUrl: string;
  private readonly serviceRoleKey: string;
  private readonly bucket: string;

  constructor(baseUrl: string, serviceRoleKey: string, bucket: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.serviceRoleKey = serviceRoleKey;
    this.bucket = bucket;
  }

  async save(params: {
    buffer: Buffer;
    key: string;
    mimeType: AllowedImageMime;
  }): Promise<UploadResult> {
    const cleanKey = normalizeKey(params.key);
    const endpoint = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${cleanKey
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.serviceRoleKey}`,
        apikey: this.serviceRoleKey,
        "Content-Type": params.mimeType,
        "x-upsert": "true",
      },
      body: new Uint8Array(params.buffer),
    });

    if (!res.ok) {
      throw new StorageValidationError("Không thể lưu ảnh lên Supabase Storage", 502);
    }

    return {
      url: `/api/uploads/${cleanKey}`,
      key: cleanKey,
      mimeType: params.mimeType,
      sizeBytes: params.buffer.byteLength,
      provider: "cloud",
    };
  }

  async read(key: string): Promise<Buffer | null> {
    const cleanKey = normalizeKey(key);
    const endpoint = `${this.baseUrl}/storage/v1/object/authenticated/${encodeURIComponent(this.bucket)}/${cleanKey
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;

    try {
      const res = await fetch(endpoint, {
        headers: {
          Authorization: `Bearer ${this.serviceRoleKey}`,
          apikey: this.serviceRoleKey,
        },
        cache: "no-store",
      });
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    } catch {
      return null;
    }
  }
}

let activeProvider: StorageProvider | null = null;

export function getStorageProvider(): StorageProvider {
  if (!activeProvider) {
    const mode = (process.env.STORAGE_PROVIDER || "").trim().toLowerCase();
    const hasVercelBlob = Boolean(
      process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.BLOB_STORE_ID?.trim(),
    );
    const supabaseUrl = process.env.SUPABASE_URL?.trim() || "";
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
    const supabaseBucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || "uniway-uploads";

    if (mode === "vercel-blob" || (!mode && hasVercelBlob)) {
      activeProvider = new VercelBlobStorageProvider();
    } else if (
      (mode === "supabase" || !mode) &&
      supabaseUrl.length > 0 &&
      supabaseServiceKey.length > 0
    ) {
      activeProvider = new SupabaseStorageProvider(supabaseUrl, supabaseServiceKey, supabaseBucket);
    } else {
      activeProvider = new LocalStorageProvider();
    }
  }
  return activeProvider;
}

export async function readUploadedImage(category: string, filename: string): Promise<Buffer | null> {
  if (
    !/^[a-z0-9-]+$/i.test(category) ||
    !/^[a-zA-Z0-9._-]+$/.test(filename) ||
    filename.includes("..")
  ) {
    return null;
  }
  const key = `${category}/${filename}`;
  const provider = getStorageProvider();
  const found = await provider.read(key);
  if (found) return found;

  // Graceful fallback to local disk if file was uploaded during local staging
  if (provider.name !== "local") {
    return new LocalStorageProvider().read(key);
  }
  return null;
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
