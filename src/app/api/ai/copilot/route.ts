import { aiFallbackReason } from "@/lib/ai/gemini";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAgent, tool, piiMiddleware, modelCallLimitMiddleware } from "langchain";
import { HumanMessage, AIMessage } from "@langchain/core/messages";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { checkUploadRateLimit, getClientIp } from "@/lib/rate-limit";
import { ORDER_STATUS_LABELS } from "@/lib/hanoi-constants";
import { getProviderMeta } from "@/lib/lockers/types";
import {
  GEMINI_FAST_MODEL,
  AI_DEFAULT_TIMEOUT_MS,
  getGeminiFast,
  isGeminiConfigured,
  extractCleanAiText,
  withAiTimeout,
  logAiAudit,
} from "@/lib/ai/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Vietnamese mobile number & email detectors for strict PII redaction
const VN_PHONE_REGEX = /(?:(?:\+?84|0)(?:3|5|7|8|9)(?:[\s.-]?\d){8})/g;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

function redactPiiText(input: string): { text: string; redactedCount: number } {
  let count = 0;
  let out = input.replace(EMAIL_REGEX, () => {
    count += 1;
    return "[ĐÃ ẨN EMAIL]";
  });
  out = out.replace(VN_PHONE_REGEX, () => {
    count += 1;
    return "[ĐÃ ẨN SĐT]";
  });
  return { text: out, redactedCount: count };
}

const CopilotRequestSchema = z.object({
  message: z.string().trim().min(1, "Vui lòng nhập câu hỏi.").max(800),
  roleContext: z.enum(["RECEIVER", "STUDENT"]),
  trackingCode: z.string().trim().max(48).optional(),
  trackToken: z.string().trim().max(96).optional(),
  orderId: z.string().trim().max(64).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(600),
      }),
    )
    .max(8)
    .optional(),
});

export interface SupportIssueDraft {
  issueTitle: string;
  suggestedCategory:
    | "LOCKER_FAULT"
    | "DAMAGED_SEAL"
    | "WEATHER_EMERGENCY"
    | "DELAY_TRANSIT"
    | "WET_BOX"
    | "INNER_DAMAGE";
  draftBody: string;
}

const SCOPED_ORDER_INCLUDE = {
  pickupLocker: {
    select: {
      code: true,
      name: true,
      shortName: true,
      address: true,
      provider: true,
      integrationMode: true,
      walkingHint: true,
      providerInstructions: true,
      operatingHours: true,
    },
  },
  dropoffLocker: {
    select: {
      code: true,
      name: true,
      shortName: true,
      address: true,
      provider: true,
      integrationMode: true,
      walkingHint: true,
      providerInstructions: true,
      operatingHours: true,
    },
  },
  trackingEvents: {
    orderBy: { createdAt: "desc" as const },
    take: 4,
    select: {
      eventCode: true,
      title: true,
      locationName: true,
      slotNumber: true,
      createdAt: true,
    },
  },
};

