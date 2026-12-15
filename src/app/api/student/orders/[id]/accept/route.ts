import { studentOrder } from "@/lib/order-privacy";
import { loadKg } from "@/lib/parcel-guards";
export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { PARCEL_LIMITS } from "@/lib/hanoi-constants";
import { getTrustTierSpec, getTierUpgradeHint } from "@/lib/protection";
import { sendNotification } from "@/lib/notify";
import { dispatchMerchantWebhook } from "@/lib/merchant-webhook";
import {
  assertLegTransition,
  assertOrderTransition,
  StateTransitionError,
} from "@/lib/order-state-machine";

const MAX_BUNDLED_ORDERS = 3;

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user, error } = await requireRole(["STUDENT"]);
  if (error) return error;

  // Hard server-side KYC gate (P0-08): unverified or rejected/banned students CANNOT accept orders
  if (!user.studentIdVerified || user.verificationStatus !== "VERIFIED") {
    return NextResponse.json(
      {
        error:
          "Tài khoản Sinh viên chưa được xác thực thẻ sinh viên hoặc đang bị tạm khóa. Vui lòng chờ Quản trị viên phê duyệt trước khi nhận đơn.",
      },
      { status: 403 },
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const requestedLegId: string | undefined =
      typeof body?.legId === "string" && body.legId.trim() ? body.legId.trim() : undefined;

    const result = await prisma.$transaction(async (tx) => {
      // Serialize concurrent claims by this courier before checking their remaining capacity.
      const available = await tx.user.updateMany({
        where: {
          id: user.id,
          isAvailable: true,
          studentIdVerified: true,
          verificationStatus: "VERIFIED",
        },
        data: { isAvailable: true },
      });
      if (!available.count)
        throw new HttpError(409, "Hãy bật nhận đơn trên tài khoản đã xác minh.");
      // 1. Smart Bundling Guardrail: count all currently active trips & total weight <= 2.0 kg
      const [activeSingleOrders, activeLegs] = await Promise.all([
        tx.order.findMany({
          where: {
            studentId: user.id,
            isRelay: false,
            status: { in: ["MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"] },
          },
          select: {
            id: true,
            weightKg: true,
            trackingCode: true,
            serviceTier: true,
            batchGroupId: true,
          },
        }),
        tx.orderLeg.findMany({
          where: {
            studentId: user.id,
            status: { in: ["MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"] },
          },
          include: {
            order: { select: { id: true, weightKg: true, trackingCode: true, serviceTier: true } },
          },
        }),
      ]);

      const currentCount = activeSingleOrders.length + activeLegs.length;
      const weights = [
        ...activeSingleOrders.map((o) => o.weightKg),
        ...activeLegs.map((l) => l.order.weightKg),
      ];
      const currentWeightKg = loadKg(weights);

      if (currentCount >= MAX_BUNDLED_ORDERS) {
        throw new HttpError(
          409,
          `Bạn đã nhận tối đa ${MAX_BUNDLED_ORDERS} đơn đang giao cùng lúc (${currentWeightKg} kg). Vui lòng nạp tủ đích 1 đơn trước khi gộp thêm!`,
        );
      }

      const targetOrder = await tx.order.findUnique({
        where: { id: params.id },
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

      if (!targetOrder) {
        throw new HttpError(404, "Không tìm thấy đơn hàng.");
      }

      // 1.25. DIRECT_EXPRESS Exclusive 1-to-1 Lock (Xanh SM pattern)
      const hasActiveDirectExpress =
        activeSingleOrders.some((o) => o.serviceTier === "DIRECT_EXPRESS") ||
        activeLegs.some((leg) => leg.order.serviceTier === "DIRECT_EXPRESS");
      if (hasActiveDirectExpress) {
        throw new HttpError(
          409,
          "Bạn đang thực hiện đơn Giao thẳng Không Ghép Đơn — vui lòng hoàn tất đơn hiện tại trước khi nhận thêm đơn khác.",
        );
      }
      if (targetOrder.serviceTier === "DIRECT_EXPRESS" && currentCount > 0) {
        throw new HttpError(
          409,
          "Đơn Giao thẳng Không Ghép Đơn yêu cầu giao độc lập 1-1, không thể ghép chung với đơn bạn đang mang.",
        );
      }

      // 1.5. Trust Tier Declared Value Gate (BRONZE <= 300k | SILVER <= 1M | GOLD <= 2M)
      const studentStats = await tx.user.findUnique({
        where: { id: user.id },
        select: { trustTier: true, trustScore: true, completedOrders: true },
      });
      const tierSpec = getTrustTierSpec(studentStats?.trustTier);
      if (targetOrder.declaredValueVnd > tierSpec.maxOrderValueVnd) {
        const hint = getTierUpgradeHint(
          tierSpec.key,
          studentStats?.completedOrders ?? 0,
          studentStats?.trustScore ?? 100,
        );
        throw new HttpError(
          403,
          `Đơn khai giá ${targetOrder.declaredValueVnd.toLocaleString("vi-VN")}đ vượt hạn mức ${tierSpec.label} (tối đa ${tierSpec.maxOrderValueVnd.toLocaleString("vi-VN")}đ/đơn). ${hint}`,
        );
      }

      if (!targetOrder.isZeroCod || targetOrder.weightKg <= 0)
        throw new HttpError(409, "Chỉ nhận kiện có trọng lượng hợp lệ và không thu hộ.");
      const nextTotalWeight = loadKg([...weights, targetOrder.weightKg]);
      if (nextTotalWeight > PARCEL_LIMITS.MAX_WEIGHT_KG) {
        throw new HttpError(
          409,
          `Không thể gộp thêm: Tổng trọng lượng sẽ là ${nextTotalWeight} kg, vượt giới hạn an toàn ≤ ${PARCEL_LIMITS.MAX_WEIGHT_KG} kg (Hiện đang mang ${currentWeightKg} kg).`,
        );
      }

      // 2A. Multi-hop Relay Order (claim an OPEN OrderLeg atomically)
      if (targetOrder.isRelay) {
        const candidateLeg = requestedLegId
          ? targetOrder.legs.find((l) => l.id === requestedLegId)
          : targetOrder.legs.find((l) => l.status === "OPEN" && !l.studentId);

        if (!candidateLeg) {
          throw new HttpError(
            409,
            "Chặng tiếp sức này vừa có sinh viên khác nhận hoặc chưa sẵn sàng bàn giao tại Hub.",
          );
        }

        if (
          candidateLeg.originLocker.status !== "ACTIVE" ||
          candidateLeg.destLocker.status !== "ACTIVE"
        ) {
          throw new HttpError(
            409,
            "Trạm lấy hoặc trả của chặng tiếp sức hiện đang tạm bảo trì, vui lòng chọn đơn khác.",
          );
        }

        assertLegTransition(candidateLeg.status, "MATCHED", "STUDENT_ACCEPT_LEG");

        const claimedLeg = await tx.orderLeg.updateMany({
          where: {
            id: candidateLeg.id,
            status: "OPEN",
            studentId: null,
          },
          data: {
            studentId: user.id,
            status: "MATCHED",
            matchedAt: new Date(),
          },
        });

        if (claimedLeg.count === 0) {
          throw new HttpError(
            409,
            "Chặng tiếp sức vừa có sinh viên khác nhận, vui lòng chọn đơn khác.",
          );
        }

        const parent = await tx.order.updateMany({
          where: {
            id: targetOrder.id,
            status: candidateLeg.legNumber === 1 ? "DEPOSITED_ORIGIN" : "IN_TRANSIT",
            isZeroCod: true,
          },
          data: {
            studentId: user.id,
            status: candidateLeg.legNumber === 1 ? "MATCHED" : "IN_TRANSIT",
            matchedAt: targetOrder.matchedAt ?? new Date(),
          },
        });

        if (!parent.count)
          throw new HttpError(409, "Đơn đã đổi trạng thái. Hãy tải lại danh sách.");
        await tx.orderTrackingEvent.create({
          data: {
            orderId: targetOrder.id,
            eventCode: "STUDENT_ASSIGNED",
            title: `Sinh viên đã nhận Chặng ${candidateLeg.legNumber}/2 (${candidateLeg.originLocker.shortName} → ${candidateLeg.destLocker.shortName})`,
            description: `Ghép tuyến ${candidateLeg.recommendedLine}, đang di chuyển tới tủ lấy hàng.`,
            locationName: candidateLeg.originLocker.name,
            slotNumber: candidateLeg.pickupSlotCode,
            lat: candidateLeg.originLocker.lat,
            lng: candidateLeg.originLocker.lng,
            actorRole: "STUDENT",
            actorName: user.fullName,
          },
        });

        const updatedOrder = await tx.order.findUniqueOrThrow({
          where: { id: targetOrder.id },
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

        return {
          order: updatedOrder,
          claimedLegNumber: candidateLeg.legNumber,
          pickupName: candidateLeg.originLocker.shortName,
          dropoffName: candidateLeg.destLocker.shortName,
          lineLabel: candidateLeg.recommendedLine,
          totalBundledCount: currentCount + 1,
          totalBundledWeightKg: nextTotalWeight,
        };
      }

      // 2B. Standard Single-hop Order (OCC atomic claim + batchGroupId link if bundling)
      if (targetOrder.status !== "DEPOSITED_ORIGIN") {
        throw new HttpError(
          409,
          "Đơn hàng vừa có sinh viên khác nhận hoặc chưa sẵn sàng nhận đơn.",
        );
      }
      if (
        targetOrder.pickupLocker.status !== "ACTIVE" ||
        targetOrder.dropoffLocker.status !== "ACTIVE"
      ) {
        throw new HttpError(
          409,
          "Trạm tủ đi hoặc tủ đích của đơn hàng hiện đang bảo trì, vui lòng chọn đơn khác.",
        );
      }
      assertOrderTransition(targetOrder.status, "MATCHED", "STUDENT_ACCEPT");

      const existingBundleId = activeSingleOrders.find((o) => o.batchGroupId)?.batchGroupId;
      const nextBatchGroupId =
        targetOrder.batchGroupId ||
        existingBundleId ||
        (currentCount >= 1 ? `BUNDLE-${crypto.randomInt(10000, 99999)}` : null);

      const claimed = await tx.order.updateMany({
        where: {
          id: params.id,
          status: "DEPOSITED_ORIGIN",
          studentId: null,
        },
        data: {
          studentId: user.id,
          status: "MATCHED",
          matchedAt: new Date(),
          ...(nextBatchGroupId ? { batchGroupId: nextBatchGroupId } : {}),
        },
      });

      if (claimed.count === 0) {
        throw new HttpError(409, "Đơn hàng vừa có sinh viên khác nhận, vui lòng chọn đơn khác.");
      }

      if (nextBatchGroupId && currentCount >= 1 && !existingBundleId) {
        await tx.order.updateMany({
          where: {
            id: { in: activeSingleOrders.map((o) => o.id) },
            batchGroupId: null,
          },
          data: { batchGroupId: nextBatchGroupId },
        });
      }

      const updatedOrder = await tx.order.findUniqueOrThrow({
        where: { id: params.id },
        include: { pickupLocker: true, dropoffLocker: true },
      });

      await tx.orderTrackingEvent.create({
        data: {
          orderId: updatedOrder.id,
          eventCode: "STUDENT_ASSIGNED",
          title: `Sinh viên cùng tuyến đã nhận đơn (${updatedOrder.recommendedLine})`,
          description: `Đối tác ${user.fullName} đang tới ${updatedOrder.pickupLocker.shortName} để mở tủ lấy kiện.`,
          locationName: updatedOrder.pickupLocker.name,
          slotNumber: updatedOrder.pickupSlotCode,
          lat: updatedOrder.pickupLocker.lat,
          lng: updatedOrder.pickupLocker.lng,
          actorRole: "STUDENT",
          actorName: user.fullName,
        },
      });

      return {
        order: updatedOrder,
        claimedLegNumber: null as number | null,
        pickupName: updatedOrder.pickupLocker.shortName,
        dropoffName: updatedOrder.dropoffLocker.shortName,
        lineLabel: updatedOrder.recommendedLine,
        totalBundledCount: currentCount + 1,
        totalBundledWeightKg: nextTotalWeight,
      };
    });

    const legSuffix = result.claimedLegNumber ? ` (Chặng ${result.claimedLegNumber}/2)` : "";

    await sendNotification({
      userId: result.order.merchantId,
      orderId: result.order.id,
      type: "ORDER_MATCHED",
      title: `Sinh viên đã nhận đơn ${result.order.trackingCode}${legSuffix}`,
      message: `Đối tác sinh viên ${user.fullName} đã ghép tuyến ${result.lineLabel} và đang tới ${result.pickupName} để lấy kiện hàng.`,
    });

    void dispatchMerchantWebhook({
      merchantId: result.order.merchantId,
      orderId: result.order.id,
      event: "order.matched",
      data: {
        trackingCode: result.order.trackingCode,
        status: result.order.status,
        legNumber: result.claimedLegNumber,
        studentName: user.fullName,
        pickupLocker: result.pickupName,
        dropoffLocker: result.dropoffName,
      },
    });

    return NextResponse.json({
      order: studentOrder(result.order),
      bundling: {
        activeCount: result.totalBundledCount,
        maxCount: MAX_BUNDLED_ORDERS,
        totalWeightKg: result.totalBundledWeightKg,
        maxWeightKg: PARCEL_LIMITS.MAX_WEIGHT_KG,
      },
      message: `Đã nhận đơn ${result.order.trackingCode}${legSuffix}! Đang mang ${result.totalBundledCount}/${MAX_BUNDLED_ORDERS} đơn (${result.totalBundledWeightKg}/${PARCEL_LIMITS.MAX_WEIGHT_KG} kg). Mời bạn tới ${result.pickupName} quét QR/OTP.`,
    });
  } catch (err) {
    if (err instanceof StateTransitionError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (["P2034", "P2028", "P1008"].includes(String((err as { code?: string })?.code)))
      return NextResponse.json({ error: "Đang có người nhận đơn. Hãy tải lại." }, { status: 409 });
    console.error("POST /api/student/orders/[id]/accept error:", err);
    return NextResponse.json({ error: "Lỗi nhận đơn hàng" }, { status: 500 });
  }
}
