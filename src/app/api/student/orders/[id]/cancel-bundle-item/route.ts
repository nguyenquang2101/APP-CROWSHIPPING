export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { sendNotification } from "@/lib/notify";
import { assertOrderTransition, StateTransitionError } from "@/lib/order-state-machine";
import { settleMerchantEscrow } from "@/lib/escrow";

export interface RecalculatedStop {
  sequence: number;
  action: "PICKUP" | "DROPOFF";
  orderId: string;
  trackingCode: string;
  lockerCode: string;
  lockerShortName: string;
  provider: string;
  stationOrder: number;
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user, error } = await requireRole(["STUDENT", "MERCHANT", "ADMIN"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => ({}));
    const reason =
      typeof body?.reason === "string" && body.reason.trim()
        ? body.reason.trim()
        : "Thay đổi lịch di chuyển trước khi lấy hàng (0 phạt)";

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: params.id },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
        },
      });

      if (!order) {
        throw new HttpError(404, "Không tìm thấy đơn hàng.");
      }

      if (user.role === "STUDENT" && order.studentId !== user.id) {
        throw new HttpError(403, "Bạn không phải sinh viên đang nhận đơn này.");
      }
      if (user.role === "MERCHANT" && order.merchantId !== user.id) {
        throw new HttpError(403, "Bạn không phải chủ cửa hàng của đơn này.");
      }

      const isMerchantOrAdminCancel = user.role === "MERCHANT" || user.role === "ADMIN";

      // Students can only release MATCHED orders before pickup;
      // Merchants/Admins can cancel pre-pickup orders (CREATED | DEPOSITED_ORIGIN | MATCHED) with full escrow refund + slot release!
      if (!isMerchantOrAdminCancel && order.status !== "MATCHED") {
        throw new HttpError(
          409,
          "Chỉ có thể gỡ đơn khỏi chuỗi ghép khi chưa mở tủ lấy hàng (trạng thái Đã nhận).",
        );
      }

      if (
        isMerchantOrAdminCancel &&
        !["CREATED", "DEPOSITED_ORIGIN", "MATCHED"].includes(order.status)
      ) {
        throw new HttpError(409, "Chỉ có thể hủy đơn khi hàng chưa được sinh viên lấy khỏi tủ đi.");
      }

      const targetStatus = isMerchantOrAdminCancel ? "CANCELLED" : "DEPOSITED_ORIGIN";
      assertOrderTransition(order.status, targetStatus, "CANCEL_BUNDLE_ITEM");

      const affectedStudentId = order.studentId;

      const updated = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: isMerchantOrAdminCancel
          ? {
              status: "CANCELLED",
              studentId: null,
              batchGroupId: null,
            }
          : {
              status: "DEPOSITED_ORIGIN",
              studentId: null,
              matchedAt: null,
            },
      });

      if (updated.count === 0) {
        throw new HttpError(409, "Trạng thái đơn hàng vừa thay đổi, vui lòng tải lại.");
      }

      // Cancel relay legs & refund Merchant Escrow + release held LockerSlot atomically!
      let refundedVnd = 0;
      let releasedSlots = 0;
      if (isMerchantOrAdminCancel) {
        if (order.isRelay) {
          await tx.orderLeg.updateMany({
            where: { orderId: order.id, status: { not: "COMPLETED" } },
            data: { status: "CANCELLED", studentId: null },
          });
        }
        const escrowResult = await settleMerchantEscrow(
          tx,
          order.id,
          "REFUND",
          `Hoàn 100% tiền tạm giữ đơn hủy ${order.trackingCode} (${reason})`,
        );
        refundedVnd = escrowResult.settled ? escrowResult.amountVnd : 0;
        releasedSlots = escrowResult.releasedSlots;
      }

      await tx.orderTrackingEvent.create({
        data: {
          orderId: order.id,
          eventCode: isMerchantOrAdminCancel ? "ORDER_CANCELLED" : "ORDER_RELEASED_TO_FEED",
          title: isMerchantOrAdminCancel
            ? "Đơn hàng đã bị hủy — hoàn tiền tạm giữ & tự tính lại lộ trình"
            : "Sinh viên nhả đơn trước khi lấy tủ (0 phạt) — tự động tính lại lộ trình",
          description: reason,
          locationName: order.pickupLocker.name,
          slotNumber: order.pickupSlotCode,
          lat: order.pickupLocker.lat,
          lng: order.pickupLocker.lng,
          actorRole: user.role,
          actorName: user.fullName,
        },
      });

      const remainingOrders = affectedStudentId
        ? await tx.order.findMany({
            where: {
              studentId: affectedStudentId,
              isRelay: false,
              status: { in: ["MATCHED", "PICKED_UP", "IN_TRANSIT"] },
            },
            include: {
              pickupLocker: true,
              dropoffLocker: true,
            },
            orderBy: { createdAt: "asc" },
          })
        : [];

      const rawStops: Omit<RecalculatedStop, "sequence">[] = [];
      for (const rem of remainingOrders) {
        if (rem.status === "MATCHED") {
          rawStops.push({
            action: "PICKUP",
            orderId: rem.id,
            trackingCode: rem.trackingCode,
            lockerCode: rem.pickupLocker.code,
            lockerShortName: rem.pickupLocker.shortName,
            provider: rem.pickupLocker.provider,
            stationOrder: rem.pickupLocker.stationOrder ?? 50,
          });
        }
        rawStops.push({
          action: "DROPOFF",
          orderId: rem.id,
          trackingCode: rem.trackingCode,
          lockerCode: rem.dropoffLocker.code,
          lockerShortName: rem.dropoffLocker.shortName,
          provider: rem.dropoffLocker.provider,
          stationOrder: rem.dropoffLocker.stationOrder ?? 90,
        });
      }

      rawStops.sort((a, b) => {
        if (a.action !== b.action) return a.action === "PICKUP" ? -1 : 1;
        return a.stationOrder - b.stationOrder;
      });

      const recalculatedRoute: RecalculatedStop[] = rawStops.map((s, idx) => ({
        ...s,
        sequence: idx + 1,
      }));

      const remainingWeightKg = Number(
        remainingOrders.reduce((sum, o) => sum + o.weightKg, 0).toFixed(2),
      );
      const remainingRewardVnd = remainingOrders.reduce((sum, o) => sum + o.rewardVnd, 0);

      return {
        order,
        affectedStudentId,
        isMerchantOrAdminCancel,
        refundedVnd,
        releasedSlots,
        recalculatedRoute,
        remainingCount: remainingOrders.length,
        remainingWeightKg,
        remainingRewardVnd,
      };
    });

    if (result.affectedStudentId && result.isMerchantOrAdminCancel) {
      await sendNotification({
        userId: result.affectedStudentId,
        orderId: result.order.id,
        type: "BUNDLE_REROUTED",
        title: `Đơn ${result.order.trackingCode} đã hủy — Lộ trình đã tự cập nhật`,
        message: `Còn lại ${result.remainingCount} đơn (${result.remainingWeightKg} kg) · Tổng thực nhận cập nhật: ${result.remainingRewardVnd.toLocaleString("vi-VN")}đ.`,
      });
    } else if (!result.isMerchantOrAdminCancel) {
      await sendNotification({
        userId: result.order.merchantId,
        orderId: result.order.id,
        type: "ORDER_RELEASED",
        title: `Đơn ${result.order.trackingCode} đã quay lại bảng tin tìm sinh viên mới`,
        message:
          "Sinh viên trước đó đã nhả đơn trước khi lấy tủ; đơn đang chờ sinh viên cùng tuyến tiếp theo.",
      });
    }

    return NextResponse.json({
      ok: true,
      releasedOrderCode: result.order.trackingCode,
      refundedVnd: result.refundedVnd,
      releasedSlots: result.releasedSlots,
      recalculatedRoute: result.recalculatedRoute,
      remainingCount: result.remainingCount,
      remainingWeightKg: result.remainingWeightKg,
      remainingRewardVnd: result.remainingRewardVnd,
      message: result.isMerchantOrAdminCancel
        ? `Đã hủy đơn ${result.order.trackingCode}, hoàn ${result.refundedVnd.toLocaleString("vi-VN")}đ tiền tạm giữ về Ví Cửa hàng${result.releasedSlots > 0 ? " và giải phóng ngăn tủ" : ""}.`
        : result.remainingCount > 0
          ? `Đã gỡ đơn ${result.order.trackingCode} (0 phạt). Hệ thống đã tự sắp xếp lại ${result.recalculatedRoute.length} điểm dừng cho ${result.remainingCount} đơn còn lại — Tổng thực nhận mới: ${result.remainingRewardVnd.toLocaleString("vi-VN")}đ!`
          : `Đã gỡ đơn ${result.order.trackingCode} khỏi chuyến đi (0 phạt điểm uy tín).`,
    });
  } catch (err) {
    if (err instanceof StateTransitionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/student/orders/[id]/cancel-bundle-item error:", err);
    return NextResponse.json({ error: "Lỗi tính lại lộ trình khi gỡ đơn" }, { status: 500 });
  }
}
