export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { PARCEL_LIMITS } from "@/lib/hanoi-constants";
import { PROTECTION_LIMITS, computeNextTrustTier, getTrustTierSpec } from "@/lib/protection";
import { sendNotification } from "@/lib/notify";
import { dispatchMerchantWebhook } from "@/lib/merchant-webhook";
import { calculateEtaMinutes, PICKUP_DEADLINE_HOURS } from "@/lib/tracking";
import {
  EMERGENCY_RELEASE_STIPEND_VND,
  maybeCreditMutualReferralBonus,
} from "@/lib/global-playbook";
import {
  assertLegTransition,
  assertOrderTransition,
  isValidEvidencePhotoUrl,
  StateTransitionError,
} from "@/lib/order-state-machine";
import { settleMerchantEscrow, shouldReservePhysicalSlot } from "@/lib/escrow";
import { decryptAccessCode, encryptAccessCode } from "@/lib/lockers/vault";
import {
  getClientIp,
  checkKioskRateLimit,
  recordKioskFailure,
  resetKioskFailures,
} from "@/lib/rate-limit";

const kioskActionSchema = z.object({
  lockerCode: z.string().min(1, "Vui lòng chọn trạm Smart Locker"),
  actionType: z.enum(["DEPOSIT_ORIGIN", "STUDENT_PICKUP", "STUDENT_DROPOFF", "RECIPIENT_PICKUP"]),
  codeInput: z.string().trim().min(4, "Vui lòng quét mã QR hoặc nhập OTP 6 số"),
  checkpointPhotoUrl: z.string().trim().optional(),
  conditionStatus: z
    .enum(["INTACT", "MINOR_DENT", "DAMAGED", "SEAL_BROKEN", "WET", "OVERWEIGHT"])
    .optional()
    .default("INTACT"),
  checkpointNote: z.string().trim().max(240).optional(),
  externalDropoffSlot: z.string().trim().max(32).optional(),
  externalDropoffCode: z.string().trim().max(64).optional(),
});

