# Crowdshipping Failure Modes & Anti-Failure Engineering Checklist

Diagnostic reference cataloguing the **06 classic failure modes** that killed or crippled global crowdshipping startups — paired with concrete software, database, and UX guardrails required in **UniWay**.

---

## Failure Mode 1: Thiếu mật độ 3 bên (*Chicken-and-Egg Liquidity Trap*)
- **Global Autopsy:** **BringBee** (Switzerland), **PiggyBaggy** (Finland), and **DHL MyWays** (Sweden) stalled because ad-hoc C2C requests were too sparse across space and time. Couriers opened the app, saw zero matching parcels on their route, and churned; merchants waited hours with no match and abandoned the channel.
- **Early Warning Signals in UniWay:** Unmatched orders sitting `> 2 hours` at origin lockers; student match score `< 60%` across most feed cards; single-corridor imbalance.
- **Mandatory UniWay Software Guardrails:**
  1. **Hyper-Localized Cluster Launch:** Concentrate strictly on Hanoi's **2 active Metro corridors (2A, 3)** + **4 high-density university clusters** (Cầu Giấy–Xuân Thủy, Hà Đông–Nguyễn Trãi, Bách–Kinh–Xây, Đống Đa–Chùa Bộc–Láng) before expanding citywide.
  2. **B2B Anchor Supply + Inter-Store Transfers:** Prioritize daily B2B partners and **Inter-Store Stock Transfers** (branch-to-branch stock balancing) + Bulk CSV / Multi-Drop orders to guarantee predictable weekday corridor volume.
  3. **2-Hop Relay Hub Decomposition:** Automatically split cross-line orders (e.g., Metro 3 `S1 Nhổn` → Metro 2A `C09 Hà Đông`) into 2 independent `OrderLeg` records via Transfer Hubs (`C01 Cát Linh`, `S8 Cầu Giấy`) so students on each line match without detouring.
  4. **2-Hour SLA Auto-Alert + Backup Courier Fallback:** Surface every order waiting `≥ 2 hours` in Admin SLA Control with 1-click **Backup Courier Dispatch** (`/api/admin/orders/[id]/backup-dispatch`) so merchant fulfillment stays at **100% reliability** even during exam weeks or rainstorms.

---

## Failure Mode 2: Chênh lệch giá shop trả vs. thù lao sinh viên kỳ vọng (*Two-Sided Unit Economics Squeeze*)
- **Global Autopsy:** Pure single-parcel crowdshipping often breaks economically: merchants want fees 30% cheaper than motorbike couriers (`~26k–32k VNĐ`), while couriers refuse trips paying pennies for 15 minutes of detour + waiting.
- **Early Warning Signals in UniWay:** Low acceptance rate on `18.000đ` single parcels; merchants complaining about hidden locker surcharges; high platform subsidy burn.
- **Mandatory UniWay Software Guardrails:**
  1. **Zero-Detour Transit Matching:** Keep incremental courier effort to **5–7 minutes** at stations they already walk past (making `18.000đ–25.000đ` high hourly value for a student commute).
  2. **Smart Multi-Order Bundling (`≤ 3` parcels, `≤ 2,0 kg`):** Allow students to stack 2–3 `SAVER_BATCH` parcels along the same corridor to earn **`40.000đ–68.000đ` per commute** while each merchant still pays 25–35% less than motorbike delivery.
  3. **Optional Express Margin (`DIRECT_EXPRESS`):** Let time-sensitive merchants pay a transparent `+8.000đ` premium (`+6.000đ` straight to student, `+2.000đ` platform) for 1-to-1 exclusive delivery.
  4. **Asset-Light Locker Aggregator (`LockerProviderAdapter`):** Never burn capex building proprietary locker hardware early; mix `PASSTHROUGH_BYOL` third-party lockers (Viettel SmartBox, VNPost, SantaPocket) + `2.000đ/lượt` campus PUDO counters, exposing exact locker fees openly in the 3-line breakdown.

---

