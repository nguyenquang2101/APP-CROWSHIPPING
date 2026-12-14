# Vietnam Delivery Apps Benchmark → UniWay Student Transit Translation

This reference distills operational mechanisms from Vietnam's 5 leading delivery platforms (**GrabExpress, Lalamove, Be/beDelivery, Xanh SM Express, Ahamove**) and maps each pattern directly to UniWay's student Metro & Bus crowdshipping model in Hanoi.

---

## 1. Comparative Benchmark of Vietnam's Top 5 Delivery Platforms

| Platform | Signature Strengths to Adopt | Driver Pain Points to Explicitly Avoid | UniWay Student Adaptation |
| :--- | :--- | :--- | :--- |
| **GrabExpress** | Auto-recalculates optimal multi-stop sequence immediately when 1 order cancels; strong live map ETA; high brand trust via structured proof-of-delivery. | Opaque effective take-rate across stacked promos; aggressive auto-accept pressure penalizing acceptance rate (`AR`). | Keep instant dynamic re-routing on cancellation and structured 4-stage photo proof; **eliminate** AR penalties and hidden deductions. |
| **Lalamove** | Pure self-selection order board (drivers browse full route, weight, and payout before accepting); no rigid shift quotas; clean multi-stop single-sender batch creation. | Low-margin bidding/waiting times at sender doors when sender isn't ready. | Keep self-selection board, zero quotas, and multi-drop same-corridor creation; **solve** door waiting via 24/7 Smart Lockers & PUDO counters. |
| **Be (beDelivery)** | Clear multi-stop pricing preview; integrated urban transit mindset (combining passenger + delivery ecosystem); clear Vietnamese UX labels. | Stacked orders sometimes mismatch delivery time expectations for senders. | Keep plain Vietnamese labels and multi-drop corridor orders; separate `ECONOMY_BUNDLE` vs. `EXPRESS_DIRECT` clearly at merchant checkout. |
| **Xanh SM Express** | Clear **"Direct / Non-bundled" speed promise** (1 driver = 1 order direct) + strong green/electric brand identity (`CO₂` messaging). | High fixed EV fleet cost & full-time shift commitment required from drivers. | Adopt `EXPRESS_DIRECT` (*"Giao Ưu Tiên — Không Ghép Đơn"*) for urgent parcels and green `CO₂` Warm Glow messaging, powered by existing zero-marginal-emission Hanoi Metro & Bus trips. |
| **Ahamove** | Industry-leading **2-state bundling** (matching on *Accepted* pickup time window vs. *In-Transit* forward corridor); **AhaHub** pre-registered priority zones/shifts; clear e-waybill + exterior condition photos. | Full-time weekly bonus ladders (60–100+ orders/week) unreachable for part-time students; bundled orders sometimes counted poorly toward promos. | Adopt 2-state bundling, **"Ca đi học ưu tiên"** (10-minute priority push window), and e-waybill + exterior photo checks; make milestones **part-time friendly** and count **every parcel in a bundle as 1 point**. |

---

## 2. Detailed Algorithmic Specifications for UniWay

### 2.1 Two-State En-Route Bundling Scoring
When evaluating candidate order `C` for a student currently holding active orders `A[]`:

1. **Pre-filters (Hard Gates — reject immediately if false):**
   - `A.length < 3`
   - `!A.some(o => o.serviceTier === "EXPRESS_DIRECT")` and `C.serviceTier !== "EXPRESS_DIRECT"`
   - `sum(A.weightKg) + C.weightKg <= 2.0`
   - `C.declaredValueVnd <= trustTierSpec.maxOrderValueVnd`
   - `C` moves in the **same direction** along the transit corridor (e.g., on Metro 2A: if active direction is `C12 → C01` [decreasing `stationOrder`], candidate `C` must also satisfy `C.pickup.stationOrder > C.dropoff.stationOrder`).

