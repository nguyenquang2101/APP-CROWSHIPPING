export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { sendNotification } from "@/lib/notify";
import { settleMerchantEscrow } from "@/lib/escrow";
import {
  calculateDisputeOutcome,
  computeNextTrustTier,
  FAULT_PARTY_LABELS,
  type FaultPartyKey,
} from "@/lib/protection";

// STRICT: All arbitration verdicts MUST declare faultParty (Legacy unguarded Mode B removed!)
const arbitrateSchema = z.object({
  faultParty: z.enum([
    "MERCHANT_PACKAGING",
    "STUDENT_NEGLIGENCE",
    "STUDENT_TAMPERING",
    "LOCKER_FAULT",
    "FORCE_MAJEURE",
    "RECEIVER_INVALID",
  ]),
  damagePercent: z.number().int().min(0).max(100).default(0),
  resolutionSummary: z.string().trim().min(5).max(800).optional(),
  orderAction: z.enum(["AUTO", "CANCEL_REFUND", "REQUEUE_ORIGIN"]).optional().default("AUTO"),
});

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const { user, error } = await requireRole(["ADMIN"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = arbitrateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Phán quyết phân xử bắt buộc chỉ rõ bên chịu trách nhiệm (faultParty) và tỷ lệ hư hại hợp lệ.",
        },
        { status: 400 }
      );
    }

    const faultParty: FaultPartyKey = parsed.data.faultParty;
    const damagePercent = parsed.data.damagePercent;

    const settled = await prisma.$transaction(async (tx) => {
      const existing = await tx.incidentReport.findUnique({
        where: { id: params.id },
        include: {
          order: {
            include: {
              legs: { orderBy: { legNumber: "asc" } },
              student: {
                select: {
                  id: true,
                  fullName: true,
                  walletBalance: true,
                  pendingBalance: true,
                  trustScore: true,
                  completedOrders: true,
                },
              },
            },
          },
        },
      });

      if (!existing) {
        throw new HttpError(404, "Không tìm thấy hồ sơ tranh chấp.");
      }

      if (existing.resolvedAt || ["RESOLVED_INSURED", "REJECTED"].includes(existing.status)) {
        throw new HttpError(
          409,
          "Hồ sơ tranh chấp này đã được chốt phán quyết & thực thi tài chính trước đó — không thể ghi đè."
        );
      }

      const ord = existing.order;
      const outcome = calculateDisputeOutcome({
        faultParty,
        damagePercent,
        declaredValueVnd: ord.declaredValueVnd,
        protectionTier: ord.protectionTier,
        merchantFeeVnd: ord.merchantFeeVnd,
        rewardVnd: ord.rewardVnd,
        hasInvoiceProof: Boolean(ord.invoiceProofUrl),
      });

      const finalSummary = parsed.data.resolutionSummary?.trim() || outcome.summaryText;
      const now = new Date();

      // Optimistic Concurrency Control: only settle once when resolvedAt IS NULL
      const claimed = await tx.incidentReport.updateMany({
        where: { id: params.id, resolvedAt: null },
        data: {
          faultParty,
          damagePercent,
          compensationAmountVnd: outcome.compensationAmountVnd,
          compensationVnd: outcome.compensationAmountVnd,
          studentDeductionVnd: outcome.studentDeductionVnd,
          status: outcome.resolvedStatus,
          resolutionSummary: finalSummary,
          resolutionNote: finalSummary,
          resolvedByAdminId: user.id,
          resolvedAt: now,
        },
      });
      if (claimed.count === 0) {
        throw new HttpError(409, "Hồ sơ tranh chấp vừa được quản trị viên khác chốt trước đó.");
      }

      // 1. Merchant Compensation from Protection Fund
      if (outcome.compensationAmountVnd > 0) {
        await tx.user.update({
          where: { id: ord.merchantId },
          data: { walletBalance: { increment: outcome.compensationAmountVnd } },
        });
        await tx.walletTransaction.create({
          data: {
            userId: ord.merchantId,
            orderId: ord.id,
            type: "INSURANCE_PAYOUT",
            status: "COMPLETED",
            amountVnd: outcome.compensationAmountVnd,
            description: `Chi trả Quỹ Bảo vệ (${ord.protectionTier} · ${damagePercent}% hư hại) đơn ${ord.trackingCode} — ${FAULT_PARTY_LABELS[faultParty].label}`,
          },
        });
      }

      // 2. Student Financial Settlement & ZERO DOUBLE-PAYOUT Guarantee (P0-04 Fix)
      let extraStudentCreditVnd = 0;

      if (ord.student) {
        const stu = ord.student;
        const nextTrustScore = Math.max(
          0,
          Math.min(100, Number((stu.trustScore + outcome.trustScoreDelta).toFixed(1)))
        );
        const nextTrustTier = computeNextTrustTier(stu.completedOrders, nextTrustScore);

        let walletIncrement = 0;
        let walletDecrement = 0;
        let pendingDecrement = 0;

        // Only FROZEN or PENDING_HOLD represent unpaid rewards currently sitting in pendingBalance!
        // RELEASED or RELEASED_DISPUTED means reward was ALREADY credited to walletBalance -> NEVER pay twice!
        const rewardStillHeld =
          ord.payoutStatus === "FROZEN" || ord.payoutStatus === "PENDING_HOLD";
        const alreadyReleased =
          ord.payoutStatus === "RELEASED_DISPUTED" || ord.payoutStatus === "RELEASED";

        if (outcome.restoreStudentReward) {
          if (rewardStillHeld && !ord.isRelay) {
            pendingDecrement = Math.min(stu.pendingBalance, ord.rewardVnd);
            walletIncrement = ord.rewardVnd;
            extraStudentCreditVnd = ord.rewardVnd;
            await tx.walletTransaction.create({
              data: {
                userId: stu.id,
                orderId: ord.id,
                type: "STUDENT_REWARD",
                status: "COMPLETED",
                amountVnd: ord.rewardVnd,
                description: `Hoàn nguyên 100% thù lao từ Tạm giữ sau phân xử đơn ${ord.trackingCode} (Sinh viên được miễn trừ)`,
              },
            });
          }

          await tx.order.update({
            where: { id: ord.id },
            data: {
              payoutStatus: alreadyReleased || rewardStillHeld ? "RELEASED" : ord.payoutStatus,
              status: ord.completedAt ? "COMPLETED" : ord.status,
            },
          });
        } else {
          // Negligence or tampering: forfeit ONLY held pending reward & apply capped deduction
          if (rewardStillHeld && !ord.isRelay) {
            pendingDecrement = Math.min(stu.pendingBalance, ord.rewardVnd);
          }
          walletDecrement = Math.min(stu.walletBalance, outcome.studentDeductionVnd);

          if (walletDecrement > 0) {
            await tx.walletTransaction.create({
              data: {
                userId: stu.id,
                orderId: ord.id,
                type: "INSURANCE_PAYOUT",
                status: "COMPLETED",
                amountVnd: -walletDecrement,
                description: `Khấu trừ theo trần bảo vệ phân xử đơn ${ord.trackingCode} (${FAULT_PARTY_LABELS[faultParty].label})`,
              },
            });
          }
          await tx.order.update({
            where: { id: ord.id },
            data: {
              payoutStatus: alreadyReleased ? "RELEASED" : "FROZEN",
              status: ord.completedAt ? "COMPLETED" : ord.status,
            },
          });
        }

        await tx.user.update({
          where: { id: stu.id },
          data: {
            ...(walletIncrement > 0 ? { walletBalance: { increment: walletIncrement } } : {}),
            ...(walletDecrement > 0 ? { walletBalance: { decrement: walletDecrement } } : {}),
            ...(pendingDecrement > 0 ? { pendingBalance: { decrement: pendingDecrement } } : {}),
            trustScore: nextTrustScore,
            trustTier: nextTrustTier,
            ...(outcome.freezeStudentKyc
              ? {
                  studentIdVerified: false,
                  verificationStatus: "REJECTED",
                  isAvailable: false,
                }
              : {}),
          },
        });
      }

      // Sync Relay OrderLeg payoutStatus safely without double-crediting RELEASED_DISPUTED legs
      if (ord.isRelay && ord.legs.length > 0) {
        for (const leg of ord.legs) {
          if (!leg.studentId) continue;
          const legHeld = leg.payoutStatus === "FROZEN" || leg.payoutStatus === "PENDING_HOLD";
          const legAlreadyPaid =
            leg.payoutStatus === "RELEASED_DISPUTED" || leg.payoutStatus === "RELEASED";

          if (outcome.restoreStudentReward) {
            if (legHeld) {
              const legStu = await tx.user.findUnique({
                where: { id: leg.studentId },
                select: { pendingBalance: true },
              });
              const dec = Math.min(legStu?.pendingBalance ?? 0, leg.rewardVnd);
              await tx.user.update({
                where: { id: leg.studentId },
                data: {
                  pendingBalance: { decrement: dec },
                  walletBalance: { increment: leg.rewardVnd },
                },
              });
              await tx.walletTransaction.create({
                data: {
                  userId: leg.studentId,
                  orderId: ord.id,
                  type: "STUDENT_REWARD",
                  status: "COMPLETED",
                  amountVnd: leg.rewardVnd,
                  description: `Hoàn nguyên thù lao Chặng ${leg.legNumber}/2 sau phân xử đơn ${ord.trackingCode}`,
                },
              });
              extraStudentCreditVnd += leg.rewardVnd;
            }
            if (legHeld || legAlreadyPaid) {
              await tx.orderLeg.update({
                where: { id: leg.id },
                data: { payoutStatus: "RELEASED" },
              });
            }
          } else if (legHeld) {
            const legStu = await tx.user.findUnique({
              where: { id: leg.studentId },
              select: { pendingBalance: true },
            });
            const dec = Math.min(legStu?.pendingBalance ?? 0, leg.rewardVnd);
            if (dec > 0) {
              await tx.user.update({
                where: { id: leg.studentId },
                data: { pendingBalance: { decrement: dec } },
              });
            }
            await tx.orderLeg.update({
              where: { id: leg.id },
              data: { payoutStatus: "FROZEN" },
            });
          } else if (legAlreadyPaid) {
            await tx.orderLeg.update({
              where: { id: leg.id },
              data: { payoutStatus: "RELEASED" },
            });
          }
        }
      }

      // 3. Unblock stuck pre-completion INCIDENT / REJECTED_AT_PICKUP orders so escrow & slots are never trapped!
      let nextOrderStatus: string | null = null;
      if (ord.completedAt) {
        nextOrderStatus = "COMPLETED";
      } else if (ord.droppedOffAt) {
        nextOrderStatus = "DROPPED_OFF_DEST";
      } else if (ord.status === "INCIDENT" || ord.status === "REJECTED_AT_PICKUP") {
        if (parsed.data.orderAction === "REQUEUE_ORIGIN") {
          nextOrderStatus = "DEPOSITED_ORIGIN";
          await tx.order.update({
            where: { id: ord.id },
            data: {
              status: "DEPOSITED_ORIGIN",
              studentId: null,
              matchedAt: null,
              payoutStatus: "LOCKED",
            },
          });
          if (ord.isRelay) {
            await tx.orderLeg.updateMany({
              where: { orderId: ord.id, status: { in: ["WAITING", "MATCHED"] } },
              data: { status: "OPEN", studentId: null, matchedAt: null },
            });
          }
        } else {
          // Default safe exit for aborted pre-delivery INCIDENT / REJECTED_AT_PICKUP: cancel, refund escrow & release held slots
          nextOrderStatus = "CANCELLED";
          await tx.order.update({
            where: { id: ord.id },
            data: {
              status: "CANCELLED",
              studentId: null,
              gpsActive: false,
            },
          });
          if (ord.isRelay) {
            await tx.orderLeg.updateMany({
              where: { orderId: ord.id, status: { not: "COMPLETED" } },
              data: { status: "CANCELLED", studentId: null },
            });
          }
          await settleMerchantEscrow(
            tx,
            ord.id,
            "REFUND",
            `Hoàn 100% tiền tạm giữ sau đóng sự cố đơn ${ord.trackingCode} (${FAULT_PARTY_LABELS[faultParty].label})`,
          );
        }
      }

      if (nextOrderStatus === "COMPLETED" || nextOrderStatus === "DROPPED_OFF_DEST") {
        await tx.order.update({
          where: { id: ord.id },
          data: { status: nextOrderStatus },
        });
      }

      const finalIncident = await tx.incidentReport.findUniqueOrThrow({
        where: { id: params.id },
        include: {
          order: { select: { id: true, trackingCode: true, merchantId: true, studentId: true } },
        },
      });

      return { finalIncident, outcome, finalSummary, extraStudentCreditVnd };
    });

    await Promise.all([
      sendNotification({
        userId: settled.finalIncident.order.merchantId,
        orderId: settled.finalIncident.order.id,
        type: "INCIDENT_UPDATE",
        title: `Kết quả Phân xử 4 Mốc Ảnh · ${settled.finalIncident.order.trackingCode}`,
        message: `${settled.finalSummary}${settled.outcome.compensationAmountVnd > 0 ? ` Đã chuyển +${settled.outcome.compensationAmountVnd.toLocaleString("vi-VN")}đ vào Ví Shop.` : ""}`,
      }),
      settled.finalIncident.order.studentId
        ? sendNotification({
            userId: settled.finalIncident.order.studentId,
            orderId: settled.finalIncident.order.id,
            type: "INCIDENT_UPDATE",
            title: settled.outcome.restoreStudentReward
              ? `Được miễn trừ 100% · Phân xử ${settled.finalIncident.order.trackingCode}`
              : `Kết quả Phân xử Tranh chấp · ${settled.finalIncident.order.trackingCode}`,
            message: settled.finalSummary,
          })
        : Promise.resolve(),
    ]);

    return NextResponse.json({
      incident: settled.finalIncident,
      outcome: settled.outcome,
      extraStudentCreditVnd: settled.extraStudentCreditVnd,
      message: `Đã chốt phán quyết & thực thi tài chính thành công cho đơn ${settled.finalIncident.order.trackingCode}!`,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("PATCH /api/incidents/[id] error:", err);
    return NextResponse.json({ error: "Lỗi phân xử tranh chấp" }, { status: 500 });
  }
}
