import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import { prisma } from "@/lib/prisma";

export type MerchantWebhookEvent =
  | "order.created"
  | "order.matched"
  | "order.picked_up"
  | "order.relay_handoff"
  | "order.dropped_off"
  | "order.completed"
  | "order.cancelled"
  | "order.return_created"
  | "webhook.test";

export class WebhookUrlError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "WebhookUrlError";
    this.statusCode = statusCode;
  }
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIp(address: string): boolean {
  const normalized = address.trim().toLowerCase();
  if (!normalized) return true;

  // Handle IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
  if (normalized.startsWith("::ffff:")) {
    const v4 = normalized.slice(7);
    if (net.isIPv4(v4)) return isPrivateIpv4(v4);
  }

  if (net.isIPv4(normalized)) {
    return isPrivateIpv4(normalized);
  }

  if (net.isIPv6(normalized)) {
    if (
      normalized === "::" ||
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb") ||
      normalized.startsWith("ff")
    ) {
      return true;
    }
    return false;
  }

  return true;
}

/**
 * Anti-SSRF validator for Merchant Webhook URLs.
 * Blocks loopback, RFC1918 private networks, link-local / cloud metadata IPs,
 * non-HTTP(S) schemes, and HTTP in production.
 */
export async function assertSafeWebhookUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new WebhookUrlError("Webhook URL không đúng định dạng hợp lệ.");
  }

  const isProd = process.env.NODE_ENV === "production";
  if (isProd && parsed.protocol !== "https:") {
    throw new WebhookUrlError(
      "Trên môi trường vận hành, Webhook URL bắt buộc sử dụng giao thức HTTPS."
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new WebhookUrlError("Webhook URL chỉ chấp nhận giao thức http:// hoặc https://.");
  }

  if (parsed.username || parsed.password) {
    throw new WebhookUrlError("Webhook URL không được chứa thông tin đăng nhập (user:pass).");
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname === "metadata.google.internal"
  ) {
    throw new WebhookUrlError(
      "Webhook URL không được trỏ tới địa chỉ nội bộ (localhost / mạng riêng / metadata)."
    );
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new WebhookUrlError(
        "Webhook URL bị chặn vì trỏ tới dải IP nội bộ hoặc mạng riêng (Anti-SSRF)."
      );
    }
    return parsed;
  }

  let resolved: { address: string }[];
  try {
    resolved = await dns.lookup(hostname, { all: true });
  } catch {
    throw new WebhookUrlError("Không thể phân giải tên miền của Webhook URL.");
  }

  if (!resolved.length || resolved.some((entry) => isPrivateIp(entry.address))) {
    throw new WebhookUrlError(
      "Tên miền Webhook phân giải về IP nội bộ không được phép (Anti-SSRF)."
    );
  }

  return parsed;
}

export function signWebhookPayload(rawPayload: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(rawPayload, "utf8")
    .digest("hex");
}

export async function dispatchMerchantWebhook(params: {
  merchantId: string;
  orderId?: string | null;
  event: MerchantWebhookEvent;
  data: Record<string, unknown>;
  overrideUrl?: string;
}) {
  try {
    const merchant = await prisma.user.findUnique({
      where: { id: params.merchantId },
      select: {
        id: true,
        merchantWebhookUrl: true,
        merchantWebhookSecret: true,
      },
    });

    const targetUrl = (params.overrideUrl || merchant?.merchantWebhookUrl || "").trim();
    if (!merchant || !targetUrl || targetUrl === "local://echo") {
      return null;
    }

    // Enforce Anti-SSRF before making any outbound HTTP call
    let safeUrl: URL;
    try {
      safeUrl = await assertSafeWebhookUrl(targetUrl);
    } catch (err) {
      if (params.event === "webhook.test") {
        throw err;
      }
      console.warn("[merchant-webhook] blocked unsafe webhook target:", targetUrl);
      return null;
    }

    let secret = merchant.merchantWebhookSecret?.trim() || "";
    if (!secret) {
      secret = `whsec_${crypto.randomBytes(16).toString("hex")}`;
      await prisma.user.update({
        where: { id: merchant.id },
        data: { merchantWebhookSecret: secret },
      });
    }

    const payloadObj = {
      event: params.event,
      timestamp: new Date().toISOString(),
      data: params.data,
    };
    const rawBody = JSON.stringify(payloadObj);
    const signature = signWebhookPayload(rawBody, secret);

    const startedAt = Date.now();
    let responseStatus: number | null = null;
    let responseBody = "";
    let success = false;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(safeUrl.toString(), {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-UniWay-Event": params.event,
          "X-UniWay-Signature": `sha256=${signature}`,
        },
        body: rawBody,
        signal: controller.signal,
      });
      clearTimeout(timer);
      responseStatus = res.status;
      success = res.ok;
      // Avoid echoing arbitrary raw internal response bodies
      responseBody = success
        ? `OK (HTTP ${res.status})`
        : `Endpoint phản hồi lỗi HTTP ${res.status}`;
    } catch {
      responseStatus = 0;
      responseBody = "Không thể kết nối tới Webhook URL (timeout, redirect bị chặn hoặc lỗi mạng).";
      success = false;
    }

    const durationMs = Math.max(1, Date.now() - startedAt);

    const log = await prisma.merchantWebhookLog.create({
      data: {
        userId: merchant.id,
        orderId: params.orderId ?? null,
        event: params.event,
        targetUrl: safeUrl.toString(),
        requestPayload: rawBody,
        signature,
        responseStatus,
        responseBody,
        success,
        durationMs,
      },
    });

    return log;
  } catch (err) {
    if (err instanceof WebhookUrlError) {
      throw err;
    }
    console.error("[merchant-webhook] dispatch error:", err);
    return null;
  }
}