function isAuthenticatedHardwareKiosk(request: Request): boolean {
  const configured = process.env.KIOSK_API_KEY?.trim();
  const provided = request.headers.get("x-kiosk-key")?.trim();
  if (!configured || !provided) return false;
  const a = Buffer.from(configured);
  const b = Buffer.from(provided);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function resolveEvidencePhoto(raw: string | undefined, allowDevFallback: boolean): string | null {
  if (raw && isValidEvidencePhotoUrl(raw)) {
    return raw.trim();
  }
  if (allowDevFallback && process.env.NODE_ENV !== "production") {
    return "/demo/checkpoint-intact.svg";
  }
  return null;
}

function buildWarmGlow(params: {
  rewardVnd: number;
  co2SavedKg: number;
  newWalletBalance: number;
  totalCo2Saved: number;
  payoutMode?: "INSTANT_GOLD" | "PENDING_HOLD";
  streakBonusVnd?: number;
}) {
  const passOffsetPercent = Math.round(
    (params.rewardVnd / PARCEL_LIMITS.STUDENT_MONTHLY_PASS_VND) * 100,
  );
  const remainingPass = Math.max(
    0,
    PARCEL_LIMITS.STUDENT_MONTHLY_PASS_VND - params.newWalletBalance,
  );
  const ordersLeftForFreePass = remainingPass === 0 ? 0 : Math.ceil(remainingPass / 21000);

  const payoutSuffix =
    params.payoutMode === "PENDING_HOLD"
      ? " Tiền công đang tạm giữ an toàn (chờ khách xác nhận hoặc tự mở khóa sau 2 giờ)."
      : " Hạng Vàng: Đã giải ngân tức thì 100% vào Ví khả dụng!";
  const bonusSuffix =
    params.streakBonusVnd && params.streakBonusVnd > 0
      ? ` Thưởng nóng chuỗi ${PROTECTION_LIMITS.SAFE_STREAK_TARGET} đơn an toàn +${params.streakBonusVnd.toLocaleString("vi-VN")}đ!`
      : "";

  return {
    rewardVnd: params.rewardVnd,
    co2SavedKg: params.co2SavedKg,
    passOffsetPercent,
    newWalletBalance: params.newWalletBalance,
    totalCo2Saved: params.totalCo2Saved,
    ordersLeftForFreePass,
    payoutMode: params.payoutMode ?? "INSTANT_GOLD",
    streakBonusVnd: params.streakBonusVnd ?? 0,
    headline: `Chúc mừng! Chuyến đi học xanh của bạn vừa giảm ~${params.co2SavedKg.toFixed(2)} kg CO₂ và bù đắp ${passOffsetPercent}% tiền vé tháng HSSV (140.000đ).${payoutSuffix}${bonusSuffix}`,
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = kioskActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu Kiosk không hợp lệ" },
        { status: 400 },
      );
    }

    const {
      lockerCode,
      actionType,
      codeInput,
      checkpointPhotoUrl,
      conditionStatus,
      checkpointNote,
      externalDropoffSlot,
      externalDropoffCode,
    } = parsed.data;
    const rawCode = codeInput.trim();
    const normalizedInput = rawCode.toUpperCase();
    const clientIp = getClientIp(request);

    // 1. Rate Limiting Guard: max 5 consecutive failed attempts per (lockerCode, IP) in 10 min
    const limitStatus = checkKioskRateLimit(lockerCode, clientIp);
    if (!limitStatus.allowed) {
      const minutesLeft = Math.max(1, Math.ceil(limitStatus.retryAfterSeconds / 60));
      return NextResponse.json(
        {
          error: `Đã nhập sai mã mở tủ quá 5 lần liên tiếp tại trạm ${lockerCode}. Vui lòng thử lại sau ${minutesLeft} phút hoặc liên hệ điều hành viên mở khóa từ xa.`,
          retryAfterSeconds: limitStatus.retryAfterSeconds,
        },
        {
          status: 429,
          headers: { "Retry-After": String(limitStatus.retryAfterSeconds) },
        },
      );
    }

    // 2. Server-side AuthN & Role Check for merchant/student actions
    const isHardwareKiosk = isAuthenticatedHardwareKiosk(request);
    const currentUser = isHardwareKiosk ? null : await getCurrentUser();

    if (actionType === "DEPOSIT_ORIGIN") {
      if (!isHardwareKiosk) {
        if (!currentUser) {
          return NextResponse.json(
            { error: "Vui lòng đăng nhập tài khoản Nhà bán hàng để xác nhận nạp tủ đi." },
            { status: 401 },
          );
        }
        if (currentUser.role !== "MERCHANT" && currentUser.role !== "ADMIN") {
          return NextResponse.json(
            { error: "Chỉ Nhà bán hàng hoặc Điều hành viên mới được thao tác nạp tủ đi." },
            { status: 403 },
          );
        }
      }
    } else if (actionType === "STUDENT_PICKUP" || actionType === "STUDENT_DROPOFF") {
      if (!isHardwareKiosk) {
        if (!currentUser) {
          return NextResponse.json(
            { error: "Vui lòng đăng nhập tài khoản Sinh viên để thao tác lấy/trả hàng tại tủ." },
            { status: 401 },
          );
        }
        if (currentUser.role !== "STUDENT" && currentUser.role !== "ADMIN") {
          return NextResponse.json(
            {
              error: "Chỉ Sinh viên được giao đơn hoặc Điều hành viên mới được thao tác bước này.",
            },
            { status: 403 },
          );
        }
      }
    }

    const locker = await prisma.smartLocker.findUnique({
      where: { code: lockerCode },
    });

    if (!locker || locker.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "Trạm Smart Locker không hoạt động hoặc chưa khai thác thương mại" },
        { status: 400 },
      );
    }

    // Strict PUDO Counter Guard: prevent bypassing /pudo counter custody & robbing PUDO partner commission
    if (locker.integrationMode === "PUDO_COUNTER") {
      return NextResponse.json(
        {
          error: `Trạm ${locker.shortName} là Quầy Ký gửi Đối tác PUDO — vui lòng bàn giao trực tiếp tại quầy qua Cổng Quầy PUDO (/pudo) để chủ quầy quét mã xác nhận.`,
        },
        { status: 400 },
      );
    }

    const failOtp = (baseMessage: string) => {
      const fail = recordKioskFailure(lockerCode, clientIp);
      if (fail.blocked) {
        return NextResponse.json(
          {
            error: `Nhập sai mã quá 5 lần liên tiếp! Trạm ${lockerCode} tạm khóa xác thực trong 10 phút để chống dò mã.`,
            retryAfterSeconds: fail.retryAfterSeconds,
          },
          {
            status: 429,
            headers: { "Retry-After": String(fail.retryAfterSeconds) },
          },
        );
      }
      return NextResponse.json(
        {
          error: `${baseMessage} (Còn ${fail.remainingAttempts} lần thử trước khi tạm khóa 10 phút).`,
          remainingAttempts: fail.remainingAttempts,
        },
        { status: 404 },
      );
    };

    // ------------------------------------------------------------------------
    // 1. MERCHANT DEPOSIT ORIGIN (CREATED -> DEPOSITED_ORIGIN + opens Leg 1 if Relay)
    // ------------------------------------------------------------------------
    if (actionType === "DEPOSIT_ORIGIN") {
      if (!shouldReservePhysicalSlot(locker.integrationMode)) {
        return NextResponse.json(
          {
            error:
              locker.integrationMode === "PUDO_COUNTER"
                ? "Điểm này là Quầy ký gửi PUDO — vui lòng bàn giao trực tiếp qua màn hình Quầy PUDO."
                : "Điểm này dùng chế độ Thuê tủ đối tác (BYOL) — vui lòng nhập mã tủ ngoài trên Cổng Nhà bán hàng.",
          },
          { status: 400 },
        );
      }

      const safePhotoUrl = resolveEvidencePhoto(checkpointPhotoUrl, true);
      if (!safePhotoUrl) {
        return NextResponse.json(
          { error: "Bắt buộc tải Ảnh Mốc 1 hợp lệ (kiện hàng + tem VOID đặt trong tủ) để nạp tủ." },
          { status: 400 },
        );
      }

      // STRICT: Never accept public trackingCode or sealCode to open/deposit locker
      const candidateOrder = await prisma.order.findFirst({
        where: {
          pickupLockerId: locker.id,
          status: "CREATED",
          OR: [{ qrPickupCode: normalizedInput }, { otpPickup: rawCode }],
        },
      });

      if (!candidateOrder) {
        return failOtp("Mã QR/OTP nạp tủ đi không khớp với đơn chờ tại trạm này");
      }

      if (currentUser?.role === "MERCHANT" && candidateOrder.merchantId !== currentUser.id) {
        return NextResponse.json(
          { error: "Bạn không có quyền nạp tủ cho đơn hàng của cửa hàng khác." },
          { status: 403 },
        );
      }

      assertOrderTransition(candidateOrder.status, "DEPOSITED_ORIGIN", "DEPOSIT_ORIGIN");

      const result = await prisma.$transaction(async (tx) => {
        const orderClaim = await tx.order.updateMany({
          where: { id: candidateOrder.id, status: "CREATED" },
          data: {
            status: "DEPOSITED_ORIGIN",
            depositedAt: new Date(),
            currentLat: locker.lat,
            currentLng: locker.lng,
            currentLocationLabel: `Đã nạp tủ đi · ${locker.shortName} (${locker.code})`,
          },
        });
        if (orderClaim.count === 0) {
          throw new HttpError(409, "Đơn hàng này vừa được nạp vào tủ trước đó.");
        }

        let finalSlotCode = candidateOrder.pickupSlotCode;
        let finalSlotSize = "M";

        if (finalSlotCode) {
          const reservedRow = await tx.lockerSlot.findUnique({
            where: { lockerId_slotCode: { lockerId: locker.id, slotCode: finalSlotCode } },
          });
          if (
            reservedRow &&
            reservedRow.status === "RESERVED" &&
            reservedRow.currentOrderId === candidateOrder.id
          ) {
            const promoted = await tx.lockerSlot.updateMany({
              where: {
                id: reservedRow.id,
                status: "RESERVED",
                currentOrderId: candidateOrder.id,
              },
              data: { status: "OCCUPIED", lastOpenedAt: new Date() },
            });
            if (promoted.count === 0) {
              throw new HttpError(
                409,
                "Ngăn tủ giữ chỗ vừa thay đổi trạng thái, vui lòng thử lại.",
              );
            }
            finalSlotSize = reservedRow.size;
          } else {
            finalSlotCode = null;
          }
        }

        if (!finalSlotCode) {
          const neededSize =
            candidateOrder.lengthCm > 25 || candidateOrder.heightCm > 10 ? "M" : "S";
          const freeSlot =
            (await tx.lockerSlot.findFirst({
              where: { lockerId: locker.id, size: neededSize, status: "AVAILABLE" },
              orderBy: { slotCode: "asc" },
            })) ??
            (await tx.lockerSlot.findFirst({
              where: { lockerId: locker.id, size: "M", status: "AVAILABLE" },
              orderBy: { slotCode: "asc" },
            }));

          if (!freeSlot) {
            throw new HttpError(409, "Ngăn tủ vừa được sử dụng hết, vui lòng thử lại.");
          }

          const claimedSlot = await tx.lockerSlot.updateMany({
            where: { id: freeSlot.id, status: "AVAILABLE" },
            data: {
              status: "OCCUPIED",
              currentOrderId: candidateOrder.id,
              lastOpenedAt: new Date(),
            },
          });
          if (claimedSlot.count === 0) {
            throw new HttpError(409, "Ngăn tủ vừa được sử dụng, vui lòng thử lại.");
          }

          const held = await tx.smartLocker.updateMany({
            where: {
              id: locker.id,
              status: "ACTIVE",
              availableSlots: { gte: 1 },
              ...(freeSlot.size === "S"
                ? { smallSlotsAvail: { gt: 0 } }
                : { mediumSlotsAvail: { gt: 0 } }),
            },
            data: {
              availableSlots: { decrement: 1 },
              ...(freeSlot.size === "S"
                ? { smallSlotsAvail: { decrement: 1 } }
                : { mediumSlotsAvail: { decrement: 1 } }),
            },
          });

          if (!held.count) throw new HttpError(409, "Điểm gửi đã hết chỗ.");
          await tx.order.update({
            where: { id: candidateOrder.id },
            data: { pickupSlotCode: freeSlot.slotCode },
          });

          finalSlotCode = freeSlot.slotCode;
          finalSlotSize = freeSlot.size;
        }

        if (candidateOrder.isRelay) {
          await tx.orderLeg.updateMany({
            where: { orderId: candidateOrder.id, legNumber: 1, status: "WAITING" },
            data: { status: "OPEN", pickupSlotCode: finalSlotCode },
          });
        }

        await tx.orderCheckpoint.create({
          data: {
            orderId: candidateOrder.id,
            stage: "MERCHANT_DEPOSIT",
            actorId: currentUser?.id ?? candidateOrder.merchantId,
            actorRole: currentUser?.role === "ADMIN" ? "ADMIN" : "MERCHANT",
            photoUrl: safePhotoUrl,
            conditionStatus: conditionStatus ?? "INTACT",
            note:
              checkpointNote ||
              `Mốc 1: Shop chụp kiện hàng & tem ${candidateOrder.sealCode} đặt trong ngăn ${finalSlotCode} tại ${locker.shortName}`,
          },
        });

        await tx.lockerAuditLog.create({
          data: {
            lockerId: locker.id,
            slotCode: finalSlotCode,
            orderId: candidateOrder.id,
            actorId: currentUser?.id ?? candidateOrder.merchantId,
            actorRole: currentUser?.role === "ADMIN" ? "ADMIN" : "MERCHANT",
            action: "DEPOSIT_ORIGIN",
            note: `Mốc 1: Nhà bán hàng nạp đơn ${candidateOrder.trackingCode}${candidateOrder.isRelay ? " (Tiếp sức 2 chặng)" : ""} vào ngăn ${finalSlotCode} tại ${locker.shortName}`,
          },
        });

        await tx.orderTrackingEvent.create({
          data: {
            orderId: candidateOrder.id,
            eventCode: "DEPOSITED_AT_ORIGIN",
            title: "Shop đã nạp kiện hàng vào Smart Locker đi",
            description: `Đã chốt ngăn ${finalSlotCode} (cỡ ${finalSlotSize}) và khóa ảnh Mốc 1 tem ${candidateOrder.sealCode}.`,
            locationName: locker.name,
            slotNumber: finalSlotCode,
            lat: locker.lat,
            lng: locker.lng,
            actorRole: "MERCHANT",
            actorName: "Nhà bán hàng",
          },
        });

        return { slotCode: finalSlotCode, slotSize: finalSlotSize };
      });

      resetKioskFailures(lockerCode, clientIp);

      return NextResponse.json({
        ok: true,
        openedSlotCode: result.slotCode,
        slotSize: result.slotSize,
        orderTrackingCode: candidateOrder.trackingCode,
        newStatus: "DEPOSITED_ORIGIN",
        message: candidateOrder.isRelay
          ? `Ngăn tủ ${result.slotCode} đã chốt khóa! Chặng 1 đơn Tiếp sức ${candidateOrder.trackingCode} đã lên Bảng tin ghép chuyến Sinh viên.`
          : `Ngăn tủ ${result.slotCode} (cỡ ${result.slotSize}) đã bật mở và chốt khóa sau khi Shop nạp hàng! Đơn ${candidateOrder.trackingCode} đã lên Bảng tin ghép chuyến Sinh viên.`,
      });
    }

    // ------------------------------------------------------------------------
    // 2. STUDENT PICKUP (Single-hop OR Relay Leg 1 / Leg 2)
    // ------------------------------------------------------------------------
    if (actionType === "STUDENT_PICKUP") {
      // 2A. Check Multi-hop Relay Leg first (STRICT: QR or OTP only, or decrypted BYOL code on BYOL stations)
      let candidateLeg = await prisma.orderLeg.findFirst({
        where: {
          originLockerId: locker.id,
          status: "MATCHED",
          OR: [{ qrPickupCode: normalizedInput }, { otpPickup: rawCode }],
        },
        include: {
          order: true,
          originLocker: true,
          destLocker: true,
          student: { select: { fullName: true } },
        },
      });

      if (!candidateLeg && locker.integrationMode === "PASSTHROUGH_BYOL") {
        const byolLegs = await prisma.orderLeg.findMany({
          where: {
            originLockerId: locker.id,
            status: "MATCHED",
            order: { externalPickupCode: { not: null } },
          },
          include: {
            order: true,
            originLocker: true,
            destLocker: true,
            student: { select: { fullName: true } },
          },
          take: 50,
        });
        candidateLeg =
          byolLegs.find((l) => {
            const plain = decryptAccessCode(l.order.externalPickupCode);
            return plain && plain.trim().toUpperCase() === normalizedInput;
          }) ?? null;
      }

      if (candidateLeg) {
        if (currentUser?.role === "STUDENT" && candidateLeg.studentId !== currentUser.id) {
          return NextResponse.json(
            { error: "Chặng tiếp sức này thuộc về sinh viên khác." },
            { status: 403 },
          );
        }

        assertLegTransition(candidateLeg.status, "PICKED_UP", "STUDENT_PICKUP_LEG");

        const legResult = await prisma.$transaction(async (tx) => {
          const now = new Date();
          const claimed = await tx.orderLeg.updateMany({
            where: {
              id: candidateLeg.id,
              studentId: candidateLeg.studentId,
              status: "MATCHED",
              order: { status: candidateLeg.legNumber === 1 ? "MATCHED" : "IN_TRANSIT" },
            },
            data: { status: "PICKED_UP", pickedUpAt: now },
          });
          if (claimed.count === 0) {
            throw new HttpError(409, "Kiện hàng chặng này vừa được lấy khỏi tủ trước đó.");
          }

          const remainingStops =
            candidateLeg.originLocker.stationOrder != null &&
            candidateLeg.destLocker.stationOrder != null &&
            candidateLeg.originLocker.lineCode === candidateLeg.destLocker.lineCode
              ? Math.max(
                  1,
                  Math.abs(
                    candidateLeg.destLocker.stationOrder - candidateLeg.originLocker.stationOrder,
                  ),
                )
              : 3;
          const etaMinutes = calculateEtaMinutes({
            transitMode: candidateLeg.transitMode,
            remainingStops,
          });

          await tx.order.update({
            where: { id: candidateLeg.orderId },
            data: {
              status: candidateLeg.legNumber === 1 ? "PICKED_UP" : "IN_TRANSIT",
              pickedUpAt: candidateLeg.order.pickedUpAt ?? now,
              currentLat: locker.lat,
              currentLng: locker.lng,
              currentLocationLabel: `SV Chặng ${candidateLeg.legNumber}/2 rời ${locker.shortName} (${locker.code})`,
              estimatedArrivalAt: new Date(now.getTime() + etaMinutes * 60 * 1000),
            },
          });

          const occupiedSlot = await tx.lockerSlot.findFirst({
            where: {
              lockerId: locker.id,
              OR: [
                ...(candidateLeg.pickupSlotCode ? [{ slotCode: candidateLeg.pickupSlotCode }] : []),
                { currentOrderId: candidateLeg.orderId },
              ],
            },
          });

          if (occupiedSlot) {
            const released = await tx.lockerSlot.updateMany({
              where: { id: occupiedSlot.id, status: "OCCUPIED" },
              data: { status: "AVAILABLE", currentOrderId: null, lastOpenedAt: new Date() },
            });
            if (released.count > 0) {
              await tx.smartLocker.update({
                where: { id: locker.id },
                data: {
                  availableSlots: { increment: 1 },
                  ...(occupiedSlot.size === "S"
                    ? { smallSlotsAvail: { increment: 1 } }
                    : { mediumSlotsAvail: { increment: 1 } }),
                },
              });
            }
          }

          const slotCode = occupiedSlot?.slotCode ?? candidateLeg.pickupSlotCode ?? "M01";
          await tx.lockerAuditLog.create({
            data: {
              lockerId: locker.id,
              slotCode,
              orderId: candidateLeg.orderId,
              actorId: currentUser?.id ?? candidateLeg.studentId,
              actorRole: currentUser?.role === "ADMIN" ? "ADMIN" : "STUDENT",
              action: "STUDENT_PICKUP",
              note: `Sinh viên Chặng ${candidateLeg.legNumber}/2 mở ngăn ${slotCode} tại ${locker.shortName} lấy đơn ${candidateLeg.order.trackingCode}`,
            },
          });

          await tx.orderTrackingEvent.create({
            data: {
              orderId: candidateLeg.orderId,
              eventCode: "PICKED_UP_ORIGIN",
              title: `Sinh viên Chặng ${candidateLeg.legNumber}/2 đã lấy kiện khỏi tủ`,
              description: `Đã mở ngăn ${slotCode} tại ${locker.shortName}, bắt đầu di chuyển tới ${candidateLeg.destLocker.shortName}.`,
              locationName: locker.name,
              slotNumber: slotCode,
              lat: locker.lat,
              lng: locker.lng,
              actorRole: "STUDENT",
              actorName: candidateLeg.student?.fullName ?? "Sinh viên UniWay",
            },
          });

          return { slotCode, slotSize: occupiedSlot?.size ?? "M" };
        });

        resetKioskFailures(lockerCode, clientIp);

        void dispatchMerchantWebhook({
          merchantId: candidateLeg.order.merchantId,
          orderId: candidateLeg.orderId,
          event: "order.picked_up",
          data: {
            trackingCode: candidateLeg.order.trackingCode,
            legNumber: candidateLeg.legNumber,
            lockerCode: locker.code,
            slotCode: legResult.slotCode,
          },
        });

        return NextResponse.json({
          ok: true,
          openedSlotCode: legResult.slotCode,
          slotSize: legResult.slotSize,
          orderTrackingCode: candidateLeg.order.trackingCode,
          newStatus: "PICKED_UP",
          message: `Ngăn tủ ${legResult.slotCode} đã mở! Sinh viên Chặng ${candidateLeg.legNumber}/2 đã nhận kiện ${candidateLeg.order.trackingCode}. Hãy hoàn tất Bước 2 (chụp ảnh tem niêm phong) trước khi di chuyển.`,
        });
      }

      // 2B. Standard Single-hop Order (STRICT: QR or OTP only, or decrypted BYOL code on BYOL stations)
      let candidateOrder = await prisma.order.findFirst({
        where: {
          pickupLockerId: locker.id,
          isRelay: false,
          status: "MATCHED",
          OR: [{ qrPickupCode: normalizedInput }, { otpPickup: rawCode }],
        },
        include: {
          dropoffLocker: true,
          student: { select: { fullName: true } },
        },
      });

      if (!candidateOrder && locker.integrationMode === "PASSTHROUGH_BYOL") {
        const byolOrders = await prisma.order.findMany({
          where: {
            pickupLockerId: locker.id,
            isRelay: false,
            status: "MATCHED",
            externalPickupCode: { not: null },
          },
          include: {
            dropoffLocker: true,
            student: { select: { fullName: true } },
          },
          take: 50,
        });
        candidateOrder =
          byolOrders.find((o) => {
            const plain = decryptAccessCode(o.externalPickupCode);
            return plain && plain.trim().toUpperCase() === normalizedInput;
          }) ?? null;
      }

      if (!candidateOrder) {
        return failOtp("Mã QR hoặc OTP 6 số lấy hàng không đúng tại trạm này");
      }

      if (currentUser?.role === "STUDENT" && candidateOrder.studentId !== currentUser.id) {
        return NextResponse.json(
          { error: "Đơn hàng này thuộc về sinh viên khác." },
          { status: 403 },
        );
      }

      assertOrderTransition(candidateOrder.status, "PICKED_UP", "STUDENT_PICKUP");

      const result = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const remainingStops =
          locker.stationOrder != null &&
          candidateOrder.dropoffLocker.stationOrder != null &&
          locker.lineCode === candidateOrder.dropoffLocker.lineCode
            ? Math.max(1, Math.abs(candidateOrder.dropoffLocker.stationOrder - locker.stationOrder))
            : 3;
        const etaMinutes = calculateEtaMinutes({
          transitMode: candidateOrder.transitMode,
          remainingStops,
        });

        const orderClaim = await tx.order.updateMany({
          where: { id: candidateOrder.id, studentId: candidateOrder.studentId, status: "MATCHED" },
          data: {
            status: "PICKED_UP",
            pickedUpAt: now,
            currentLat: locker.lat,
            currentLng: locker.lng,
            currentLocationLabel: `Đã lấy khỏi tủ đi · ${locker.shortName} (${locker.code})`,
            estimatedArrivalAt: new Date(now.getTime() + etaMinutes * 60 * 1000),
          },
        });
        if (orderClaim.count === 0) {
          throw new HttpError(409, "Đơn hàng này vừa được lấy ra khỏi tủ trước đó.");
        }

        const occupiedSlot = await tx.lockerSlot.findFirst({
          where: {
            lockerId: locker.id,
            OR: [
              ...(candidateOrder.pickupSlotCode
                ? [{ slotCode: candidateOrder.pickupSlotCode }]
                : []),
              { currentOrderId: candidateOrder.id },
            ],
          },
        });

        if (occupiedSlot) {
          const released = await tx.lockerSlot.updateMany({
            where: { id: occupiedSlot.id, status: "OCCUPIED" },
            data: { status: "AVAILABLE", currentOrderId: null, lastOpenedAt: new Date() },
          });
          if (released.count > 0) {
            await tx.smartLocker.update({
              where: { id: locker.id },
              data: {
                availableSlots: { increment: 1 },
                ...(occupiedSlot.size === "S"
                  ? { smallSlotsAvail: { increment: 1 } }
                  : { mediumSlotsAvail: { increment: 1 } }),
              },
            });
          }
        }

        const slotCode = occupiedSlot?.slotCode ?? candidateOrder.pickupSlotCode ?? "M01";
        await tx.lockerAuditLog.create({
          data: {
            lockerId: locker.id,
            slotCode,
            orderId: candidateOrder.id,
            actorId: currentUser?.id ?? candidateOrder.studentId,
            actorRole: currentUser?.role === "ADMIN" ? "ADMIN" : "STUDENT",
            action: "STUDENT_PICKUP",
            note: `Sinh viên mở ngăn ${slotCode} lấy đơn ${candidateOrder.trackingCode}`,
          },
        });

        await tx.orderTrackingEvent.create({
          data: {
            orderId: candidateOrder.id,
            eventCode: "PICKED_UP_ORIGIN",
            title: "Sinh viên đã lấy kiện tại tủ đi",
            description: `Đã mở ngăn ${slotCode} tại ${locker.shortName}, bắt đầu hành trình hướng tới ${candidateOrder.dropoffLocker.shortName}.`,
            locationName: locker.name,
            slotNumber: slotCode,
            lat: locker.lat,
            lng: locker.lng,
            actorRole: "STUDENT",
            actorName: candidateOrder.student?.fullName ?? "Sinh viên UniWay",
          },
        });

        return { slotCode, slotSize: occupiedSlot?.size ?? "M" };
      });

      resetKioskFailures(lockerCode, clientIp);

      void dispatchMerchantWebhook({
        merchantId: candidateOrder.merchantId,
        orderId: candidateOrder.id,
        event: "order.picked_up",
        data: {
          trackingCode: candidateOrder.trackingCode,
          lockerCode: locker.code,
          slotCode: result.slotCode,
        },
      });

      return NextResponse.json({
        ok: true,
        openedSlotCode: result.slotCode,
        slotSize: result.slotSize,
        orderTrackingCode: candidateOrder.trackingCode,
        newStatus: "PICKED_UP",
        message: `Ngăn tủ ${result.slotCode} đã bật mở! Sinh viên đã lấy kiện ${candidateOrder.trackingCode}. Bắt buộc chụp ảnh tem niêm phong Mốc 2 ở Bước 2 trước khi trả hàng.`,
      });
    }

    // ------------------------------------------------------------------------
    // 3. STUDENT DROPOFF (Relay Leg 1 -> Transfer Hub | Relay Leg 2 / Single -> Final Dest)
    // ------------------------------------------------------------------------
    if (actionType === "STUDENT_DROPOFF") {
      const safePhotoUrl = resolveEvidencePhoto(checkpointPhotoUrl, true);
      if (!safePhotoUrl) {
        return NextResponse.json(
          {
            error:
              "Bắt buộc tải Ảnh Mốc 3 hợp lệ (kiện hàng đặt trong tủ đích) để hoàn tất bàn giao.",
          },
          { status: 400 },
        );
      }

      const isByolDropoffStation = locker.integrationMode === "PASSTHROUGH_BYOL";
      const cleanByolSlot = externalDropoffSlot?.trim().toUpperCase() || "";
      const cleanByolCode = externalDropoffCode?.trim() || "";
      if (isByolDropoffStation && (!cleanByolSlot || cleanByolCode.length < 4)) {
        return NextResponse.json(
          {
            error: `Trạm ${locker.shortName} là tủ đối tác thuê ngoài (${locker.provider}) — vui lòng nhập Số ngăn tủ và Mã mở tủ (≥ 4 ký tự) từ app tủ để gửi người nhận.`,
          },
          { status: 400 },
        );
      }
      const encryptedByolDropoffCode = isByolDropoffStation
        ? encryptAccessCode(cleanByolCode)
        : null;

      // 3A. Check Multi-hop Relay Leg first — STRICTLY requires IN_TRANSIT (supports Leg 2 REROUTING_FALLBACK)
      const candidateLeg = await prisma.orderLeg.findFirst({
        where: {
          status: "IN_TRANSIT",
          AND: [
            {
              OR: [
                { destLockerId: locker.id, order: { status: "IN_TRANSIT" } },
                {
                  legNumber: 2,
                  order: { status: "REROUTING_FALLBACK", fallbackLockerId: locker.id },
                },
              ],
            },
            { OR: [{ qrDropoffCode: normalizedInput }, { otpDropoff: rawCode }] },
          ],
        },
        include: {
          order: true,
          originLocker: true,
          destLocker: true,
          student: { select: { fullName: true } },
        },
      });

      if (!candidateLeg) {
        const unverifiedLeg = await prisma.orderLeg.findFirst({
          where: {
            destLockerId: locker.id,
            status: "PICKED_UP",
            OR: [{ qrDropoffCode: normalizedInput }, { otpDropoff: rawCode }],
          },
          select: { id: true, studentId: true },
        });
        if (unverifiedLeg) {
          if (currentUser?.role === "STUDENT" && unverifiedLeg.studentId !== currentUser.id) {
            return NextResponse.json(
              { error: "Chặng tiếp sức này thuộc về sinh viên khác." },
              { status: 403 },
            );
          }
          return NextResponse.json(
            {
              error:
                "Vui lòng hoàn tất Bước 2 (chụp ảnh kiểm tra tem niêm phong Mốc 2) trên App Sinh viên trước khi nạp vào tủ!",
            },
            { status: 409 },
          );
        }
      }

      if (candidateLeg) {
        if (currentUser?.role === "STUDENT" && candidateLeg.studentId !== currentUser.id) {
          return NextResponse.json(
            { error: "Chặng tiếp sức này thuộc về sinh viên khác." },
            { status: 403 },
          );
        }

        assertLegTransition(candidateLeg.status, "COMPLETED", "STUDENT_DROPOFF_LEG");

        const parentOrder = candidateLeg.order;
        const wasLegRerouting = parentOrder.status === "REROUTING_FALLBACK";
        const neededSize = parentOrder.lengthCm > 25 || parentOrder.heightCm > 10 ? "M" : "S";
        const legCo2 = Number((parentOrder.co2SavedKg / 2).toFixed(2));
        const isLeg1 = candidateLeg.legNumber === 1;

        const legResult = await prisma.$transaction(async (tx) => {
          const destNow = new Date();
          const claimed = await tx.orderLeg.updateMany({
            where: {
              id: candidateLeg.id,
              studentId: candidateLeg.studentId,
              order: { status: { in: ["IN_TRANSIT", "REROUTING_FALLBACK"] } },
              status: "IN_TRANSIT",
            },
            data: { status: "COMPLETED", droppedOffAt: destNow },
          });
          if (claimed.count === 0) {
            throw new HttpError(409, "Chặng tiếp sức này vừa được nạp vào tủ trước đó.");
          }

          let dropSlotCode = isByolDropoffStation ? cleanByolSlot : "QUAY-01";
          let dropSlotSize = neededSize;

          if (shouldReservePhysicalSlot(locker.integrationMode)) {
            const freeSlot =
              (await tx.lockerSlot.findFirst({
                where: { lockerId: locker.id, size: neededSize, status: "AVAILABLE" },
                orderBy: { slotCode: "asc" },
              })) ??
              (await tx.lockerSlot.findFirst({
                where: { lockerId: locker.id, size: "M", status: "AVAILABLE" },
                orderBy: { slotCode: "asc" },
              }));

            if (!freeSlot) {
              throw new HttpError(
                409,
                `Trạm ${locker.shortName} vừa hết ngăn trống, vui lòng thử lại.`,
              );
            }

            const claimedSlot = await tx.lockerSlot.updateMany({
              where: { id: freeSlot.id, status: "AVAILABLE" },
              data: { status: "OCCUPIED", currentOrderId: parentOrder.id, lastOpenedAt: destNow },
            });
            if (claimedSlot.count === 0) {
              throw new HttpError(409, "Ngăn tủ vừa được sử dụng, vui lòng thử lại.");
            }

            const lockerUpdated = await tx.smartLocker.updateMany({
              where: {
                id: locker.id,
                status: "ACTIVE",
                availableSlots: { gte: 1 },
                ...(freeSlot.size === "S"
                  ? { smallSlotsAvail: { gt: 0 } }
                  : { mediumSlotsAvail: { gt: 0 } }),
              },
              data: {
                availableSlots: { decrement: 1 },
                ...(freeSlot.size === "S"
                  ? { smallSlotsAvail: { decrement: 1 } }
                  : { mediumSlotsAvail: { decrement: 1 } }),
              },
            });
            if (lockerUpdated.count === 0) {
              throw new HttpError(409, "Ngăn tủ vừa được sử dụng, vui lòng thử lại.");
            }
            dropSlotCode = freeSlot.slotCode;
            dropSlotSize = freeSlot.size;
          }

          let updatedStudentWallet = 0;
          let updatedStudentCo2 = legCo2;
          let payoutMode: "INSTANT_GOLD" | "PENDING_HOLD" = "INSTANT_GOLD";
          let streakBonusVnd = 0;
          let legPayoutStatus = "RELEASED";
          let legReleaseAt: Date | null = null;
          let referralAward: {
            awarded: boolean;
            referrerId: string | null;
            studentName: string;
            bonusVnd: number;
          } = { awarded: false, referrerId: null, studentName: "", bonusVnd: 0 };

          const legRerouteStipendVnd =
            !isLeg1 && wasLegRerouting && parentOrder.stipendPaidVnd === 0
              ? EMERGENCY_RELEASE_STIPEND_VND
              : 0;

          if (candidateLeg.studentId) {
            const stu = await tx.user.findUnique({
              where: { id: candidateLeg.studentId },
              select: {
                trustTier: true,
                trustScore: true,
                completedOrders: true,
                safeDeliveryStreak: true,
              },
            });
            const tierSpec = getTrustTierSpec(stu?.trustTier);
            const isInstant = tierSpec.instantPayout;
            payoutMode = isInstant ? "INSTANT_GOLD" : "PENDING_HOLD";

            if (isInstant) {
              legPayoutStatus = "RELEASED";
              legReleaseAt = null;
              const nextCompleted = (stu?.completedOrders ?? 0) + 1;
              const nextStreak = (stu?.safeDeliveryStreak ?? 0) + 1;
              const hitBonus = nextStreak >= PROTECTION_LIMITS.SAFE_STREAK_TARGET;
              streakBonusVnd = hitBonus ? PROTECTION_LIMITS.SAFE_STREAK_BONUS_VND : 0;
              const nextScore = Math.min(100, Number(((stu?.trustScore ?? 100) + 0.5).toFixed(1)));
              const nextTier = computeNextTrustTier(nextCompleted, nextScore);

              const updatedUser = await tx.user.update({
                where: { id: candidateLeg.studentId },
                data: {
                  walletBalance: {
                    increment: candidateLeg.rewardVnd + streakBonusVnd + legRerouteStipendVnd,
                  },
                  totalCo2Saved: { increment: legCo2 },
                  completedOrders: { increment: 1 },
                  safeDeliveryStreak: hitBonus ? 0 : nextStreak,
                  trustScore: nextScore,
                  trustTier: nextTier,
                },
                select: { walletBalance: true, totalCo2Saved: true },
              });
              updatedStudentWallet = updatedUser.walletBalance;
              updatedStudentCo2 = Number(updatedUser.totalCo2Saved.toFixed(2));

              await tx.walletTransaction.create({
                data: {
                  userId: candidateLeg.studentId,
                  orderId: parentOrder.id,
                  type: "STUDENT_REWARD",
                  status: "COMPLETED",
                  amountVnd: candidateLeg.rewardVnd,
                  description: `Thù lao tức thì (Hạng Vàng) Chặng ${candidateLeg.legNumber}/2 đơn ${parentOrder.trackingCode}`,
                },
              });
              if (streakBonusVnd > 0) {
                await tx.walletTransaction.create({
                  data: {
                    userId: candidateLeg.studentId,
                    orderId: parentOrder.id,
                    type: "STUDENT_REWARD",
                    status: "COMPLETED",
                    amountVnd: streakBonusVnd,
                    description: `Thưởng nóng Chuỗi ${PROTECTION_LIMITS.SAFE_STREAK_TARGET} chuyến giao an toàn liên tiếp (+${streakBonusVnd.toLocaleString("vi-VN")}đ)!`,
                  },
                });
              }

              // Mutual referral bonus triggers only once reward actually settles (GOLD instant here; BRONZE/SILVER on confirm or 2h auto-release)
              referralAward = await maybeCreditMutualReferralBonus(
                tx,
                candidateLeg.studentId,
                parentOrder.id,
                parentOrder.trackingCode,
              );
              if (referralAward.awarded) {
                updatedStudentWallet += referralAward.bonusVnd;
              }
            } else {
              legPayoutStatus = "PENDING_HOLD";
              legReleaseAt = new Date(
                destNow.getTime() + PROTECTION_LIMITS.HOLD_RELEASE_HOURS * 3600 * 1000,
              );

              const updatedUser = await tx.user.update({
                where: { id: candidateLeg.studentId },
                data: {
                  pendingBalance: { increment: candidateLeg.rewardVnd },
                  ...(legRerouteStipendVnd > 0
                    ? { walletBalance: { increment: legRerouteStipendVnd } }
                    : {}),
                  totalCo2Saved: { increment: legCo2 },
                  completedOrders: { increment: 1 },
                },
                select: { walletBalance: true, totalCo2Saved: true },
              });
              updatedStudentWallet = updatedUser.walletBalance;
              updatedStudentCo2 = Number(updatedUser.totalCo2Saved.toFixed(2));

              await tx.walletTransaction.create({
                data: {
                  userId: candidateLeg.studentId,
                  orderId: parentOrder.id,
                  type: "STUDENT_REWARD",
                  status: "PENDING",
                  amountVnd: candidateLeg.rewardVnd,
                  description: `Tạm giữ đối soát 2h (${tierSpec.label}) Chặng ${candidateLeg.legNumber}/2 đơn ${parentOrder.trackingCode}`,
                },
              });
            }

            if (legRerouteStipendVnd > 0) {
              await tx.walletTransaction.create({
                data: {
                  userId: candidateLeg.studentId,
                  orderId: parentOrder.id,
                  type: "WAIT_STIPEND",
                  status: "COMPLETED",
                  amountVnd: legRerouteStipendVnd,
                  description: `Phụ cấp chuyển tủ dự phòng Chặng 2 (+${legRerouteStipendVnd.toLocaleString("vi-VN")}đ · đơn ${parentOrder.trackingCode})`,
                },
              });
            }
          }

          // Persist per-leg payoutStatus & payoutReleaseAt so BOTH Leg 1 & Leg 2 auto-release properly!
          await tx.orderLeg.update({
            where: { id: candidateLeg.id },
            data: {
              dropoffSlotCode: dropSlotCode,
              ...(!isLeg1 && wasLegRerouting ? { destLockerId: locker.id } : {}),
              payoutStatus: legPayoutStatus,
              payoutReleaseAt: legReleaseAt,
            },
          });

          if (isLeg1) {
            await tx.order.update({
              where: { id: parentOrder.id },
              data: {
                transferSlotCode: dropSlotCode,
                ...(isByolDropoffStation
                  ? {
                      externalPickupSlot: cleanByolSlot,
                      externalPickupCode: encryptedByolDropoffCode,
                    }
                  : {}),
                status: "IN_TRANSIT",
                currentLat: locker.lat,
                currentLng: locker.lng,
                currentLocationLabel: `Đang chờ tiếp sức Chặng 2 · Hub ${locker.shortName} (${locker.code})`,
                gpsActive: false,
                estimatedArrivalAt: null,
              },
            });
            await tx.orderLeg.updateMany({
              where: { orderId: parentOrder.id, legNumber: 2, status: "WAITING" },
              data: { status: "OPEN", pickupSlotCode: dropSlotCode },
            });
          } else {
            await tx.order.update({
              where: { id: parentOrder.id },
              data: {
                dropoffLockerId: locker.id,
                dropoffSlotCode: dropSlotCode,
                ...(isByolDropoffStation
                  ? {
                      externalDropoffSlot: cleanByolSlot,
                      externalDropoffCode: encryptedByolDropoffCode,
                    }
                  : {}),
                ...(legRerouteStipendVnd > 0 ? { stipendPaidVnd: legRerouteStipendVnd } : {}),
                status: "DROPPED_OFF_DEST",
                droppedOffAt: destNow,
                depositedAtDestAt: destNow,
                pickupDeadlineAt: new Date(destNow.getTime() + PICKUP_DEADLINE_HOURS * 3600 * 1000),
                currentLat: locker.lat,
                currentLng: locker.lng,
                currentLocationLabel: `Đã vào tủ đích · ${locker.shortName} (Ngăn ${dropSlotCode})`,
                gpsActive: false,
                estimatedArrivalAt: null,
                payoutStatus: legPayoutStatus,
                payoutReleaseAt: legReleaseAt,
              },
            });
          }

          await tx.orderTrackingEvent.create({
            data: {
              orderId: parentOrder.id,
              eventCode: isLeg1 ? "ARRIVED_TRANSFER_HUB" : "DROPPED_AT_DEST",
              title: isLeg1
                ? `Kiện đã tới Hub trung chuyển ${locker.shortName}`
                : "Kiện đã vào Smart Locker đích — Chờ khách đến lấy",
              description: isLeg1
                ? `Sinh viên Chặng 1/2 chốt ngăn ${dropSlotCode} tại ${locker.shortName}. Hệ thống đã mở Chặng 2.`
                : `Sinh viên Chặng 2/2 hoàn tất nạp tủ ngăn ${dropSlotCode} tại ${locker.shortName}. Hạn lưu tủ miễn phí 48 giờ.`,
              locationName: locker.name,
              slotNumber: dropSlotCode,
              lat: locker.lat,
              lng: locker.lng,
              actorRole: "STUDENT",
              actorName: candidateLeg.student?.fullName ?? "Sinh viên UniWay",
            },
          });

          await tx.orderCheckpoint.create({
            data: {
              orderId: parentOrder.id,
              stage: "STUDENT_DROPOFF",
              actorId: currentUser?.id ?? candidateLeg.studentId,
              actorRole: "STUDENT",
              photoUrl: safePhotoUrl,
              conditionStatus: conditionStatus ?? "INTACT",
              note:
                checkpointNote ||
                `Mốc 3 (Chặng ${candidateLeg.legNumber}/2): Sinh viên chụp kiện đặt vào ngăn ${dropSlotCode} tại ${locker.shortName}`,
            },
          });

          await tx.lockerAuditLog.create({
            data: {
              lockerId: locker.id,
              slotCode: dropSlotCode,
              orderId: parentOrder.id,
              actorId: currentUser?.id ?? candidateLeg.studentId,
              actorRole: "STUDENT",
              action: isLeg1 ? "RELAY_HANDOFF" : "STUDENT_DROPOFF",
              note: isLeg1
                ? `Mốc 3 · Tiếp sức Chặng 1/2: Sinh viên nạp đơn ${parentOrder.trackingCode} vào ngăn trung chuyển ${dropSlotCode} tại Hub ${locker.shortName} (Mở khóa Chặng 2)`
                : `Mốc 3 · Tiếp sức Chặng 2/2: Sinh viên nạp đơn ${parentOrder.trackingCode} vào ngăn đích ${dropSlotCode} tại ${locker.shortName}`,
            },
          });

          return {
            slotCode: dropSlotCode,
            slotSize: dropSlotSize,
            updatedStudentWallet,
            updatedStudentCo2,
            payoutMode,
            streakBonusVnd,
          };
        });

        resetKioskFailures(lockerCode, clientIp);

        await Promise.all([
          isLeg1
            ? sendNotification({
                userId: parentOrder.merchantId,
                orderId: parentOrder.id,
                type: "SYSTEM",
                title: `Chặng 1 tới Hub ${locker.shortName} · ${parentOrder.trackingCode}`,
                message: `Kiện hàng đã bàn giao vào ngăn ${legResult.slotCode} tại Hub trung chuyển ${locker.shortName}. Hệ thống đã mở Chặng 2 cho sinh viên tuyến tiếp theo!`,
              })
            : sendNotification({
                userId: parentOrder.merchantId,
                orderId: parentOrder.id,
                type: "ORDER_DROPPED_DEST",
                title: `Hàng đã vào tủ đích · OTP ${parentOrder.recipientOtp}`,
                message: `Đơn Tiếp sức ${parentOrder.trackingCode} đã hoàn tất Chặng 2 vào ngăn ${legResult.slotCode} tại ${locker.shortName}. Mã OTP nhận hàng 24/7 của khách ${parentOrder.recipientName}: ${parentOrder.recipientOtp}.`,
              }),
          ...(candidateLeg.studentId
            ? [
                sendNotification({
                  userId: candidateLeg.studentId,
                  orderId: parentOrder.id,
                  type: "WALLET_REWARD",
                  title:
                    legResult.payoutMode === "PENDING_HOLD"
                      ? `Tạm giữ +${candidateLeg.rewardVnd.toLocaleString("vi-VN")}đ (Chặng ${candidateLeg.legNumber}/2)`
                      : `Đã cộng +${candidateLeg.rewardVnd.toLocaleString("vi-VN")}đ (Chặng ${candidateLeg.legNumber}/2)`,
                  message: `Hoàn tất Tiếp sức Chặng ${candidateLeg.legNumber}/2 đơn ${parentOrder.trackingCode} tại ${locker.shortName} (ngăn ${legResult.slotCode}).`,
                }),
              ]
            : []),
        ]);

        void dispatchMerchantWebhook({
          merchantId: parentOrder.merchantId,
          orderId: parentOrder.id,
          event: isLeg1 ? "order.relay_handoff" : "order.dropped_off",
          data: {
            trackingCode: parentOrder.trackingCode,
            legNumber: candidateLeg.legNumber,
            lockerCode: locker.code,
            slotCode: legResult.slotCode,
            ...(isLeg1 ? {} : { recipientOtp: parentOrder.recipientOtp }),
          },
        });

        return NextResponse.json({
          ok: true,
          openedSlotCode: legResult.slotCode,
          slotSize: legResult.slotSize,
          orderTrackingCode: parentOrder.trackingCode,
          newStatus: isLeg1 ? "IN_TRANSIT" : "DROPPED_OFF_DEST",
          payoutMode: legResult.payoutMode,
          warmGlow: buildWarmGlow({
            rewardVnd: candidateLeg.rewardVnd,
            co2SavedKg: legCo2,
            newWalletBalance: legResult.updatedStudentWallet,
            totalCo2Saved: legResult.updatedStudentCo2,
            payoutMode: legResult.payoutMode,
            streakBonusVnd: legResult.streakBonusVnd,
          }),
          message: isLeg1
            ? `Đã chốt ngăn trung chuyển ${legResult.slotCode} tại Hub ${locker.shortName}! Mở khóa Chặng 2 cho sinh viên tuyến kế tiếp.`
            : `Hoàn tất Chặng 2 tại ngăn ${legResult.slotCode} (${locker.shortName}) & gửi OTP nhận hàng 24/7 cho khách.`,
        });
      }

      // 3B. Standard Single-hop Order Dropoff — STRICTLY requires IN_TRANSIT (original locker) or REROUTING_FALLBACK (fallbackLockerId ONLY!)
      const candidateOrder = await prisma.order.findFirst({
        where: {
          isRelay: false,
          AND: [
            {
              OR: [
                { dropoffLockerId: locker.id, status: "IN_TRANSIT" },
                { fallbackLockerId: locker.id, status: "REROUTING_FALLBACK" },
              ],
            },
            {
              OR: [{ qrDropoffCode: normalizedInput }, { otpDropoff: rawCode }],
            },
          ],
        },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
          student: { select: { fullName: true } },
        },
      });

      if (!candidateOrder) {
        // Explicit 409 if student skipped Mốc 2 (still in PICKED_UP)
        const skippedSealOrder = await prisma.order.findFirst({
          where: {
            dropoffLockerId: locker.id,
            isRelay: false,
            status: "PICKED_UP",
            OR: [{ qrDropoffCode: normalizedInput }, { otpDropoff: rawCode }],
          },
          select: { id: true, studentId: true },
        });
        if (skippedSealOrder) {
          if (currentUser?.role === "STUDENT" && skippedSealOrder.studentId !== currentUser.id) {
            return NextResponse.json(
              { error: "Đơn hàng này thuộc về sinh viên khác." },
              { status: 403 },
            );
          }
          return NextResponse.json(
            {
              error:
                "Vui lòng hoàn tất Bước 2 (chụp ảnh kiểm tra tem niêm phong Mốc 2) trên App Sinh viên trước khi nạp vào tủ đích!",
            },
            { status: 409 },
          );
        }

        return failOtp("Mã QR hoặc OTP 6 số trả tủ không khớp với đơn đang giao tới trạm này");
      }

      if (currentUser?.role === "STUDENT" && candidateOrder.studentId !== currentUser.id) {
        return NextResponse.json(
          { error: "Đơn hàng này thuộc về sinh viên khác." },
          { status: 403 },
        );
      }

      assertOrderTransition(candidateOrder.status, "DROPPED_OFF_DEST", "STUDENT_DROPOFF");

      const wasRerouting = candidateOrder.status === "REROUTING_FALLBACK";
      const neededSize = candidateOrder.lengthCm > 25 || candidateOrder.heightCm > 10 ? "M" : "S";

      const result = await prisma.$transaction(async (tx) => {
        const destNow = new Date();
        const orderClaim = await tx.order.updateMany({
          where: {
            id: candidateOrder.id,
            status: candidateOrder.status,
            studentId: candidateOrder.studentId,
            dropoffLockerId: candidateOrder.dropoffLockerId,
          },
          data: {
            status: "DROPPED_OFF_DEST",
            dropoffLockerId: locker.id,
            droppedOffAt: destNow,
            depositedAtDestAt: destNow,
            pickupDeadlineAt: new Date(destNow.getTime() + PICKUP_DEADLINE_HOURS * 3600 * 1000),
            currentLat: locker.lat,
            currentLng: locker.lng,
            gpsActive: false,
            estimatedArrivalAt: null,
          },
        });

        if (orderClaim.count === 0) {
          throw new HttpError(409, "Đơn hàng này vừa được nạp vào tủ đích trước đó.");
        }

        let dropSlotCode = isByolDropoffStation ? cleanByolSlot : "QUAY-01";
        let dropSlotSize = neededSize;

        if (shouldReservePhysicalSlot(locker.integrationMode)) {
          const freeSlot =
            (await tx.lockerSlot.findFirst({
              where: { lockerId: locker.id, size: neededSize, status: "AVAILABLE" },
              orderBy: { slotCode: "asc" },
            })) ??
            (await tx.lockerSlot.findFirst({
              where: { lockerId: locker.id, size: "M", status: "AVAILABLE" },
              orderBy: { slotCode: "asc" },
            }));

          if (!freeSlot) {
            throw new HttpError(409, "Trạm đích vừa hết ngăn trống, vui lòng thử lại.");
          }

          const claimedSlot = await tx.lockerSlot.updateMany({
            where: { id: freeSlot.id, status: "AVAILABLE" },
            data: { status: "OCCUPIED", currentOrderId: candidateOrder.id, lastOpenedAt: destNow },
          });
          if (claimedSlot.count === 0) {
            throw new HttpError(409, "Ngăn tủ vừa được sử dụng, vui lòng thử lại.");
          }

          const lockerUpdated = await tx.smartLocker.updateMany({
            where: {
              id: locker.id,
              status: "ACTIVE",
              availableSlots: { gte: 1 },
              ...(freeSlot.size === "S"
                ? { smallSlotsAvail: { gt: 0 } }
                : { mediumSlotsAvail: { gt: 0 } }),
            },
            data: {
              availableSlots: { decrement: 1 },
              ...(freeSlot.size === "S"
                ? { smallSlotsAvail: { decrement: 1 } }
                : { mediumSlotsAvail: { decrement: 1 } }),
            },
          });
          if (lockerUpdated.count === 0) {
            throw new HttpError(409, "Ngăn tủ vừa được sử dụng, vui lòng thử lại.");
          }

          dropSlotCode = freeSlot.slotCode;
          dropSlotSize = freeSlot.size;
        }

        const rerouteStipendVnd =
          wasRerouting && candidateOrder.stipendPaidVnd === 0 ? EMERGENCY_RELEASE_STIPEND_VND : 0;

        await tx.order.update({
          where: { id: candidateOrder.id },
          data: {
            dropoffSlotCode: dropSlotCode,
            ...(isByolDropoffStation
              ? {
                  externalDropoffSlot: cleanByolSlot,
                  externalDropoffCode: encryptedByolDropoffCode,
                }
              : {}),
            currentLocationLabel: `Đã vào tủ đích · ${locker.shortName} (Ngăn ${dropSlotCode})`,
            ...(rerouteStipendVnd > 0 ? { stipendPaidVnd: rerouteStipendVnd } : {}),
          },
        });

        await tx.orderTrackingEvent.create({
          data: {
            orderId: candidateOrder.id,
            eventCode: "DROPPED_AT_DEST",
            title: wasRerouting
              ? `Kiện đã nạp an toàn vào tủ dự phòng ${locker.shortName}`
              : "Kiện đã vào Smart Locker đích — Chờ khách đến lấy",
            description: `Sinh viên đã chốt ngăn ${dropSlotCode} tại ${locker.shortName} và khóa Ảnh Mốc 3. Hạn giữ tủ miễn phí 48 giờ.`,
            locationName: locker.name,
            slotNumber: dropSlotCode,
            lat: locker.lat,
            lng: locker.lng,
            actorRole: "STUDENT",
            actorName: candidateOrder.student?.fullName ?? "Sinh viên UniWay",
          },
        });

        await tx.orderCheckpoint.create({
          data: {
            orderId: candidateOrder.id,
            stage: "STUDENT_DROPOFF",
            actorId: currentUser?.id ?? candidateOrder.studentId,
            actorRole: "STUDENT",
            photoUrl: safePhotoUrl,
            conditionStatus: conditionStatus ?? "INTACT",
            note:
              checkpointNote ||
              `Mốc 3: Sinh viên chụp ảnh kiện hàng chốt bàn giao vào ngăn ${dropSlotCode} tại ${locker.shortName}`,
          },
        });

        await tx.lockerAuditLog.create({
          data: {
            lockerId: locker.id,
            slotCode: dropSlotCode,
            orderId: candidateOrder.id,
            actorId: currentUser?.id ?? candidateOrder.studentId,
            actorRole: "STUDENT",
            action: "STUDENT_DROPOFF",
            note: `Mốc 3: Sinh viên nạp đơn ${candidateOrder.trackingCode} vào ngăn đích ${dropSlotCode} tại ${locker.shortName}`,
          },
        });

        let updatedStudentWallet = 0;
        let updatedStudentCo2 = candidateOrder.co2SavedKg;
        let payoutMode: "INSTANT_GOLD" | "PENDING_HOLD" = "INSTANT_GOLD";
        let streakBonusVnd = 0;
        let referralAward: {
          awarded: boolean;
          referrerId: string | null;
          studentName: string;
          bonusVnd: number;
        } = { awarded: false, referrerId: null, studentName: "", bonusVnd: 0 };

        if (candidateOrder.studentId) {
          const stu = await tx.user.findUnique({
            where: { id: candidateOrder.studentId },
            select: {
              trustTier: true,
              trustScore: true,
              completedOrders: true,
              safeDeliveryStreak: true,
            },
          });
          const tierSpec = getTrustTierSpec(stu?.trustTier);
          const isInstant = tierSpec.instantPayout;
          payoutMode = isInstant ? "INSTANT_GOLD" : "PENDING_HOLD";

          if (isInstant) {
            const nextCompleted = (stu?.completedOrders ?? 0) + 1;
            const nextStreak = (stu?.safeDeliveryStreak ?? 0) + 1;
            const hitBonus = nextStreak >= PROTECTION_LIMITS.SAFE_STREAK_TARGET;
            streakBonusVnd = hitBonus ? PROTECTION_LIMITS.SAFE_STREAK_BONUS_VND : 0;
            const nextScore = Math.min(100, Number(((stu?.trustScore ?? 100) + 0.5).toFixed(1)));
            const nextTier = computeNextTrustTier(nextCompleted, nextScore);

            const updatedUser = await tx.user.update({
              where: { id: candidateOrder.studentId },
              data: {
                walletBalance: {
                  increment: candidateOrder.rewardVnd + streakBonusVnd + rerouteStipendVnd,
                },
                totalCo2Saved: { increment: candidateOrder.co2SavedKg },
                completedOrders: { increment: 1 },
                safeDeliveryStreak: hitBonus ? 0 : nextStreak,
                trustScore: nextScore,
                trustTier: nextTier,
              },
              select: { walletBalance: true, totalCo2Saved: true },
            });
            updatedStudentWallet = updatedUser.walletBalance;
            updatedStudentCo2 = Number(updatedUser.totalCo2Saved.toFixed(2));

            await tx.order.update({
              where: { id: candidateOrder.id },
              data: { payoutStatus: "RELEASED" },
            });

            await tx.walletTransaction.create({
              data: {
                userId: candidateOrder.studentId,
                orderId: candidateOrder.id,
                type: "STUDENT_REWARD",
                status: "COMPLETED",
                amountVnd: candidateOrder.rewardVnd,
                description: `Thù lao tức thì (Hạng Vàng) đơn ${candidateOrder.trackingCode} (${candidateOrder.pickupLocker.shortName} → ${locker.shortName})`,
              },
            });

            if (streakBonusVnd > 0) {
              await tx.walletTransaction.create({
                data: {
                  userId: candidateOrder.studentId,
                  orderId: candidateOrder.id,
                  type: "STUDENT_REWARD",
                  status: "COMPLETED",
                  amountVnd: streakBonusVnd,
                  description: `Thưởng nóng Chuỗi ${PROTECTION_LIMITS.SAFE_STREAK_TARGET} chuyến giao an toàn liên tiếp (+${streakBonusVnd.toLocaleString("vi-VN")}đ)!`,
                },
              });
            }

            referralAward = await maybeCreditMutualReferralBonus(
              tx,
              candidateOrder.studentId,
              candidateOrder.id,
              candidateOrder.trackingCode,
            );
            if (referralAward.awarded) {
              updatedStudentWallet += referralAward.bonusVnd;
            }
          } else {
            const updatedUser = await tx.user.update({
              where: { id: candidateOrder.studentId },
              data: {
                pendingBalance: { increment: candidateOrder.rewardVnd },
                ...(rerouteStipendVnd > 0
                  ? { walletBalance: { increment: rerouteStipendVnd } }
                  : {}),
                totalCo2Saved: { increment: candidateOrder.co2SavedKg },
                completedOrders: { increment: 1 },
              },
              select: { walletBalance: true, totalCo2Saved: true },
            });
            updatedStudentWallet = updatedUser.walletBalance;
            updatedStudentCo2 = Number(updatedUser.totalCo2Saved.toFixed(2));

            await tx.order.update({
              where: { id: candidateOrder.id },
              data: {
                payoutStatus: "PENDING_HOLD",
                payoutReleaseAt: new Date(
                  destNow.getTime() + PROTECTION_LIMITS.HOLD_RELEASE_HOURS * 3600 * 1000,
                ),
              },
            });

            await tx.walletTransaction.create({
              data: {
                userId: candidateOrder.studentId,
                orderId: candidateOrder.id,
                type: "STUDENT_REWARD",
                status: "PENDING",
                amountVnd: candidateOrder.rewardVnd,
                description: `Tạm giữ đối soát 2h (${tierSpec.label}) đơn ${candidateOrder.trackingCode} — Mở khóa ngay khi khách xác nhận nguyên vẹn`,
              },
            });
          }

          if (rerouteStipendVnd > 0) {
            await tx.walletTransaction.create({
              data: {
                userId: candidateOrder.studentId,
                orderId: candidateOrder.id,
                type: "WAIT_STIPEND",
                status: "COMPLETED",
                amountVnd: rerouteStipendVnd,
                description: `Phụ cấp chuyển tủ dự phòng thành công (+${rerouteStipendVnd.toLocaleString("vi-VN")}đ · đơn ${candidateOrder.trackingCode})`,
              },
            });
          }
        }

        return {
          slotCode: dropSlotCode,
          slotSize: dropSlotSize,
          updatedStudentWallet,
          updatedStudentCo2,
          payoutMode,
          streakBonusVnd,
          referralAward,
        };
      });

      resetKioskFailures(lockerCode, clientIp);

      await Promise.all([
        sendNotification({
          userId: candidateOrder.merchantId,
          orderId: candidateOrder.id,
          type: "ORDER_DROPPED_DEST",
          title: `Hàng đã vào tủ đích · OTP ${candidateOrder.recipientOtp}`,
          message: `Đơn ${candidateOrder.trackingCode} đã nạp an toàn vào ngăn ${result.slotCode} tại ${locker.shortName}. Mã OTP nhận hàng 24/7 của khách ${candidateOrder.recipientName}: ${candidateOrder.recipientOtp}.`,
        }),
        ...(candidateOrder.studentId
          ? [
              sendNotification({
                userId: candidateOrder.studentId,
                orderId: candidateOrder.id,
                type: "WALLET_REWARD",
                title:
                  result.payoutMode === "PENDING_HOLD"
                    ? `Tạm giữ đối soát +${candidateOrder.rewardVnd.toLocaleString("vi-VN")}đ`
                    : `Đã cộng +${candidateOrder.rewardVnd.toLocaleString("vi-VN")}đ vào Ví UniWay`,
                message: `Hoàn tất nạp đơn ${candidateOrder.trackingCode} vào ngăn ${result.slotCode} (${locker.shortName}). Giảm ~${candidateOrder.co2SavedKg.toFixed(2)} kg CO₂!`,
              }),
            ]
          : []),
        ...(result.referralAward.awarded &&
        result.referralAward.referrerId &&
        candidateOrder.studentId
          ? [
              sendNotification({
                userId: result.referralAward.referrerId,
                orderId: candidateOrder.id,
                type: "WALLET_REWARD",
                title: `Thưởng giới thiệu bạn cùng trường +${result.referralAward.bonusVnd.toLocaleString("vi-VN")}đ`,
                message: `Bạn ${result.referralAward.studentName} vừa hoàn thành đơn giao hàng đầu tiên (${candidateOrder.trackingCode})! Ví của bạn đã được cộng nóng +15.000đ.`,
              }),
              sendNotification({
                userId: candidateOrder.studentId,
                orderId: candidateOrder.id,
                type: "WALLET_REWARD",
                title: `Thưởng chào mừng đơn đầu tiên +${result.referralAward.bonusVnd.toLocaleString("vi-VN")}đ`,
                message: `Chúc mừng bạn hoàn thành đơn đầu tiên qua Mã giới thiệu! UniWay đã thưởng nóng +15.000đ vào Ví của cả hai bạn.`,
              }),
            ]
          : []),
      ]);

      void dispatchMerchantWebhook({
        merchantId: candidateOrder.merchantId,
        orderId: candidateOrder.id,
        event: "order.dropped_off",
        data: {
          trackingCode: candidateOrder.trackingCode,
          dropoffLocker: locker.code,
          slotCode: result.slotCode,
          recipientOtp: candidateOrder.recipientOtp,
        },
      });

      return NextResponse.json({
        ok: true,
        openedSlotCode: result.slotCode,
        slotSize: result.slotSize,
        orderTrackingCode: candidateOrder.trackingCode,
        newStatus: "DROPPED_OFF_DEST",
        warmGlow: buildWarmGlow({
          rewardVnd: candidateOrder.rewardVnd,
          co2SavedKg: candidateOrder.co2SavedKg,
          newWalletBalance: result.updatedStudentWallet,
          totalCo2Saved: result.updatedStudentCo2,
          payoutMode: result.payoutMode,
          streakBonusVnd: result.streakBonusVnd,
        }),
        payoutMode: result.payoutMode,
        message:
          result.payoutMode === "PENDING_HOLD"
            ? `Đã lưu Ảnh Mốc 3 & chốt ngăn ${result.slotCode} tại ${locker.shortName}! Thù lao +${candidateOrder.rewardVnd.toLocaleString("vi-VN")}đ đã vào Ví Tạm giữ (mở khóa ngay khi khách xác nhận hoặc sau 2 giờ).`
            : `Đã lưu Ảnh Mốc 3 & chốt ngăn ${result.slotCode} tại ${locker.shortName}! Hạng Vàng: Đã giải ngân tức thì +${candidateOrder.rewardVnd.toLocaleString("vi-VN")}đ vào Ví Sinh viên.`,
      });
    }

    // ------------------------------------------------------------------------
    // 4. FINAL RECIPIENT OR AUTHORIZED PROXY PICKUP 24/7 (DROPPED_OFF_DEST -> COMPLETED)
    // STRICT: ONLY matches exact recipientOtp, unused proxyOtp, or decrypted BYOL dropoff PIN — NEVER trackingCode!
    // ------------------------------------------------------------------------
    let candidateOrder = await prisma.order.findFirst({
      where: {
        dropoffLockerId: locker.id,
        status: "DROPPED_OFF_DEST",
        OR: [{ recipientOtp: rawCode }, { proxyOtp: rawCode, proxyUsedAt: null }],
      },
    });
    let matchedByolPin = false;

    if (!candidateOrder && locker.integrationMode === "PASSTHROUGH_BYOL") {
      const byolDestOrders = await prisma.order.findMany({
        where: {
          dropoffLockerId: locker.id,
          status: "DROPPED_OFF_DEST",
          externalDropoffCode: { not: null },
        },
        take: 50,
      });
      candidateOrder =
        byolDestOrders.find((o) => {
          const plain = decryptAccessCode(o.externalDropoffCode);
          return plain && plain.trim().toUpperCase() === normalizedInput;
        }) ?? null;
      if (candidateOrder) matchedByolPin = true;
    }

    if (!candidateOrder) {
      return failOtp(
        "Mã OTP nhận hàng 24/7 (hoặc mã nhận hộ) không chính xác tại trạm Smart Locker này",
      );
    }

    assertOrderTransition(candidateOrder.status, "COMPLETED", "RECIPIENT_PICKUP");

    const isProxyPickup = Boolean(
      !matchedByolPin &&
        candidateOrder.proxyOtp &&
        candidateOrder.proxyOtp === rawCode &&
        !candidateOrder.proxyUsedAt,
    );

    const result = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const orderClaim = await tx.order.updateMany({
        where: {
          id: candidateOrder.id,
          status: "DROPPED_OFF_DEST",
          ...(isProxyPickup
            ? { proxyOtp: rawCode, proxyUsedAt: null }
            : matchedByolPin
              ? { externalDropoffCode: { not: null } }
              : { recipientOtp: rawCode }),
        },
        data: {
          status: "COMPLETED",
          completedAt: now,
          customerPickedUpAt: now,
          pickedUpBy: isProxyPickup ? "PROXY" : "RECEIVER",
          currentLat: locker.lat,
          currentLng: locker.lng,
          currentLocationLabel: isProxyPickup
            ? `Người nhận hộ đã lấy · ${locker.shortName}`
            : `Khách đã nhận hàng · ${locker.shortName}`,
          gpsActive: false,
          estimatedArrivalAt: null,
          claimDeadlineAt: new Date(
            now.getTime() + PROTECTION_LIMITS.BUYER_CLAIM_WINDOW_HOURS * 3600 * 1000,
          ),
          ...(isProxyPickup ? { proxyUsedAt: now } : {}),
        },
      });
      if (orderClaim.count === 0) {
        throw new HttpError(409, "Kiện hàng này vừa được mở tủ nhận trước đó.");
      }

      // Settle Merchant's Zero-COD escrow atomically & idempotently
      await settleMerchantEscrow(tx, candidateOrder.id, "SETTLE");

      // Privacy cleanup: purge raw student GPS trail once parcel has been collected
      await tx.orderLocationPing.deleteMany({
        where: { orderId: candidateOrder.id },
      });

      const destSlot = await tx.lockerSlot.findFirst({
        where: {
          lockerId: locker.id,
          OR: [
            ...(candidateOrder.dropoffSlotCode
              ? [{ slotCode: candidateOrder.dropoffSlotCode }]
              : []),
            { currentOrderId: candidateOrder.id },
          ],
        },
      });

      if (destSlot) {
        const released = await tx.lockerSlot.updateMany({
          where: { id: destSlot.id, status: "OCCUPIED" },
          data: { status: "AVAILABLE", currentOrderId: null, lastOpenedAt: now },
        });
        if (released.count > 0) {
          await tx.smartLocker.update({
            where: { id: locker.id },
            data: {
              availableSlots: { increment: 1 },
              ...(destSlot.size === "S"
                ? { smallSlotsAvail: { increment: 1 } }
                : { mediumSlotsAvail: { increment: 1 } }),
            },
          });
        }
      }

      const slotCode = destSlot?.slotCode ?? candidateOrder.dropoffSlotCode ?? "S01";
      await tx.lockerAuditLog.create({
        data: {
          lockerId: locker.id,
          slotCode,
          orderId: candidateOrder.id,
          actorId: null,
          actorRole: "RECIPIENT",
          action: isProxyPickup ? "PROXY_PICKUP" : "RECIPIENT_PICKUP",
          note: isProxyPickup
            ? `Người thân được ủy quyền "${candidateOrder.proxyRecipientName}" dùng mã nhận hộ 1 lần mở ngăn ${slotCode} nhận hoàn tất đơn ${candidateOrder.trackingCode}`
            : `Khách ${candidateOrder.recipientName} mở ngăn ${slotCode} nhận hoàn tất đơn ${candidateOrder.trackingCode}`,
        },
      });

      await tx.orderTrackingEvent.create({
        data: {
          orderId: candidateOrder.id,
          eventCode: "CUSTOMER_COLLECTED",
          title: isProxyPickup
            ? "Người nhận hộ đã mở tủ lấy hàng"
            : "Khách hàng đã mở tủ nhận hàng thành công",
          description: isProxyPickup
            ? `Người thân "${candidateOrder.proxyRecipientName}" xác thực mã nhận hộ 1 lần mở ngăn ${slotCode} tại ${locker.shortName}.`
            : `Chính chủ ${candidateOrder.recipientName} xác thực OTP mở ngăn ${slotCode} tại ${locker.shortName}.`,
          locationName: locker.name,
          slotNumber: slotCode,
          lat: locker.lat,
          lng: locker.lng,
          actorRole: isProxyPickup ? "PROXY" : "RECEIVER",
          actorName: isProxyPickup
            ? candidateOrder.proxyRecipientName || "Người nhận hộ"
            : candidateOrder.recipientName,
        },
      });

      return { slotCode, slotSize: destSlot?.size ?? "S" };
    });

    resetKioskFailures(lockerCode, clientIp);

    await sendNotification({
      userId: candidateOrder.merchantId,
      orderId: candidateOrder.id,
      type: "SYSTEM",
      title: isProxyPickup
        ? `Người nhận hộ đã lấy hàng · ${candidateOrder.trackingCode}`
        : `Khách đã nhận hàng · ${candidateOrder.trackingCode}`,
      message: isProxyPickup
        ? `Người được ủy quyền "${candidateOrder.proxyRecipientName}" đã dùng mã nhận hộ mở ngăn ${result.slotCode} tại ${locker.shortName} nhận hoàn tất kiện hàng.`
        : `Người nhận ${candidateOrder.recipientName} đã mở ngăn ${result.slotCode} tại ${locker.shortName} và hoàn tất nhận kiện hàng.`,
    });

    void dispatchMerchantWebhook({
      merchantId: candidateOrder.merchantId,
      orderId: candidateOrder.id,
      event: "order.completed",
      data: {
        trackingCode: candidateOrder.trackingCode,
        dropoffLocker: locker.code,
        slotCode: result.slotCode,
        pickedUpByProxy: isProxyPickup,
        proxyRecipientName: isProxyPickup ? candidateOrder.proxyRecipientName : null,
      },
    });

    return NextResponse.json({
      ok: true,
      openedSlotCode: result.slotCode,
      slotSize: result.slotSize,
      orderTrackingCode: candidateOrder.trackingCode,
      newStatus: "COMPLETED",
      usedProxyOtp: isProxyPickup,
      message: isProxyPickup
        ? `Ngăn tủ ${result.slotCode} đã bật mở! Người nhận hộ "${candidateOrder.proxyRecipientName}" đã nhận kiện ${candidateOrder.trackingCode} bằng mã OTP 1 lần.`
        : `Ngăn tủ ${result.slotCode} đã bật mở! Khách hàng ${candidateOrder.recipientName} đã nhận kiện ${candidateOrder.trackingCode} hoàn tất.`,
    });
  } catch (err) {
    if (err instanceof StateTransitionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/kiosk/action error:", err);
    return NextResponse.json({ error: "Lỗi xử lý lệnh Kiosk Smart Locker" }, { status: 500 });
  }
}
