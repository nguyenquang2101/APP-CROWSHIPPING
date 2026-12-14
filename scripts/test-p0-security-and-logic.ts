/**
 * UniWay Automated P0 Security, Concurrency, State Machine & Money Integrity Test Suite
 *
 * Run against a production server (`NODE_ENV=production next start -p 3024`):
 *   bun scripts/test-p0-security-and-logic.ts http://127.0.0.1:3024
 */

import { Database } from "bun:sqlite";

const BASE_URL = (process.argv[2] || "http://127.0.0.1:3024").replace(/\/$/, "");
const SEPAY_SECRET =
  process.env.SEPAY_WEBHOOK_SECRET || "uniway-sepay-local-dev-secret-2026";
const db = new Database("./prisma/dev.db");

// Minimal valid 1x1 PNG buffer for real multipart /api/uploads evidence tests
const TINY_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runCase(id: string, name: string, fn: () => Promise<string>) {
  try {
    const detail = await fn();
    results.push({ id, name, passed: true, detail });
    console.log(`✅ [PASS] ${id} — ${name}: ${detail}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, detail });
    console.error(`❌ [FAIL] ${id} — ${name}: ${detail}`);
  }
}

async function loginAs(email: string, password = "Demo@1234"): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => ({}));
  assert(res.status === 200, `Login failed for ${email}: HTTP ${res.status} ${JSON.stringify(body)}`);
  const setCookie = res.headers.get("set-cookie") || "";
  const match = setCookie.match(/uniway_session=[^;]+/);
  assert(match, `No uniway_session cookie returned for ${email}`);
  return match[0];
}

async function apiJson(
  path: string,
  options: {
    method?: string;
    cookie?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {}
) {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.cookie) headers["Cookie"] = options.cookie;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE_URL}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, json };
}

async function uploadTinyPng(
  category: string,
  cookie?: string,
  extraFields?: Record<string, string>
): Promise<{ status: number; url?: string; error?: string }> {
  const fd = new FormData();
  fd.append("category", category);
  fd.append("file", new File([TINY_PNG_BYTES], "evidence.png", { type: "image/png" }));
  if (extraFields) {
    for (const [k, v] of Object.entries(extraFields)) fd.append(k, v);
  }
  const headers: Record<string, string> = {};
  if (cookie) headers["Cookie"] = cookie;
  const res = await fetch(`${BASE_URL}/api/uploads`, {
    method: "POST",
    headers,
    body: fd,
  });
  const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  return { status: res.status, url: json.url, error: json.error };
}

async function main() {
  console.log(`\n🔐 Running UniWay P0 Security, Concurrency & Money Integrity Suite against ${BASE_URL}\n`);

  const merchantCookie = await loginAs("shop.demo@uniway.vn");
  const studentGoldCookie = await loginAs("sv.hadong@uniway.vn");
  const studentGold2Cookie = await loginAs("sv.dongda@uniway.vn");
  const studentSilverCookie = await loginAs("sv.bachkhoa@uniway.vn");
  const studentPendingCookie = await loginAs("sv.pending1@uniway.vn");
  const adminCookie = await loginAs("admin@uniway.vn");

  const merchantRow = db
    .query("SELECT id FROM User WHERE email = ?")
    .get("shop.demo@uniway.vn") as { id: string };
  const goldStuRow = db
    .query("SELECT id FROM User WHERE email = ?")
    .get("sv.hadong@uniway.vn") as { id: string };
  const silverStuRow = db
    .query("SELECT id FROM User WHERE email = ?")
    .get("sv.bachkhoa@uniway.vn") as { id: string };
  const adminRow = db
    .query("SELECT id FROM User WHERE email = ?")
    .get("admin@uniway.vn") as { id: string };

  // Find active PARTNER_API lockers on Metro 2A (C02, C04, C06, C09, C12) & Metro 3 (S1), plus PUDO_COUNTER
  const partnerM3Origin = db
    .query("SELECT id, code, slotFeeVnd FROM SmartLocker WHERE status = 'ACTIVE' AND integrationMode = 'PARTNER_API' AND lineCode = '2A' ORDER BY stationOrder ASC LIMIT 1")
    .get() as { id: string; code: string; slotFeeVnd: number };
  const partnerM3Dest = db
    .query("SELECT id, code, slotFeeVnd FROM SmartLocker WHERE status = 'ACTIVE' AND integrationMode = 'PARTNER_API' AND lineCode = '2A' AND id != ? ORDER BY stationOrder DESC LIMIT 1")
    .get(partnerM3Origin.id) as { id: string; code: string; slotFeeVnd: number };
  const partnerM2Dest = db
    .query("SELECT id, code, slotFeeVnd FROM SmartLocker WHERE status = 'ACTIVE' AND integrationMode = 'PARTNER_API' AND lineCode = '3' ORDER BY stationOrder ASC LIMIT 1")
    .get() as { id: string; code: string; slotFeeVnd: number };
  const hubS8 = db
    .query("SELECT id, code, slotFeeVnd FROM SmartLocker WHERE code = 'S8'")
    .get() as { id: string; code: string; slotFeeVnd: number };
  const pudoLocker = db
    .query("SELECT id, code, slotFeeVnd FROM SmartLocker WHERE status = 'ACTIVE' AND integrationMode = 'PUDO_COUNTER' LIMIT 1")
    .get() as { id: string; code: string; slotFeeVnd: number };

  assert(partnerM3Origin && partnerM3Dest && partnerM2Dest && hubS8 && pudoLocker, "Seeded lockers missing");

  // Shared uploaded evidence URLs for production tests
  const merchantEvidence = await uploadTinyPng("checkpoints", merchantCookie);
  assert(merchantEvidence.status === 201 && merchantEvidence.url, "Merchant checkpoint PNG upload failed");
  const studentEvidence = await uploadTinyPng("checkpoints", studentGoldCookie);
  assert(studentEvidence.status === 201 && studentEvidence.url, "Student checkpoint PNG upload failed");
  const invoiceEvidence = await uploadTinyPng("invoices", merchantCookie);
  assert(invoiceEvidence.status === 201 && invoiceEvidence.url, "Merchant invoice PNG upload failed");

  // ---------------------------------------------------------------------------
  // T01 [P0-01]: Demo-switch blocked, SePay simulate blocked, 0đ on open signup
  // ---------------------------------------------------------------------------
  await runCase("T01 [P0-01]", "Production blocks demo-switch, SePay simulate, and free 500k signup", async () => {
    const sw = await apiJson("/api/auth/demo-switch", {
      method: "POST",
      body: { role: "ADMIN" },
    });
    assert(sw.status === 403, `Expected demo-switch 403, got ${sw.status}`);

    const uniqEmail = `newshop.${Date.now()}@test.vn`;
    const reg = await apiJson("/api/auth/register", {
      method: "POST",
      body: {
        email: uniqEmail,
        password: "Password123",
        fullName: "Chủ Shop Mới",
        phone: "0912345678",
        role: "MERCHANT",
        dob: "1995-01-01",
        shopName: "Shop Test 0đ",
        shopAddress: "Hà Nội",
      },
    });
    assert(reg.status === 201, `Merchant register failed: ${reg.status}`);
    assert(reg.json.user?.walletBalance === 0, `Expected 0đ starter balance, got ${reg.json.user?.walletBalance}`);

    const topup = await apiJson("/api/merchant/wallet/topup", {
      method: "POST",
      cookie: merchantCookie,
      body: { amountVnd: 100000 },
    });
    assert(topup.status === 201, `Topup create failed: ${topup.status}`);
    const sim = await apiJson(`/api/merchant/wallet/topup/${topup.json.paymentOrder.paymentCode}/simulate`, {
      method: "POST",
      cookie: merchantCookie,
    });
    assert(sim.status === 403, `Expected simulate 403 in production, got ${sim.status}`);
    return `demo-switch=403, signupBalance=0đ, sepaySimulate=403`;
  });

  // ---------------------------------------------------------------------------
  // T02 [P0-02]: Zero OTP leak on /api/lockers & Kiosk AuthN/AuthZ + No trackingCode
  // ---------------------------------------------------------------------------
  await runCase("T02 [P0-02]", "No OTP leak on /api/lockers; Kiosk AuthN/AuthZ & trackingCode blocked", async () => {
    const pub = await apiJson("/api/lockers?orders=true&activeOnly=true");
    assert(pub.status === 200, `GET /api/lockers failed: ${pub.status}`);
    const leaked = (pub.json.lockers as Array<{ pickupOrders?: unknown[]; dropoffOrders?: unknown[] }>).some(
      (l) => (l.pickupOrders?.length || 0) > 0 || (l.dropoffOrders?.length || 0) > 0
    );
    assert(!leaked, "Unauthenticated /api/lockers?orders=true leaked order OTPs!");

    const anonDeposit = await apiJson("/api/kiosk/action", {
      method: "POST",
      body: {
        lockerCode: partnerM3Origin.code,
        actionType: "DEPOSIT_ORIGIN",
        codeInput: "UW-M3-1001",
      },
    });
    assert(anonDeposit.status === 401, `Expected unauth DEPOSIT_ORIGIN 401, got ${anonDeposit.status}`);

    const stuDeposit = await apiJson("/api/kiosk/action", {
      method: "POST",
      cookie: studentGoldCookie,
      body: {
        lockerCode: partnerM3Origin.code,
        actionType: "DEPOSIT_ORIGIN",
        codeInput: "PICK-UW-M3-1001",
      },
    });
    assert(stuDeposit.status === 403, `Expected STUDENT DEPOSIT_ORIGIN 403, got ${stuDeposit.status}`);

    const merchPickup = await apiJson("/api/kiosk/action", {
      method: "POST",
      cookie: merchantCookie,
      body: {
        lockerCode: partnerM3Origin.code,
        actionType: "STUDENT_PICKUP",
        codeInput: "PICK-UW-M3-1001",
      },
    });
    assert(merchPickup.status === 403, `Expected MERCHANT STUDENT_PICKUP 403, got ${merchPickup.status}`);

    const waitingOrder = db
      .query('SELECT trackingCode, dropoffLockerId FROM "Order" WHERE trackingCode = \'UW-M3-1014\'')
      .get() as { trackingCode: string; dropoffLockerId: string };
    const waitLocker = db
      .query("SELECT code FROM SmartLocker WHERE id = ?")
      .get(waitingOrder.dropoffLockerId) as { code: string };

    const stealByTrackingCode = await apiJson("/api/kiosk/action", {
      method: "POST",
      body: {
        lockerCode: waitLocker.code,
        actionType: "RECIPIENT_PICKUP",
        codeInput: waitingOrder.trackingCode,
      },
    });
    assert(
      stealByTrackingCode.status === 404,
      `Expected RECIPIENT_PICKUP by public trackingCode to fail (404), got ${stealByTrackingCode.status}`
    );

    // Also verify Student cannot access Admin API (RBAC)
    const adminCheck = await apiJson("/api/admin/overview", { cookie: studentGoldCookie });
    assert(adminCheck.status === 403, `Expected Student -> /api/admin/overview 403, got ${adminCheck.status}`);

    return `publicOrders=0, anonKiosk=401, wrongRoleKiosk=403, trackingCodePickup=404, studentAdmin=403`;
  });

  // ---------------------------------------------------------------------------
  // T03 [P0-08]: KYC Gate + Concurrent 2-Student Race Condition on Order Accept
  // ---------------------------------------------------------------------------
  await runCase("T03 [P0-08]", "Pending KYC blocked (403) & 2-student concurrent accept race (1x200, 1x409)", async () => {
    const feedOrder = db
      .query('SELECT id, trackingCode FROM "Order" WHERE status = \'DEPOSITED_ORIGIN\' AND isRelay = 0 AND declaredValueVnd <= 300000 LIMIT 1')
      .get() as { id: string; trackingCode: string };
    assert(feedOrder, "No eligible DEPOSITED_ORIGIN order for race test");

    const pendAccept = await apiJson(`/api/student/orders/${feedOrder.id}/accept`, {
      method: "POST",
      cookie: studentPendingCookie,
    });
    assert(pendAccept.status === 403, `Expected PENDING student accept 403, got ${pendAccept.status}`);

    const pendAvail = await apiJson("/api/student/availability", {
      method: "PATCH",
      cookie: studentPendingCookie,
      body: { isAvailable: true },
    });
    assert(pendAvail.status === 403, `Expected PENDING student availability 403, got ${pendAvail.status}`);

    const pendWithdraw = await apiJson("/api/student/wallet/withdraw", {
      method: "POST",
      cookie: studentPendingCookie,
      body: { amountVnd: 50000, bankInfo: "MB 0987654321 TEST" },
    });
    assert(pendWithdraw.status === 403, `Expected PENDING student withdraw 403, got ${pendWithdraw.status}`);

    // Fire 2 verified students concurrently at the SAME order
    const [r1, r2] = await Promise.all([
      apiJson(`/api/student/orders/${feedOrder.id}/accept`, {
        method: "POST",
        cookie: studentGoldCookie,
      }),
      apiJson(`/api/student/orders/${feedOrder.id}/accept`, {
        method: "POST",
        cookie: studentGold2Cookie,
      }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert(
      statuses[0] === 200 && statuses[1] === 409,
      `Race condition failed! Expected [200, 409], got [${statuses.join(", ")}]`
    );

    // Release the winning order so students stay clean for subsequent tests
    const winnerCookie = r1.status === 200 ? studentGoldCookie : studentGold2Cookie;
    const rel = await apiJson(`/api/student/orders/${feedOrder.id}/cancel-bundle-item`, {
      method: "POST",
      cookie: winnerCookie,
      body: { reason: "Cleanup after race test" },
    });
    assert(rel.status === 200, `Cleanup release failed: ${rel.status}`);

    return `pendingKyc=[403,403,403], concurrentAccept=[${statuses.join(",")}]`;
  });

  // ---------------------------------------------------------------------------
  // T04 [P0-11]: Unified Pricing (Both Ends), PUDO 0 Slot Leak, Bulk Cap, Idempotency-Key
  // ---------------------------------------------------------------------------
  let lifecycleOrderId = "";
  let lifecycleOrderCode = "";
  let lifecycleQrPickup = "";
  let lifecycleQrDropoff = "";
  let lifecycleRecipientOtp = "";
  let lifecycleTrackToken = "";
  let lifecycleMerchantFee = 0;

  await runCase("T04 [P0-11]", "Unified pricing (both lockers), PUDO 0 slot leak, bulk cap, order Idempotency-Key", async () => {
    const walletBefore = (
      db.query("SELECT walletBalance FROM User WHERE id = ?").get(merchantRow.id) as { walletBalance: number }
    ).walletBalance;

    const idemKey = `idem-create-${Date.now()}`;
    const payload = {
      pickupLockerId: partnerM3Origin.id,
      dropoffLockerId: partnerM3Dest.id,
      itemTitle: "Hộp tài liệu thử nghiệm P0",
      itemCategory: "BOOKS_DOCS",
      weightKg: 0.5,
      lengthCm: 25,
      widthCm: 18,
      heightCm: 8,
      declaredValueVnd: 350000,
      protectionTier: "BASIC",
      peakLevel: "OFF_PEAK",
      recipientName: "Khách Kiểm Thử P0",
      recipientPhone: "0912345678",
      noProhibited: true,
      noPerishableOrFlammable: true,
      shockproofPacked: true,
      packagingConfirmed: true,
    };

    const c1 = await apiJson("/api/merchant/orders", {
      method: "POST",
      cookie: merchantCookie,
      headers: { "Idempotency-Key": idemKey },
      body: payload,
    });
    assert(c1.status === 201, `Create order failed: ${c1.status} ${JSON.stringify(c1.json)}`);
    const ord = c1.json.order;
    const expectedLockerFee = partnerM3Origin.slotFeeVnd + partnerM3Dest.slotFeeVnd;
    assert(
      ord.lockerFeeVnd === expectedLockerFee,
      `Expected lockerFeeVnd=${expectedLockerFee} (both ends), got ${ord.lockerFeeVnd}`
    );
    assert(
      ord.merchantFeeVnd === ord.rewardVnd + ord.lockerFeeVnd + ord.platformFeeVnd + ord.protectionFeeVnd,
      `Pricing identity broken: ${ord.merchantFeeVnd} != sum`
    );
    assert(ord.platformFeeVnd >= 6000, `Expected positive-margin platformFeeVnd >= 6000, got ${ord.platformFeeVnd}`);

    // Replay same Idempotency-Key -> MUST replay without double debit!
    const c2 = await apiJson("/api/merchant/orders", {
      method: "POST",
      cookie: merchantCookie,
      headers: { "Idempotency-Key": idemKey },
      body: payload,
    });
    assert(c2.status === 201, `Idempotent replay failed: ${c2.status}`);
    assert(c2.headers.get("x-idempotent-replay") === "true", "Missing X-Idempotent-Replay header");
    assert(c2.json.order.id === ord.id, "Idempotent replay created a different order!");

    const walletAfter = (
      db.query("SELECT walletBalance FROM User WHERE id = ?").get(merchantRow.id) as { walletBalance: number }
    ).walletBalance;
    assert(
      walletBefore - walletAfter === ord.merchantFeeVnd,
      `Expected single debit ${ord.merchantFeeVnd}, actual diff ${walletBefore - walletAfter}`
    );

    lifecycleOrderId = ord.id;
    lifecycleOrderCode = ord.trackingCode;
    lifecycleQrPickup = ord.qrPickupCode;
    lifecycleQrDropoff = ord.qrDropoffCode;
    lifecycleRecipientOtp = ord.recipientOtp;
    lifecycleTrackToken = ord.recipientPickupToken;
    lifecycleMerchantFee = ord.merchantFeeVnd;

    // PUDO origin order MUST NOT leak physical LockerSlot
    const pudoAvailBefore = (
      db.query("SELECT availableSlots FROM SmartLocker WHERE id = ?").get(pudoLocker.id) as { availableSlots: number }
    ).availableSlots;
    const pudoCreate = await apiJson("/api/merchant/orders", {
      method: "POST",
      cookie: merchantCookie,
      body: { ...payload, pickupLockerId: pudoLocker.id, dropoffLockerId: partnerM3Dest.id },
    });
    assert(pudoCreate.status === 201, `PUDO order create failed: ${pudoCreate.status}`);
    const pudoAvailAfter = (
      db.query("SELECT availableSlots FROM SmartLocker WHERE id = ?").get(pudoLocker.id) as { availableSlots: number }
    ).availableSlots;
    assert(
      pudoAvailAfter === pudoAvailBefore && pudoCreate.json.order.pickupSlotCode === "QUAY-01",
      `PUDO leaked physical slot! before=${pudoAvailBefore}, after=${pudoAvailAfter}, slot=${pudoCreate.json.order.pickupSlotCode}`
    );

    // DIRECT_EXPRESS + isRelay blocked (400)
    const badCombo = await apiJson("/api/merchant/orders", {
      method: "POST",
      cookie: merchantCookie,
      body: {
        ...payload,
        serviceTier: "DIRECT_EXPRESS",
        isRelay: true,
        transferLockerId: hubS8.id,
        dropoffLockerId: partnerM2Dest.id,
      },
    });
    assert(badCombo.status === 400, `Expected DIRECT_EXPRESS+isRelay 400, got ${badCombo.status}`);

    // Bulk declaredValue > 2M rejected
    const badBulk = await apiJson("/api/merchant/orders/bulk", {
      method: "POST",
      cookie: merchantCookie,
      body: {
        dryRun: true,
        rows: [
          {
            pickupCode: partnerM3Origin.code,
            dropoffCode: partnerM3Dest.code,
            itemTitle: "Hàng vượt trần 3 triệu",
            weightKg: 0.5,
            declaredValueVnd: 3000000,
            recipientName: "Khách",
            recipientPhone: "0912345678",
          },
        ],
      },
    });
    assert(badBulk.status === 200 && badBulk.json.invalidCount === 1, `Bulk >2M was not flagged invalid!`);

    return `lockerFee=${ord.lockerFeeVnd}đ (2 ends), platformFee=${ord.platformFeeVnd}đ, replay=singleDebit, pudoSlotsUnchanged=${pudoAvailAfter}`;
  });

  // ---------------------------------------------------------------------------
  // T05 [P0-11 + P0-02]: Strict State Machine (Mốc 1 -> Mốc 2 -> Mốc 3, zero bypass)
  // ---------------------------------------------------------------------------
  await runCase("T05 [P0-11/02]", "Strict state machine enforces Mốc 1 → Pickup → Mốc 2 → Dropoff", async () => {
    // Deposit Mốc 1 with real uploaded PNG
    const dep = await apiJson("/api/kiosk/action", {
      method: "POST",
      cookie: merchantCookie,
      body: {
        lockerCode: partnerM3Origin.code,
        actionType: "DEPOSIT_ORIGIN",
        codeInput: lifecycleQrPickup,
        checkpointPhotoUrl: merchantEvidence.url,
      },
    });
    assert(dep.status === 200 && dep.json.newStatus === "DEPOSITED_ORIGIN", `Deposit failed: ${dep.status} ${JSON.stringify(dep.json)}`);

    // BYOL endpoint on PARTNER_API / DEPOSITED_ORIGIN MUST reject (400)
    const badByol = await apiJson(`/api/merchant/orders/${lifecycleOrderId}/byol-code`, {
      method: "POST",
      cookie: merchantCookie,
      body: { externalPickupSlot: "B99", externalPickupCode: "999999" },
    });
    assert(badByol.status === 400 || badByol.status === 409, `Expected bad BYOL 400/409, got ${badByol.status}`);

    // Gold student accepts
    const acc = await apiJson(`/api/student/orders/${lifecycleOrderId}/accept`, {
      method: "POST",
      cookie: studentGoldCookie,
    });
    assert(acc.status === 200, `Accept failed: ${acc.status} ${JSON.stringify(acc.json)}`);

    // Attempt verify-seal BEFORE pickup (while MATCHED) -> MUST reject 409!
    const earlySeal = await apiJson(`/api/student/orders/${lifecycleOrderId}/verify-seal`, {
      method: "POST",
      cookie: studentGoldCookie,
      body: { sealPhotoUrl: studentEvidence.url },
    });
    assert(earlySeal.status === 409, `Expected MATCHED->verify-seal 409, got ${earlySeal.status}`);

    // Real pickup (MATCHED -> PICKED_UP)
    const pick = await apiJson("/api/kiosk/action", {
      method: "POST",
      cookie: studentGoldCookie,
      body: {
        lockerCode: partnerM3Origin.code,
        actionType: "STUDENT_PICKUP",
        codeInput: lifecycleQrPickup,
      },
    });
    assert(pick.status === 200 && pick.json.newStatus === "PICKED_UP", `Pickup failed: ${pick.status}`);

    // GPS ping while PICKED_UP MUST NOT silently promote to IN_TRANSIT!
    const gpsPing = await apiJson(`/api/student/orders/${lifecycleOrderId}/gps`, {
      method: "POST",
      cookie: studentGoldCookie,
      body: { lat: 21.0369, lng: 105.7824, accuracyM: 15, speedKmh: 28, isSimulated: true },
    });
    assert(gpsPing.status === 200, `GPS ping failed: ${gpsPing.status}`);
    const statusAfterGps = (
      db.query('SELECT status FROM "Order" WHERE id = ?').get(lifecycleOrderId) as { status: string }
    ).status;
    assert(statusAfterGps === "PICKED_UP", `GPS bypassed Mốc 2! Status became ${statusAfterGps}`);

    // Attempt dropoff while PICKED_UP (skipping Mốc 2) -> MUST reject 409!
    const skipDrop = await apiJson("/api/kiosk/action", {
      method: "POST",
      cookie: studentGoldCookie,
      body: {
        lockerCode: partnerM3Dest.code,
        actionType: "STUDENT_DROPOFF",
        codeInput: lifecycleQrDropoff,
        checkpointPhotoUrl: studentEvidence.url,
      },
    });
    assert(skipDrop.status === 409, `Expected PICKED_UP->STUDENT_DROPOFF 409, got ${skipDrop.status}`);

    // Complete Mốc 2 (PICKED_UP -> IN_TRANSIT)
    const seal = await apiJson(`/api/student/orders/${lifecycleOrderId}/verify-seal`, {
      method: "POST",
      cookie: studentGoldCookie,
      body: { sealPhotoUrl: studentEvidence.url },
    });
    assert(seal.status === 200, `verify-seal failed: ${seal.status} ${JSON.stringify(seal.json)}`);

    // Complete Mốc 3 (IN_TRANSIT -> DROPPED_OFF_DEST)
    const drop = await apiJson("/api/kiosk/action", {
      method: "POST",
      cookie: studentGoldCookie,
      body: {
        lockerCode: partnerM3Dest.code,
        actionType: "STUDENT_DROPOFF",
        codeInput: lifecycleQrDropoff,
        checkpointPhotoUrl: studentEvidence.url,
      },
    });
    assert(drop.status === 200 && drop.json.newStatus === "DROPPED_OFF_DEST", `Dropoff failed: ${drop.status} ${JSON.stringify(drop.json)}`);

    return `earlySeal=409, gpsStayPickedUp=true, skipMoc2Dropoff=409, fullFlow=DROPPED_OFF_DEST`;
  });

  // ---------------------------------------------------------------------------
  // T06 [P0-05]: Escrow Settlement on Completion + Atomic Refund & Slot Release on Cancel
  // ---------------------------------------------------------------------------
  await runCase("T06 [P0-05]", "Escrow settles on completion; Merchant cancel refunds wallet, escrow & slot", async () => {
    const escrowBefore = (
      db.query("SELECT escrowBalance FROM User WHERE id = ?").get(merchantRow.id) as { escrowBalance: number }
    ).escrowBalance;

    const collect = await apiJson("/api/kiosk/action", {
      method: "POST",
      body: {
        lockerCode: partnerM3Dest.code,
        actionType: "RECIPIENT_PICKUP",
        codeInput: lifecycleRecipientOtp,
      },
    });
    assert(collect.status === 200 && collect.json.newStatus === "COMPLETED", `Recipient pickup failed: ${collect.status}`);

    const escrowAfter = (
      db.query("SELECT escrowBalance FROM User WHERE id = ?").get(merchantRow.id) as { escrowBalance: number }
    ).escrowBalance;
    assert(
      escrowBefore - escrowAfter === lifecycleMerchantFee,
      `Escrow not decremented on COMPLETED! before=${escrowBefore}, after=${escrowAfter}, expectedDiff=${lifecycleMerchantFee}`
    );

    // Create a fresh order to test Merchant cancel refund + physical slot restoration
    const slotsBeforeCreate = (
      db.query("SELECT availableSlots FROM SmartLocker WHERE id = ?").get(partnerM3Origin.id) as { availableSlots: number }
    ).availableSlots;
    const cancelOrdRes = await apiJson("/api/merchant/orders", {
      method: "POST",
      cookie: merchantCookie,
      body: {
        pickupLockerId: partnerM3Origin.id,
        dropoffLockerId: partnerM3Dest.id,
        itemTitle: "Đơn kiểm thử hủy hoàn ký quỹ",
        itemCategory: "BOOKS_DOCS",
        weightKg: 0.6,
        lengthCm: 20,
        widthCm: 15,
        heightCm: 8,
        declaredValueVnd: 200000,
        protectionTier: "BASIC",
        peakLevel: "OFF_PEAK",
        recipientName: "Khách Hủy",
        recipientPhone: "0912345678",
        noProhibited: true,
        noPerishableOrFlammable: true,
        shockproofPacked: true,
        packagingConfirmed: true,
      },
    });
    assert(cancelOrdRes.status === 201, "Cancel test order creation failed");
    const cancelOrd = cancelOrdRes.json.order;

    const mBeforeCancel = db
      .query("SELECT walletBalance, escrowBalance FROM User WHERE id = ?")
      .get(merchantRow.id) as { walletBalance: number; escrowBalance: number };

    const cancelRes = await apiJson(`/api/student/orders/${cancelOrd.id}/cancel-bundle-item`, {
      method: "POST",
      cookie: merchantCookie,
      body: { reason: "Khách hủy đơn trước khi gửi tủ" },
    });
    assert(cancelRes.status === 200, `Merchant cancel failed: ${cancelRes.status} ${JSON.stringify(cancelRes.json)}`);

    const mAfterCancel = db
      .query("SELECT walletBalance, escrowBalance FROM User WHERE id = ?")
      .get(merchantRow.id) as { walletBalance: number; escrowBalance: number };
    const slotsAfterCancel = (
      db.query("SELECT availableSlots FROM SmartLocker WHERE id = ?").get(partnerM3Origin.id) as { availableSlots: number }
    ).availableSlots;

    assert(
      mAfterCancel.walletBalance - mBeforeCancel.walletBalance === cancelOrd.merchantFeeVnd,
      `Cancel did not refund walletBalance! diff=${mAfterCancel.walletBalance - mBeforeCancel.walletBalance}`
    );
    assert(
      mBeforeCancel.escrowBalance - mAfterCancel.escrowBalance === cancelOrd.merchantFeeVnd,
      `Cancel did not decrement escrowBalance!`
    );
    assert(
      slotsAfterCancel === slotsBeforeCreate,
      `Cancel leaked LockerSlot! beforeCreate=${slotsBeforeCreate}, afterCancel=${slotsAfterCancel}`
    );

    return `settledEscrow=-${lifecycleMerchantFee}đ, cancelRefund=+${cancelOrd.merchantFeeVnd}đ, slotRestored=${slotsAfterCancel}`;
  });

  // ---------------------------------------------------------------------------
  // T07 [P0-04]: Zero 200% Double-Payout on Post-Release Dispute & Immutable Verdict
  // ---------------------------------------------------------------------------
  await runCase("T07 [P0-04]", "No dispute on DROPPED_OFF_DEST; 0đ double-payout on acquittal; immutable verdict", async () => {
    // 1. Dispute on DROPPED_OFF_DEST MUST return 409
    const waitRow = db
      .query('SELECT recipientPickupToken FROM "Order" WHERE trackingCode = \'UW-M3-1014\'')
      .get() as { recipientPickupToken: string };
    const buyerDisputeUpload = await uploadTinyPng("disputes", undefined, {
      trackToken: lifecycleTrackToken,
    });
    assert(buyerDisputeUpload.status === 201 && buyerDisputeUpload.url, "Buyer Mốc 4 upload via secret token failed");

    const prePickupDispute = await apiJson(`/api/track/${encodeURIComponent(waitRow.recipientPickupToken)}/dispute`, {
      method: "POST",
      body: {
        issueType: "WET_BOX",
        photoUrl: buyerDisputeUpload.url,
        description: "Thử khiếu nại trước khi mở tủ lấy hàng",
      },
    });
    assert(prePickupDispute.status === 409, `Expected DROPPED_OFF_DEST dispute 409, got ${prePickupDispute.status}`);

    // 2. Open dispute on Gold student's COMPLETED order (already payoutStatus === 'RELEASED')
    const disputeRes = await apiJson(`/api/track/${encodeURIComponent(lifecycleTrackToken)}/dispute`, {
      method: "POST",
      body: {
        issueType: "INNER_DAMAGE",
        photoUrl: buyerDisputeUpload.url,
        description: "Vỏ nguyên vẹn nhưng đồ bên trong bị lỏng ốc vít",
      },
    });
    assert(disputeRes.status === 201, `Post-release dispute failed: ${disputeRes.status} ${JSON.stringify(disputeRes.json)}`);

    const ordPostDispute = db
      .query('SELECT payoutStatus FROM "Order" WHERE id = ?')
      .get(lifecycleOrderId) as { payoutStatus: string };
    assert(
      ordPostDispute.payoutStatus === "RELEASED_DISPUTED",
      `Expected RELEASED_DISPUTED, got ${ordPostDispute.payoutStatus}`
    );

    const stuBalBefore = (
      db.query("SELECT walletBalance FROM User WHERE id = ?").get(goldStuRow.id) as { walletBalance: number }
    ).walletBalance;

    // 3. Admin acquits student (MERCHANT_PACKAGING -> restoreStudentReward: true)
    const incidentId = disputeRes.json.incident.id;
    const verdict = await apiJson(`/api/incidents/${incidentId}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { faultParty: "MERCHANT_PACKAGING", damagePercent: 0 },
    });
    assert(verdict.status === 200, `Admin verdict failed: ${verdict.status} ${JSON.stringify(verdict.json)}`);

    const stuBalAfter = (
      db.query("SELECT walletBalance FROM User WHERE id = ?").get(goldStuRow.id) as { walletBalance: number }
    ).walletBalance;
    assert(
      stuBalAfter === stuBalBefore,
      `DOUBLE PAYOUT DETECTED! before=${stuBalBefore}, after=${stuBalAfter}`
    );

    const incRow = db
      .query("SELECT resolvedByAdminId FROM IncidentReport WHERE id = ?")
      .get(incidentId) as { resolvedByAdminId: string | null };
    assert(incRow.resolvedByAdminId === adminRow.id, "resolvedByAdminId not recorded!");

    // 4. Attempting legacy Mode B or re-resolving MUST fail (400 / 409)
    const legacyOverwrite = await apiJson(`/api/incidents/${incidentId}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { status: "OPEN", resolutionNote: "Ghi đè" },
    });
    assert(legacyOverwrite.status === 400, `Expected legacy Mode B 400, got ${legacyOverwrite.status}`);

    const reVerdict = await apiJson(`/api/incidents/${incidentId}`, {
      method: "PATCH",
      cookie: adminCookie,
      body: { faultParty: "RECEIVER_INVALID", damagePercent: 0 },
    });
    assert(reVerdict.status === 409, `Expected re-verdict 409, got ${reVerdict.status}`);

    return `prePickupDispute=409, payoutStatus=RELEASED_DISPUTED, extraCredit=0đ, reVerdict=409`;
  });

  // ---------------------------------------------------------------------------
  // T08 [P0-03]: Custody Safety (DEST_LOCKER -> REROUTING_FALLBACK) & Reject-Pickup OVERWEIGHT + Slot Re-Deposit
  // ---------------------------------------------------------------------------
  await runCase("T08 [P0-03]", "DEST_LOCKER keeps custody (REROUTING_FALLBACK); PICKED_UP reject re-occupies slot", async () => {
    const mkOrder = async (title: string) => {
      const r = await apiJson("/api/merchant/orders", {
        method: "POST",
        cookie: merchantCookie,
        body: {
          pickupLockerId: partnerM3Origin.id,
          dropoffLockerId: partnerM3Dest.id,
          itemTitle: title,
          itemCategory: "BOOKS_DOCS",
          weightKg: 0.7,
          lengthCm: 22,
          widthCm: 16,
          heightCm: 8,
          declaredValueVnd: 250000,
          protectionTier: "BASIC",
          peakLevel: "OFF_PEAK",
          recipientName: "Khách Custody",
          recipientPhone: "0912345678",
          noProhibited: true,
          noPerishableOrFlammable: true,
          shockproofPacked: true,
          packagingConfirmed: true,
        },
      });
      assert(r.status === 201, "Custody test order create failed");
      const o = r.json.order;
      const d = await apiJson("/api/kiosk/action", {
        method: "POST",
        cookie: merchantCookie,
        body: {
          lockerCode: partnerM3Origin.code,
          actionType: "DEPOSIT_ORIGIN",
          codeInput: o.qrPickupCode,
          checkpointPhotoUrl: merchantEvidence.url,
        },
      });
      assert(d.status === 200, "Custody test deposit failed");
      const a = await apiJson(`/api/student/orders/${o.id}/accept`, {
        method: "POST",
        cookie: studentGoldCookie,
      });
      assert(a.status === 200, "Custody test accept failed");
      const p = await apiJson("/api/kiosk/action", {
        method: "POST",
        cookie: studentGoldCookie,
        body: {
          lockerCode: partnerM3Origin.code,
          actionType: "STUDENT_PICKUP",
          codeInput: o.qrPickupCode,
        },
      });
      assert(p.status === 200, "Custody test pickup failed");
      return o;
    };

    // Part A: Reject-pickup with OVERWEIGHT while PICKED_UP MUST re-occupy an origin LockerSlot
    const ordReject = await mkOrder("Kiện kiểm thử vượt cân 2.8kg");
    const trustBefore = (
      db.query("SELECT trustScore FROM User WHERE id = ?").get(goldStuRow.id) as { trustScore: number }
    ).trustScore;

    const rejRes = await apiJson(`/api/student/orders/${ordReject.id}/reject-pickup`, {
      method: "POST",
      cookie: studentGoldCookie,
      body: {
        photoUrl: studentEvidence.url,
        conditionStatus: "OVERWEIGHT",
        note: "Cân thực tế tại tủ đi nặng 2.8 kg vượt ngưỡng 2.0 kg",
      },
    });
    assert(rejRes.status === 200, `reject-pickup OVERWEIGHT failed: ${rejRes.status} ${JSON.stringify(rejRes.json)}`);
    const reoccupiedSlot = db
      .query("SELECT status, slotCode FROM LockerSlot WHERE currentOrderId = ? AND lockerId = ?")
      .get(ordReject.id, partnerM3Origin.id) as { status: string; slotCode: string } | null;
    assert(
      reoccupiedSlot && reoccupiedSlot.status === "OCCUPIED",
      `Origin slot was NOT re-occupied when rejecting in PICKED_UP!`
    );
    const trustAfter = (
      db.query("SELECT trustScore FROM User WHERE id = ?").get(goldStuRow.id) as { trustScore: number }
    ).trustScore;
    assert(trustAfter === trustBefore, `Student trustScore penalized on Mốc 2 rejection!`);

    // Part B: Emergency release on DEST_LOCKER while IN_TRANSIT MUST preserve studentId & GPS, 0đ early stipend
    const ordEmerg = await mkOrder("Kiện kiểm thử tủ đích lỗi");
    const seal = await apiJson(`/api/student/orders/${ordEmerg.id}/verify-seal`, {
      method: "POST",
      cookie: studentGoldCookie,
      body: { sealPhotoUrl: studentEvidence.url },
    });
    assert(seal.status === 200, "Emergency test seal failed");

    const emerg = await apiJson(`/api/student/orders/${ordEmerg.id}/emergency-release`, {
      method: "POST",
      cookie: studentGoldCookie,
      body: {
        faultStage: "DEST_LOCKER",
        reasonCode: "DEST_LOCKER_FULL",
        photoUrl: studentEvidence.url,
        note: "Tủ đích báo đầy hết ngăn trống",
      },
    });
    assert(emerg.status === 200, `DEST_LOCKER emergency failed: ${emerg.status} ${JSON.stringify(emerg.json)}`);
    const ordEmergRow = db
      .query('SELECT status, studentId, gpsActive, stipendPaidVnd, fallbackLockerId FROM "Order" WHERE id = ?')
      .get(ordEmerg.id) as {
      status: string;
      studentId: string | null;
      gpsActive: number;
      stipendPaidVnd: number;
      fallbackLockerId: string | null;
    };
    assert(ordEmergRow.status === "REROUTING_FALLBACK", `Expected REROUTING_FALLBACK, got ${ordEmergRow.status}`);
    assert(ordEmergRow.studentId === goldStuRow.id, `Custody LOST! studentId=${ordEmergRow.studentId}`);
    assert(ordEmergRow.gpsActive === 1, "GPS was turned off while student still holds parcel!");
    assert(ordEmergRow.stipendPaidVnd === 0, "Stipend paid prematurely before fallback dropoff!");
    assert(ordEmergRow.fallbackLockerId, "No fallback locker assigned!");

    return `rejectOverweightSlotReoccupied=${reoccupiedSlot.slotCode}, destEmergency=REROUTING_FALLBACK(studentId kept, stipend=0đ)`;
  });

  // ---------------------------------------------------------------------------
  // T09 [P0-06]: Relay OrderLeg Per-Leg Pending Hold & Auto-Release
  // ---------------------------------------------------------------------------
  await runCase("T09 [P0-06]", "Relay Leg 1 SILVER student sets per-leg PENDING_HOLD & auto-releases on maturity", async () => {
    const relayRes = await apiJson("/api/merchant/orders", {
      method: "POST",
      cookie: merchantCookie,
      body: {
        pickupLockerId: partnerM3Origin.id,
        dropoffLockerId: partnerM2Dest.id,
        isRelay: true,
        transferLockerId: hubS8.id,
        itemTitle: "Đơn Tiếp sức 2 chặng kiểm thử payout",
        itemCategory: "BOOKS_DOCS",
        weightKg: 0.8,
        lengthCm: 24,
        widthCm: 16,
        heightCm: 8,
        declaredValueVnd: 250000,
        protectionTier: "BASIC",
        peakLevel: "OFF_PEAK",
        recipientName: "Khách Tiếp Sức",
        recipientPhone: "0912345678",
        noProhibited: true,
        noPerishableOrFlammable: true,
        shockproofPacked: true,
        packagingConfirmed: true,
      },
    });
    assert(relayRes.status === 201, `Relay create failed: ${relayRes.status}`);
    const rOrd = relayRes.json.order;
    const leg1 = rOrd.legs.find((l: { legNumber: number }) => l.legNumber === 1);
    assert(leg1, "Relay leg 1 missing");

    const dep = await apiJson("/api/kiosk/action", {
      method: "POST",
      cookie: merchantCookie,
      body: {
        lockerCode: partnerM3Origin.code,
        actionType: "DEPOSIT_ORIGIN",
        codeInput: rOrd.qrPickupCode,
        checkpointPhotoUrl: merchantEvidence.url,
      },
    });
    assert(dep.status === 200, "Relay deposit failed");

    const silverUpload = await uploadTinyPng("checkpoints", studentSilverCookie);
    assert(silverUpload.status === 201 && silverUpload.url, "Silver upload failed");

    const acc = await apiJson(`/api/student/orders/${rOrd.id}/accept`, {
      method: "POST",
      cookie: studentSilverCookie,
      body: { legId: leg1.id },
    });
    assert(acc.status === 200, `Silver relay accept failed: ${acc.status}`);

    const pick = await apiJson("/api/kiosk/action", {
      method: "POST",
      cookie: studentSilverCookie,
      body: {
        lockerCode: partnerM3Origin.code,
        actionType: "STUDENT_PICKUP",
        codeInput: leg1.qrPickupCode,
      },
    });
    assert(pick.status === 200, "Relay leg 1 pickup failed");

    const seal = await apiJson(`/api/student/orders/${rOrd.id}/verify-seal`, {
      method: "POST",
      cookie: studentSilverCookie,
      body: { legId: leg1.id, sealPhotoUrl: silverUpload.url },
    });
    assert(seal.status === 200, "Relay leg 1 seal failed");

    const silverBefore = db
      .query("SELECT walletBalance, pendingBalance FROM User WHERE id = ?")
      .get(silverStuRow.id) as { walletBalance: number; pendingBalance: number };

    const drop = await apiJson("/api/kiosk/action", {
      method: "POST",
      cookie: studentSilverCookie,
      body: {
        lockerCode: hubS8.code,
        actionType: "STUDENT_DROPOFF",
        codeInput: leg1.qrDropoffCode,
        checkpointPhotoUrl: silverUpload.url,
      },
    });
    assert(drop.status === 200, `Relay leg 1 dropoff failed: ${drop.status} ${JSON.stringify(drop.json)}`);

    const legRow = db
      .query("SELECT payoutStatus, payoutReleaseAt, rewardVnd FROM OrderLeg WHERE id = ?")
      .get(leg1.id) as { payoutStatus: string; payoutReleaseAt: number | null; rewardVnd: number };
    assert(legRow.payoutStatus === "PENDING_HOLD" && legRow.payoutReleaseAt, `Leg 1 payoutStatus not PENDING_HOLD: ${JSON.stringify(legRow)}`);

    // Backdate payoutReleaseAt by 3 hours to test automatic maturity release
    const threeHoursAgo = Date.now() - 3 * 3600 * 1000;
    db.query("UPDATE OrderLeg SET payoutReleaseAt = ? WHERE id = ?").run(threeHoursAgo, leg1.id);

    const dash = await apiJson("/api/student/dashboard", { cookie: studentSilverCookie });
    assert(dash.status === 200, `Silver dashboard failed: ${dash.status}`);

    const legAfter = db
      .query("SELECT payoutStatus FROM OrderLeg WHERE id = ?")
      .get(leg1.id) as { payoutStatus: string };
    const silverAfter = db
      .query("SELECT walletBalance, pendingBalance FROM User WHERE id = ?")
      .get(silverStuRow.id) as { walletBalance: number; pendingBalance: number };

    assert(legAfter.payoutStatus === "RELEASED", `Expected Leg 1 RELEASED after maturity, got ${legAfter.payoutStatus}`);
    assert(
      silverAfter.walletBalance >= silverBefore.walletBalance + legRow.rewardVnd,
      `Expected walletBalance to increase by at least ${legRow.rewardVnd}`
    );

    return `leg1PendingHold->RELEASED, released=+${legRow.rewardVnd}đ`;
  });

  // ---------------------------------------------------------------------------
  // T10 [P0-07]: Public Track Redaction, 403 on Public Code Mutations, Funded Return, No Proxy OTP in Audit
  // ---------------------------------------------------------------------------
  await runCase("T10 [P0-07]", "Public track redacts OTP/token, blocks public mutations (403), funds return atomically", async () => {
    const pubTrack = await apiJson("/api/track/UW-M3-1014");
    assert(pubTrack.status === 200, `GET /api/track/UW-M3-1014 failed: ${pubTrack.status}`);
    assert(
      pubTrack.json.requiresPhoneVerification === true &&
        pubTrack.json.order.recipientOtp === null &&
        pubTrack.json.order.recipientPickupToken === null,
      "Public trackingCode response leaked OTP or secret token!"
    );

    // Mutations using public trackingCode MUST all return 403
    const completedCode = "UW-2A-1015";
    const [m1, m2, m3, m4] = await Promise.all([
      apiJson(`/api/track/${completedCode}/confirm`, { method: "POST" }),
      apiJson(`/api/track/${completedCode}/return`, {
        method: "POST",
        body: { returnLockerId: partnerM3Origin.id, returnReason: "Thử trả hàng trái phép" },
      }),
      apiJson(`/api/track/${completedCode}/proxy`, {
        method: "POST",
        body: { proxyRecipientName: "Kẻ gian" },
      }),
      apiJson(`/api/track/${completedCode}/dispute`, {
        method: "POST",
        body: { issueType: "WET_BOX", photoUrl: studentEvidence.url, description: "Thử mở tranh chấp trái phép" },
      }),
    ]);
    assert(
      m1.status === 403 && m2.status === 403 && m3.status === 403 && m4.status === 403,
      `Expected all 4 public-code mutations 403, got [${m1.status}, ${m2.status}, ${m3.status}, ${m4.status}]`
    );

    // Phone last4 unlock works cleanly
    const waitDb = db
      .query('SELECT recipientPhoneLast4, recipientPickupToken FROM "Order" WHERE trackingCode = \'UW-M3-1014\'')
      .get() as { recipientPhoneLast4: string; recipientPickupToken: string };
    const unlocked = await apiJson(`/api/track/UW-M3-1014?last4=${waitDb.recipientPhoneLast4}`);
    assert(
      unlocked.status === 200 &&
        unlocked.json.isVerifiedRecipient === true &&
        unlocked.json.order.recipientOtp,
      "Valid last4 did not unlock recipient view!"
    );

    // Proxy OTP must NOT appear in LockerAuditLog.note
    const proxyRes = await apiJson(`/api/track/${encodeURIComponent(waitDb.recipientPickupToken)}/proxy`, {
      method: "POST",
      body: { proxyRecipientName: "Nguyễn Văn An" },
    });
    assert(proxyRes.status === 201 && proxyRes.json.proxyOtp, `Proxy creation failed: ${proxyRes.status}`);
    const latestAudit = db
      .query("SELECT note FROM LockerAuditLog WHERE action = 'PROXY_AUTHORIZED' ORDER BY createdAt DESC LIMIT 1")
      .get() as { note: string };
    assert(
      !latestAudit.note.includes(proxyRes.json.proxyOtp),
      `Plaintext proxyOtp leaked into LockerAuditLog.note!`
    );

    // Return via secret token atomically debits Merchant wallet & blocks duplicate return (409)
    const compDb = db
      .query('SELECT id, merchantId, recipientPickupToken FROM "Order" WHERE trackingCode = \'UW-2A-1015\'')
      .get() as { id: string; merchantId: string; recipientPickupToken: string };
    // Ensure clean parent (delete any seeded return pointing to UW-2A-1015 if present)
    db.query('DELETE FROM "Order" WHERE parentOrderId = ?').run(compDb.id);

    const merchBeforeRet = db
      .query("SELECT walletBalance, escrowBalance FROM User WHERE id = ?")
      .get(compDb.merchantId) as { walletBalance: number; escrowBalance: number };

    const retRes = await apiJson(`/api/track/${encodeURIComponent(compDb.recipientPickupToken)}/return`, {
      method: "POST",
      body: { returnLockerId: partnerM3Origin.id, returnReason: "Đổi size áo sang size L" },
    });
    assert(retRes.status === 201, `Funded return failed: ${retRes.status} ${JSON.stringify(retRes.json)}`);
    const retFee = retRes.json.returnOrder.merchantFeeVnd;

    const merchAfterRet = db
      .query("SELECT walletBalance, escrowBalance FROM User WHERE id = ?")
      .get(compDb.merchantId) as { walletBalance: number; escrowBalance: number };
    assert(
      merchBeforeRet.walletBalance - merchAfterRet.walletBalance === retFee &&
        merchAfterRet.escrowBalance - merchBeforeRet.escrowBalance === retFee,
      `Return did not debit wallet & credit escrow! fee=${retFee}`
    );

    const dupRet = await apiJson(`/api/track/${encodeURIComponent(compDb.recipientPickupToken)}/return`, {
      method: "POST",
      body: { returnLockerId: partnerM3Origin.id, returnReason: "Thử tạo đơn trả trùng lặp" },
    });
    assert(dupRet.status === 409, `Expected duplicate return 409, got ${dupRet.status}`);

    return `publicMutations=[403x4], proxyAuditRedacted=true, returnEscrowDebited=${retFee}đ, dupReturn=409`;
  });

  // ---------------------------------------------------------------------------
  // T11 [P0-09 + P0-10 + Webhook/Withdraw Idempotency]
  // ---------------------------------------------------------------------------
  await runCase("T11 [P0-09/10]", "Uploads AuthZ (401/403), Anti-SSRF (400), SePay & Withdraw Idempotency", async () => {
    // 1. Private uploads AuthZ
    const anonImg = await fetch(`${BASE_URL}${merchantEvidence.url}`);
    assert(anonImg.status === 401, `Expected unauth GET upload 401, got ${anonImg.status}`);

    const stuInvoice = await fetch(`${BASE_URL}${invoiceEvidence.url}`, {
      headers: { Cookie: studentGoldCookie },
    });
    assert(stuInvoice.status === 403, `Expected STUDENT GET merchant invoice 403, got ${stuInvoice.status}`);

    const adminImg = await fetch(`${BASE_URL}${invoiceEvidence.url}`, {
      headers: { Cookie: adminCookie },
    });
    assert(adminImg.status === 200, `Expected ADMIN GET invoice 200, got ${adminImg.status}`);
    assert(
      (adminImg.headers.get("cache-control") || "").includes("private"),
      `Expected private Cache-Control, got ${adminImg.headers.get("cache-control")}`
    );

    // 2. Anti-SSRF on Webhook Save & Test
    const ssrf1 = await apiJson("/api/merchant/integrations", {
      method: "POST",
      cookie: merchantCookie,
      body: { action: "SAVE_WEBHOOK", webhookUrl: "http://127.0.0.1:3024/api/lockers" },
    });
    assert(ssrf1.status === 400, `Expected SSRF loopback 400, got ${ssrf1.status}`);

    const ssrf2 = await apiJson("/api/merchant/integrations/test", {
      method: "POST",
      cookie: merchantCookie,
      body: { webhookUrl: "http://169.254.169.254/latest/meta-data/" },
    });
    assert(ssrf2.status === 400, `Expected SSRF metadata IP 400, got ${ssrf2.status}`);

    // 3. SePay Webhook Idempotency (replay same externalTxId -> credit ONLY ONCE)
    const topup = await apiJson("/api/merchant/wallet/topup", {
      method: "POST",
      cookie: merchantCookie,
      body: { amountVnd: 150000 },
    });
    const payCode = topup.json.paymentOrder.paymentCode;
    const balBeforeSepay = (
      db.query("SELECT walletBalance FROM User WHERE id = ?").get(merchantRow.id) as { walletBalance: number }
    ).walletBalance;

    const sepayBody = {
      id: Date.now(),
      gateway: "MBBank",
      transactionDate: "2026-12-12 20:00:00",
      accountNumber: "0369998888",
      code: payCode,
      content: `NAP VI ${payCode}`,
      transferType: "in",
      transferAmount: 150000,
      referenceCode: `FT${Date.now()}`,
    };
    const [wh1, wh2] = await Promise.all([
      apiJson("/api/webhooks/sepay", {
        method: "POST",
        headers: { Authorization: `Apikey ${SEPAY_SECRET}` },
        body: sepayBody,
      }),
      apiJson("/api/webhooks/sepay", {
        method: "POST",
        headers: { Authorization: `Apikey ${SEPAY_SECRET}` },
        body: sepayBody,
      }),
    ]);
    assert(wh1.status === 200 && wh2.status === 200, `SePay webhook failed: ${wh1.status}, ${wh2.status}`);
    const balAfterSepay = (
      db.query("SELECT walletBalance FROM User WHERE id = ?").get(merchantRow.id) as { walletBalance: number }
    ).walletBalance;
    assert(
      balAfterSepay - balBeforeSepay === 150000,
      `SePay double-credit! Expected +150000, got +${balAfterSepay - balBeforeSepay}`
    );

    // 4. Student Withdrawal Idempotency-Key
    const gold2Row = db
      .query("SELECT id, walletBalance FROM User WHERE email = 'sv.dongda@uniway.vn'")
      .get() as { id: string; walletBalance: number };
    db.query("DELETE FROM WalletTransaction WHERE userId = ? AND type = 'WITHDRAWAL_REQUEST' AND status = 'PENDING'").run(gold2Row.id);

    const wIdem = `idem-withdraw-${Date.now()}`;
    const w1 = await apiJson("/api/student/wallet/withdraw", {
      method: "POST",
      cookie: studentGold2Cookie,
      headers: { "Idempotency-Key": wIdem },
      body: { amountVnd: 50000, bankInfo: "Techcombank 19036882209011" },
    });
    const w2 = await apiJson("/api/student/wallet/withdraw", {
      method: "POST",
      cookie: studentGold2Cookie,
      headers: { "Idempotency-Key": wIdem },
      body: { amountVnd: 50000, bankInfo: "Techcombank 19036882209011" },
    });
    assert(w1.status === 201 && w2.status === 201, `Withdraw idempotency failed: ${w1.status}, ${w2.status}`);
    assert(w2.headers.get("x-idempotent-replay") === "true", "Withdraw replay missing header");
    const gold2After = (
      db.query("SELECT walletBalance FROM User WHERE id = ?").get(gold2Row.id) as { walletBalance: number }
    ).walletBalance;
    assert(
      gold2Row.walletBalance - gold2After === 50000,
      `Withdraw double-debited! diff=${gold2Row.walletBalance - gold2After}`
    );

    return `uploads=[401,403,200/private], ssrf=[400,400], sepayCredit=+150000đ(1x), withdrawDebit=-50000đ(1x)`;
  });

  // Summary
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\n============================================================`);
  console.log(`UNIWAY P0 TEST SUMMARY: ${passed}/${results.length} PASSED · ${failed} FAILED`);
  console.log(`============================================================\n`);

  db.close();
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("FATAL TEST ERROR:", err);
  db.close();
  process.exit(1);
});
