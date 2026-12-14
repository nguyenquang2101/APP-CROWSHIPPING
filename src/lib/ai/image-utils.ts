import fs from "fs/promises";
import path from "path";
import { LOCAL_UPLOAD_ROOT } from "@/lib/storage";

export interface LoadedBase64Image {
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  data: string; // raw base64 (no data: prefix)
  sourceKind: "DATA_URL" | "LOCAL_UPLOAD" | "DEMO_SVG";
}

const EXT_TO_MIME: Record<string, "image/jpeg" | "image/png" | "image/webp"> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const MAX_BASE64_BYTES = 4 * 1024 * 1024; // 4 MB raw decoded cap for fast Gemini Vision

/**
 * Safely resolves either a client-compressed base64 data URL or an internal
 * `/api/uploads/<category>/<filename>` path into `{ mimeType, data }` for Gemini Vision.
 * Strictly blocks path traversal and external arbitrary URL fetches (anti-SSRF).
 */
export async function resolveImageForGeminiVision(input: {
  imageBase64?: string | null;
  mimeType?: string | null;
  photoUrl?: string | null;
}): Promise<LoadedBase64Image | null> {
  // 1. Direct base64 payload (or data URL) from client compressor
  if (input.imageBase64 && input.imageBase64.trim().length > 32) {
    let raw = input.imageBase64.trim();
    let mime = (input.mimeType || "image/jpeg").toLowerCase();

    const dataUrlMatch = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
    if (dataUrlMatch) {
      mime = dataUrlMatch[1].toLowerCase();
      raw = dataUrlMatch[2];
    }

    if (mime === "image/jpg") mime = "image/jpeg";
    if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp") {
      return null;
    }

    const decodedSize = Math.floor((raw.length * 3) / 4);
    if (decodedSize <= 0 || decodedSize > MAX_BASE64_BYTES) {
      return null;
    }

    return {
      mimeType: mime,
      data: raw,
      sourceKind: "DATA_URL",
    };
  }

  // 2. Internal uploaded image stored safely under LOCAL_UPLOAD_ROOT
  const url = input.photoUrl?.trim() || "";
  if (url.startsWith("/api/uploads/")) {
    const cleanPath = url.split("?")[0].replace(/^\/api\/uploads\//, "");
    const parts = cleanPath.split("/");
    if (parts.length !== 2) return null;
    const [category, filename] = parts;
    if (
      !/^[a-z0-9-]+$/i.test(category) ||
      !/^[a-zA-Z0-9._-]+$/.test(filename) ||
      filename.includes("..")
    ) {
      return null;
    }

    const ext = path.extname(filename).toLowerCase();
    const mimeType = EXT_TO_MIME[ext];
    if (!mimeType) return null;

    const absoluteTarget = path.resolve(LOCAL_UPLOAD_ROOT, category, filename);
    const normalizedRoot = path.resolve(LOCAL_UPLOAD_ROOT) + path.sep;
    if (!absoluteTarget.startsWith(normalizedRoot)) return null;

    try {
      const buf = await fs.readFile(absoluteTarget);
      if (buf.byteLength === 0 || buf.byteLength > MAX_BASE64_BYTES) return null;
      return {
        mimeType,
        data: buf.toString("base64"),
        sourceKind: "LOCAL_UPLOAD",
      };
    } catch {
      return null;
    }
  }

  return null;
}