async function loadScopedOrder(params: {
  roleContext: "RECEIVER" | "STUDENT";
  studentUserId: string | null;
  trackingCode?: string;
  trackToken?: string;
  orderId?: string;
}) {
  if (params.roleContext === "STUDENT") {
    if (!params.studentUserId) return { order: null, verifiedReceiver: true };
    const studentOwnership = {
      OR: [
        { studentId: params.studentUserId },
        { legs: { some: { studentId: params.studentUserId } } },
      ],
    };

    if (params.orderId) {
      const order = await prisma.order.findFirst({
        where: { id: params.orderId, ...studentOwnership },
        include: SCOPED_ORDER_INCLUDE,
      });
      return { order, verifiedReceiver: true };
    }
    if (params.trackingCode) {
      const order = await prisma.order.findFirst({
        where: {
          trackingCode: params.trackingCode.toUpperCase(),
          ...studentOwnership,
        },
        include: SCOPED_ORDER_INCLUDE,
      });
      return { order, verifiedReceiver: true };
    }

    // Default to the student's current active delivery trip (MATCHED, not ACCEPTED!)
    const active = await prisma.order.findFirst({
      where: {
        ...studentOwnership,
        status: { in: ["MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"] },
      },
      orderBy: { updatedAt: "desc" },
      include: SCOPED_ORDER_INCLUDE,
    });
    if (active) return { order: active, verifiedReceiver: true };

    const latest = await prisma.order.findFirst({
      where: studentOwnership,
      orderBy: { updatedAt: "desc" },
      include: SCOPED_ORDER_INCLUDE,
    });
    return { order: latest, verifiedReceiver: true };
  }

  // RECEIVER scope: strictly limited to the exact single trackingCode / trackToken
  const rawToken = params.trackToken?.trim();
  const rawCode = params.trackingCode?.trim();
  if (!rawToken && !rawCode) return { order: null, verifiedReceiver: false };

  const orFilters: Array<Record<string, string>> = [];
  if (rawToken) {
    orFilters.push({ recipientPickupToken: rawToken });
    orFilters.push({ recipientPickupToken: rawToken.toLowerCase() });
    orFilters.push({ trackingCode: rawToken.toUpperCase() });
  }
  if (rawCode) {
    orFilters.push({ trackingCode: rawCode.toUpperCase() });
  }

  const order = await prisma.order.findFirst({
    where: { OR: orFilters },
    include: SCOPED_ORDER_INCLUDE,
  });
  const verifiedReceiver = Boolean(
    order &&
      rawToken &&
      (order.recipientPickupToken === rawToken ||
        order.recipientPickupToken.toLowerCase() === rawToken.toLowerCase()),
  );
  return { order, verifiedReceiver };
}

type ScopedOrder = NonNullable<Awaited<ReturnType<typeof loadScopedOrder>>["order"]>;

function formatViDateTime(d: Date | null | undefined): string | null {
  if (!d) return null;
  return d.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  });
}

function buildTrackingSnapshot(order: ScopedOrder | null, verified = true) {
  if (!order) {
    return {
      found: false,
      note: "Chưa xác định được mã đơn hàng trong phiên hiện tại.",
    };
  }
  const statusInfo = ORDER_STATUS_LABELS[order.status] ?? { label: order.status };
  const collected = Boolean(order.customerPickedUpAt) || order.status === "COMPLETED";

  return {
    found: true,
    trackingCode: order.trackingCode,
    itemTitle: order.itemTitle,
    weightKg: order.weightKg,
    status: order.status,
    statusLabel: statusInfo.label,
    recommendedLine: order.recommendedLine,
    currentLocationLabel: order.currentLocationLabel || `Tại ${order.pickupLocker.shortName}`,
    estimatedArrivalVi: verified ? formatViDateTime(order.estimatedArrivalAt) : null,
    customerCollected: collected,
    customerPickedUpAtVi: verified ? formatViDateTime(order.customerPickedUpAt) : null,
    pickedUpBy: verified
      ? order.pickedUpBy === "PROXY"
        ? "Người thân nhận hộ"
        : order.pickedUpBy === "RECEIVER"
          ? "Chính chủ người nhận"
          : null
      : null,
    pickupDeadlineVi: verified ? formatViDateTime(order.pickupDeadlineAt) : null,
    recentEvents: order.trackingEvents.slice(0, 3).map((ev) => ({
      title: verified ? ev.title : ev.title.replace(/\b\d{6}\b/g, "******"),
      locationName: ev.locationName,
      timeVi: formatViDateTime(ev.createdAt),
    })),
  };
}

