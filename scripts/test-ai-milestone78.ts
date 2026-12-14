import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE_URL = process.env.TEST_BASE_URL || "http://127.0.0.1:3025";

interface TestResult {
  name: string;
  pass: boolean;
  detail: string;
}

const results: TestResult[] = [];

function record(name: string, pass: boolean, detail: string) {
  results.push({ name, pass, detail });
  const tag = pass ? "[PASS]" : "[FAIL]";
  console.log(`${tag} ${name} -> ${detail}`);
}

async function loginAsDemo(role: "MERCHANT" | "STUDENT" | "ADMIN"): Promise<string> {
  const emailMap = {
    MERCHANT: "shop.demo@uniway.vn",
    STUDENT: "sinhvien.demo@uniway.vn",
    ADMIN: "admin@uniway.vn",
  };
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: emailMap[role], password: "Demo@1234" }),
  });
  if (!res.ok) {
    throw new Error(`login ${role} failed: ${res.status}`);
  }
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error(`No set-cookie for ${role}`);
  return setCookie.split(";")[0];
}

// Minimal valid 1x1 PNG base64
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function main() {
  console.log(`\n=== UniWay Milestone 7.8 Automated AI Verification (${BASE_URL}) ===\n`);

  const merchantCookie = await loginAsDemo("MERCHANT");
  const studentCookie = await loginAsDemo("STUDENT");
  const adminCookie = await loginAsDemo("ADMIN");

  // ---------------------------------------------------------------------------
  // 1. Feature 1: Merchant Chat-to-Order RBAC + Parse + Prohibited Warning
  // ---------------------------------------------------------------------------
  {
    const forbidden = await fetch(`${BASE_URL}/api/ai/merchant/parse-order`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: studentCookie },
      body: JSON.stringify({ rawMessage: "Gửi 1kg sách về Ga Hà Đông" }),
    });
    record(
      "F1.1 RBAC blocks STUDENT from parse-order",
      forbidden.status === 403,
      `HTTP ${forbidden.status}`
    );

    const res = await fetch(`${BASE_URL}/api/ai/merchant/parse-order`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: merchantCookie },
      body: JSON.stringify({
        rawMessage:
          "Anh gửi giúp em cho Nguyễn Minh Anh sdt 0987654321, 2 cuốn giáo trình giải tích khoảng 0.8kg, giá 280k, gửi ra tủ Ga Hà Đông nhé shop",
      }),
    });
    const json = await res.json();
    const ok =
      res.status === 200 &&
      json.draft &&
      typeof json.draft.estimatedWeightKg === "number" &&
      json.draft.estimatedWeightKg <= 2.0 &&
      Boolean(json.draft.suggestedDropoffLockerId) &&
      json.draft.isProhibitedOrFragile === false;
    record(
      "F1.2 Merchant parse-order extracts fields & matches Hanoi locker",
      ok,
      `weight=${json.draft?.estimatedWeightKg}kg, locker=${json.draft?.suggestedDropoffLockerId}, fallback=${json.fallback}`
    );

    const warnRes = await fetch(`${BASE_URL}/api/ai/merchant/parse-order`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: merchantCookie },
      body: JSON.stringify({
        rawMessage: "Gửi bình gas mini và 3.5kg xăng thơm dễ cháy tới Ga Láng",
      }),
    });
    const warnJson = await warnRes.json();
    record(
      "F1.3 Deterministic guardrail catches overweight/prohibited item",
      warnRes.status === 200 && warnJson.draft?.isProhibitedOrFragile === true,
      `flagged=${warnJson.draft?.isProhibitedOrFragile}, reason=${warnJson.draft?.warningReason}`
    );
  }

  // ---------------------------------------------------------------------------
  // 2. Feature 2: POD Vision Inspection RBAC + Non-blocking Inspection
  // ---------------------------------------------------------------------------
  {
    const unauth = await fetch(`${BASE_URL}/api/ai/vision/inspect-pod`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage: "STUDENT_PICKUP", imageBase64: TINY_PNG_DATA_URL }),
    });
    record(
      "F2.1 Unauthenticated POD Vision returns 401",
      unauth.status === 401,
      `HTTP ${unauth.status}`
    );

    const podRes = await fetch(`${BASE_URL}/api/ai/vision/inspect-pod`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: studentCookie },
      body: JSON.stringify({
        stage: "STUDENT_PICKUP",
        imageBase64: TINY_PNG_DATA_URL,
      }),
    });
    const podJson = await podRes.json();
    const ok =
      podRes.status === 200 &&
      podJson.inspection &&
      typeof podJson.inspection.shortAdvice === "string" &&
      typeof podJson.inspection.confidence === "number" &&
      ["INTACT", "MINOR_DENT", "WET", "SEAL_BROKEN"].includes(podJson.inspection.condition);
    record(
      "F2.2 Student POD Vision returns structured non-blocking result",
      ok,
      `condition=${podJson.inspection?.condition}, fallback=${podJson.fallback}`
    );
  }

  // ---------------------------------------------------------------------------
  // 3. Feature 3: UniWay Support Copilot (Scoping, PII Redaction, Draft Issue, RBAC)
  // ---------------------------------------------------------------------------
  {
    const sampleOrder = await prisma.order.findFirst({
      where: { trackingCode: "UW-M3-1014" },
      select: { trackingCode: true, recipientOtp: true },
    });
    const targetCode = sampleOrder?.trackingCode || "UW-M3-1014";

    const trackRes = await fetch(`${BASE_URL}/api/ai/copilot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roleContext: "RECEIVER",
        trackingCode: targetCode,
        message: "Đơn hàng của tôi đang ở đâu và đã lấy chưa?",
      }),
    });
    const trackJson = await trackRes.json();
    const otpLeaked =
      sampleOrder?.recipientOtp &&
      typeof trackJson.reply === "string" &&
      trackJson.reply.includes(sampleOrder.recipientOtp);
    record(
      "F3.1 Receiver copilot answers scoped tracking without leaking OTP",
      trackRes.status === 200 &&
        typeof trackJson.reply === "string" &&
        trackJson.reply.includes(targetCode) &&
        !otpLeaked,
      `tools=${JSON.stringify(trackJson.toolsUsed)}, otpLeaked=${Boolean(otpLeaked)}`
    );

    const piiRes = await fetch(`${BASE_URL}/api/ai/copilot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roleContext: "RECEIVER",
        trackingCode: targetCode,
        message:
          "Tủ bị kẹt không mở được, gọi tôi số 0987654321 hoặc email khach.test@gmail.com để báo lỗi giúp tôi",
      }),
    });
    const piiJson = await piiRes.json();
    const replyStr = `${piiJson.reply || ""} ${piiJson.draftIssue?.draftBody || ""}`;
    const leaked =
      replyStr.includes("0987654321") || replyStr.includes("khach.test@gmail.com");
    record(
      "F3.2 Copilot redacts Vietnamese phone & email PII and drafts issue",
      piiRes.status === 200 &&
        piiJson.piiRedacted === true &&
        !leaked &&
        Boolean(piiJson.draftIssue?.draftBody),
      `piiRedacted=${piiJson.piiRedacted}, leaked=${leaked}, draftCategory=${piiJson.draftIssue?.suggestedCategory}`
    );

    const stuUnauth = await fetch(`${BASE_URL}/api/ai/copilot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roleContext: "STUDENT",
        message: "Hướng dẫn mở tủ đơn đang giao",
      }),
    });
    record(
      "F3.3 Unauthenticated STUDENT copilot returns 401",
      stuUnauth.status === 401,
      `HTTP ${stuUnauth.status}`
    );
  }

  // ---------------------------------------------------------------------------
  // 4. Feature 4: Admin 3-Tier Automation (RBAC, Tier-1 Guardrails, Tier-2/3 HITL)
  // ---------------------------------------------------------------------------
  {
    const stuAdmin = await fetch(`${BASE_URL}/api/ai/admin/tasks`, {
      headers: { Cookie: studentCookie },
    });
    record(
      "F4.1 STUDENT blocked from Admin AI center (403)",
      stuAdmin.status === 403,
      `HTTP ${stuAdmin.status}`
    );

    // Prepare a pending student to test Tier-1 hard guardrail + Tier-2 Admin 1-tap approval
    const pendingStudent = await prisma.user.create({
      data: {
        email: `ai-kyc-test-${Date.now()}@uniway.vn`,
        passwordHash: "test-only-hash",
        fullName: "Trần Kiểm Thử AI",
        phoneMasked: "0911***344",
        role: "STUDENT",
        dob: new Date("2004-05-15"),
        universityName: "ĐH Giao thông Vận tải",
        studentCode: `SVAI${Date.now().toString().slice(-6)}`,
        studentCardUrl: "/demo/student-card.svg",
        studentIdVerified: false,
        verificationStatus: "PENDING",
      },
    });

    const evalKycRes = await fetch(
      `${BASE_URL}/api/ai/admin/evaluate-kyc/${pendingStudent.id}`,
      {
        method: "POST",
        headers: { Cookie: adminCookie },
      }
    );
    const evalKycJson = await evalKycRes.json();
    const kycGuarded =
      evalKycRes.status === 200 &&
      evalKycJson.autoApproved === false &&
      evalKycJson.task?.status === "PENDING_ADMIN" &&
      Array.isArray(evalKycJson.failedReasons) &&
      evalKycJson.failedReasons.length > 0;
    record(
      "F4.2 Tier-1 KYC guardrail escalates to PENDING_ADMIN when Vision unavailable",
      kycGuarded,
      `autoApproved=${evalKycJson.autoApproved}, status=${evalKycJson.task?.status}, reasons=${evalKycJson.failedReasons?.length}`
    );

    const decideKycRes = await fetch(
      `${BASE_URL}/api/ai/admin/tasks/${evalKycJson.task.id}/decide`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ decision: "APPROVE" }),
      }
    );
    const decideKycJson = await decideKycRes.json();
    const verifiedStudent = await prisma.user.findUnique({
      where: { id: pendingStudent.id },
      select: { studentIdVerified: true, verificationStatus: true },
    });
    record(
      "F4.3 Admin 1-tap APPROVE executes deterministic KYC verification",
      decideKycRes.status === 200 &&
        decideKycJson.task?.status === "APPROVED" &&
        verifiedStudent?.studentIdVerified === true,
      `taskStatus=${decideKycJson.task?.status}, verified=${verifiedStudent?.studentIdVerified}`
    );

    // Tier-2 Withdrawal: ALWAYS pauses in PENDING_ADMIN, never auto-pays
    const pendingWd = await prisma.walletTransaction.findFirst({
      where: { type: "WITHDRAWAL_REQUEST", status: "PENDING" },
    });
    if (pendingWd) {
      const evalWdRes = await fetch(
        `${BASE_URL}/api/ai/admin/evaluate-withdrawal/${pendingWd.id}`,
        {
          method: "POST",
          headers: { Cookie: adminCookie },
        }
      );
      const evalWdJson = await evalWdRes.json();
      const stillPending = await prisma.walletTransaction.findUnique({
        where: { id: pendingWd.id },
        select: { status: true },
      });
      record(
        "F4.4 Tier-2 Withdrawal AI NEVER auto-pays (remains PENDING until Admin approves)",
        evalWdRes.status === 200 &&
          evalWdJson.task?.status === "PENDING_ADMIN" &&
          stillPending?.status === "PENDING",
        `taskStatus=${evalWdJson.task?.status}, txStatus=${stillPending?.status}`
      );

      const decideWdRes = await fetch(
        `${BASE_URL}/api/ai/admin/tasks/${evalWdJson.task.id}/decide`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: adminCookie },
          body: JSON.stringify({ decision: "APPROVE" }),
        }
      );
      const afterWd = await prisma.walletTransaction.findUnique({
        where: { id: pendingWd.id },
        select: { status: true },
      });
      record(
        "F4.5 Admin 1-tap APPROVE settles withdrawal atomically",
        decideWdRes.status === 200 && afterWd?.status === "COMPLETED",
        `txStatus=${afterWd?.status}`
      );
    } else {
      record("F4.4/F4.5 Withdrawal test skipped (none pending)", true, "No pending withdrawal");
    }

    // Tier-3 Dispute Arbitration: ALWAYS pauses in PENDING_ADMIN, Admin EDIT_APPROVE settles
    const openIncident = await prisma.incidentReport.findFirst({
      where: { resolvedAt: null },
      include: { order: { select: { id: true, trackingCode: true } } },
    });
    if (openIncident) {
      const evalDispRes = await fetch(
        `${BASE_URL}/api/ai/admin/evaluate-dispute/${openIncident.id}`,
        {
          method: "POST",
          headers: { Cookie: adminCookie },
        }
      );
      const evalDispJson = await evalDispRes.json();
      const stillOpen = await prisma.incidentReport.findUnique({
        where: { id: openIncident.id },
        select: { resolvedAt: true },
      });
      record(
        "F4.6 Tier-3 Dispute AI NEVER auto-settles (pauses in PENDING_ADMIN)",
        evalDispRes.status === 200 &&
          evalDispJson.task?.status === "PENDING_ADMIN" &&
          stillOpen?.resolvedAt === null,
        `taskStatus=${evalDispJson.task?.status}, resolvedAt=${stillOpen?.resolvedAt}`
      );

      const editDecideRes = await fetch(
        `${BASE_URL}/api/ai/admin/tasks/${evalDispJson.task.id}/decide`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: adminCookie },
          body: JSON.stringify({
            decision: "EDIT_APPROVE",
            adminNote: "Admin xác nhận lỗi thời tiết khách quan sau khi xem 4 mốc ảnh.",
            editedArgs: {
              faultParty: "FORCE_MAJEURE",
              damagePercent: 20,
            },
          }),
        }
      );
      const editDecideJson = await editDecideRes.json();
      const settledInc = await prisma.incidentReport.findUnique({
        where: { id: openIncident.id },
        select: { resolvedAt: true, resolvedByAdminId: true, faultParty: true, damagePercent: true },
      });
      record(
        "F4.7 Admin EDIT_APPROVE settles dispute deterministically with audit fields",
        editDecideRes.status === 200 &&
          editDecideJson.task?.status === "EDITED_APPROVED" &&
          settledInc?.resolvedAt !== null &&
          Boolean(settledInc?.resolvedByAdminId) &&
          settledInc?.faultParty === "FORCE_MAJEURE" &&
          settledInc?.damagePercent === 20,
        `taskStatus=${editDecideJson.task?.status}, fault=${settledInc?.faultParty}, dmg=${settledInc?.damagePercent}%`
      );
    } else {
      record("F4.6/F4.7 Dispute test skipped (none open)", true, "No open incident");
    }

    // Verify AiAuditLog rows across all 4 features
    const auditCounts = await prisma.aiAuditLog.groupBy({
      by: ["feature"],
      _count: { _all: true },
    });
    const featuresLogged = new Set(auditCounts.map((a) => a.feature));
    const all4Logged =
      featuresLogged.has("CHAT_TO_ORDER") &&
      featuresLogged.has("POD_VISION") &&
      featuresLogged.has("SUPPORT_COPILOT") &&
      featuresLogged.has("ADMIN_AUTOMATION");
    record(
      "F4.8 AiAuditLog records all 4 AI features cleanly",
      all4Logged,
      `logged=${Array.from(featuresLogged).join(", ")}`
    );
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n=== SUMMARY: ${passed}/${results.length} PASSED ===\n`);

  await prisma.$disconnect();
  if (passed < results.length) {
    process.exit(1);
  }
}

main().catch(async (err) => {
  console.error("Test runner crashed:", err);
  await prisma.$disconnect();
  process.exit(1);
});
