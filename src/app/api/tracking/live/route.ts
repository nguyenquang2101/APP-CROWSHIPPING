export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import {
  buildStationRoute,
  deriveLineBucket,
  deriveLivePickupState,
  PICKUP_DEADLINE_HOURS,
  type LivePickupState,
} from "@/lib/tracking";

export const dynamic = "force-dynamic";

function isSameVietnamDay(dateInput: Date | string, nowMs: number): boolean {
  const offsetMs = 7 * 3600 * 1000;
  const d1 = new Date(new Date(dateInput).getTime() + offsetMs);
  const d2 = new Date(nowMs + offsetMs);
  return (
    d1.getUTCFullYear() === d2.getUTCFullYear() &&
    d1.getUTCMonth() === d2.getUTCMonth() &&
    d1.getUTCDate() === d2.getUTCDate()
  );
}

const STATE_PRIORITY: Record<LivePickupState, number> = {
  OVERDUE_PICKUP: 0,
  IN_TRANSIT: 1,
  WAITING_PICKUP: 2,
  OTHER: 3,
  COLLECTED: 4,
};

export async function GET(request: Request) {
  try {
    const auth = await requireRole(["ADMIN", "MERCHANT"]);
    if (auth.error) return auth.error;
    const { user } = auth;

    const url = new URL(request.url);
    const pickupStateFilter = (url.searchParams.get("pickupState") || "ALL").toUpperCase();
    const lineFilter = (url.searchParams.get("line") || "ALL").toUpperCase();
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();

    const nowMs = Date.now();

    const [allLockers, rawOrders] = await Promise.all([
      prisma.smartLocker.findMany({
        orderBy: [{ type: "asc" }, { stationOrder: "asc" }, { code: "asc" }],
      }),
      prisma.order.findMany({
        where: {
          ...(user.role === "MERCHANT" ? { merchantId: user.id } : {}),
          status: { not: "CANCELLED" },
        },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
          transferLocker: true,
          merchant: { select: { id: true, fullName: true, shopName: true } },
          student: {
            select: {
              id: true,
              fullName: true,
              universityName: true,
              trustTier: true,
              trustScore: true,
            },
          },
          trackingEvents: {
            orderBy: { createdAt: "asc" },
          },
          locationPings: {
            orderBy: { recordedAt: "asc" },
            take: 200,
          },
          legs: {
            orderBy: { legNumber: "asc" },
            include: {
              originLocker: { select: { id: true, code: true, shortName: true, name: true } },
              destLocker: { select: { id: true, code: true, shortName: true, name: true } },
              student: { select: { id: true, fullName: true } },
            },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 100,
      }),
    ]);

    const enriched = rawOrders.map((order) => {
      const pickupState = deriveLivePickupState(order, nowMs);
      const lineBucket = deriveLineBucket(order);

      const destTime = order.depositedAtDestAt ?? order.droppedOffAt;
      let dwellMinutes: number | null = null;
      if (destTime) {
        const startMs = new Date(destTime).getTime();
        const endMs = order.customerPickedUpAt
          ? new Date(order.customerPickedUpAt).getTime()
          : order.completedAt
            ? new Date(order.completedAt).getTime()
            : nowMs;
        dwellMinutes = Math.max(0, Math.round((endMs - startMs) / 60000));
      }

      let remainingPickupMinutes: number | null = null;
      const effectiveDeadline =
        order.pickupDeadlineAt ??
        (destTime
          ? new Date(new Date(destTime).getTime() + PICKUP_DEADLINE_HOURS * 3600 * 1000)
          : null);
      if (
        (pickupState === "WAITING_PICKUP" || pickupState === "OVERDUE_PICKUP") &&
        effectiveDeadline
      ) {
        remainingPickupMinutes = Math.round(
          (new Date(effectiveDeadline).getTime() - nowMs) / 60000
        );
      }

      const stationRoute = buildStationRoute({
        pickupLocker: order.pickupLocker,
        dropoffLocker: order.dropoffLocker,
        transferLocker: order.transferLocker,
        allLockers,
        currentLat: order.currentLat ?? order.pickupLocker.lat,
        currentLng: order.currentLng ?? order.pickupLocker.lng,
        currentLocationLabel: order.currentLocationLabel,
        status: order.status,
      });

      const lastEvent = order.trackingEvents[order.trackingEvents.length - 1] ?? null;

      return {
        id: order.id,
        trackingCode: order.trackingCode,
        publicTrackToken: order.recipientPickupToken,
        status: order.status,
        pickupState,
        lineBucket,
        transitMode: order.transitMode,
        isRelay: order.isRelay,
        isReturn: order.isReturn,
        itemTitle: order.itemTitle,
        weightKg: order.weightKg,
        rewardVnd: order.rewardVnd,
        shippingFeeVnd: order.merchantFeeVnd,
        recipientName: order.recipientName,
        recipientPhoneMasked: order.recipientPhoneMasked,
        recipientOtp: order.recipientOtp,
        proxyRecipientName: order.proxyRecipientName,
        proxyUsedAt: order.proxyUsedAt,
        pickupSlotCode: order.pickupSlotCode,
        dropoffSlotCode: order.dropoffSlotCode,
        transferSlotCode: order.transferSlotCode,
        currentLat: order.currentLat ?? order.pickupLocker.lat,
        currentLng: order.currentLng ?? order.pickupLocker.lng,
        currentLocationLabel:
          order.currentLocationLabel || `Tại ${order.pickupLocker.shortName}`,
        lastGpsAt: order.lastGpsAt,
        gpsAccuracyM: order.gpsAccuracyM,
        gpsSpeedKmh: order.gpsSpeedKmh,
        gpsActive: order.gpsActive,
        locationPings:
          order.status === "COMPLETED"
            ? []
            : order.locationPings.map((p) => ({
                lat: p.lat,
                lng: p.lng,
                recordedAt: p.recordedAt,
              })),
        estimatedArrivalAt: order.estimatedArrivalAt,
        depositedAtDestAt: destTime,
        pickupDeadlineAt: effectiveDeadline,
        customerPickedUpAt: order.customerPickedUpAt ?? (order.status === "COMPLETED" ? order.completedAt : null),
        pickedUpBy: order.pickedUpBy ?? (order.proxyUsedAt ? "PROXY" : order.status === "COMPLETED" ? "RECEIVER" : null),
        buyerConfirmedAt: order.buyerConfirmedAt,
        reminderCount: order.reminderCount,
        lastRemindedAt: order.lastRemindedAt,
        dwellMinutes,
        remainingPickupMinutes,
        lastEventAt: lastEvent?.createdAt ?? order.updatedAt,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        pickupLocker: {
          id: order.pickupLocker.id,
          code: order.pickupLocker.code,
          name: order.pickupLocker.name,
          shortName: order.pickupLocker.shortName,
          address: order.pickupLocker.address,
          lineCode: order.pickupLocker.lineCode,
          lat: order.pickupLocker.lat,
          lng: order.pickupLocker.lng,
        },
        dropoffLocker: {
          id: order.dropoffLocker.id,
          code: order.dropoffLocker.code,
          name: order.dropoffLocker.name,
          shortName: order.dropoffLocker.shortName,
          address: order.dropoffLocker.address,
          lineCode: order.dropoffLocker.lineCode,
          lat: order.dropoffLocker.lat,
          lng: order.dropoffLocker.lng,
        },
        transferLocker: order.transferLocker
          ? {
              id: order.transferLocker.id,
              code: order.transferLocker.code,
              name: order.transferLocker.name,
              shortName: order.transferLocker.shortName,
              lat: order.transferLocker.lat,
              lng: order.transferLocker.lng,
            }
          : null,
        merchant: order.merchant,
        student: order.student,
        stationRoute,
        legs: order.legs,
        trackingEvents: order.trackingEvents,
      };
    });

    // Compute 6 KPIs across ALL role-scoped orders (before UI filters)
    const totalActive = enriched.filter((o) => o.pickupState !== "COLLECTED").length;
    const inTransitCount = enriched.filter((o) => o.pickupState === "IN_TRANSIT").length;
    const overduePickupCount = enriched.filter(
      (o) => o.pickupState === "OVERDUE_PICKUP"
    ).length;
    const waitingPickupCount = enriched.filter(
      (o) => o.pickupState === "WAITING_PICKUP" || o.pickupState === "OVERDUE_PICKUP"
    ).length;
    const collectedTodayCount = enriched.filter(
      (o) =>
        o.pickupState === "COLLECTED" &&
        o.customerPickedUpAt &&
        isSameVietnamDay(o.customerPickedUpAt, nowMs)
    ).length;
    const collectedTotalCount = enriched.filter((o) => o.pickupState === "COLLECTED").length;

    const dwellSamples = enriched
      .map((o) => o.dwellMinutes)
      .filter((v): v is number => v !== null && v >= 0);
    const avgDwellMinutes =
      dwellSamples.length > 0
        ? Math.round(dwellSamples.reduce((acc, v) => acc + v, 0) / dwellSamples.length)
        : 0;

    // Apply query filters
    const filtered = enriched
      .filter((o) => {
        if (pickupStateFilter === "IN_TRANSIT" && o.pickupState !== "IN_TRANSIT") {
          return false;
        }
        if (
          pickupStateFilter === "WAITING_PICKUP" &&
          o.pickupState !== "WAITING_PICKUP" &&
          o.pickupState !== "OVERDUE_PICKUP"
        ) {
          return false;
        }
        if (pickupStateFilter === "OVERDUE_PICKUP" && o.pickupState !== "OVERDUE_PICKUP") {
          return false;
        }
        if (pickupStateFilter === "COLLECTED" && o.pickupState !== "COLLECTED") {
          return false;
        }
        if (lineFilter !== "ALL" && o.lineBucket !== lineFilter) {
          return false;
        }
        if (q) {
          const haystack = [
            o.trackingCode,
            o.itemTitle,
            o.recipientName,
            o.pickupLocker.name,
            o.pickupLocker.shortName,
            o.pickupLocker.code,
            o.dropoffLocker.name,
            o.dropoffLocker.shortName,
            o.dropoffLocker.code,
            o.currentLocationLabel,
            o.student?.fullName ?? "",
            o.merchant.shopName ?? o.merchant.fullName,
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const diff = STATE_PRIORITY[a.pickupState] - STATE_PRIORITY[b.pickupState];
        if (diff !== 0) return diff;
        return new Date(b.lastEventAt).getTime() - new Date(a.lastEventAt).getTime();
      });

    return NextResponse.json({
      syncedAt: new Date(nowMs).toISOString(),
      role: user.role,
      kpis: {
        totalActive,
        inTransitCount,
        waitingPickupCount,
        overduePickupCount,
        collectedTodayCount,
        collectedTotalCount,
        avgDwellMinutes,
      },
      lockers: allLockers.map((l) => ({
        id: l.id,
        code: l.code,
        name: l.name,
        shortName: l.shortName,
        type: l.type,
        lineCode: l.lineCode,
        stationOrder: l.stationOrder,
        lat: l.lat,
        lng: l.lng,
        status: l.status,
      })),
      orders: filtered,
    });
  } catch (err) {
    console.error("GET /api/tracking/live error:", err);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu bảng điều hành hành trình trực tuyến" },
      { status: 500 }
    );
  }
}
