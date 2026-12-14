import { aiFallbackReason } from "@/lib/ai/gemini";
import { prisma } from "@/lib/prisma";
import { ownerTag } from "@/lib/storage";
import { NextResponse } from "next/server";
import { z } from "zod";
import { HumanMessage } from "@langchain/core/messages";
import { requireRole } from "@/lib/auth";
import { checkUploadRateLimit } from "@/lib/rate-limit";
import {
  GEMINI_REASONING_MODEL,
  getGeminiReasoning,
  isGeminiConfigured,
  logAiAudit,
  withAiTimeout,
} from "@/lib/ai/gemini";
import { resolveImageForGeminiVision } from "@/lib/ai/image-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const inspectRequestSchema = z.object({
  stage: z.enum(["MERCHANT_DEPOSIT", "STUDENT_PICKUP", "STUDENT_DROPOFF"]),
  imageBase64: z.string().optional(),
  mimeType: z.string().optional(),
  photoUrl: z.string().optional(),
  orderId: z.string().optional(),
});

// Gemini-compatible structured output schema (no .positive(), no z.tuple())
const PodInspectionSchema = z.object({
  isBlurry: z
    .boolean()
    .describe("True nếu ảnh bị mờ nhòe, quá tối, mất nét hoặc không thấy rõ kiện hàng"),
  sealVisible: z
    .boolean()
    .describe("True nếu nhìn thấy rõ tem niêm phong / mã QR / băng keo niêm phong trên hộp"),
  condition: z
    .enum(["INTACT", "MINOR_DENT", "WET", "SEAL_BROKEN"])
    .describe("Tình trạng ngoại quan của kiện hàng trong ảnh"),
  confidence: z.number().min(0).max(1).describe("Độ tự tin nhận diện trong khoảng từ 0 đến 1"),
  shortAdvice: z.string().describe("Lời khuyên thực tế bằng tiếng Việt ngắn gọn, tối đa 25 từ"),
});

const STAGE_CONTEXT: Record<string, string> = {
  MERCHANT_DEPOSIT:
    "Mốc 1 (Nhà bán hàng nạp kiện hàng & tem VOID vào ngăn tủ đi). Cần hộp cứng rõ nét, thấy tem QR niêm phong.",
  STUDENT_PICKUP:
    "Mốc 2 (Sinh viên kiểm tra vỏ hộp & tem VOID tại tủ đi trước khi nhận đi giao). Nếu thấy móp/ướt/rách tem phải cảnh báo ngay để sinh viên từ chối miễn phí.",
  STUDENT_DROPOFF:
    "Mốc 3 (Sinh viên chụp ảnh bàn giao kiện hàng vào tủ đích). Cần thấy hộp nguyên vẹn nằm trong tủ/quầy để khóa bằng chứng hoàn tất.",
};

