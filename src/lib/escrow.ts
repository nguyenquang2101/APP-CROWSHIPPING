// Server-only Escrow Reconciliation, Physical Slot Lifecycle & Secure Token Helpers
import crypto from "crypto";
import type { Prisma } from "@prisma/client";

/**
 * Only PARTNER_API physical lockers reserve/decrement an internal LockerSlot row.
 * PUDO_COUNTER (manual counter shelf) and PASSTHROUGH_BYOL (external provider app)
 * must NEVER consume or leak internal LockerSlot capacity.
 */
export function shouldReservePhysicalSlot(integrationMode?: string | null): boolean {
  return integrationMode === "PARTNER_API";
}

/**
 * Generates an unguessable 144-bit URL-safe recipient pickup token (`trk_...`).
 */
export function generateSecureTrackToken(): string {
  return `trk_${crypto.randomBytes(18).toString("base64url")}`;
}

/**
 * Extracts the last 4 digits of a raw or masked Vietnamese phone number.
 */
export function extractPhoneLast4(phone: string | null | undefined): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length >= 4) return digits.slice(-4);
  return digits.padStart(4, "0");
}

/**
 * Generates a collision-resistant tracking code (e.g., UW-2A-482910) verified against the DB.
 */
export async function generateUniqueTrackingCode(
  tx: Prisma.TransactionClient,
  prefix: string
): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const num = crypto.randomInt(100000, 999999);
    const candidate = `${prefix}-${num}`;
    const exists = await tx.order.findUnique({
      where: { trackingCode: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  return `${prefix}-${Date.now().toString().slice(-7)}`;
}

/**
 * Releases any LockerSlot still occupied/reserved by a given order and safely increments
 * SmartLocker.availableSlots (never exceeding totalSlots).
 */
export async function releaseOrderHeldSlots(
  tx: Prisma.TransactionClient,
  orderId: string
): Promise<number> {
  const heldSlots = await tx.lockerSlot.findMany({
    where: {
      currentOrderId: orderId,
      status: { in: ["RESERVED", "OCCUPIED"] },
    },
    select: { id: true, lockerId: true, size: true },
  });

  if (heldSlots.length === 0) return 0;

  let releasedCount = 0;
  for (const slot of heldSlots) {
    const freed = await tx.lockerSlot.updateMany({
      where: {
        id: slot.id,
        currentOrderId: orderId,
        status: { in: ["RESERVED", "OCCUPIED"] },
      },
      data: { status: "AVAILABLE", currentOrderId: null },
    });

    if (freed.count > 0) {
      releasedCount++;
      const [availTotal, availSmall, availMedium] = await Promise.all([
        tx.lockerSlot.count({ where: { lockerId: slot.lockerId, status: "AVAILABLE" } }),
        tx.lockerSlot.count({ where: { lockerId: slot.lockerId, status: "AVAILABLE", size: "S" } }),
        tx.lockerSlot.count({ where: { lockerId: slot.lockerId, status: "AVAILABLE", size: "M" } }),
      ]);
      await tx.smartLocker.update({
        where: { id: slot.lockerId },
        data: {
          availableSlots: availTotal,
          smallSlotsAvail: availSmall,
          mediumSlotsAvail: availMedium,
        },
      });
    }
  }

  return releasedCount;
}

/**
 * Atomically settles or refunds a Merchant's Zero-COD escrow for an order.
 * Guarded by `escrowSettledAt: null` so it is 100% idempotent and can NEVER double-refund
 * or double-decrement `merchant.escrowBalance`.
 */
export async function settleMerchantEscrow(
  tx: Prisma.TransactionClient,
  orderId: string,
  mode: "SETTLE" | "REFUND",
  refundReason?: string
): Promise<{ settled: boolean; amountVnd: number; releasedSlots: number }> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      trackingCode: true,
      merchantId: true,
      merchantFeeVnd: true,
      escrowSettledAt: true,
    },
  });

  if (!order || order.escrowSettledAt) {
    return { settled: false, amountVnd: 0, releasedSlots: 0 };
  }

  const claim = await tx.order.updateMany({
    where: { id: orderId, escrowSettledAt: null },
    data: { escrowSettledAt: new Date() },
  });

  if (claim.count === 0) {
    return { settled: false, amountVnd: 0, releasedSlots: 0 };
  }

  const merchant = await tx.user.findUnique({
    where: { id: order.merchantId },
    select: { id: true, escrowBalance: true },
  });

  const amount = Math.max(0, order.merchantFeeVnd);
  if (merchant && amount > 0) {
    const escrowDec = Math.min(Math.max(0, merchant.escrowBalance), amount);

    if (mode === "SETTLE") {
      if (escrowDec > 0) {
        await tx.user.update({
          where: { id: merchant.id },
          data: { escrowBalance: { decrement: escrowDec } },
        });
      }
      return { settled: true, amountVnd: amount, releasedSlots: 0 };
    }

    // REFUND mode: release escrow AND credit walletBalance back to Merchant
    await tx.user.update({
      where: { id: merchant.id },
      data: {
        ...(escrowDec > 0 ? { escrowBalance: { decrement: escrowDec } } : {}),
        walletBalance: { increment: amount },
      },
    });

    await tx.walletTransaction.create({
      data: {
        userId: merchant.id,
        orderId: order.id,
        type: "ESCROW_REFUND",
        status: "COMPLETED",
        amountVnd: amount,
        description:
          refundReason ||
          `Hoàn tiền tạm giữ đơn hủy ${order.trackingCode} về Ví Cửa hàng`,
      },
    });

    const releasedSlots = await releaseOrderHeldSlots(tx, order.id);
    return { settled: true, amountVnd: amount, releasedSlots };
  }

  const releasedSlots = mode === "REFUND" ? await releaseOrderHeldSlots(tx, order.id) : 0;
  return { settled: true, amountVnd: amount, releasedSlots };
}
