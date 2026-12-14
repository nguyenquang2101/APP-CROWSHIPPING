---
name: third-party-locker-aggregator
description: >-
  Asset-light, carrier-agnostic Smart Locker & PUDO Aggregator architecture for
  UniWay in Vietnam. Use this skill whenever integrating or modeling third-party
  locker operators (Viettel Post SmartBox, Vietnam Post Post Smart / VNU campus
  lockers, SantaPocket, SPN SmartBox) or partner PUDO counters, building
  LockerProviderAdapter implementations, handling BYOL (Bring-Your-Own-Locker)
  passthrough OTP/QR codes, splitting external locker rental fees, implementing
  PUDO counter QR handover & commissions, or rendering station ownership badges
  and provider-specific unlock guides on maps, pickers, and tracking screens.
---

# Third-Party Locker & PUDO Aggregator Architecture (Asset-Light UniWay)

UniWay does **not** need to manufacture or own physical locker hardware to scale across Hanoi. Follow this architecture whenever adding, refactoring, or displaying Smart Locker and PUDO handover points so UniWay operates as an **open, carrier-agnostic urban logistics network** across Vietnam's existing locker infrastructure.

> **Provider Handbook & SOPs:** Read [vn-locker-providers.md](./references/vn-locker-providers.md) for operator-specific details (Viettel Post SmartBox, VNPost Post Smart / ĐHQGHN, SantaPocket, SPN SmartBox, and Campus PUDO counters), typical rental fees, compartment limits, and webhook schemas.

---

## 1. Mandatory `LockerProviderAdapter` Interface (Adapter Pattern)

**Never** couple UniWay order state machines (`src/app/api/merchant/orders`, `src/app/api/kiosk/action`, `src/app/api/student/*`) directly to a specific locker vendor's HTTP API or code format. Every locker operation MUST pass through a unified adapter interface (e.g., `src/lib/lockers/adapter.ts`):

```ts
export type LockerProviderCode =
  | "VIETTEL_SMARTBOX"
  | "VNPOST_POSTSMART"
  | "SANTAPOCKET"
  | "SPN_SMARTBOX"
  | "UNIWAY_PUDO"
  | "UNIWAY_SANDBOX";

export type StationIntegrationMode =
  | "PARTNER_API"
  | "PASSTHROUGH_BYOL"
  | "PUDO_COUNTER";

export interface LockerProviderAdapter {
  readonly providerCode: LockerProviderCode;

  /** Sync or fetch active stations & coordinates from provider or registry */
  getStations(filter?: { district?: string; lineCode?: string }): Promise<NormalizedStation[]>;

  /** Check real-time compartment availability for UniWay parcel size (S | M, <= 2 kg) */
  checkAvailability(stationExternalId: string, size: "S" | "M"): Promise<{
    available: boolean;
    availableCount: number;
    estimatedFeeVnd: number;
  }>;

  /** Atomically reserve a compartment (or confirm counter capacity for PUDO) */
  reserveSlot(params: {
    stationExternalId: string;
    orderId: string;
    size: "S" | "M";
    holdMinutes: number;
  }): Promise<{ reservationId: string; slotCode: string; expiresAt: Date }>;

  /** Issue or vault the deposit/pickup QR or 6-digit OTP access code */
  issueAccessCode(params: {
    reservationId: string;
    orderId: string;
    purpose: "DEPOSIT" | "STUDENT_PICKUP" | "RECIPIENT_PICKUP" | "PROXY_PICKUP";
    externalCodeInput?: string; // Used in PASSTHROUGH_BYOL mode
  }): Promise<{ accessCode: string; qrPayload: string; expiresAt: Date }>;

  /** Verify an access code during handover (Sandbox Kiosk, Partner API, or PUDO Counter) */
  verifyAccessCode(params: {
    stationExternalId: string;
    codeInput: string;
    purpose: "DEPOSIT" | "STUDENT_PICKUP" | "RECIPIENT_PICKUP" | "PROXY_PICKUP";
  }): Promise<{ valid: boolean; slotCode?: string; orderId?: string }>;

  /** Process signed asynchronous webhook callbacks (door opened/closed/fault) */
  handleProviderWebhook(params: {
    headers: Headers;
    rawBody: string;
  }): Promise<{
    eventType: "SLOT_DEPOSITED" | "SLOT_COLLECTED" | "DOOR_FAULT" | "EXPIRED";
    externalOrderRef: string;
    slotCode?: string;
    occurredAt: Date;
  }>;
}
```

Resolve adapters dynamically through a single factory `getLockerAdapter(station.providerCode, station.integrationMode)` so swapping a station from `PASSTHROUGH_BYOL` to `PARTNER_API` requires **zero changes** to order, student, or buyer flows.

---

## 2. Three Simultaneous Station Integration Modes (`integrationMode`)

Every `SmartLocker` / station record MUST declare an `integrationMode` so UniWay can launch immediately on Day 1 and seamlessly upgrade stations to B2B APIs as partnerships close:

### Mode 1: `PARTNER_API` (Direct B2B API & Webhook)
- Used once UniWay holds B2B API credentials with Viettel Post SmartBox, Vietnam Post Post Smart, SantaPocket, or SPN SmartBox.
- Calls real vendor endpoints for `checkAvailability`, `reserveSlot`, and `issueAccessCode`; verifies HMAC/API-key signatures inside `handleProviderWebhook` with strict idempotency.
- **Local/Staging Requirement:** Always maintain a `SandboxPartnerAdapter` that simulates real B2B latency, slot reservation, OTP generation, and signed webhook dispatch so full E2E flows remain testable without production vendor credentials.