## Failure Mode 3: Khóa cứng ứng dụng & mất thời gian vô ích khi sự cố lấy/trả (*App Lock-up & Unpaid Dead Time*)
- **Global Autopsy:** **Roadie** drivers repeatedly reported getting trapped in an active gig state for 30–60 minutes when a store hadn't packed the order, a barcode failed, or a recipient didn't answer — earning `$0` for wasted time while locked out of taking other deliveries. **Chronobee** suffered high churn from doorstep handoff delays.
- **Early Warning Signals in UniWay:** Orders stuck in `MATCHED` or `PICKED_UP` past `> 20 min` at a station; students abandoning trips after a single jammed locker or bad BYOL OTP.
- **Mandatory UniWay Software Guardrails:**
  1. **100% Asynchronous Locker / PUDO Endpoints:** Never make a student wait for a recipient to come downstairs; all handoffs occur at 24/7 lockers or staffed PUDO counters.
  2. **Self-Service Incident Release (< 30 Seconds):** Provide an explicit, zero-penalty release path right inside `ActiveTripsTab` whenever:
     - Origin locker door fails / BYOL OTP fails / parcel is missing; OR
     - Parcel at pickup is wet, crushed, or has a broken VOID seal (`POST /api/student/orders/[id]/reject-pickup`).
     - Releasing frees the student's active bundle slot immediately (never locking the app waiting for an Admin reply!).
  3. **Automatic Waiting / Travel Stipend (`WAIT_STIPEND`):** When a verified merchant/locker fault cancels a student's pickup after arrival (confirmed by photo/audit log), automatically credit a small courtesy stipend (`5.000đ–8.000đ`) from platform/merchant fault reserve so students never feel exploited.
  4. **Offline-Resilient QR/OTP Cache:** Always persist active trip QR, OTP, decrypted BYOL code, and locker landmark info in `localStorage`/IndexedDB so poor 4G signal inside Metro stations never freezes the unlock screen.

---

## Trust, Liability & App Lock-up Prevention

Consult this section whenever modifying protection tiers, disputes, incident flows, locker errors, or privacy logic.

### Failure Mode 4: Đứt gãy niềm tin, rủi ro hàng hóa & hỗ trợ tranh chấp chậm (*Trust, Liability & Support Breakdown*)
- **Global Autopsy:** **Renren Kuaidi** alienated couriers by locking personal credit-card collateral equal to item value. Conversely, **Yper** and **Cocolis** suffered trust erosion when damaged-parcel claims dragged on or pushed senders and couriers to argue privately without clear custody evidence.
- **Mandatory UniWay Software Guardrails:**
  1. **Zero-COD & Zero-Collateral Invariant:** Merchants fund escrow upfront; students NEVER advance purchase money or lock personal collateral. Enforce hard declared-value ceilings (`≤ 2.000.000đ`) gated by Student Trust Tier (`BRONZE ≤ 300k` | `SILVER ≤ 1M` | `GOLD ≤ 2M`).
  2. **4-Stage Timestamped Photo Evidence Chain (`OrderCheckpoint`):**
     - `MERCHANT_DEPOSIT` (Mốc 1): Parcel + VOID seal inside origin locker.
     - `STUDENT_PICKUP` (Mốc 2): Exterior & VOID seal verified before leaving origin (with 0-penalty rejection right!).
     - `STUDENT_DROPOFF` (Mốc 3): Parcel placed intact inside destination locker — **legally terminates student custody liability**.
     - `RECEIVER_CLAIM` (Mốc 4): Buyer 24-hour inspection window to confirm intact (instant payout release) or submit photo/video dispute.
  3. **Deterministic Fault Matrix & Active Admin Arbitration:** Route every dispute into Admin's Side-by-Side 4-Stage Arbitration Workbench (`AdminIncidentsTab`). If exterior box & VOID seal are intact across Stages 1–3, apply *"Nguyên đai, nguyên kiện"* (0đ student deduction; merchant packaging fault or force majeure protection coverage). Cap unintentional minor student negligence strictly (`≤ 50k–100k VNĐ`) — never ruinous liability.
  4. **Fast Support SLA + Remote Locker Unlock:** Give Admin 1-click Remote Unlock & Slot Maintenance controls (`/api/admin/lockers/control`) logged in `LockerAuditLog` to unblock jammed compartments immediately.

---