function buildLockerGuideSnapshot(
  order: ScopedOrder | null,
  targetSide?: "PICKUP" | "DROPOFF",
  verified = true,
) {
  if (!order) {
    return {
      found: false,
      note: "Chưa có thông tin tủ giao nhận gắn với đơn hàng hiện tại.",
    };
  }
  const side: "PICKUP" | "DROPOFF" =
    targetSide ??
    (order.status === "MATCHED" || order.status === "DEPOSITED_ORIGIN" ? "PICKUP" : "DROPOFF");

  const locker = side === "PICKUP" ? order.pickupLocker : order.dropoffLocker;
  const providerMeta = getProviderMeta(locker.provider);
  const slotCode = verified
    ? side === "PICKUP"
      ? order.pickupSlotCode || order.externalPickupSlot || null
      : order.dropoffSlotCode || order.externalDropoffSlot || null
    : null;

  return {
    found: true,
    side: side === "PICKUP" ? "Tủ lấy hàng (điểm đi)" : "Tủ trả hàng (điểm đích)",
    lockerCode: locker.code,
    lockerName: locker.name,
    shortName: locker.shortName,
    address: locker.address,
    providerLabel: providerMeta.name,
    integrationMode: locker.integrationMode,
    walkingHint:
      locker.walkingHint || "Đi theo bảng chỉ dẫn lối ra chính của nhà ga / điểm dừng xe buýt.",
    providerInstructions:
      locker.providerInstructions ||
      "Mở trang đơn hàng trên điện thoại để lấy mã QR/OTP 6 số và quét tại màn hình Kiosk tủ.",
    operatingHours: locker.operatingHours,
    slotCode,
    securityNote:
      "Vì lý do bảo mật, Trợ lý AI không hiển thị mã OTP mở tủ. Vui lòng xem mã QR/OTP trực tiếp trên thẻ đơn hàng của bạn.",
  };
}

function buildSupportIssueDraft(params: {
  order: ScopedOrder | null;
  roleContext: "RECEIVER" | "STUDENT";
  problemSummary: string;
}): SupportIssueDraft {
  const cleanSummary = redactPiiText(params.problemSummary).text.trim();
  const lower = cleanSummary.toLowerCase();
  const trackingPrefix = params.order ? `[${params.order.trackingCode}] ` : "";

  let suggestedCategory: SupportIssueDraft["suggestedCategory"] = "LOCKER_FAULT";
  let issueTitle = `${trackingPrefix}Yêu cầu hỗ trợ vận đơn`;

  if (/kẹt|không mở|lỗi tủ|ngăn tủ|otp|hỏng tủ/.test(lower)) {
    suggestedCategory = "LOCKER_FAULT";
    issueTitle = `${trackingPrefix}Báo lỗi kẹt ngăn / sự cố tủ gửi đồ`;
  } else if (/rách tem|tem void|niêm phong|rách/.test(lower)) {
    suggestedCategory = "DAMAGED_SEAL";
    issueTitle = `${trackingPrefix}Phát hiện bất thường tem niêm phong`;
  } else if (/ướt|móp|mưa|bóp méo/.test(lower)) {
    suggestedCategory = params.roleContext === "RECEIVER" ? "WET_BOX" : "WEATHER_EMERGENCY";
    issueTitle = `${trackingPrefix}Báo cáo vỏ hộp bị ướt hoặc móp méo`;
  } else if (/vỡ|hỏng bên trong|sai hàng/.test(lower)) {
    suggestedCategory = params.roleContext === "RECEIVER" ? "INNER_DAMAGE" : "DAMAGED_SEAL";
    issueTitle = `${trackingPrefix}Yêu cầu kiểm tra tình trạng sản phẩm`;
  } else if (/trễ|chậm|tắc|quá hạn/.test(lower)) {
    suggestedCategory = "DELAY_TRANSIT";
    issueTitle = `${trackingPrefix}Thông báo chậm chuyến vận tải công cộng`;
  }

  const lockerContext = params.order
    ? `Tuyến: ${params.order.pickupLocker.shortName} → ${params.order.dropoffLocker.shortName} (${params.order.dropoffLocker.name}).`
    : "";

  const draftBody = [
    `Mã vận đơn: ${params.order?.trackingCode ?? "Chưa xác định"}`,
    `Người báo: ${params.roleContext === "STUDENT" ? "Sinh viên giao hàng" : "Khách nhận hàng"}`,
    lockerContext,
    `Nội dung sự cố: ${cleanSummary}`,
    "Đề nghị đội điều hành UniWay kiểm tra lịch sử đóng mở tủ và hỗ trợ xử lý.",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    issueTitle,
    suggestedCategory,
    draftBody,
  };
}

