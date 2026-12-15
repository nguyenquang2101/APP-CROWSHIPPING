import { requestsCod, validLoad } from "@/lib/parcel-guards";
export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { PARCEL_LIMITS } from "@/lib/hanoi-constants";
import { buildLegSummary, PROHIBITED_KEYWORDS } from "@/lib/relay";
import { PROTECTION_LIMITS } from "@/lib/protection";
import { computeOrderPricing } from "@/lib/pricing";
import {
  extractPhoneLast4,
  generateSecureTrackToken,
  generateUniqueTrackingCode,
  shouldReservePhysicalSlot,
} from "@/lib/escrow";
import { isValidEvidencePhotoUrl, withIdempotency } from "@/lib/order-state-machine";
import { dispatchMerchantWebhook } from "@/lib/merchant-webhook";
import { SERVICE_TIER_METADATA } from "@/lib/lockers/types";
import { encryptAccessCode } from "@/lib/lockers/vault";
import { isValidVietnamPhone, normalizeVietnamPhone } from "@/lib/legal-compliance";

const extraDropoffSchema = z.object({
  dropoffLockerId: z.string().min(1, "Vui lòng chọn tủ đích cho điểm trả thêm"),
  itemTitle: z.string().trim().min(4, "Mô tả kiện hàng thêm tối thiểu 4 ký tự").max(120),
  weightKg: z.number().positive("Trọng lượng phải lớn hơn 0 kg"),
  declaredValueVnd: z.number().int().min(20000).optional().default(200000),
  recipientName: z.string().trim().min(2, "Vui lòng nhập tên người nhận điểm thêm"),
  recipientPhone: z
    .string()
    .trim()
    .refine(
      isValidVietnamPhone,
      "SĐT người nhận ở điểm trả thêm không đúng chuẩn số Việt Nam (10 số, đầu 03/05/07/08/09)"
    ),
});

const createOrderSchema = z.object({
  pickupLockerId: z.string().min(1, "Vui lòng chọn Điểm gửi hàng"),
  dropoffLockerId: z.string().min(1, "Vui lòng chọn Điểm nhận hàng"),
  orderKind: z
    .enum(["CUSTOMER_DELIVERY", "INTER_STORE_TRANSFER"])
    .optional()
    .default("CUSTOMER_DELIVERY"),
  sourceBranchName: z.string().trim().max(120).optional().nullable(),
  destBranchName: z.string().trim().max(120).optional().nullable(),
  serviceTier: z.enum(["SAVER_BATCH", "DIRECT_EXPRESS"]).optional().default("SAVER_BATCH"),
  isRelay: z.boolean().optional().default(false),
  transferLockerId: z.string().optional().nullable(),
  itemTitle: z.string().trim().min(4, "Vui lòng mô tả tên kiện hàng (tối thiểu 4 ký tự)").max(120),
  itemCategory: z.enum(["BOOKS_DOCS", "ELECTRONICS_ACC", "FASHION", "COSMETICS", "GIFT_OTHER"]),
  weightKg: z.number().positive("Trọng lượng phải lớn hơn 0 kg"),
  lengthCm: z.number().int().positive(),
  widthCm: z.number().int().positive(),
  heightCm: z.number().int().positive(),
  declaredValueVnd: z.number().int().min(20000, "Giá trị khai báo tối thiểu 20.000đ"),
  protectionTier: z.enum(["BASIC", "PLUS"]).optional().default("BASIC"),
  invoiceProofUrl: z.string().trim().optional().nullable(),
  packagingConfirmed: z.boolean().optional().default(true),
  peakLevel: z.enum(["PEAK", "OFF_PEAK"]).default("OFF_PEAK"),
  recipientName: z.string().trim().min(2, "Vui lòng nhập tên người nhận cuối"),
  recipientPhone: z
    .string()
    .trim()
    .refine(
      isValidVietnamPhone,
      "Vui lòng nhập SĐT người nhận hợp lệ tại Việt Nam (10 số, bắt đầu bằng 03, 05, 07, 08, 09)"
    ),
  noProhibited: z.boolean(),
  noPerishableOrFlammable: z.boolean(),
  shockproofPacked: z.boolean(),
  externalPickupSlot: z.string().trim().max(32).optional().nullable(),
  externalPickupCode: z.string().trim().max(120).optional().nullable(),
  extraDropoffs: z
    .array(extraDropoffSchema)
    .max(2, "Tối đa 3 điểm trả trong 1 lượt đặt (khớp sức mang 3 kiện ≤ 2 kg của sinh viên)")
    .optional(),
});

