export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { sendNotification } from "@/lib/notify";
import { dispatchMerchantWebhook } from "@/lib/merchant-webhook";
import {
  assertOrderTransition,
  StateTransitionError,
  withIdempotency,
} from "@/lib/order-state-machine";
import { releaseOrderHeldSlots, settleMerchantEscrow } from "@/lib/escrow";

const WALK_COMPENSATION_GRACE_MS = 2 * 60 * 1000; // 2 minutes grace window
const WALK_COMPENSATION_VND = 5_000;

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const { user, error } = await requireRole(["MERCHANT", "ADMIN"]);
  if (error) return error;

  return withIdempotency(
    request,
    user.id,
    `POST:/api/merchant/orders/${params.id}/cancel`,
    async () => {
      try {
        const body = await request.json().catch(() => ({}));
        const reason =
          typeof body?.reason === "string" && body.reason.trim()
            ? body.reason.trim().slice(0, 240)
            : "Cửa hàng chủ động hủy đơn trước khi bàn giao vận chuyển";

        const txResult = await prisma.$transaction(async (tx) => {
          const order = await tx.order.findUnique({
            where: { id: params.id },
            include: {
              pickupLocker: true,
              dropoffLocker: true,
              legs: { orderBy: { legNumber: "asc" } },
            },
          });

          if (!order) {
            throw new HttpError(404, "Không tìm thấy đơn hàng.");
          }
          if (user.role === "MERCHANT" && order.merchantId !== user.id) {
            throw new HttpError(403, "Bạn không có quyền hủy đơn của cửa hàng khác.");
          }

          if (order.status === "CANCELLED") {
            throw new HttpError(409, "Đơn hàng này đã được hủy trước đó.");
          }

          const hasStartedRelayLeg = order.legs.some((l) =>
            ["PICKED_UP", "IN_TRANSIT", "COMPLETED"].includes(l.status)
          );
          if (
            !["CREATED", "DEPOSITED_ORIGIN", "MATCHED"].includes(order.status) ||
            order.pickedUpAt !== null ||
            hasStartedRelayLeg
          ) {
            throw new HttpError(
              409,
              "Sinh viên đã lấy kiện hàng trên tuyến nên không thể hủy ngang. Vui lòng liên hệ điều phối hoặc dùng luồng Hoàn trả qua tủ."
            );
          }

          assertOrderTransition(order.status, "CANCELLED", "MERCHANT_PRE_PICKUP_CANCEL");

          // Detect if a student already accepted (single-hop or Relay Leg 1)
          const matchedLeg = order.legs.find((l) => l.status === "MATCHED" && l.studentId);
          const matchedStudentId = matchedLeg?.studentId ?? order.studentId ?? null;
          const matchedAt = matchedLeg?.matchedAt ?? order.matchedAt ?? null;
          const matchedDurationMs = matchedAt ? Date.now() - new Date(matchedAt).getTime() : 0;

          const updated = await tx.order.updateMany({
            where: {
              id: order.id,
              status: order.status,
              pickedUpAt: null,
            },
            data: {
              status: "CANCELLED",
              studentId: null,
              batchGroupId: null,
              gpsActive: false,
            },
          });

          if (updated.count === 0) {
            throw new HttpError(409, "Trạng thái đơn hàng vừa thay đổi, vui lòng tải lại.");
          }

          if (order.isRelay) {
            await tx.orderLeg.updateMany({
              where: { orderId: order.id, status: { not: "COMPLETED" } },
              data: { status: "CANCELLED", studentId: null },
            });
          }

          let refundedToMerchantVnd = 0;
          let studentWalkStipendVnd = 0;
          let releasedSlots = 0;

          // Fair cancellation split when student already walked >= 2 minutes toward origin locker
          if (
            matchedStudentId &&
            matchedDurationMs >= WALK_COMPENSATION_GRACE_MS &&
            !order.escrowSettledAt
          ) {
            const claimEscrow = await tx.order.updateMany({
              where: { id: order.id, escrowSettledAt: null },
              data: { escrowSettledAt: new Date() },
            });

            if (claimEscrow.count > 0) {
              const merchant = await tx.user.findUnique({
                where: { id: order.merchantId },
                select: { id: true, escrowBalance: true },
              });
              const totalEscrow = Math.max(0, order.merchantFeeVnd);
              studentWalkStipendVnd = Math.min(WALK_COMPENSATION_VND, totalEscrow);
              refundedToMerchantVnd = Math.max(0, totalEscrow - studentWalkStipendVnd);

              if (merchant && totalEscrow > 0) {
                const escrowDec = Math.min(Math.max(0, merchant.escrowBalance), totalEscrow);
                await tx.user.update({
                  where: { id: merchant.id },
                  data: {
                    ...(escrowDec > 0 ? { escrowBalance: { decrement: escrowDec } } : {}),
                    ...(refundedToMerchantVnd > 0
                      ? { walletBalance: { increment: refundedToMerchantVnd } }
                      : {}),
                  },
                });

                if (refundedToMerchantVnd > 0) {
                  await tx.walletTransaction.create({
                    data: {
                      userId: merchant.id,
                      orderId: order.id,
                      type: "ESCROW_REFUND",
                      status: "COMPLETED",
                      amountVnd: refundedToMerchantVnd,
                      description: `Hoàn tiền tạm giữ đơn hủy ${order.trackingCode} (đã trích ${studentWalkStipendVnd.toLocaleString("vi-VN")}đ bù di chuyển cho sinh viên đã nhận đơn)`,
                    },
                  });
                }
              }

              if (studentWalkStipendVnd > 0) {
                await tx.order.update({
                  where: { id: order.id },
                  data: { stipendPaidVnd: { increment: studentWalkStipendVnd } },
                });
                await tx.user.update({
                  where: { id: matchedStudentId },
                  data: { walletBalance: { increment: studentWalkStipendVnd } },
                });
                await tx.walletTransaction.create({
                  data: {
                    userId: matchedStudentId,
                    orderId: order.id,
                    type: "WAIT_STIPEND",
                    status: "COMPLETED",
                    amountVnd: studentWalkStipendVnd,
                    description: `Phụ cấp bù công di chuyển +${studentWalkStipendVnd.toLocaleString("vi-VN")}đ do Cửa hàng hủy đơn ${order.trackingCode} sau khi bạn đã nhận chuyến`,
                  },
                });
              }

              releasedSlots = await releaseOrderHeldSlots(tx, order.id);
            }
          } else {
            const escrowRes = await settleMerchantEscrow(
              tx,
              order.id,
              "REFUND",
              `Hoàn 100% tiền tạm giữ đơn hủy ${order.trackingCode} (${reason})`
            );
            refundedToMerchantVnd = escrowRes.settled ? escrowRes.amountVnd : 0;
            releasedSlots = escrowRes.releasedSlots;
          }

          await tx.orderTrackingEvent.create({
            data: {
              orderId: order.id,
              eventCode: "ORDER_CANCELLED",
              title:
                studentWalkStipendVnd > 0
                  ? `Đơn hàng đã hủy — hoàn ${refundedToMerchantVnd.toLocaleString("vi-VN")}đ cho Shop & bù +${studentWalkStipendVnd.toLocaleString("vi-VN")}đ cho SV`
                  : "Đơn hàng đã hủy — đã hoàn 100% tiền tạm giữ về Ví Cửa hàng",
              description: reason,
              locationName: order.pickupLocker.name,
              slotNumber: order.pickupSlotCode,
              lat: order.pickupLocker.lat,
              lng: order.pickupLocker.lng,
              actorRole: user.role,
              actorName: user.fullName,
            },
          });

          if (order.pickupSlotCode) {
            await tx.lockerAuditLog.create({
              data: {
                lockerId: order.pickupLockerId,
                slotCode: order.pickupSlotCode,
                orderId: order.id,
                actorId: user.id,
                actorRole: user.role,
                action: "ORDER_CANCELLED",
                note: `Hủy đơn ${order.trackingCode} trước khi lấy hàng — giải phóng ngăn tủ.`,
              },
            });
          }

          const updatedOrder = await tx.order.findUniqueOrThrow({ where: { id: order.id } });

          return {
            order: updatedOrder,
            matchedStudentId,
            refundedToMerchantVnd,
            studentWalkStipendVnd,
            releasedSlots,
          };
        });

        if (txResult.matchedStudentId) {
          await sendNotification({
            userId: txResult.matchedStudentId,
            orderId: txResult.order.id,
            type: "BUNDLE_REROUTED",
            title:
              txResult.studentWalkStipendVnd > 0
                ? `Đơn ${txResult.order.trackingCode} đã hủy · Cộng +${txResult.studentWalkStipendVnd.toLocaleString("vi-VN")}đ bù di chuyển`
                : `Đơn ${txResult.order.trackingCode} vừa được Cửa hàng hủy`,
            message:
              txResult.studentWalkStipendVnd > 0
                ? `Cửa hàng đã hủy đơn trước khi lấy hàng. UniWay đã cộng ngay +${txResult.studentWalkStipendVnd.toLocaleString("vi-VN")}đ bù công di chuyển vào ví của bạn và mở trống ba lô.`
                : "Cửa hàng vừa hủy đơn trước khi lấy hàng. Tải trọng ba lô của bạn đã được mở trống ngay lập tức.",
          });
        }

        void dispatchMerchantWebhook({
          merchantId: txResult.order.merchantId,
          orderId: txResult.order.id,
          event: "order.cancelled",
          data: {
            trackingCode: txResult.order.trackingCode,
            status: "CANCELLED",
            refundedToMerchantVnd: txResult.refundedToMerchantVnd,
            studentWalkStipendVnd: txResult.studentWalkStipendVnd,
          },
        });

        return NextResponse.json({
          ok: true,
          trackingCode: txResult.order.trackingCode,
          refundedVnd: txResult.refundedToMerchantVnd,
          studentWalkStipendVnd: txResult.studentWalkStipendVnd,
          releasedSlots: txResult.releasedSlots,
          message:
            txResult.studentWalkStipendVnd > 0
              ? `Đã hủy đơn ${txResult.order.trackingCode}: hoàn ${txResult.refundedToMerchantVnd.toLocaleString("vi-VN")}đ về Ví Cửa hàng (trích ${txResult.studentWalkStipendVnd.toLocaleString("vi-VN")}đ bù di chuyển cho sinh viên đã nhận đơn).`
              : `Đã hủy đơn ${txResult.order.trackingCode} và hoàn đủ 100% (${txResult.refundedToMerchantVnd.toLocaleString("vi-VN")}đ) về Ví Cửa hàng.`,
        });
      } catch (err) {
        if (err instanceof StateTransitionError) {
          return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        if (err instanceof HttpError) {
          return NextResponse.json({ error: err.message }, { status: err.status });
        }
        console.error("POST /api/merchant/orders/[id]/cancel error:", err);
        return NextResponse.json({ error: "Không thể hủy đơn hàng" }, { status: 500 });
      }
    }
  );
}
