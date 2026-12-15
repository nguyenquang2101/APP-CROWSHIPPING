export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { buildStationRoute, calculateEtaMinutes } from "@/lib/tracking";

const checkinSchema = z.object({
  stationCode: z.string().trim().min(1).optional(),
  lockerId: z.string().trim().min(1).optional(),
  note: z.string().trim().max(200).optional(),
});

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const auth = await requireRole(["STUDENT"]);
    if (auth.error) return auth.error;
    const { user } = auth;

    const body = await request.json().catch(() => null);
    const parsed = checkinSchema.safeParse(body);
    if (!parsed.success || (!parsed.data.stationCode && !parsed.data.lockerId)) {
      return NextResponse.json(
        { error: "Vui lòng chọn ga Metro hoặc điểm dừng xe buýt cần check-in" },
        { status: 400 },
      );
    }

    const order = await prisma.order.findUnique({
      where: { id: params.id },
      include: {
        pickupLocker: true,
        dropoffLocker: true,
        transferLocker: true,
        legs: {
          include: { originLocker: true, destLocker: true },
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }

    const activeLeg = order.legs.find(
      (l) => l.studentId === user.id && ["PICKED_UP", "IN_TRANSIT"].includes(l.status),
    );
    const ownsSingle = !order.isRelay && order.studentId === user.id;

    if (!ownsSingle && !activeLeg) {
      return NextResponse.json(
        { error: "Bạn không phải sinh viên đang trực tiếp vận chuyển đơn này" },
        { status: 403 },
      );
    }

    if (!["PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"].includes(order.status)) {
      return NextResponse.json(
        {
          error:
            "Chỉ có thể cập nhật ga/trạm khi đơn đang trên chuyến đi (đã lấy khỏi tủ đi và chưa nạp tủ đích).",
        },
        { status: 409 },
      );
    }

    const station = parsed.data.lockerId
      ? await prisma.smartLocker.findUnique({ where: { id: parsed.data.lockerId } })
      : await prisma.smartLocker.findUnique({ where: { code: parsed.data.stationCode! } });

    if (!station) {
      return NextResponse.json(
        { error: "Không tìm thấy ga Metro / trạm xe buýt tương ứng trên mạng lưới Hà Nội" },
        { status: 404 },
      );
    }

    const allLockers = await prisma.smartLocker.findMany({
      where: { status: "ACTIVE" },
      orderBy: [{ type: "asc" }, { stationOrder: "asc" }],
    });

    const fallbackLocker =
      order.status === "REROUTING_FALLBACK" && order.fallbackLockerId
        ? (allLockers.find((l) => l.id === order.fallbackLockerId) ?? null)
        : null;
    const effectivePickup = activeLeg?.originLocker ?? order.pickupLocker;
    const effectiveDest = fallbackLocker ?? activeLeg?.destLocker ?? order.dropoffLocker;

    const route = buildStationRoute({
      pickupLocker: effectivePickup,
      dropoffLocker: effectiveDest,
      transferLocker: activeLeg ? null : order.transferLocker,
      allLockers,
      currentLat: station.lat,
      currentLng: station.lng,
      currentLocationLabel: `Đang đi qua ${station.shortName} (${station.code})`,
      status: "IN_TRANSIT",
    });

    const stationIdx = route.findIndex((s) => s.id === station.id || s.code === station.code);
    const remainingStops = stationIdx >= 0 ? Math.max(1, route.length - 1 - stationIdx) : 2;
    const transitMode = activeLeg?.transitMode ?? order.transitMode;
    const etaMinutes = calculateEtaMinutes({ transitMode, remainingStops });

    const now = new Date();
    const estimatedArrivalAt = new Date(now.getTime() + etaMinutes * 60 * 1000);
    const label = `Đang đi qua ${station.shortName} (${station.code})`;
    const modeLabel =
      station.type === "METRO_2A"
        ? "Tàu Metro 2A"
        : station.type === "METRO_3"
          ? "Tàu Metro 3"
          : "Xe buýt Hà Nội";

    const result = await prisma.$transaction(async (tx) => {
      // Preserve order.status — NEVER bypass Mốc 2 verify-seal via check-in!
      const checked = await tx.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
          ...(order.isRelay
            ? {
                legs: { some: { studentId: user.id, status: { in: ["PICKED_UP", "IN_TRANSIT"] } } },
              }
            : { studentId: user.id }),
        },
        data: {
          currentLat: station.lat,
          currentLng: station.lng,
          currentLocationLabel: label,
          estimatedArrivalAt,
        },
      });

      if (!checked.count) return null;
      const event = await tx.orderTrackingEvent.create({
        data: {
          orderId: order.id,
          eventCode: "IN_TRANSIT_STATION",
          title: `Đang đi qua ${station.shortName} (${station.code})`,
          description:
            parsed.data.note ||
            `${modeLabel} vừa qua ${station.name}. Còn khoảng ${remainingStops} ga/trạm tới ${effectiveDest.shortName} (ETA ~${etaMinutes} phút).`,
          locationName: station.name,
          lat: station.lat,
          lng: station.lng,
          actorRole: "STUDENT",
          actorName: user.fullName,
        },
      });

      return event;
    });

    if (!result)
      return NextResponse.json(
        { error: "Chuyến giao đã thay đổi. Vui lòng tải lại." },
        { status: 409 },
      );
    return NextResponse.json({
      ok: true,
      orderId: order.id,
      trackingCode: order.trackingCode,
      currentLocationLabel: label,
      currentLat: station.lat,
      currentLng: station.lng,
      estimatedArrivalAt: estimatedArrivalAt.toISOString(),
      etaMinutes,
      remainingStops,
      event: result,
      message: `Đã cập nhật vị trí: ${label} · Dự kiến tới đích sau ~${etaMinutes} phút.`,
    });
  } catch (err) {
    console.error("POST /api/student/orders/[id]/checkin error:", err);
    return NextResponse.json({ error: "Lỗi cập nhật mốc ga/trạm hiện tại" }, { status: 500 });
  }
}
