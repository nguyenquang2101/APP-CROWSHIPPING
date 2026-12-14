---
name: global-crowdshipping-playbook
description: Applies global crowdshipping best practices, UX patterns, and anti-failure guardrails (synthesized from Shopopop, Roadie, Cocolis, Yper, Denmark CrowdShip, Chronobee, DHL MyWays, BringBee, PiggyBaggy, and Renren Kuaidi) when auditing, designing, or upgrading features in UniWay. Use whenever adding delivery workflows, matching logic, pricing/incentives, locker UX, trust/privacy safeguards, or merchant retention tools.
---

# Global Crowdshipping Playbook for UniWay

## 1. Goal

Upgrade **UniWay** beyond the fatal failure modes that killed or stalled most crowdshipping startups worldwide (BringBee, PiggyBaggy, DHL MyWays, Renren Kuaidi, Chronobee) while compounding the proven mechanics of global survivors (Shopopop, Roadie, Cocolis, Yper, Denmark CrowdShip).

Every product and engineering change MUST preserve UniWay's three non-negotiable pillars:
1. **Hanoi Public-Transit Commuters Only:** Verified university students already riding Hanoi Metro (Lines 2A & 3) and public buses — never a disguised motorbike gig fleet.
2. **100% Contactless Locker & PUDO Backbone:** Smart Lockers (Viettel SmartBox, VNPost Post Smart, SantaPocket) + campus PUDO counters remove recipient-scheduling friction.
3. **Radical First-Time Clarity:** Clean 60-30-10 UI, plain everyday Vietnamese, zero hidden fees, zero academic/survey clutter.

---

## 2. Core Product Design Rules (Học ưu điểm thế giới)

### Rule 1 — Effortless Commute Matching (Shopopop + Cocolis)
- Let every student save up to **6 recurring commute routes** (`StudentRoute` with days of week, time slot, and Metro/Bus corridor) so UniWay matches orders passively without constant manual searching.
- Push **instant route-match notifications** (in-app + optional webhook/Telegram) the moment a merchant deposits a parcel matching one of the student's saved routes or active shift corridor.
- Maintain **flexible, low-friction wallet withdrawals** (no high lock-in threshold) and a **campus peer referral bonus** (*Mời bạn cùng trường*) that pays both students automatically **only after the referred friend completes their first verified delivery** (prevents fake-account farming while driving organic cluster density).

### Rule 2 — Zero-Friction Locker Wayfinding (Denmark CrowdShip Field Test)
- Field trials in Denmark proved that *"not finding the locker inside a busy transit hub"* is the #1 abandonment point and directly governs perceived ease/control.
- Every locker pickup and dropoff screen MUST show a **real-world landmark photo of the locker/PUDO counter with surrounding context** (exact Metro exit gate, escalator/bus shelter landmark, floor/sidewalk cue) alongside the 2-line provider unlock instructions:
  - Reveal the **origin station photo** immediately upon accepting an order (`MATCHED`).
  - Reveal the **destination station photo** immediately after confirming pickup / closing the origin locker door (`PICKED_UP` / `IN_TRANSIT`).

### Rule 3 — B2B Anchor & Inter-Store Transfers (Shopopop + BringBee Lesson)
- Never rely on sporadic C2C personal errands — BringBee and PiggyBaggy died from sub-critical C2C liquidity.
- Treat retail/campus B2B merchants as daily volume anchors and explicitly support **Inter-Store Stock Transfers** (*Chuyển hàng tồn kho giữa các chi nhánh nội đô*, e.g., a bookstore, cosmetics shop, or pharmacy chain rebalancing micro-stock `≤ 2,0 kg` between Cầu Giấy, Đống Đa, and Hà Đông branches along Metro 2A/3).
- Support recurring/batch creation (CSV + multi-drop same-corridor + inter-store templates) so a single B2B partner generates predictable daily parcel density on core student corridors.

### Rule 4 — Transparent Tiered Protection & Instant Privacy Scrubbing (Cocolis + Renren Kuaidi)
- Offer **transparent tiered parcel protection** priced openly by declared value right inside merchant checkout (`BASIC` included up to 500k VNĐ; `PLUS` 1% up to 2M VNĐ with invoice proof) — **never** require students to put up collateral or card holds.
- Enforce **instant post-completion privacy scrubbing**: the moment an order reaches `COMPLETED`, automatically purge raw student GPS trails (`OrderLocationPing`), expire/redact one-time BYOL/locker access codes from public tracking responses, and mask sensitive contact/chat details between sender, courier, and recipient.

### Rule 5 — Green Integrity Guardrail
- UniWay's climate and cost advantage exists ONLY when parcels hitchhike on **pre-existing public-transit trips**.
- Restrict parcels to transit-friendly micro-dimensions (`≤ 2,0 kg`, `≤ 35 × 25 × 15 cm`), match strictly along forward Metro/Bus corridors (zero detour routing), and NEVER introduce full-time quotas, speed-racing incentives, or car/motorbike-centric pricing that encourages students to make dedicated private-vehicle trips (which causes a CO₂ rebound effect).

