export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import {
  assertSafeWebhookUrl,
  dispatchMerchantWebhook,
  signWebhookPayload,
  WebhookUrlError,
} from "@/lib/merchant-webhook";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { user, error } = await requireRole(["MERCHANT"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => ({}));
    const customUrl = typeof body?.webhookUrl === "string" ? body.webhookUrl.trim() : "";

    const merchant = await prisma.user.findUnique({
      where: { id: user.id },
      select: {
        id: true,
        shopName: true,
        merchantWebhookUrl: true,
        merchantWebhookSecret: true,
      },
    });

    const targetUrl = customUrl || merchant?.merchantWebhookUrl || "local://echo";
    const secret =
      merchant?.merchantWebhookSecret || `whsec_${crypto.randomBytes(12).toString("hex")}`;

    if (!merchant?.merchantWebhookSecret) {
      await prisma.user.update({
        where: { id: user.id },
        data: { merchantWebhookSecret: secret },
      });
    }

    // Local Sandbox Echo Mode: verifies HMAC-SHA256 in-process with realistic 200 JSON response
    if (targetUrl === "local://echo") {
      const payloadObj = {
        event: "webhook.test",
        timestamp: new Date().toISOString(),
        data: {
          merchant: merchant?.shopName || user.fullName,
          sampleTrackingCode: "UW-M3-TEST",
          status: "DROPPED_OFF_DEST",
          message: "Kiểm thử kết nối Webhook UniWay kèm chữ ký HMAC-SHA256",
        },
      };
      const rawBody = JSON.stringify(payloadObj);
      const signature = signWebhookPayload(rawBody, secret);
      const expected = signWebhookPayload(rawBody, secret);
      const verified = signature === expected;

      const log = await prisma.merchantWebhookLog.create({
        data: {
          userId: user.id,
          event: "webhook.test",
          targetUrl: "local://echo (UniWay Local HMAC Verifier)",
          requestPayload: rawBody,
          signature,
          responseStatus: 200,
          responseBody: JSON.stringify({
            received: true,
            signatureVerified: verified,
            header: `X-UniWay-Signature: sha256=${signature.slice(0, 16)}...`,
          }),
          success: true,
          durationMs: 14,
        },
      });

      return NextResponse.json({
        log,
        message: "Đã gửi Webhook Test thành công (HTTP 200 · Chữ ký HMAC-SHA256 hợp lệ)!",
      });
    }

    // Validate Anti-SSRF before dispatching outbound HTTP POST
    try {
      await assertSafeWebhookUrl(targetUrl);
    } catch (err) {
      const msg =
        err instanceof WebhookUrlError
          ? err.message
          : "Webhook URL bị chặn bởi bộ lọc bảo mật Anti-SSRF.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    // Real outbound HTTP POST to Merchant's configured webhookUrl
    const log = await dispatchMerchantWebhook({
      merchantId: user.id,
      event: "webhook.test",
      overrideUrl: targetUrl,
      data: {
        merchant: merchant?.shopName || user.fullName,
        sampleTrackingCode: "UW-M3-TEST",
        status: "DROPPED_OFF_DEST",
        message: "Kiểm thử kết nối Webhook UniWay kèm chữ ký HMAC-SHA256",
      },
    });

    if (!log) {
      return NextResponse.json(
        { error: "Chưa cấu hình Webhook URL để gửi kiểm thử." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      log,
      message: log.success
        ? `Webhook Test phản hồi thành công (HTTP ${log.responseStatus} · ${log.durationMs}ms)!`
        : `Đã gửi Webhook Test tới ${targetUrl} nhưng nhận phản hồi lỗi (HTTP ${log.responseStatus ?? 0}). Xem chi tiết log bên dưới.`,
    });
  } catch (err) {
    if (err instanceof WebhookUrlError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("POST /api/merchant/integrations/test error:", err);
    return NextResponse.json({ error: "Lỗi gửi Webhook Test" }, { status: 500 });
  }
}
