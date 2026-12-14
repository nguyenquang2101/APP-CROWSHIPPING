# Global Crowdshipping Cases Matrix (10 Platforms & Field Tests)

Deep domain benchmark distilling 10 global crowdshipping platforms and urban logistics pilots into concrete design standards and Next.js/Prisma implementation patterns for **UniWay**.

---

## Master Comparison Matrix (10 Global Crowdshipping Platforms)

| # | Platform / Pilot (Region) | Operating Model | Standout UX / Tech Strengths (Adopt) | Real-World Weaknesses / Failure Causes (Avoid) | Concrete Translation to UniWay |
|---|---|---|---|---|---|
| 1 | **Shopopop** (France / EU) | B2B grocery & retail crowdshipping via shoppers' everyday trips | Up to **6 saved regular routes** + instant route-match alerts; strong B2B retail anchor partnerships; flexible wallet cashout; peer **referral bonus** after friend's first delivery. | Heavily car-dependent for heavy grocery bags; recipient home-wait scheduling friction when home delivery fails. | Save up to 6 `StudentRoute` schedules; campus peer referral (`referredById` → reward on 1st completed order); B2B anchor + Inter-Store Stock Transfers; contactless lockers replace doorstep waiting. |
| 2 | **Roadie / UPS** (USA) | On-the-way & same-day crowdshipping backed by retail chains | Massive B2B anchor volume (Home Depot, pharmacies, airports); clear upfront payout preview & gig bundling along highways. | Top driver complaints: **unpaid wait times** at store pickup, **app lock-ups** when recipient is absent or barcode fails, rigid support queues, and private-car detour emissions. | **Self-service Incident Release** + automatic waiting/travel stipend (`5.000đ–8.000đ`) on locker/merchant fault; 24/7 Smart Locker / PUDO eliminates recipient no-shows; zero car detours. |
| 3 | **Cocolis** (France / EU) | Co-transporting parcels along intercity & urban car/van trips | **Transparent tiered insurance** priced openly by declared value at checkout (MAIF partnership); smooth route-alert subscription for carriers. | Peer-to-peer chat negotiation overhead; slow dispute resolution where users felt left mediating claims themselves; inconsistent handoff timing. | Keep UniWay's instant checkout tiered protection (`BASIC ≤ 500k` / `PLUS 1% ≤ 2M`); eliminate price haggling with deterministic Hanoi transit pricing; Admin-driven 4-Stage Photo Arbitration. |
| 4 | **Yper** (France) | Retail click-and-collect + crowdshipping (groceries, flowers, wine) | Clean **B2B merchant SaaS** + micro-hub network; simple mobile booking for local shops; easy onboarding for part-time shoppers. | User reviews cited **slow/unresponsive support** during damaged/missing items and uneven order density outside peak retail hours. | Dedicated 1-tap emergency support sheet + fast Admin Dispute Workbench; SLA > 2h unmatched alert with Backup Courier dispatch so merchants never see stranded orders. |
| 5 | **CrowdShip Đan Mạch** (Denmark — DTU / Public Transit Field Test) | Public-transit commuters carrying parcels between station Smart Lockers | Proved transit commuters gladly carry light parcels (`≤ 2 kg`) when **locker-to-locker takes < 5–7 min**; identified **visual locker wayfinding** (photos showing exact station surroundings) as the #1 UX multiplier. | Commuters hesitated or abandoned when lockers were tucked inside confusing station exits without landmark photos or clear unlock steps. | Add `landmarkPhotoUrl` & `wayfindingHint` on `SmartLocker`; display origin landmark photo on `MATCHED` and destination landmark photo right after origin door closes (`PICKED_UP` / `IN_TRANSIT`). |
| 6 | **Chronobee** (France) | Urban crowdshipping connecting local stores and walkers/cyclists | Ultra-local neighborhood positioning and green eco-messaging aligned with short urban hops. | **Direct hand-to-hand delivery** forced tight alignment between merchant prep, courier arrival, and recipient presence — causing high cancellation & poor reliability. | Decouple all 3 actors in time via 24/7 Smart Lockers & Partner PUDO counters (asynchronous deposit → transit → 48h pickup). |
| 7 | **DHL MyWays** (Sweden — Stockholm Pilot) | Crowdsourced last-mile delivery from DHL ServicePoints to recipients | Backed by trusted carrier brand; clean app showing nearby parcels on map with flexible micro-rewards for commuters/students. | Pilot **discontinued** due to low sustained density in non-central zones, recipient home-availability mismatch, and weak economics per isolated parcel. | Concentrate strictly on **4 high-density Hanoi university clusters + 20 active Metro 2A/3 stations**; unlock multi-order bundling (`≤ 3` parcels, `≤ 2,0 kg`) to raise student earnings per commute. |
| 8 | **BringBee** (Switzerland — ETH Zurich / Migros) | Community crowdshipping for retail & grocery runs | Strong academic/university community roots and zero-asset startup philosophy. | **Shut down** due to classic **chicken-and-egg sparsity** (too few recurring orders per corridor) and weak merchant integration without automated stock/order flow. | Solve liquidity via B2B retail anchors, **Inter-Store Stock Transfers**, Bulk CSV upload, Webhook/API integrations, and 2-hop Relay hubs (`C01`, `S8`) connecting separate lines. |
| 9 | **PiggyBaggy** (Finland — Helsinki / Jyväskylä) | Peer-to-peer commuter parcel ridesharing on buses/bikes | Pioneered true **zero-detour public-transit** ridesharing for parcels with strong sustainability ethos and low operational overhead. | **Failed to scale commercially** because pure C2C errands lacked predictable daily density, insurance/trust rails were thin, and manual sender-courier coordination created friction. | Keep PiggyBaggy's zero-detour bus/Metro DNA, but add commercial B2B order supply, automated locker handoffs, AES-encrypted BYOL vaulting, and 4-Stage Photo Protection. |
| 10 | **Renren Kuaidi** (China) | Crowdsourced freelance courier network ("everyone is a courier") | Rapid viral courier recruitment through simple smartphone registration and peer-to-peer direct dispatch. | **Severe backlash & collapse risk** from forcing couriers to **freeze credit-card / cash collateral equal to parcel value**, plus **privacy leaks** of sender/recipient phone numbers & addresses. | Strictly **0đ collateral & 0đ COD** for students; masked phone numbers + anonymous in-app chat; **instant privacy scrubbing** (delete raw GPS trail & hide BYOL/OTP codes on `COMPLETED`). |

