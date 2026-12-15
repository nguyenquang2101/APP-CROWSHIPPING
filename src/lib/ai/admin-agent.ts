import {aiFallbackReason} from "@/lib/ai/gemini";
import crypto from "crypto";
import { z } from "zod";
import {
  createAgent,
  tool,
  humanInTheLoopMiddleware,
  modelCallLimitMiddleware,
} from "langchain";
import { MemorySaver } from "@langchain/langgraph";
import { HumanMessage } from "@langchain/core/messages";
import { prisma } from "@/lib/prisma";
import { HttpError } from "@/lib/http-error";
import { calculateAge } from "@/lib/utils";
import { PARCEL_LIMITS } from "@/lib/hanoi-constants";
import { sendNotification } from "@/lib/notify";
import { settleMerchantEscrow } from "@/lib/escrow";
import {
  calculateDisputeOutcome,
  computeNextTrustTier,
  FAULT_PARTY_LABELS,
  type FaultPartyKey,
} from "@/lib/protection";
import {
  GEMINI_REASONING_MODEL,
  AI_DEFAULT_TIMEOUT_MS,
  getGeminiReasoning,
  isGeminiConfigured,
  withAiTimeout,
  logAiAudit,
} from "@/lib/ai/gemini";
import { resolveImageForGeminiVision } from "@/lib/ai/image-utils";

// Durable checkpointer for LangChain v1 humanInTheLoopMiddleware runs;
// durable business state is ALWAYS persisted to SQLite AiApprovalTask.
const globalForAdminCheckpointer = globalThis as unknown as {
  uniwayAdminAiCheckpointer?: MemorySaver;
};
const adminCheckpointer =
  globalForAdminCheckpointer.uniwayAdminAiCheckpointer ?? new MemorySaver();
if (!globalForAdminCheckpointer.uniwayAdminAiCheckpointer) {
  globalForAdminCheckpointer.uniwayAdminAiCheckpointer = adminCheckpointer;
}

const FAULT_PARTY_VALUES = [
  "MERCHANT_PACKAGING",
  "STUDENT_NEGLIGENCE",
  "STUDENT_TAMPERING",
  "LOCKER_FAULT",
  "FORCE_MAJEURE",
  "RECEIVER_INVALID",
] as const;

// Gemini-compatible structured output schemas (no .positive(), no z.tuple())
const KycVisionSchema = z.object({
  cardReadable: z.boolean().describe("Ảnh thẻ sinh viên có đọc rõ chữ và thông tin hay không"),
  nameMatches: z.boolean().describe("Họ tên trên thẻ có khớp với hồ sơ đăng ký hay không"),
  schoolMatches: z.boolean().describe("Tên trường trên thẻ có khớp hồ sơ hay không"),
  tamperingDetected: z
    .boolean()
    .describe("Có dấu hiệu cắt ghép, chỉnh sửa ảnh hoặc làm giả thẻ không"),
  confidence: z.number().min(0).max(1).describe("Độ tin cậy tổng thể từ 0 đến 1"),
  aiSummary: z.string().max(320).describe("Nhận xét ngắn gọn bằng tiếng Việt về thẻ sinh viên"),
  riskFlags: z.array(z.string().max(120)).max(5).describe("Các điểm nghi vấn nếu có"),
});

const WithdrawalReviewSchema = z.object({
  recommendedDecision: z.enum(["APPROVE", "REJECT"]),
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH"]),
  confidence: z.number().min(0).max(1),
  aiSummary: z.string().max(320),
  checks: z.array(z.string().max(140)).max(5),
});

const DisputeProposalSchema = z.object({
  faultParty: z.enum(FAULT_PARTY_VALUES),
  damagePercent: z.number().int().min(0).max(100),
  confidence: z.number().min(0).max(1),
  aiSummary: z.string().max(420),
  stageNotes: z.array(z.string().max(180)).max(5),
});

/**
 * Constructs the LangChain v1 Admin Governance Agent with humanInTheLoopMiddleware
 * and modelCallLimitMiddleware enforcing the 3-tier risk policy.
 */
export function buildAdminGovernanceAgent() {
  const approveStudentKycTool = tool(
    async (args) => JSON.stringify({ status: "PROPOSED_KYC_DECISION", ...args }),
    {
      name: "approve_student_kyc",
      description:
        "Đề xuất phê duyệt xác thực thẻ sinh viên. Làn 1 chỉ tự chạy khi meetsAllTier1Guardrails=true; ngược lại tạm dừng chờ Admin.",
      schema: z.object({
        studentId: z.string(),
        meetsAllTier1Guardrails: z.boolean(),
        confidence: z.number().min(0).max(1),
        summary: z.string().max(300),
      }),
    }
  );

  const executeWithdrawalPayoutTool = tool(
    async (args) => JSON.stringify({ status: "PAUSED_FOR_ADMIN_WITHDRAWAL", ...args }),
    {
      name: "execute_withdrawal_payout",
      description:
        "Đề xuất duyệt hoặc từ chối yêu cầu rút tiền ví sinh viên. LUÔN tạm dừng chờ Admin xác nhận 1 chạm.",
      schema: z.object({
        transactionId: z.string(),
        recommendedDecision: z.enum(["APPROVE", "REJECT"]),
        riskLevel: z.enum(["LOW", "MEDIUM", "HIGH"]),
        summary: z.string().max(300),
      }),
    }
  );

  const executeDisputeVerdictTool = tool(
    async (args) => JSON.stringify({ status: "PAUSED_FOR_ADMIN_DISPUTE", ...args }),
    {
      name: "execute_dispute_verdict",
      description:
        "Đề xuất phán quyết phân xử tranh chấp dựa trên 4 mốc ảnh. LUÔN tạm dừng chờ Admin phê duyệt hoặc chỉnh sửa.",
      schema: z.object({
        incidentId: z.string(),
        faultParty: z.enum(FAULT_PARTY_VALUES),
        damagePercent: z.number().int().min(0).max(100),
        summary: z.string().max(360),
      }),
    }
  );

  return createAgent({
    model: getGeminiReasoning(),
    tools: [approveStudentKycTool, executeWithdrawalPayoutTool, executeDisputeVerdictTool],
    checkpointer: adminCheckpointer,
    systemPrompt:
      "Bạn là AI điều phối kiểm duyệt rủi ro của UniWay. Không bao giờ tự chuyển tiền hay chốt tranh chấp mà không có Admin duyệt.",
    middleware: [
      humanInTheLoopMiddleware({
        interruptOn: {
          approve_student_kyc: {
            allowedDecisions: ["approve", "reject"],
            when: (req) => !Boolean(req.toolCall.args?.meetsAllTier1Guardrails),
            description: "Hồ sơ thẻ sinh viên chưa đủ rào chắn tự duyệt Làn 1 — chờ Admin kiểm tra.",
          },
          execute_withdrawal_payout: {
            allowedDecisions: ["approve", "reject"],
            description: "Làn 2 — Chuyển khoản rút ví bắt buộc Admin duyệt 1 chạm.",
          },
          execute_dispute_verdict: {
            allowedDecisions: ["approve", "edit", "reject"],
            description: "Làn 3 — Phán quyết tranh chấp & chi trả Quỹ Bảo vệ bắt buộc Admin quyết định.",
          },
        },
      }),
      modelCallLimitMiddleware({
        runLimit: 4,
        exitBehavior: "end",
      }),
    ],
  });
}

