export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { sendNotification } from "@/lib/notify";
import {
  assertLegTransition,
  assertOrderTransition,
  StateTransitionError,
} from "@/lib/order-state-machine";

const STALE_MATCH_MINUTES = 30;
const STALE_MATCH_MS = STALE_MATCH_MINUTES * 60 * 1000;

/**
 * Allows Merchant (owner) or Admin to safely reclaim a `MATCHED` order (or Relay leg)
 * if the matched student has not picked up the parcel from the origin locker after >= 30 minutes,
 * returning the order immediately to `DEPOSITED_ORIGIN` / `OPEN` for the next commuter.
 */
export async function POST(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const { user, error } = await requireRole(["MERCHANT", "ADMIN"]);
  if (error) return error;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: params.id },
        include: {
          pickupLocker: true,
          legs: { include: { originLocker: true }, orderBy: { legNumber: "asc" } },
        },
      });

      if (!order) {
        throw new HttpError(404, "Không tìm thấy đơn hàng.");
      }
      if (user.role === "MERCHANT" && order.merchantId !== user.id) {
        throw new HttpError(403, "Bạn không có quyền thao tác trên đơn hàng này.");
      }

      const staleRelayLeg = order.isRelay
        ? order.legs.find((l) => l.status === "MATCHED" && l.studentId)
        : null;

      if (order.isRelay) {
        if (!staleRelayLeg) {
          throw new HttpError(
            409,
            "Đơn tiếp sức hiện không ở trạng thái chờ sinh viên đến lấy tại tủ."
          );
        }
        const ageMs = staleRelayLeg.matchedAt
          ? Date.now() - new Date(staleRelayLeg.matchedAt).getTime()
          : STALE_MATCH_MS;
        if (user.role !== "ADMIN" && ageMs < STALE_MATCH_MS) {
          const leftMin = Math.max(1, Math.ceil((STALE_MATCH_MS - ageMs) / 60000));
          throw new HttpError(
            409,
            `Sinh viên vừa nhận chặng này — vui lòng chờ thêm khoảng ${leftMin} phút trước khi đổi sinh viên khác.`
          );
        }

        assertLegTransition(staleRelayLeg.status, "OPEN", "REQUEUE_STALE_RELAY_LEG");
        const prevStudentId = staleRelayLeg.studentId!;

        const updatedLeg = await tx.orderLeg.updateMany({
          where: { id: staleRelayLeg.id, status: "MATCHED", studentId: prevStudentId },
          data: { status: "OPEN", studentId: null, matchedAt: null },
        });
        if (updatedLeg.count === 0) {
          throw new HttpError(409, "Trạng thái chặng vừa thay đổi, vui lòng tải lại.");
        }

        if (staleRelayLeg.legNumber === 1 && order.status === "MATCHED") {
          assertOrderTransition(order.status, "DEPOSITED_ORIGIN", "REQUEUE_STALE_RELAY_ORDER");
          await tx.order.updateMany({
            where: { id: order.id, status: "MATCHED" },
            data: { status: "DEPOSITED_ORIGIN", studentId: null, matchedAt: null },
          });
        }

        const stu = await tx.user.findUnique({
          where: { id: prevStudentId },
          select: { trustScore: true, isDemoAccount: true },
        });
        if (stu && !stu.isDemoAccount) {
          await tx.user.update({
            where: { id: prevStudentId },
            data: { trustScore: Math.max(70, (stu.trustScore ?? 100) - 2) },
          });
        }

        await tx.orderTrackingEvent.create({
          data: {
            orderId: order.id,
            eventCode: "ORDER_RELEASED_TO_FEED",
            title: `Mở lại Chặng ${staleRelayLeg.legNumber}/2 cho sinh viên khác (quá ${STALE_MATCH_MINUTES} phút chưa lấy)`,
            description: "Hệ thống giữ nguyên kiện hàng tại tủ và đẩy lại lên đầu bảng tin ghép chuyến.",
            locationName: staleRelayLeg.originLocker.name,
            slotNumber: staleRelayLeg.pickupSlotCode,
            lat: staleRelayLeg.originLocker.lat,
            lng: staleRelayLeg.originLocker.lng,
            actorRole: user.role,
            actorName: user.fullName,
          },
        });

        return {
          trackingCode: order.trackingCode,
          prevStudentId,
          orderId: order.id,
          legNumber: staleRelayLeg.legNumber,
        };
      }

      // Single-hop MATCHED order
      if (order.status !== "MATCHED" || !order.studentId || order.pickedUpAt !== null) {
        throw new HttpError(
          409,
          "Chỉ có thể đổi sinh viên khác khi đơn đang ở trạng thái Đã nhận nhưng chưa lấy hàng khỏi tủ đi."
        );
      }

      const ageMs = order.matchedAt
        ? Date.now() - new Date(order.matchedAt).getTime()
        : STALE_MATCH_MS;
      if (user.role !== "ADMIN" && ageMs < STALE_MATCH_MS) {
        const leftMin = Math.max(1, Math.ceil((STALE_MATCH_MS - ageMs) / 60000));
        throw new HttpError(
          409,
          `Sinh viên đang trên đường tới tủ lấy hàng — vui lòng chờ đủ ${STALE_MATCH_MINUTES} phút (còn ~${leftMin} phút).`
        );
      }

      assertOrderTransition(order.status, "DEPOSITED_ORIGIN", "REQUEUE_STALE_MATCH");
      const prevStudentId = order.studentId;

      const updated = await tx.order.updateMany({
        where: { id: order.id, status: "MATCHED", studentId: prevStudentId, pickedUpAt: null },
        data: { status: "DEPOSITED_ORIGIN", studentId: null, matchedAt: null },
      });
      if (updated.count === 0) {
        throw new HttpError(409, "Trạng thái đơn hàng vừa thay đổi, vui lòng tải lại.");
      }

      const stu = await tx.user.findUnique({
        where: { id: prevStudentId },
        select: { trustScore: true, isDemoAccount: true },
      });
      if (stu && !stu.isDemoAccount) {
        await tx.user.update({
          where: { id: prevStudentId },
          data: { trustScore: Math.max(70, (stu.trustScore ?? 100) - 2) },
        });
      }

      await tx.orderTrackingEvent.create({
        data: {
          orderId: order.id,
          eventCode: "ORDER_RELEASED_TO_FEED",
          title: `Đổi sinh viên khác (quá ${STALE_MATCH_MINUTES} phút chưa lấy tại tủ đi)`,
          description: "Đơn hàng giữ nguyên ngăn tủ đi và được đẩy ưu tiên lên bảng tin cho chuyến tàu/xe kế tiếp.",
          locationName: order.pickupLocker.name,
          slotNumber: order.pickupSlotCode,
          lat: order.pickupLocker.lat,
          lng: order.pickupLocker.lng,
          actorRole: user.role,
          actorName: user.fullName,
        },
      });

      return {
        trackingCode: order.trackingCode,
        prevStudentId,
        orderId: order.id,
        legNumber: null,
      };
    });

    await sendNotification({
      userId: result.prevStudentId,
      orderId: result.orderId,
      type: "BUNDLE_REROUTED",
      title: `Đơn ${result.trackingCode} đã chuyển cho sinh viên khác`,
      message: `Bạn chưa ghé tủ lấy hàng sau ${STALE_MATCH_MINUTES} phút kể từ lúc nhận đơn nên hệ thống đã mở lại đơn cho chuyến tàu/xe kế tiếp.`,
    });

    return NextResponse.json({
      ok: true,
      trackingCode: result.trackingCode,
      message: `Đã mở lại đơn ${result.trackingCode} trên Bảng tin ghép chuyến để sinh viên trên chuyến tàu/xe tiếp theo nhận ngay!`,
    });
  } catch (err) {
    if (err instanceof StateTransitionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/orders/[id]/requeue-stale error:", err);
    return NextResponse.json({ error: "Không thể mở lại đơn hàng" }, { status: 500 });
  }
}
