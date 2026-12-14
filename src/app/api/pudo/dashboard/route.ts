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
          ],
        },
        include: {
          pickupLocker: { select: { id: true, code: true, shortName: true, name: true, slotFeeVnd: true } },
          dropoffLocker: { select: { id: true, code: true, shortName: true, name: true, slotFeeVnd: true } },
          merchant: { select: { fullName: true, shopName: true } },
          student: { select: { fullName: true, universityName: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 40,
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
      const atPickup = stationIdSet.has(o.pickupLockerId) && ["DEPOSITED_ORIGIN", "MATCHED"].includes(o.status);
      const atDropoff = stationIdSet.has(o.dropoffLockerId) && o.status === "DROPPED_OFF_DEST";
      return atPickup || atDropoff;
    });

    const incomingForCustody = orders.filter((o) => {
      const shopIncoming = stationIdSet.has(o.pickupLockerId) && o.status === "CREATED";
      const studentIncoming =
        stationIdSet.has(o.dropoffLockerId) && ["PICKED_UP", "IN_TRANSIT"].includes(o.status);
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
