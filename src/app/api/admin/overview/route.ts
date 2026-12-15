export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { PARCEL_LIMITS } from "@/lib/hanoi-constants";
import { calculateAge } from "@/lib/utils";
import {
  PROVIDER_METADATA,
  type LockerProviderCode,
} from "@/lib/lockers/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user, error } = await requireRole(["ADMIN"]);
    if (error) return error;

    const [lockers, orders, students, withdrawals, incidents, auditLogs, pudoPartners] = await Promise.all([
      prisma.smartLocker.findMany({
        include: {
          slots: { orderBy: { slotCode: "asc" } },
        },
        orderBy: [{ type: "asc" }, { stationOrder: "asc" }, { code: "asc" }],
      }),
      prisma.order.findMany({
        include: {
          pickupLocker: { select: { code: true, shortName: true, lineCode: true, type: true } },
          dropoffLocker: { select: { code: true, shortName: true, lineCode: true, type: true } },
          transferLocker: { select: { code: true, shortName: true, lineCode: true, type: true } },
          merchant: { select: { shopName: true, fullName: true } },
          student: { select: { fullName: true, universityName: true } },
          legs: {
            include: {
              originLocker: { select: { code: true, shortName: true } },
              destLocker: { select: { code: true, shortName: true } },
              student: { select: { fullName: true } },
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
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.user.findMany({
        where: { role: "STUDENT" },
        select: {
          id: true,
          email: true,
          fullName: true,
          phoneMasked: true,
          dob: true,
          universityName: true,
          campusArea: true,
          studentCode: true,
          studentCardUrl: true,
          studentIdVerified: true,
          verificationStatus: true,
          isAvailable: true,
          walletBalance: true,
          totalCo2Saved: true,
          completedOrders: true,
          ratingAvg: true,
          createdAt: true,
        },
        orderBy: [{ verificationStatus: "asc" }, { createdAt: "desc" }],
        take: 200,
      }),
      prisma.walletTransaction.findMany({
        where: { type: "WITHDRAWAL_REQUEST" },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phoneMasked: true,
              universityName: true,
              walletBalance: true,
            },
          },
        },
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        take: 100,
      }),
      prisma.incidentReport.findMany({
        include: {
          order: {
            include: {
              pickupLocker: { select: { code: true, shortName: true } },
              dropoffLocker: { select: { code: true, shortName: true } },
              merchant: { select: { id: true, shopName: true, fullName: true } },
              student: {
                select: {
                  id: true,
                  fullName: true,
                  universityName: true,
                  trustScore: true,
                  trustTier: true,
                  walletBalance: true,
                  pendingBalance: true,
                  studentIdVerified: true,
                },
              },
              checkpoints: { orderBy: { capturedAt: "asc" } },
              lockerAuditLogs: {
                include: {
                  locker: { select: { code: true, shortName: true } },
                  actor: { select: { fullName: true, role: true } },
                },
                orderBy: { createdAt: "asc" },
              },
            },
          },
          reporter: { select: { fullName: true, role: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.lockerAuditLog.findMany({
        include: {
          locker: { select: { code: true, shortName: true, name: true } },
          actor: { select: { fullName: true, role: true } },
          order: { select: { trackingCode: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.user.findMany({
        where: { role: "PUDO_PARTNER" },
        select: {
          id: true,
          email: true,
          fullName: true,
          shopName: true,
          shopAddress: true,
          phoneMasked: true,
          walletBalance: true,
          managedLockers: {
            select: {
              id: true,
              code: true,
              name: true,
              shortName: true,
              address: true,
              slotFeeVnd: true,
              availableSlots: true,
              totalSlots: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    // Map orderId -> trackingCode so locker slot matrix shows exact order inside occupied slots
    const orderMap = new Map(orders.map((o) => [o.id, o]));

    // Business KPIs (net UniWay platform & protection fee — excludes pass-through locker/PUDO fees!)
    const validOrders = orders.filter((o) => o.status !== "CANCELLED");
    const totalOrders = validOrders.length;
    const netPlatformFee = (o: (typeof validOrders)[number]) =>
      o.platformFeeVnd > 0 || o.protectionFeeVnd > 0
        ? o.platformFeeVnd + o.protectionFeeVnd
        : Math.max(0, o.merchantFeeVnd - o.rewardVnd - o.lockerFeeVnd);
    const platformRevenueVnd = validOrders.reduce((sum, o) => sum + netPlatformFee(o), 0);
    const paidOrders = validOrders.filter((o) =>
      ["DROPPED_OFF_DEST", "COMPLETED"].includes(o.status)
    );
    const totalStudentRewardsVnd = paidOrders.reduce((sum, o) => sum + o.rewardVnd, 0);
    const matchedOrDone = validOrders.filter((o) =>
      ["MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK", "DROPPED_OFF_DEST", "COMPLETED", "INCIDENT"].includes(
        o.status
      )
    );
    const matchSuccessRatePct =
      totalOrders > 0 ? Math.round((matchedOrDone.length / totalOrders) * 100) : 0;
    const totalCo2SavedKg = Number(
      validOrders.reduce((sum, o) => sum + o.co2SavedKg, 0).toFixed(2)
    );

    // Transit Line Breakdown for Recharts (Metro 2A / Metro 3 / Xe buýt)
    const buckets = {
      METRO_2A: { name: "Metro 2A", orders: 0, revenueVnd: 0, co2Kg: 0, color: "#10B981" },
      METRO_3: { name: "Metro 3", orders: 0, revenueVnd: 0, co2Kg: 0, color: "#2563EB" },
      BUS: { name: "Xe buýt Hà Nội", orders: 0, revenueVnd: 0, co2Kg: 0, color: "#F59E0B" },
    };

    for (const o of validOrders) {
      const key =
        o.transitMode === "METRO"
          ? o.pickupLocker.lineCode === "2A"
            ? "METRO_2A"
            : "METRO_3"
          : "BUS";
      buckets[key].orders += 1;
      buckets[key].revenueVnd += netPlatformFee(o);
      buckets[key].co2Kg = Number((buckets[key].co2Kg + o.co2SavedKg).toFixed(2));
    }

    const lineBreakdown = [buckets.METRO_2A, buckets.METRO_3, buckets.BUS];

    // Overdue Parcel Alerts (> 24h sitting in Smart Locker) & SLA Unmatched Alerts (> 2h waiting, including Relay Leg 2!)
    const now = Date.now();
    const slaThresholdMs = 2 * 3600 * 1000; // 2 hours
    const slaAlerts = orders
      .filter((o) => {
        if (o.backupAssigned) return false;
        if (o.status === "DEPOSITED_ORIGIN" && !o.studentId) {
          const refMs = new Date(o.depositedAt ?? o.createdAt).getTime();
          return now - refMs >= slaThresholdMs;
        }
        if (o.isRelay && o.status === "IN_TRANSIT") {
          const leg2 = o.legs.find((l) => l.legNumber === 2 && l.status === "OPEN");
          if (leg2) {
            const leg1Done = o.legs.find((l) => l.legNumber === 1)?.droppedOffAt;
            const refMs = new Date(leg1Done ?? o.updatedAt).getTime();
            return now - refMs >= slaThresholdMs;
          }
        }
        return false;
      })
      .map((o) => {
        const leg2Open =
          o.isRelay && o.status === "IN_TRANSIT"
            ? o.legs.find((l) => l.legNumber === 2 && l.status === "OPEN")
            : null;
        const leg1Done = o.legs.find((l) => l.legNumber === 1)?.droppedOffAt;
        const refMs = leg2Open
          ? new Date(leg1Done ?? o.updatedAt).getTime()
          : new Date(o.depositedAt ?? o.createdAt).getTime();
        const waitingMinutes = Math.max(120, Math.round((now - refMs) / 60000));
        return {
          id: o.id,
          trackingCode: leg2Open ? `${o.trackingCode} (Chặng 2)` : o.trackingCode,
          itemTitle: o.itemTitle,
          pickupLockerCode:
            leg2Open && o.transferLocker ? o.transferLocker.code : o.pickupLocker.code,
          pickupLockerName:
            leg2Open && o.transferLocker ? o.transferLocker.shortName : o.pickupLocker.shortName,
          dropoffLockerCode: o.dropoffLocker.code,
          dropoffLockerName: o.dropoffLocker.shortName,
          pickupSlotCode: leg2Open ? o.transferSlotCode : o.pickupSlotCode,
          isRelay: o.isRelay,
          isReturn: o.isReturn,
          weightKg: o.weightKg,
          rewardVnd: leg2Open ? leg2Open.rewardVnd : o.rewardVnd,
          recommendedLine: leg2Open ? leg2Open.recommendedLine : o.recommendedLine,
          waitingMinutes,
        };
      })
      .sort((a, b) => b.waitingMinutes - a.waitingMinutes);

    const overdueThresholdMs = PARCEL_LIMITS.OVERDUE_LOCKER_HOURS * 3600 * 1000;
    const overdueOrders = orders
      .filter((o) => {
        if (o.status === "DEPOSITED_ORIGIN" && o.depositedAt) {
          return now - new Date(o.depositedAt).getTime() > overdueThresholdMs;
        }
        if (o.status === "DROPPED_OFF_DEST" && o.droppedOffAt) {
          return now - new Date(o.droppedOffAt).getTime() > overdueThresholdMs;
        }
        return false;
      })
      .map((o) => {
        const refTime =
          o.status === "DEPOSITED_ORIGIN"
            ? new Date(o.depositedAt!).getTime()
            : new Date(o.droppedOffAt!).getTime();
        const hoursStored = Math.round((now - refTime) / (3600 * 1000));
        return {
          id: o.id,
          trackingCode: o.trackingCode,
          itemTitle: o.itemTitle,
          status: o.status,
          lockerCode:
            o.status === "DEPOSITED_ORIGIN" ? o.pickupLocker.code : o.dropoffLocker.code,
          lockerName:
            o.status === "DEPOSITED_ORIGIN"
              ? o.pickupLocker.shortName
              : o.dropoffLocker.shortName,
          slotCode:
            o.status === "DEPOSITED_ORIGIN" ? o.pickupSlotCode : o.dropoffSlotCode,
          hoursStored,
        };
      });

    // Enrich locker slots with trackingCode for quick admin visibility
    const enrichedLockers = lockers.map((l) => ({
      ...l,
      slots: l.slots.map((s) => ({
        ...s,
        orderTrackingCode: s.currentOrderId
          ? orderMap.get(s.currentOrderId)?.trackingCode ?? null
          : null,
      })),
    }));

    // Enrich students with computed age
    const enrichedStudents = students.map((s) => ({
      ...s,
      age: s.dob ? calculateAge(s.dob) : null,
    }));

    // Multi-partner Locker & PUDO Aggregator overview stats
    const providerKeys: LockerProviderCode[] = [
      "VIETTEL_SMARTBOX",
      "VNPOST_POSTSMART",
      "SANTAPOCKET",
      "UNIWAY_PUDO",
    ];
    const providerStats = providerKeys.map((provider) => {
      const stations = lockers.filter((l) => l.status === "ACTIVE" && l.provider === provider);
      const apiCount = stations.filter((l) => l.integrationMode === "PARTNER_API").length;
      const byolCount = stations.filter((l) => l.integrationMode === "PASSTHROUGH_BYOL").length;
      const pudoCount = stations.filter((l) => l.integrationMode === "PUDO_COUNTER").length;
      const avgSlotFeeVnd =
        stations.length > 0
          ? Math.round(stations.reduce((s, l) => s + l.slotFeeVnd, 0) / stations.length)
          : PROVIDER_METADATA[provider].defaultSlotFeeVnd;
      return {
        provider,
        stationCount: stations.length,
        apiCount,
        byolCount,
        pudoCount,
        avgSlotFeeVnd,
        primaryMode:
          pudoCount > 0
            ? "PUDO_COUNTER"
            : apiCount > 0 && byolCount === 0
              ? "PARTNER_API"
              : apiCount > 0 && byolCount > 0
                ? "PARTNER_API_AND_BYOL"
                : "PASSTHROUGH_BYOL",
        sampleCodes: stations.slice(0, 6).map((s) => `${s.code} (${s.shortName})`),
      };
    });

    return NextResponse.json({
      admin: user,
      kpis: {
        totalOrders,
        platformRevenueVnd,
        totalStudentRewardsVnd,
        matchSuccessRatePct,
        totalCo2SavedKg,
        activeLockers: lockers.filter((l) => l.status === "ACTIVE").length,
        overdueCount: overdueOrders.length,
        slaAlertCount: slaAlerts.length,
        pendingKycCount: students.filter((s) => s.verificationStatus === "PENDING").length,
        pendingWithdrawalsCount: withdrawals.filter((w) => w.status === "PENDING").length,
        openIncidentsCount: incidents.filter((i) => ["OPEN", "INVESTIGATING"].includes(i.status))
          .length,
      },
      lineBreakdown,
      providerStats,
      pudoPartners,
      lockers: enrichedLockers,
      overdueOrders,
      slaAlerts,
      recentOrders: orders.slice(0, 20),
      auditLogs,
      students: enrichedStudents,
      withdrawals,
      incidents,
    });
  } catch (error) {
    console.error("GET /api/admin/overview error:", error);
    return NextResponse.json({ error: "Không thể tải bảng quản trị vận hành" }, { status: 500 });
  }
}