---

## Courier UX & Retention

Consult this section whenever designing or upgrading `/student`, matching algorithms, notifications, wallet payouts, or locker pickup/dropoff screens.

### 1. Six Saved Commute Routes & Proactive Alerts (Shopopop + Cocolis)
- **Limit & Structure:** Allow up to **6 active `StudentRoute` profiles** per student (e.g., *Mon/Wed/Fri Morning Metro 2A*, *Tue/Thu Afternoon Bus 32*, *Weekend Part-time Metro 3*).
- **Passive Matching UX:** When a merchant deposits an order (`DEPOSITED_ORIGIN`) or a relay leg opens (`OPEN`), match against all saved routes (`origin → dest` corridor + day-of-week + time slot) and trigger an immediate `Notification` (*"Có đơn mới khớp tuyến đi học sáng nay: +22.000đ · 0,6 kg"*).
- **Zero-Friction Priority Shift:** Pair saved routes with 1-tap **"Ca đi học ưu tiên"** (`POST /api/student/shift`) giving a 10-minute priority window without any minimum shift quota.

### 2. Visual Locker Wayfinding (Denmark CrowdShip Field Test)
- **Why It Matters:** First-time couriers experience acute anxiety looking for a locker at crowded stations (Cát Linh, Cầu Giấy, Yên Nghĩa, Bách Khoa). Removing spatial uncertainty boosts acceptance and completion rates dramatically.
- **Implementation Standard:**
  - Store `landmarkPhotoUrl` (real station entrance/locker surrounding photo) and `wayfindingHint` (1-line directional cue, e.g., *"Cổng ra B tầng 1 Ga Cát Linh, sát cột thang cuốn hướng Hào Nam"*) on `SmartLocker`.
  - **Progressive Timing:**
    - When `status === "MATCHED"`: prominently display the **Origin Locker landmark photo + wayfinding hint** inside Step 1 of `ActiveTripsTab`.
    - Immediately after `PICKED_UP` / `IN_TRANSIT`: switch the visual cue to the **Destination Locker landmark photo + wayfinding hint** so the student already knows which exit gate to walk toward before stepping off the train/bus.

### 3. Peer Campus Referral & Flexible Payouts (Shopopop + PiggyBaggy)
- **Referral Mechanics:** Every verified student gets a clean referral code (e.g., `UNI-MINH24`). When a classmate signs up with that code and completes their **first verified safe delivery** (`COMPLETED` with intact seal), atomically credit a modest mutual bonus (e.g., `+15.000đ` each) via `WalletTransaction (REFERRAL_BONUS)`.
- **Why After 1st Completed Delivery:** Eliminates fake-signup abuse while naturally clustering couriers inside the exact same university dorms and transit corridors.
- **Flexible Wallet Cashout:** Keep minimum withdrawal accessible (e.g., `50.000đ`) with instant payout release for `GOLD` students and 2-hour auto-release for `BRONZE/SILVER` — never trap student earnings behind artificial monthly thresholds.

