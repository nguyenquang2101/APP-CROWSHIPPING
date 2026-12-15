export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { buildStationRoute } from "@/lib/tracking";
import { GPS_CONSTANTS, computeGpsEtaMinutes, haversineMeters } from "@/lib/gps";

const gpsPingSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  accuracyM: z.number().finite().min(0).max(10_000).optional(),
  speedKmh: z.number().finite().min(0).max(200).optional(),
  isSimulated: z.boolean().optional().default(false),
});

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const auth = await requireRole(["STUDENT"]);
    if (auth.error) return auth.error;
    const { user } = auth;

    const body = await request.json().catch(() => null);
    const parsed = gpsPingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Tọa độ GPS không hợp lệ" }, { status: 400 });
    }

    const { lat, lng, accuracyM, speedKmh, isSimulated } = parsed.data;

    const order = await prisma.order.findUnique({
      where: { id: params.id },
      include: {
        pickupLocker: true,
        dropoffLocker: true,
        transferLocker: true,
        legs: {
          include: {
            originLocker: true,
            destLocker: true,
          },
        },
        locationPings: {
          orderBy: { recordedAt: "desc" },
          take: 1,
        },
        trackingEvents: {
          where: { eventCode: "IN_TRANSIT_STATION" },
          orderBy: { createdAt: "desc" },
          take: 3,
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }

    const activeLeg = order.legs.find(
      (l) => l.studentId === user.id && ["MATCHED", "PICKED_UP", "IN_TRANSIT"].includes(l.status),
    );
    const ownsSingle = !order.isRelay && order.studentId === user.id;

    if (!ownsSingle && !activeLeg) {
      return NextResponse.json(
        { error: "Bạn không phải sinh viên phụ trách chuyến giao này" },
        { status: 403 },
      );
    }

    // Auto-stop GPS immediately once parcel is deposited at destination or completed;
    // keep GPS active during REROUTING_FALLBACK while student still holds parcel!
    if (!["PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"].includes(order.status)) {
      if (order.gpsActive) {
        await prisma.order.update({
          where: { id: order.id },
          data: { gpsActive: false },
        });
      }
      return NextResponse.json({
        ok: false,
        stopTracking: true,
        status: order.status,
        message: "Đơn đã nạp tủ đích hoặc hoàn tất — tự động tắt định vị GPS.",
      });
    }

    // 1. Server-side accuracy filter (> 150m is too noisy)
    if (typeof accuracyM === "number" && accuracyM > GPS_CONSTANTS.MAX_ACCURACY_METERS) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        stopTracking: false,
        reason: "LOW_ACCURACY",
        message: `Bỏ qua tín hiệu GPS sai số cao (${Math.round(accuracyM)}m > ${GPS_CONSTANTS.MAX_ACCURACY_METERS}m).`,
      });
    }

    const now = new Date();
    const lastPing = order.locationPings[0] ?? null;

    // 2. Load active Hanoi Metro & Bus stations for Auto-Geofencing (150m)
    const allActiveLockers = await prisma.smartLocker.findMany({
      where: { status: "ACTIVE" },
      orderBy: [{ type: "asc" }, { stationOrder: "asc" }],
    });

    const fallbackLocker =
      order.status === "REROUTING_FALLBACK" && order.fallbackLockerId
        ? (allActiveLockers.find((l) => l.id === order.fallbackLockerId) ?? null)
        : null;

    const effectivePickup = activeLeg?.originLocker ?? order.pickupLocker;
    const effectiveDest = fallbackLocker ?? activeLeg?.destLocker ?? order.dropoffLocker;
    const effectiveMode = activeLeg?.transitMode ?? order.transitMode;

    const routeStops = buildStationRoute({
      pickupLocker: effectivePickup,
      dropoffLocker: effectiveDest,
      transferLocker: activeLeg ? null : order.transferLocker,
      allLockers: allActiveLockers,
      currentLat: lat,
      currentLng: lng,
      currentLocationLabel: order.currentLocationLabel,
      status: "IN_TRANSIT",
    });

    // Candidate stations: route stops + any active locker on same transit line
    const candidateMap = new Map<
      string,
      { id: string; code: string; shortName: string; name: string; lat: number; lng: number }
    >();
    for (const s of routeStops) {
      candidateMap.set(s.id, s);
    }
    for (const l of allActiveLockers) {
      if (l.lineCode === effectivePickup.lineCode || l.lineCode === effectiveDest.lineCode) {
        if (!candidateMap.has(l.id)) {
          candidateMap.set(l.id, {
            id: l.id,
            code: l.code,
            shortName: l.shortName,
            name: l.name,
            lat: l.lat,
            lng: l.lng,
          });
        }
      }
    }

    let nearestStation: {
      id: string;
      code: string;
      shortName: string;
      name: string;
      distanceM: number;
    } | null = null;

    for (const st of Array.from(candidateMap.values())) {
      const dist = haversineMeters(lat, lng, st.lat, st.lng);
      if (!nearestStation || dist < nearestStation.distanceM) {
        nearestStation = {
          id: st.id,
          code: st.code,
          shortName: st.shortName,
          name: st.name,
          distanceM: Math.round(dist),
        };
      }
    }

    const destDistanceM = Math.round(
      haversineMeters(lat, lng, effectiveDest.lat, effectiveDest.lng),
    );
    const nearDestination = destDistanceM <= GPS_CONSTANTS.DEST_NEAR_METERS;

    // 3. Server-side movement throttle (< 20m & < 60s heartbeat)
    if (lastPing && !isSimulated) {
      const movedM = haversineMeters(lastPing.lat, lastPing.lng, lat, lng);
      const elapsedSec = (now.getTime() - new Date(lastPing.recordedAt).getTime()) / 1000;
      if (
        movedM < GPS_CONSTANTS.MIN_SERVER_MOVE_METERS &&
        elapsedSec < GPS_CONSTANTS.HEARTBEAT_SECONDS
      ) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          stopTracking: false,
          reason: "TOO_CLOSE",
          nearDestination,
          destDistanceM,
          nearestStation,
          currentLat: order.currentLat ?? lat,
          currentLng: order.currentLng ?? lng,
          currentLocationLabel: order.currentLocationLabel,
          estimatedArrivalAt: order.estimatedArrivalAt?.toISOString() ?? null,
          lastGpsAt: order.lastGpsAt?.toISOString() ?? lastPing.recordedAt.toISOString(),
        });
      }
    }

    // 4. Recalculate dynamic ETA from remaining distance & operational speed
    const etaMinutes = computeGpsEtaMinutes({
      distanceMeters: destDistanceM,
      transitMode: effectiveMode,
      speedKmh,
    });
    const estimatedArrivalAt = new Date(now.getTime() + etaMinutes * 60 * 1000);

    // 5. Auto-Geofencing (<= 150m to station -> auto record OrderTrackingEvent)
    const insideStationGeofence =
      nearestStation !== null && nearestStation.distanceM <= GPS_CONSTANTS.STATION_GEOFENCE_METERS;

    const latestStationEvent = order.trackingEvents[0] ?? null;
    const shouldCreateStationEvent =
      insideStationGeofence &&
      nearestStation !== null &&
      latestStationEvent?.locationName !== nearestStation.name;

    const nextLocationLabel =
      insideStationGeofence && nearestStation
        ? `Đang đi qua ${nearestStation.shortName} (${nearestStation.code})`
        : nearestStation
          ? `Cách ${nearestStation.shortName} khoảng ${nearestStation.distanceM}m`
          : order.currentLocationLabel || `Đang di chuyển tới ${effectiveDest.shortName}`;

    const txResult = await prisma.$transaction(async (tx) => {
      const active = await tx.order.findFirst({
        where: {
          id: order.id,
          status: { in: ["PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"] },
          ...(order.isRelay
            ? {
                legs: { some: { studentId: user.id, status: { in: ["PICKED_UP", "IN_TRANSIT"] } } },
              }
            : { studentId: user.id }),
        },
        select: { id: true },
      });
      if (!active) return null;
      await tx.orderLocationPing.create({
        data: {
          orderId: order.id,
          lat,
          lng,
          accuracyM: accuracyM ?? null,
          speedKmh: speedKmh ?? null,
          recordedAt: now,
        },
      });

      // NEVER silently promote PICKED_UP -> IN_TRANSIT via GPS ping (Mốc 2 verify-seal is mandatory!)
      await tx.order.update({
        where: { id: order.id },
        data: {
          currentLat: lat,
          currentLng: lng,
          currentLocationLabel: nextLocationLabel,
          lastGpsAt: now,
          gpsAccuracyM: accuracyM ?? null,
          gpsSpeedKmh: speedKmh ?? null,
          gpsActive: true,
          estimatedArrivalAt,
        },
      });

      let createdEvent = null;
      if (shouldCreateStationEvent && nearestStation) {
        createdEvent = await tx.orderTrackingEvent.create({
          data: {
            orderId: order.id,
            eventCode: "IN_TRANSIT_STATION",
            title: `Tự động cập nhật GPS: Đang đi qua ${nearestStation.shortName}`,
            description: nearDestination
              ? `Đã tới sát tủ đích ${effectiveDest.name} (cách ${destDistanceM}m). Chuẩn bị nạp hàng vào ngăn tủ.`
              : `Định vị tự động nhận diện tại ${nearestStation.name} (cách ${nearestStation.distanceM}m). Dự kiến tới tủ đích sau ~${etaMinutes} phút.`,
            locationName: nearestStation.name,
            lat,
            lng,
            actorRole: "STUDENT",
            actorName: user.fullName,
          },
        });
      }

      return { createdEvent };
    });

    if (!txResult) return NextResponse.json({ ok: false, stopTracking: true });
    return NextResponse.json({
      ok: true,
      skipped: false,
      stopTracking: false,
      nearDestination,
      destDistanceM,
      nearestStation,
      currentLat: lat,
      currentLng: lng,
      currentLocationLabel: nextLocationLabel,
      estimatedArrivalAt: estimatedArrivalAt.toISOString(),
      etaMinutes,
      lastGpsAt: now.toISOString(),
      createdStationEvent: txResult.createdEvent,
    });
  } catch (err) {
    console.error("POST /api/student/orders/[id]/gps error:", err);
    return NextResponse.json({ error: "Lỗi xử lý tín hiệu định vị GPS" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  try {
    const auth = await requireRole(["STUDENT"]);
    if (auth.error) return auth.error;
    const { user } = auth;

    const order = await prisma.order.findUnique({
      where: { id: params.id },
      include: { legs: true },
    });
    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }
    const ownsOrder =
      order.studentId === user.id || order.legs.some((l) => l.studentId === user.id);
    if (!ownsOrder) {
      return NextResponse.json({ error: "Không có quyền thao tác đơn này" }, { status: 403 });
    }

    await prisma.order.update({
      where: { id: order.id },
      data: { gpsActive: false },
    });

    return NextResponse.json({ ok: true, gpsActive: false });
  } catch (err) {
    console.error("DELETE /api/student/orders/[id]/gps error:", err);
    return NextResponse.json({ error: "Lỗi tạm dừng định vị GPS" }, { status: 500 });
  }
}