function runDeterministicCopilotFallback(params: {
  message: string;
  roleContext: "RECEIVER" | "STUDENT";
  order: ScopedOrder | null;
  verified: boolean;
}): { reply: string; toolsUsed: string[]; draftIssue?: SupportIssueDraft } {
  const lower = params.message.toLowerCase();

  // Intent 1: Draft support / locker error / incident
  if (
    /lỗi|kẹt|hỏng|không mở|rách|móp|ướt|sự cố|báo cáo|khiếu nại|soạn|tóm tắt|giải phóng/.test(lower)
  ) {
    const draft = buildSupportIssueDraft({
      order: params.order,
      roleContext: params.roleContext,
      problemSummary: params.message,
    });
    const extraGuidance =
      params.roleContext === "STUDENT"
        ? 'Nếu tủ gặp sự cố thực tế tại trạm, bạn có thể bấm nút "Tủ lỗi / Không có hàng" ngay trên thẻ đơn để tự giải phóng đơn không bị phạt và nhận phụ cấp di chuyển 5.000đ.'
        : 'Bạn có thể bấm nút "Chuyển nhân viên hỗ trợ" ngay bên dưới hoặc gửi khiếu nại kèm ảnh Mốc 4 trong mục Bảo vệ quyền lợi trên trang đơn hàng.';
    return {
      reply: `Tôi đã soạn sẵn bản tóm tắt sự cố để bạn gửi nhanh cho đội điều hành UniWay:\n\n• Tiêu đề: ${draft.issueTitle}\n• Nội dung gợi ý:\n${draft.draftBody}\n\n${extraGuidance}`,
      toolsUsed: ["draft_support_issue"],
      draftIssue: draft,
    };
  }

  // Intent 2: Locker directions / opening guide
  if (/mở tủ|hướng dẫn|lối đi|địa chỉ|ở chỗ nào|tủ nào|tủ đích|tủ đi|kiosk|hãng tủ/.test(lower)) {
    const side =
      params.roleContext === "STUDENT" && /tủ đi|lấy hàng/.test(lower)
        ? "PICKUP"
        : params.roleContext === "STUDENT"
          ? undefined
          : "DROPOFF";
    const guide = buildLockerGuideSnapshot(params.order, side, params.verified);
    if (!guide.found) {
      return {
        reply:
          "Hiện tại tôi chưa thấy đơn hàng đang mở để tra cứu vị trí tủ. Bạn hãy chọn đúng đơn hàng hoặc mở trang tra cứu bằng mã vận đơn để tôi hướng dẫn chính xác lối đi và cách mở tủ nhé.",
        toolsUsed: ["get_locker_pickup_guide"],
      };
    }
    const slotText = guide.slotCode ? ` (Ngăn ${guide.slotCode})` : "";
    return {
      reply: `Hướng dẫn tới ${guide.side} — ${guide.lockerName}${slotText}:\n• Đơn vị vận hành: ${guide.providerLabel}\n• Địa chỉ: ${guide.address}\n• Lối đi nhận diện: ${guide.walkingHint}\n• Cách mở tủ: ${guide.providerInstructions}\n• Giờ mở cửa: ${guide.operatingHours}\n\nLưu ý: Vui lòng lấy mã QR/OTP trực tiếp trên thẻ đơn hàng của bạn.`,
      toolsUsed: ["get_locker_pickup_guide"],
    };
  }

  // Intent 3: Order status / location / pickup status (default)
  const snap = buildTrackingSnapshot(params.order, params.verified);
  if (!snap.found) {
    return {
      reply:
        params.roleContext === "STUDENT"
          ? "Hiện bạn chưa có đơn hàng nào đang nhận giao. Bạn có thể bật công tắc sẵn sàng ở tab Tìm đơn để nhận đơn cùng tuyến đi học nhé!"
          : 'Tôi chưa tìm thấy thông tin đơn hàng trong trang này. Bạn vui lòng kiểm tra lại mã vận đơn (ví dụ UW-M3-1014) hoặc bấm "Chuyển nhân viên hỗ trợ" để được hỗ trợ trực tiếp.',
      toolsUsed: ["lookup_order_tracking"],
    };
  }

  const pickupLine = snap.customerCollected
    ? `Trạng thái nhận hàng: Đã lấy thành công${snap.customerPickedUpAtVi ? ` lúc ${snap.customerPickedUpAtVi}` : ""}${snap.pickedUpBy ? ` (${snap.pickedUpBy})` : ""}.`
    : snap.pickupDeadlineVi
      ? `Trạng thái nhận hàng: Chưa lấy — hạn giữ tủ đến ${snap.pickupDeadlineVi}.`
      : "Trạng thái nhận hàng: Đơn đang trên hành trình tới tủ đích.";

  const etaLine =
    !snap.customerCollected && snap.estimatedArrivalVi
      ? `\n• Dự kiến tới tủ đích: ${snap.estimatedArrivalVi}`
      : "";

  return {
    reply: `Thông tin đơn ${snap.trackingCode} (${snap.itemTitle}):\n• Trạng thái: ${snap.statusLabel}\n• Vị trí gần nhất: ${snap.currentLocationLabel}${etaLine}\n• ${pickupLine}\n\nBạn cần xem hướng dẫn lối đi tới tủ hay soạn báo lỗi sự cố không?`,
    toolsUsed: ["lookup_order_tracking"],
  };
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const ip = getClientIp(request);

  try {
    const currentUser = await getCurrentUser();
    const body = await request.json().catch(() => null);
    const parsed = CopilotRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Yêu cầu không hợp lệ." },
        { status: 400 },
      );
    }

    const { message, roleContext, trackingCode, trackToken, orderId, history } = parsed.data;

    // Enforce server-side auth for STUDENT copilot context
    if (roleContext === "STUDENT") {
      if (!currentUser) {
        return NextResponse.json(
          { error: "Vui lòng đăng nhập tài khoản Sinh viên để dùng Trợ lý giao hàng." },
          { status: 401 },
        );
      }
      if (currentUser.role !== "STUDENT" && currentUser.role !== "ADMIN") {
        return NextResponse.json(
          { error: "Tài khoản hiện tại không có quyền sử dụng Trợ lý Sinh viên." },
          { status: 403 },
        );
      }
    }

    // Sliding-window rate limit: max 20 messages per 10 minutes per user/IP
    const rateIdentity = currentUser?.id || ip;
    const rate = checkUploadRateLimit("ai-copilot", rateIdentity, 20);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Bạn đang gửi quá nhiều câu hỏi. Vui lòng thử lại sau ${rate.retryAfterSeconds} giây.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    // Strict pre-processing PII redaction (email + Vietnamese phone numbers)
    const { text: cleanUserMessage, redactedCount: inputPiiRedacted } = redactPiiText(message);

    const { order: scopedOrder, verifiedReceiver } = await loadScopedOrder({
      roleContext,
      studentUserId: roleContext === "STUDENT" ? (currentUser?.id ?? null) : null,
      trackingCode,
      trackToken,
      orderId,
    });
    const isVerifiedViewer =
      verifiedReceiver ||
      currentUser?.role === "ADMIN" ||
      (scopedOrder != null && currentUser?.id === scopedOrder.merchantId);

    // If Gemini is not configured, serve accurate deterministic scoped helper immediately
    if (!isGeminiConfigured()) {
      const fb = runDeterministicCopilotFallback({
        message: cleanUserMessage,
        roleContext,
        order: scopedOrder,
        verified: isVerifiedViewer,
      });
      await logAiAudit({
        feature: "SUPPORT_COPILOT",
        modelUsed: "local-fallback",
        actorId: currentUser?.id ?? null,
        targetId: scopedOrder?.id ?? trackingCode ?? null,
        outcome: "FALLBACK_NO_API_KEY",
        latencyMs: Date.now() - startedAt,
      });

      return NextResponse.json({
        reply: redactPiiText(fb.reply).text,
        toolsUsed: fb.toolsUsed,
        draftIssue: fb.draftIssue ?? null,
        piiRedacted: inputPiiRedacted > 0,
        fallback: true,
        modelUsed: "local-fallback",
      });
    }

    // Build strictly read-only, single-order-scoped Zod tools (Gemini-safe schemas)
    const toolsUsed: string[] = [];
    let latestDraftIssue: SupportIssueDraft | null = null;

    const lookupOrderTrackingTool = tool(
      async () => {
        toolsUsed.push("lookup_order_tracking");
        return JSON.stringify(buildTrackingSnapshot(scopedOrder, isVerifiedViewer));
      },
      {
        name: "lookup_order_tracking",
        description:
          "Tra cứu trạng thái hiện tại, vị trí ga/trạm gần nhất, trạng thái khách đã lấy hàng hay chưa và hạn chót giữ tủ của đúng đơn hàng đang xem.",
        schema: z.object({
          reason: z.string().optional().describe("Lý do ngắn tra cứu đơn hàng"),
        }),
      },
    );

    const getLockerPickupGuideTool = tool(
      async ({ side }) => {
        toolsUsed.push("get_locker_pickup_guide");
        return JSON.stringify(buildLockerGuideSnapshot(scopedOrder, side, isVerifiedViewer));
      },
      {
        name: "get_locker_pickup_guide",
        description:
          "Lấy địa chỉ trạm tủ khóa, đơn vị vận hành (Viettel SmartBox, VNPost Post Smart, SantaPocket, PUDO), mô tả lối đi nhận diện và hướng dẫn mở tủ 2 dòng.",
        schema: z.object({
          side: z
            .enum(["PICKUP", "DROPOFF"])
            .optional()
            .describe("Chọn PICKUP (tủ đi) hoặc DROPOFF (tủ đích). Mặc định theo trạng thái đơn."),
        }),
      },
    );

    const draftSupportIssueTool = tool(
      async ({ problemSummary }) => {
        toolsUsed.push("draft_support_issue");
        const draft = buildSupportIssueDraft({
          order: scopedOrder,
          roleContext,
          problemSummary,
        });
        latestDraftIssue = draft;
        return JSON.stringify(draft);
      },
      {
        name: "draft_support_issue",
        description:
          "Tóm tắt nội dung báo lỗi kẹt tủ hoặc sự cố đơn hàng thành mẫu báo cáo gọn để người dùng gửi Admin (chỉ soạn nháp, không mở tủ hay xử lý tiền).",
        schema: z.object({
          problemSummary: z
            .string()
            .min(3)
            .max(400)
            .describe("Tóm tắt tình huống sự cố mà người dùng gặp phải"),
        }),
      },
    );

    const systemPrompt = [
      "Bạn là Trợ lý AI UniWay — nền tảng giao hàng tiện chuyến bằng xe buýt & Metro kết hợp tủ gửi đồ tự động tại Hà Nội.",
      `Vai trò người dùng hiện tại: ${roleContext === "STUDENT" ? "Sinh viên giao hàng" : "Khách nhận hàng"}.`,
      "Quy tắc bắt buộc:",
      "1. Trả lời bằng tiếng Việt tự nhiên, ngắn gọn, rõ ràng (tối đa 5 dòng hoặc gạch đầu dòng), không dùng thuật ngữ kỹ thuật tiếng Anh.",
      "2. Luôn gọi công cụ phù hợp trước khi trả lời về trạng thái đơn, hướng dẫn tủ khóa, hoặc soạn báo lỗi.",
      "3. Tuyệt đối KHÔNG bịa mã OTP, KHÔNG cam kết mở tủ từ xa, KHÔNG tự ý xử lý hoàn tiền hay bồi thường.",
      "4. Không bao giờ nhắc lại email hoặc số điện thoại cá nhân trong câu trả lời.",
      '5. Nếu vượt phạm vi hỗ trợ tự động, khuyên người dùng bấm nút "Chuyển nhân viên hỗ trợ".',
    ].join("\n");

    try {
      const agent = createAgent({
        model: getGeminiFast(),
        tools: [lookupOrderTrackingTool, getLockerPickupGuideTool, draftSupportIssueTool],
        systemPrompt,
        middleware: [
          piiMiddleware("email", {
            strategy: "redact",
            applyToInput: true,
            applyToOutput: true,
          }),
          piiMiddleware("vn_phone", {
            strategy: "redact",
            detector: VN_PHONE_REGEX,
            applyToInput: true,
            applyToOutput: true,
          }),
          modelCallLimitMiddleware({
            runLimit: 4,
            exitBehavior: "end",
          }),
        ],
      });

      const priorMessages = (history ?? []).slice(-6).map((item) => {
        const cleaned = redactPiiText(item.content).text;
        return item.role === "assistant" ? new AIMessage(cleaned) : new HumanMessage(cleaned);
      });

      const result = await withAiTimeout(
        agent.invoke(
          {
            messages: [...priorMessages, new HumanMessage(cleanUserMessage)],
          },
          { signal: AbortSignal.timeout(AI_DEFAULT_TIMEOUT_MS) },
        ),
        AI_DEFAULT_TIMEOUT_MS,
      );

      const allMsgs = Array.isArray(result?.messages) ? result.messages : [];
      const lastMsg = allMsgs[allMsgs.length - 1];
      let replyText = extractCleanAiText(lastMsg);

      if (!replyText) {
        const fb = runDeterministicCopilotFallback({
          message: cleanUserMessage,
          roleContext,
          order: scopedOrder,
          verified: isVerifiedViewer,
        });
        replyText = fb.reply;
        if (!latestDraftIssue && fb.draftIssue) {
          latestDraftIssue = fb.draftIssue;
        }
      }

      const { text: safeReply, redactedCount: outputPiiRedacted } = redactPiiText(replyText);

      await logAiAudit({
        feature: "SUPPORT_COPILOT",
        modelUsed: GEMINI_FAST_MODEL,
        actorId: currentUser?.id ?? null,
        targetId: scopedOrder?.id ?? trackingCode ?? null,
        outcome: `OK:${toolsUsed.join(",") || "DIRECT"}`,
        latencyMs: Date.now() - startedAt,
      });

      return NextResponse.json({
        reply: safeReply,
        toolsUsed: Array.from(new Set(toolsUsed)),
        draftIssue: latestDraftIssue,
        piiRedacted: inputPiiRedacted > 0 || outputPiiRedacted > 0,
        fallback: false,
        modelUsed: GEMINI_FAST_MODEL,
      });
    } catch (aiErr) {
      console.warn("[ai/copilot] Gemini error/timeout, using fallback:", aiFallbackReason(aiErr));
      const fb = runDeterministicCopilotFallback({
        message: cleanUserMessage,
        roleContext,
        order: scopedOrder,
        verified: isVerifiedViewer,
      });

      await logAiAudit({
        feature: "SUPPORT_COPILOT",
        modelUsed: GEMINI_FAST_MODEL,
        actorId: currentUser?.id ?? null,
        targetId: scopedOrder?.id ?? trackingCode ?? null,
        outcome: "FALLBACK_ON_ERROR",
        latencyMs: Date.now() - startedAt,
      });

      return NextResponse.json({
        reply: redactPiiText(fb.reply).text,
        toolsUsed: fb.toolsUsed,
        draftIssue: fb.draftIssue ?? null,
        piiRedacted: inputPiiRedacted > 0,
        fallback: true,
        modelUsed: "local-fallback",
      });
    }
  } catch (err) {
    console.error("[ai/copilot] unexpected error:", err);
    return NextResponse.json({
      reply: "Trợ lý tạm bận. Bạn có thể mở chi tiết đơn để liên hệ hỗ trợ.",
      fallback: true,
      toolsUsed: [],
      draftIssue: null,
      modelUsed: "local-fallback",
    });
  }
}