---

## 3. Hard Constraints — "DO NOT" Anti-Patterns (Né vết xe đổ thế giới)

1. **DO NOT trap students in unpaid waiting or app lock-ups (Roadie lesson):**
   - Never force a student to stay stuck on an active trip screen waiting on a broken locker, missing merchant deposit, or unreachable support line.
   - Always provide a **self-service Incident Release** (*Báo sự cố tự giải phóng đơn*) backed by photo proof (e.g., Mốc 2 rejection at pickup / locker door fault) that immediately frees the student's active slot + pays a **minimum waiting/travel stipend** (e.g., `5.000đ–8.000đ`) when the fault belongs to the merchant or locker.
2. **DO NOT require parcel-value collateral, cash advances (COD), or card holds from students (Renren Kuaidi lesson):**
   - UniWay stays **100% Zero-COD & Zero-Collateral**; merchants fund escrow upfront and platform protection covers verified transit risks.
3. **DO NOT require direct hand-to-hand doorstep delivery dependent on recipient availability (Chronobee & Roadie lesson):**
   - Every normal delivery MUST terminate at a **24/7 Smart Locker or Partner PUDO counter** (with 48h pickup window + proxy OTP option), never making a student wait outside an apartment gate for a recipient.
4. **DO NOT abandon customer/courier support or dump disputes onto users to argue privately (Yper & Cocolis lesson):**
   - Keep UniWay as the active, fast-SLA neutral arbitrator using the **4-Stage Photo Evidence Workbench** (`MERCHANT_DEPOSIT → STUDENT_PICKUP → STUDENT_DROPOFF → RECEIVER_CLAIM`) with deterministic fault-matrix compensation rules.
5. **DO NOT introduce academic, survey, Likert, Living Lab, or SmartPLS artifacts:**
   - UniWay is a **100% independent commercial startup product**; keep all copy, schemas, APIs, and dashboards strictly operational and customer-facing.

---

## 4. Decision Tree (Cây quyết định khi thiết kế tính năng mới)

Follow this routing tree BEFORE writing schema migrations, API routes, or UI components:

- **Modifying Student matching, saved routes, referrals, locker wayfinding, or wallet payouts?**
  → Read [references/global-cases-matrix.md](./references/global-cases-matrix.md) section **`Courier UX & Retention`**.
- **Modifying protection tiers, incident handling, locker faults, app recovery, disputes, or PII/GPS privacy?**
  → Read [references/failure-modes-checklist.md](./references/failure-modes-checklist.md) section **`Trust, Liability & App Lock-up Prevention`**.
- **Modifying Merchant order creation, inter-store transfers, B2B retention, pricing, or network liquidity?**
  → Read [references/global-cases-matrix.md](./references/global-cases-matrix.md) section **`B2B Density & Critical Mass`** AND [references/failure-modes-checklist.md](./references/failure-modes-checklist.md) sections **Failure Modes 1 & 2**.
- **Adding any new courier incentive, shift rule, or routing optimization?**
  → Verify compliance with **Rule 5 (Green Integrity Guardrail)** and cross-check [references/failure-modes-checklist.md](./references/failure-modes-checklist.md) **Failure Mode 5**.

---

## 5. Audit Checklist (8 câu hỏi bắt buộc tự kiểm tra trước khi commit code)

Before finishing any UniWay feature or refactor, verify ALL 8 items:

1. **Commute Fit & No Quotas:** Does this change keep students free to choose orders along up to 6 saved Metro/Bus routes with zero daily quotas and zero rejection penalties?
2. **Locker Wayfinding Clarity:** Does every pickup/dropoff UI display the station provider badge, 2-line unlock guide, and real-world landmark/entrance photo cue so a first-time user can locate the locker effortlessly?
3. **Zero Unpaid Wait / No App Lock-Up:** If a locker jams, a BYOL code fails, or a parcel is damaged at pickup, can the student self-release with photo proof in < 30 seconds without losing trust score or getting locked out of other orders?
4. **B2B Density & Unit Economics:** Does the merchant flow support repeat B2B volume (multi-drop / inter-store transfer / CSV) with a transparent 3-line fee breakdown (`Student Net + Locker/PUDO Fee + Platform/Protection Fee`)?
5. **Zero-COD & Zero-Collateral:** Is it impossible for a student to ever advance cash or have personal card/wallet funds frozen as parcel collateral?
6. **4-Stage Evidence & Active Arbitration:** Does every custody handoff log timestamped state/photo evidence and route disputes cleanly into Admin's 4-Stage Arbitration Workbench rather than leaving users to argue alone?
7. **Instant Privacy & Secret Scrubbing:** Are raw GPS pings purged and decrypted BYOL/OTP codes withheld from public endpoints and unaccepted feeds (and scrubbed after `COMPLETED`)?
8. **Green Integrity & Commercial Purity:** Does the feature strictly serve pre-existing Hanoi Metro/Bus trips (`≤ 2,0 kg`, shoebox size) with plain everyday Vietnamese copy and zero academic/survey/NCKH elements?
