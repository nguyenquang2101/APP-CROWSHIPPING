export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { getVietQrConfig, isLocalSepaySandboxEnabled } from "@/lib/vietqr";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user, error } = await requireRole(["MERCHANT"]);
    if (error) return error;

    await prisma.paymentOrder.updateMany({
      where: {
        userId: user.id,
        status: "PENDING",
        expiresAt: { lte: new Date() },
      },
      data: { status: "EXPIRED" },
    });

    const [orders, transactions, incidents, paymentOrders] = await Promise.all([
      prisma.order.findMany({
        where: { merchantId: user.id },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
          transferLocker: true,
          student: {
            select: {
              id: true,
              fullName: true,
              phoneMasked: true,
              universityName: true,
              ratingAvg: true,
            },
          },
          legs: {
            include: {
              originLocker: { select: { code: true, shortName: true, name: true } },
              destLocker: { select: { code: true, shortName: true, name: true } },
              student: { select: { fullName: true, universityName: true } },
            },
            orderBy: { legNumber: "asc" },
          },
          lockerAuditLogs: {
            include: {
              locker: { select: { code: true, shortName: true } },
              actor: { select: { fullName: true, role: true } },
            },
            orderBy: { createdAt: "asc" },
          },
          checkpoints: {
            orderBy: { capturedAt: "asc" },
          },
          incidentReports: { orderBy: { createdAt: "desc" } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.walletTransaction.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      prisma.incidentReport.findMany({
        where: { order: { merchantId: user.id } },
        include: {
          order: {
            select: {
              id: true,
              trackingCode: true,
              itemTitle: true,
              declaredValueVnd: true,
              insurancePolicyNo: true,
              status: true,
            },
          },
          reporter: {
            select: { fullName: true, role: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.paymentOrder.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
    ]);

    const nonCancelledOrders = orders.filter((o) => o.status !== "CANCELLED");
    const totalSavedVsMotorbike = nonCancelledOrders.reduce(
      (sum, o) => sum + Math.max(0, o.motorbikeCompareVnd - o.merchantFeeVnd),
      0
    );
    const avgSavingsPercent =
      nonCancelledOrders.length > 0
        ? Math.round(
            (nonCancelledOrders.reduce(
              (acc, o) =>
                acc +
                (o.motorbikeCompareVnd > 0
                  ? (o.motorbikeCompareVnd - o.merchantFeeVnd) / o.motorbikeCompareVnd
                  : 0.3),
              0
            ) /
              nonCancelledOrders.length) *
              100
          )
        : 30;
    const totalCo2Saved = Number(
      nonCancelledOrders.reduce((sum, o) => sum + o.co2SavedKg, 0).toFixed(2)
    );

    const sanitizedOrders = orders.map(({ externalPickupCode, externalDropoffCode, ...rest }) => ({
      ...rest,
      hasExternalPickupCode: Boolean(externalPickupCode),
      hasExternalDropoffCode: Boolean(externalDropoffCode),
    }));

    return NextResponse.json({
      user,
      orders: sanitizedOrders,
      transactions,
      incidents,
      paymentOrders,
      bankConfig: getVietQrConfig(),
      sandboxEnabled: isLocalSepaySandboxEnabled(),
      summary: {
        totalOrders: orders.length,
        awaitingDeposit: orders.filter((o) => o.status === "CREATED").length,
        inProgress: orders.filter((o) =>
          ["DEPOSITED_ORIGIN", "MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"].includes(o.status)
        ).length,
        readyForRecipient: orders.filter((o) => o.status === "DROPPED_OFF_DEST").length,
        completed: orders.filter((o) => o.status === "COMPLETED").length,
        incidentCount: incidents.length,
        totalSavedVsMotorbike,
        avgSavingsPercent,
        totalCo2Saved,
      },
    });
  } catch (error) {
    console.error("GET /api/merchant/dashboard error:", error);
    return NextResponse.json({ error: "Không thể tải bảng điều khiển Nhà bán hàng" }, { status: 500 });
  }
}
