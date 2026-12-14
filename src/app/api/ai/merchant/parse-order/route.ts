import { aiFallbackReason } from "@/lib/ai/gemini";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { checkUploadRateLimit } from "@/lib/rate-limit";
import { PARCEL_LIMITS } from "@/lib/hanoi-constants";
import { PROTECTION_LIMITS } from "@/lib/protection";
import { PROHIBITED_KEYWORDS } from "@/lib/relay";
import {
  GEMINI_FAST_MODEL,
  getGeminiFast,
  isGeminiConfigured,
  logAiAudit,
  withAiTimeout,
} from "@/lib/ai/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const parseRequestSchema = z.object({
  rawMessage: z
    .string()
    .trim()
    .min(6, "Vui lòng dán tin nhắn đặt hàng của khách (tối thiểu 6 ký tự).")
    .max(2000, "Nội dung tin nhắn tối đa 2.000 ký tự."),
});

// Gemini-compatible Zod schema: uses .min(0) instead of .positive(), avoids z.tuple()
const DraftOrderSchema = z.object({
  receiverName: z
    .string()
    .describe("Họ tên người nhận hàng từ tin nhắn (để chuỗi rỗng nếu không có)"),
  receiverPhone: z
    .string()
    .describe("Số điện thoại Việt Nam chỉ gồm chữ số (để chuỗi rỗng nếu không có)"),
  itemName: z.string().describe("Tên hoặc mô tả ngắn gọn món hàng cần gửi (tối đa 100 ký tự)"),
  itemCategory: z
    .enum(["BOOKS_DOCS", "ELECTRONICS_ACC", "FASHION", "COSMETICS", "GIFT_OTHER"])
    .describe("Nhóm hàng hóa phù hợp nhất"),
  estimatedWeightKg: z
    .number()
    .min(0)
    .max(50)
    .describe("Trọng lượng ước lượng theo kg (VD: 0.5, 1.2). Nếu không rõ, ước lượng hợp lý."),
  declaredValueVnd: z
    .number()
    .min(0)
    .max(50000000)
    .describe("Giá trị khai báo VNĐ (VD: 350000). Nếu không ghi, ước lượng hợp lý 200000."),
  isProhibitedOrFragile: z
    .boolean()
    .describe(
      "True nếu tin nhắn nhắc hàng cấm/hạn chế (xăng dầu, dễ cháy nổ, tươi sống, đông lạnh, hóa chất) hoặc đồ dễ vỡ đặc biệt / nặng quá 2kg",
    ),
  warningReason: z
    .string()
    .describe("Lý do cảnh báo bằng tiếng Việt ngắn gọn nếu có rủi ro; chuỗi rỗng nếu an toàn"),
  suggestedDropoffLockerCode: z
    .string()
    .describe(
      "Mã trạm tủ/PUDO phù hợp nhất từ danh sách (VD: S8, C09, BUS_HUST, BUS_CG) khớp địa chỉ nhận trong tin nhắn; chuỗi rỗng nếu không khớp",
    ),
  dropoffMatchReason: z
    .string()
    .describe("Giải thích ngắn 1 câu tiếng Việt vì sao chọn trạm tủ này"),
});

type DraftOrderOutput = z.infer<typeof DraftOrderSchema>;

interface ActiveLockerRow {
  id: string;
  code: string;
  name: string;
  shortName: string;
  district: string;
  address: string;
  nearbyUniversities: string;
  lineCode: string;
}

function normalizeAscii(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
}

