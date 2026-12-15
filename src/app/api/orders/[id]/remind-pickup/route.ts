export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import {
  buildPickupReminderMessage,
  PICKUP_DEADLINE_HOURS,
} from "@/lib/tracking";

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await requireRole(["MERCHANT", "ADMIN"]);
    if (auth.error) return auth.error;
    const { user } = auth;

    const order = await prisma.order.findUnique({
      where: { id: params.id },
      include: {
        dropoffLocker: true,
      },
    });

    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }

    if (user.role === "MERCHANT" && order.merchantId !== user.id) {
      return NextResponse.json(
        { error: "Bạn không có quyền gửi nhắc nhận hàng cho đơn của cửa hàng khác" },
        { status: 403 }
      );
    }

    if (order.customerPickedUpAt || order.status === "COMPLETED") {
      return NextResponse.json(
        { error: "Khách hàng đã mở tủ nhận kiện hàng này rồi." },
        { status: 409 }
      );
    }

    if (order.status !== "DROPPED_OFF_DEST") {
      return NextResponse.json(
        { error: "Đơn hàng chưa vào Smart Locker đích, chưa thể gửi nhắc khách đến lấy." },
        { status: 409 }
      );
    }

    const host =
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      "localhost:3000";
    const proto = request.headers.get("x-forwarded-proto") || "http";
    const trackUrl = `${proto}://${host}/track/${order.recipientPickupToken}`;

    const now = new Date();
    const effectiveDeadline =
      order.pickupDeadlineAt ??
      new Date(
        (order.depositedAtDestAt ?? order.droppedOffAt ?? now).getTime() +
          PICKUP_DEADLINE_HOURS * 3600 * 1000
      );

    const actorName = user.shopName || user.fullName;

    const { updatedOrder, event } = await prisma.$transaction(async (tx) => {
      const updated = await tx.order.update({
        where: { id: order.id },
        data: {
          reminderCount: { increment: 1 },
          lastRemindedAt: now,
          pickupDeadlineAt: effectiveDeadline,
        },
        select: { reminderCount: true, lastRemindedAt: true },
      });

      const createdEvent = await tx.orderTrackingEvent.create({
        data: {
          orderId: order.id,
          eventCode: "CUSTOMER_REMINDED",
          title: `Đã gửi nhắc khách đến lấy hàng (Lần ${updated.reminderCount})`,
          description: `${actorName} đã gửi lời nhắc nhận hàng kèm mã OTP bảo mật & liên kết nhận hàng tại ${order.dropoffLocker.shortName}.`,
          locationName: order.dropoffLocker.name,
          slotNumber: order.dropoffSlotCode,
          lat: order.dropoffLocker.lat,
          lng: order.dropoffLocker.lng,
          actorRole: user.role,
          actorName,
        },
      });

      return { updatedOrder: updated, event: createdEvent };
    });

    const copyText = buildPickupReminderMessage({
      trackingCode: order.trackingCode,
      itemTitle: order.itemTitle,
      recipientName: order.recipientName,
      lockerName: order.dropoffLocker.name,
      lockerAddress: order.dropoffLocker.address,
      slotCode: order.dropoffSlotCode,
      recipientOtp: order.recipientOtp,
      pickupDeadlineAt: effectiveDeadline,
      trackUrl,
      integrationMode: order.dropoffLocker.integrationMode,
      operatingHours: order.dropoffLocker.operatingHours,
    });

    return NextResponse.json({
      ok: true,
      orderId: order.id,
      trackingCode: order.trackingCode,
      reminderCount: updatedOrder.reminderCount,
      lastRemindedAt: updatedOrder.lastRemindedAt?.toISOString() ?? now.toISOString(),
      recipientOtp: order.recipientOtp,
      trackUrl,
      copyText,
      event,
      message: `Đã ghi nhận nhắc khách lần ${updatedOrder.reminderCount} & soạn sẵn nội dung Zalo/SMS!`,
    });
  } catch (err) {
    console.error("POST /api/orders/[id]/remind-pickup error:", err);
    return NextResponse.json(
      { error: "Lỗi tạo nhắc nhở khách nhận hàng" },
      { status: 500 }
    );
  }
}
