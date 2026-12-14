---
name: vn-delivery-driver-patterns
description: >-
  Vietnam delivery driver & dispatch design patterns distilled from GrabExpress,
  Lalamove, Be (beDelivery), Xanh SM, and Ahamove, adapted as mandatory rules for
  UniWay student couriers commuting by Hanoi Metro and public buses. Use this skill
  whenever designing, implementing, or reviewing order matching, auto/manual
  bundling, priority commute shifts ("Ca đi học ưu tiên"), economy vs. express
  service tiers, multi-stop same-corridor merchant orders, dynamic route
  recalculation on cancellation, transparent earnings breakdowns, milestone
  bonuses, or electronic handover proof on UniWay.
---

# Vietnam Delivery Driver Patterns for UniWay Student Couriers

Apply these mandatory rules whenever modifying dispatch logic, order feeds, merchant delivery options, active trip flows, or wallet/incentive calculations in UniWay. Every rule adapts proven mechanics from Vietnam's top 5 delivery apps to **part-time university students traveling on Hanoi Metro (2A, 3) and public buses** — maximizing route fit and fairness without full-time driver burnout.

> **Deep Domain Reference:** Read [vn-apps-benchmark.md](./references/vn-apps-benchmark.md) when you need the side-by-side comparison of GrabExpress, Lalamove, Be, Xanh SM, and Ahamove or concrete Prisma/API payload mappings.

---

## 1. Order Selection & Two-State En-Route Bundling (Lalamove + Ahamove)

### 1.1 Zero Mandatory Quotas & Two Independent Toggles
- **Never** impose daily, weekly, or monthly order targets, acceptance-rate penalties, or forced auto-assignment on students.
- Rejecting or skipping an order MUST remain 100% penalty-free (`0 phạt`).
- Always expose **two separate, independent controls** in the Student app settings/feed header:
  1. **`autoSuggestBundling` (*Gợi ý ghép đơn tự động*):** Proactively surfaces compatible en-route add-on orders when a student already holds an order.
  2. **`manualAcceptMode` (*Nhận đơn thủ công*):** Student always taps to inspect and accept orders explicitly; never silently auto-accepts an order onto a student's trip.

### 1.2 Two-State Bundling Algorithm (Ahamove Pattern)
Compute bundling compatibility differently depending on the student's active order state:
1. **State A — Bundling with `MATCHED` (*Đã nhận, chưa lấy tủ đi*):**
   - Prioritize candidate orders whose pickup window overlaps tightly with the existing `MATCHED` order and whose origin locker is the **same station or ≤ 1 adjacent stop** along the same transit line.
2. **State B — Bundling with `PICKED_UP` / `IN_TRANSIT` (*Đang trên chuyến*):**
   - Match strictly **forward along the remaining directional corridor** from the student's live GPS / current station toward the destination locker (zero backtracking allowed).
- **Hard Physical & Safety Invariants (enforce inside Prisma `$transaction`):**
  - Combined weight across all active orders MUST satisfy `sum(weightKg) <= 2.0 kg`.
  - Active bundled parcel count MUST be `<= 3` micro-parcels (each `<= 35 × 25 × 15 cm`).
  - **Exclusive Express Block:** If ANY active order on the student is `EXPRESS_DIRECT`, block all additional bundling (`canAddMoreCount = 0`).

### 1.3 Priority Commute Shifts — *"Ca đi học ưu tiên"* (AhaHub Pattern)
- Allow students to pre-register recurring commute shifts bound to a Hanoi transit corridor and time window (e.g., *Sáng T2–T4–T6 · Metro 2A Yên Nghĩa → Cát Linh · 07:00–08:00* or *Chiều · Metro 3 Cầu Giấy → Nhổn · 17:00–18:00*).
- Provide a 1-tap **"Vào ca trên tuyến"** (*Check in to shift*) button before boarding.
- Active shift members receive a **10-minute early-access priority dispatch window** for newly deposited orders matching their corridor before broadcasting to the general student feed.
- Leaving or ending a shift early incurs **zero penalty**.

---

## 2. Service Speed Tiers & Multi-Drop Same-Corridor Orders (Xanh SM + Be + Lalamove)

### 2.1 Two Merchant Speed Tiers
Every Merchant order creation flow MUST offer two clear Vietnamese tiers:
1. **`ECONOMY_BUNDLE` — *"Giao Tiết Kiệm (Cho phép ghép cùng tuyến)"*:**
   - Default lowest-cost tier (25–35% cheaper than motorbike couriers).
   - Eligible for student multi-order bundling (up to 3 parcels, total `<= 2.0 kg`).
2. **`EXPRESS_DIRECT` — *"Giao Ưu Tiên — Không Ghép Đơn"*:**
   - Inspired by Xanh SM's single-order speed guarantee.
   - Locks the assigned student strictly to **1 exclusive direct parcel** from origin locker to destination locker (no bundling allowed on either end), priced with a transparent priority surcharge passed primarily to the student.