function matchLockerHeuristically(
  rawText: string,
  lockers: ActiveLockerRow[],
): { locker: ActiveLockerRow | null; reason: string } {
  const norm = normalizeAscii(rawText);
  let best: ActiveLockerRow | null = null;
  let bestScore = 0;

  for (const l of lockers) {
    let score = 0;
    const codeNorm = l.code.toLowerCase();
    const shortNorm = normalizeAscii(l.shortName);
    const nameNorm = normalizeAscii(l.name);
    const uniNorm = normalizeAscii(l.nearbyUniversities);
    const districtNorm = normalizeAscii(l.district);

    if (new RegExp(`\\b${codeNorm.replace("_", "[_\\s]")}\\b`).test(norm)) score += 10;
    if (shortNorm.length >= 4 && norm.includes(shortNorm)) score += 8;

    const keywords = [
      ...nameNorm.split(/[\s,–\-()\/]+/),
      ...uniNorm.split(/[\s,–\-()\/]+/),
      ...districtNorm.split(/[\s,–\-()\/]+/),
    ].filter(
      (w) =>
        w.length >= 4 && !["tram", "buyt", "diem", "cong", "quan", "hanoi", "trung"].includes(w),
    );

    const uniqueKw = Array.from(new Set(keywords));
    for (const kw of uniqueKw) {
      if (norm.includes(kw)) score += 2;
    }

    // Common Hanoi campus shorthands
    if (
      l.code === "BUS_HUST" &&
      (norm.includes("bach khoa") || norm.includes("hust") || norm.includes("dai co viet"))
    )
      score += 9;
    if (
      l.code === "BUS_NEU" &&
      (norm.includes("kinh te quoc dan") || norm.includes("ktqd") || norm.includes("neu"))
    )
      score += 9;
    if (
      l.code === "S8" &&
      (norm.includes("cau giay") || norm.includes("gtvt") || norm.includes("giao thong"))
    )
      score += 7;
    if (
      l.code === "S6" &&
      (norm.includes("quoc gia") ||
        norm.includes("xuan thuy") ||
        norm.includes("su pham") ||
        norm.includes("vnu"))
    )
      score += 8;
    if (l.code === "C09" && norm.includes("ha dong")) score += 6;
    if (
      l.code === "C07" &&
      (norm.includes("phung khoang") ||
        norm.includes("kien truc") ||
        norm.includes("buu chinh") ||
        norm.includes("hanu"))
    )
      score += 8;
    if (l.code === "C01" && (norm.includes("cat linh") || norm.includes("hao nam"))) score += 8;
    if (
      l.code === "BUS_FTU" &&
      (norm.includes("ngoai thuong") || norm.includes("chua lang") || norm.includes("ftu"))
    )
      score += 9;
    if (
      l.code === "BUS_HVNH" &&
      (norm.includes("ngan hang") || norm.includes("chua boc") || norm.includes("thuy loi"))
    )
      score += 9;

    if (score > bestScore) {
      bestScore = score;
      best = l;
    }
  }

  if (!best || bestScore < 4) {
    return {
      locker: null,
      reason: "Chưa tìm thấy từ khóa khu vực rõ ràng — vui lòng chọn thủ công.",
    };
  }
  return {
    locker: best,
    reason: `Khớp khu vực ${best.shortName} (${best.district}) từ địa chỉ trong tin nhắn.`,
  };
}

