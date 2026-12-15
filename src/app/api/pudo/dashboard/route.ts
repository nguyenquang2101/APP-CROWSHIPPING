export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requireRole(["PUDO_PARTNER", "ADMIN"]);
    if (auth.error) return auth.error;
    const { user } = auth;

    const stations = await prisma.smartLocker.findMany({
      where: {
        integrationMode: "PUDO_COUNTER",
        status: "ACTIVE",
        ...(user.role === "PUDO_PARTNER" ? { partnerManagerId: user.id } : {}),
      },
      orderBy: { code: "asc" },
    });

    const stationIds = stations.map((s) => s.id);

    const [orders, transactions, partnerRecord] = await Promise.all([
      prisma.order.findMany({
        where: {
          status: { not: "CANCELLED" },
          OR: [
            { pickupLockerId: { in: stationIds } },
            { dropoffLockerId: { in: stationIds } },
            { transferLockerId: { in: stationIds } },
            { fallbackLockerId: { in: stationIds } },
          ],
        },
        // Explicit safe select: NEVER expose recipientOtp, recipientPickupToken, proxyOtp, otpPickup, otpDropoff, or BYOL codes!
        select: {
          id: true,
          trackingCode: true,
          status: true,
          isRelay: true,
          isReturn: true,
          itemTitle: true,
          weightKg: true,
          sizeCm: true,
          sealCode: true,
          pickupLockerId: true,
          dropoffLockerId: true,
          transferLockerId: true,
          fallbackLockerId: true,
          pickupSlotCode: true,
          dropoffSlotCode: true,
          transferSlotCode: true,
          recipientName: true,
          backupAssigned: true,
          createdAt: true,
          updatedAt: true,
          pickupLocker: {
            select: { id: true, code: true, shortName: true, name: true, slotFeeVnd: true },
          },
          dropoffLocker: {
            select: { id: true, code: true, shortName: true, name: true, slotFeeVnd: true },
          },
          transferLocker: {
            select: { id: true, code: true, shortName: true, name: true, slotFeeVnd: true },
          },
          merchant: { select: { fullName: true, shopName: true } },
          student: { select: { fullName: true, universityName: true } },
          legs: {
            select: {
              id: true,
              legNumber: true,
              status: true,
              originLockerId: true,
              destLockerId: true,
              student: { select: { fullName: true, universityName: true } },
            },
            orderBy: { legNumber: "asc" },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 60,
      }),
      prisma.walletTransaction.findMany({
        where: {
          userId: user.id,
          type: "PUDO_COMMISSION",
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      prisma.user.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          fullName: true,
          email: true,
          shopName: true,
          shopAddress: true,
          walletBalance: true,
        },
      }),
    ]);

    const stationIdSet = new Set(stationIds);

    const storedAtCounter = orders.filter((o) => {
      const atPickup =
        stationIdSet.has(o.pickupLockerId) && ["DEPOSITED_ORIGIN", "MATCHED"].includes(o.status);
      const atDropoff = stationIdSet.has(o.dropoffLockerId) && o.status === "DROPPED_OFF_DEST";
      const atTransfer =
        Boolean(o.transferLockerId && stationIdSet.has(o.transferLockerId)) &&
        o.isRelay &&
        o.legs.some(
          (l) => l.legNumber === 2 && ["OPEN", "MATCHED"].includes(l.status),
        );
      return atPickup || atDropoff || atTransfer;
    });

    const incomingForCustody = orders.filter((o) => {
      const shopIncoming = stationIdSet.has(o.pickupLockerId) && o.status === "CREATED";
      const studentIncoming =
        (stationIdSet.has(o.dropoffLockerId) && ["PICKED_UP", "IN_TRANSIT"].includes(o.status)) ||
        (Boolean(o.fallbackLockerId && stationIdSet.has(o.fallbackLockerId)) &&
          o.status === "REROUTING_FALLBACK") ||
        (Boolean(o.transferLockerId && stationIdSet.has(o.transferLockerId)) &&
          o.isRelay &&
          o.legs.some(
            (l) => l.legNumber === 1 && ["PICKED_UP", "IN_TRANSIT"].includes(l.status),
          ));
      return shopIncoming || studentIncoming;
    });

    const totalCommissionEarned = transactions.reduce(
      (sum, t) => sum + (t.amountVnd > 0 ? t.amountVnd : 0),
      0
    );

    return NextResponse.json({
      partner: partnerRecord,
      stations,
      storedAtCounter,
      incomingForCustody,
      transactions,
      summary: {
        stationCount: stations.length,
        storedCount: storedAtCounter.length,
        incomingCount: incomingForCustody.length,
        handoverCount: transactions.length,
        totalCommissionEarned,
      },
    });
  } catch (err) {
    console.error("GET /api/pudo/dashboard error:", err);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu Quầy Ký gửi PUDO" },
      { status: 500 }
    );
  }
}
