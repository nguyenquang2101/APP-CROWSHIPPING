export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";

const controlSchema = z.object({
  lockerId: z.string().min(1),
  slotCode: z.string().min(2),
  action: z.enum(["REMOTE_UNLOCK", "MAINTENANCE_LOCK", "MAINTENANCE_UNLOCK"]),
  note: z.string().trim().max(300).optional(),
});

export async function POST(request: Request) {
  try {
    const { user, error } = await requireRole(["ADMIN"]);
    if (error) return error;

    const body = await request.json().catch(() => null);
    const parsed = controlSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Lệnh điều khiển tủ không hợp lệ" }, { status: 400 });
    }

    const { lockerId, slotCode, action, note } = parsed.data;

    // Move slot lookup + guard INSIDE transaction to eliminate TOCTOU race conditions
    const result = await prisma.$transaction(async (tx) => {
      const slot = await tx.lockerSlot.findUnique({
        where: { lockerId_slotCode: { lockerId, slotCode } },
        include: { locker: true },
      });

      if (!slot) {
        throw new HttpError(404, "Không tìm thấy ngăn tủ yêu cầu");
      }

      if (action === "MAINTENANCE_UNLOCK" && !["FAULTY", "MAINTENANCE"].includes(slot.status))
        throw new HttpError(409, "Ngăn này không trong thời gian bảo trì.");
      if (action === "MAINTENANCE_LOCK" && (slot.currentOrderId || slot.status !== "AVAILABLE")) {
        throw new HttpError(409, "Chỉ có thể bảo trì ngăn trống chưa được giữ chỗ.");
      }

      let nextStatus = slot.status;
      let nextOrderId = slot.currentOrderId;
      let auditNote = note || "";

      if (action === "REMOTE_UNLOCK") {
        // A door opening is not a confirmed handoff. Preserve custody and the slot count.
        auditNote =
          auditNote ||
          `Admin mở khóa từ xa ngăn ${slotCode} tại ${slot.locker.shortName}${
            slot.currentOrderId ? " (hỗ trợ, vẫn giữ ngăn cho đơn)" : " (kiểm tra chốt)"
          }`;
      } else if (action === "MAINTENANCE_LOCK") {
        nextStatus = "MAINTENANCE";
        nextOrderId = null;
        auditNote = auditNote || `Admin khóa bảo trì ngăn ${slotCode} tại ${slot.locker.shortName}`;
      } else if (action === "MAINTENANCE_UNLOCK") {
        nextStatus = "AVAILABLE";
        nextOrderId = null;
        auditNote =
          auditNote ||
          `Admin mở lại hoạt động ngăn ${slotCode} sau bảo trì tại ${slot.locker.shortName}`;
      }

      const updatedSlot = await tx.lockerSlot.update({
        where: { id: slot.id },
        data: {
          status: nextStatus,
          currentOrderId: nextOrderId,
          lastOpenedAt: action === "REMOTE_UNLOCK" ? new Date() : slot.lastOpenedAt,
        },
      });

      const allSlots = await tx.lockerSlot.findMany({ where: { lockerId } });
      const smallAvail = allSlots.filter((s) => s.size === "S" && s.status === "AVAILABLE").length;
      const medAvail = allSlots.filter((s) => s.size === "M" && s.status === "AVAILABLE").length;

      await tx.smartLocker.update({
        where: { id: lockerId },
        data: {
          availableSlots: smallAvail + medAvail,
          smallSlotsAvail: smallAvail,
          mediumSlotsAvail: medAvail,
        },
      });

      const auditLog = await tx.lockerAuditLog.create({
        data: {
          lockerId,
          slotCode,
          orderId: slot.currentOrderId,
          actorId: user.id,
          actorRole: "ADMIN",
          action,
          note: auditNote,
        },
        include: {
          locker: { select: { code: true, shortName: true } },
          actor: { select: { fullName: true } },
        },
      });

      return { updatedSlot, auditLog, auditNote };
    });

    return NextResponse.json({
      ok: true,
      slot: result.updatedSlot,
      auditLog: result.auditLog,
      message: result.auditNote,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/admin/lockers/control error:", err);
    return NextResponse.json({ error: "Lỗi gửi lệnh điều khiển Smart Locker" }, { status: 500 });
  }
}