---

## B2B Density & Critical Mass

Consult this section whenever upgrading `/merchant`, order creation, pricing, or partner onboarding.

### 1. Anchor B2B Retail & Inter-Store Stock Transfers (Shopopop + BringBee Lesson)
- **Why C2C Fails Alone:** Individual peer errands are unpredictable in both time and geography. Multi-branch shops, university bookstores, optical/cosmetics chains, and campus print centers ship **every single day** between fixed urban nodes.
- **Inter-Store Stock Transfer Mode (`orderType: "INTER_STORE_TRANSFER"`):**
  - Enable a merchant account to save **Branch Profiles** (each linked to its nearest Hanoi Metro/Bus locker or PUDO counter, e.g., *Chi nhánh Cầu Giấy → S8*, *Chi nhánh Đống Đa → C03*, *Chi nhánh Hà Đông → C09*).
  - Provide a 1-click **"Chuyển kho giữa 2 chi nhánh"** preset on `/merchant` that auto-fills origin locker, destination locker, receiving branch manager contact, and standard micro-SKU carton parameters (`≤ 2,0 kg`).
  - Combine with **Multi-Drop Same-Corridor** (up to 5 drops per checkout) and **Bulk CSV Upload** so B2B anchors supply steady morning/afternoon waves aligned with student commute peaks (`06:30–09:00` and `16:30–19:30`).

### 2. Two-Sided Unit Economics Balance
- Keep merchant fees **25–35% below motorbike express** (`~26.000đ–34.000đ` vs `~40.000đ–50.000đ`), while protecting student net earnings at **`18.000đ–25.000đ/đơn`** (scaling up to `54.000đ–70.000đ/chuyến` when bundling 2–3 micro-parcels `≤ 2,0 kg`).
- Always show the **3-line transparent fee breakdown** (`Tiền công sinh viên + Phí tủ/PUDO + Phí bảo vệ & nền tảng`) so neither merchants nor students ever suspect hidden skimming.

---

## Concrete Next.js / Prisma Mapping for UniWay

When implementing upgrades inspired by this matrix in UniWay, map them cleanly to the existing stack:

| Global Pattern | Prisma Model / Field Target | API Route(s) | UI Component(s) |
|---|---|---|---|
| **6 Saved Commute Routes** | `StudentRoute` (enforce max 6 active per `userId`) | `GET/POST /api/student/routes`, `DELETE /api/student/routes/[id]` | `src/components/student/RoutesTab.tsx` |
| **Campus Peer Referral** | `User.referralCode`, `User.referredById`, `User.referralRewarded`, `WalletTransaction.type = "REFERRAL_BONUS"` | `POST /api/auth/register`, payout hook on 1st completion in `kiosk/action` & `pudo/handover` | `src/components/student/WalletGreenTab.tsx`, `src/app/login/page.tsx` |
| **Locker Wayfinding Photo** | `SmartLocker.landmarkPhotoUrl`, `SmartLocker.wayfindingHint` | `GET /api/lockers`, `GET /api/student/dashboard`, `GET /api/track/[token]` | `src/components/student/ActiveTripsTab.tsx`, `src/app/track/[token]/page.tsx`, `src/components/map/HanoiTransitMapInner.tsx` |
| **Inter-Store Stock Transfer** | `MerchantBranch` (or `Order.orderKind = "CUSTOMER_DELIVERY" | "INTER_STORE_TRANSFER"`) | `POST /api/merchant/orders`, `POST /api/merchant/orders/bulk` | `src/components/merchant/CreateOrderTab.tsx` |
| **Self-Service Incident Release + Wait Stipend** | `Order.status = "REJECTED_AT_PICKUP" | "LOCKER_FAULT_RELEASED"`, `WalletTransaction.type = "WAIT_STIPEND"` | `POST /api/student/orders/[id]/reject-pickup`, `POST /api/student/orders/[id]/cancel-bundle-item` | `src/components/student/ActiveTripsTab.tsx` |
| **Instant Privacy Scrubbing** | Purge `OrderLocationPing` on `COMPLETED`; redact `externalPickupCode`/`externalDropoffCode` & mask contact info | `POST /api/kiosk/action`, `POST /api/pudo/handover`, `GET /api/track/[token]` | `src/app/track/[token]/page.tsx`, `src/components/OrderChatBox.tsx` |
