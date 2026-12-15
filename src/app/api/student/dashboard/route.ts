import { loadKg } from "@/lib/parcel-guards";
import { studentOrder } from "@/lib/order-privacy";
export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { evaluateOrderMatch } from "@/lib/matching";
import { HANOI_CAMPUS_AREAS, PARCEL_LIMITS } from "@/lib/hanoi-constants";
import { getTrustTierSpec, getTierUpgradeHint, PROTECTION_LIMITS } from "@/lib/protection";
import { releaseMaturedPendingPayouts } from "@/lib/payout";
import { buildStationRoute } from "@/lib/tracking";
import { decryptAccessCode } from "@/lib/lockers/vault";
import {
  isOrderPrivacyScrubbed,
  REFERRAL_BONUS_VND,
  MAX_SAVED_STUDENT_ROUTES,
} from "@/lib/global-playbook";

export const dynamic = "force-dynamic";

const MAX_BUNDLED_ORDERS = 3;

export async function GET() {
  try {
    const { user: sessionUser, error } = await requireRole(["STUDENT"]);
    if (error) return error;

    // Auto-release any matured 2h PENDING_HOLD payouts before loading dashboard stats
    await releaseMaturedPendingPayouts(sessionUser.id);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: sessionUser.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        phoneMasked: true,
        role: true,
        dob: true,
        universityName: true,
        campusArea: true,
        studentCode: true,
        studentIdVerified: true,
        verificationStatus: true,
        isAvailable: true,
        autoSuggestBundling: true,
        manualAcceptMode: true,
        activeShiftLine: true,
        activeShiftStartedAt: true,
        activeShiftEndsAt: true,
        walletBalance: true,
        pendingBalance: true,
        trustScore: true,
        trustTier: true,
        safeDeliveryStreak: true,
        referralCode: true,
        referredById: true,
        referralRewarded: true,
        totalCo2Saved: true,
        completedOrders: true,
        ratingAvg: true,
        isDemoAccount: true,
      },
    });

    const [
      routes,
      availableSingleOrders,
      openRelayLegs,
      activeSingleOrders,
      activeRelayLegs,
      completedOrders,
      transactions,
      campusGroups,
      allActiveLockers,
      invitedFriends,
    ] = await Promise.all([
      prisma.studentRoute.findMany({
        where: { userId: user.id },
        include: { originLocker: true, destLocker: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.order.findMany({
        where: {
          isRelay: false,
          status: "DEPOSITED_ORIGIN",
          studentId: null,
          pickupLocker: { status: "ACTIVE" },
          dropoffLocker: { status: "ACTIVE" },
        },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
          merchant: { select: { shopName: true, fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 80,
      }),
      prisma.orderLeg.findMany({
        where: {
          status: "OPEN",
          studentId: null,
          originLocker: { status: "ACTIVE" },
          destLocker: { status: "ACTIVE" },
          order: { status: { in: ["DEPOSITED_ORIGIN", "IN_TRANSIT"] } },
        },
        include: {
          originLocker: true,
          destLocker: true,
          order: {
            include: {
              merchant: { select: { shopName: true, fullName: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      prisma.order.findMany({
        where: {
          studentId: user.id,
          isRelay: false,
          status: { in: ["MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"] },
        },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
          merchant: { select: { shopName: true, fullName: true } },
          incidentReports: { orderBy: { createdAt: "desc" } },
        },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.orderLeg.findMany({
        where: {
          studentId: user.id,
          status: { in: ["MATCHED", "PICKED_UP", "IN_TRANSIT"] },
          order: { status: { notIn: ["CANCELLED", "INCIDENT", "REJECTED_AT_PICKUP"] } },
        },
        include: {
          originLocker: true,
          destLocker: true,
          order: {
            include: {
              merchant: { select: { shopName: true, fullName: true } },
              incidentReports: { orderBy: { createdAt: "desc" } },
            },
          },
        },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.order.findMany({
        where: {
          OR: [
            { studentId: user.id, status: { in: ["DROPPED_OFF_DEST", "COMPLETED"] } },
            { legs: { some: { studentId: user.id, status: "COMPLETED" } } },
          ],
        },
        include: { pickupLocker: true, dropoffLocker: true },
        orderBy: { updatedAt: "desc" },
        take: 15,
      }),
      prisma.walletTransaction.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      prisma.user.groupBy({
        by: ["campusArea"],
        where: { role: "STUDENT" },
        _count: { _all: true },
        _sum: { totalCo2Saved: true, completedOrders: true },
      }),
      prisma.smartLocker.findMany({
        where: { status: "ACTIVE" },
        orderBy: [{ type: "asc" }, { stationOrder: "asc" }],
      }),
      prisma.user.findMany({
        where: { referredById: user.id },
        select: {
          id: true,
          fullName: true,
          universityName: true,
          studentIdVerified: true,
          completedOrders: true,
          referralRewarded: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const now = new Date();
    const activeShiftLine =
      user.activeShiftLine &&
      (!user.activeShiftEndsAt || user.activeShiftEndsAt.getTime() > now.getTime())
        ? user.activeShiftLine
        : null;

    const activeLockerById = new Map(allActiveLockers.map((l) => [l.id, l]));

    // Map Active Relay Legs into activeOrders seamlessly (compute before feed so 2-state bundling knows active state)
    const activeRelayMapped = activeRelayLegs.map((leg) => ({
      ...leg.order,
      legId: leg.id,
      legNumber: leg.legNumber,
      isRelay: true,
      pickupLockerId: leg.originLockerId,
      dropoffLockerId: leg.destLockerId,
      pickupLocker: leg.originLocker,
      dropoffLocker: leg.destLocker,
      pickupSlotCode: leg.pickupSlotCode,
      dropoffSlotCode: leg.dropoffSlotCode,
      transitMode: leg.transitMode,
      recommendedLine: leg.recommendedLine,
      rewardVnd: leg.rewardVnd,
      qrPickupCode: leg.qrPickupCode,
      otpPickup: leg.otpPickup,
      qrDropoffCode: leg.qrDropoffCode,
      otpDropoff: leg.otpDropoff,
      status:
        leg.order.status === "REROUTING_FALLBACK" && leg.status === "IN_TRANSIT"
          ? "REROUTING_FALLBACK"
          : leg.status,
    }));

    const activeOrders = [...activeSingleOrders, ...activeRelayMapped].map((order) => {
      const { externalPickupCode, externalDropoffCode, ...safeOrder } = order;
      const fallbackLocker =
        order.status === "REROUTING_FALLBACK" && order.fallbackLockerId
          ? (activeLockerById.get(order.fallbackLockerId) ?? null)
          : null;
      const effectiveDropoffLocker = fallbackLocker ?? order.dropoffLocker;
      // Only decrypt BYOL pickup PIN when the current leg's origin station is actually PASSTHROUGH_BYOL
      const decryptedExternalPickupCode =
        externalPickupCode &&
        order.pickupLocker.integrationMode === "PASSTHROUGH_BYOL" &&
        ["MATCHED", "PICKED_UP"].includes(order.status)
          ? decryptAccessCode(externalPickupCode)
          : null;
      return {
        ...safeOrder,
        fallbackLocker,
        hasExternalPickupCode: Boolean(
          externalPickupCode && order.pickupLocker.integrationMode === "PASSTHROUGH_BYOL",
        ),
        hasExternalDropoffCode: Boolean(externalDropoffCode),
        decryptedExternalPickupCode,
        stationRoute: buildStationRoute({
          pickupLocker: order.pickupLocker,
          dropoffLocker: effectiveDropoffLocker,
          allLockers: allActiveLockers,
          currentLat: order.currentLat,
          currentLng: order.currentLng,
          currentLocationLabel: order.currentLocationLabel,
          status: order.status,
        }),
      };
    });

    const hasDirectExpressActive = activeOrders.some((o) => o.serviceTier === "DIRECT_EXPRESS");

    // Smart Bundling load computation (max 3 active orders & sum(weightKg) <= 2.0 kg, blocked when DIRECT_EXPRESS active)
    const activeCount = activeOrders.length;
    const currentWeightKg = loadKg(activeOrders.map((order) => order.weightKg));
    const remainingWeightKg = Math.max(
      0,
      Math.round((PARCEL_LIMITS.MAX_WEIGHT_KG - currentWeightKg) * 1000) / 1000,
    );
    const canAddMoreCount = hasDirectExpressActive
      ? 0
      : Math.max(0, MAX_BUNDLED_ORDERS - activeCount);

    // Compute ordered stop sequence for active bundle
    const rawStops: {
      sequence: number;
      action: "PICKUP" | "DROPOFF";
      orderId: string;
      trackingCode: string;
      lockerCode: string;
      lockerShortName: string;
      provider: string;
      stationOrder: number;
    }[] = [];
    for (const active of activeOrders) {
      if (active.status === "MATCHED") {
        rawStops.push({
          sequence: 0,
          action: "PICKUP",
          orderId: active.id,
          trackingCode: active.trackingCode,
          lockerCode: active.pickupLocker.code,
          lockerShortName: active.pickupLocker.shortName,
          provider: active.pickupLocker.provider,
          stationOrder: active.pickupLocker.stationOrder ?? 50,
        });
      }
      const targetDrop = active.fallbackLocker ?? active.dropoffLocker;
      rawStops.push({
        sequence: 0,
        action: "DROPOFF",
        orderId: active.id,
        trackingCode: active.trackingCode,
        lockerCode: targetDrop.code,
        lockerShortName: targetDrop.shortName,
        provider: targetDrop.provider,
        stationOrder: targetDrop.stationOrder ?? 90,
      });
    }
    // Sort respecting travel direction along Metro lines (ascending vs descending stationOrder)
    const directionDelta = activeOrders.reduce((acc, active) => {
      const dest = active.fallbackLocker ?? active.dropoffLocker;
      if (active.pickupLocker.stationOrder != null && dest.stationOrder != null) {
        return acc + (dest.stationOrder - active.pickupLocker.stationOrder);
      }
      return acc;
    }, 0);
    const sortDir = directionDelta < 0 ? -1 : 1;
    rawStops.sort((a, b) => {
      if (a.action !== b.action) return a.action === "PICKUP" ? -1 : 1;
      return (a.stationOrder - b.stationOrder) * sortDir;
    });
    const bundledRouteStops = rawStops.map((s, idx) => ({ ...s, sequence: idx + 1 }));

    // Map Open Relay Legs into StudentOrderItem feed entries seamlessly
    const relayFeedCandidates = openRelayLegs.map((leg) => ({
      ...leg.order,
      legId: leg.id,
      legNumber: leg.legNumber,
      isRelay: true,
      pickupLockerId: leg.originLockerId,
      dropoffLockerId: leg.destLockerId,
      pickupLocker: leg.originLocker,
      dropoffLocker: leg.destLocker,
      pickupSlotCode: leg.pickupSlotCode,
      dropoffSlotCode: leg.dropoffSlotCode,
      transitMode: leg.transitMode,
      recommendedLine: leg.recommendedLine,
      rewardVnd: leg.rewardVnd,
      qrPickupCode: leg.qrPickupCode,
      otpPickup: leg.otpPickup,
      qrDropoffCode: leg.qrDropoffCode,
      otpDropoff: leg.otpDropoff,
      status: "DEPOSITED_ORIGIN",
    }));

    const combinedFeed = [...availableSingleOrders, ...relayFeedCandidates].filter(
      (o) => o.isZeroCod && o.weightKg > 0 && o.weightKg <= PARCEL_LIMITS.MAX_WEIGHT_KG,
    );

    // Count multi-drop batches in feed to prioritize multi-stop corridor orders during active shift
    const batchCounts = new Map<string, number>();
    for (const o of combinedFeed) {
      if (o.batchGroupId) {
        batchCounts.set(o.batchGroupId, (batchCounts.get(o.batchGroupId) ?? 0) + 1);
      }
    }

    const matchedActiveOrders = activeOrders.filter((o) => o.status === "MATCHED");
    const inTransitActiveOrders = activeOrders.filter((o) =>
      ["PICKED_UP", "IN_TRANSIT"].includes(o.status),
    );

    const feedOrders = combinedFeed
      .map((rawOrder) => {
        // Security invariant: NEVER leak BYOL access codes in public/unaccepted student feed
        const { externalPickupCode: _ec, externalDropoffCode: _ed, ...order } = rawOrder;
        const match = evaluateOrderMatch(order, routes, user.campusArea, now);

        // Priority Commute Shift boost (AhaHub pattern: +25 priority on active line)
        let priorityScore = match.matchScore;
        let priorityShiftBadge: string | null = null;
        if (activeShiftLine) {
          const matchesShift =
            (activeShiftLine === "BUS" && order.transitMode === "BUS") ||
            order.pickupLocker.lineCode === activeShiftLine ||
            order.dropoffLocker.lineCode === activeShiftLine;
          if (matchesShift) {
            priorityScore = Math.min(100, priorityScore + 25);
            priorityShiftBadge =
              activeShiftLine === "BUS"
                ? "Ưu tiên Ca đi học · Xe buýt"
                : `Ưu tiên Ca đi học · Metro ${activeShiftLine}`;
          }
        }

        // 2-State Smart Bundling Suggestion (Ahamove pattern: State A Matched / State B En-route)
        let bundleMatchType: "STATE_A_MATCHED_ORIGIN" | "STATE_B_ENROUTE_CORRIDOR" | null = null;
        let bundleMatchLabel: string | null = null;
        if (
          user.autoSuggestBundling &&
          !hasDirectExpressActive &&
          canAddMoreCount > 0 &&
          order.serviceTier !== "DIRECT_EXPRESS" &&
          order.weightKg <= remainingWeightKg
        ) {
          const sameOriginMatched = matchedActiveOrders.find(
            (a) =>
              a.pickupLockerId === order.pickupLockerId ||
              a.pickupLocker.lineCode === order.pickupLocker.lineCode,
          );
          if (sameOriginMatched) {
            bundleMatchType = "STATE_A_MATCHED_ORIGIN";
            bundleMatchLabel =
              sameOriginMatched.pickupLockerId === order.pickupLockerId
                ? `Gợi ý ghép cùng tủ đi ${order.pickupLocker.shortName} (+${order.rewardVnd.toLocaleString("vi-VN")}đ)`
                : `Gợi ý ghép cùng khung giờ tuyến ${order.pickupLocker.lineCode}`;
            priorityScore = Math.min(100, priorityScore + 12);
          } else {
            const enRouteMatch = inTransitActiveOrders.find(
              (a) =>
                a.dropoffLocker.lineCode === order.pickupLocker.lineCode &&
                order.pickupLocker.lineCode === order.dropoffLocker.lineCode,
            );
            if (enRouteMatch) {
              bundleMatchType = "STATE_B_ENROUTE_CORRIDOR";
              bundleMatchLabel = `Gợi ý ghép dọc đường tới ${enRouteMatch.dropoffLocker.shortName}`;
              priorityScore = Math.min(100, priorityScore + 10);
            }
          }
        }

        const multiDropBatchSize = order.batchGroupId
          ? (batchCounts.get(order.batchGroupId) ?? 1)
          : 1;
        if (multiDropBatchSize > 1) {
          priorityScore = Math.min(100, priorityScore + 6);
        }

        return {
          ...order,
          hasExternalPickupCode: Boolean(_ec),
          matchScore: priorityScore,
          matchReason: match.matchReason,
          matchedRouteLabel: match.matchedRouteLabel,
          scheduleMatchLabel: match.scheduleMatchLabel,
          matchTier: match.tier,
          priorityShiftBadge,
          bundleMatchType,
          bundleMatchLabel,
          multiDropBatchSize,
        };
      })
      .sort((a, b) => b.matchScore - a.matchScore);

    // Only signal fresh, high-confidence matches for an available student's saved routes.
    if (user.isAvailable && routes.some((route) => route.isActive)) {
      const matches = feedOrders
        .filter(
          (o) =>
            o.matchScore >= 85 &&
            o.createdAt.getTime() > Date.now() - 86400000 &&
            o.weightKg <= remainingWeightKg &&
            canAddMoreCount > 0,
        )
        .slice(0, 5);
      if (matches.length) {
        await prisma.notification.createMany({
          data: matches.map((order) => ({
            id: "route:" + user.id + ":" + order.id,
            userId: user.id,
            orderId: order.id,
            type: "ROUTE_MATCH",
            title: "Đơn cùng tuyến · " + order.trackingCode,
            message: order.pickupLocker.shortName + " → " + order.dropoffLocker.shortName,
          })),
          skipDuplicates: true,
        });
      }
    }
    const eligibleBundleCandidate = feedOrders.find(
      (o) =>
        canAddMoreCount > 0 &&
        o.serviceTier !== "DIRECT_EXPRESS" &&
        o.weightKg <= remainingWeightKg,
    );

    // 4-Area Green Hanoi Campus Leaderboard (SQL groupBy instead of full student table scan)
    const campusMap = new Map(campusGroups.map((g) => [g.campusArea ?? "", g]));
    const areaLeaderboard = HANOI_CAMPUS_AREAS.map((area) => {
      const agg = campusMap.get(area.key);
      const totalCo2 = Number((agg?._sum.totalCo2Saved ?? 0).toFixed(2));
      const totalOrders = agg?._sum.completedOrders ?? 0;
      return {
        areaKey: area.key,
        name: area.name,
        shortName: area.shortName,
        color: area.color,
        totalCo2Kg: totalCo2,
        totalOrders,
        studentCount: agg?._count._all ?? 0,
      };
    }).sort((a, b) => b.totalCo2Kg - a.totalCo2Kg);

    const passTarget = PARCEL_LIMITS.STUDENT_MONTHLY_PASS_VND;
    const passProgressPct = Math.min(100, Math.round((user.walletBalance / passTarget) * 100));
    const remainingVnd = Math.max(0, passTarget - user.walletBalance);
    const avgReward = 21000;
    const ordersLeftForFreePass = remainingVnd === 0 ? 0 : Math.ceil(remainingVnd / avgReward);

    const tierSpec = getTrustTierSpec(user.trustTier);

    const sanitizedCompletedOrders = completedOrders.map(
      ({ externalPickupCode: _ec, externalDropoffCode: _ed, ...order }) => {
        const privacyScrubbed = isOrderPrivacyScrubbed(order);
        return {
          ...order,
          privacyScrubbed,
          recipientName: privacyScrubbed
            ? `${order.recipientName.split(" ")[0]} ***`
            : order.recipientName,
        };
      },
    );

    const rewardedReferralsCount = invitedFriends.filter((f) => f.referralRewarded).length;

    return NextResponse.json({
      user: {
        ...user,
        activeShiftLine,
      },
      routes,
      maxSavedRoutes: MAX_SAVED_STUDENT_ROUTES,
      feedOrders: feedOrders.map((o) => ({
        ...studentOrder(o),
        recipientName: "Khách nhận",
      })),
      activeOrders: activeOrders.map((o) => studentOrder(o, true)),
      completedOrders: sanitizedCompletedOrders.map((o) => studentOrder(o)),
      transactions,
      areaLeaderboard,
      referralSummary: {
        referralCode: user.referralCode || "UNI-SV2026",
        bonusPerFriendVnd: REFERRAL_BONUS_VND,
        invitedCount: invitedFriends.length,
        rewardedCount: rewardedReferralsCount,
        totalBonusEarnedVnd: rewardedReferralsCount * REFERRAL_BONUS_VND,
        invitedFriends,
      },
      trustSummary: {
        trustTier: tierSpec.key,
        tierLabel: tierSpec.label,
        trustScore: user.trustScore,
        maxOrderValueVnd: tierSpec.maxOrderValueVnd,
        instantPayout: tierSpec.instantPayout,
        safeDeliveryStreak: user.safeDeliveryStreak,
        streakTarget: PROTECTION_LIMITS.SAFE_STREAK_TARGET,
        streakBonusVnd: PROTECTION_LIMITS.SAFE_STREAK_BONUS_VND,
        pendingBalance: user.pendingBalance,
        upgradeHint: getTierUpgradeHint(tierSpec.key, user.completedOrders, user.trustScore),
      },
      bundling: {
        activeCount,
        maxCount: MAX_BUNDLED_ORDERS,
        currentWeightKg,
        maxWeightKg: PARCEL_LIMITS.MAX_WEIGHT_KG,
        remainingWeightKg,
        canAddMoreCount,
        hasDirectExpressActive,
        totalActiveRewardVnd: activeOrders.reduce((s, o) => s + o.rewardVnd, 0),
        bundledRouteStops,
        suggestedExtraRewardVnd: eligibleBundleCandidate?.rewardVnd ?? 18000,
      },
      monthlyPass: {
        targetVnd: passTarget,
        progressPct: passProgressPct,
        remainingVnd,
        ordersLeftForFreePass,
      },
    });
  } catch (error) {
    console.error("GET /api/student/dashboard error:", error);
    return NextResponse.json({ error: "Không thể tải bảng điều khiển sinh viên" }, { status: 500 });
  }
}
