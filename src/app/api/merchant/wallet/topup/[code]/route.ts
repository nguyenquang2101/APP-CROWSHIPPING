export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { buildVietQrUrl, getVietQrConfig } from "@/lib/vietqr";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: { code: string } }
) {
  try {
    const { user, error } = await requireRole(["MERCHANT"]);
    if (error) return error;

    const paymentCode = context.params.code.trim().toUpperCase();
    let paymentOrder = await prisma.paymentOrder.findUnique({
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
        { error: "Bạn không có quyền xem lệnh nạp này" },
        { status: 403 }
      );
    }

    // Auto-expire if past 15-minute window and still pending
    if (
      paymentOrder.status === "PENDING" &&
      paymentOrder.expiresAt.getTime() <= Date.now()
    ) {
      await prisma.paymentOrder.updateMany({
        where: { id: paymentOrder.id, status: "PENDING" },
        data: { status: "EXPIRED" },
      });
      const refreshed = await prisma.paymentOrder.findUnique({
        where: { id: paymentOrder.id },
      });
      if (refreshed) {
        paymentOrder = refreshed;
      }
    }

    const latestUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { walletBalance: true, escrowBalance: true },
    });

    const cfg = getVietQrConfig();

    return NextResponse.json({
      paymentOrder,
      walletBalance: latestUser?.walletBalance ?? user.walletBalance,
      escrowBalance: latestUser?.escrowBalance ?? user.escrowBalance,
      vietqr: {
        bankCode: cfg.bankCode,
        bankDisplayName: cfg.bankDisplayName,
        accountNo: cfg.accountNo,
        accountName: cfg.accountName,
        amountVnd: paymentOrder.amountVnd,
        paymentCode: paymentOrder.paymentCode,
        qrImageUrl: buildVietQrUrl({
          amountVnd: paymentOrder.amountVnd,
          paymentCode: paymentOrder.paymentCode,
          config: cfg,
        }),
      },
    });
  } catch (error) {
    console.error("GET /api/merchant/wallet/topup/[code] error:", error);
    return NextResponse.json(
      { error: "Không thể kiểm tra trạng thái nạp ví" },
      { status: 500 }
    );
  }
}
