export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sendNotification } from "@/lib/notify";

export const dynamic = "force-dynamic";

const proxySchema = z.object({
  proxyRecipientName: z
    .string()
    .trim()
    .min(2, "Vui lòng nhập họ tên người nhận hộ (tối thiểu 2 ký tự)")
    .max(60),
});

export async function POST(request: Request, { params }: { params: { token: string } }) {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = proxySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Tên người nhận hộ không hợp lệ" },
        { status: 400 },
      );
    }

    const raw = params.token.trim();

    // STRICT AuthZ: Only secret recipientPickupToken may mint a proxy OTP (NEVER public trackingCode!)
    const order = await prisma.order.findFirst({
      where: {
        OR: [{ recipientPickupToken: raw }, { recipientPickupToken: raw.toLowerCase() }],
      },
      include: { dropoffLocker: true },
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
              "Không thể tạo mã nhận hộ bằng mã vận đơn công khai. Vui lòng nhập 4 số cuối SĐT nhận hàng hoặc mở đúng liên kết bảo mật.",
          },
          { status: 403 },
        );
      }
      return NextResponse.json({ error: "Không tìm thấy vận đơn" }, { status: 404 });
    }

    if (order.completedAt || ["COMPLETED", "CANCELLED", "INCIDENT"].includes(order.status)) {
      return NextResponse.json(
        { error: "Đơn hàng đã hoàn tất hoặc đã hủy, không thể tạo mã nhận hộ." },
        { status: 400 },
      );
    }

    let proxyOtp = String(crypto.randomInt(100000, 1000000));
    if (proxyOtp === order.recipientOtp) {
      proxyOtp = String(crypto.randomInt(100000, 1000000));
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const o = await tx.order.update({
        where: {
          id: order.id,
          status: order.status,
          proxyAuthorizedAt: order.proxyAuthorizedAt,
          completedAt: null,
        },
        data: {
          proxyOtp,
          proxyRecipientName: parsed.data.proxyRecipientName,
          proxyAuthorizedAt: now,
          proxyUsedAt: null,
        },
        select: {
          id: true,
          trackingCode: true,
          proxyOtp: true,
          proxyRecipientName: true,
          proxyAuthorizedAt: true,
        },
      });

      // NEVER write plaintext proxyOtp into LockerAuditLog.note!
      await tx.lockerAuditLog.create({
        data: {
          lockerId: order.dropoffLockerId,
          slotCode: order.dropoffSlotCode || "PENDING",
          orderId: order.id,
          actorId: null,
          actorRole: "RECIPIENT",
          action: "PROXY_AUTHORIZED",
          note: `Khách ${order.recipientName} ủy quyền cho người thân "${parsed.data.proxyRecipientName}" nhận hộ (Đã cấp mã OTP 1 lần bảo mật)`,
        },
      });

      return o;
    });

    await sendNotification({
      userId: order.merchantId,
      orderId: order.id,
      type: "SYSTEM",
      title: `Khách ủy quyền nhận hộ · ${order.trackingCode}`,
      message: `Người nhận ${order.recipientName} đã tạo mã OTP 1 lần cho "${parsed.data.proxyRecipientName}" tới ${order.dropoffLocker.shortName} nhận hộ.`,
    });

    return NextResponse.json(
      {
        proxyOtp: updated.proxyOtp,
        proxyRecipientName: updated.proxyRecipientName,
        proxyAuthorizedAt: updated.proxyAuthorizedAt,
        message: `Đã sinh mã nhận hộ dùng 1 lần (${updated.proxyOtp}) cho ${updated.proxyRecipientName}!`,
      },
      { status: 201 },
    );
  } catch (err) {
    if ((err as { code?: string })?.code === "P2025")
      return NextResponse.json({ error: "Đơn đã thay đổi, hãy tải lại." }, { status: 409 });
    console.error("POST /api/track/[token]/proxy error:", err);
    return NextResponse.json({ error: "Không thể tạo mã ủy quyền nhận hộ" }, { status: 500 });
  }
}
