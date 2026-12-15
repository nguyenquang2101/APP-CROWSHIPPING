export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { sendNotification } from "@/lib/notify";
import { dispatchMerchantWebhook } from "@/lib/merchant-webhook";

export const dynamic = "force-dynamic";

const dispatchSchema = z.object({
  courierName: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .optional()
    .default("Đội Điều phối Dự phòng UniWay Express Hà Nội"),
});

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const { user: adminUser, error } = await requireRole(["ADMIN"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = dispatchSchema.safeParse(body);
    const courierName = parsed.success
      ? parsed.data.courierName
      : "Đội Điều phối Dự phòng UniWay Express Hà Nội";

    const updatedOrder = await prisma.$transaction(async (tx) => {
      const now = new Date();
      // Atomic OCC claim: supports single-hop DEPOSITED_ORIGIN OR Relay Leg 2 open at Transfer Hub
      const targetOrder = await tx.order.findUnique({
        where: { id: params.id },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
          transferLocker: true,
          legs: { orderBy: { legNumber: "asc" } },
        },
      });
      if (!targetOrder) {
        throw new HttpError(404, "Không tìm thấy đơn hàng.");
      }

      const openLeg2 = targetOrder.isRelay
        ? targetOrder.legs.find((l) => l.legNumber === 2 && l.status === "OPEN")
        : null;

      if (openLeg2 && targetOrder.status === "IN_TRANSIT") {
        const claimedLeg = await tx.orderLeg.updateMany({
          where: { id: openLeg2.id, status: "OPEN", studentId: null },
          data: { status: "MATCHED", matchedAt: now },
        });
        if (claimedLeg.count === 0) {
          throw new HttpError(
            409,
            "Chặng 2 đã có sinh viên nhận hoặc đã được điều phối trước đó."
          );
        }
        await tx.order.update({
          where: { id: targetOrder.id },
          data: {
            backupAssigned: true,
            backupCourierName: courierName,
            backupAssignedAt: now,
          },
        });
      } else {
        const claimed = await tx.order.updateMany({
          where: {
            id: params.id,
            status: "DEPOSITED_ORIGIN",
            studentId: null,
            backupAssigned: false,
          },
          data: {
            backupAssigned: true,
            backupCourierName: courierName,
            backupAssignedAt: now,
            status: "MATCHED",
            matchedAt: now,
          },
        });

        if (claimed.count === 0) {
          throw new HttpError(
            409,
            "Đơn hàng đã có sinh viên nhận hoặc đã được điều phối Đối tác Dự phòng trước đó."
          );
        }

        if (targetOrder.isRelay) {
          await tx.orderLeg.updateMany({
            where: { orderId: targetOrder.id, legNumber: 1, status: "OPEN" },
            data: { status: "MATCHED", matchedAt: now },
          });
        }
      }

      const order = await tx.order.findUniqueOrThrow({
        where: { id: params.id },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
          transferLocker: true,
        },
      });

      const dispatchLocker = openLeg2 && order.transferLocker ? order.transferLocker : order.pickupLocker;
      const dispatchSlot = openLeg2 ? order.transferSlotCode || "M01" : order.pickupSlotCode || "M01";

      await tx.lockerAuditLog.create({
        data: {
          lockerId: dispatchLocker.id,
          slotCode: dispatchSlot,
          orderId: order.id,
          actorId: adminUser.id,
          actorRole: "ADMIN",
          action: "BACKUP_DISPATCH",
          note: `Admin điều phối Đối tác Dự phòng "${courierName}" nhận ${openLeg2 ? "Chặng 2 " : ""}đơn cảnh báo SLA > 2h (${order.trackingCode})`,
        },
      });

      await tx.orderTrackingEvent.create({
        data: {
          orderId: order.id,
          eventCode: "STUDENT_ASSIGNED",
          title: `Đã điều phối Đối tác Dự phòng SLA${openLeg2 ? " (Chặng 2)" : ""}`,
          description: `"${courierName}" đã tiếp nhận xử lý tại ${dispatchLocker.shortName} để đảm bảo giao đúng hẹn.`,
          locationName: dispatchLocker.name,
          slotNumber: dispatchSlot,
          lat: dispatchLocker.lat,
          lng: dispatchLocker.lng,
          actorRole: "ADMIN",
          actorName: courierName,
        },
      });

      return order;
    });

    await sendNotification({
      userId: updatedOrder.merchantId,
      orderId: updatedOrder.id,
      type: "ORDER_MATCHED",
      title: `Đã kích hoạt Đối tác Dự phòng SLA · ${updatedOrder.trackingCode}`,
      message: `Trung tâm Điều phối UniWay đã gán "${courierName}" nhận xử lý đơn ${updatedOrder.trackingCode} tại ${updatedOrder.pickupLocker.shortName} để đảm bảo cam kết giao đúng hẹn.`,
    });

    void dispatchMerchantWebhook({
      merchantId: updatedOrder.merchantId,
      orderId: updatedOrder.id,
      event: "order.matched",
      data: {
        trackingCode: updatedOrder.trackingCode,
        status: updatedOrder.status,
        backupAssigned: true,
        backupCourierName: courierName,
      },
    });

    return NextResponse.json({
      order: updatedOrder,
      message: `Đã điều phối "${courierName}" cho đơn ${updatedOrder.trackingCode}! Cam kết SLA 100% đơn không bị treo.`,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/admin/orders/[id]/backup-dispatch error:", err);
    return NextResponse.json(
      { error: "Lỗi điều phối Đối tác Dự phòng" },
      { status: 500 }
    );
  }
}
