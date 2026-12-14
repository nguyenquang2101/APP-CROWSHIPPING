export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { HttpError } from "@/lib/http-error";
import { PROTECTION_LIMITS, computeNextTrustTier, getTrustTierSpec } from "@/lib/protection";
import { sendNotification } from "@/lib/notify";
import { maybeCreditMutualReferralBonus, scrubMessageContent } from "@/lib/global-playbook";
import { settleMerchantEscrow } from "@/lib/escrow";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: { token: string } }) {
  try {
    const raw = params.token.trim();

    // STRICT AuthZ: Only secret recipientPickupToken may execute buyer mutations (NEVER public trackingCode!)
    const order = await prisma.order.findFirst({
      where: {
        OR: [{ recipientPickupToken: raw }, { recipientPickupToken: raw.toLowerCase() }],
      },
      include: {
        dropoffLocker: true,
        legs: { orderBy: { legNumber: "asc" } },
      },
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
              "Không thể xác nhận bằng mã vận đơn công khai. Vui lòng nhập 4 số cuối SĐT nhận hàng hoặc mở đúng liên kết bảo mật.",
          },
          { status: 403 },
        );
      }
      return NextResponse.json({ error: "Không tìm thấy vận đơn" }, { status: 404 });
    }

    if (order.status !== "COMPLETED") {
      return NextResponse.json(
        { error: "Chỉ có thể xác nhận hàng nguyên vẹn sau khi đã mở ngăn tủ lấy hàng." },
        { status: 400 },
      );
    }

    if (order.buyerConfirmedAt) {
      return NextResponse.json(
        { error: "Bạn đã xác nhận hàng nguyên vẹn cho đơn hàng này trước đó." },
        { status: 409 },
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const confirmed = await tx.order.updateMany({
        where: {
          id: order.id,
          status: "COMPLETED",
          buyerConfirmedAt: null,
          payoutStatus: { notIn: ["FROZEN", "RELEASED_DISPUTED"] },
        },
        data: {
          buyerConfirmedAt: now,
          privacyScrubbedAt: now,
          externalPickupCode: null,
          externalDropoffCode: null,
        },
      });
      if (confirmed.count === 0) {
        throw new HttpError(409, "Đơn hàng đã được xác nhận trước đó.");
      }

      // Ensure merchant escrow is settled
      await settleMerchantEscrow(tx, order.id, "SETTLE");

      // Auto-scrub any sensitive phone/contact strings inside OrderMessage once order is closed
      const existingMsgs = await tx.orderMessage.findMany({
        where: { orderId: order.id },
        select: { id: true, content: true },
      });
      for (const m of existingMsgs) {
        const scrubbed = scrubMessageContent(m.content, true);
        if (scrubbed !== m.content) {
          await tx.orderMessage.update({
            where: { id: m.id },
            data: { content: scrubbed },
          });
        }
      }

      const releasedStudentNotes: {
        studentId: string;
        releasedVnd: number;
        streakBonusVnd: number;
        upgradedTier: string | null;
        label: string;
      }[] = [];

      let totalReleasedVnd = 0;
      let totalStreakBonusVnd = 0;

      // Helper to unlock a pending student payout safely
      const releaseForStudent = async (
        studentId: string,
        amountVnd: number,
        description: string,
        label: string,
      ) => {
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
        if (!student) return;

        const decPending = Math.min(student.pendingBalance, amountVnd);
        const nextStreak = student.safeDeliveryStreak + 1;
        const hitBonus = nextStreak >= PROTECTION_LIMITS.SAFE_STREAK_TARGET;
        const streakBonusVnd = hitBonus ? PROTECTION_LIMITS.SAFE_STREAK_BONUS_VND : 0;
        const nextScore = Math.min(100, Number((student.trustScore + 0.5).toFixed(1)));
        const nextTier = computeNextTrustTier(student.completedOrders, nextScore);

        await tx.user.update({
          where: { id: studentId },
          data: {
            pendingBalance: { decrement: decPending },
            walletBalance: { increment: amountVnd + streakBonusVnd },
            safeDeliveryStreak: hitBonus ? 0 : nextStreak,
            trustScore: nextScore,
            trustTier: nextTier,
          },
        });

        await tx.walletTransaction.create({
          data: {
            userId: studentId,
            orderId: order.id,
            type: "STUDENT_REWARD",
            status: "COMPLETED",
            amountVnd,
            description,
          },
        });

        if (streakBonusVnd > 0) {
          await tx.walletTransaction.create({
            data: {
              userId: studentId,
              orderId: order.id,
              type: "STUDENT_REWARD",
              status: "COMPLETED",
              amountVnd: streakBonusVnd,
              description: `Thưởng nóng Chuỗi ${PROTECTION_LIMITS.SAFE_STREAK_TARGET} chuyến giao an toàn liên tiếp (+${streakBonusVnd.toLocaleString("vi-VN")}đ)!`,
            },
          });
        }

        totalReleasedVnd += amountVnd;
        totalStreakBonusVnd += streakBonusVnd;
        releasedStudentNotes.push({
          studentId,
          releasedVnd: amountVnd,
          streakBonusVnd,
          upgradedTier: nextTier !== student.trustTier ? nextTier : null,
          label,
        });
      };

      if (order.isRelay) {
        // Relay order: unlock EACH leg's PENDING_HOLD independently to the exact leg student!
        for (const leg of order.legs) {
          if (leg.studentId && leg.payoutStatus === "PENDING_HOLD") {
            const claimedLeg = await tx.orderLeg.updateMany({
              where: { id: leg.id, payoutStatus: "PENDING_HOLD" },
              data: { payoutStatus: "RELEASED" },
            });
            if (claimedLeg.count > 0) {
              await releaseForStudent(
                leg.studentId,
                leg.rewardVnd,
                `Khách xác nhận nguyên vẹn Chặng ${leg.legNumber}/2 đơn ${order.trackingCode} → Giải ngân ngay vào Ví khả dụng`,
                `Chặng ${leg.legNumber}/2 đơn ${order.trackingCode}`,
              );
            }
          }
          if (leg.studentId) {
            await maybeCreditMutualReferralBonus(tx, leg.studentId, order.id, order.trackingCode);
          }
        }
        await tx.order.updateMany({
          where: { id: order.id, payoutStatus: "PENDING_HOLD" },
          data: { payoutStatus: "RELEASED" },
        });
      } else if (order.studentId && order.payoutStatus === "PENDING_HOLD") {
        // Single-hop order
        const claimedPayout = await tx.order.updateMany({
          where: { id: order.id, payoutStatus: "PENDING_HOLD" },
          data: { payoutStatus: "RELEASED" },
        });
        if (claimedPayout.count > 0) {
          await releaseForStudent(
            order.studentId,
            order.rewardVnd,
            `Khách xác nhận nguyên vẹn đơn ${order.trackingCode} → Giải ngân ngay từ Tạm giữ sang Ví khả dụng`,
            `đơn ${order.trackingCode}`,
          );
        }
        await maybeCreditMutualReferralBonus(tx, order.studentId, order.id, order.trackingCode);
      } else if (order.studentId) {
        await maybeCreditMutualReferralBonus(tx, order.studentId, order.id, order.trackingCode);
      }

      await tx.lockerAuditLog.create({
        data: {
          lockerId: order.dropoffLockerId,
          slotCode: order.dropoffSlotCode || "S01",
          orderId: order.id,
          actorId: null,
          actorRole: "RECIPIENT",
          action: "RECIPIENT_PICKUP",
          note: `Khách ${order.recipientName} bấm xác nhận hàng nguyên vẹn — Hoàn tất đơn ${order.trackingCode}`,
        },
      });

      await tx.orderTrackingEvent.create({
        data: {
          orderId: order.id,
          eventCode: "RECEIVER_CONFIRMED",
          title: "Khách mua xác nhận hàng nguyên vẹn — Đóng vòng đơn hàng",
          description: `Khách ${order.recipientName} đã xác nhận chất lượng kiện hàng.${totalReleasedVnd > 0 ? ` Giải ngân ngay ${totalReleasedVnd.toLocaleString("vi-VN")}đ cho Sinh viên.` : ""}`,
          locationName: order.dropoffLocker.name,
          slotNumber: order.dropoffSlotCode,
          lat: order.dropoffLocker.lat,
          lng: order.dropoffLocker.lng,
          actorRole: "RECEIVER",
          actorName: order.recipientName,
        },
      });

      return { totalReleasedVnd, totalStreakBonusVnd, releasedStudentNotes };
    });

    await Promise.all([
      ...result.releasedStudentNotes.map((item) =>
        sendNotification({
          userId: item.studentId,
          orderId: order.id,
          type: "WALLET_REWARD",
          title: `Khách xác nhận nguyên vẹn · Giải ngân +${(item.releasedVnd + item.streakBonusVnd).toLocaleString("vi-VN")}đ`,
          message: `Tiền công ${item.label} đã được giải ngân ngay vào Ví khả dụng.${item.streakBonusVnd > 0 ? ` Chúc mừng đạt Chuỗi ${PROTECTION_LIMITS.SAFE_STREAK_TARGET} đơn an toàn (+${item.streakBonusVnd.toLocaleString("vi-VN")}đ)!` : ""}${item.upgradedTier ? ` Bạn vừa lên ${getTrustTierSpec(item.upgradedTier).label}!` : ""}`,
        }),
      ),
      sendNotification({
        userId: order.merchantId,
        orderId: order.id,
        type: "SYSTEM",
        title: `Khách xác nhận nguyên vẹn · ${order.trackingCode}`,
        message: `Người nhận ${order.recipientName} đã xác nhận nhận hàng nguyên đai nguyên kiện và đóng vòng đơn hàng.`,
      }),
    ]);

    return NextResponse.json({
      confirmed: true,
      releasedVnd: result.totalReleasedVnd,
      streakBonusVnd: result.totalStreakBonusVnd,
      message:
        "Cảm ơn bạn đã xác nhận hàng nguyên vẹn! Hệ thống đã đóng đơn và giải ngân ngay thù lao cho đối tác Sinh viên.",
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/track/[token]/confirm error:", err);
    return NextResponse.json({ error: "Không thể xác nhận hoàn tất đơn" }, { status: 500 });
  }
}
