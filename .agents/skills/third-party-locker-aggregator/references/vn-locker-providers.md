# Vietnam Third-Party Smart Locker & PUDO Ecosystem Reference

This reference documents real-world Vietnamese smart locker networks and campus PUDO counter operations so UniWay can expand across Hanoi with an **asset-light aggregator model**.

---

## 1. Vietnam Smart Locker & PUDO Provider Matrix

| Provider (`providerCode`) | Typical Hanoi Presence | Recommended Initial Mode | Typical Public Usage Fee | Physical Unlock UX | UniWay Parcel Fit (`≤ 2 kg`, `35×25×15 cm`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Viettel Post SmartBox** (`VIETTEL_SMARTBOX`) | Apartment lobbies, office buildings, major intersections, post offices near Cau Giay / Dong Da / Ha Dong. | `PASSTHROUGH_BYOL` → upgrade to `PARTNER_API` | `~3.400đ–5.000đ/lượt` (by slot size & duration) | Touch screen: tap **"Nhận hàng"** → enter **6-digit OTP** or scan QR on cabinet scanner. | Fits Standard `S` & `M` compartments cleanly. |
| **Vietnam Post Post Smart** (`VNPOST_POSTSMART`) | Post offices, university zones (notably **ĐHQGHN / Xuân Thủy** & state campuses), administrative hubs. | `PASSTHROUGH_BYOL` → upgrade to `PARTNER_API` | `~4.000đ–5.000đ/lượt` | Touch screen: select **"Lấy bưu gửi"** → scan QR or enter PIN code sent via SMS/app. | Fits `S` & `M` compartments; verify campus gate hours if inside university grounds. |
| **SantaPocket** (`SANTAPOCKET`) | High-density residential towers, university dorms, commercial plazas & offices. | `PASSTHROUGH_BYOL` → upgrade to `PARTNER_API` | `~3.500đ–5.000đ/lượt` (hourly/session pricing) | Scan cabinet QR in **SantaPocket** flow or enter delegated unlock PIN / share code. | Ideal for `≤ 2 kg` shoebox-sized e-commerce parcels. |
| **SPN SmartBox** (`SPN_SMARTBOX`) | Residential complexes, retail centers, urban transport points. | `PARTNER_API` (or `PASSTHROUGH_BYOL`) | `~4.000đ/lượt` | Touch kiosk: scan QR code or type 6-digit PIN; auto-pops compartment door. | Fits standard `S` & `M` compartments cleanly. |
| **Điểm ký gửi UniWay PUDO** (`UNIWAY_PUDO`) | Campus photocopy shops (*quán photo cổng trường*), convenience stores, cafés beside Metro exits & bus stops (ĐH GTVT, ĐH Bách khoa, ĐH KTQD, Chùa Bộc, Chùa Láng). | `PUDO_COUNTER` (Day 1 native) | `0đ` user locker fee (`2.000đ/lượt` counter commission paid from UniWay fee) | Counter staff opens UniWay web scanner → scans parcel QR + verifies recipient/student code. | Supports all `≤ 2 kg` standard boxes with human exterior inspection. |

---

## 2. Integration Mode Implementation Patterns

### 2.1 `PARTNER_API` — B2B API & Signed Webhook Pattern
- **Authentication:** Store per-provider credentials strictly in server `.env` (`VIETTEL_SMARTBOX_API_KEY`, `SANTAPOCKET_CLIENT_SECRET`, etc.); never expose keys to `NEXT_PUBLIC_*`.
- **Webhook Endpoint Pattern:** `POST /api/webhooks/lockers/[providerCode]`
  1. Read raw body text (`await request.text()`) and verify provider HMAC-SHA256 signature / API key header using `crypto.timingSafeEqual`.
  2. Delegate parsing to `adapter.handleProviderWebhook({ headers, rawBody })`.
  3. Enforce idempotency using provider event ID (`externalEventId @unique`) inside `prisma.$transaction`.
  4. Map `SLOT_DEPOSITED`, `SLOT_COLLECTED`, `DOOR_FAULT`, and `EXPIRED` onto UniWay's unified `Order` status, `OrderTrackingEvent`, and `LockerAuditLog`.
- **Sandbox Adapter:** When real keys are absent in local dev, route `PARTNER_API` stations to `SandboxPartnerAdapter` backed by UniWay's existing `LockerSlot` table and `/kiosk` simulator.

### 2.2 `PASSTHROUGH_BYOL` — Phase 0 Zero-Contract Launch Flow
1. **Merchant Checkout:**
   - Merchant selects a `PASSTHROUGH_BYOL` station (e.g., *Viettel SmartBox — Xuân Thủy*).
   - Pricing summary transparently adds `externalLockerFeeVnd` (e.g., `4.000đ` origin rental note) so Merchant knows exact total cost up front.
   - Merchant deposits parcel using the provider's public app and enters `{ providerCode, externalSlotCode, externalAccessCode }` + **Mốc 1 photo** in UniWay.
2. **Encrypted Vault Storage:**
   - Store `externalAccessCodeEncrypted` using server-side `AES-256-GCM` (keyed by `LOCKER_VAULT_SECRET` in `.env`) — never store plaintext third-party PINs in public response DTOs.
   - Only decrypt and return `externalAccessCode` in:
     - `GET /api/student/dashboard` for the **assigned student's** active `MATCHED` order.
     - `GET /api/track/[recipientPickupToken]` when order is `DROPPED_OFF_DEST` for the buyer.
3. **Student Dropoff at a Public Third-Party Destination Locker:**
   - If the destination locker is also `PASSTHROUGH_BYOL`, the student rents a compartment on arrival, uploads **Mốc 3 photo**, enters `{ destSlotCode, destAccessCode }`, and UniWay automatically reimburses `externalLockerFeeVnd` (`+4.000đ`) alongside the student's net reward so the student never pays locker rent out of pocket!

### 2.3 `PUDO_COUNTER` — Campus Partner Counter SOP
- **Onboarding:** Register local counter partner (`role: "PUDO_PARTNER"` or `pudoPartnerUserId` on `SmartLocker`) with business name, address near Metro/Bus stop, operating hours (e.g., `07:00–21:30`), and bank/MoMo payout info.
- **2-Button Counter Web UI:**
  - **Button 1 — *"Nhận giữ hàng"*:** Counter staff scans QR on parcel label (from Shop or Student) → confirms exterior & VOID seal intact → marks parcel stored at counter shelf (`slotCode: "QUAY-01"`).
  - **Button 2 — *"Bàn giao hàng"*:** Counter staff scans Student's pickup QR or Buyer's 6-digit OTP → releases parcel → atomic transaction credits **`+2.000đ`** (`PUDO_COMMISSION`) to the counter partner's wallet and logs the handover in `LockerAuditLog` & `OrderTrackingEvent`.

---

## 3. Standard Provider-Specific Unlock Instructions (Plain Vietnamese UI Copy)

Reuse these concise, beginner-friendly instructions inside station popups, student active trips, and `/track/[token]`:

- **`VIETTEL_SMARTBOX`:** *"1. Chạm mục 'Nhận hàng' trên màn hình tủ Viettel SmartBox. 2. Nhập mã OTP 6 số (hoặc đưa mã QR vào khe quét). 3. Lấy gói hàng ở ngăn vừa bật mở và đóng kín cửa tủ."*
- **`VNPOST_POSTSMART`:** *"1. Chọn 'Lấy bưu gửi' trên màn hình cảm ứng tủ Post Smart. 2. Quét mã QR hoặc nhập mã PIN 6 số. 3. Nhận hàng tại ngăn sáng đèn và đẩy đóng cửa tủ."*
- **`SANTAPOCKET`:** *"1. Đứng trước tủ SantaPocket và nhập mã mở ngăn / mã ủy quyền trên màn hình hoặc ứng dụng SantaPocket. 2. Lấy gói hàng khi ngăn tự bật mở và đóng chặt cửa ngăn."*
- **`SPN_SMARTBOX`:** *"1. Chọn 'Mở tủ' trên màn hình SPN SmartBox. 2. Quét mã QR hoặc nhập mã OTP 6 số. 3. Lấy kiện hàng và đóng kín cửa tủ."*
- **`UNIWAY_PUDO`:** *"1. Tới quầy Điểm ký gửi đối tác UniWay (theo địa chỉ trên bản đồ). 2. Đưa mã QR hoặc đọc mã OTP 6 số cho nhân viên quầy quét xác nhận. 3. Kiểm tra tem niêm phong và nhận hàng."*
