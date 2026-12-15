export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSepayWebhookSecret, getVietQrConfig } from "@/lib/vietqr";
import { sendNotification } from "@/lib/notify";

export const dynamic = "force-dynamic";

interface SePayWebhookPayload {
  id?: number | string;
  gateway?: string;
  transactionDate?: string;
  accountNumber?: string;
  code?: string | null;
  content?: string | null;
  transferType?: string;
  transferAmount?: number | string;
  referenceCode?: string | null;
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash("sha256").update(a, "utf8").digest();
  const digestB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function verifySepayAuthentication(request: Request, rawBody: string): boolean {
  const secret = getSepayWebhookSecret();
  if (!secret) return false;

  // 1. Authorization: Apikey <SEPAY_WEBHOOK_SECRET>
  const authHeader = request.headers.get("authorization")?.trim() ?? "";
  const apiKeyMatch = authHeader.match(/^Apikey\s+(.+)$/i);
  if (apiKeyMatch && apiKeyMatch[1]) {
    if (timingSafeStringEqual(apiKeyMatch[1].trim(), secret)) {
      return true;
    }
  }

  // 2. HMAC-SHA256 signature via X-SePay-Signature
  const signatureHeader = request.headers.get("x-sepay-signature")?.trim() ?? "";
  if (signatureHeader) {
    const normalizedSig = signatureHeader.replace(/^sha256=/i, "").trim().toLowerCase();
    const expectedHmac = crypto
      .createHmac("sha256", secret)
      .update(rawBody, "utf8")
      .digest("hex")
      .toLowerCase();
    if (timingSafeStringEqual(normalizedSig, expectedHmac)) {
      return true;
    }
  }

  return false;
}

function extractPaymentCode(payload: SePayWebhookPayload): string | null {
  const candidates = [payload.code, payload.content];
  for (const field of candidates) {
    if (typeof field !== "string" || !field.trim()) continue;
    const match = field.match(/\b(UW\d{4,10})\b/i) || field.match(/(UW\d{4,10})/i);
    if (match && match[1]) {
      return match[1].toUpperCase();
    }
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();

    if (!verifySepayAuthentication(request, rawBody)) {
      return NextResponse.json(
        { success: false, error: "Xác thực Webhook SePay không hợp lệ" },
        { status: 401 }
      );
    }

    let payload: SePayWebhookPayload;
    try {
      payload = JSON.parse(rawBody) as SePayWebhookPayload;
    } catch {
      return NextResponse.json(
        { success: false, error: "Payload JSON không hợp lệ" },
        { status: 400 }
      );
    }

    // Only reconcile incoming bank transfers
    const transferType = String(payload.transferType ?? "").toLowerCase();
    if (transferType !== "in") {
      return NextResponse.json({ success: true }, { status: 200 });
    }

    // Verify destination bank account matches our configured receiving account (when provided)
    const configuredAccount = getVietQrConfig().accountNo.replace(/\D/g, "");
    const payloadAccount = String(payload.accountNumber ?? "").replace(/\D/g, "");
    if (configuredAccount && payloadAccount && payloadAccount !== configuredAccount) {
      console.warn(
        `[sepay-webhook] Account number mismatch: received ${payloadAccount}, expected ${configuredAccount}`
      );
      return NextResponse.json({ success: true }, { status: 200 });
    }

    const externalTxId =
      payload.id !== undefined && payload.id !== null ? String(payload.id).trim() : "";
    if (!externalTxId) {
      return NextResponse.json({ success: true }, { status: 200 });
    }

    // Fast idempotency check: if this SePay transaction id was already processed, return 200 immediately
    const existingByExternalId = await prisma.paymentOrder.findUnique({
      where: { externalTxId },
      select: { id: true },
    });
    if (existingByExternalId) {
      return NextResponse.json({ success: true }, { status: 200 });
    }

    const paymentCode = extractPaymentCode(payload);
    if (!paymentCode) {
      return NextResponse.json({ success: true }, { status: 200 });
    }

    const transferAmountVnd = Math.floor(Number(payload.transferAmount));
    if (!Number.isFinite(transferAmountVnd) || transferAmountVnd <= 0) {
      return NextResponse.json({ success: true }, { status: 200 });
    }

    const paymentOrder = await prisma.paymentOrder.findUnique({
      where: { paymentCode },
    });

    if (!paymentOrder || paymentOrder.status === "PAID") {
      return NextResponse.json({ success: true }, { status: 200 });
    }

    // Do not auto-credit if bank transfer amount is less than expected payment order amount
    if (transferAmountVnd < paymentOrder.amountVnd) {
      console.warn(
        `[sepay-webhook] Underpayment for ${paymentCode}: received ${transferAmountVnd}, expected ${paymentOrder.amountVnd}`
      );
      return NextResponse.json({ success: true }, { status: 200 });
    }

    const gatewayName = String(payload.gateway || "VietQR").trim();
    const referenceSuffix = payload.referenceCode ? ` · Ref ${payload.referenceCode}` : "";

    let creditedResult: {
      userId: string;
      walletBalance: number;
    } | null = null;

    try {
      creditedResult = await prisma.$transaction(async (tx) => {
        // Atomic conditional update to guarantee single-credit even under concurrent webhook retries
        const claimed = await tx.paymentOrder.updateMany({
          where: {
            id: paymentOrder.id,
            status: { not: "PAID" },
            externalTxId: null,
          },
          data: {
            status: "PAID",
            externalTxId,
            gateway: gatewayName,
            paidAt: new Date(),
          },
        });

        if (claimed.count === 0) {
          return null;
        }

        const updatedUser = await tx.user.update({
          where: { id: paymentOrder.userId },
          data: {
            walletBalance: { increment: transferAmountVnd },
          },
          select: {
            id: true,
            walletBalance: true,
          },
        });

        await tx.walletTransaction.create({
          data: {
            userId: paymentOrder.userId,
            type: "DEPOSIT",
            status: "COMPLETED",
            amountVnd: transferAmountVnd,
            description: `Nạp ví VietQR tự động (${paymentCode}) qua ${gatewayName} · SePay #${externalTxId}${referenceSuffix}`,
          },
        });

        return {
          userId: updatedUser.id,
          walletBalance: updatedUser.walletBalance,
        };
      });
    } catch (txError) {
      // Unique constraint collision on externalTxId during concurrent webhook delivery -> idempotent 200
      if (
        txError instanceof Prisma.PrismaClientKnownRequestError &&
        txError.code === "P2002"
      ) {
        return NextResponse.json({ success: true }, { status: 200 });
      }
      throw txError;
    }

    if (creditedResult) {
      await sendNotification({
        userId: creditedResult.userId,
        type: "DEPOSIT_PAID",
        title: `Nạp ví VietQR thành công (+${transferAmountVnd.toLocaleString("vi-VN")}đ)`,
        message: `Hệ thống đã đối soát tự động lệnh ${paymentCode} qua ${gatewayName}. Số dư Ví ký quỹ Zero-COD hiện tại: ${creditedResult.walletBalance.toLocaleString("vi-VN")}đ.`,
      });
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("POST /api/webhooks/sepay error:", error);
    return NextResponse.json(
      { success: false, error: "Lỗi xử lý Webhook SePay" },
      { status: 500 }
    );
  }
}
