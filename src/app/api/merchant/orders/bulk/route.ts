import { requestsCod } from "@/lib/parcel-guards";
export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { PARCEL_LIMITS } from "@/lib/hanoi-constants";
import { PROTECTION_LIMITS } from "@/lib/protection";
import { computeOrderPricing, type OrderPricingBreakdown } from "@/lib/pricing";
import {
  extractPhoneLast4,
  generateSecureTrackToken,
  generateUniqueTrackingCode,
  shouldReservePhysicalSlot,
} from "@/lib/escrow";
import { withIdempotency } from "@/lib/order-state-machine";
import { evaluateRelaySuggestion, PROHIBITED_KEYWORDS } from "@/lib/relay";
import { isValidVietnamPhone, normalizeVietnamPhone } from "@/lib/legal-compliance";

export const dynamic = "force-dynamic";

const bulkRowSchema = z.object({
  pickupCode: z.string().trim().min(1),
  dropoffCode: z.string().trim().min(1),
  itemTitle: z.string().trim().min(3).max(120),
  itemCategory: z
    .enum(["BOOKS_DOCS", "ELECTRONICS_ACC", "FASHION", "COSMETICS", "GIFT_OTHER"])
    .optional()
    .default("BOOKS_DOCS"),
  weightKg: z.coerce.number().positive(),
  lengthCm: z.coerce.number().int().positive().optional().default(28),
  widthCm: z.coerce.number().int().positive().optional().default(20),
  heightCm: z.coerce.number().int().positive().optional().default(10),
  declaredValueVnd: z.coerce
    .number()
    .int()
    .min(20000)
    .max(PROTECTION_LIMITS.MAX_DECLARED_VALUE_VND, "Giá trị khai báo vượt trần tối đa 2.000.000đ")
    .optional()
    .default(300000),
  protectionTier: z.enum(["BASIC", "PLUS"]).optional(),
  recipientName: z.string().trim().min(2),
  recipientPhone: z
    .string()
    .trim()
    .refine(
      isValidVietnamPhone,
      "SĐT người nhận không đúng chuẩn số Việt Nam (10 số, đầu 03/05/07/08/09)"
    ),
  peakLevel: z.enum(["PEAK", "OFF_PEAK"]).optional().default("OFF_PEAK"),
});

const bulkPayloadSchema = z.object({
  dryRun: z.boolean().optional().default(false),
  rows: z
    .array(z.record(z.string(), z.unknown()))
    .min(1, "Danh sách CSV trống")
    .max(50, "Tối đa 50 đơn/lượt tải lên"),
});

function maskPhone(phone: string): string {
  const digits = normalizeVietnamPhone(phone).replace(/\D/g, "");
  if (digits.length < 7) return "090***0000";
  return `${digits.slice(0, 3)}***${digits.slice(-4)}`;
}

