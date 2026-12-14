export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import {
  getSepayWebhookSecret,
  getVietQrConfig,
  isLocalSepaySandboxEnabled,
} from "@/lib/vietqr";
import { POST as sepayWebhookPost } from "@/app/api/webhooks/sepay/route";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: { code: string } }
) {
  try {
    if (!isLocalSepaySandboxEnabled()) {
      return NextResponse.json(
        { error: "Chế độ giả lập SePay Local Sandbox không được bật trên môi trường này." },
        { status: 403 }
      );
    }

    const { user, error } = await requireRole(["MERCHANT"]);
    if (error) return error;

    const paymentCode = context.params.code.trim().toUpperCase();
    const paymentOrder = await prisma.paymentOrder.findUnique({
      where: { paymentCode },
    });

    if (!paymentOrder) {
      return NextResponse.json(
        { error: "Không tìm thấy lệnh nạp VietQR" },
        { status: 404 }
      );
    }

    if (paymentOrder.userId !== user.id) {
      return NextResponse.json(
        { error: "Bạn không có quyền thao tác lệnh nạp này" },
        { status: 403 }
      );
    }

    if (paymentOrder.status === "PAID") {
      return NextResponse.json(
        { error: "Lệnh nạp này đã được đối soát thành công trước đó." },
        { status: 409 }
      );
    }

    if (
      paymentOrder.status === "EXPIRED" ||
      paymentOrder.expiresAt.getTime() <= Date.now()
    ) {
      await prisma.paymentOrder.updateMany({
        where: { id: paymentOrder.id, status: "PENDING" },
        data: { status: "EXPIRED" },
      });
      return NextResponse.json(
        { error: "Mã VietQR đã hết hạn 15 phút. Vui lòng tạo mã nạp mới." },
        { status: 400 }
      );
    }

    const cfg = getVietQrConfig();
    const simulatedSePayId =
      Math.floor(Date.now() / 1000) * 1000 + crypto.randomInt(100, 999);
    const nowFormatted = new Date().toISOString().replace("T", " ").slice(0, 19);

    const sepayPayload = {
      id: simulatedSePayId,
      gateway: cfg.bankCode === "MB" ? "MBBank" : cfg.bankCode,
      transactionDate: nowFormatted,
      accountNumber: cfg.accountNo,
      code: paymentOrder.paymentCode,
      content: `CHUYEN TIEN NAP VI UNIWAY ${paymentOrder.paymentCode}`,
      transferType: "in",
      transferAmount: paymentOrder.amountVnd,
      referenceCode: `FT${simulatedSePayId}`,
    };

    // Invoke the exact production SePay webhook handler with valid Apikey header
    const webhookRequest = new Request("http://localhost/api/webhooks/sepay", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Apikey ${getSepayWebhookSecret()}`,
      },
      body: JSON.stringify(sepayPayload),
    });

    const webhookResponse = await sepayWebhookPost(webhookRequest);
    const webhookJson = await webhookResponse.json().catch(() => ({}));

    if (!webhookResponse.ok) {
      return NextResponse.json(
        {
          error: "Webhook SePay từ chối yêu cầu giả lập",
          webhookStatus: webhookResponse.status,
          webhookBody: webhookJson,
        },
        { status: 502 }
      );
    }

    const [updatedOrder, updatedUser] = await Promise.all([
      prisma.paymentOrder.findUnique({ where: { id: paymentOrder.id } }),
      prisma.user.findUnique({
        where: { id: user.id },
        select: { walletBalance: true, escrowBalance: true },
      }),
    ]);

    return NextResponse.json({
      success: true,
      webhookStatus: webhookResponse.status,
      webhookBody: webhookJson,
      paymentOrder: updatedOrder,
      walletBalance: updatedUser?.walletBalance ?? user.walletBalance,
      message: `Local Sandbox đã bắn Webhook SePay thành công (+${paymentOrder.amountVnd.toLocaleString("vi-VN")}đ · mã ${paymentOrder.paymentCode}).`,
    });
  } catch (error) {
    console.error("POST /api/merchant/wallet/topup/[code]/simulate error:", error);
    return NextResponse.json(
      { error: "Không thể giả lập Webhook SePay" },
      { status: 500 }
    );
  }
}
