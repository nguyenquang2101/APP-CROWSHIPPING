export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [
      metro2aCount,
      metro3ActiveCount,
      metro3UpcomingCount,
      busHubCount,
      totalSlotCount,
      availableSlotCount,
      userCount,
      demoAccounts,
      orderCount,
      auditLogCount,
      pendingKycCount,
      pendingWithdrawals,
      openIncidents,
    ] = await Promise.all([
      prisma.smartLocker.count({ where: { type: "METRO_2A", status: "ACTIVE" } }),
      prisma.smartLocker.count({ where: { type: "METRO_3", status: "ACTIVE" } }),
      prisma.smartLocker.count({ where: { type: "METRO_3", status: "UPCOMING" } }),
      prisma.smartLocker.count({ where: { type: "BUS_HUB", status: "ACTIVE" } }),
      prisma.lockerSlot.count(),
      prisma.lockerSlot.count({ where: { status: "AVAILABLE" } }),
      prisma.user.count(),
      prisma.user.findMany({
        where: { isDemoAccount: true },
        select: { email: true, fullName: true, role: true, universityName: true, shopName: true },
      }),
      prisma.order.count(),
      prisma.lockerAuditLog.count(),
      prisma.user.count({ where: { role: "STUDENT", verificationStatus: "PENDING" } }),
      prisma.walletTransaction.count({
        where: { type: "WITHDRAWAL_REQUEST", status: "PENDING" },
      }),
      prisma.incidentReport.count({ where: { status: { in: ["OPEN", "INVESTIGATING"] } } }),
    ]);

    return NextResponse.json({
      status: "ok",
      app: "UniWay — Giao hàng tiện chuyến xanh cùng xe buýt & Metro Hà Nội",
      database: "SQLite (Prisma ORM · PostgreSQL-ready)",
      stats: {
        metro2aStations: metro2aCount,
        metro3CommercialStations: metro3ActiveCount,
        metro3UpcomingStations: metro3UpcomingCount,
        commercialMetroTotal: metro2aCount + metro3ActiveCount,
        busHubLockers: busHubCount,
        activeLockersTotal: metro2aCount + metro3ActiveCount + busHubCount,
        totalPhysicalSlots: totalSlotCount,
        availablePhysicalSlots: availableSlotCount,
        users: userCount,
        orders: orderCount,
        lockerAuditLogs: auditLogCount,
        pendingKycStudents: pendingKycCount,
        pendingWithdrawals,
        openIncidents,
      },
      demoAccounts,
    });
  } catch (error) {
    console.error("Health check error:", error);
    return NextResponse.json(
      { status: "error", message: "Database connection failed" },
      { status: 500 }
    );
  }
}
