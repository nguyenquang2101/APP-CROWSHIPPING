export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { getLockerAdapter } from "@/lib/lockers/registry";
import { encryptAccessCode } from "@/lib/lockers/vault";
import {
  assertOrderTransition,
  isValidEvidencePhotoUrl,
  StateTransitionError,
} from "@/lib/order-state-machine";

const byolDepositSchema = z.object({
  externalPickupSlot: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập số ngăn tủ đã thuê (VD: B12)")
    .max(24),
  externalPickupCode: z
    .string()
    .trim()
    .min(4, "Vui lòng nhập mã OTP / QR mở tủ đã thuê trên app hãng tủ")
    .max(64),
  checkpointPhotoUrl: z.string().trim().optional(),
});

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await requireRole(["MERCHANT", "ADMIN"]);
    if (auth.error) return auth.error;
    const { user } = auth;

    const body = await request.json().catch(() => null);
    const parsed = byolDepositSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Thông tin mã mở tủ ngoài không hợp lệ" },
        { status: 400 }
      );
    }

    const order = await prisma.order.findUnique({
      where: { id: params.id },
      include: { pickupLocker: true },
    });
    if (!order) {
      return NextResponse.json({ error: "Không tìm thấy đơn hàng" }, { status: 404 });
    }
    if (user.role === "MERCHANT" && order.merchantId !== user.id) {
      return NextResponse.json(
        { error: "Không có quyền cập nhật đơn của cửa hàng khác" },
        { status: 403 }
      );
    }

    // Enforce integrationMode & strict state transition CREATED -> DEPOSITED_ORIGIN
    if (order.pickupLocker.integrationMode !== "PASSTHROUGH_BYOL") {
      return NextResponse.json(
        {
          error:
            "Trạm gửi của đơn này không sử dụng chế độ Thuê tủ chuyển tiếp mã (BYOL). Vui lòng dùng đúng luồng Kiosk hoặc Quầy PUDO.",
        },
        { status: 400 }
      );
    }

    if (order.status !== "CREATED") {
      return NextResponse.json(
        {
          error: `Không thể nhập mã tủ BYOL khi đơn đang ở trạng thái "${order.status}" (chỉ hợp lệ ở trạng thái Mới tạo).`,
        },
        { status: 409 }
      );
    }

    assertOrderTransition(order.status, "DEPOSITED_ORIGIN", "BYOL_DEPOSIT");

    let photoUrl: string | null = null;
    if (parsed.data.checkpointPhotoUrl && isValidEvidencePhotoUrl(parsed.data.checkpointPhotoUrl)) {
      photoUrl = parsed.data.checkpointPhotoUrl.trim();
    } else if (process.env.NODE_ENV !== "production") {
      photoUrl = "/demo/checkpoint-intact.svg";
    }

    if (!photoUrl) {
      return NextResponse.json(
        { error: "Vui lòng tải ảnh chụp Mốc 1 hợp lệ khi xác nhận nạp tủ BYOL." },
        { status: 400 }
      );
    }

    const adapter = getLockerAdapter(
      order.pickupLocker.provider,
      order.pickupLocker.integrationMode
    );
    const reservation = await adapter.reserveSlot({
      stationCode: order.pickupLocker.code,
      orderId: order.id,
      size: order.lengthCm > 25 ? "M" : "S",
      holdMinutes: 120,
      externalSlotInput: parsed.data.externalPickupSlot,
    });
    const issued = await adapter.issueAccessCode({
      reservationId: reservation.reservationId,
      orderId: order.id,
      purpose: "STUDENT_PICKUP",
      externalCodeInput: parsed.data.externalPickupCode,
    });

    const encrypted = encryptAccessCode(issued.accessCode);
    const finalPhotoUrl = photoUrl;

    const updated = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const claim = await tx.order.updateMany({
        where: { id: order.id, status: "CREATED" },
        data: {
          externalPickupSlot: reservation.slotCode,
          externalPickupCode: encrypted,
          pickupSlotCode: reservation.slotCode,
          status: "DEPOSITED_ORIGIN",
          depositedAt: now,
          currentLat: order.pickupLocker.lat,
          currentLng: order.pickupLocker.lng,
          currentLocationLabel: `Đã gửi tủ ${order.pickupLocker.shortName} (Ngăn ${reservation.slotCode})`,
        },
      });

      if (claim.count === 0) {
        throw new HttpError(409, "Đơn hàng này đã được nạp tủ trước đó.");
      }

      if (order.isRelay) {
        await tx.orderLeg.updateMany({
          where: { orderId: order.id, legNumber: 1, status: "WAITING" },
          data: { status: "OPEN", pickupSlotCode: reservation.slotCode },
        });
      }

      await tx.orderCheckpoint.create({
        data: {
          orderId: order.id,
          stage: "MERCHANT_DEPOSIT",
          actorId: user.id,
          actorRole: "MERCHANT",
          photoUrl: finalPhotoUrl,
          conditionStatus: "INTACT",
          note: `Mốc 1 (Thuê tủ chuyển tiếp BYOL): Shop đã nạp ngăn ${reservation.slotCode} tại ${order.pickupLocker.shortName} & mã hóa mã mở tủ.`,
        },
      });
      await tx.lockerAuditLog.create({
        data: {
          lockerId: order.pickupLocker.id,
          slotCode: reservation.slotCode,
          orderId: order.id,
          actorId: user.id,
          actorRole: "MERCHANT",
          action: "DEPOSIT_ORIGIN",
          note: `Shop nhập mã chuyển tiếp BYOL (${order.pickupLocker.provider}) cho ngăn ${reservation.slotCode} đơn ${order.trackingCode}.`,
        },
      });
      await tx.orderTrackingEvent.create({
        data: {
          orderId: order.id,
          eventCode: "DEPOSITED_AT_ORIGIN",
          title: `Shop đã nạp tủ ${order.pickupLocker.shortName} (Chuyển tiếp mã BYOL)`,
          description: `Ngăn ${reservation.slotCode} · Mã mở tủ đã được mã hóa an toàn và chỉ hiện cho Sinh viên nhận đơn.`,
          locationName: order.pickupLocker.name,
          slotNumber: reservation.slotCode,
          lat: order.pickupLocker.lat,
          lng: order.pickupLocker.lng,
          actorRole: "MERCHANT",
          actorName: user.shopName || user.fullName,
        },
      });

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        select: {
          id: true,
          trackingCode: true,
          status: true,
          pickupSlotCode: true,
          externalPickupSlot: true,
          depositedAt: true,
        },
      });
    });

    return NextResponse.json({
      ok: true,
      order: updated,
      externalPickupSlot: reservation.slotCode,
      message: `Đã mã hóa mã mở ngăn ${reservation.slotCode} tại ${order.pickupLocker.shortName} & đẩy đơn lên bảng tin Sinh viên!`,
    });
  } catch (err) {
    if (err instanceof StateTransitionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/merchant/orders/[id]/byol-code error:", err);
    return NextResponse.json({ error: "Lỗi lưu mã tủ chuyển tiếp BYOL" }, { status: 500 });
  }
}