function randomSixDigits(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export async function POST(request: Request) {
  const { user, error } = await requireRole(["MERCHANT"]);
  if (error) return error;

  return withIdempotency(request, user.id, "POST:/api/merchant/orders/bulk", async () => {
    try {
      const body = await request.json().catch(() => ({}));
      if (requestsCod(body))
        return NextResponse.json(
          { error: "UniWay chỉ nhận đơn 0đ COD. Hãy bỏ yêu cầu thu hộ." },
          { status: 400 },
        );
      const parsedTop = bulkPayloadSchema.safeParse(body);
      if (!parsedTop.success) {
        return NextResponse.json(
          { error: parsedTop.error.issues[0]?.message || "Dữ liệu CSV không hợp lệ" },
          { status: 400 },
        );
      }

      const activeLockers = await prisma.smartLocker.findMany({
        where: { status: "ACTIVE" },
      });
      const lockerByCode = new Map(activeLockers.map((l) => [l.code.toUpperCase(), l]));

      const validatedRows: {
        rowIndex: number;
        valid: boolean;
        error?: string;
        pickupCode?: string;
        dropoffCode?: string;
        itemTitle?: string;
        weightKg?: number;
        isRelay?: boolean;
        transferCode?: string | null;
        merchantFeeVnd?: number;
        rewardVnd?: number;
        lockerFeeVnd?: number;
        platformFeeVnd?: number;
        protectionFeeVnd?: number;
        parsedData?: {
          row: z.infer<typeof bulkRowSchema>;
          pickup: (typeof activeLockers)[number];
          dropoff: (typeof activeLockers)[number];
          relay: ReturnType<typeof evaluateRelaySuggestion>;
          transitMode: "METRO" | "BUS";
          recommendedLine: string;
          stationCount: number;
          protectionTier: "BASIC" | "PLUS";
          pricing: OrderPricingBreakdown;
        };
      }[] = [];

      parsedTop.data.rows.forEach((rawRow, idx) => {
        const rowIndex = idx + 1;
        const parsedRow = bulkRowSchema.safeParse(rawRow);
        if (!parsedRow.success) {
          validatedRows.push({
            rowIndex,
            valid: false,
            error: parsedRow.error.issues
              .map((i) => `${i.path.join(".")}: ${i.message}`)
              .join("; "),
          });
          return;
        }

        const r = parsedRow.data;
        const pCode = r.pickupCode.toUpperCase();
        const dCode = r.dropoffCode.toUpperCase();
        const pickup = lockerByCode.get(pCode);
        const dropoff = lockerByCode.get(dCode);

        if (!pickup) {
          validatedRows.push({
            rowIndex,
            valid: false,
            pickupCode: pCode,
            dropoffCode: dCode,
            itemTitle: r.itemTitle,
            weightKg: r.weightKg,
            error: `Mã tủ gửi "${pCode}" không tồn tại hoặc chưa vận hành`,
          });
          return;
        }
        if (!dropoff) {
          validatedRows.push({
            rowIndex,
            valid: false,
            pickupCode: pCode,
            dropoffCode: dCode,
            itemTitle: r.itemTitle,
            weightKg: r.weightKg,
            error: `Mã tủ nhận "${dCode}" không tồn tại hoặc chưa vận hành`,
          });
          return;
        }
        if (pickup.id === dropoff.id) {
          validatedRows.push({
            rowIndex,
            valid: false,
            pickupCode: pCode,
            dropoffCode: dCode,
            itemTitle: r.itemTitle,
            weightKg: r.weightKg,
            error: "Tủ gửi và tủ nhận không được trùng nhau",
          });
          return;
        }
        if (r.weightKg > PARCEL_LIMITS.MAX_WEIGHT_KG) {
          validatedRows.push({
            rowIndex,
            valid: false,
            pickupCode: pCode,
            dropoffCode: dCode,
            itemTitle: r.itemTitle,
            weightKg: r.weightKg,
            error: `Trọng lượng ${r.weightKg} kg vượt giới hạn ≤ ${PARCEL_LIMITS.MAX_WEIGHT_KG} kg`,
          });
          return;
        }
        if (
          r.lengthCm > PARCEL_LIMITS.MAX_LENGTH_CM ||
          r.widthCm > PARCEL_LIMITS.MAX_WIDTH_CM ||
          r.heightCm > PARCEL_LIMITS.MAX_HEIGHT_CM
        ) {
          validatedRows.push({
            rowIndex,
            valid: false,
            pickupCode: pCode,
            dropoffCode: dCode,
            itemTitle: r.itemTitle,
            weightKg: r.weightKg,
            error: `Kích thước ${r.lengthCm}×${r.widthCm}×${r.heightCm} cm vượt cỡ hộp giày 35×25×15 cm`,
          });
          return;
        }
        const bannedHit = PROHIBITED_KEYWORDS.find((kw) => r.itemTitle.toLowerCase().includes(kw));
        if (bannedHit) {
          validatedRows.push({
            rowIndex,
            valid: false,
            pickupCode: pCode,
            dropoffCode: dCode,
            itemTitle: r.itemTitle,
            weightKg: r.weightKg,
            error: `Phát hiện hàng cấm/hạn chế ("${bannedHit}")`,
          });
          return;
        }

        const relay = evaluateRelaySuggestion({
          pickup,
          dropoff,
          allLockers: activeLockers,
          weightKg: r.weightKg,
          peakLevel: r.peakLevel,
        });

        const useRelay = Boolean(
          relay.suggested && relay.recommendedHub && relay.leg1 && relay.leg2,
        );
        const transferLocker = useRelay
          ? lockerByCode.get(relay.recommendedHub!.code.toUpperCase())
          : null;

        let transitMode: "METRO" | "BUS" = "BUS";
        let recommendedLine = "";
        let stationCount = 5;

        if (useRelay && relay.recommendedHub && relay.leg1 && relay.leg2) {
          transitMode =
            relay.leg1.transitMode === "METRO" || relay.leg2.transitMode === "METRO"
              ? "METRO"
              : "BUS";
          recommendedLine = `Tiếp sức 2 chặng: ${pickup.shortName} → Hub ${relay.recommendedHub.shortName} → ${dropoff.shortName}`;
          stationCount = relay.leg1.stationCount + relay.leg2.stationCount;
        } else if (
          pickup.lineCode === dropoff.lineCode &&
          (pickup.lineCode === "2A" || pickup.lineCode === "3")
        ) {
          transitMode = "METRO";
          recommendedLine = `Metro ${pickup.lineCode} (${pickup.shortName} → ${dropoff.shortName})`;
          stationCount = Math.max(
            1,
            Math.abs((dropoff.stationOrder ?? 1) - (pickup.stationOrder ?? 1)),
          );
        } else {
          transitMode = "BUS";
          recommendedLine = `Xe buýt (${pickup.shortName} → ${dropoff.shortName})`;
          stationCount = 5;
        }

        const protectionTier: "BASIC" | "PLUS" =
          r.protectionTier ??
          (r.declaredValueVnd > PROTECTION_LIMITS.BASIC_COVERAGE_CAP_VND ? "PLUS" : "BASIC");

        const pricing = computeOrderPricing({
          transitMode,
          stationCount,
          weightKg: r.weightKg,
          peakLevel: r.peakLevel,
          serviceTier: "SAVER_BATCH",
          isRelay: useRelay,
          declaredValueVnd: r.declaredValueVnd,
          protectionTier,
          pickupLockerFeeVnd: pickup.slotFeeVnd ?? 0,
          dropoffLockerFeeVnd: dropoff.slotFeeVnd ?? 0,
          transferLockerFeeVnd: transferLocker?.slotFeeVnd ?? 0,
        });

        validatedRows.push({
          rowIndex,
          valid: true,
          pickupCode: pCode,
          dropoffCode: dCode,
          itemTitle: r.itemTitle,
          weightKg: r.weightKg,
          isRelay: useRelay,
          transferCode: useRelay ? (relay.recommendedHub?.code ?? null) : null,
          merchantFeeVnd: pricing.merchantFeeVnd,
          rewardVnd: pricing.rewardVnd,
          lockerFeeVnd: pricing.lockerFeeVnd,
          platformFeeVnd: pricing.platformFeeVnd,
          protectionFeeVnd: pricing.protectionFeeVnd,
          parsedData: {
            row: r,
            pickup,
            dropoff,
            relay,
            transitMode,
            recommendedLine,
            stationCount,
            protectionTier,
            pricing,
          },
        });
      });

      const validItems = validatedRows.filter((v) => v.valid && v.parsedData);
      const invalidItems = validatedRows.filter((v) => !v.valid);
      const totalFeeVnd = validItems.reduce((s, v) => s + (v.merchantFeeVnd ?? 0), 0);

      if (parsedTop.data.dryRun) {
        return NextResponse.json({
          dryRun: true,
          totalRows: validatedRows.length,
          validCount: validItems.length,
          invalidCount: invalidItems.length,
          totalFeeVnd,
          rows: validatedRows.map(({ parsedData: _unused, ...rest }) => rest),
        });
      }

      if (validItems.length === 0) {
        return NextResponse.json(
          {
            error:
              "Không có dòng hợp lệ nào để tạo đơn. Vui lòng kiểm tra lỗi trọng lượng ≤ 2 kg, giá trị ≤ 2 triệu hoặc mã trạm.",
            rows: validatedRows.map(({ parsedData: _unused, ...rest }) => rest),
          },
          { status: 400 },
        );
      }

      const createdOrders = await prisma.$transaction(async (tx) => {
        const debited = await tx.user.updateMany({
          where: { id: user.id, walletBalance: { gte: totalFeeVnd } },
          data: {
            walletBalance: { decrement: totalFeeVnd },
            escrowBalance: { increment: totalFeeVnd },
          },
        });

        if (debited.count === 0) {
          throw new HttpError(
            402,
            `Số dư Ví tạm giữ không đủ tổng cước ${totalFeeVnd.toLocaleString("vi-VN")}đ cho ${validItems.length} đơn hàng loạt.`,
          );
        }

        const createdList = [];
        for (const item of validItems) {
          const d = item.parsedData!;
          const neededSize = d.row.lengthCm > 25 || d.row.heightCm > 10 ? "M" : "S";
          const reservesPhysical = shouldReservePhysicalSlot(d.pickup.integrationMode);

          let freeSlotId: string | null = null;
          let freeSlotSize = neededSize;
          let pickupSlotCode =
            d.pickup.integrationMode === "PUDO_COUNTER" ? "QUAY-01" : "BYOL-PENDING";

          if (reservesPhysical) {
            const freeSlot =
              (await tx.lockerSlot.findFirst({
                where: { lockerId: d.pickup.id, size: neededSize, status: "AVAILABLE" },
                orderBy: { slotCode: "asc" },
              })) ??
              (await tx.lockerSlot.findFirst({
                where: { lockerId: d.pickup.id, size: "M", status: "AVAILABLE" },
                orderBy: { slotCode: "asc" },
              }));

            if (!freeSlot) {
              throw new HttpError(
                409,
                `Dòng #${item.rowIndex}: Trạm ${d.pickup.shortName} đã hết ngăn trống.`,
              );
            }
            freeSlotId = freeSlot.id;
            freeSlotSize = freeSlot.size;
            pickupSlotCode = freeSlot.slotCode;
          }

          const useRelay = Boolean(
            d.relay.suggested && d.relay.recommendedHub && d.relay.leg1 && d.relay.leg2,
          );
          const prefix = useRelay
            ? "UW-RL"
            : d.transitMode === "METRO"
              ? d.pickup.lineCode === "2A"
                ? "UW-2A"
                : "UW-M3"
              : "UW-BS";
          const trackingCode = await generateUniqueTrackingCode(tx, prefix);
          const suffix = trackingCode.split("-").pop() || randomSixDigits();
          const otpPickupMain = randomSixDigits();
          const otpDropoffMain = randomSixDigits();

          const order = await tx.order.create({
            data: {
              trackingCode,
              merchantId: user.id,
              pickupLockerId: d.pickup.id,
              dropoffLockerId: d.dropoff.id,
              pickupSlotCode,
              isRelay: useRelay,
              transferLockerId: useRelay ? d.relay.recommendedHub!.id : null,
              serviceTier: d.pricing.effectiveServiceTier,
              lockerFeeVnd: d.pricing.lockerFeeVnd,
              platformFeeVnd: d.pricing.platformFeeVnd,
              protectionTier: d.protectionTier,
              protectionFeeVnd: d.pricing.protectionFeeVnd,
              transitMode: d.transitMode,
              recommendedLine: d.recommendedLine,
              stationCount: d.stationCount,
              itemTitle: d.row.itemTitle,
              itemCategory: d.row.itemCategory,
              weightKg: d.row.weightKg,
              lengthCm: d.row.lengthCm,
              widthCm: d.row.widthCm,
              heightCm: d.row.heightCm,
              sizeCm: `${d.row.lengthCm} × ${d.row.widthCm} × ${d.row.heightCm} cm`,
              declaredValueVnd: d.row.declaredValueVnd,
              merchantFeeVnd: d.pricing.merchantFeeVnd,
              motorbikeCompareVnd: d.pricing.motorbikeCompareVnd,
              rewardVnd: d.pricing.rewardVnd,
              isZeroCod: true,
              isInsured: true,
              insurancePolicyNo:
                d.protectionTier === "PLUS" ? `INS-PLUS-2026-${suffix}` : `INS-UW-2026-${suffix}`,
              prohibitedChecked: true,
              extraTimeMin: 6,
              peakLevel: d.row.peakLevel,
              crowdLevel: d.row.peakLevel === "PEAK" ? 4 : 2,
              co2SavedKg: d.pricing.co2SavedKg,
              sealCode: `VOID-${trackingCode}`,
              currentLat: d.pickup.lat,
              currentLng: d.pickup.lng,
              currentLocationLabel: d.pickup.name,
              qrPickupCode: `PICK-${trackingCode}`,
              otpPickup: otpPickupMain,
              qrDropoffCode: `DROP-${trackingCode}`,
              otpDropoff: otpDropoffMain,
              recipientName: d.row.recipientName,
              recipientPhoneMasked: maskPhone(d.row.recipientPhone),
              recipientPhoneLast4: extractPhoneLast4(d.row.recipientPhone),
              recipientOtp: randomSixDigits(),
              recipientPickupToken: generateSecureTrackToken(),
              status: "CREATED",
              ...(useRelay && d.relay.recommendedHub && d.relay.leg1 && d.relay.leg2
                ? {
                    legs: {
                      create: [
                        {
                          legNumber: 1,
                          originLockerId: d.pickup.id,
                          destLockerId: d.relay.recommendedHub.id,
                          transitMode: d.relay.leg1.transitMode,
                          recommendedLine: d.relay.leg1.recommendedLine,
                          rewardVnd: d.pricing.leg1RewardVnd,
                          status: "WAITING",
                          payoutStatus: "LOCKED",
                          pickupSlotCode,
                          qrPickupCode: `LEG1-PICK-${trackingCode}`,
                          otpPickup: otpPickupMain,
                          qrDropoffCode: `LEG1-DROP-${trackingCode}`,
                          otpDropoff: randomSixDigits(),
                        },
                        {
                          legNumber: 2,
                          originLockerId: d.relay.recommendedHub.id,
                          destLockerId: d.dropoff.id,
                          transitMode: d.relay.leg2.transitMode,
                          recommendedLine: d.relay.leg2.recommendedLine,
                          rewardVnd: d.pricing.leg2RewardVnd,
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
            select: {
              id: true,
              trackingCode: true,
              itemTitle: true,
              pickupSlotCode: true,
              merchantFeeVnd: true,
              rewardVnd: true,
              lockerFeeVnd: true,
              platformFeeVnd: true,
              protectionFeeVnd: true,
              isRelay: true,
            },
          });

          if (reservesPhysical && freeSlotId) {
            const slotClaim = await tx.lockerSlot.updateMany({
              where: { id: freeSlotId, status: "AVAILABLE" },
              data: { status: "RESERVED", currentOrderId: order.id },
            });
            if (slotClaim.count === 0) {
              throw new HttpError(409, "Ngăn tủ vừa được người khác giữ, vui lòng thử lại.");
            }

            const held = await tx.smartLocker.updateMany({
              where: {
                id: d.pickup.id,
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
            if (!held.count)
              throw new HttpError(409, "Ngăn tủ đã hết chỗ. Vui lòng chọn điểm khác.");
          }

          await tx.orderTrackingEvent.create({
            data: {
              orderId: order.id,
              eventCode: "ORDER_CREATED",
              title: "Cửa hàng tạo đơn hàng loạt CSV & giữ chỗ điểm gửi",
              description: `Đã tạm giữ an toàn ${d.pricing.merchantFeeVnd.toLocaleString("vi-VN")}đ và xuất tem VOID-${trackingCode}.`,
              locationName: d.pickup.name,
              slotNumber: pickupSlotCode,
              lat: d.pickup.lat,
              lng: d.pickup.lng,
              actorRole: "MERCHANT",
              actorName: user.shopName || user.fullName,
            },
          });

          createdList.push(order);
        }

        await tx.walletTransaction.create({
          data: {
            userId: user.id,
            type: "MERCHANT_ESCROW",
            status: "COMPLETED",
            amountVnd: -totalFeeVnd,
            description: `Tạm giữ tạo hàng loạt CSV ${createdList.length} đơn hàng (${createdList
              .map((o) => o.trackingCode)
              .slice(0, 3)
              .join(", ")}${createdList.length > 3 ? "..." : ""})`,
          },
        });

        return createdList;
      }, { timeout: 25000 });

      return NextResponse.json(
        {
          createdCount: createdOrders.length,
          skippedInvalidCount: invalidItems.length,
          totalFeeVnd,
          orders: createdOrders,
          rows: validatedRows.map(({ parsedData: _unused, ...rest }) => rest),
          message: `Đã tạo thành công ${createdOrders.length} đơn hàng loạt từ CSV (Tổng tạm giữ ${totalFeeVnd.toLocaleString("vi-VN")}đ)${invalidItems.length > 0 ? ` · Bỏ qua ${invalidItems.length} dòng lỗi.` : "!"}`,
        },
        { status: 201 },
      );
    } catch (err) {
      if (err instanceof HttpError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      console.error("POST /api/merchant/orders/bulk error:", err);
      return NextResponse.json({ error: "Lỗi tạo đơn hàng loạt CSV" }, { status: 500 });
    }
  });
}