### Mode 2: `PASSTHROUGH_BYOL` (*Thuê tủ công cộng chuyển tiếp mã — Phase 0 Ready*)
Allows real-world operations immediately with **zero B2B hardware contracts**:
1. **Merchant Deposit:** The Merchant rents a compartment directly on the public provider app (e.g., Viettel SmartBox / Post Smart / SantaPocket), places the parcel inside, and enters three fields in UniWay:
   - **Đơn vị tủ** (`providerCode`, e.g., `Viettel SmartBox`)
   - **Mã ngăn tủ** (`externalSlotCode`, e.g., `B12`)
   - **Mã mở tủ (OTP / QR)** (`externalAccessCode`)
2. **Destination Dropoff:** The Student either rents a public destination compartment (reimbursed transparently on top of reward) or uses a Merchant-prepaid code, and records the destination slot + OTP into UniWay for the Buyer.
3. **Strict Access-Code Security:**
   - Encrypt/vault `externalAccessCode` server-side (never return it in public `/api/lockers`, general student feeds, or unauthenticated endpoints).
   - Reveal pickup code **only** to the authenticated `STUDENT` assigned to the order (`status === "MATCHED"`).
   - Reveal destination pickup code **only** on the recipient's private `/track/[recipientPickupToken]` link (or authorized proxy).
4. **Transparent External Locker Fee Split:**
   - Explicitly display external third-party locker rental fees (typically `3.400đ–5.000đ/lượt` per locker leg) as a separate line item in checkout and receipts — never hide it inside student payout.

### Mode 3: `PUDO_COUNTER` (*Điểm Ký gửi Đối tác — Không cần tủ điện tử*)
Turns trusted local campus businesses (photocopy shops, convenience stores, cafés near university gates) into manned UniWay drop-off/pick-up nodes:
- **Lightweight Counter Web Screen:** Provide a dedicated 2-action QR scan view for counter staff:
  1. **"Xác nhận nhận giữ hàng"** (scan parcel QR from Merchant or Student → logs custody timestamp + photo).
  2. **"Xác nhận đã bàn giao"** (scan pickup QR/OTP from Student or Buyer → closes custody leg).
- **Automatic Partner Commission:** Inside the same atomic `prisma.$transaction` as handover completion, credit the fixed handling commission (**`2.000đ/lượt`**) to the PUDO partner's wallet (`WalletTransaction` type `PUDO_COMMISSION`).

---

## 3. Data Normalization & Mandatory UI Standards

### 3.1 Normalized Station Metadata
Ensure every station/locker row includes (or defaults cleanly when migrating schema):
- `providerCode`: `VIETTEL_SMARTBOX | VNPOST_POSTSMART | SANTAPOCKET | SPN_SMARTBOX | UNIWAY_PUDO`
- `integrationMode`: `PARTNER_API | PASSTHROUGH_BYOL | PUDO_COUNTER`
- `externalLockerFeeVnd`: `Int @default(0)` (e.g. `4000` for public locker rental, `0` for UniWay-subsidized or PUDO counter)
- `pickupInstructions`: concise Vietnamese unlock guide tailored to the physical hardware/counter.
- `pudoPartnerUserId`: `String?` (links to partner `User` wallet when `integrationMode === "PUDO_COUNTER"`).

### 3.2 Mandatory UI Elements on Maps, Pickers, Student App & Buyer Track
Whenever rendering a station card, map popup, pickup guide, or dropoff guide, ALWAYS show:
1. **Huy hiệu Đơn vị sở hữu trạm (Provider Ownership Badge):**
   - `Viettel SmartBox` · `VNPost Post Smart` · `SantaPocket` · `SPN SmartBox` · `Điểm ký gửi UniWay PUDO`
2. **Phí sử dụng ngăn tủ (nếu có):**
   - Plain Vietnamese badge, e.g., *"Phí thuê tủ ngoài ~4.000đ/lượt"* or *"Miễn phí tại điểm ký gửi"*.
3. **Hướng dẫn mở tủ theo đúng hãng (Provider-Specific Unlock Steps):**
   - Always render 2–3 clear steps matching that station's actual operator (e.g., *"Chạm 'Nhận hàng' trên màn hình cảm ứng Viettel SmartBox → Nhập mã OTP 6 số"* vs. *"Đưa mã QR cho nhân viên quầy Điểm ký gửi quét xác nhận"*). Never show generic instructions that contradict the physical station.

---

## 4. Agent Verification Checklist

Before completing any feature touching locker stations, BYOL codes, or PUDO partners:
1. [ ] **Adapter isolation:** Order routes call `getLockerAdapter(...)` rather than hardcoding vendor URLs or vendor-specific branching inside route handlers.
2. [ ] **Zero code leakage:** Public endpoints (`/api/lockers`, student unaccepted feed) NEVER return `externalAccessCode` or unmasked OTPs.
3. [ ] **Atomic PUDO payout:** Counter handover and `2.000đ/lượt` PUDO commission credit happen inside the same `prisma.$transaction` with OCC `updateMany` guard against double payouts.
4. [ ] **Fee transparency:** External locker fees (`3.400đ–5.000đ/lượt`) are cleanly separated from `studentNetRewardVnd` and `platformFeeVnd`.
5. [ ] **Provider badge + unlock guide present:** Map popups, locker selectors, student active trips, and `/track/[token]` all display the operator badge, fee note, and operator-specific unlock steps in everyday Vietnamese.
