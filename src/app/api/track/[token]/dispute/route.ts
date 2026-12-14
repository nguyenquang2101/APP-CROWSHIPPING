export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { HttpError } from "@/lib/http-error";
import { sendNotification, notifyAdmins } from "@/lib/notify";
import {
  assertOrderTransition,
  isValidEvidencePhotoUrl,
  StateTransitionError,
} from "@/lib/order-state-machine";

export const dynamic = "force-dynamic";

const disputeSchema = z.object({
  issueType: z.enum(["WET_BOX", "DAMAGED_SEAL", "INNER_DAMAGE"]),
  photoUrl: z
    .string()
    .trim()
    .min(1, "Vui lòng tải lên Ảnh/Video Mốc 4 để tạo hồ sơ phân xử tranh chấp"),
  description: z
    .string()
    .trim()
    .min(5, "Vui lòng mô tả cụ thể tình trạng hư hại (tối thiểu 5 ký tự)")
    .max(400),
});

export async function POST(request: Request, { params }: { params: { token: string } }) {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = disputeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Thông tin khiếu nại không hợp lệ" },
        { status: 400 },
      );
    }

    const { issueType, photoUrl, description } = parsed.data;
    if (!isValidEvidencePhotoUrl(photoUrl)) {
      return NextResponse.json(
        { error: "Đường dẫn ảnh bằng chứng Mốc 4 không hợp lệ" },
        { status: 400 },
      );
    }

    const raw = params.token.trim();

    // STRICT AuthZ: Only secret recipientPickupToken may open a dispute (NEVER public trackingCode!)
    const order = await prisma.order.findFirst({
      where: {
        OR: [{ recipientPickupToken: raw }, { recipientPickupToken: raw.toLowerCase() }],
      },
      include: { dropoffLocker: true },
    });

    if (!order) {
      const publicHit = await prisma.order.findUnique({
        where: { trackingCode: raw.toUpperCase() },
        select: { id: true },
      });
      if (publicHit) {
        return NextResponse.json(
          {
            error:
              "Không thể mở khiếu nại bằng mã vận đơn công khai. Vui lòng xác thực 4 số cuối SĐT nhận hàng hoặc mở đúng liên kết bảo mật.",
          },
          { status: 403 },
        );
      }
      return NextResponse.json({ error: "Không tìm thấy vận đơn" }, { status: 404 });
    }

    if (order.buyerConfirmedAt) {
      return NextResponse.json(
        { error: "Đơn hàng này đã được bạn xác nhận nguyên vẹn trước đó." },
        { status: 409 },
      );
    }

    if (order.claimDeadlineAt && order.claimDeadlineAt.getTime() < Date.now()) {
      return NextResponse.json(
        { error: "Đã quá thời hạn 24 giờ khiếu nại sau khi mở tủ nhận hàng." },
        { status: 400 },
      );
    }

    // STRICT: Only COMPLETED orders (parcel already collected from locker) can file Mốc 4 dispute.
    // Blocking DROPPED_OFF_DEST ensures the parcel can NEVER be trapped inside a locked compartment.
    if (order.status !== "COMPLETED") {
      return NextResponse.json(
        {
          error:
            order.status === "DROPPED_OFF_DEST"
              ? "Vui lòng mở ngăn tủ nhận kiện hàng trước khi gửi khiếu nại Mốc 4 (để tránh khóa cứng hàng trong tủ)."
              : "Đơn hàng hiện chưa hoàn tất nhận tủ hoặc đã có hồ sơ tranh chấp đang mở.",
        },
        { status: 409 },
      );
    }

    assertOrderTransition(order.status, "INCIDENT", "RECEIVER_DISPUTE");

    const conditionStatus =
      issueType === "DAMAGED_SEAL" ? "SEAL_BROKEN" : issueType === "WET_BOX" ? "WET" : "DAMAGED";

    const issueLabel =
      issueType === "DAMAGED_SEAL"
        ? "Rách tem VOID"
        : issueType === "WET_BOX"
          ? "Vỏ móp / Ướt nước"
          : "Vỡ đồ bên trong";

    const created = await prisma.$transaction(async (tx) => {
      // CRITICAL P0-04 FIX: If student payout was ALREADY RELEASED (e.g. Gold instant payout or matured 2h),
      // transition payoutStatus to "RELEASED_DISPUTED" (NEVER overwrite to "FROZEN"!) so Admin acquittal
      // will NEVER double-credit rewardVnd a second time!
      const current = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        select: { payoutStatus: true },
      });
      const nextPayoutStatus = current.payoutStatus === "RELEASED" ? "RELEASED_DISPUTED" : "FROZEN";

      const updated = await tx.order.updateMany({
        where: {
          id: order.id,
          status: "COMPLETED",
          buyerConfirmedAt: null,
          payoutStatus: current.payoutStatus,
          OR: [{ claimDeadlineAt: null }, { claimDeadlineAt: { gte: new Date() } }],
        },
        data: {
          status: "INCIDENT",
          payoutStatus: nextPayoutStatus,
        },
      });
      if (updated.count === 0) {
        throw new HttpError(409, "Hồ sơ tranh chấp cho đơn này đã được mở trước đó.");
      }

      if (order.isRelay) {
        await tx.orderLeg.updateMany({
          where: { orderId: order.id, payoutStatus: "RELEASED" },
          data: { payoutStatus: "RELEASED_DISPUTED" },
        });
        await tx.orderLeg.updateMany({
          where: { orderId: order.id, payoutStatus: "PENDING_HOLD" },
          data: { payoutStatus: "FROZEN" },
        });
      }

      await tx.orderCheckpoint.create({
        data: {
          orderId: order.id,
          stage: "RECEIVER_CLAIM",
          actorId: null,
          actorRole: "RECIPIENT",
          photoUrl,
          conditionStatus,
          note: `Mốc 4 (${issueLabel}): ${description}`,
        },
      });

      const incident = await tx.incidentReport.create({
        data: {
          orderId: order.id,
          reporterId: null,
          reporterName: `${order.recipientName} (Khách nhận)`,
          type: issueType,
          description: `[Khách báo ${issueLabel}] ${description}`,
          sealIntact: issueType !== "DAMAGED_SEAL",
          insuranceCovered: true,
          damagePercent: issueType === "DAMAGED_SEAL" ? 100 : 30,
          status: "OPEN",
          resolutionNote:
            nextPayoutStatus === "RELEASED_DISPUTED"
              ? "Thù lao đã giải ngân trước đó (RELEASED_DISPUTED) — Đã mở hồ sơ đối chiếu 4 Mốc Ảnh."
              : "Đã đóng băng tạm thời giải ngân (FROZEN) và đẩy 4 Mốc Ảnh sang Trung tâm Phân xử Admin.",
        },
      });

      await tx.lockerAuditLog.create({
        data: {
          lockerId: order.dropoffLockerId,
          slotCode: order.dropoffSlotCode || "S01",
          orderId: order.id,
          actorId: null,
          actorRole: "RECIPIENT",
          action: "RECIPIENT_PICKUP",
          note: `Mốc 4: Khách ${order.recipientName} gửi khiếu nại (${issueLabel}) & đính kèm ảnh bằng chứng`,
        },
      });

      return incident;
    });

    await Promise.all([
      notifyAdmins({
        orderId: order.id,
        type: "INCIDENT_UPDATE",
        title: `Tranh chấp mới Mốc 4 · Đơn ${order.trackingCode} (${issueLabel})`,
        message: `Khách ${order.recipientName} đã tải Ảnh Mốc 4 báo "${issueLabel}". Hồ sơ đã chuyển vào Trung tâm Phân xử 4 Mốc Ảnh.`,
      }),
      sendNotification({
        userId: order.merchantId,
        orderId: order.id,
        type: "INCIDENT_UPDATE",
        title: `Khách gửi khiếu nại Mốc 4 · ${order.trackingCode}`,
        message: `Khách ${order.recipientName} báo "${issueLabel}" kèm ảnh Mốc 4. Admin đang đối chiếu 4 mốc ảnh để phân xử minh bạch.`,
      }),
      order.studentId
        ? sendNotification({
            userId: order.studentId,
            orderId: order.id,
            type: "INCIDENT_UPDATE",
            title: `Đối soát tranh chấp Mốc 4 · Đơn ${order.trackingCode}`,
            message: `Khách báo "${issueLabel}". Hệ thống đang đối chiếu Ảnh Mốc 1–2–3–4 (nếu tem VOID nguyên vẹn ở Mốc 3, bạn sẽ được bảo vệ miễn trừ).`,
          })
        : Promise.resolve(),
    ]);

    return NextResponse.json(
      {
        incident: created,
        message:
          "Đã tiếp nhận Ảnh Mốc 4! Hồ sơ đã chuyển sang Trung tâm Phân xử 4 Mốc Ảnh của Admin.",
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof StateTransitionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/track/[token]/dispute error:", err);
    return NextResponse.json({ error: "Không thể gửi yêu cầu khiếu nại Mốc 4" }, { status: 500 });
  }
}