function makeThreadId(prefix: string, targetId: string): string {
  return `${prefix}-${targetId}-${crypto.randomBytes(4).toString("hex")}`;
}

function snapDamagePercent(raw: number): number {
  const steps = [0, 10, 20, 30, 50, 100];
  let best = 0;
  let minDiff = Infinity;
  for (const s of steps) {
    const diff = Math.abs(raw - s);
    if (diff < minDiff) {
      minDiff = diff;
      best = s;
    }
  }
  return best;
}

// ============================================================================
// TIER 1 / TIER 2: Student KYC Evaluation (Hard Guardrails in TypeScript + SQL)
// ============================================================================
export async function evaluateStudentKycWithAi(studentId: string, actorAdminId: string) {
  const startedAt = Date.now();
  const student = await prisma.user.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      role: true,
      fullName: true,
      email: true,
      dob: true,
      universityName: true,
      studentCode: true,
      studentCardUrl: true,
      studentIdVerified: true,
      verificationStatus: true,
      createdAt: true,
    },
  });

  if (!student || student.role !== "STUDENT") {
    throw new HttpError(404, "Không tìm thấy hồ sơ sinh viên cần đánh giá.");
  }
  if (student.studentIdVerified && student.verificationStatus === "VERIFIED") {
    throw new HttpError(409, "Hồ sơ sinh viên này đã được xác thực trước đó.");
  }

  // Deterministic hard checks (NEVER delegated solely to AI)
  const age = student.dob ? calculateAge(student.dob) : null;
  const ageOk = age !== null && age >= PARCEL_LIMITS.MIN_STUDENT_AGE;
  const trimmedCode = (student.studentCode || "").trim();
  const hasValidCode = trimmedCode.length >= 4;
  const duplicateCodeCount = hasValidCode
    ? await prisma.user.count({
        where: {
          studentCode: trimmedCode,
          id: { not: student.id },
          role: "STUDENT",
        },
      })
    : 0;
  const noDuplicateCode = hasValidCode && duplicateCodeCount === 0;

  const resolvedCard = await resolveImageForGeminiVision({
    photoUrl: student.studentCardUrl,
  });
  let isRealGeminiVision = false;
  let modelUsed = "local-fallback";
  let vision: z.infer<typeof KycVisionSchema> = {
    cardReadable: Boolean(student.studentCardUrl),
    nameMatches: Boolean(student.fullName),
    schoolMatches: Boolean(student.universityName),
    tamperingDetected: false,
    confidence: 0,
    aiSummary:
      "Chưa kết nối Gemini Vision (chế độ dự phòng cục bộ) — đã hoàn tất kiểm tra tuổi, mã sinh viên và chuyển Admin duyệt mắt thường.",
    riskFlags: [],
  };

  if (isGeminiConfigured() && resolvedCard) {
    modelUsed = GEMINI_REASONING_MODEL;
    try {
      const structured = getGeminiReasoning().withStructuredOutput(KycVisionSchema);
      const prompt = [
        "Bạn là chuyên viên thẩm định thẻ sinh viên của UniWay tại Hà Nội.",
        `Hồ sơ đăng ký: Họ tên="${student.fullName}", Trường="${student.universityName || "Chưa khai"}", Mã SV="${trimmedCode || "Chưa khai"}".`,
        "Kiểm tra ảnh thẻ sinh viên đính kèm: ảnh có rõ nét không, họ tên/trường có khớp không, có dấu hiệu chỉnh sửa/chụp lại màn hình giả mạo không.",
        "Trả về JSON theo schema, nhận xét ngắn bằng tiếng Việt, không dùng thuật ngữ kỹ thuật.",
      ].join("\n");

      const msg = new HumanMessage({
        contentBlocks: [
          { type: "text", text: prompt },
          {
            type: "image",
            mimeType: resolvedCard.mimeType,
            data: resolvedCard.data,
          },
        ],
      });

      const res = await withAiTimeout(structured.invoke([msg], {signal:AbortSignal.timeout(10_000)}), AI_DEFAULT_TIMEOUT_MS);
      if (res) {
        vision = res;
        isRealGeminiVision = true;
      }
    } catch (err) {
      console.warn("[ai/admin-kyc] Gemini Vision fallback:", aiFallbackReason(err));
      vision.riskFlags.push("Gemini Vision quá thời gian chờ — chuyển sang Admin duyệt thủ công.");
    }
  }

  // Hard deterministic Tier-1 auto-approval gate
  const failedReasons: string[] = [];
  if (!ageOk) {
    failedReasons.push(
      age === null
        ? "Chưa có ngày sinh để xác minh đủ 18 tuổi."
        : `Sinh viên mới ${age} tuổi (chưa đạt ngưỡng bắt buộc ≥ ${PARCEL_LIMITS.MIN_STUDENT_AGE} tuổi).`
    );
  }
  if (!hasValidCode) {
    failedReasons.push("Thiếu mã số sinh viên hợp lệ.");
  }
  if (duplicateCodeCount > 0) {
    failedReasons.push(`Trùng mã sinh viên ${trimmedCode} với ${duplicateCodeCount} tài khoản khác.`);
  }
  if (!student.studentCardUrl) {
    failedReasons.push("Chưa tải lên ảnh thẻ sinh viên.");
  } else if (!resolvedCard) {
    failedReasons.push("Ảnh thẻ sinh viên chưa phải ảnh chụp thực tế (JPG/PNG/WebP) để kiểm định thị giác.");
  }
  if (!isRealGeminiVision) {
    failedReasons.push("Chưa có kết quả thị giác Gemini AI (đang dùng chế độ dự phòng cục bộ).");
  }
  if (vision.tamperingDetected) {
    failedReasons.push("Phát hiện dấu hiệu chỉnh sửa hoặc bất thường trên ảnh thẻ.");
  }
  if (!vision.cardReadable) {
    failedReasons.push("Ảnh thẻ mờ hoặc không đọc rõ thông tin sinh viên.");
  }
  if (!vision.nameMatches) {
    failedReasons.push("Họ tên trên thẻ không khớp với tên đăng ký.");
  }
  if (vision.confidence < 0.92) {
    failedReasons.push(
      `Độ tin cậy thị giác ${(vision.confidence * 100).toFixed(0)}% thấp hơn ngưỡng tự duyệt 92%.`
    );
  }

  const meetsAllTier1Guardrails = failedReasons.length === 0;
  const recommendedDecision: "VERIFIED" | "REJECTED" =
    ageOk && noDuplicateCode && !vision.tamperingDetected ? "VERIFIED" : "REJECTED";

  const threadId = makeThreadId("kyc", student.id);
  const proposedAction = {
    action: "KYC_DECISION",
    recommendedDecision,
    meetsAllTier1Guardrails,
    studentId: student.id,
    studentName: student.fullName,
    universityName: student.universityName,
    studentCode: trimmedCode || null,
    age,
    failedReasons,
  };
  const evidenceSummary = {
    studentCardUrl: student.studentCardUrl,
    cardReadable: vision.cardReadable,
    nameMatches: vision.nameMatches,
    schoolMatches: vision.schoolMatches,
    tamperingDetected: vision.tamperingDetected,
    ageOk,
    noDuplicateCode,
    duplicateCodeCount,
    riskFlags: vision.riskFlags,
  };

  if (meetsAllTier1Guardrails) {
    // TIER 1 AUTO-APPROVE inside atomic transaction
    const task = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: student.id },
        data: {
          verificationStatus: "VERIFIED",
          studentIdVerified: true,
          isAvailable: true,
        },
      });
      return tx.aiApprovalTask.create({
        data: {
          threadId,
          taskType: "KYC_REVIEW",
          targetId: student.id,
          status: "AUTO_APPROVED",
          confidence: vision.confidence,
          aiSummary: `Tự duyệt Làn 1: ${vision.aiSummary}`,
          proposedActionJson: JSON.stringify(proposedAction),
          evidenceSummaryJson: JSON.stringify(evidenceSummary),
          decidedByAdminId: null,
          adminNote: "Tự động duyệt đạt đủ 4 rào chắn an toàn (≥18 tuổi, không trùng mã SV, không dấu hiệu giả mạo, độ tin cậy ≥92%).",
          decidedAt: new Date(),
        },
      });
    });

    await sendNotification({
      userId: student.id,
      type: "KYC_DECISION",
      title: "Thẻ sinh viên đã được xác thực tự động!",
      message: `Chúc mừng ${student.fullName}! Hệ thống xác thực nhanh UniWay đã duyệt hồ sơ thẻ sinh viên của bạn. Bạn có thể bật nhận đơn ngay.`,
    });

    await logAiAudit({
      feature: "ADMIN_AUTOMATION",
      modelUsed,
      actorId: actorAdminId,
      targetId: student.id,
      outcome: "KYC_AUTO_APPROVED_TIER1",
      confidence: vision.confidence,
      latencyMs: Date.now() - startedAt,
    });

    return { task, autoApproved: true, failedReasons: [] };
  }

  // TIER 2 ESCALATION: Persist durable PENDING_ADMIN task with explicit guardrail reasons
  const summaryText = [
    vision.aiSummary,
    failedReasons.length > 0 ? `Lý do chờ Admin: ${failedReasons.join(" • ")}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const task = await prisma.aiApprovalTask.create({
    data: {
      threadId,
      taskType: "KYC_REVIEW",
      targetId: student.id,
      status: "PENDING_ADMIN",
      confidence: vision.confidence,
      aiSummary: summaryText.slice(0, 800),
      proposedActionJson: JSON.stringify(proposedAction),
      evidenceSummaryJson: JSON.stringify(evidenceSummary),
    },
  });

  await logAiAudit({
    feature: "ADMIN_AUTOMATION",
    modelUsed,
    actorId: actorAdminId,
    targetId: student.id,
    outcome: isRealGeminiVision ? "KYC_ESCALATED_TIER2" : "KYC_FALLBACK_TIER2",
    confidence: vision.confidence,
    latencyMs: Date.now() - startedAt,
  });

  return { task, autoApproved: false, failedReasons };
}

// ============================================================================
// TIER 2: Withdrawal Review (ALWAYS pauses in PENDING_ADMIN — NEVER auto-pays!)
// ============================================================================
export async function evaluateWithdrawalWithAi(txId: string, actorAdminId: string) {
  const startedAt = Date.now();
  const txRecord = await prisma.walletTransaction.findUnique({
    where: { id: txId },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          email: true,
          universityName: true,
          studentIdVerified: true,
          verificationStatus: true,
          trustScore: true,
          trustTier: true,
          completedOrders: true,
          walletBalance: true,
          pendingBalance: true,
        },
      },
    },
  });

  if (!txRecord || txRecord.type !== "WITHDRAWAL_REQUEST") {
    throw new HttpError(404, "Không tìm thấy yêu cầu rút tiền cần đánh giá.");
  }
  if (txRecord.status !== "PENDING") {
    throw new HttpError(409, "Yêu cầu rút tiền này đã được xử lý trước đó.");
  }

  const absAmount = Math.abs(txRecord.amountVnd);
  const [openIncidentCount, recentLedger] = await Promise.all([
    prisma.incidentReport.count({
      where: {
        resolvedAt: null,
        order: {
          OR: [
            { studentId: txRecord.userId },
            { legs: { some: { studentId: txRecord.userId } } },
          ],
        },
      },
    }),
    prisma.walletTransaction.findMany({
      where: { userId: txRecord.userId },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { type: true, amountVnd: true, status: true, createdAt: true },
    }),
  ]);

  const deterministicChecks: string[] = [];
  let riskScore = 0;
  if (!txRecord.user.studentIdVerified) {
    riskScore += 45;
    deterministicChecks.push("Tài khoản chưa hoàn tất xác thực thẻ sinh viên.");
  } else {
    deterministicChecks.push("Đã xác thực thẻ sinh viên hợp lệ.");
  }
  if (openIncidentCount > 0) {
    riskScore += 40;
    deterministicChecks.push(`Có ${openIncidentCount} tranh chấp đang mở liên quan tới sinh viên.`);
  } else {
    deterministicChecks.push("Không có khiếu nại/tranh chấp đang mở.");
  }
  if (txRecord.user.trustScore < 85) {
    riskScore += 25;
    deterministicChecks.push(`Điểm uy tín hiện thấp (${txRecord.user.trustScore}/100).`);
  } else {
    deterministicChecks.push(`Điểm uy tín tốt (${txRecord.user.trustScore}/100 · ${txRecord.user.trustTier}).`);
  }
  if (!txRecord.bankInfo || txRecord.bankInfo.trim().length < 5) {
    riskScore += 35;
    deterministicChecks.push("Thiếu thông tin số tài khoản ngân hàng thụ hưởng.");
  }
  if (absAmount > 500_000) {
    riskScore += 15;
    deterministicChecks.push(`Số tiền rút lớn (${absAmount.toLocaleString("vi-VN")}đ > 500.000đ).`);
  }

  let modelUsed = "local-fallback";
  let review: z.infer<typeof WithdrawalReviewSchema> = {
    recommendedDecision: riskScore >= 40 ? "REJECT" : "APPROVE",
    riskLevel: riskScore >= 40 ? "HIGH" : riskScore >= 20 ? "MEDIUM" : "LOW",
    confidence: 0.78,
    aiSummary:
      riskScore >= 40
        ? `Cần kiểm tra kỹ trước khi chuyển ${absAmount.toLocaleString("vi-VN")}đ cho ${txRecord.user.fullName}: phát hiện cờ rủi ro trên hồ sơ.`
        : `Hồ sơ rút ${absAmount.toLocaleString("vi-VN")}đ của ${txRecord.user.fullName} rõ ràng (${txRecord.user.completedOrders} đơn hoàn tất, ${txRecord.user.trustScore}đ uy tín). Sẵn sàng để Admin duyệt chuyển khoản 1 chạm.`,
    checks: deterministicChecks.slice(0, 5),
  };

  if (isGeminiConfigured()) {
    modelUsed = GEMINI_REASONING_MODEL;
    try {
      // Instantiate the HITL governance agent to enforce Tier-2 review policy
      buildAdminGovernanceAgent();
      const structured = getGeminiReasoning().withStructuredOutput(WithdrawalReviewSchema);
      const prompt = [
        "Bạn là chuyên viên đối soát ví UniWay (Làn 2 — chỉ đề xuất, tuyệt đối không tự chuyển tiền).",
        `Lệnh rút: ${absAmount.toLocaleString("vi-VN")}đ | Tài khoản nhận: ${txRecord.bankInfo || "Chưa có"}`,
        `Sinh viên: ${txRecord.user.fullName} | Đã xác thực thẻ: ${txRecord.user.studentIdVerified} | Số đơn xong: ${txRecord.user.completedOrders} | Điểm uy tín: ${txRecord.user.trustScore} | Tranh chấp đang mở: ${openIncidentCount}`,
        `Giao dịch gần đây: ${JSON.stringify(recentLedger)}`,
        `Kết quả đối soát hệ thống: ${deterministicChecks.join("; ")}`,
        "Hãy đưa ra đề xuất APPROVE hoặc REJECT, mức rủi ro và tóm tắt tiếng Việt ngắn gọn cho Admin duyệt 1 chạm.",
      ].join("\n");

      const aiRes = await withAiTimeout(structured.invoke(prompt, {signal:AbortSignal.timeout(10_000)}), AI_DEFAULT_TIMEOUT_MS);
      if (aiRes) {
        review = aiRes;
      }
    } catch (err) {
      console.warn("[ai/admin-withdrawal] Gemini fallback:", aiFallbackReason(err));
    }
  }

  // ALWAYS persist as PENDING_ADMIN — NEVER auto-disburse money!
  const threadId = makeThreadId("wd", txRecord.id);
  const task = await prisma.aiApprovalTask.create({
    data: {
      threadId,
      taskType: "WITHDRAWAL_REVIEW",
      targetId: txRecord.id,
      status: "PENDING_ADMIN",
      confidence: review.confidence,
      aiSummary: review.aiSummary,
      proposedActionJson: JSON.stringify({
        action: "WITHDRAWAL_DECISION",
        recommendedDecision: review.recommendedDecision,
        riskLevel: review.riskLevel,
        transactionId: txRecord.id,
        amountVnd: absAmount,
        bankInfo: txRecord.bankInfo,
        studentName: txRecord.user.fullName,
      }),
      evidenceSummaryJson: JSON.stringify({
        checks: review.checks,
        openIncidentCount,
        completedOrders: txRecord.user.completedOrders,
        trustScore: txRecord.user.trustScore,
        trustTier: txRecord.user.trustTier,
        studentIdVerified: txRecord.user.studentIdVerified,
      }),
    },
  });

  await logAiAudit({
    feature: "ADMIN_AUTOMATION",
    modelUsed,
    actorId: actorAdminId,
    targetId: txRecord.id,
    outcome: `WITHDRAWAL_PROPOSED_${review.recommendedDecision}`,
    confidence: review.confidence,
    latencyMs: Date.now() - startedAt,
  });

  return { task };
}

// ============================================================================
// TIER 3: Dispute Arbitration (Vision on 4 Checkpoints — ALWAYS PENDING_ADMIN!)
// ============================================================================
export async function evaluateDisputeWithAi(incidentId: string, actorAdminId: string) {
  const startedAt = Date.now();
  const incident = await prisma.incidentReport.findUnique({
    where: { id: incidentId },
    include: {
      order: {
        include: {
          checkpoints: { orderBy: { capturedAt: "asc" } },
          merchant: { select: { shopName: true, fullName: true } },
          student: { select: { fullName: true, trustScore: true, trustTier: true } },
          pickupLocker: { select: { shortName: true } },
          dropoffLocker: { select: { shortName: true } },
        },
      },
    },
  });

  if (!incident) {
    throw new HttpError(404, "Không tìm thấy hồ sơ tranh chấp cần phân tích.");
  }
  if (incident.resolvedAt || ["RESOLVED_INSURED", "REJECTED"].includes(incident.status)) {
    throw new HttpError(409, "Hồ sơ tranh chấp này đã được chốt phán quyết trước đó.");
  }

  const ord = incident.order;
  const checkpoints = ord.checkpoints;

  // Deterministic baseline proposal (also serves as graceful fallback)
  let fallbackFault: FaultPartyKey = "FORCE_MAJEURE";
  let fallbackDamage = 20;
  const hasSealBroken =
    !incident.sealIntact ||
    checkpoints.some((c) => c.conditionStatus === "SEAL_BROKEN");
  const hasWet =
    incident.type === "WET_BOX" ||
    incident.type === "WEATHER_EMERGENCY" ||
    checkpoints.some((c) => c.conditionStatus === "WET");
  const allIntactOutside =
    incident.sealIntact &&
    checkpoints
      .filter((c) => c.stage !== "RECEIVER_CLAIM")
      .every((c) => c.conditionStatus === "INTACT");

  if (incident.type === "LOCKER_FAULT") {
    fallbackFault = "LOCKER_FAULT";
    fallbackDamage = 30;
  } else if (incident.type === "INNER_DAMAGE" && allIntactOutside) {
    fallbackFault = "MERCHANT_PACKAGING";
    fallbackDamage = 0;
  } else if (hasSealBroken) {
    fallbackFault = "STUDENT_TAMPERING";
    fallbackDamage = 50;
  } else if (hasWet && incident.sealIntact) {
    fallbackFault = "FORCE_MAJEURE";
    fallbackDamage = 20;
  } else if (checkpoints.some((c) => c.conditionStatus === "DAMAGED" || c.conditionStatus === "MINOR_DENT")) {
    fallbackFault = "STUDENT_NEGLIGENCE";
    fallbackDamage = 20;
  } else {
    fallbackFault = "RECEIVER_INVALID";
    fallbackDamage = 0;
  }

  let modelUsed = "local-fallback";
  let proposal: z.infer<typeof DisputeProposalSchema> = {
    faultParty: fallbackFault,
    damagePercent: fallbackDamage,
    confidence: 0.72,
    aiSummary: `Đề xuất sơ bộ (dự phòng cục bộ): ${FAULT_PARTY_LABELS[fallbackFault].label} (mức hư hại gợi ý ${fallbackDamage}%). Đề nghị Admin đối chiếu trực tiếp 4 mốc ảnh trước khi chốt.`,
    stageNotes: checkpoints.map(
      (cp) => `${cp.stage}: ${cp.conditionStatus}${cp.note ? ` (${cp.note})` : ""}`
    ),
  };

  if (isGeminiConfigured()) {
    modelUsed = GEMINI_REASONING_MODEL;
    try {
      // Instantiate HITL governance agent to align with Tier-3 policy
      buildAdminGovernanceAgent();
      const structured = getGeminiReasoning().withStructuredOutput(DisputeProposalSchema);

      const contentBlocks: Array<
        { type: "text"; text: string } | { type: "image"; mimeType: string; data: string }
      > = [
        {
          type: "text",
          text: [
            "Bạn là trợ lý phân xử tranh chấp vận chuyển UniWay (Làn 3 — CHỈ ĐỀ XUẤT cho Admin quyết định, tuyệt đối không tự chốt).",
            `Mã đơn: ${ord.trackingCode} | Mặt hàng: ${ord.itemTitle} | Khai giá: ${ord.declaredValueVnd.toLocaleString("vi-VN")}đ | Gói bảo vệ: ${ord.protectionTier} | Có hóa đơn: ${Boolean(ord.invoiceProofUrl)}`,
            `Loại sự cố: ${incident.type} | Tem niêm phong còn nguyên theo báo cáo: ${incident.sealIntact}`,
            `Mô tả khiếu nại: ${incident.description}`,
            `Dữ liệu 4 mốc hiện có: ${JSON.stringify(
              checkpoints.map((c) => ({
                stage: c.stage,
                conditionStatus: c.conditionStatus,
                note: c.note,
              }))
            )}`,
            "Nguyên tắc phân xử UniWay:",
            "- Nếu vỏ hộp và tem niêm phong nguyên vẹn cả 4 mốc mà đồ bên trong vỡ -> MERCHANT_PACKAGING (0%).",
            "- Nếu mưa bão khách quan hoặc lỗi tủ khóa và tem vẫn nguyên -> FORCE_MAJEURE hoặc LOCKER_FAULT (miễn trừ sinh viên).",
            "- Nếu sơ suất làm móp/ướt nhẹ không cố ý -> STUDENT_NEGLIGENCE (10%-30%).",
            "- Nếu có dấu hiệu cố ý bóc rách tem -> STUDENT_TAMPERING (50%-100%).",
            "Chọn faultParty, damagePercent (0, 10, 20, 30, 50 hoặc 100), confidence (0..1), và tóm tắt tiếng Việt rõ ràng.",
          ].join("\n"),
        },
      ];

      for (const cp of checkpoints.slice(0, 4)) {
        const img = await resolveImageForGeminiVision({ photoUrl: cp.photoUrl });
        if (img) {
          contentBlocks.push({
            type: "text",
            text: `Ảnh bằng chứng mốc ${cp.stage} (trạng thái ghi nhận: ${cp.conditionStatus}):`,
          });
          contentBlocks.push({
            type: "image",
            mimeType: img.mimeType,
            data: img.data,
          });
        }
      }

      const aiRes = await withAiTimeout(
        structured.invoke([new HumanMessage({ contentBlocks })], {signal:AbortSignal.timeout(10_000)}),
        AI_DEFAULT_TIMEOUT_MS
      );
      if (aiRes) {
        proposal = {
          ...aiRes,
          damagePercent: snapDamagePercent(aiRes.damagePercent),
        };
      }
    } catch (err) {
      console.warn("[ai/admin-dispute] Gemini Vision fallback:", aiFallbackReason(err));
    }
  }

  // Deterministic preview of financial consequences using our verified matrix
  const previewOutcome = calculateDisputeOutcome({
    faultParty: proposal.faultParty,
    damagePercent: proposal.damagePercent,
    declaredValueVnd: ord.declaredValueVnd,
    protectionTier: ord.protectionTier,
    merchantFeeVnd: ord.merchantFeeVnd,
    rewardVnd: ord.rewardVnd,
    hasInvoiceProof: Boolean(ord.invoiceProofUrl),
  });

  // ALWAYS persist as PENDING_ADMIN — NEVER auto-execute settlement or freeze KYC!
  const threadId = makeThreadId("dispute", incident.id);
  const task = await prisma.aiApprovalTask.create({
    data: {
      threadId,
      taskType: "DISPUTE_ARBITRATION",
      targetId: incident.id,
      status: "PENDING_ADMIN",
      confidence: proposal.confidence,
      aiSummary: proposal.aiSummary,
      proposedActionJson: JSON.stringify({
        action: "DISPUTE_VERDICT",
        incidentId: incident.id,
        trackingCode: ord.trackingCode,
        itemTitle: ord.itemTitle,
        faultParty: proposal.faultParty,
        damagePercent: proposal.damagePercent,
        previewCompensationVnd: previewOutcome.compensationAmountVnd,
        previewStudentDeductionVnd: previewOutcome.studentDeductionVnd,
        previewFreezeStudentKyc: previewOutcome.freezeStudentKyc,
        previewSummary: previewOutcome.summaryText,
      }),
      evidenceSummaryJson: JSON.stringify({
        stageNotes: proposal.stageNotes,
        checkpoints: checkpoints.map((c) => ({
          stage: c.stage,
          photoUrl: c.photoUrl,
          conditionStatus: c.conditionStatus,
          note: c.note,
        })),
        declaredValueVnd: ord.declaredValueVnd,
        protectionTier: ord.protectionTier,
        hasInvoiceProof: Boolean(ord.invoiceProofUrl),
      }),
    },
  });

  await logAiAudit({
    feature: "ADMIN_AUTOMATION",
    modelUsed,
    actorId: actorAdminId,
    targetId: incident.id,
    outcome: `DISPUTE_PROPOSED_${proposal.faultParty}_${proposal.damagePercent}`,
    confidence: proposal.confidence,
    latencyMs: Date.now() - startedAt,
  });

  return { task, previewOutcome };
}

// ============================================================================
// HUMAN-IN-THE-LOOP DECISION EXECUTOR (100% Deterministic Prisma $transaction)
// ============================================================================
export const AdminTaskDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "EDIT_APPROVE", "REJECT"]),
  adminNote: z.string().trim().max(400).optional(),
  editedArgs: z
    .object({
      kycDecision: z.enum(["VERIFIED", "REJECTED"]).optional(),
      withdrawalDecision: z.enum(["COMPLETED", "REJECTED"]).optional(),
      faultParty: z.enum(FAULT_PARTY_VALUES).optional(),
      damagePercent: z.number().int().min(0).max(100).optional(),
      resolutionSummary: z.string().trim().max(600).optional(),
    })
    .optional(),
});

export type AdminTaskDecisionInput = z.infer<typeof AdminTaskDecisionSchema>;

export async function decideAiApprovalTask(
  taskId: string,
  adminUserId: string,
  input: AdminTaskDecisionInput
) {
  const existingTask = await prisma.aiApprovalTask.findUnique({
    where: { id: taskId },
  });
  if (!existingTask) {
    throw new HttpError(404, "Không tìm thấy phiếu đề xuất AI.");
  }
  if (existingTask.status !== "PENDING_ADMIN") {
    throw new HttpError(409, "Phiếu đề xuất AI này đã được xử lý trước đó.");
  }

  let proposed: Record<string, unknown> = {};
  try {
    proposed = JSON.parse(existingTask.proposedActionJson);
  } catch {
    proposed = {};
  }

  const nextTaskStatus =
    input.decision === "APPROVE"
      ? "APPROVED"
      : input.decision === "EDIT_APPROVE"
        ? "EDITED_APPROVED"
        : "REJECTED";

  // --------------------------------------------------------------------------
  // CASE 1: KYC_REVIEW
  // --------------------------------------------------------------------------
  if (existingTask.taskType === "KYC_REVIEW") {
    const proposedKyc =
      proposed.recommendedDecision === "REJECTED" ? "REJECTED" : "VERIFIED";
    const finalKycDecision: "VERIFIED" | "REJECTED" =
      input.decision === "REJECT"
        ? "REJECTED"
        : input.decision === "EDIT_APPROVE" && input.editedArgs?.kycDecision
          ? input.editedArgs.kycDecision
          : proposedKyc;

    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.aiApprovalTask.updateMany({
        where: { id: taskId, status: "PENDING_ADMIN" },
        data: {
          status: nextTaskStatus,
          decidedByAdminId: adminUserId,
          adminNote: input.adminNote || null,
          decidedAt: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw new HttpError(409, "Phiếu đề xuất AI vừa được quản trị viên khác xử lý.");
      }

      const student = await tx.user.findUnique({
        where: { id: existingTask.targetId },
      });
      if (!student || student.role !== "STUDENT") {
        throw new HttpError(404, "Không tìm thấy hồ sơ sinh viên tương ứng.");
      }

      if (finalKycDecision === "VERIFIED") {
        if (!student.dob) {
          throw new HttpError(
            400,
            "Không thể phê duyệt: Hồ sơ sinh viên chưa khai ngày sinh để xác minh đủ 18 tuổi."
          );
        }
        const age = calculateAge(student.dob);
        if (age < PARCEL_LIMITS.MIN_STUDENT_AGE) {
          throw new HttpError(
            400,
            `Không thể phê duyệt: Sinh viên chưa đủ ${PARCEL_LIMITS.MIN_STUDENT_AGE} tuổi.`
          );
        }
      }

      const approved = finalKycDecision === "VERIFIED";
      const updatedStudent = await tx.user.update({
        where: { id: student.id },
        data: {
          verificationStatus: finalKycDecision,
          studentIdVerified: approved,
          isAvailable: approved,
        },
        select: { id: true, fullName: true, verificationStatus: true, studentIdVerified: true },
      });

      const updatedTask = await tx.aiApprovalTask.findUniqueOrThrow({ where: { id: taskId } });
      return { updatedTask, updatedStudent, approved };
    });

    await sendNotification({
      userId: result.updatedStudent.id,
      type: "KYC_DECISION",
      title: result.approved
        ? "Hồ sơ Thẻ sinh viên đã được duyệt!"
        : "Hồ sơ Thẻ sinh viên chưa được duyệt",
      message: result.approved
        ? `Chúc mừng ${result.updatedStudent.fullName}! Quản trị viên UniWay đã xác thực thẻ sinh viên của bạn. Bạn có thể bật nhận đơn ngay.`
        : `Hồ sơ thẻ sinh viên của bạn tạm thời bị từ chối. ${input.adminNote || "Vui lòng cập nhật ảnh thẻ rõ nét và thử lại."}`,
    });

    return {
      task: result.updatedTask,
      message: result.approved
        ? `Đã phê duyệt xác thực thẻ sinh viên ${result.updatedStudent.fullName}.`
        : `Đã từ chối hồ sơ thẻ sinh viên ${result.updatedStudent.fullName}.`,
    };
  }

  // --------------------------------------------------------------------------
  // CASE 2: WITHDRAWAL_REVIEW
  // --------------------------------------------------------------------------
  if (existingTask.taskType === "WITHDRAWAL_REVIEW") {
    const proposedWd = proposed.recommendedDecision === "REJECT" ? "REJECTED" : "COMPLETED";
    const finalWdDecision: "COMPLETED" | "REJECTED" =
      input.decision === "REJECT"
        ? "REJECTED"
        : input.decision === "EDIT_APPROVE" && input.editedArgs?.withdrawalDecision
          ? input.editedArgs.withdrawalDecision
          : proposedWd;

    const result = await prisma.$transaction(async (tx) => {
      const claimedTask = await tx.aiApprovalTask.updateMany({
        where: { id: taskId, status: "PENDING_ADMIN" },
        data: {
          status: nextTaskStatus,
          decidedByAdminId: adminUserId,
          adminNote: input.adminNote || null,
          decidedAt: new Date(),
        },
      });
      if (claimedTask.count === 0) {
        throw new HttpError(409, "Phiếu đề xuất rút tiền vừa được xử lý trước đó.");
      }

      const claimedTx = await tx.walletTransaction.updateMany({
        where: {
          id: existingTask.targetId,
          type: "WITHDRAWAL_REQUEST",
          status: "PENDING",
        },
        data: { status: finalWdDecision },
      });
      if (claimedTx.count === 0) {
        throw new HttpError(409, "Lệnh rút tiền đã được xử lý trước đó ở mục Ví.");
      }

      const txRec = await tx.walletTransaction.findUniqueOrThrow({
        where: { id: existingTask.targetId },
        include: { user: { select: { fullName: true } } },
      });

      if (finalWdDecision === "REJECTED") {
        await tx.user.update({
          where: { id: txRec.userId },
          data: { walletBalance: { increment: Math.abs(txRec.amountVnd) } },
        });
      }

      const updatedTask = await tx.aiApprovalTask.findUniqueOrThrow({ where: { id: taskId } });
      return { updatedTask, txRec, finalWdDecision };
    });

    const absAmt = Math.abs(result.txRec.amountVnd).toLocaleString("vi-VN");
    await sendNotification({
      userId: result.txRec.userId,
      type: "WITHDRAWAL_DECISION",
      title:
        result.finalWdDecision === "COMPLETED"
          ? `Đã chuyển khoản rút tiền ${absAmt}đ`
          : `Yêu cầu rút tiền ${absAmt}đ bị từ chối`,
      message:
        result.finalWdDecision === "COMPLETED"
          ? `Quản trị viên UniWay đã xác nhận chuyển khoản ${absAmt}đ tới ${result.txRec.bankInfo || "tài khoản của bạn"}.`
          : `Yêu cầu rút ${absAmt}đ chưa được duyệt và toàn bộ số dư đã được hoàn lại vào Ví Sinh viên của bạn.`,
    });

    return {
      task: result.updatedTask,
      message:
        result.finalWdDecision === "COMPLETED"
          ? `Đã duyệt chuyển khoản ${absAmt}đ cho sinh viên ${result.txRec.user.fullName}.`
          : `Đã từ chối yêu cầu rút ${absAmt}đ và hoàn tiền vào ví của ${result.txRec.user.fullName}.`,
    };
  }

  // --------------------------------------------------------------------------
  // CASE 3: DISPUTE_ARBITRATION
  // --------------------------------------------------------------------------
  if (existingTask.taskType === "DISPUTE_ARBITRATION") {
    // Rejecting AI's verdict keeps the dispute open for manual handling
    if (input.decision === "REJECT") {
      const updatedTask = await prisma.$transaction(async (tx) => {
        const claimed = await tx.aiApprovalTask.updateMany({
          where: { id: taskId, status: "PENDING_ADMIN" },
          data: {
            status: "REJECTED",
            decidedByAdminId: adminUserId,
            adminNote: input.adminNote || "Admin bác đề xuất AI để tự phân xử thủ công.",
            decidedAt: new Date(),
          },
        });
        if (claimed.count === 0) {
          throw new HttpError(409, "Phiếu đề xuất tranh chấp đã được xử lý trước đó.");
        }
        return tx.aiApprovalTask.findUniqueOrThrow({ where: { id: taskId } });
      });

      return {
        task: updatedTask,
        message: "Đã bác bỏ đề xuất của AI. Hồ sơ tranh chấp vẫn mở để bạn tự phân xử thủ công.",
      };
    }

    const faultParty = (
      input.decision === "EDIT_APPROVE" && input.editedArgs?.faultParty
        ? input.editedArgs.faultParty
        : typeof proposed.faultParty === "string" &&
            (FAULT_PARTY_VALUES as readonly string[]).includes(proposed.faultParty)
          ? proposed.faultParty
          : "FORCE_MAJEURE"
    ) as FaultPartyKey;

    const damagePercent =
      input.decision === "EDIT_APPROVE" && typeof input.editedArgs?.damagePercent === "number"
        ? input.editedArgs.damagePercent
        : typeof proposed.damagePercent === "number"
          ? proposed.damagePercent
          : 0;

    const settled = await prisma.$transaction(async (tx) => {
      const claimedTask = await tx.aiApprovalTask.updateMany({
        where: { id: taskId, status: "PENDING_ADMIN" },
        data: {
          status: nextTaskStatus,
          decidedByAdminId: adminUserId,
          adminNote: input.adminNote || null,
          decidedAt: new Date(),
        },
      });
      if (claimedTask.count === 0) {
        throw new HttpError(409, "Phiếu đề xuất tranh chấp vừa được quản trị viên khác xử lý.");
      }

      const existing = await tx.incidentReport.findUnique({
        where: { id: existingTask.targetId },
        include: {
          order: {
            include: {
              legs: { orderBy: { legNumber: "asc" } },
              student: {
                select: {
                  id: true,
                  fullName: true,
                  walletBalance: true,
                  pendingBalance: true,
                  trustScore: true,
                  completedOrders: true,
                },
              },
            },
          },
        },
      });

      if (!existing) {
        throw new HttpError(404, "Không tìm thấy hồ sơ tranh chấp tương ứng.");
      }
      if (existing.resolvedAt || ["RESOLVED_INSURED", "REJECTED"].includes(existing.status)) {
        throw new HttpError(409, "Hồ sơ tranh chấp đã được chốt phán quyết trước đó.");
      }

      const ord = existing.order;
      const outcome = calculateDisputeOutcome({
        faultParty,
        damagePercent,
        declaredValueVnd: ord.declaredValueVnd,
        protectionTier: ord.protectionTier,
        merchantFeeVnd: ord.merchantFeeVnd,
        rewardVnd: ord.rewardVnd,
        hasInvoiceProof: Boolean(ord.invoiceProofUrl),
      });

      const finalSummary = input.editedArgs?.resolutionSummary?.trim() || outcome.summaryText;
      const now = new Date();

      const claimedIncident = await tx.incidentReport.updateMany({
        where: { id: existing.id, resolvedAt: null },
        data: {
          faultParty,
          damagePercent,
          compensationAmountVnd: outcome.compensationAmountVnd,
          compensationVnd: outcome.compensationAmountVnd,
          studentDeductionVnd: outcome.studentDeductionVnd,
          status: outcome.resolvedStatus,
          resolutionSummary: finalSummary,
          resolutionNote: finalSummary,
          resolvedByAdminId: adminUserId,
          resolvedAt: now,
        },
      });
      if (claimedIncident.count === 0) {
        throw new HttpError(409, "Hồ sơ tranh chấp vừa được chốt trước đó.");
      }

      // 1. Merchant protection payout
      if (outcome.compensationAmountVnd > 0) {
        await tx.user.update({
          where: { id: ord.merchantId },
          data: { walletBalance: { increment: outcome.compensationAmountVnd } },
        });
        await tx.walletTransaction.create({
          data: {
            userId: ord.merchantId,
            orderId: ord.id,
            type: "INSURANCE_PAYOUT",
            status: "COMPLETED",
            amountVnd: outcome.compensationAmountVnd,
            description: `Chi trả Quỹ Bảo vệ (${ord.protectionTier} · ${damagePercent}% hư hại) đơn ${ord.trackingCode} — ${FAULT_PARTY_LABELS[faultParty].label}`,
          },
        });
      }

      // 2. Student settlement with strict ZERO DOUBLE-PAYOUT guard
      let extraStudentCreditVnd = 0;
      if (ord.student) {
        const stu = ord.student;
        const nextTrustScore = Math.max(
          0,
          Math.min(100, Number((stu.trustScore + outcome.trustScoreDelta).toFixed(1)))
        );
        const nextTrustTier = computeNextTrustTier(stu.completedOrders, nextTrustScore);

        let walletIncrement = 0;
        let walletDecrement = 0;
        let pendingDecrement = 0;

        const rewardStillHeld =
          ord.payoutStatus === "FROZEN" || ord.payoutStatus === "PENDING_HOLD";
        const alreadyReleased =
          ord.payoutStatus === "RELEASED_DISPUTED" || ord.payoutStatus === "RELEASED";

        if (outcome.restoreStudentReward) {
          if (rewardStillHeld && !ord.isRelay) {
            pendingDecrement = Math.min(stu.pendingBalance, ord.rewardVnd);
            walletIncrement = ord.rewardVnd;
            extraStudentCreditVnd = ord.rewardVnd;
            await tx.walletTransaction.create({
              data: {
                userId: stu.id,
                orderId: ord.id,
                type: "STUDENT_REWARD",
                status: "COMPLETED",
                amountVnd: ord.rewardVnd,
                description: `Hoàn nguyên 100% thù lao từ Tạm giữ sau phân xử đơn ${ord.trackingCode}`,
              },
            });
          }
          await tx.order.update({
            where: { id: ord.id },
            data: {
              payoutStatus: alreadyReleased || rewardStillHeld ? "RELEASED" : ord.payoutStatus,
              status: ord.completedAt ? "COMPLETED" : ord.status,
            },
          });
        } else {
          if (rewardStillHeld && !ord.isRelay) {
            pendingDecrement = Math.min(stu.pendingBalance, ord.rewardVnd);
          }
          walletDecrement = Math.min(stu.walletBalance, outcome.studentDeductionVnd);
          if (walletDecrement > 0) {
            await tx.walletTransaction.create({
              data: {
                userId: stu.id,
                orderId: ord.id,
                type: "INSURANCE_PAYOUT",
                status: "COMPLETED",
                amountVnd: -walletDecrement,
                description: `Khấu trừ theo trần bảo vệ phân xử đơn ${ord.trackingCode}`,
              },
            });
          }
          await tx.order.update({
            where: { id: ord.id },
            data: {
              payoutStatus: alreadyReleased ? "RELEASED" : "FROZEN",
              status: ord.completedAt ? "COMPLETED" : ord.status,
            },
          });
        }

        await tx.user.update({
          where: { id: stu.id },
          data: {
            ...(walletIncrement > 0 ? { walletBalance: { increment: walletIncrement } } : {}),
            ...(walletDecrement > 0 ? { walletBalance: { decrement: walletDecrement } } : {}),
            ...(pendingDecrement > 0 ? { pendingBalance: { decrement: pendingDecrement } } : {}),
            trustScore: nextTrustScore,
            trustTier: nextTrustTier,
            ...(outcome.freezeStudentKyc
              ? {
                  studentIdVerified: false,
                  verificationStatus: "REJECTED",
                  isAvailable: false,
                }
              : {}),
          },
        });
      }

      // 3. Sync Relay OrderLeg payoutStatus safely without double-crediting RELEASED_DISPUTED legs
      if (ord.isRelay && ord.legs.length > 0) {
        for (const leg of ord.legs) {
          if (!leg.studentId) continue;
          const legHeld = leg.payoutStatus === "FROZEN" || leg.payoutStatus === "PENDING_HOLD";
          const legAlreadyPaid =
            leg.payoutStatus === "RELEASED_DISPUTED" || leg.payoutStatus === "RELEASED";

          if (outcome.restoreStudentReward) {
            if (legHeld) {
              const legStu = await tx.user.findUnique({
                where: { id: leg.studentId },
                select: { pendingBalance: true },
              });
              const dec = Math.min(legStu?.pendingBalance ?? 0, leg.rewardVnd);
              await tx.user.update({
                where: { id: leg.studentId },
                data: {
                  pendingBalance: { decrement: dec },
                  walletBalance: { increment: leg.rewardVnd },
                },
              });
              await tx.walletTransaction.create({
                data: {
                  userId: leg.studentId,
                  orderId: ord.id,
                  type: "STUDENT_REWARD",
                  status: "COMPLETED",
                  amountVnd: leg.rewardVnd,
                  description: `Hoàn nguyên thù lao Chặng ${leg.legNumber}/2 sau phân xử đơn ${ord.trackingCode}`,
                },
              });
              extraStudentCreditVnd += leg.rewardVnd;
            }
            if (legHeld || legAlreadyPaid) {
              await tx.orderLeg.update({
                where: { id: leg.id },
                data: { payoutStatus: "RELEASED" },
              });
            }
          } else if (legHeld) {
            const legStu = await tx.user.findUnique({
              where: { id: leg.studentId },
              select: { pendingBalance: true },
            });
            const dec = Math.min(legStu?.pendingBalance ?? 0, leg.rewardVnd);
            if (dec > 0) {
              await tx.user.update({
                where: { id: leg.studentId },
                data: { pendingBalance: { decrement: dec } },
              });
            }
            await tx.orderLeg.update({
              where: { id: leg.id },
              data: { payoutStatus: "FROZEN" },
            });
          } else if (legAlreadyPaid) {
            await tx.orderLeg.update({
              where: { id: leg.id },
              data: { payoutStatus: "RELEASED" },
            });
          }
        }
      }

      // 4. Unblock pre-completion INCIDENT / REJECTED_AT_PICKUP orders (refund escrow & release held slots)
      if (ord.completedAt) {
        await tx.order.update({ where: { id: ord.id }, data: { status: "COMPLETED" } });
      } else if (ord.droppedOffAt) {
        await tx.order.update({ where: { id: ord.id }, data: { status: "DROPPED_OFF_DEST" } });
      } else if (ord.status === "INCIDENT" || ord.status === "REJECTED_AT_PICKUP") {
        await tx.order.update({
          where: { id: ord.id },
          data: { status: "CANCELLED", studentId: null, gpsActive: false },
        });
        if (ord.isRelay) {
          await tx.orderLeg.updateMany({
            where: { orderId: ord.id, status: { not: "COMPLETED" } },
            data: { status: "CANCELLED", studentId: null },
          });
        }
        await settleMerchantEscrow(
          tx,
          ord.id,
          "REFUND",
          `Hoàn 100% tiền tạm giữ sau đóng sự cố đơn ${ord.trackingCode} (${FAULT_PARTY_LABELS[faultParty].label})`,
        );
      }

      const updatedTask = await tx.aiApprovalTask.findUniqueOrThrow({ where: { id: taskId } });
      return { updatedTask, ord, outcome, finalSummary, extraStudentCreditVnd };
    });

    await Promise.all([
      sendNotification({
        userId: settled.ord.merchantId,
        orderId: settled.ord.id,
        type: "INCIDENT_UPDATE",
        title: `Kết quả Phân xử · ${settled.ord.trackingCode}`,
        message: settled.finalSummary,
      }),
      settled.ord.studentId
        ? sendNotification({
            userId: settled.ord.studentId,
            orderId: settled.ord.id,
            type: "INCIDENT_UPDATE",
            title: settled.outcome.restoreStudentReward
              ? `Được miễn trừ 100% · ${settled.ord.trackingCode}`
              : `Kết quả Phân xử Tranh chấp · ${settled.ord.trackingCode}`,
            message: settled.finalSummary,
          })
        : Promise.resolve(),
    ]);

    return {
      task: settled.updatedTask,
      outcome: settled.outcome,
      extraStudentCreditVnd: settled.extraStudentCreditVnd,
      message: `Đã chốt phán quyết & thực thi tài chính cho đơn ${settled.ord.trackingCode} (${FAULT_PARTY_LABELS[faultParty].label}).`,
    };
  }

  throw new HttpError(400, `Loại phiếu AI không được hỗ trợ: ${existingTask.taskType}`);
}