function maskPhone(phone: string): string {
  const digits = normalizeVietnamPhone(phone).replace(/\D/g, "");
  if (digits.length < 7) return "090***0000";
  return `${digits.slice(0, 3)}***${digits.slice(-4)}`;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function randomSixDigits(): string {
  return String(crypto.randomInt(100000, 1000000));
}

interface ParcelSpec {
  dropoffLockerId: string;
  itemTitle: string;
  weightKg: number;
  declaredValueVnd: number;
  recipientName: string;
  recipientPhone: string;
  allowRelay: boolean;
}

export async function POST(request: Request) {
  const { user, error } = await requireRole(["MERCHANT"]);
  if (error) return error;

  return withIdempotency(request, user.id, "POST:/api/merchant/orders", async () => {
    try {
      const body = await request.json().catch(() => null);
      if (requestsCod(body))
        return NextResponse.json(
          { error: "UniWay chỉ nhận đơn 0đ COD. Hãy bỏ yêu cầu thu hộ." },
          { status: 400 },
        );
      const parsed = createOrderSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Thông tin đơn hàng không hợp lệ" },
          { status: 400 },
        );
      }

      const data = parsed.data;
      const extraDropoffs = data.extraDropoffs ?? [];

      // 1. Validate dimensions & checklist
      if (
        data.lengthCm > PARCEL_LIMITS.MAX_LENGTH_CM ||
        data.widthCm > PARCEL_LIMITS.MAX_WIDTH_CM ||
        data.heightCm > PARCEL_LIMITS.MAX_HEIGHT_CM
      ) {
        return NextResponse.json(
          {
            error: `Hệ thống chặn tự động: Kích thước ${data.lengthCm}×${data.widthCm}×${data.heightCm} cm vượt quá cỡ hộp giày tối đa (${PARCEL_LIMITS.MAX_LENGTH_CM}×${PARCEL_LIMITS.MAX_WIDTH_CM}×${PARCEL_LIMITS.MAX_HEIGHT_CM} cm).`,
          },
          { status: 400 },
        );
      }

      if (data.invoiceProofUrl && !isValidEvidencePhotoUrl(data.invoiceProofUrl)) {
        return NextResponse.json({ error: "Đường dẫn ảnh hóa đơn không hợp lệ" }, { status: 400 });
      }

      if (
        !data.noProhibited ||
        !data.noPerishableOrFlammable ||
        !data.shockproofPacked ||
        !data.packagingConfirmed
      ) {
        return NextResponse.json(
          {
            error:
              "Bắt buộc xác nhận đủ Checklist đóng gói 3 bước (hộp cứng, chống sốc kín, tem VOID) và cam kết không hàng cấm/tươi sống.",
          },
          { status: 400 },
        );
      }

      const parcelSpecs: ParcelSpec[] = [
        {
          dropoffLockerId: data.dropoffLockerId,
          itemTitle: data.itemTitle,
          weightKg: data.weightKg,
          declaredValueVnd: data.declaredValueVnd,
          recipientName: data.recipientName,
          recipientPhone: data.recipientPhone,
          allowRelay: extraDropoffs.length === 0 && data.isRelay,
        },
        ...extraDropoffs.map((extra) => ({
          dropoffLockerId: extra.dropoffLockerId,
          itemTitle: extra.itemTitle,
          weightKg: extra.weightKg,
          declaredValueVnd: extra.declaredValueVnd,
          recipientName: extra.recipientName,
          recipientPhone: extra.recipientPhone,
          allowRelay: false,
        })),
      ];

      if (!validLoad(parcelSpecs.map((parcel) => parcel.weightKg)))
        return NextResponse.json(
          { error: "Tổng trọng lượng các kiện cùng chuyến phải lớn hơn 0 và không vượt 2 kg." },
          { status: 400 },
        );

      if (data.serviceTier === "DIRECT_EXPRESS" && parcelSpecs.length > 1) {
        return NextResponse.json(
          {
            error:
              "Gói Giao thẳng Không Ghép Đơn chỉ áp dụng cho đơn đơn lẻ (1 điểm trả). Hãy chọn gói Tiết kiệm để gửi nhiều điểm trả cùng tuyến.",
          },
          { status: 400 },
        );
      }

      if (data.serviceTier === "DIRECT_EXPRESS" && data.isRelay) {
        return NextResponse.json(
          {
            error:
              "Gói Giao thẳng Không Ghép Đơn không áp dụng cho Tiếp sức 2 chặng. Vui lòng chọn gói Tiết kiệm khi gửi liên tuyến.",
          },
          { status: 400 },
        );
      }

      for (let idx = 0; idx < parcelSpecs.length; idx++) {
        const p = parcelSpecs[idx];
        const tag = parcelSpecs.length > 1 ? ` (Kiện #${idx + 1})` : "";
        if (p.weightKg > PARCEL_LIMITS.MAX_WEIGHT_KG) {
          return NextResponse.json(
            {
              error: `Hệ thống chặn tự động${tag}: Trọng lượng ${p.weightKg} kg vượt ngưỡng tối đa ≤ ${PARCEL_LIMITS.MAX_WEIGHT_KG} kg.`,
            },
            { status: 400 },
          );
        }
        if (p.declaredValueVnd > PROTECTION_LIMITS.MAX_DECLARED_VALUE_VND) {
          return NextResponse.json(
            {
              error: `Hệ thống chặn tự động${tag}: Giá trị khai báo vượt trần tối đa 2.000.000đ.`,
            },
            { status: 400 },
          );
        }
        const bannedHit = PROHIBITED_KEYWORDS.find((kw) => p.itemTitle.toLowerCase().includes(kw));
        if (bannedHit) {
          return NextResponse.json(
            {
              error: `Phát hiện hàng cấm / hạn chế${tag} ("${bannedHit}"). Hệ thống chặn tự động để đảm bảo an toàn trên Metro & Xe buýt.`,
            },
            { status: 400 },
          );
        }
        if (p.dropoffLockerId === data.pickupLockerId) {
          return NextResponse.json(
            { error: `Điểm gửi và điểm nhận phải khác nhau${tag}.` },
            { status: 400 },
          );
        }
      }

      const lockerIds = Array.from(
        new Set([
          data.pickupLockerId,
          ...parcelSpecs.map((p) => p.dropoffLockerId),
          ...(data.isRelay && data.transferLockerId ? [data.transferLockerId] : []),
        ]),
      );

      const lockersList = await prisma.smartLocker.findMany({
        where: { id: { in: lockerIds } },
      });
      const lockerMap = new Map(lockersList.map((l) => [l.id, l]));

      const pickupLocker = lockerMap.get(data.pickupLockerId);
      if (!pickupLocker || pickupLocker.status !== "ACTIVE") {
        return NextResponse.json(
          { error: "Điểm gửi hàng không tồn tại hoặc chưa hoạt động." },
          { status: 400 },
        );
      }

      const transferLocker =
        data.isRelay && data.transferLockerId
          ? (lockerMap.get(data.transferLockerId) ?? null)
          : null;

      if (data.isRelay && data.transferLockerId && (!transferLocker || transferLocker.status !== "ACTIVE")) {
        return NextResponse.json(
          { error: "Hub trung chuyển đã chọn hiện không hoạt động hoặc đang bảo trì. Vui lòng chọn Hub khác." },
          { status: 400 },
        );
      }

      const hasByolImmediateDeposit =
        pickupLocker.integrationMode === "PASSTHROUGH_BYOL" &&
        Boolean(data.externalPickupCode && data.externalPickupCode.trim().length >= 4);
      if (hasByolImmediateDeposit && parcelSpecs.length > 1) {
        return NextResponse.json(
          {
            error:
              "Không thể dùng chung 1 mã mở tủ thuê ngoài (BYOL) cho nhiều đơn hàng. Vui lòng bỏ trống ô mã tủ ngoài khi tạo lô nhiều điểm và nạp mã riêng cho từng đơn sau khi tạo.",
          },
          { status: 400 },
        );
      }
      const encryptedByolCode = hasByolImmediateDeposit
        ? encryptAccessCode(data.externalPickupCode!.trim())
        : null;

      const sharedBatchGroupId =
        parcelSpecs.length > 1 ? `BATCH-${crypto.randomInt(10000, 99999)}` : null;

      // Precompute route & canonical pricing for each parcel (charging BOTH pickup + dropoff + transfer fees!)
      const preparedParcels = parcelSpecs.map((spec) => {
        const dropoffLocker = lockerMap.get(spec.dropoffLockerId);
        if (!dropoffLocker || dropoffLocker.status !== "ACTIVE") {
          throw new HttpError(400, "Một điểm nhận hàng không tồn tại hoặc chưa hoạt động.");
        }

        const useRelay = Boolean(
          spec.allowRelay &&
            transferLocker &&
            transferLocker.status === "ACTIVE" &&
            transferLocker.id !== pickupLocker.id &&
            transferLocker.id !== dropoffLocker.id,
        );

        let transitMode: "METRO" | "BUS" = "BUS";
        let recommendedLine = "";
        let stationCount = 4;
        let leg1Data: ReturnType<typeof buildLegSummary> | null = null;
        let leg2Data: ReturnType<typeof buildLegSummary> | null = null;

        if (useRelay && transferLocker) {
          leg1Data = buildLegSummary(
            1,
            pickupLocker,
            transferLocker,
            spec.weightKg,
            data.peakLevel,
          );
          leg2Data = buildLegSummary(
            2,
            transferLocker,
            dropoffLocker,
            spec.weightKg,
            data.peakLevel,
          );
          transitMode =
            leg1Data.transitMode === "METRO" || leg2Data.transitMode === "METRO" ? "METRO" : "BUS";
          recommendedLine = `Tiếp sức 2 chặng: ${pickupLocker.shortName} → Hub ${transferLocker.shortName} → ${dropoffLocker.shortName}`;
          stationCount = leg1Data.stationCount + leg2Data.stationCount;
        } else if (
          pickupLocker.lineCode === dropoffLocker.lineCode &&
          (pickupLocker.lineCode === "2A" || pickupLocker.lineCode === "3")
        ) {
          transitMode = "METRO";
          recommendedLine = `Metro ${pickupLocker.lineCode} (${pickupLocker.shortName} → ${dropoffLocker.shortName})`;
          stationCount = Math.max(
            1,
            Math.abs((dropoffLocker.stationOrder ?? 1) - (pickupLocker.stationOrder ?? 1)),
          );
        } else {
          transitMode = "BUS";
          const pickupSet = new Set(pickupLocker.busLines.split(",").map((s) => s.trim()));
          const shared = dropoffLocker.busLines
            .split(",")
            .map((s) => s.trim())
            .filter((b) => b && pickupSet.has(b));
          recommendedLine =
            shared.length > 0
              ? `Buýt ${shared.slice(0, 2).join(" / ")} (${pickupLocker.shortName} → ${dropoffLocker.shortName})`
              : `Xe buýt / Liên tuyến (${pickupLocker.shortName} → ${dropoffLocker.shortName})`;
          const distKm = haversineKm(
            pickupLocker.lat,
            pickupLocker.lng,
            dropoffLocker.lat,
            dropoffLocker.lng,
          );
          stationCount = Math.max(2, Math.min(11, Math.round(distKm * 1.3)));
        }

        const pricing = computeOrderPricing({
          transitMode,
          stationCount,
          weightKg: spec.weightKg,
          peakLevel: data.peakLevel,
          serviceTier: data.serviceTier,
          isRelay: useRelay,
          declaredValueVnd: spec.declaredValueVnd,
          protectionTier: data.protectionTier,
          pickupLockerFeeVnd: pickupLocker.slotFeeVnd ?? 0,
          dropoffLockerFeeVnd: dropoffLocker.slotFeeVnd ?? 0,
          transferLockerFeeVnd: useRelay ? (transferLocker?.slotFeeVnd ?? 0) : 0,
        });

        const prefix = useRelay
          ? "UW-RL"
          : transitMode === "METRO"
            ? pickupLocker.lineCode === "2A"
              ? "UW-2A"
              : "UW-M3"
            : "UW-BS";

        return {
          spec,
          dropoffLocker,
          useRelay,
          transitMode,
          recommendedLine,
          stationCount,
          pricing,
          leg1Data,
          leg2Data,
          prefix,
        };
      });

      const totalMerchantFeeVnd = preparedParcels.reduce((s, p) => s + p.pricing.merchantFeeVnd, 0);
      const neededSize = data.lengthCm > 25 || data.heightCm > 10 ? "M" : "S";
      const reservesPhysicalSlot = shouldReservePhysicalSlot(pickupLocker.integrationMode);

      const createdOrders = await prisma.$transaction(async (tx) => {
        // A. Atomic Escrow Debit for the entire checkout
        const debited = await tx.user.updateMany({
          where: {
            id: user.id,
            walletBalance: { gte: totalMerchantFeeVnd },
          },
          data: {
            walletBalance: { decrement: totalMerchantFeeVnd },
            escrowBalance: { increment: totalMerchantFeeVnd },
          },
        });

        if (debited.count === 0) {
          throw new HttpError(
            402,
            `Số dư Ví tạm giữ không đủ (${totalMerchantFeeVnd.toLocaleString("vi-VN")}đ) hoặc giao dịch khác đang xử lý. Vui lòng nạp thêm tiền ví.`,
          );
        }

        const results = [];

        for (const item of preparedParcels) {
          let reservedSlotId: string | null = null;
          let reservedSlotSize: string = neededSize;
          let effectivePickupSlot =
            pickupLocker.integrationMode === "PUDO_COUNTER"
              ? "QUAY-01"
              : hasByolImmediateDeposit && data.externalPickupSlot?.trim()
                ? data.externalPickupSlot.trim().toUpperCase()
                : "BYOL-PENDING";

          // ONLY reserve physical LockerSlot for PARTNER_API smart lockers (NEVER leak slots on PUDO/BYOL!)
          if (reservesPhysicalSlot) {
            const candidateSlot =
              (await tx.lockerSlot.findFirst({
                where: { lockerId: pickupLocker.id, size: neededSize, status: "AVAILABLE" },
                orderBy: { slotCode: "asc" },
              })) ??
              (await tx.lockerSlot.findFirst({
                where: { lockerId: pickupLocker.id, size: "M", status: "AVAILABLE" },
                orderBy: { slotCode: "asc" },
              }));

            if (!candidateSlot) {
              throw new HttpError(
                409,
                `Điểm ${pickupLocker.shortName} vừa hết ngăn trống, vui lòng chọn trạm lân cận.`,
              );
            }
            reservedSlotId = candidateSlot.id;
            reservedSlotSize = candidateSlot.size;
            effectivePickupSlot = candidateSlot.slotCode;
          }

          const trackingCode = await generateUniqueTrackingCode(tx, item.prefix);
          const codeSuffix = trackingCode.split("-").pop() || randomSixDigits();
          const otpPickupMain = randomSixDigits();
          const otpDropoffMain = randomSixDigits();
          const initialStatus = hasByolImmediateDeposit ? "DEPOSITED_ORIGIN" : "CREATED";
          const serviceTierMeta = SERVICE_TIER_METADATA[item.pricing.effectiveServiceTier];

          const order = await tx.order.create({
            data: {
              trackingCode,
              merchantId: user.id,
              pickupLockerId: pickupLocker.id,
              dropoffLockerId: item.dropoffLocker.id,
              pickupSlotCode: effectivePickupSlot,
              isRelay: item.useRelay,
              transferLockerId: item.useRelay && transferLocker ? transferLocker.id : null,
              orderKind: data.orderKind,
              sourceBranchName:
                data.orderKind === "INTER_STORE_TRANSFER"
                  ? data.sourceBranchName || user.shopName || "Chi nhánh gửi"
                  : null,
              destBranchName:
                data.orderKind === "INTER_STORE_TRANSFER"
                  ? data.destBranchName || "Chi nhánh nhận"
                  : null,
              serviceTier: item.pricing.effectiveServiceTier,
              batchGroupId: sharedBatchGroupId,
              externalPickupSlot:
                hasByolImmediateDeposit && data.externalPickupSlot?.trim()
                  ? data.externalPickupSlot.trim().toUpperCase()
                  : null,
              externalPickupCode: encryptedByolCode,
              lockerFeeVnd: item.pricing.lockerFeeVnd,
              platformFeeVnd: item.pricing.platformFeeVnd,
              transitMode: item.transitMode,
              recommendedLine: item.recommendedLine,
              stationCount: item.stationCount,
              itemTitle: item.spec.itemTitle,
              itemCategory: data.itemCategory,
              weightKg: item.spec.weightKg,
              lengthCm: data.lengthCm,
              widthCm: data.widthCm,
              heightCm: data.heightCm,
              sizeCm: `${data.lengthCm} × ${data.widthCm} × ${data.heightCm} cm`,
              declaredValueVnd: item.spec.declaredValueVnd,
              protectionTier: data.protectionTier,
              protectionFeeVnd: item.pricing.protectionFeeVnd,
              invoiceProofUrl: data.invoiceProofUrl ?? null,
              packagingConfirmed: true,
              payoutStatus: "LOCKED",
              merchantFeeVnd: item.pricing.merchantFeeVnd,
              motorbikeCompareVnd: item.pricing.motorbikeCompareVnd,
              rewardVnd: item.pricing.rewardVnd,
              isZeroCod: true,
              isInsured: true,
              insurancePolicyNo:
                data.protectionTier === "PLUS"
                  ? `INS-PLUS-2026-${codeSuffix}`
                  : `INS-UW-2026-${codeSuffix}`,
              prohibitedChecked: true,
              extraTimeMin: item.stationCount >= 6 ? 6 : 5,
              peakLevel: data.peakLevel,
              crowdLevel: data.peakLevel === "PEAK" ? 4 : 2,
              co2SavedKg: item.pricing.co2SavedKg,
              sealCode: `VOID-${trackingCode}`,
              currentLat: pickupLocker.lat,
              currentLng: pickupLocker.lng,
              currentLocationLabel: pickupLocker.name,
              qrPickupCode: `PICK-${trackingCode}`,
              otpPickup: otpPickupMain,
              qrDropoffCode: `DROP-${trackingCode}`,
              otpDropoff: otpDropoffMain,
              recipientName: item.spec.recipientName,
              recipientPhoneMasked: maskPhone(item.spec.recipientPhone),
              recipientPhoneLast4: extractPhoneLast4(item.spec.recipientPhone),
              recipientOtp: randomSixDigits(),
              recipientPickupToken: generateSecureTrackToken(),
              status: initialStatus,
              depositedAt: hasByolImmediateDeposit ? new Date() : null,
              ...(item.useRelay && transferLocker && item.leg1Data && item.leg2Data
                ? {
                    legs: {
                      create: [
                        {
                          legNumber: 1,
                          originLockerId: pickupLocker.id,
                          destLockerId: transferLocker.id,
                          transitMode: item.leg1Data.transitMode,
                          recommendedLine: item.leg1Data.recommendedLine,
                          rewardVnd: item.pricing.leg1RewardVnd,
                          status: hasByolImmediateDeposit ? "OPEN" : "WAITING",
                          payoutStatus: "LOCKED",
                          pickupSlotCode: effectivePickupSlot,
                          qrPickupCode: `LEG1-PICK-${trackingCode}`,
                          otpPickup: otpPickupMain,
                          qrDropoffCode: `LEG1-DROP-${trackingCode}`,
                          otpDropoff: randomSixDigits(),
                        },
                        {
                          legNumber: 2,
                          originLockerId: transferLocker.id,
                          destLockerId: item.dropoffLocker.id,
                          transitMode: item.leg2Data.transitMode,
                          recommendedLine: item.leg2Data.recommendedLine,
                          rewardVnd: item.pricing.leg2RewardVnd,
                          status: "WAITING",
                          payoutStatus: "LOCKED",
                          qrPickupCode: `LEG2-PICK-${trackingCode}`,
                          otpPickup: randomSixDigits(),
                          qrDropoffCode: `LEG2-DROP-${trackingCode}`,
                          otpDropoff: otpDropoffMain,
                        },
                      ],
                    },
                  }
                : {}),
            },
            include: {
              pickupLocker: true,
              dropoffLocker: true,
              transferLocker: true,
              legs: {
                include: { originLocker: true, destLocker: true },
                orderBy: { legNumber: "asc" },
              },
            },
          });

          if (reservesPhysicalSlot && reservedSlotId) {
            const reservedSlot = await tx.lockerSlot.updateMany({
              where: { id: reservedSlotId, status: "AVAILABLE" },
              data: {
                status: "RESERVED",
                currentOrderId: order.id,
              },
            });
            if (reservedSlot.count === 0) {
              throw new HttpError(409, "Ngăn tủ vừa được sử dụng, vui lòng thử lại.");
            }

            const lockerUpdated = await tx.smartLocker.updateMany({
              where: {
                id: pickupLocker.id,
                status: "ACTIVE",
                availableSlots: { gte: 1 },
                ...(reservedSlotSize === "S"
                  ? { smallSlotsAvail: { gt: 0 } }
                  : { mediumSlotsAvail: { gt: 0 } }),
              },
              data: {
                availableSlots: { decrement: 1 },
                ...(reservedSlotSize === "S"
                  ? { smallSlotsAvail: { decrement: 1 } }
                  : { mediumSlotsAvail: { decrement: 1 } }),
              },
            });
            if (lockerUpdated.count === 0) {
              throw new HttpError(409, "Ngăn tủ vừa được sử dụng, vui lòng thử lại.");
            }
          }

          await tx.walletTransaction.create({
            data: {
              userId: user.id,
              orderId: order.id,
              type: "MERCHANT_ESCROW",
              status: "COMPLETED",
              amountVnd: -item.pricing.merchantFeeVnd,
              description: `Tạm giữ an toàn đơn ${trackingCode} (${serviceTierMeta.shortLabel} · SV ${item.pricing.rewardVnd.toLocaleString("vi-VN")}đ + Hạ tầng 2 đầu ${item.pricing.lockerFeeVnd.toLocaleString("vi-VN")}đ + Nền tảng & Bảo vệ ${(item.pricing.platformFeeVnd + item.pricing.protectionFeeVnd).toLocaleString("vi-VN")}đ)`,
            },
          });

          await tx.orderTrackingEvent.create({
            data: {
              orderId: order.id,
              eventCode: hasByolImmediateDeposit ? "DEPOSITED_AT_ORIGIN" : "ORDER_CREATED",
              title: hasByolImmediateDeposit
                ? `Shop đã nạp hàng & khóa mã mở tủ BYOL (${effectivePickupSlot})`
                : "Cửa hàng tạo đơn & giữ chỗ điểm gửi",
              description: hasByolImmediateDeposit
                ? `Mã mở tủ thuê ngoài đã được mã hóa an toàn và chỉ mở cho sinh viên nhận đơn này.`
                : `Đã tạm giữ an toàn ${item.pricing.merchantFeeVnd.toLocaleString("vi-VN")}đ và xuất tem ${order.sealCode}.`,
              locationName: pickupLocker.name,
              slotNumber: effectivePickupSlot,
              lat: pickupLocker.lat,
              lng: pickupLocker.lng,
              actorRole: "MERCHANT",
              actorName: user.shopName || user.fullName,
            },
          });

          if (hasByolImmediateDeposit) {
            await tx.orderCheckpoint.create({
              data: {
                orderId: order.id,
                stage: "MERCHANT_DEPOSIT",
                actorId: user.id,
                actorRole: "MERCHANT",
                photoUrl: "/demo/checkpoint-intact.svg",
                conditionStatus: "INTACT",
                note: `Nạp tủ thuê chuyển tiếp BYOL ngăn ${effectivePickupSlot} tại ${pickupLocker.shortName}.`,
              },
            });
          }

          results.push(order);
        }

        return results;
      });

      for (const createdOrder of createdOrders) {
        void dispatchMerchantWebhook({
          merchantId: user.id,
          orderId: createdOrder.id,
          event: "order.created",
          data: {
            trackingCode: createdOrder.trackingCode,
            status: createdOrder.status,
            serviceTier: createdOrder.serviceTier,
            batchGroupId: createdOrder.batchGroupId,
            isRelay: createdOrder.isRelay,
            pickupLocker: pickupLocker.code,
            dropoffLocker: createdOrder.dropoffLocker.code,
            merchantFeeVnd: createdOrder.merchantFeeVnd,
          },
        });
      }

      const sanitizedOrders = createdOrders.map(
        ({ externalPickupCode: _ec, externalDropoffCode: _ed, ...rest }) => ({
          ...rest,
          hasExternalPickupCode: Boolean(_ec),
          hasExternalDropoffCode: Boolean(_ed),
        }),
      );

      const primaryOrder = sanitizedOrders[0];
      const tierLabel =
        SERVICE_TIER_METADATA[primaryOrder.serviceTier as "SAVER_BATCH" | "DIRECT_EXPRESS"]
          ?.shortLabel ?? "Tiết kiệm";
      const message =
        sanitizedOrders.length > 1
          ? `Đã tạo thành công ${sanitizedOrders.length} đơn cùng tuyến (${sanitizedOrders.map((o) => o.trackingCode).join(", ")}) · Nhóm ${sharedBatchGroupId}!`
          : hasByolImmediateDeposit
            ? `Đã tạo đơn ${primaryOrder.trackingCode} & mã hóa mã tủ thuê ngoài (Ngăn ${primaryOrder.pickupSlotCode}) — đơn đã lên bảng tin Sinh viên!`
            : `Đã tạo đơn ${primaryOrder.trackingCode} (${tierLabel}) tại ${pickupLocker.shortName}!`;

      return NextResponse.json(
        {
          order: primaryOrder,
          orders: sanitizedOrders,
          batchGroupId: sharedBatchGroupId,
          message,
        },
        { status: 201 },
      );
    } catch (err) {
      if (err instanceof HttpError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      console.error("POST /api/merchant/orders error:", err);
      return NextResponse.json({ error: "Lỗi máy chủ khi tạo đơn hàng" }, { status: 500 });
    }
  });
}
