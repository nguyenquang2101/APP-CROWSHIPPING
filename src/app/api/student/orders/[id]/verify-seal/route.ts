import { studentOrder } from "@/lib/order-privacy";
export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import {
  assertLegTransition,
  assertOrderTransition,
  isValidEvidencePhotoUrl,
  StateTransitionError,
} from "@/lib/order-state-machine";

const verifySealSchema = z.object({
  sealPhotoUrl: z.string().trim().min(1).optional(),
  legId: z.string().trim().optional(),
  note: z.string().optional(),
});

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user, error } = await requireRole(["STUDENT", "ADMIN"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = verifySealSchema.safeParse(body);
    const rawPhoto = parsed.success ? parsed.data.sealPhotoUrl : undefined;
    const requestedLegId = parsed.success ? parsed.data.legId : undefined;

    let photoUrl: string | null = null;
    if (rawPhoto && isValidEvidencePhotoUrl(rawPhoto)) {
      photoUrl = rawPhoto.trim();
    } else if (!rawPhoto && process.env.NODE_ENV !== "production") {
      photoUrl = "/demo/seal-verified.svg";
    }

    if (!photoUrl) {
      return NextResponse.json(
        { error: "Bắt buộc tải ảnh chụp tem niêm phong VOID hợp lệ (Mốc 2)." },
        { status: 400 },
      );
    }

    const finalPhotoUrl = photoUrl;

    const updated = await prisma.$transaction(async (tx) => {
      const now = new Date();

      const targetOrder = await tx.order.findUnique({
        where: { id: params.id },
        include: { legs: true },
      });

      if (!targetOrder) {
        throw new HttpError(404, "Không tìm thấy chuyến giao hàng của bạn.");
      }

      const isAdminBackupOperator = user.role === "ADMIN" && targetOrder.backupAssigned;
      if (user.role === "ADMIN" && !targetOrder.backupAssigned) {
        throw new HttpError(
          403,
          "Quản trị viên chỉ được xác nhận tem Mốc 2 cho đơn đã điều phối Đối tác Dự phòng.",
        );
      }

      // Multi-hop Relay leg seal verification — STRICTLY requires PICKED_UP (after opening origin locker!)
      if (targetOrder.isRelay) {
        const matchLegOwner = (l: { studentId: string | null }) =>
          isAdminBackupOperator ? l.studentId === null : l.studentId === user.id;

        const activeLeg = requestedLegId
          ? targetOrder.legs.find((l) => l.id === requestedLegId && matchLegOwner(l))
          : targetOrder.legs.find((l) => matchLegOwner(l) && l.status === "PICKED_UP");

        if (!activeLeg) {
          const matchedLeg = targetOrder.legs.find(
            (l) => matchLegOwner(l) && l.status === "MATCHED",
          );
          if (matchedLeg) {
            throw new HttpError(
              409,
              "Bạn cần mở ngăn tủ lấy hàng (Bước 1) trước khi chụp xác nhận tem niêm phong Mốc 2.",
            );
          }
          throw new HttpError(
            404,
            "Không tìm thấy chặng tiếp sức đang ở bước kiểm tra tem của bạn.",
          );
        }

        if (targetOrder.status !== (activeLeg.legNumber === 1 ? "PICKED_UP" : "IN_TRANSIT"))
          throw new HttpError(409, "Đơn đã đổi trạng thái. Hãy tải lại.");
        assertLegTransition(activeLeg.status, "IN_TRANSIT", "VERIFY_SEAL_LEG");

        const claimedLeg = await tx.orderLeg.updateMany({
          where: {
            id: activeLeg.id,
            studentId: isAdminBackupOperator ? null : user.id,
            status: "PICKED_UP",
          },
          data: { status: "IN_TRANSIT" },
        });

        if (claimedLeg.count === 0) {
          throw new HttpError(409, "Tem niêm phong cho chặng này đã được xác nhận trước đó.");
        }

        await tx.orderCheckpoint.create({
          data: {
            orderId: targetOrder.id,
            stage: "STUDENT_PICKUP",
            actorId: user.id,
            actorRole: isAdminBackupOperator ? "ADMIN" : "STUDENT",
            photoUrl: finalPhotoUrl,
            conditionStatus: "INTACT",
            note: `Mốc 2 (Chặng ${activeLeg.legNumber}/2): ${isAdminBackupOperator ? "Đối tác Dự phòng" : "Sinh viên"} xác nhận hộp & tem VOID nguyên vẹn.`,
          },
        });

        return tx.order.update({
          where: { id: targetOrder.id },
          data: {
            sealPhotoUrl: finalPhotoUrl,
            sealVerifiedAt: now,
            status: "IN_TRANSIT",
          },
          include: {
            pickupLocker: true,
            dropoffLocker: true,
            transferLocker: true,
            legs: { include: { originLocker: true, destLocker: true } },
          },
        });
      }

      // Standard single-hop order — STRICTLY requires PICKED_UP (blocks MATCHED -> IN_TRANSIT bypass!)
      if (!isAdminBackupOperator && targetOrder.studentId !== user.id) {
        throw new HttpError(403, "Không tìm thấy chuyến giao hàng thuộc về bạn.");
      }

      if (targetOrder.status === "MATCHED") {
        throw new HttpError(
          409,
          "Bạn cần mở ngăn tủ đi lấy kiện hàng (Bước 1) trước khi chụp ảnh tem niêm phong Mốc 2.",
        );
      }

      assertOrderTransition(targetOrder.status, "IN_TRANSIT", "VERIFY_SEAL");

      const claimed = await tx.order.updateMany({
        where: {
          id: params.id,
          studentId: isAdminBackupOperator ? null : user.id,
          status: "PICKED_UP",
        },
        data: {
          sealPhotoUrl: finalPhotoUrl,
          sealVerifiedAt: now,
          status: "IN_TRANSIT",
        },
      });

      if (claimed.count === 0) {
        throw new HttpError(
          409,
          "Trạng thái đơn hiện tại đã được xác nhận hoặc không thể chụp tem lại.",
        );
      }

      await tx.orderCheckpoint.create({
        data: {
          orderId: targetOrder.id,
          stage: "STUDENT_PICKUP",
          actorId: user.id,
          actorRole: isAdminBackupOperator ? "ADMIN" : "STUDENT",
          photoUrl: finalPhotoUrl,
          conditionStatus: "INTACT",
          note: `Mốc 2: ${isAdminBackupOperator ? "Đối tác Dự phòng" : "Sinh viên"} xác nhận hộp cứng & tem ${targetOrder.sealCode} nguyên vẹn 100% tại tủ đi.`,
        },
      });

      return tx.order.findUniqueOrThrow({
        where: { id: params.id },
        include: { pickupLocker: true, dropoffLocker: true },
      });
    });

    return NextResponse.json({
      order: studentOrder(updated),
      message:
        "Đã lưu ảnh tem niêm phong VOID nguyên vẹn (Mốc 2)! Gói bảo vệ miễn trừ cho sinh viên đã kích hoạt 100%.",
    });
  } catch (err) {
    if (err instanceof StateTransitionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/student/orders/[id]/verify-seal error:", err);
    return NextResponse.json({ error: "Lỗi xác nhận tem niêm phong" }, { status: 500 });
  }
}