2. **State A (`A` contains only `MATCHED` orders, not yet picked up):**
   - Score heavily on **origin proximity** (`0` stops apart = `+45`, `1` stop apart = `+25`) and **pickup time-window overlap** (`<= 15 min` overlap = `+35`).
   - Prefer candidates sharing the exact same origin Smart Locker so the student opens 2 compartments during 1 stop.

3. **State B (`A` contains at least one `PICKED_UP` / `IN_TRANSIT` order):**
   - Determine the student's current station index (`currentOrderIndex`) from live GPS (`lastGpsAt`) or latest check-in.
   - Require `C.pickup` to lie **ahead** of `currentOrderIndex` (zero reverse travel) and `C.dropoff` to lie at or before the student's final commute destination (`+1` stop tolerance max).
   - Prioritize minimal added dwell time (`extraTimeMin <= 4` when sharing an existing dropoff locker).

### 2.2 Priority Commute Shift (*"Ca đi học ưu tiên"*) Dispatch Window
- Add shift session model or extend `StudentRoute` with `shiftCheckedInAt: DateTime?`, `shiftExpiresAt: DateTime?`.
- When an order enters `DEPOSITED_ORIGIN`:
  - `priorityWindowEndsAt = depositedAt + 10 minutes`.
  - During the first 10 minutes, highlight and push notifications first to students with `shiftCheckedInAt` active on the exact corridor (`lineCode` + matching direction).
  - After 10 minutes (or if no active shift student covers the corridor), broadcast to the general matched feed with standard En-route Match Score.

### 2.3 Multi-Drop Same-Corridor Batch Pattern
- Data modeling pattern:
  - Link sibling orders via `batchGroupId: String?` (keeping each destination parcel its own `Order` with an independent `trackingCode`, `recipientOtp`, `dropoffLockerId`, and `OrderCheckpoint` chain so buyer tracking `/track/[token]` and individual claims stay clean!).
  - On Student Feed, group sibling orders sharing the same `batchGroupId` (when `sum(weightKg) <= 2.0`) into a single **"Nhận cả cụm (2–3 điểm thả cùng tuyến)"** offer card showing total combined payout (`+42.000đ`), total weight, and ordered dropoff stops (`C01 → C07 → C09`).
  - If one recipient/merchant cancels 1 order in the `batchGroupId`, sibling orders remain valid and the active stop list recalculates automatically.

### 2.4 Line-Item Earnings Transparency Formula
Every order must expose a clean deterministic breakdown (no hidden platform rake):

```text
merchantFeeVnd = studentNetRewardVnd + platformFeeVnd + externalLockerFeeVnd + protectionFeeVnd
```

| Field | Vietnamese UI Label | Example (`ECONOMY_BUNDLE`) | Example (`EXPRESS_DIRECT`) |
| :--- | :--- | ---: | ---: |
| `merchantFeeVnd` | Phí cửa hàng trả | `29.000 đ` | `39.000 đ` |
| `externalLockerFeeVnd` | Phí thuê tủ gửi đồ ngoài (nếu có) | `4.000 đ` | `4.000 đ` |
| `platformFeeVnd` | Phí vận hành & bảo vệ UniWay | `4.000 đ` | `5.000 đ` |
| `studentNetRewardVnd` | **Thực nhận của sinh viên** | **`21.000 đ`** | **`30.000 đ`** |

### 2.5 Part-Time Student Milestone Ladders
- **Safe Delivery Streak:** Every completed order (including each individual order inside a 2- or 3-order bundle) adds `+1` to `safeDeliveryStreak`. Reaching `5/5` instantly pays `+15.000 đ` bonus and resets streak cleanly.
- **Monthly Pass Goal:** Progress bar anchored strictly to Hanoi Metro's official student monthly pass (`140.000 đ/tháng`), translating real earnings into tangible student value (*"Còn 2 đơn nữa là đủ vé tháng Metro miễn phí!"*).
