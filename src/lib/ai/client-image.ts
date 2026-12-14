"use client";

// Client-side image compressor for 4G mobile networks & Gemini Vision token efficiency:
// Resizes longest edge to <= 1024px and encodes as JPEG quality 0.8.

export interface CompressedImageResult {
  file: File;
  base64Data: string; // raw base64 without data: prefix
  mimeType: "image/jpeg";
  width: number;
  height: number;
  originalBytes: number;
  compressedBytes: number;
}

export async function compressImageForAi(
  file: File,
  maxDimension = 1024,
  quality = 0.8
): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Không thể đọc tệp ảnh chụp."));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width || 1024;
    const srcH = img.naturalHeight || img.height || 1024;
    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Trình duyệt không hỗ trợ xử lý ảnh Canvas.");
    }

    // Fill white background so transparent PNGs convert cleanly to JPEG
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, dstW, dstH);
    ctx.drawImage(img, 0, 0, dstW, dstH);

    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const base64Data = dataUrl.replace(/^data:image\/jpeg;base64,/, "");

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Không thể nén ảnh JPEG."))),
        "image/jpeg",
        quality
      );
    });

    const baseName = file.name.replace(/\.[^.]+$/, "") || "pod-photo";
    const compressedFile = new File([blob], `${baseName}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });

    return {
      file: compressedFile,
      base64Data,
      mimeType: "image/jpeg",
      width: dstW,
      height: dstH,
      originalBytes: file.size,
      compressedBytes: compressedFile.size,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
