import { HttpError } from "@/lib/http-error";
import {
  assertOrderTransition,
  StateTransitionError,
  isValidEvidencePhotoUrl,
} from "@/lib/order-state-machine";
export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { notifyAdmins } from "@/lib/notify";

const incidentSchema = z.object({
  orderId: z.string().min(1),
  type: z.enum([
    "LOCKER_FAULT",
    "DAMAGED_SEAL",
    "INNER_DAMAGE",
    "WET_BOX",
    "REJECTED_AT_PICKUP",
    "PARCEL_LOST",
    "PROHIBITED_SUSPECT",
    "WEATHER_EMERGENCY",
    "DELAY_TRANSIT",
  ]),
  description: z.string().min(5, "Vui lòng mô tả ngắn gọn sự cố để đội bảo vệ hỗ trợ"),
  sealIntact: z.boolean().default(true),
  photoUrl: z.string().trim().optional().nullable(),
  conditionStatus: z.enum(["INTACT", "MINOR_DENT", "DAMAGED", "SEAL_BROKEN", "WET"]).optional(),
});

export async function POST(request: Request) {
  const { user, error } = await requireRole(["STUDENT", "MERCHANT", "ADMIN"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = incidentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Thông tin sự cố không hợp lệ" },
        { status: 400 },
      );
    }

    const order = await prisma.order.findUnique({
      where: { id: parsed.data.orderId },
      include: { legs: { select: { studentId: true } } },
    });
    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }

    const isLegStudent = order.legs.some((l) => l.studentId === user.id);

    // Strict resource ownership check: only order's merchant, assigned student (including Relay Leg 2), or Admin may file incident
    if (
      user.role !== "ADMIN" &&
      order.merchantId !== user.id &&
      order.studentId !== user.id &&
      !isLegStudent
    ) {
      return NextResponse.json(
        { error: "Bạn không có quyền báo cáo sự cố cho đơn hàng không thuộc tài khoản của mình." },
        { status: 403 },
      );
    }

    const report = await prisma.$transaction(async (tx) => {
      if (parsed.data.photoUrl && !isValidEvidencePhotoUrl(parsed.data.photoUrl))
        throw new HttpError(400, "Ảnh báo cáo không hợp lệ.");
      const current = await tx.order.findUnique({
        where: { id: order.id },
        select: {
          studentId: true,
          status: true,
          payoutStatus: true,
          isRelay: true,
          buyerConfirmedAt: true,
          legs: { select: { studentId: true } },
        },
      });
      const currentLegStudent = current?.legs.some((l) => l.studentId === user.id) ?? false;
      if (!current || (user.role === "STUDENT" && current.studentId !== user.id && !currentLegStudent))
        throw new HttpError(403, "Bạn không còn phụ trách đơn này.");
      if (
        current.buyerConfirmedAt ||
        current.status === "CANCELLED" ||
        current.status === "INCIDENT"
      )
        throw new HttpError(409, "Đơn đã kết thúc hoặc đang được xử lý.");
      // Never let a student or merchant lock out a buyer's OTP once the parcel is already waiting in destination locker
      if (
        current.status === "DROPPED_OFF_DEST" &&
        user.role !== "ADMIN" &&
        parsed.data.type !== "DELAY_TRANSIT"
      ) {
        throw new HttpError(
          409,
          "Kiện hàng đã nằm trong tủ đích chờ khách nhận. Nếu phát sinh sự cố tại tủ đích, vui lòng liên hệ Quản trị viên hỗ trợ mở khóa từ xa.",
        );
      }
      if (
        await tx.incidentReport.count({
          where: {
            orderId: order.id,
            type: parsed.data.type,
            status: { in: ["OPEN", "INVESTIGATING"] },
          },
        })
      )
        throw new HttpError(409, "Sự cố này đang được xử lý.");
      if (parsed.data.type !== "DELAY_TRANSIT") {
        assertOrderTransition(current.status, "INCIDENT");
        const claimed = await tx.order.updateMany({
          where: {
            id: order.id,
            status: current.status,
            payoutStatus: current.payoutStatus,
            buyerConfirmedAt: null,
          },
          data: {
            status: "INCIDENT",
            gpsActive: false,
            payoutStatus: current.payoutStatus === "RELEASED" ? "RELEASED_DISPUTED" : "FROZEN",
          },
        });
        if (!claimed.count) throw new HttpError(409, "Đơn vừa được cập nhật. Hãy thử lại.");
        if (current.isRelay) {
          await tx.orderLeg.updateMany({
            where: { orderId: order.id, payoutStatus: "RELEASED" },
            data: { payoutStatus: "RELEASED_DISPUTED" },
          });
          await tx.orderLeg.updateMany({
            where: { orderId: order.id, payoutStatus: "PENDING_HOLD" },
            data: { payoutStatus: "FROZEN" },
          });
        }
      }
      const created = await tx.incidentReport.create({
        data: {
          orderId: order.id,
          reporterId: user.id,
          reporterName: `${user.fullName} (${user.role})`,
          type: parsed.data.type,
          description: parsed.data.description,
          sealIntact: parsed.data.sealIntact,
          insuranceCovered: parsed.data.sealIntact,
          status: "OPEN",
          resolutionNote: parsed.data.sealIntact
            ? "Hệ thống tự động ghi nhận tem niêm phong VOID nguyên vẹn -> Bảo vệ sinh viên theo chính sách miễn trừ."
            : "Đã chuyển Trung tâm Phân xử đối chiếu 4 mốc ảnh.",
        },
      });

      if (parsed.data.photoUrl) {
        await tx.orderCheckpoint.create({
          data: {
            orderId: order.id,
            stage: user.role === "STUDENT" ? "STUDENT_DROPOFF" : "RECEIVER_CLAIM",
            actorId: user.id,
            actorRole: user.role,
            photoUrl: parsed.data.photoUrl,
            conditionStatus:
              parsed.data.conditionStatus ??
              (parsed.data.type === "WEATHER_EMERGENCY" || parsed.data.type === "WET_BOX"
                ? "WET"
                : parsed.data.sealIntact
                  ? "MINOR_DENT"
                  : "SEAL_BROKEN"),
            note: `Ảnh hiện trường sự cố (${parsed.data.type}): ${parsed.data.description}`,
          },
        });
      }

      return created;
    });

    await notifyAdmins({
      orderId: order.id,
      type: "INCIDENT_UPDATE",
      title: `Sự cố mới · Đơn ${order.trackingCode}`,
      message: `${user.fullName} (${user.role}) vừa gửi báo cáo ${parsed.data.type} cho đơn ${order.trackingCode}. Tem niêm phong: ${parsed.data.sealIntact ? "Nguyên vẹn (Miễn trừ SV)" : "Cần đối chiếu"}.`,
    });

    return NextResponse.json(
      {
        report,
        message: parsed.data.sealIntact
          ? "Đã gửi báo cáo sự cố khẩn cấp! Vì tem niêm phong QR nguyên vẹn, bạn được Bảo hiểm UniWay miễn trừ 100% trách nhiệm bồi thường."
          : "Đã gửi yêu cầu hỗ trợ sự cố tới Trung tâm Điều phối UniWay.",
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof HttpError || err instanceof StateTransitionError)
      return NextResponse.json(
        { error: err.message },
        { status: err instanceof HttpError ? err.status : err.statusCode },
      );
    console.error("POST /api/incidents error:", err);
    return NextResponse.json({ error: "Không thể gửi báo cáo sự cố" }, { status: 500 });
  }
}
