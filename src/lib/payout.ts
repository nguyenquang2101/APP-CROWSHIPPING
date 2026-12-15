import { prisma } from "@/lib/prisma";
import { sendNotification } from "@/lib/notify";
import { PROTECTION_LIMITS, computeNextTrustTier, getTrustTierSpec } from "@/lib/protection";
import { maybeCreditMutualReferralBonus } from "@/lib/global-playbook";

/**
 * Releases matured PENDING_HOLD student payouts (older than 2 hours without dispute)
 * for BOTH single-hop Orders AND 2-hop Relay OrderLegs, and awards safe delivery
 * streak bonuses cleanly.
 */
export async function releaseMaturedPendingPayouts(studentId: string): Promise<number> {
  const now = new Date();
  const [maturedOrders, maturedLegs] = await Promise.all([
    prisma.order.findMany({
      where: {
        studentId,
        isRelay: false,
        payoutStatus: "PENDING_HOLD",
        payoutReleaseAt: { lte: now },
        status: { in: ["DROPPED_OFF_DEST", "COMPLETED"] },
      },
      select: { id: true, trackingCode: true, rewardVnd: true },
    }),
    prisma.orderLeg.findMany({
      where: {
        studentId,
        status: "COMPLETED",
        payoutStatus: "PENDING_HOLD",
        payoutReleaseAt: { lte: now },
      },
      include: {
        order: { select: { id: true, trackingCode: true, status: true } },
      },
    }),
  ]);

  let releasedTotal = 0;

  // 1. Single-hop Orders
  for (const ord of maturedOrders) {
    const outcome = await prisma.$transaction(async (tx) => {
      const claim = await tx.order.updateMany({
        where: {
          id: ord.id,
          studentId,
          status: { in: ["DROPPED_OFF_DEST", "COMPLETED"] },
          payoutStatus: "PENDING_HOLD",
          payoutReleaseAt: { lte: now },
        },
        data: { payoutStatus: "RELEASED" },
      });
      if (claim.count === 0) return null;

      const student = await tx.user.findUnique({
        where: { id: studentId },
        select: {
          pendingBalance: true,
          completedOrders: true,
          safeDeliveryStreak: true,
          trustScore: true,
          trustTier: true,
        },
      });
      if (!student) return null;

      const decPending = Math.min(student.pendingBalance, ord.rewardVnd);
      const nextStreak = student.safeDeliveryStreak + 1;
      const hitStreakBonus = nextStreak >= PROTECTION_LIMITS.SAFE_STREAK_TARGET;
      const finalStreak = hitStreakBonus ? 0 : nextStreak;
      const bonusVnd = hitStreakBonus ? PROTECTION_LIMITS.SAFE_STREAK_BONUS_VND : 0;
      const nextScore = Math.min(100, Number((student.trustScore + 0.5).toFixed(1)));
      const nextTier = computeNextTrustTier(student.completedOrders, nextScore);

      const updatedUser = await tx.user.update({
        where: { id: studentId },
        data: {
          pendingBalance: { decrement: decPending },
          walletBalance: { increment: ord.rewardVnd + bonusVnd },
          safeDeliveryStreak: finalStreak,
          trustScore: nextScore,
          trustTier: nextTier,
        },
        select: { walletBalance: true, trustTier: true },
      });

      await tx.walletTransaction.create({
        data: {
          userId: studentId,
          orderId: ord.id,
          type: "STUDENT_REWARD",
          status: "COMPLETED",
          amountVnd: ord.rewardVnd,
          description: `Giải ngân tự động sau 2h đối soát đơn ${ord.trackingCode} (Chuyển từ Tạm giữ → Ví khả dụng)`,
        },
      });

      if (hitStreakBonus) {
        await tx.walletTransaction.create({
          data: {
            userId: studentId,
            orderId: ord.id,
            type: "STUDENT_REWARD",
            status: "COMPLETED",
            amountVnd: bonusVnd,
            description: `Thưởng nóng Chuỗi ${PROTECTION_LIMITS.SAFE_STREAK_TARGET} chuyến giao an toàn liên tiếp (+${bonusVnd.toLocaleString("vi-VN")}đ)!`,
          },
        });
      }

      const referralAward = await maybeCreditMutualReferralBonus(
        tx,
        studentId,
        ord.id,
        ord.trackingCode,
      );

      return {
        rewardVnd: ord.rewardVnd,
        bonusVnd,
        referralBonusVnd: referralAward.awarded ? referralAward.bonusVnd : 0,
        upgraded: nextTier !== student.trustTier ? nextTier : null,
        newBalance: updatedUser.walletBalance + (referralAward.awarded ? referralAward.bonusVnd : 0),
      };
    });

    if (outcome) {
      releasedTotal += outcome.rewardVnd + outcome.bonusVnd + outcome.referralBonusVnd;
      await sendNotification({
        userId: studentId,
        orderId: ord.id,
        type: "WALLET_REWARD",
        title: `Đã giải ngân +${(outcome.rewardVnd + outcome.bonusVnd).toLocaleString("vi-VN")}đ vào Ví khả dụng`,
        message: `Đơn ${ord.trackingCode} đã hết 2 giờ chờ đối soát không phát sinh khiếu nại.${outcome.bonusVnd > 0 ? ` Chúc mừng thưởng chuỗi ${PROTECTION_LIMITS.SAFE_STREAK_TARGET} đơn an toàn +${outcome.bonusVnd.toLocaleString("vi-VN")}đ!` : ""}${outcome.upgraded ? ` Bạn vừa thăng hạng ${getTrustTierSpec(outcome.upgraded).label}!` : ""}`,
      });
    }
  }

  // 2. Multi-hop Relay OrderLegs (fixes permanently trapped pendingBalance on BRONZE/SILVER Relay students!)
  for (const leg of maturedLegs) {
    if (leg.order.status === "INCIDENT" || leg.order.status === "CANCELLED") continue;

    const outcome = await prisma.$transaction(async (tx) => {
      const claim = await tx.orderLeg.updateMany({
        where: {
          id: leg.id,
          studentId,
          status: "COMPLETED",
          order: { status: { notIn: ["INCIDENT", "CANCELLED"] } },
          payoutStatus: "PENDING_HOLD",
          payoutReleaseAt: { lte: now },
        },
        data: { payoutStatus: "RELEASED" },
      });
      if (claim.count === 0) return null;

      const student = await tx.user.findUnique({
        where: { id: studentId },
        select: {
          pendingBalance: true,
          completedOrders: true,
          safeDeliveryStreak: true,
          trustScore: true,
          trustTier: true,
        },
      });
      if (!student) return null;

      const decPending = Math.min(student.pendingBalance, leg.rewardVnd);
      const nextStreak = student.safeDeliveryStreak + 1;
      const hitStreakBonus = nextStreak >= PROTECTION_LIMITS.SAFE_STREAK_TARGET;
      const finalStreak = hitStreakBonus ? 0 : nextStreak;
      const bonusVnd = hitStreakBonus ? PROTECTION_LIMITS.SAFE_STREAK_BONUS_VND : 0;
      const nextScore = Math.min(100, Number((student.trustScore + 0.5).toFixed(1)));
      const nextTier = computeNextTrustTier(student.completedOrders, nextScore);

      await tx.user.update({
        where: { id: studentId },
        data: {
          pendingBalance: { decrement: decPending },
          walletBalance: { increment: leg.rewardVnd + bonusVnd },
          safeDeliveryStreak: finalStreak,
          trustScore: nextScore,
          trustTier: nextTier,
        },
      });

      await tx.walletTransaction.create({
        data: {
          userId: studentId,
          orderId: leg.orderId,
          type: "STUDENT_REWARD",
          status: "COMPLETED",
          amountVnd: leg.rewardVnd,
          description: `Giải ngân tự động sau 2h đối soát Chặng ${leg.legNumber}/2 đơn ${leg.order.trackingCode}`,
        },
      });

      if (hitStreakBonus) {
        await tx.walletTransaction.create({
          data: {
            userId: studentId,
            orderId: leg.orderId,
            type: "STUDENT_REWARD",
            status: "COMPLETED",
            amountVnd: bonusVnd,
            description: `Thưởng nóng Chuỗi ${PROTECTION_LIMITS.SAFE_STREAK_TARGET} chuyến giao an toàn liên tiếp (+${bonusVnd.toLocaleString("vi-VN")}đ)!`,
          },
        });
      }

      // If all legs of the parent order are now RELEASED, sync parent Order.payoutStatus
      const remainingHeld = await tx.orderLeg.count({
        where: { orderId: leg.orderId, payoutStatus: { not: "RELEASED" } },
      });
      if (remainingHeld === 0) {
        await tx.order.updateMany({
          where: { id: leg.orderId, payoutStatus: "PENDING_HOLD" },
          data: { payoutStatus: "RELEASED" },
        });
      }

      const referralAward = await maybeCreditMutualReferralBonus(
        tx,
        studentId,
        leg.orderId,
        leg.order.trackingCode,
      );

      return {
        rewardVnd: leg.rewardVnd,
        bonusVnd,
        referralBonusVnd: referralAward.awarded ? referralAward.bonusVnd : 0,
        upgraded: nextTier !== student.trustTier ? nextTier : null,
      };
    });

    if (outcome) {
      releasedTotal += outcome.rewardVnd + outcome.bonusVnd + outcome.referralBonusVnd;
      await sendNotification({
        userId: studentId,
        orderId: leg.orderId,
        type: "WALLET_REWARD",
        title: `Đã giải ngân Chặng ${leg.legNumber}/2 (+${(outcome.rewardVnd + outcome.bonusVnd).toLocaleString("vi-VN")}đ)`,
        message: `Chặng ${leg.legNumber}/2 đơn Tiếp sức ${leg.order.trackingCode} đã hết 2 giờ chờ đối soát không phát sinh khiếu nại.${outcome.upgraded ? ` Bạn vừa thăng hạng ${getTrustTierSpec(outcome.upgraded).label}!` : ""}`,
      });
    }
  }

  return releasedTotal;
}
