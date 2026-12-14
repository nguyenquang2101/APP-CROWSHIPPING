export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { HttpError } from "@/lib/http-error";
import { computeOrderPricing } from "@/lib/pricing";
import {
  extractPhoneLast4,
  generateSecureTrackToken,
  generateUniqueTrackingCode,
  shouldReservePhysicalSlot,
} from "@/lib/escrow";
import { sendNotification } from "@/lib/notify";
import { dispatchMerchantWebhook } from "@/lib/merchant-webhook";

export const dynamic = "force-dynamic";

const returnSchema = z.object({
  returnLockerId: z.string().min(1, "Vui lòng chọn trạm Smart Locker gửi trả gần nhất"),
  returnReason: z
    .string()
    .trim()
    .min(5, "Vui lòng nhập lý do đổi/trả hàng (tối thiểu 5 ký tự)")
    .max(240),
});

function randomSixDigits(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export async function POST(request: Request, { params }: { params: { token: string } }) {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = returnSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Thông tin đổi/trả hàng không hợp lệ" },
        { status: 400 },
      );
    }

    const raw = params.token.trim();

    // STRICT AuthZ: Only secret recipientPickupToken may initiate a return order (NEVER public trackingCode!)
    const parentOrder = await prisma.order.findFirst({
      where: {
        OR: [{ recipientPickupToken: raw }, { recipientPickupToken: raw.toLowerCase() }],
      },
      include: {
        pickupLocker: true,
        dropoffLocker: true,
        merchant: { select: { id: true, shopName: true, fullName: true, phoneMasked: true } },
      },
    });

    if (!parentOrder) {
      const publicHit = await prisma.order.findUnique({
        where: { trackingCode: raw.toUpperCase() },
        select: { id: true },
      });
      if (publicHit) {
        return NextResponse.json(
          {
            error:
              "Không thể tạo đơn hoàn trả bằng mã vận đơn công khai. Vui lòng nhập 4 số cuối SĐT nhận hàng hoặc mở đúng liên kết bảo mật.",
          },
          { status: 403 },
        );
      }
      return NextResponse.json({ error: "Không tìm thấy vận đơn gốc" }, { status: 404 });
    }

    if (parentOrder.status !== "COMPLETED") {
      return NextResponse.json(
        { error: "Chỉ hỗ trợ tạo yêu cầu đổi/trả hàng sau khi đơn đã hoàn tất nhận hàng." },
        { status: 400 },
      );
    }

    if (parentOrder.isReturn) {
      return NextResponse.json(
        { error: "Đây đã là đơn hoàn trả, không thể tạo hoàn trả lồng nhau." },
        { status: 400 },
      );
    }

    const returnPickupLocker = await prisma.smartLocker.findUnique({
      where: { id: parsed.data.returnLockerId },
    });
    if (!returnPickupLocker || returnPickupLocker.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "Trạm Smart Locker gửi trả không tồn tại hoặc đang bảo trì" },
        { status: 400 },
      );
    }

    let returnDestLocker = parentOrder.pickupLocker;
    if (returnDestLocker.id === returnPickupLocker.id) {
      const fallback = await prisma.smartLocker.findFirst({
        where: { status: "ACTIVE", id: { not: returnPickupLocker.id } },
      });
      if (fallback) returnDestLocker = fallback;
    }

    const transitMode: "METRO" | "BUS" =
      returnPickupLocker.lineCode === returnDestLocker.lineCode &&
      (returnPickupLocker.lineCode === "2A" || returnPickupLocker.lineCode === "3")
        ? "METRO"
        : "BUS";
    const stationCount =
      transitMode === "METRO"
        ? Math.max(
            1,
            Math.abs((returnDestLocker.stationOrder ?? 1) - (returnPickupLocker.stationOrder ?? 1)),
          )
        : 5;

    // Unified canonical pricing engine covering BOTH pickup + dropoff locker fees
    const pricing = computeOrderPricing({
      transitMode,
      stationCount,
      weightKg: parentOrder.weightKg,
      peakLevel: "OFF_PEAK",
      serviceTier: "SAVER_BATCH",
      isRelay: false,
      declaredValueVnd: parentOrder.declaredValueVnd,
      protectionTier: parentOrder.protectionTier === "PLUS" ? "PLUS" : "BASIC",
      pickupLockerFeeVnd: returnPickupLocker.slotFeeVnd ?? 0,
      dropoffLockerFeeVnd: returnDestLocker.slotFeeVnd ?? 0,
    });

    const neededSize = parentOrder.lengthCm > 25 || parentOrder.heightCm > 10 ? "M" : "S";
    const reservesPhysicalSlot = shouldReservePhysicalSlot(returnPickupLocker.integrationMode);

    const returnOrder = await prisma.$transaction(async (tx) => {
      if (
        !(await tx.order.count({
          where: {
            id: parentOrder.id,
            status: "COMPLETED",
            isReturn: false,
            isZeroCod: true,
            weightKg: { gt: 0, lte: 2 },
          },
        }))
      )
        throw new HttpError(409, "Đơn không còn đủ điều kiện hoàn trả.");
      // 1. Atomic duplicate return guard INSIDE transaction (eliminates TOCTOU race!)
      const existingReturn = await tx.order.findFirst({
        where: { parentOrderId: parentOrder.id },
        select: { id: true, trackingCode: true },
      });
      if (existingReturn) {
        throw new HttpError(
          409,
          `Đơn này đã có yêu cầu hoàn trả (${existingReturn.trackingCode}).`,
        );
      }

      // 2. Fund the return shipment from Merchant's Zero-COD escrow wallet atomically (ZERO unpaid money printing!)
      const debited = await tx.user.updateMany({
        where: {
          id: parentOrder.merchantId,
          walletBalance: { gte: pricing.merchantFeeVnd },
        },
        data: {
          walletBalance: { decrement: pricing.merchantFeeVnd },
          escrowBalance: { increment: pricing.merchantFeeVnd },
        },
      });
      if (debited.count === 0) {
        throw new HttpError(
          402,
          `Số dư ví Cửa hàng hiện chưa đủ cước hoàn trả (${pricing.merchantFeeVnd.toLocaleString("vi-VN")}đ). Vui lòng liên hệ Cửa hàng nạp ví để kích hoạt đổi/trả.`,
        );
      }

      // 3. Reserve physical LockerSlot ONLY for PARTNER_API lockers (no slot leak on PUDO/BYOL)
      let freeSlotId: string | null = null;
      let freeSlotSize = neededSize;
      let pickupSlotCode =
        returnPickupLocker.integrationMode === "PUDO_COUNTER" ? "QUAY-01" : "BYOL-RETURN";

      if (reservesPhysicalSlot) {
        const freeSlot =
          (await tx.lockerSlot.findFirst({
            where: { lockerId: returnPickupLocker.id, size: neededSize, status: "AVAILABLE" },
            orderBy: { slotCode: "asc" },
          })) ??
          (await tx.lockerSlot.findFirst({
            where: { lockerId: returnPickupLocker.id, size: "M", status: "AVAILABLE" },
            orderBy: { slotCode: "asc" },
          }));

        if (!freeSlot) {
          throw new HttpError(
            409,
            `Trạm ${returnPickupLocker.shortName} tạm hết ngăn trống, vui lòng chọn trạm gần nhất khác.`,
          );
        }
        freeSlotId = freeSlot.id;
        freeSlotSize = freeSlot.size;
        pickupSlotCode = freeSlot.slotCode;
      }

      const trackingCode = await generateUniqueTrackingCode(tx, "UW-RT");
      const suffix = trackingCode.split("-").pop() || randomSixDigits();

      const created = await tx.order.create({
        data: {
          trackingCode,
          merchantId: parentOrder.merchantId,
          pickupLockerId: returnPickupLocker.id,
          dropoffLockerId: returnDestLocker.id,
          pickupSlotCode,
          isReturn: true,
          parentOrderId: parentOrder.id,
          returnReason: parsed.data.returnReason,
          serviceTier: "SAVER_BATCH",
          lockerFeeVnd: pricing.lockerFeeVnd,
          platformFeeVnd: pricing.platformFeeVnd,
          protectionTier: parentOrder.protectionTier,
          protectionFeeVnd: pricing.protectionFeeVnd,
          transitMode,
          recommendedLine:
            transitMode === "METRO"
              ? `Hoàn trả chiều về · Metro ${returnPickupLocker.lineCode} (${returnPickupLocker.shortName} → ${returnDestLocker.shortName})`
              : `Hoàn trả chiều về · Buýt (${returnPickupLocker.shortName} → ${returnDestLocker.shortName})`,
          stationCount,
          itemTitle: `[Hoàn trả] ${parentOrder.itemTitle}`,
          itemCategory: parentOrder.itemCategory,
          weightKg: parentOrder.weightKg,
          lengthCm: parentOrder.lengthCm,
          widthCm: parentOrder.widthCm,
          heightCm: parentOrder.heightCm,
          sizeCm: parentOrder.sizeCm,
          declaredValueVnd: parentOrder.declaredValueVnd,
          merchantFeeVnd: pricing.merchantFeeVnd,
          motorbikeCompareVnd: pricing.motorbikeCompareVnd,
          rewardVnd: pricing.rewardVnd,
          isZeroCod: true,
          isInsured: true,
          insurancePolicyNo: `INS-RT-2026-${suffix}`,
          prohibitedChecked: true,
          extraTimeMin: 5,
          peakLevel: "OFF_PEAK",
          crowdLevel: 2,
          co2SavedKg: pricing.co2SavedKg,
          sealCode: `VOID-${trackingCode}`,
          currentLat: returnPickupLocker.lat,
          currentLng: returnPickupLocker.lng,
          currentLocationLabel: `Chờ SV lấy hàng hoàn trả · ${returnPickupLocker.shortName}`,
          qrPickupCode: `PICK-${trackingCode}`,
          otpPickup: randomSixDigits(),
          qrDropoffCode: `DROP-${trackingCode}`,
          otpDropoff: randomSixDigits(),
          recipientName: parentOrder.merchant.shopName || parentOrder.merchant.fullName,
          recipientPhoneMasked: parentOrder.merchant.phoneMasked,
          recipientPhoneLast4: extractPhoneLast4(parentOrder.merchant.phoneMasked),
          recipientOtp: randomSixDigits(),
          recipientPickupToken: generateSecureTrackToken(),
          status: "DEPOSITED_ORIGIN",
          depositedAt: new Date(),
        },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
        },
      });

      if (reservesPhysicalSlot && freeSlotId) {
        const slotClaim = await tx.lockerSlot.updateMany({
          where: { id: freeSlotId, status: "AVAILABLE" },
          data: { status: "OCCUPIED", currentOrderId: created.id, lastOpenedAt: new Date() },
        });
        if (slotClaim.count === 0) {
          throw new HttpError(409, "Ngăn tủ vừa có người sử dụng, vui lòng thử lại.");
        }

        const held = await tx.smartLocker.updateMany({
          where: {
            id: returnPickupLocker.id,
            status: "ACTIVE",
            availableSlots: { gte: 1 },
            ...(freeSlotSize === "S"
              ? { smallSlotsAvail: { gt: 0 } }
              : { mediumSlotsAvail: { gt: 0 } }),
          },
          data: {
            availableSlots: { decrement: 1 },
            ...(freeSlotSize === "S"
              ? { smallSlotsAvail: { decrement: 1 } }
              : { mediumSlotsAvail: { decrement: 1 } }),
          },
        });
        if (!held.count) throw new HttpError(409, "Điểm gửi hoàn đã hết chỗ.");
      }

      await tx.walletTransaction.create({
        data: {
          userId: parentOrder.merchantId,
          orderId: created.id,
          type: "MERCHANT_ESCROW",
          status: "COMPLETED",
          amountVnd: -pricing.merchantFeeVnd,
          description: `Tạm giữ cước đơn hoàn trả ${trackingCode} (từ đơn gốc ${parentOrder.trackingCode})`,
        },
      });

      await tx.lockerAuditLog.create({
        data: {
          lockerId: returnPickupLocker.id,
          slotCode: pickupSlotCode,
          orderId: created.id,
          actorId: null,
          actorRole: "RECIPIENT",
          action: "RETURN_CREATED",
          note: `Khách ${parentOrder.recipientName} tạo đơn hoàn trả ${trackingCode} (từ ${parentOrder.trackingCode}) tại ${returnPickupLocker.shortName}`,
        },
      });

      await tx.orderTrackingEvent.create({
        data: {
          orderId: created.id,
          eventCode: "DEPOSITED_AT_ORIGIN",
          title: "Khách đã nạp đơn hoàn trả chiều về",
          description: `Lý do: ${parsed.data.returnReason}. Đã trích tạm giữ ${pricing.merchantFeeVnd.toLocaleString("vi-VN")}đ từ ví Shop.`,
          locationName: returnPickupLocker.name,
          slotNumber: pickupSlotCode,
          lat: returnPickupLocker.lat,
          lng: returnPickupLocker.lng,
          actorRole: "RECEIVER",
          actorName: parentOrder.recipientName,
        },
      });

      return created;
    });

    await sendNotification({
      userId: parentOrder.merchantId,
      orderId: returnOrder.id,
      type: "SYSTEM",
      title: `Có đơn đổi/trả hàng mới · ${returnOrder.trackingCode}`,
      message: `Khách ${parentOrder.recipientName} đã nạp kiện hoàn trả tại ${returnPickupLocker.shortName} (ngăn ${returnOrder.pickupSlotCode}) gửi về ${returnDestLocker.shortName}. Cước tạm giữ: ${pricing.merchantFeeVnd.toLocaleString("vi-VN")}đ. Lý do: ${parsed.data.returnReason}`,
    });

    void dispatchMerchantWebhook({
      merchantId: parentOrder.merchantId,
      orderId: returnOrder.id,
      event: "order.return_created",
      data: {
        returnTrackingCode: returnOrder.trackingCode,
        parentTrackingCode: parentOrder.trackingCode,
        pickupLocker: returnPickupLocker.code,
        dropoffLocker: returnDestLocker.code,
        merchantFeeVnd: returnOrder.merchantFeeVnd,
        reason: parsed.data.returnReason,
      },
    });

    return NextResponse.json(
      {
        returnOrder,
        message: `Đã tạo đơn hoàn trả ${returnOrder.trackingCode} tại ${returnPickupLocker.shortName} (Ngăn ${returnOrder.pickupSlotCode}) và đẩy lên bảng tin cho sinh viên chiều về!`,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/track/[token]/return error:", err);
    return NextResponse.json({ error: "Không thể tạo yêu cầu đổi/trả hàng" }, { status: 500 });
  }
}
