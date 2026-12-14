import { prisma } from "@/lib/prisma";

export type NotificationType =
  | "DEPOSIT_PAID"
  | "ORDER_MATCHED"
  | "ORDER_DROPPED_DEST"
  | "WALLET_REWARD"
  | "KYC_DECISION"
  | "WITHDRAWAL_DECISION"
  | "INCIDENT_UPDATE"
  | "BUNDLE_REROUTED"
  | "ORDER_RELEASED"
  | "SYSTEM";

export interface SendNotificationParams {
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  orderId?: string | null;
  telegramChatId?: string | null;
}

async function dispatchTelegramOptional(title: string, message: string, chatId?: string | null) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const targetChatId = (chatId || process.env.TELEGRAM_ADMIN_CHAT_ID)?.trim();
  if (!botToken || !targetChatId) return;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: targetChatId,
        text: `🔔 *UniWay — ${title}*\n${message}`,
        parse_mode: "Markdown",
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
  } catch (err) {
    console.warn("[notify] Optional Telegram delivery skipped:", err instanceof Error ? err.message : err);
  }
}

/**
 * Persists an in-app Notification to DB and optionally forwards to Telegram Bot API
 * when TELEGRAM_BOT_TOKEN is configured in environment variables.
 */
export async function sendNotification(params: SendNotificationParams) {
  try {
    const notification = await prisma.notification.create({
      data: {
        userId: params.userId,
        title: params.title,
        message: params.message,
        type: params.type,
        orderId: params.orderId ?? null,
        isRead: false,
      },
    });

    // Fire-and-forget optional external Telegram channel (no-op locally when token is empty)
    void dispatchTelegramOptional(params.title, params.message, params.telegramChatId);

    return notification;
  } catch (err) {
    console.error("[notify] Failed to save notification:", err);
    return null;
  }
}

export async function notifyAdmins(params: {
  title: string;
  message: string;
  type: NotificationType;
  orderId?: string | null;
}) {
  try {
    const admins = await prisma.user.findMany({
      where: { role: "ADMIN" },
      select: { id: true },
    });
    if (admins.length === 0) return;

    await prisma.notification.createMany({
      data: admins.map((a) => ({
        userId: a.id,
        title: params.title,
        message: params.message,
        type: params.type,
        orderId: params.orderId ?? null,
        isRead: false,
      })),
    });

    void dispatchTelegramOptional(params.title, params.message);
  } catch (err) {
    console.error("[notify] Failed to notify admins:", err);
  }
}
