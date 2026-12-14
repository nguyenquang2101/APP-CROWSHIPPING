export const runtime = "nodejs";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { assertSafeWebhookUrl, WebhookUrlError } from "@/lib/merchant-webhook";

export const dynamic = "force-dynamic";

const integrationActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ROTATE_API_KEY"),
  }),
  z.object({
    action: z.literal("SAVE_WEBHOOK"),
    webhookUrl: z.string().trim().max(300),
    regenerateSecret: z.boolean().optional().default(false),
  }),
]);

export async function GET() {
  const { user, error } = await requireRole(["MERCHANT"]);
  if (error) return error;

  const [merchant, logs] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: {
        merchantApiKey: true,
        merchantWebhookUrl: true,
        merchantWebhookSecret: true,
      },
    }),
    prisma.merchantWebhookLog.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  return NextResponse.json({
    apiKey: merchant?.merchantApiKey ?? null,
    webhookUrl: merchant?.merchantWebhookUrl ?? "",
    webhookSecret: merchant?.merchantWebhookSecret ?? null,
    logs,
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireRole(["MERCHANT"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = integrationActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Yêu cầu cấu hình API/Webhook không hợp lệ" },
        { status: 400 }
      );
    }

    if (parsed.data.action === "ROTATE_API_KEY") {
      const apiKey = `uw_live_${crypto.randomBytes(16).toString("hex")}`;
      const updated = await prisma.user.update({
        where: { id: user.id },
        data: { merchantApiKey: apiKey },
        select: { merchantApiKey: true },
      });

      return NextResponse.json({
        apiKey: updated.merchantApiKey,
        message: "Đã sinh khóa API Key mới cho Cửa hàng!",
      });
    }

    // SAVE_WEBHOOK
    const urlStr = parsed.data.webhookUrl;
    if (urlStr && urlStr !== "local://echo") {
      try {
        await assertSafeWebhookUrl(urlStr);
      } catch (err) {
        const msg =
          err instanceof WebhookUrlError
            ? err.message
            : "Webhook URL không hợp lệ hoặc vi phạm quy tắc bảo mật Anti-SSRF.";
        return NextResponse.json({ error: msg }, { status: 400 });
      }
    }

    const existing = await prisma.user.findUnique({
      where: { id: user.id },
      select: { merchantWebhookSecret: true },
    });

    const nextSecret =
      parsed.data.regenerateSecret || !existing?.merchantWebhookSecret
        ? `whsec_${crypto.randomBytes(16).toString("hex")}`
        : existing.merchantWebhookSecret;

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        merchantWebhookUrl: urlStr || null,
        merchantWebhookSecret: nextSecret,
      },
      select: {
        merchantWebhookUrl: true,
        merchantWebhookSecret: true,
      },
    });

    return NextResponse.json({
      webhookUrl: updated.merchantWebhookUrl ?? "",
      webhookSecret: updated.merchantWebhookSecret,
      message: "Đã lưu cấu hình Webhook URL & chữ ký HMAC-SHA256 thành công!",
    });
  } catch (err) {
    console.error("POST /api/merchant/integrations error:", err);
    return NextResponse.json(
      { error: "Không thể cập nhật cấu hình API & Webhook" },
      { status: 500 }
    );
  }
}