function fallbackParseMessage(rawMessage: string, lockers: ActiveLockerRow[]): DraftOrderOutput {
  const phoneMatch = rawMessage.match(/(?:\+?84|0)(?:3|5|7|8|9)[\d.\-\s]{8,11}/);
  const receiverPhone = phoneMatch
    ? phoneMatch[0].replace(/\D/g, "").replace(/^84/, "0").slice(0, 10)
    : "";

  // Extract receiver name from common Vietnamese chat prefixes
  const nameMatch = rawMessage.match(
    /(?:người nhận|nhận|gửi cho|ship cho|anh|chị|bạn|em|tên)\s*[:\-]?\s*([A-ZÀ-Ỹ][a-zà-ỹ]+(?:\s+[A-ZÀ-Ỹ][a-zà-ỹ]+){1,3})/i,
  );
  const receiverName = nameMatch ? nameMatch[1].trim() : "";

  // Extract weight in kg or gram
  let estimatedWeightKg = 0.6;
  const kgMatch = rawMessage.match(/(\d+(?:[.,]\d+)?)\s*(?:kg|cân|kí)/i);
  const gMatch = rawMessage.match(/(\d+)\s*(?:g|gr|gram)\b/i);
  if (kgMatch) {
    estimatedWeightKg = Number(kgMatch[1].replace(",", "."));
  } else if (gMatch) {
    estimatedWeightKg = Number((Number(gMatch[1]) / 1000).toFixed(2));
  }

  // Extract declared value
  let declaredValueVnd = 250000;
  const trMatch = rawMessage.match(/(\d+(?:[.,]\d+)?)\s*(?:triệu|tr)\b/i);
  const kMatch = rawMessage.match(/(\d{2,4})\s*(?:k|nghìn|ngàn)\b/i);
  const fullVndMatch = rawMessage.match(/(\d{1,3}(?:[.,]\d{3})+)\s*(?:đ|d|vnd|vnđ)?/i);
  if (trMatch) {
    declaredValueVnd = Math.round(Number(trMatch[1].replace(",", ".")) * 1_000_000);
  } else if (fullVndMatch) {
    declaredValueVnd = Number(fullVndMatch[1].replace(/[.,]/g, ""));
  } else if (kMatch) {
    declaredValueVnd = Number(kMatch[1]) * 1000;
  }

  // Detect category
  const lower = normalizeAscii(rawMessage);
  let itemCategory: DraftOrderOutput["itemCategory"] = "GIFT_OTHER";
  if (/sach|giao trinh|tai lieu|vo|but|ho so/.test(lower)) itemCategory = "BOOKS_DOCS";
  else if (/tai nghe|chuot|ban phim|sac|cap|op lung|loa|dong ho|dien tu|linh kien/.test(lower))
    itemCategory = "ELECTRONICS_ACC";
  else if (/ao|quan|vay|giay|tui|mu|kinh|thoi trang/.test(lower)) itemCategory = "FASHION";
  else if (/son|kem|sua rua mat|nuoc hoa|my pham|serum/.test(lower)) itemCategory = "COSMETICS";

  // Short item name
  const firstLine = rawMessage.split(/[\n,.]/)[0]?.trim() || "Kiện hàng từ tin nhắn khách";
  const itemName = firstLine.slice(0, 95);

  const matched = matchLockerHeuristically(rawMessage, lockers);

  return {
    receiverName,
    receiverPhone,
    itemName,
    itemCategory,
    estimatedWeightKg: Math.max(0.1, Number(estimatedWeightKg.toFixed(2))),
    declaredValueVnd: Math.max(20000, Math.round(declaredValueVnd)),
    isProhibitedOrFragile: false,
    warningReason: "",
    suggestedDropoffLockerCode: matched.locker?.code || "",
    dropoffMatchReason: matched.reason,
  };
}

