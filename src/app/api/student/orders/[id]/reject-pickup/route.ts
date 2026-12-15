export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { sendNotification, notifyAdmins } from "@/lib/notify";
import {
  assertOrderTransition,
  isValidEvidencePhotoUrl,
  StateTransitionError,
} from "@/lib/order-state-machine";
import { shouldReservePhysicalSlot } from "@/lib/escrow";
import { studentOrder } from "@/lib/order-privacy";

export const dynamic = "force-dynamic";

const rejectSchema = z.object({
  photoUrl: z
    .string()
    .trim()
    .min(1, "Vui lòng chụp ảnh hiện trạng hộp/tem/cân nặng bị lỗi tại tủ đi"),
  conditionStatus: z.enum(["MINOR_DENT", "DAMAGED", "SEAL_BROKEN", "WET", "OVERWEIGHT"]),
  note: z.string().trim().min(5, "Vui lòng ghi chú ngắn tình trạng kiện hàng bị lỗi").max(300),
  legId: z.string().trim().optional(),
});

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user, error } = await requireRole(["STUDENT"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = rejectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Thông tin báo lỗi tại tủ đi không hợp lệ" },
        { status: 400 },
      );
    }

    const { photoUrl, conditionStatus, note, legId } = parsed.data;
    if (!isValidEvidencePhotoUrl(photoUrl)) {
      return NextResponse.json({ error: "Đường dẫn ảnh bằng chứng không hợp lệ" }, { status: 400 });
    }

    const rejected = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: params.id },
        include: {
          pickupLocker: true,
          legs: { include: { originLocker: true } },
        },
      });
      if (!order) {
        throw new HttpError(404, "Không tìm thấy đơn hàng.");
      }

      const activeLeg = order.isRelay
        ? order.legs.find(
            (l) =>
              (legId ? l.id === legId : true) &&
              l.studentId === user.id &&
              ["MATCHED", "PICKED_UP"].includes(l.status),
          )
        : null;

      if (order.isRelay) {
        if (!activeLeg) {
          throw new HttpError(403, "Bạn không phải sinh viên đang nhận chặng này.");
        }
      } else {
        if (order.studentId !== user.id || !["MATCHED", "PICKED_UP"].includes(order.status)) {
          throw new HttpError(
            409,
            "Chỉ được từ chối miễn phí tại tủ đi trước khi rời trạm xuất phát.",
          );
        }
      }

      const effectiveOriginLocker = activeLeg?.originLocker ?? order.pickupLocker;
      const effectiveStatus = activeLeg ? activeLeg.status : order.status;
      const alreadyTookOutOfSlot = effectiveStatus === "PICKED_UP";
      let redepositedSlotCode = activeLeg?.pickupSlotCode ?? order.pickupSlotCode ?? "M01";

      // CRITICAL P0-03 CUSTODY GUARD:
      // If student already opened the origin slot (PICKED_UP) and the parcel is physically in their hand,
      // atomically re-occupy a compartment at the origin locker BEFORE detaching studentId!
      if (
        alreadyTookOutOfSlot &&
        shouldReservePhysicalSlot(effectiveOriginLocker.integrationMode)
      ) {
        const preferredSlot = redepositedSlotCode
          ? await tx.lockerSlot.findUnique({
              where: {
                lockerId_slotCode: {
                  lockerId: effectiveOriginLocker.id,
                  slotCode: redepositedSlotCode,
                },
              },
            })
          : null;

        const targetSlot =
          preferredSlot && preferredSlot.status === "AVAILABLE"
            ? preferredSlot
            : await tx.lockerSlot.findFirst({
                where: { lockerId: effectiveOriginLocker.id, status: "AVAILABLE" },
                orderBy: { slotCode: "asc" },
              });

        if (!targetSlot) {
          throw new HttpError(
            409,
            `Trạm ${effectiveOriginLocker.shortName} tạm hết ngăn trống để gửi trả kiện vào lại tủ. Vui lòng giữ kiện và liên hệ Điều hành viên hỗ trợ thu hồi an toàn.`,
          );
        }

        const reoccupied = await tx.lockerSlot.updateMany({
          where: { id: targetSlot.id, status: "AVAILABLE" },
          data: { status: "OCCUPIED", currentOrderId: order.id, lastOpenedAt: new Date() },
        });
        if (reoccupied.count === 0) {
          throw new HttpError(409, "Ngăn tủ gửi trả vừa được sử dụng, vui lòng bấm thử lại.");
        }

        await tx.smartLocker.updateMany({
          where: {
            id: effectiveOriginLocker.id,
            availableSlots: { gte: 1 },
            ...(targetSlot.size === "S"
              ? { smallSlotsAvail: { gt: 0 } }
              : { mediumSlotsAvail: { gt: 0 } }),
          },
          data: {
            availableSlots: { decrement: 1 },
            ...(targetSlot.size === "S"
              ? { smallSlotsAvail: { decrement: 1 } }
              : { mediumSlotsAvail: { decrement: 1 } }),
          },
        });
        redepositedSlotCode = targetSlot.slotCode;
      }

      if (!order.isRelay) {
        assertOrderTransition(order.status, "REJECTED_AT_PICKUP", "REJECT_PICKUP");
      }

      if (activeLeg) {
        await tx.orderLeg.update({
          where: { id: activeLeg.id },
          data: {
            status: "WAITING",
            studentId: null,
            pickupSlotCode: redepositedSlotCode,
          },
        });
      }

      await tx.orderCheckpoint.create({
        data: {
          orderId: order.id,
          stage: "STUDENT_PICKUP",
          actorId: user.id,
          actorRole: "STUDENT",
          photoUrl,
          conditionStatus,
          note: `Sinh viên kiểm tra tại tủ đi phát hiện lỗi (${conditionStatus}) và từ chối nhận (0 phạt): ${note}${alreadyTookOutOfSlot ? ` · Đã đặt trả lại ngăn ${redepositedSlotCode}.` : ""}`,
        },
      });

      const updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          status: "REJECTED_AT_PICKUP",
          studentId: null,
          payoutStatus: "LOCKED",
          gpsActive: false,
          ...(!activeLeg ? { pickupSlotCode: redepositedSlotCode } : {}),
          currentLat: effectiveOriginLocker.lat,
          currentLng: effectiveOriginLocker.lng,
          currentLocationLabel: `SV từ chối Mốc 2 (${conditionStatus}) — Kiện lưu tại ${effectiveOriginLocker.shortName} (Ngăn ${redepositedSlotCode})`,
        },
        include: { pickupLocker: true },
      });

      await tx.incidentReport.create({
        data: {
          orderId: order.id,
          reporterId: user.id,
          reporterName: `${user.fullName} (Sinh viên — Mốc 2)`,
          type: "REJECTED_AT_PICKUP",
          description: `Sinh viên từ chối miễn phí tại tủ đi ${effectiveOriginLocker.shortName} do phát hiện tình trạng ${conditionStatus}: ${note}${alreadyTookOutOfSlot ? ` (Đã đặt trả an toàn vào ngăn ${redepositedSlotCode}).` : ""}`,
          sealIntact: conditionStatus !== "SEAL_BROKEN",
          insuranceCovered: false,
          status: "OPEN",
          resolutionNote:
            "Sinh viên thực hiện quyền từ chối Mốc 2 theo Điều 535 BLDS 2015 (0 trừ điểm uy tín). Cảnh báo đã gửi Shop & Admin.",
        },
      });

      await tx.lockerAuditLog.create({
        data: {
          lockerId: effectiveOriginLocker.id,
          slotCode: redepositedSlotCode,
          orderId: order.id,
          actorId: user.id,
          actorRole: "STUDENT",
          action: "STUDENT_PICKUP",
          note: `Mốc 2: Sinh viên chụp ảnh báo lỗi (${conditionStatus}) và từ chối miễn phí (0 phạt)${alreadyTookOutOfSlot ? ` — Đã đặt trả lại ngăn ${redepositedSlotCode}` : ""}`,
        },
      });

      await tx.orderTrackingEvent.create({
        data: {
          orderId: order.id,
          eventCode: "REJECTED_AT_PICKUP",
          title: `Sinh viên từ chối miễn phí tại tủ đi (${conditionStatus})`,
          description: `${note}${alreadyTookOutOfSlot ? ` — Kiện đã được đặt lại an toàn trong ngăn ${redepositedSlotCode}.` : ""}`,
          locationName: effectiveOriginLocker.name,
          slotNumber: redepositedSlotCode,
          lat: effectiveOriginLocker.lat,
          lng: effectiveOriginLocker.lng,
          actorRole: "STUDENT",
          actorName: user.fullName,
        },
      });

      return { updatedOrder, effectiveOriginLocker, redepositedSlotCode, alreadyTookOutOfSlot };
    });

    await Promise.all([
      sendNotification({
        userId: rejected.updatedOrder.merchantId,
        orderId: rejected.updatedOrder.id,
        type: "INCIDENT_UPDATE",
        title: `Đơn ${rejected.updatedOrder.trackingCode} bị từ chối tại tủ đi (${conditionStatus})`,
        message: `Sinh viên kiểm tra Mốc 2 tại ${rejected.effectiveOriginLocker.shortName} phát hiện lỗi (${conditionStatus}): "${note}". Kiện đang ở ngăn ${rejected.redepositedSlotCode}. Vui lòng kiểm tra ảnh đối chiếu và xử lý lại kiện hàng.`,
      }),
      notifyAdmins({
        orderId: rejected.updatedOrder.id,
        type: "INCIDENT_UPDATE",
        title: `Cảnh báo Mốc 2 · SV từ chối miễn phí đơn ${rejected.updatedOrder.trackingCode}`,
        message: `Sinh viên ${user.fullName} phát hiện lỗi (${conditionStatus}) tại ${rejected.effectiveOriginLocker.shortName} và đã chụp ảnh Mốc 2 từ chối nhận (0 phạt).`,
      }),
    ]);

    return NextResponse.json({
      order: studentOrder(rejected.updatedOrder, false),
      redepositedSlotCode: rejected.redepositedSlotCode,
      message: rejected.alreadyTookOutOfSlot
        ? `Đã đặt trả kiện an toàn vào ngăn ${rejected.redepositedSlotCode}, lưu Ảnh Mốc 2 và từ chối đơn miễn phí (0 trừ điểm uy tín)!`
        : "Đã ghi nhận Ảnh Mốc 2 và từ chối đơn miễn phí (0 trừ điểm uy tín)! Cảnh báo đã gửi ngay tới Nhà bán hàng & Admin.",
    });
  } catch (err) {
    if (err instanceof StateTransitionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/student/orders/[id]/reject-pickup error:", err);
    return NextResponse.json({ error: "Lỗi xử lý từ chối tại tủ đi" }, { status: 500 });
  }
}
