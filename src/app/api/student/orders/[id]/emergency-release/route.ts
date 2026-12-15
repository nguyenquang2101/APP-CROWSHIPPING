export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { EMERGENCY_RELEASE_STIPEND_VND } from "@/lib/global-playbook";
import { sendNotification } from "@/lib/notify";
import {
  assertOrderTransition,
  isValidEvidencePhotoUrl,
  StateTransitionError,
} from "@/lib/order-state-machine";
import { haversineMeters } from "@/lib/gps";

const emergencyReleaseSchema = z.object({
  faultStage: z.enum(["ORIGIN_LOCKER", "DEST_LOCKER"]),
  reasonCode: z.enum([
    "LOCKER_DOOR_JAMMED",
    "SLOT_EMPTY_NO_PARCEL",
    "DEST_LOCKER_FULL",
    "BYOL_CODE_FAILED",
  ]),
  photoUrl: z.string().trim().min(5, "Vui lòng chụp hoặc chọn ảnh hiện trường tại tủ khóa"),
  note: z.string().trim().max(300).optional(),
});

const REASON_LABELS: Record<string, string> = {
  LOCKER_DOOR_JAMMED: "Cửa ngăn tủ bị kẹt / màn hình tủ khóa lỗi không mở được",
  SLOT_EMPTY_NO_PARCEL: "Mở ngăn tủ đi nhưng ngăn trống — cửa hàng chưa nạp hàng",
  DEST_LOCKER_FULL: "Tủ đích đã đầy / lỗi kỹ thuật không thể nạp hàng vào ngăn",
  BYOL_CODE_FAILED: "Mã mở tủ thuê ngoài (BYOL) không hợp lệ hoặc đã hết hạn",
};

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user, error } = await requireRole(["STUDENT"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = emergencyReleaseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Thông tin báo sự cố khẩn cấp không hợp lệ" },
        { status: 400 },
      );
    }

    const { faultStage, reasonCode, photoUrl, note } = parsed.data;
    if (!isValidEvidencePhotoUrl(photoUrl)) {
      return NextResponse.json({ error: "Đường dẫn ảnh bằng chứng không hợp lệ" }, { status: 400 });
    }

    const reasonLabel = REASON_LABELS[reasonCode] || "Sự cố kỹ thuật tại tủ khóa";

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: params.id },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
          legs: {
            include: { originLocker: true, destLocker: true },
            orderBy: { legNumber: "asc" },
          },
        },
      });

      if (!order) {
        throw new HttpError(404, "Không tìm thấy đơn hàng.");
      }

      const activeLeg = order.isRelay
        ? order.legs.find(
            (l) =>
              l.studentId === user.id &&
              (faultStage === "ORIGIN_LOCKER" ? l.status === "MATCHED" : l.status === "IN_TRANSIT"),
          )
        : null;

      if (order.isRelay) {
        if (!activeLeg) {
          const pickedLeg =
            faultStage === "DEST_LOCKER"
              ? order.legs.find((l) => l.studentId === user.id && l.status === "PICKED_UP")
              : null;
          if (pickedLeg) {
            throw new HttpError(
              409,
              "Vui lòng hoàn tất Bước 2 (chụp ảnh kiểm tra tem niêm phong Mốc 2) trước khi báo sự cố tủ đích.",
            );
          }
          throw new HttpError(403, "Bạn không phải sinh viên đang đảm nhận chặng tiếp sức này.");
        }
      } else {
        if (order.studentId !== user.id) {
          throw new HttpError(403, "Bạn không phải sinh viên đang đảm nhận đơn hàng này.");
        }
        if (faultStage === "DEST_LOCKER" && order.status === "PICKED_UP") {
          throw new HttpError(
            409,
            "Vui lòng hoàn tất Bước 2 (chụp ảnh kiểm tra tem niêm phong Mốc 2) trước khi báo sự cố tủ đích.",
          );
        }
        const validStatuses = faultStage === "ORIGIN_LOCKER" ? ["MATCHED"] : ["IN_TRANSIT"];
        if (!validStatuses.includes(order.status)) {
          throw new HttpError(
            409,
            "Trạng thái đơn hàng không phù hợp thao tác báo sự cố cho giai đoạn này.",
          );
        }
      }

      // ======================================================================
      // CASE A: ORIGIN_LOCKER (MATCHED) — Student has NOT taken physical custody
      // Safe to release studentId immediately + credit +5,000đ travel stipend
      // Supports single-hop AND Relay Leg 1 / Leg 2
      // ======================================================================
      if (faultStage === "ORIGIN_LOCKER") {
        assertOrderTransition(order.status, "INCIDENT", "EMERGENCY_RELEASE_ORIGIN");
        const targetLocker = activeLeg ? activeLeg.originLocker : order.pickupLocker;
        const targetSlotCode = activeLeg?.pickupSlotCode || order.pickupSlotCode || "S01";

        const existingStipend = await tx.walletTransaction.count({
          where: { userId: user.id, orderId: order.id, type: "WAIT_STIPEND" },
        });
        if (existingStipend > 0) {
          throw new HttpError(409, "Bạn đã nhận phụ cấp giải phóng khẩn cấp cho đơn hàng này trước đó.");
        }

        const expectedOrderStatus = activeLeg && activeLeg.legNumber === 2 ? "IN_TRANSIT" : "MATCHED";
        const released = await tx.order.updateMany({
          where: {
            id: order.id,
            status: expectedOrderStatus,
          },
          data: {
            status: "INCIDENT",
            ...(activeLeg && activeLeg.legNumber === 2 ? {} : { studentId: null }),
            gpsActive: false,
            stipendPaidVnd: { increment: EMERGENCY_RELEASE_STIPEND_VND },
            currentLat: targetLocker.lat,
            currentLng: targetLocker.lng,
            currentLocationLabel: `Giải phóng khẩn cấp (Lỗi tủ đi) tại ${targetLocker.shortName}`,
          },
        });

        if (released.count === 0) {
          throw new HttpError(409, "Đơn hàng đã được giải phóng trước đó.");
        }

        if (activeLeg) {
          await tx.orderLeg.updateMany({
            where: { id: activeLeg.id, studentId: user.id, status: "MATCHED" },
            data: { status: "WAITING", studentId: null },
          });
        }

        const updatedStudent = await tx.user.update({
          where: { id: user.id },
          data: {
            walletBalance: { increment: EMERGENCY_RELEASE_STIPEND_VND },
          },
          select: { walletBalance: true, trustScore: true },
        });

        await tx.walletTransaction.create({
          data: {
            userId: user.id,
            orderId: order.id,
            type: "WAIT_STIPEND",
            status: "COMPLETED",
            amountVnd: EMERGENCY_RELEASE_STIPEND_VND,
            description: `Phụ cấp di chuyển giải phóng đơn khẩn cấp tại tủ đi (${order.trackingCode} · ${targetLocker.shortName})`,
          },
        });

        await tx.orderCheckpoint.create({
          data: {
            orderId: order.id,
            stage: "STUDENT_PICKUP",
            actorId: user.id,
            actorRole: "STUDENT",
            photoUrl,
            conditionStatus: "DAMAGED",
            note: `[Giải phóng khẩn cấp tủ đi — 0 phạt] ${reasonLabel}${note ? ` — ${note}` : ""}`,
          },
        });

        const incident = await tx.incidentReport.create({
          data: {
            orderId: order.id,
            reporterId: user.id,
            reporterName: user.fullName,
            type: "LOCKER_FAULT",
            description: `[KHẨN CẤP TỦ ĐI — ĐÃ GIẢI PHÓNG APP SV] ${reasonLabel}.${note ? ` Ghi chú SV: ${note}` : ""} Đã chi phụ cấp di chuyển +${EMERGENCY_RELEASE_STIPEND_VND.toLocaleString("vi-VN")}đ từ quỹ vận hành.`,
            sealIntact: true,
            insuranceCovered: true,
            faultParty: null, // Admin determines final faultParty via arbitration
            status: "OPEN",
          },
        });

        await tx.lockerAuditLog.create({
          data: {
            lockerId: targetLocker.id,
            slotCode: targetSlotCode,
            orderId: order.id,
            actorId: user.id,
            actorRole: "STUDENT",
            action: "EMERGENCY_RELEASE",
            note: `SV ${user.fullName} giải phóng đơn khẩn cấp tại tủ đi (${reasonCode}) tại ${targetLocker.shortName} (+5.000đ phụ cấp di chuyển).`,
          },
        });

        await tx.orderTrackingEvent.create({
          data: {
            orderId: order.id,
            eventCode: "EMERGENCY_RELEASED",
            title: `Giải phóng đơn khẩn cấp tại tủ đi ${targetLocker.shortName}`,
            description: `${reasonLabel}. Hệ thống đã mở khóa app cho sinh viên và đẩy cảnh báo đỏ sang Admin/Cửa hàng.`,
            locationName: targetLocker.name,
            slotNumber: targetSlotCode,
            lat: targetLocker.lat,
            lng: targetLocker.lng,
            actorRole: "STUDENT",
            actorName: user.fullName,
          },
        });

        return {
          mode: "ORIGIN_RELEASED" as const,
          order,
          targetLocker,
          fallbackLocker: null,
          incident,
          stipendPaidNowVnd: EMERGENCY_RELEASE_STIPEND_VND,
          newWalletBalance: updatedStudent.walletBalance,
          trustScore: updatedStudent.trustScore,
        };
      }

      // ======================================================================
      // CASE B: DEST_LOCKER (IN_TRANSIT) — Student STILL HOLDS THE PARCEL!
      // CRITICAL P0-03 FIX:
      // 1. NEVER clear studentId and NEVER turn off GPS while parcel is in student's hands!
      // 2. Assign nearest active fallback locker/PUDO -> transition to REROUTING_FALLBACK.
      // 3. +5,000đ reroute stipend is paid ONLY upon verified dropoff into fallback locker!
      // ======================================================================
      assertOrderTransition(order.status, "REROUTING_FALLBACK", "EMERGENCY_REROUTE_DEST");
      const targetLocker = activeLeg ? activeLeg.destLocker : order.dropoffLocker;
      const targetSlotCode = activeLeg?.dropoffSlotCode || order.dropoffSlotCode || "M01";

      const candidateFallbacks = await tx.smartLocker.findMany({
        where: {
          status: "ACTIVE",
          id: { not: targetLocker.id },
          OR: [
            { integrationMode: "PUDO_COUNTER" },
            { integrationMode: "PARTNER_API", availableSlots: { gte: 1 } },
          ],
        },
      });

      const sortedFallbacks = candidateFallbacks
        .map((l) => ({
          locker: l,
          distanceM: Math.round(haversineMeters(targetLocker.lat, targetLocker.lng, l.lat, l.lng)),
        }))
        .sort((a, b) => a.distanceM - b.distanceM);

      const bestFallback = sortedFallbacks[0]?.locker ?? null;

      const rerouted = await tx.order.updateMany({
        where: {
          id: order.id,
          ...(activeLeg ? {} : { studentId: user.id }),
          status: "IN_TRANSIT",
        },
        data: {
          status: "REROUTING_FALLBACK",
          // KEEP studentId intact & KEEP gpsActive true until physical custody is safely dropped!
          fallbackLockerId: bestFallback?.id ?? null,
          gpsActive: true,
          currentLat: targetLocker.lat,
          currentLng: targetLocker.lng,
          currentLocationLabel: bestFallback
            ? `Đang chuyển sang điểm dự phòng ${bestFallback.shortName} (${bestFallback.code})`
            : `Tủ đích lỗi — Chờ Admin chỉ định điểm gửi dự phòng (${targetLocker.shortName})`,
        },
      });

      if (rerouted.count === 0) {
        throw new HttpError(409, "Đơn hàng đã được chuyển hướng trước đó.");
      }

      // If Relay Leg 1 Transfer Hub failed, reroute both Leg 1 dest & Leg 2 origin cleanly to fallback hub
      if (activeLeg && activeLeg.legNumber === 1 && bestFallback) {
        await tx.orderLeg.update({
          where: { id: activeLeg.id },
          data: { destLockerId: bestFallback.id },
        });
        await tx.orderLeg.updateMany({
          where: { orderId: order.id, legNumber: 2, status: "WAITING" },
          data: { originLockerId: bestFallback.id },
        });
        await tx.order.update({
          where: { id: order.id },
          data: { transferLockerId: bestFallback.id },
        });
      }

      await tx.orderCheckpoint.create({
        data: {
          orderId: order.id,
          stage: "STUDENT_DROPOFF",
          actorId: user.id,
          actorRole: "STUDENT",
          photoUrl,
          conditionStatus: "DAMAGED",
          note: `[Báo lỗi tủ đích — Chuyển tủ dự phòng] ${reasonLabel}${note ? ` — ${note}` : ""}`,
        },
      });

      const incident = await tx.incidentReport.create({
        data: {
          orderId: order.id,
          reporterId: user.id,
          reporterName: user.fullName,
          type: "LOCKER_FAULT",
          description: `[KHẨN CẤP TỦ ĐÍCH — CHUYỂN TỦ DỰ PHÒNG] ${reasonLabel}.${note ? ` Ghi chú SV: ${note}` : ""} Sinh viên vẫn đang bảo quản kiện hàng và được điều hướng sang ${bestFallback ? `${bestFallback.shortName} (${bestFallback.code})` : "điểm dự phòng do Admin chỉ định"}.`,
          sealIntact: true,
          insuranceCovered: true,
          faultParty: null,
          status: "OPEN",
        },
      });

      await tx.lockerAuditLog.create({
        data: {
          lockerId: targetLocker.id,
          slotCode: targetSlotCode,
          orderId: order.id,
          actorId: user.id,
          actorRole: "STUDENT",
          action: "EMERGENCY_RELEASE",
          note: `SV ${user.fullName} báo tủ đích ${targetLocker.shortName} lỗi (${reasonCode}) → Hệ thống kích hoạt chuyển tủ dự phòng ${bestFallback?.code ?? "ADMIN_DISPATCH"} (giữ nguyên chuỗi lưu ký).`,
        },
      });

      await tx.orderTrackingEvent.create({
        data: {
          orderId: order.id,
          eventCode: "REROUTING_FALLBACK",
          title: bestFallback
            ? `Tủ đích gặp sự cố — Đang chuyển sang điểm dự phòng ${bestFallback.shortName}`
            : `Tủ đích ${targetLocker.shortName} gặp sự cố — Đang điều phối khẩn`,
          description: `${reasonLabel}. Sinh viên vẫn đang bảo quản kiện nguyên vẹn và chuyển sang điểm gần nhất (${bestFallback?.name ?? "chờ Admin"}).`,
          locationName: targetLocker.name,
          slotNumber: targetSlotCode,
          lat: targetLocker.lat,
          lng: targetLocker.lng,
          actorRole: "STUDENT",
          actorName: user.fullName,
        },
      });

      const stu = await tx.user.findUnique({
        where: { id: user.id },
        select: { walletBalance: true, trustScore: true },
      });

      return {
        mode: "DEST_REROUTED" as const,
        order,
        targetLocker,
        fallbackLocker: bestFallback
          ? {
              id: bestFallback.id,
              code: bestFallback.code,
              name: bestFallback.name,
              shortName: bestFallback.shortName,
              address: bestFallback.address,
              integrationMode: bestFallback.integrationMode,
              distanceM: sortedFallbacks[0].distanceM,
            }
          : null,
        incident,
        stipendPaidNowVnd: 0,
        newWalletBalance: stu?.walletBalance ?? user.walletBalance,
        trustScore: stu?.trustScore ?? 100,
      };
    });

    const admins = await prisma.user.findMany({
      where: { role: "ADMIN" },
      select: { id: true },
    });

    const isReroute = result.mode === "DEST_REROUTED";
    await Promise.all([
      sendNotification({
        userId: result.order.merchantId,
        orderId: result.order.id,
        type: "INCIDENT_UPDATE",
        title: isReroute
          ? `Chuyển tủ dự phòng · Đơn ${result.order.trackingCode}`
          : `Cảnh báo khẩn: Sự cố tủ đi đơn ${result.order.trackingCode}`,
        message: isReroute
          ? `Tủ đích ${result.targetLocker.shortName} gặp sự cố (${reasonLabel}). Sinh viên vẫn đang bảo quản kiện và chuyển sang điểm dự phòng ${result.fallbackLocker?.shortName ?? "do Admin hỗ trợ"}.`
          : `Sinh viên báo "${reasonLabel}" tại tủ đi ${result.targetLocker.shortName}. Hệ thống đã giải phóng đơn và đẩy cảnh báo sang Admin.`,
      }),
      ...admins.map((adm) =>
        sendNotification({
          userId: adm.id,
          orderId: result.order.id,
          type: "INCIDENT_UPDATE",
          title: isReroute
            ? `Ưu tiên đỏ: Chuyển tủ dự phòng đơn ${result.order.trackingCode}`
            : `Ưu tiên đỏ: Giải phóng khẩn cấp tủ đi ${result.order.trackingCode}`,
          message: isReroute
            ? `SV ${user.fullName} đang cầm kiện, báo lỗi tủ đích ${result.targetLocker.code} → Đang chuyển sang ${result.fallbackLocker?.code ?? "chưa có tủ dự phòng"}.`
            : `SV ${user.fullName} gặp sự cố "${reasonLabel}" tại ${result.targetLocker.code}. Đã giải phóng app SV & cộng phụ cấp +5.000đ.`,
        }),
      ),
    ]);

    return NextResponse.json({
      ok: true,
      mode: result.mode,
      newStatus: isReroute ? "REROUTING_FALLBACK" : "INCIDENT",
      stipendVnd: result.stipendPaidNowVnd,
      pendingRerouteStipendVnd: isReroute ? EMERGENCY_RELEASE_STIPEND_VND : 0,
      fallbackLocker: result.fallbackLocker,
      newWalletBalance: result.newWalletBalance,
      trustScore: result.trustScore,
      incidentId: result.incident.id,
      message: isReroute
        ? result.fallbackLocker
          ? `Đã kích hoạt Chuyển tủ dự phòng (0 phạt)! Mời bạn mang kiện tới ${result.fallbackLocker.shortName} (${result.fallbackLocker.code}, cách ${result.fallbackLocker.distanceM}m) nạp tủ để nhận đủ tiền công + thưởng nóng +5.000đ phụ cấp chuyển tủ.`
          : `Đã ghi nhận sự cố tủ đích (0 phạt) và giữ nguyên quyền bảo vệ kiện hàng. Điều hành viên sẽ liên hệ hướng dẫn điểm gửi dự phòng gần nhất.`
        : `Đã giải phóng đơn ${result.order.trackingCode} tại tủ đi (0 trừ điểm uy tín) và cộng phụ cấp di chuyển +${EMERGENCY_RELEASE_STIPEND_VND.toLocaleString("vi-VN")}đ vào Ví của bạn!`,
    });
  } catch (err) {
    if (err instanceof StateTransitionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/student/orders/[id]/emergency-release error:", err);
    return NextResponse.json({ error: "Lỗi máy chủ khi xử lý sự cố khẩn cấp" }, { status: 500 });
  }
}