function applyDeterministicGuardrails(
  rawMessage: string,
  draft: DraftOrderOutput,
  lockers: ActiveLockerRow[],
) {
  const warnings: string[] = [];
  if (draft.warningReason?.trim()) {
    warnings.push(draft.warningReason.trim());
  }

  const combinedText = `${rawMessage} ${draft.itemName}`.toLowerCase();
  const bannedHit = PROHIBITED_KEYWORDS.find((kw) => combinedText.includes(kw));
  let isProhibitedOrFragile = Boolean(draft.isProhibitedOrFragile);

  if (bannedHit) {
    isProhibitedOrFragile = true;
    warnings.push(
      `Phát hiện từ khóa hàng cấm/hạn chế ("${bannedHit}") — UniWay không nhận vận chuyển nhóm hàng này.`,
    );
  }

  if (draft.estimatedWeightKg > PARCEL_LIMITS.MAX_WEIGHT_KG) {
    isProhibitedOrFragile = true;
    warnings.push(
      `Trọng lượng ước tính ${draft.estimatedWeightKg} kg vượt giới hạn cứng ≤ ${PARCEL_LIMITS.MAX_WEIGHT_KG} kg của UniWay.`,
    );
  }

  if (draft.declaredValueVnd > PROTECTION_LIMITS.MAX_DECLARED_VALUE_VND) {
    warnings.push(
      `Giá trị khai báo ${draft.declaredValueVnd.toLocaleString("vi-VN")}đ vượt trần bảo vệ tối đa 2.000.000đ.`,
    );
  }

  const normalizedPhone = (draft.receiverPhone || "")
    .replace(/\D/g, "")
    .replace(/^84/, "0")
    .slice(0, 11);

  const byCode = lockers.find(
    (l) => l.code.toUpperCase() === (draft.suggestedDropoffLockerCode || "").trim().toUpperCase(),
  );
  const fallbackMatch = byCode ? null : matchLockerHeuristically(rawMessage, lockers);
  const matchedLocker = byCode ?? fallbackMatch?.locker ?? null;

  return {
    receiverName: draft.receiverName.trim(),
    receiverPhone: normalizedPhone,
    itemName: draft.itemName.trim() || "Kiện hàng giao nhanh",
    itemCategory: draft.itemCategory,
    estimatedWeightKg: Math.max(0.1, Number((draft.estimatedWeightKg || 0.5).toFixed(2))),
    declaredValueVnd: Math.max(20000, Math.round(draft.declaredValueVnd || 200000)),
    isProhibitedOrFragile,
    warningReason: Array.from(new Set(warnings)).join(" "),
    suggestedDropoffLockerId: matchedLocker?.id ?? null,
    suggestedDropoffLockerCode: matchedLocker?.code ?? null,
    suggestedDropoffLockerName: matchedLocker
      ? `[${matchedLocker.code}] ${matchedLocker.shortName} (${matchedLocker.district})`
      : null,
    dropoffMatchReason:
      draft.dropoffMatchReason?.trim() ||
      fallbackMatch?.reason ||
      (matchedLocker ? `Gợi ý trạm ${matchedLocker.shortName}.` : ""),
  };
}

