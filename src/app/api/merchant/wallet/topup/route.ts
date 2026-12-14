export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import {
  buildVietQrUrl,
  getVietQrConfig,
  isLocalSepaySandboxEnabled,
} from "@/lib/vietqr";

export const dynamic = "force-dynamic";

const createTopupSchema = z.object({
  amountVnd: z.number().int().min(10000).max(50000000).default(500000),
});

async function generateUniquePaymentCode(): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const digits = crypto.randomInt(10000, 100000); // 5 digits, e.g. UW10482
    const candidate = `UW${digits}`;
    const existing = await prisma.paymentOrder.findUnique({
      where: { paymentCode: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
  }
  // Fallback with 6 digits if 5-digit space is dense
  const fallbackDigits = crypto.randomInt(100000, 1000000);
  return `UW${fallbackDigits}`;
}

export async function GET() {
  try {
    const { user, error } = await requireRole(["MERCHANT"]);
    if (error) return error;

    const now = new Date();
    // Auto-expire overdue pending top-up orders for this merchant
    await prisma.paymentOrder.updateMany({
      where: {
        userId: user.id,
        status: "PENDING",
        expiresAt: { lte: now },
      },
      data: { status: "EXPIRED" },
    });

    const paymentOrders = await prisma.paymentOrder.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    const cfg = getVietQrConfig();

    return NextResponse.json({
      paymentOrders,
      bankConfig: cfg,
      sandboxEnabled: isLocalSepaySandboxEnabled(),
    });
  } catch (error) {
    console.error("GET /api/merchant/wallet/topup error:", error);
    return NextResponse.json(
      { error: "Không thể tải lịch sử lệnh nạp VietQR" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { user, error } = await requireRole(["MERCHANT"]);
    if (error) return error;

    const body = await request.json().catch(() => ({}));
    const parsed = createTopupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Số tiền nạp phải từ 10.000đ đến 50.000.000đ" },
        { status: 400 }
      );
    }

    const paymentCode = await generateUniquePaymentCode();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    const paymentOrder = await prisma.paymentOrder.create({
      data: {
        paymentCode,
        userId: user.id,
        amountVnd: parsed.data.amountVnd,
        status: "PENDING",
        expiresAt,
      },
    });

    const cfg = getVietQrConfig();
    const qrImageUrl = buildVietQrUrl({
      amountVnd: paymentOrder.amountVnd,
      paymentCode: paymentOrder.paymentCode,
      config: cfg,
    });

    return NextResponse.json(
      {
        paymentOrder,
        vietqr: {
          bankCode: cfg.bankCode,
          bankDisplayName: cfg.bankDisplayName,
          accountNo: cfg.accountNo,
          accountName: cfg.accountName,
          amountVnd: paymentOrder.amountVnd,
          paymentCode: paymentOrder.paymentCode,
          qrImageUrl,
        },
        sandboxEnabled: isLocalSepaySandboxEnabled(),
        message: `Đã tạo mã VietQR nạp ${paymentOrder.amountVnd.toLocaleString("vi-VN")}đ (${paymentOrder.paymentCode}). Vui lòng chuyển khoản trong 15 phút.`,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/merchant/wallet/topup error:", error);
    return NextResponse.json(
      { error: "Không thể tạo lệnh nạp VietQR" },
      { status: 500 }
    );
  }
}