export async function POST(request: Request) {
  const { user, error } = await requireRole(["MERCHANT", "STUDENT", "ADMIN"]);
  if (error) return error;

  const rl = checkUploadRateLimit("ai-vision-pod", user.id, 30);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Bạn đang kiểm định ảnh quá nhanh. Vui lòng thử lại sau ít phút." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }

  const startedAt = Date.now();

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = inspectRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Thiếu thông tin ảnh kiểm định POD." },
        { status: 400 },
      );
    }

    const { stage, imageBase64, mimeType, photoUrl, orderId } = parsed.data;
    if (user.role !== "ADMIN") {
      const local = photoUrl?.startsWith("/api/uploads/");
      const ownUpload =
        local &&
        photoUrl
          ?.split("/")
          .pop()
          ?.startsWith(ownerTag(user.id) + "-");
      if (orderId || (local && !ownUpload)) {
        const allowed =
          orderId &&
          (await prisma.order.findFirst({
            where: {
              id: orderId,
              ...(user.role === "MERCHANT"
                ? { merchantId: user.id }
                : { OR: [{ studentId: user.id }, { legs: { some: { studentId: user.id } } }] }),
              ...(local && !ownUpload
                ? {
                    AND: [
                      { OR: [{ sealPhotoUrl: photoUrl }, { checkpoints: { some: { photoUrl } } }] },
                    ],
                  }
                : {}),
            },
            select: { id: true },
          }));
        if (!allowed)
          return NextResponse.json({ error: "Bạn không thể xem ảnh này." }, { status: 403 });
      }
    }
    const resolvedImg = await resolveImageForGeminiVision({
      imageBase64,
      mimeType,
      photoUrl,
    });

    if (!resolvedImg) {
      await logAiAudit({
        feature: "POD_VISION",
        modelUsed: "fallback-no-image",
        actorId: user.id,
        targetId: orderId ?? null,
        outcome: "FALLBACK_UNSUPPORTED_IMAGE",
        latencyMs: Date.now() - startedAt,
      });

      return NextResponse.json({
        mode: "FALLBACK",
        stage,
        inspection: {
          isBlurry: false,
          sealVisible: true,
          condition: "INTACT",
          confidence: 0,
          shortAdvice:
            "Ảnh minh họa hoặc chưa đủ dữ liệu kiểm định tự động — hãy tự kiểm tra tem QR rõ nét và tiếp tục.",
        },
      });
    }

    if (!isGeminiConfigured()) {
      await logAiAudit({
        feature: "POD_VISION",
        modelUsed: "fallback-no-api-key",
        actorId: user.id,
        targetId: orderId ?? null,
        outcome: "FALLBACK_NO_API_KEY",
        latencyMs: Date.now() - startedAt,
      });

      return NextResponse.json({
        mode: "FALLBACK",
        stage,
        inspection: {
          isBlurry: false,
          sealVisible: true,
          condition: "INTACT",
          confidence: 0,
          shortAdvice:
            "Chưa bật Gemini Vision (GOOGLE_API_KEY) — hãy tự kiểm tra rõ hộp & tem QR trước khi xác nhận.",
        },
      });
    }

    const promptText = [
      "Bạn là hệ thống Vision AI kiểm định bằng chứng giao nhận (POD) 4 mốc của UniWay.",
      `Giai đoạn kiểm định: ${STAGE_CONTEXT[stage]}`,
      "Hãy quan sát thật kỹ ảnh chụp kiện hàng và đánh giá trung thực:",
      "1. isBlurry: ảnh có bị mờ/rung/quá tối khiến khó nhìn kiện hàng hoặc nhãn không?",
      "2. sealVisible: có nhìn thấy tem niêm phong / mã QR / mặt hộp rõ ràng không?",
      "3. condition: INTACT (nguyên vẹn), MINOR_DENT (móp nhẹ), WET (ẩm ướt/thấm nước), hoặc SEAL_BROKEN (rách tem/bung băng keo).",
      "4. shortAdvice: tối đa 25 từ tiếng Việt, dễ hiểu, không dùng thuật ngữ kỹ thuật.",
    ].join("\n");

    try {
      const visionModel = getGeminiReasoning().withStructuredOutput(PodInspectionSchema);
      const message = new HumanMessage({
        contentBlocks: [
          { type: "text", text: promptText },
          {
            type: "image",
            mimeType: resolvedImg.mimeType,
            data: resolvedImg.data,
          },
        ],
      });

      const inspection = await withAiTimeout(
        visionModel.invoke([message], { signal: AbortSignal.timeout(10_000) }),
        10_000,
      );

      await logAiAudit({
        feature: "POD_VISION",
        modelUsed: GEMINI_REASONING_MODEL,
        actorId: user.id,
        targetId: orderId ?? null,
        outcome: `${stage}:${inspection.condition}${inspection.isBlurry ? ":BLURRY" : ""}`,
        confidence: inspection.confidence,
        latencyMs: Date.now() - startedAt,
      });

      return NextResponse.json({
        mode: "GEMINI_VISION",
        modelUsed: GEMINI_REASONING_MODEL,
        stage,
        inspection,
      });
    } catch (aiErr) {
      console.warn("[ai/vision/inspect-pod] Gemini fallback triggered:", aiFallbackReason(aiErr));
      await logAiAudit({
        feature: "POD_VISION",
        modelUsed: GEMINI_REASONING_MODEL,
        actorId: user.id,
        targetId: orderId ?? null,
        outcome: "FALLBACK_ERROR_OR_TIMEOUT",
        latencyMs: Date.now() - startedAt,
      });

      return NextResponse.json({
        mode: "FALLBACK",
        stage,
        inspection: {
          isBlurry: false,
          sealVisible: true,
          condition: "INTACT",
          confidence: 0,
          shortAdvice:
            "Vision AI tạm quá thời gian phản hồi — bạn có thể tự kiểm tra tem QR rõ nét và tiếp tục bình thường.",
        },
      });
    }
  } catch (err) {
    console.error("POST /api/ai/vision/inspect-pod error:", err);
    return NextResponse.json(
      {
        mode: "FALLBACK",
        inspection: {
          isBlurry: false,
          sealVisible: true,
          condition: "INTACT",
          confidence: 0,
          shortAdvice: "Không thể kiểm định ảnh tự động lúc này — vẫn có thể tiếp tục bình thường.",
        },
      },
      { status: 200 },
    );
  }
}
