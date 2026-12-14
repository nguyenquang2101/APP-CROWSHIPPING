export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { getLockerAdapter } from "@/lib/lockers/registry";
import { PICKUP_DEADLINE_HOURS } from "@/lib/tracking";
import { PROTECTION_LIMITS, computeNextTrustTier, getTrustTierSpec } from "@/lib/protection";
import { maybeCreditMutualReferralBonus } from "@/lib/global-playbook";
import { sendNotification } from "@/lib/notify";
import { assertOrderTransition, StateTransitionError } from "@/lib/order-state-machine";
import { settleMerchantEscrow } from "@/lib/escrow";

const handoverSchema = z.object({
  stationCode: z.string().trim().min(1, "Vui lòng chọn điểm quầy PUDO"),
  actionType: z.enum(["RECEIVE_CUSTODY", "RELEASE_HANDOVER"]),
  codeInput: z.string().trim().min(4, "Vui lòng quét QR hoặc nhập mã đơn / OTP"),
  note: z.string().trim().max(240).optional(),
});

export async function POST(request: Request) {
  try {
    const auth = await requireRole(["PUDO_PARTNER", "ADMIN"]);
    if (auth.error) return auth.error;
    const { user } = auth;

    const body = await request.json().catch(() => null);
    const parsed = handoverSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu xác nhận không hợp lệ" },
        { status: 400 }
      );
    }

    const { stationCode, actionType, codeInput, note } = parsed.data;

    const station = await prisma.smartLocker.findUnique({ where: { code: stationCode } });
    if (!station || station.integrationMode !== "PUDO_COUNTER") {
      return NextResponse.json(
        { error: "Trạm đã chọn không phải Điểm Ký gửi Đối tác PUDO" },
        { status: 400 }
      );
    }

    // Server-side ownership check: a PUDO_PARTNER can only operate stations they manage
    if (
      user.role === "PUDO_PARTNER" &&
      station.partnerManagerId !== user.id
    ) {
      return NextResponse.json(
        { error: "Bạn không phải chủ quầy quản lý Điểm Ký gửi PUDO này." },
        { status: 403 }
      );
    }

    const adapter = getLockerAdapter(station.provider, station.integrationMode);
    const verified = await adapter.verifyAccessCode({
      stationCode: station.code,
      codeInput,
      purpose: actionType === "RECEIVE_CUSTODY" ? "DEPOSIT" : "STUDENT_PICKUP",
    });

    if (!verified.valid || !verified.orderId) {
      return NextResponse.json(
        { error: "Không tìm thấy đơn hàng khớp mã QR / OTP tại quầy PUDO này." },
        { status: 404 }
      );
    }

    const commissionVnd = station.slotFeeVnd > 0 ? station.slotFeeVnd : 2000;
    const beneficiaryId = station.partnerManagerId || user.id;
    const partnerLabel = user.shopName || user.fullName;

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: verified.orderId },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
          student: {
            select: {
              id: true,
              fullName: true,
              trustTier: true,
              trustScore: true,
              completedOrders: true,
              safeDeliveryStreak: true,
            },
          },
        },
      });
      if (!order) throw new HttpError(404, "Không tìm thấy đơn hàng.");

      const now = new Date();
      const atPickup = order.pickupLockerId === station.id;
      const atDropoff =
        order.dropoffLockerId === station.id ||
        (order.status === "REROUTING_FALLBACK" && order.fallbackLockerId === station.id);

      // ----------------------------------------------------------------------
      // ACTION 1: RECEIVE_CUSTODY ("Xác nhận nhận giữ hàng" from Shop or Student)
      // ----------------------------------------------------------------------
      if (actionType === "RECEIVE_CUSTODY") {
        // 1A. Shop drops parcel at PUDO origin counter (CREATED -> DEPOSITED_ORIGIN)
        if (atPickup && order.status === "CREATED") {
          assertOrderTransition(order.status, "DEPOSITED_ORIGIN", "PUDO_DEPOSIT_ORIGIN");

          const claimed = await tx.order.updateMany({
            where: { id: order.id, status: "CREATED" },
            data: {
              status: "DEPOSITED_ORIGIN",
              depositedAt: now,
              pickupSlotCode: "QUAY-01",
              currentLat: station.lat,
              currentLng: station.lng,
              currentLocationLabel: `Đang giữ tại Quầy PUDO ${station.shortName}`,
            },
          });
          if (claimed.count === 0) {
            throw new HttpError(409, "Đơn này đã được nhận giữ tại quầy trước đó.");
          }

          if (order.isRelay) {
            await tx.orderLeg.updateMany({
              where: { orderId: order.id, legNumber: 1, status: "WAITING" },
              data: { status: "OPEN", pickupSlotCode: "QUAY-01" },
            });
          }

          await tx.orderCheckpoint.create({
            data: {
              orderId: order.id,
              stage: "MERCHANT_DEPOSIT",
              actorId: user.id,
              actorRole: "MERCHANT",
              photoUrl: "/demo/checkpoint-intact.svg",
              conditionStatus: "INTACT",
              note: note || `Quầy PUDO ${station.shortName} đã kiểm tra hộp & nhận giữ hàng từ Cửa hàng.`,
            },
          });
          await tx.lockerAuditLog.create({
            data: {
              lockerId: station.id,
              slotCode: "QUAY-01",
              orderId: order.id,
              actorId: user.id,
              actorRole: "PUDO_PARTNER",
              action: "DEPOSIT_ORIGIN",
              note: `Quầy PUDO ${partnerLabel} quét QR xác nhận nhận giữ đơn ${order.trackingCode} từ Shop.`,
            },
          });
          await tx.orderTrackingEvent.create({
            data: {
              orderId: order.id,
              eventCode: "DEPOSITED_AT_ORIGIN",
              title: `Quầy PUDO ${station.shortName} đã nhận giữ hàng`,
              description: "Chủ quầy đối tác đã quét QR kiểm tra tem niêm phong, sẵn sàng cho sinh viên tới lấy.",
              locationName: station.name,
              slotNumber: "QUAY-01",
              lat: station.lat,
              lng: station.lng,
              actorRole: "SYSTEM",
              actorName: partnerLabel,
            },
          });

          return {
            trackingCode: order.trackingCode,
            newStatus: "DEPOSITED_ORIGIN",
            commissionCreditedVnd: 0,
            merchantId: order.merchantId,
            studentId: order.studentId,
            message: `Đã xác nhận nhận giữ đơn ${order.trackingCode} tại quầy ${station.shortName}. Đơn đã lên bảng tin Sinh viên!`,
          };
        }

        // 1B. Student hands parcel to PUDO destination counter — STRICTLY requires IN_TRANSIT or REROUTING_FALLBACK (NO PICKED_UP bypass!)
        if (atDropoff && order.status === "PICKED_UP") {
          throw new HttpError(
            409,
            "Sinh viên cần hoàn tất Bước 2 (chụp ảnh kiểm tra tem niêm phong Mốc 2) trên App trước khi bàn giao tại Quầy PUDO."
          );
        }

        if (atDropoff && ["IN_TRANSIT", "REROUTING_FALLBACK"].includes(order.status)) {
          assertOrderTransition(order.status, "DROPPED_OFF_DEST", "PUDO_DROPOFF_DEST");

          const claimed = await tx.order.updateMany({
            where: { id: order.id, status: order.status },
            data: {
              status: "DROPPED_OFF_DEST",
              dropoffLockerId: station.id,
              droppedOffAt: now,
              depositedAtDestAt: now,
              pickupDeadlineAt: new Date(now.getTime() + PICKUP_DEADLINE_HOURS * 3600 * 1000),
              dropoffSlotCode: "QUAY-01",
              currentLat: station.lat,
              currentLng: station.lng,
              currentLocationLabel: `Đã tới Quầy PUDO ${station.shortName} · Chờ khách lấy`,
              gpsActive: false,
              estimatedArrivalAt: null,
            },
          });
          if (claimed.count === 0) {
            throw new HttpError(409, "Đơn hàng này đã được nhận bàn giao tại quầy đích trước đó.");
          }

          await tx.orderCheckpoint.create({
            data: {
              orderId: order.id,
              stage: "STUDENT_DROPOFF",
              actorId: order.studentId,
              actorRole: "STUDENT",
              photoUrl: "/demo/checkpoint-intact.svg",
              conditionStatus: "INTACT",
              note: note || `Quầy PUDO ${station.shortName} đã nhận giữ kiện từ Sinh viên, hộp nguyên vẹn.`,
            },
          });
          await tx.lockerAuditLog.create({
            data: {
              lockerId: station.id,
              slotCode: "QUAY-01",
              orderId: order.id,
              actorId: user.id,
              actorRole: "PUDO_PARTNER",
              action: "STUDENT_DROPOFF",
              note: `Quầy PUDO ${partnerLabel} quét QR nhận giữ đơn ${order.trackingCode} từ Sinh viên.`,
            },
          });
          await tx.orderTrackingEvent.create({
            data: {
              orderId: order.id,
              eventCode: "DROPPED_AT_DEST",
              title: `Quầy PUDO ${station.shortName} đã nhận giữ — Chờ khách ra lấy`,
              description: `Kiện đã bàn giao an toàn tại quầy đối tác. Khách đọc OTP để nhận trong 48 giờ.`,
              locationName: station.name,
              slotNumber: "QUAY-01",
              lat: station.lat,
              lng: station.lng,
              actorRole: "SYSTEM",
              actorName: partnerLabel,
            },
          });

          if (order.student) {
            const tierSpec = getTrustTierSpec(order.student.trustTier);
            if (tierSpec.instantPayout) {
              const nextCompleted = order.student.completedOrders + 1;
              const nextStreak = order.student.safeDeliveryStreak + 1;
              const hitBonus = nextStreak >= PROTECTION_LIMITS.SAFE_STREAK_TARGET;
              const bonusVnd = hitBonus ? PROTECTION_LIMITS.SAFE_STREAK_BONUS_VND : 0;
              const nextScore = Math.min(100, Number((order.student.trustScore + 0.5).toFixed(1)));
              const nextTier = computeNextTrustTier(nextCompleted, nextScore);
              await tx.user.update({
                where: { id: order.student.id },
                data: {
                  walletBalance: { increment: order.rewardVnd + bonusVnd },
                  totalCo2Saved: { increment: order.co2SavedKg },
                  completedOrders: { increment: 1 },
                  safeDeliveryStreak: hitBonus ? 0 : nextStreak,
                  trustScore: nextScore,
                  trustTier: nextTier,
                },
              });
              await tx.order.update({ where: { id: order.id }, data: { payoutStatus: "RELEASED" } });
              await tx.walletTransaction.create({
                data: {
                  userId: order.student.id,
                  orderId: order.id,
                  type: "STUDENT_REWARD",
                  status: "COMPLETED",
                  amountVnd: order.rewardVnd,
                  description: `Thù lao tức thì đơn ${order.trackingCode} (bàn giao Quầy PUDO ${station.shortName})`,
                },
              });
            } else {
              await tx.user.update({
                where: { id: order.student.id },
                data: {
                  pendingBalance: { increment: order.rewardVnd },
                  totalCo2Saved: { increment: order.co2SavedKg },
                  completedOrders: { increment: 1 },
                },
              });
              await tx.order.update({
                where: { id: order.id },
                data: {
                  payoutStatus: "PENDING_HOLD",
                  payoutReleaseAt: new Date(
                    now.getTime() + PROTECTION_LIMITS.HOLD_RELEASE_HOURS * 3600 * 1000
                  ),
                },
              });
              await tx.walletTransaction.create({
                data: {
                  userId: order.student.id,
                  orderId: order.id,
                  type: "STUDENT_REWARD",
                  status: "PENDING",
                  amountVnd: order.rewardVnd,
                  description: `Tạm giữ 2h đơn ${order.trackingCode} (bàn giao Quầy PUDO ${station.shortName})`,
                },
              });
            }

            await maybeCreditMutualReferralBonus(tx, order.student.id, order.id, order.trackingCode);
          }

          return {
            trackingCode: order.trackingCode,
            newStatus: "DROPPED_OFF_DEST",
            commissionCreditedVnd: 0,
            merchantId: order.merchantId,
            studentId: order.studentId,
            message: `Đã nhận giữ đơn ${order.trackingCode} từ Sinh viên tại quầy ${station.shortName}!`,
          };
        }

        throw new HttpError(
          409,
          `Đơn ${order.trackingCode} đang ở trạng thái "${order.status}", chưa phù hợp thao tác Nhận giữ hàng tại quầy ${station.shortName}.`
        );
      }

      // ----------------------------------------------------------------------
      // ACTION 2: RELEASE_HANDOVER ("Xác nhận đã bàn giao" -> +2,000đ PUDO Commission!)
      // ----------------------------------------------------------------------
      // 2A. Release from PUDO origin counter to Matched Student ONLY (MATCHED -> PICKED_UP)
      if (atPickup && order.status === "MATCHED" && order.studentId) {
        assertOrderTransition(order.status, "PICKED_UP", "PUDO_RELEASE_STUDENT");

        const claimed = await tx.order.updateMany({
          where: { id: order.id, status: "MATCHED" },
          data: {
            status: "PICKED_UP",
            pickedUpAt: now,
            currentLat: station.lat,
            currentLng: station.lng,
            currentLocationLabel: `Sinh viên đã nhận hàng tại Quầy PUDO ${station.shortName}`,
          },
        });
        if (claimed.count === 0) {
          throw new HttpError(409, "Đơn này vừa được bàn giao trước đó.");
        }

        await tx.user.update({
          where: { id: beneficiaryId },
          data: { walletBalance: { increment: commissionVnd } },
        });
        await tx.walletTransaction.create({
          data: {
            userId: beneficiaryId,
            orderId: order.id,
            type: "PUDO_COMMISSION",
            status: "COMPLETED",
            amountVnd: commissionVnd,
            description: `Hoa hồng giữ & bàn giao đơn ${order.trackingCode} cho Sinh viên tại ${station.shortName}`,
          },
        });
        await tx.lockerAuditLog.create({
          data: {
            lockerId: station.id,
            slotCode: order.pickupSlotCode || "QUAY-01",
            orderId: order.id,
            actorId: user.id,
            actorRole: "PUDO_PARTNER",
            action: "STUDENT_PICKUP",
            note: `Quầy PUDO ${partnerLabel} bàn giao đơn ${order.trackingCode} cho Sinh viên (+${commissionVnd.toLocaleString("vi-VN")}đ hoa hồng).`,
          },
        });
        await tx.orderTrackingEvent.create({
          data: {
            orderId: order.id,
            eventCode: "PICKED_UP_ORIGIN",
            title: `Quầy PUDO ${station.shortName} đã bàn giao hàng cho Sinh viên`,
            description: note || "Chủ quầy đối tác đã quét QR xác nhận bàn giao kiện nguyên vẹn.",
            locationName: station.name,
            slotNumber: order.pickupSlotCode || "QUAY-01",
            lat: station.lat,
            lng: station.lng,
            actorRole: "STUDENT",
            actorName: order.student?.fullName || "Sinh viên UniWay",
          },
        });

        return {
          trackingCode: order.trackingCode,
          newStatus: "PICKED_UP",
          commissionCreditedVnd: commissionVnd,
          merchantId: order.merchantId,
          studentId: order.studentId,
          message: `Đã bàn giao đơn ${order.trackingCode} cho Sinh viên! Tự động cộng +${commissionVnd.toLocaleString("vi-VN")}đ hoa hồng vào ví Quầy PUDO.`,
        };
      }

      // 2B. Release from PUDO destination counter to Final Recipient / Proxy (DROPPED_OFF_DEST -> COMPLETED)
      if (atDropoff && order.status === "DROPPED_OFF_DEST") {
        assertOrderTransition(order.status, "COMPLETED", "PUDO_RELEASE_RECIPIENT");

        const isProxy = Boolean(
          order.proxyOtp && order.proxyOtp === codeInput.trim() && !order.proxyUsedAt
        );
        const claimed = await tx.order.updateMany({
          where: { id: order.id, status: "DROPPED_OFF_DEST" },
          data: {
            status: "COMPLETED",
            completedAt: now,
            customerPickedUpAt: now,
            pickedUpBy: isProxy ? "PROXY" : "RECEIVER",
            currentLat: station.lat,
            currentLng: station.lng,
            currentLocationLabel: `Khách đã nhận hàng tại Quầy PUDO ${station.shortName}`,
            gpsActive: false,
            claimDeadlineAt: new Date(
              now.getTime() + PROTECTION_LIMITS.BUYER_CLAIM_WINDOW_HOURS * 3600 * 1000
            ),
            ...(isProxy ? { proxyUsedAt: now } : {}),
          },
        });
        if (claimed.count === 0) {
          throw new HttpError(409, "Đơn này vừa được bàn giao cho khách trước đó.");
        }

        // Settle Merchant's Zero-COD escrow atomically
        await settleMerchantEscrow(tx, order.id, "SETTLE");

        // Purge raw GPS trail on completion
        await tx.orderLocationPing.deleteMany({ where: { orderId: order.id } });

        await tx.user.update({
          where: { id: beneficiaryId },
          data: { walletBalance: { increment: commissionVnd } },
        });
        await tx.walletTransaction.create({
          data: {
            userId: beneficiaryId,
            orderId: order.id,
            type: "PUDO_COMMISSION",
            status: "COMPLETED",
            amountVnd: commissionVnd,
            description: `Hoa hồng giữ & bàn giao đơn ${order.trackingCode} cho Khách nhận tại ${station.shortName}`,
          },
        });
        await tx.lockerAuditLog.create({
          data: {
            lockerId: station.id,
            slotCode: order.dropoffSlotCode || "QUAY-01",
            orderId: order.id,
            actorId: user.id,
            actorRole: "PUDO_PARTNER",
            action: isProxy ? "PROXY_PICKUP" : "RECIPIENT_PICKUP",
            note: `Quầy PUDO ${partnerLabel} bàn giao đơn ${order.trackingCode} cho ${isProxy ? order.proxyRecipientName : order.recipientName} (+${commissionVnd.toLocaleString("vi-VN")}đ hoa hồng).`,
          },
        });
        await tx.orderTrackingEvent.create({
          data: {
            orderId: order.id,
            eventCode: "CUSTOMER_COLLECTED",
            title: isProxy
              ? `Người nhận hộ đã lấy hàng tại Quầy PUDO ${station.shortName}`
              : `Khách đã nhận hàng tại Quầy PUDO ${station.shortName}`,
            description: `Chủ quầy ${partnerLabel} đã xác thực mã OTP và bàn giao kiện hoàn tất.`,
            locationName: station.name,
            slotNumber: order.dropoffSlotCode || "QUAY-01",
            lat: station.lat,
            lng: station.lng,
            actorRole: isProxy ? "PROXY" : "RECEIVER",
            actorName: isProxy ? order.proxyRecipientName || "Người nhận hộ" : order.recipientName,
          },
        });

        return {
          trackingCode: order.trackingCode,
          newStatus: "COMPLETED",
          commissionCreditedVnd: commissionVnd,
          merchantId: order.merchantId,
          studentId: order.studentId,
          message: `Đã bàn giao hoàn tất đơn ${order.trackingCode} cho Khách nhận! Tự động cộng +${commissionVnd.toLocaleString("vi-VN")}đ hoa hồng vào ví Quầy PUDO.`,
        };
      }

      throw new HttpError(
        409,
        `Đơn ${order.trackingCode} đang ở trạng thái "${order.status}", chưa sẵn sàng bàn giao tại quầy ${station.shortName}.`
      );
    });

    await sendNotification({
      userId: result.merchantId,
      orderId: verified.orderId,
      type: "SYSTEM",
      title: `Cập nhật Quầy PUDO · ${result.trackingCode}`,
      message: result.message,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    if (err instanceof StateTransitionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/pudo/handover error:", err);
    return NextResponse.json({ error: "Lỗi xác nhận bàn giao tại Quầy PUDO" }, { status: 500 });
  }
}