### 2.2 Multi-Drop Orders Along One Transit Line (Lalamove + Be Multi-Stop)
- Allow a Merchant to create **1 origin locker → multiple destination lockers along the same directional transit line** in a single checkout (e.g., Pickup `C01 Cát Linh` → Drop #1 `C07 Phùng Khoang` → Drop #2 `C09 Hà Đông`), provided combined weight `<= 2.0 kg` and drop count `<= 3`.
- A student performs **1 single origin pickup**, then receives an ordered forward stop sequence sorted by `stationOrder` (or corridor progression) to drop parcels sequentially along their commute.

---

## 3. Dynamic Re-Routing, Transparent Earnings & E-Handover (GrabExpress + Anti-Pain-Point Rules)

### 3.1 Instant Route & Payout Recalculation on Mid-Bundle Cancellation
- Whenever any order in an active multi-order bundle (or multi-drop batch) is cancelled by the Merchant/Admin or rejected at pickup by the Student:
  1. Immediately recalculate the remaining ordered locker stop sequence (removing obsolete stops cleanly).
  2. Recompute remaining carried weight (`currentWeightKg`) and updated destination ETA.
  3. Recompute exact remaining net earnings and display a clear inline notice (e.g., *"Đơn UW-2A-1003 đã hủy — Lộ trình đã rút gọn còn 2 điểm dừng · Thực nhận mới: 42.000đ"*). Never silently alter payouts.

### 3.2 100% Transparent Earnings Breakdown
Avoid hidden commission deductions (a top grievance among Vietnam gig drivers). On every order detail sheet, active trip summary, and wallet ledger entry, always display **three explicit VND lines**:
1. **Phí cửa hàng thanh toán** (`merchantFeeVnd`)
2. **Phí nền tảng, tủ gửi đồ & bảo vệ** (`platformAndLockerFeeVnd` — explicitly broken out if using an external third-party locker)
3. **Thực nhận của sinh viên** (`studentNetRewardVnd` — exact amount credited to student wallet, `0đ` hidden deductions)

### 3.3 Part-Time Friendly Milestone Rewards
- **Every individual delivered order inside a bundle counts as 1 full reward point** (a 3-order bundle earns `+3` milestone points, never `1`).
- Keep milestone thresholds realistically attainable for part-time students (e.g., `5` consecutive safe deliveries → `+15.000đ` bonus; `7` orders/month → covers `100%` of the `140.000đ` Hanoi Metro student monthly pass). Never design full-time 80–100 order/week grind gates.

### 3.4 Mandatory Electronic Waybill & Exterior Condition Photos
- Retain electronic handover receipts (tracking code, VOID seal code, locker slot code, timestamp) and mandatory exterior condition photos at every custody transfer:
  1. **Mốc 1:** Merchant deposits parcel into origin locker/PUDO.
  2. **Mốc 2:** Student verifies exterior & seal intact at pickup (with 0-penalty free reject if wet/damaged).
  3. **Mốc 3:** Student deposits parcel into destination locker/PUDO.
  4. **Mốc 4:** Recipient confirms intact or submits claim within 24 hours.

---

## 4. Agent Implementation & Verification Checklist

Before finishing any PR or feature touching student dispatch, bundling, pricing, or incentives, verify:
1. [ ] **No KPI punishment:** Zero code paths deduct `trustScore` or throttle feeds when a student skips an order or toggles availability off.
2. [ ] **Hard bundle guards in transaction:** `prisma.$transaction` enforces `activeCount < 3`, `sum(weightKg) <= 2.0`, and blocks bundling when `serviceTier === "EXPRESS_DIRECT"`.
3. [ ] **Two independent switches:** `autoSuggestBundling` and `manualAcceptMode` are persisted/controlled separately without coupling.
4. [ ] **Mid-trip cancellation recalculates stops & net payout:** Unit/E2E test confirms cancelling 1 order inside a 2-order bundle updates stop order, weight bar, and remaining payout immediately.
5. [ ] **3-line fee breakdown visible:** Merchant checkout, student trip view, and wallet history all reconcile `merchantFeeVnd = platformAndLockerFeeVnd + studentNetRewardVnd` cleanly.
6. [ ] **Milestone counting:** Completing a 2-order or 3-order bundle increments `safeDeliveryStreak` / milestone counters by the number of delivered orders (not by `1` trip).
7. [ ] **Plain Vietnamese UI copy:** Use everyday Vietnamese (*"Giao Tiết Kiệm"*, *"Giao Ưu Tiên — Không Ghép Đơn"*, *"Ca đi học ưu tiên"*, *"Thực nhận của sinh viên"*); no technical jargon or academic terms.