## Failure Mode 5: Tác dụng ngược tăng phát thải CO₂ do đi vòng xe cá nhân (*Greenwashing / Emissions Rebound Effect*)
- **Global Autopsy:** Academic evaluations of car-based crowdshipping (including **Roadie** and US retail crowdshipping pilots) revealed that when incentives push drivers to make **dedicated extra trips or long detours by private car/motorbike**, total urban VKT (vehicle-kilometers traveled) and CO₂ emissions actually **increase** compared to consolidated delivery vans!
- **Early Warning Signals in UniWay:** Incentives rewarding high daily parcel counts (`15+ đơn/ngày`); acceptance of heavy/bulky parcels (`> 2,0 kg`) unsuitable for backpacks; cross-town routes with zero transit alignment.
- **Mandatory UniWay Software Guardrails:**
  1. **Hard Transit-Friendly Parcel Guardrails:** Server-side reject any order with `weightKg > 2.0 kg`, dimensions `> 35 × 25 × 15 cm`, or prohibited/perishable/flammable keywords so every parcel fits naturally inside a student's backpack on Metro/Bus.
  2. **Forward-Corridor En-Route Matching Only:** Bundle State B strictly along the forward station sequence (`stationOrder`) of Metro 2A, Metro 3, or shared bus lines — never recommend opposite-direction detours.
  3. **Part-Time Friendly Milestones Only:** Design bonuses around realistic commuter habits (e.g., 5 safe deliveries → `+15.000đ`, monthly Metro pass `140.000đ` offset meter) — NEVER full-time gig quotas that turn students into dedicated motorbike drivers.
  4. **Honest CO₂ Accounting:** Calculate `co2SavedKg` conservatively against the displaced dedicated motorbike trip along that exact Hanoi corridor.

---

## Failure Mode 6: Rò rỉ quyền riêng tư người gửi, sinh viên và người nhận (*Privacy & PII Leakage*)
- **Global Autopsy:** **Renren Kuaidi** and early P2P delivery apps exposed real phone numbers, home addresses, and continuous personal movements between strangers — causing harassment, off-platform poaching, and regulatory/privacy breaches (in Vietnam: *Luật Bảo vệ dữ liệu cá nhân / Nghị định 13/2023/NĐ-CP*).
- **Early Warning Signals in UniWay:** Raw phone numbers in API payloads; encrypted/plaintext BYOL locker codes returned in public feed; student GPS coordinates left visible after parcel dropoff; unmasked chat history remaining accessible indefinitely after completion.
- **Mandatory UniWay Software Guardrails:**
  1. **Phone Masking & Anonymous Order Chat:** Store and return masked phone strings (`098***1234`) everywhere; route all Merchant–Student–Admin coordination through `OrderMessage` anonymous chat with 1-tap quick replies.
  2. **Explicit GPS Consent + Automatic Cutoff & Purge:**
     - Prompt explicit student consent before enabling automatic GPS tracking during `PICKED_UP` / `IN_TRANSIT`.
     - Automatically stop GPS (`stopTracking: true`, `clearWatch`) and hide live student coordinates the instant an order reaches `DROPPED_OFF_DEST` or `COMPLETED`.
     - Delete raw `OrderLocationPing` rows immediately upon `COMPLETED` (already enforced in `/api/kiosk/action` and `/api/pudo/handover`).
  3. **Strict BYOL Secret Vaulting (AES-256-GCM):**
     - Encrypt `externalPickupCode` and `externalDropoffCode` at rest via `src/lib/lockers/vault.ts`.
     - **NEVER** return raw ciphertext or plaintext codes in `/api/lockers`, `/api/merchant/dashboard`, or `feedOrders`.
     - Decrypt `externalPickupCode` ONLY for the assigned student's active `MATCHED`/`PICKED_UP` trip, and decrypt `externalDropoffCode` ONLY inside `/api/track/[token]` while `status === "DROPPED_OFF_DEST"` (automatically scrubbed once `COMPLETED`).
  4. **Server-Side RBAC Verification:** Every `/api/student/*`, `/api/merchant/*`, `/api/pudo/*`, and `/api/admin/*` route MUST verify session JWT + exact `role` + record ownership (`studentId` / `merchantId` / `partnerManagerId`) server-side, returning `401`/`403` on mismatch.