export async function POST(request: Request) {
  const { user, error } = await requireRole(["MERCHANT", "ADMIN"]);
  if (error) return error;

  const rl = checkUploadRateLimit("ai-parse-order", user.id, 30);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Bạn thao tác phân tích AI quá nhanh. Vui lòng thử lại sau ít phút." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }

  const startedAt = Date.now();

  try {
    const body = await request.json().catch(() => ({}));
    const parsedReq = parseRequestSchema.safeParse(body);
    if (!parsedReq.success) {
      return NextResponse.json(
        { error: parsedReq.error.issues[0]?.message || "Tin nhắn đặt hàng không hợp lệ." },
        { status: 400 },
      );
    }

    const { rawMessage } = parsedReq.data;
    const activeLockers = await prisma.smartLocker.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        code: true,
        name: true,
        shortName: true,
        district: true,
        address: true,
        nearbyUniversities: true,
        lineCode: true,
      },
      orderBy: [{ type: "asc" }, { stationOrder: "asc" }],
    });

    if (!isGeminiConfigured()) {
      const localDraft = applyDeterministicGuardrails(
        rawMessage,
        fallbackParseMessage(rawMessage, activeLockers),
        activeLockers,
      );
      await logAiAudit({
        feature: "CHAT_TO_ORDER",
        modelUsed: "local-heuristic-fallback",
        actorId: user.id,
        outcome: "FALLBACK_NO_API_KEY",
        latencyMs: Date.now() - startedAt,
      });

      return NextResponse.json({
        mode: "FALLBACK_LOCAL",
        modelUsed: "local-heuristic-fallback",
        draft: localDraft,
        notice: "Đã điền trước một số thông tin. Hãy kiểm tra lại trước khi tạo đơn.",
      });
    }

    const lockerCatalog = activeLockers
      .map(
        (l) =>
          `${l.code}: ${l.shortName} | ${l.district} | ${l.address} | Gần: ${l.nearbyUniversities}`,
      )
      .join("\n");

    const prompt = [
      "Bạn là trợ lý nhập liệu đơn hàng cho nền tảng giao hàng xe buýt & Metro Hà Nội UniWay.",
      "Hãy trích xuất thông tin tạo đơn từ tin nhắn khách hàng (Zalo/Facebook) bên dưới và chọn 01 mã trạm tủ/PUDO phù hợp nhất.",
      "QUY TẮC QUAN TRỌNG:",
      "- Kiện hàng chuẩn UniWay phải <= 2.0 kg, giá trị khai báo <= 2.000.000 VNĐ, KHÔNG chứa hàng cấm (xăng dầu, cháy nổ, hóa chất, tươi sống, đông lạnh).",
      "- Nếu tin nhắn có hàng cấm, dễ vỡ đặc biệt hoặc nặng > 2.0 kg, đặt isProhibitedOrFragile = true và ghi rõ warningReason bằng tiếng Việt.",
      "- Nếu tin nhắn không ghi trọng lượng hoặc giá trị, ước lượng hợp lý dựa trên loại hàng (sách ~0.6-1.2kg, phụ kiện ~0.3-0.5kg, áo quần ~0.4-0.7kg).",
      "",
      "DANH SÁCH TRẠM TỦ / PUDO ĐANG HOẠT ĐỘNG TẠI HÀ NỘI:",
      lockerCatalog,
      "",
      "TIN NHẮN KHÁCH ĐẶT HÀNG:",
      rawMessage,
    ].join("\n");

    try {
      const structuredModel = getGeminiFast().withStructuredOutput(DraftOrderSchema);
      const aiResult = await withAiTimeout(
        structuredModel.invoke(prompt, { signal: AbortSignal.timeout(10_000) }),
        10_000,
      );
      const finalDraft = applyDeterministicGuardrails(rawMessage, aiResult, activeLockers);

      await logAiAudit({
        feature: "CHAT_TO_ORDER",
        modelUsed: GEMINI_FAST_MODEL,
        actorId: user.id,
        targetId: finalDraft.suggestedDropoffLockerCode,
        outcome: finalDraft.isProhibitedOrFragile ? "PARSED_WITH_WARNING" : "PARSED_OK",
        latencyMs: Date.now() - startedAt,
      });

      return NextResponse.json({
        mode: "GEMINI_AI",
        modelUsed: GEMINI_FAST_MODEL,
        draft: finalDraft,
        notice:
          "Gemini AI đã điền sẵn thông tin từ tin nhắn khách — hãy rà soát trước khi tạo đơn.",
      });
    } catch (aiErr) {
      console.warn("[ai/parse-order] Gemini fallback triggered:", aiFallbackReason(aiErr));
      const localDraft = applyDeterministicGuardrails(
        rawMessage,
        fallbackParseMessage(rawMessage, activeLockers),
        activeLockers,
      );
      await logAiAudit({
        feature: "CHAT_TO_ORDER",
        modelUsed: GEMINI_FAST_MODEL,
        actorId: user.id,
        outcome: "FALLBACK_ERROR_OR_TIMEOUT",
        latencyMs: Date.now() - startedAt,
      });

      return NextResponse.json({
        mode: "FALLBACK_LOCAL",
        modelUsed: "local-heuristic-fallback",
        draft: localDraft,
        notice:
          "Gemini AI phản hồi chậm hoặc tạm bận — đã dùng trích xuất dự phòng để không làm gián đoạn thao tác. Vui lòng kiểm tra lại form.",
      });
    }
  } catch (err) {
    console.error("POST /api/ai/merchant/parse-order error:", err);
    return NextResponse.json({
      mode: "FALLBACK_MANUAL",
      draft: null,
      notice: "Chưa thể đọc tin nhắn. Hãy nhập thông tin đơn bên dưới.",
      error: "Bạn có thể điền đơn thủ công.",
    });
  }
}
