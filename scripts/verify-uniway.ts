// Run with Bun against the local server seeded on prisma/uniway-check.db.
// Claims one demo parcel and rejects a test withdrawal, restoring the test balance.
import assert from "node:assert/strict";
import { Database } from "bun:sqlite";
const site = "http://localhost:3000";
let checks = 0;
function pass(test: string) {
  checks++;
  console.log("PASS", test);
}
async function request(path: string, cookie = "", body?: object, method = "POST") {
  const r = await fetch(site + path, {
    method: body ? method : "GET",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  assert(r.status < 500, path + " HTTP " + r.status);
  return r;
}
async function login(email: string) {
  const res = await request("/api/auth/login", "", {
    email: email + "@uniway.vn",
    password: "Demo@1234",
  });
  assert.equal(res.status, 200, "seed login " + email);
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  assert(cookie);
  return cookie;
}
async function main() {
  for (const path of [
    "/",
    "/login",
    "/student",
    "/merchant",
    "/track",
    "/track/UW-M3-1014",
    "/map",
    "/kiosk",
    "/pudo",
    "/admin",
  ]) {
    const r = await request(path);
    assert.equal(r.status, 200);
    assert(!r.redirected);
    await r.text();
    pass(path + " 200");
  }
  const admin = await request("/api/admin/overview");
  assert([401, 403].includes(admin.status));
  pass("Admin không có phiên " + admin.status);
  const db = new Database("prisma/uniway-check.db", { readonly: true });
  try {
    const sample = db.query("SELECT id FROM SmartLocker WHERE code='S1'").get() as {
      id: string;
    } | null;
    const stations = (await (await request("/api/lockers")).json()) as {
      lockers: { id: string; code: string }[];
    };
    assert(
      sample && stations.lockers.some((x) => x.id === sample.id),
      "Máy chủ chưa dùng đúng bản dữ liệu kiểm thử, dừng trước các thao tác ghi.",
    );
    const from = sample.id,
      to = stations.lockers.find((l) => l.code === "S6")!.id;
    const merchant = await login("shop.demo");
    const students = await Promise.all(["sv.bachkhoa", "sv.dongda"].map(login));
    const denied = await request("/api/admin/overview", merchant);
    assert.equal(denied.status, 403);
    pass("Cửa hàng không thể xem quản trị");
    const body = {
      pickupLockerId: from,
      dropoffLockerId: to,
      itemTitle: "Sách kỹ năng",
      itemCategory: "BOOKS_DOCS",
      lengthCm: 20,
      widthCm: 14,
      heightCm: 5,
      declaredValueVnd: 50000,
      recipientName: "Khách mẫu",
      recipientPhone: "0900000000",
      noProhibited: true,
      noPerishableOrFlammable: true,
      shockproofPacked: true,
      packagingConfirmed: true,
    };
    for (const [payload, pattern] of [
      [{ weightKg: 2.01 }, /2 kg/],
      [{ weightKg: 1, extraDropoffs: [{ ...body, weightKg: 1.001 }] }, /2 kg/],
      [{ weightKg: 0.4, codAmount: 50000 }, /COD/],
    ] as const) {
      const r = await request("/api/merchant/orders", merchant, { ...body, ...payload });
      assert.equal(r.status, 400);
      const msg = ((await r.json()) as { error: string }).error;
      assert.match(msg, pattern);
      pass(msg);
    }
    const ai = await request("/api/ai/merchant/parse-order", merchant, {
      rawMessage: "Gửi sách 500g tới ga Cầu Giấy, người nhận An.",
    });
    const draft = (await ai.json()) as { mode: string; draft?: { estimatedWeightKg: number } };
    assert(ai.ok && draft.mode && draft.draft?.estimatedWeightKg);
    pass("Trợ lý " + draft.mode);
    const track = (await (await request("/api/track/UW-2A-1015")).json()) as {
      order: {
        status: string;
        locationPings: unknown[];
        lastGpsAt: string | null;
        trackingEvents: { lat: number | null; lng: number | null }[];
        recipientPickupToken: string | null;
        recipientOtp: string | null;
      };
    };
    assert.equal(track.order.status, "COMPLETED");
    assert(
      !track.order.locationPings.length &&
        !track.order.lastGpsAt &&
        !track.order.recipientPickupToken &&
        !track.order.recipientOtp &&
        track.order.trackingEvents.every((e) => e.lat === null && e.lng === null),
    );
    assert(!/passwordHash|walletBalance|studentPhone/.test(JSON.stringify(track)));
    pass("Tra cứu đã hoàn tất không có hành trình GPS hoặc mã nhận");
    const candidates = db
      .query(
        "SELECT id,trackingCode FROM \"Order\" WHERE status='DEPOSITED_ORIGIN' AND studentId IS NULL AND isRelay=0 AND isZeroCod=1 AND declaredValueVnd<=1000000 AND weightKg<=0.85 ORDER BY weightKg",
      )
      .all() as { id: string; trackingCode: string }[];
    const candidate = candidates[0];
    assert(candidate, "Cần seed lại dữ liệu kiểm thử");
    const path = "/api/student/orders/" + candidate.id + "/accept";
    const responses = await Promise.all(students.map((cookie) => request(path, cookie, {})));
    const codes = responses.map((r) => r.status).sort();
    assert.deepEqual(
      codes,
      [200, 409],
      JSON.stringify(
        await Promise.all(
          responses.map((r) =>
            r
              .clone()
              .json()
              .then((v: { error?: string }) => v.error),
          ),
        ),
      ),
    );
    const persisted = db
      .query('SELECT status,studentId FROM "Order" WHERE id=?')
      .get(candidate.id) as { status: string; studentId: string };
    assert(persisted.studentId && persisted.status === "MATCHED");
    pass("Hai sinh viên nhận " + candidate.trackingCode + " đồng thời " + codes.join("/"));
    const winner = students[responses.findIndex((r) => r.ok)];
    const skip = await request("/api/student/orders/" + candidate.id + "/verify-seal", winner, {
      sealPhotoUrl: "/demo/checkpoint-intact.svg",
    });
    assert.equal(skip.status, 409);
    pass("Không bỏ qua bước lấy hàng");
    const wrongRole = await request("/api/reports/orders", winner);
    assert.equal(wrongRole.status, 403);
    pass("Sinh viên không thể xuất báo cáo cửa hàng");
    const wallet = () =>
      (
        db.query("SELECT walletBalance FROM User WHERE email=?").get("sv.bachkhoa@uniway.vn") as {
          walletBalance: number;
        }
      ).walletBalance;
    const before = wallet();
    const withdraw = () =>
      request("/api/student/wallet/withdraw", students[0], {
        amountVnd: 50000,
        bankInfo: "Demo UniWay 0000",
      });
    const withdrawals = await Promise.all([withdraw(), withdraw()]);
    assert.deepEqual(withdrawals.map((r) => r.status).sort(), [201, 409]);
    assert.equal(wallet(), before - 50000);
    pass("Hai yêu cầu rút đồng thời chỉ trừ ví một lần");
    const { transaction } = (await withdrawals.find((r) => r.ok)!.json()) as {
      transaction: { id: string };
    };
    const manager = await login("admin");
    const reject = () =>
      request(
        "/api/admin/withdrawals/" + transaction.id,
        manager,
        { decision: "REJECTED" },
        "PATCH",
      );
    const decisions = await Promise.all([reject(), reject()]);
    assert.deepEqual(decisions.map((r) => r.status).sort(), [200, 409]);
    assert.equal(wallet(), before);
    pass("Xử lý đồng thời chỉ hoàn lại đúng 50.000đ");
  } finally {
    db.close();
  }
  console.log(checks + "/" + checks + " PASS");
}
main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
