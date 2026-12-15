"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  KeyRound,
  Webhook,
  Copy,
  Check,
  RefreshCw,
  Send,
  CheckCircle2,
  XCircle,
  Eye,
  EyeOff,
  ShieldCheck,
} from "lucide-react";

interface WebhookLogItem {
  id: string;
  event: string;
  targetUrl: string;
  requestPayload: string;
  signature: string;
  responseStatus?: number | null;
  responseBody?: string | null;
  success: boolean;
  durationMs: number;
  createdAt: string;
}

export function IntegrationsTab({ onToast }: { onToast: (msg: string) => void }) {
  const [loading, setLoading] = useState(true);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookSecret, setWebhookSecret] = useState<string | null>(null);
  const [logs, setLogs] = useState<WebhookLogItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch("/api/merchant/integrations", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setApiKey(json.apiKey ?? null);
        setWebhookUrl(json.webhookUrl ?? "");
        setWebhookSecret(json.webhookSecret ?? null);
        setLogs(json.logs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  async function copyValue(key: string, val: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopied(key);
      setTimeout(() => setCopied((p) => (p === key ? null : p)), 2000);
    } catch {
      // ignore
    }
  }

  async function handleRotateKey() {
    if (
      apiKey &&
      !window.confirm(
        "Tạo mới API Key sẽ vô hiệu hóa khóa cũ ngay lập tức. Bạn chắc chắn muốn xoay vòng khóa?"
      )
    ) {
      return;
    }
    setBusy("rotate");
    try {
      const res = await fetch("/api/merchant/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ROTATE_API_KEY" }),
      });
      const json = await res.json();
      if (res.ok) {
        setApiKey(json.apiKey);
        setShowKey(true);
        onToast(json.message);
      } else {
        alert(json.error || "Không thể sinh API Key");
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveWebhook(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save");
    try {
      const res = await fetch("/api/merchant/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SAVE_WEBHOOK", webhookUrl: webhookUrl.trim() }),
      });
      const json = await res.json();
      if (res.ok) {
        setWebhookUrl(json.webhookUrl ?? "");
        setWebhookSecret(json.webhookSecret ?? null);
        onToast(json.message);
      } else {
        alert(json.error || "Không thể lưu Webhook URL");
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleTestWebhook() {
    setBusy("test");
    try {
      const res = await fetch("/api/merchant/integrations/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webhookUrl: webhookUrl.trim() || "local://echo" }),
      });
      const json = await res.json();
      if (res.ok) {
        if (json.log) {
          setLogs((prev) => [json.log, ...prev]);
        }
        onToast(json.message);
      } else {
        alert(json.error || "Lỗi gửi Webhook Test");
      }
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return <div className="h-56 rounded-2xl bg-slate-200 animate-pulse" />;
  }

  const maskedKey = apiKey
    ? `${apiKey.slice(0, 12)}••••••••••••${apiKey.slice(-4)}`
    : "Chưa khởi tạo";

  return (
    <div className="space-y-5">
      <div className="grid lg:grid-cols-2 gap-5">
        {/* Merchant API Key Card */}
        <Card className="border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-brand" />
              API Key Kết nối POS / Haravan / Sapo
            </CardTitle>
            <CardDescription className="text-xs">
              Dùng khóa này trong header <code className="font-mono">X-UniWay-Api-Key</code> để đồng
              bộ đơn hàng từ hệ thống bán hàng của Shop.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2">
              <code className="font-mono font-bold text-slate-900 break-all">
                {showKey && apiKey ? apiKey : maskedKey}
              </code>
              <div className="flex items-center gap-1 shrink-0">
                {apiKey && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      title={showKey ? "Ẩn khóa" : "Hiện khóa"}
                      aria-label={showKey ? "Ẩn API Key" : "Hiện API Key"}
                    >
                      {showKey ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyValue("apikey", apiKey)}
                      className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      title="Sao chép"
                      aria-label="Sao chép API Key"
                    >
                      {copied === "apikey" ? (
                        <Check className="h-3.5 w-3.5 text-brand" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy === "rotate"}
              onClick={handleRotateKey}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy === "rotate" ? "animate-spin" : ""}`} />
              {apiKey ? "Tạo mới / Xoay vòng API Key" : "Khởi tạo API Key ngay"}
            </Button>
          </CardContent>
        </Card>

        {/* Webhook Configuration Card */}
        <Card className="border-emerald-200">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Webhook className="h-5 w-5 text-brand" />
                Webhook Đẩy Trạng thái Đơn hàng (HMAC-SHA256)
              </CardTitle>
              <Badge variant="metro2a">
                <ShieldCheck className="h-3 w-3" />
                HMAC-SHA256
              </Badge>
            </div>
            <CardDescription className="text-xs">
              UniWay tự động POST JSON kèm chữ ký{" "}
              <code className="font-mono">X-UniWay-Signature</code> khi đơn đổi trạng thái (tạo đơn,
              khớp SV, tới Hub, vào tủ đích, khách nhận).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <form onSubmit={handleSaveWebhook} className="space-y-2.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700">Webhook Endpoint URL</label>
                  <button
                    type="button"
                    onClick={() => setWebhookUrl("local://echo")}
                    className="text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    Dùng kênh thử nghiệm nội bộ
                  </button>
                </div>
                <input
                  type="text"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://shop-cua-ban.vn/webhooks/uniway"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {webhookSecret && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-amber-800 uppercase">
                      Signing Secret (Xác thực HMAC-SHA256)
                    </p>
                    <p className="font-mono font-bold text-slate-900 truncate">{webhookSecret}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyValue("secret", webhookSecret)}
                    className="px-2 py-1 rounded-lg bg-white border border-amber-300 text-xs font-bold text-amber-900 shrink-0"
                  >
                    {copied === "secret" ? "Đã chép" : "Chép"}
                  </button>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="submit" size="sm" disabled={busy === "save"}>
                  {busy === "save" ? "Đang lưu..." : "Lưu Webhook URL"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy === "test"}
                  onClick={handleTestWebhook}
                  className="border-indigo-300 text-indigo-800 hover:bg-indigo-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {busy === "test" ? "Đang gửi test..." : "Gửi Webhook Test"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Live Webhook Delivery Logs */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Nhật ký gửi Webhook gần đây ({logs.length})</CardTitle>
          <CardDescription className="text-xs">
            Kiểm tra mã HTTP phản hồi, chữ ký HMAC-SHA256 và payload thực tế đã gửi đi.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5 text-xs">
          {logs.length === 0 ? (
            <p className="text-muted-foreground text-center py-6">
              Chưa có log webhook. Nhấn &ldquo;Gửi Webhook Test&rdquo; để kiểm chứng ngay!
            </p>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    {log.success ? (
                      <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200">
                        <CheckCircle2 className="h-3 w-3" />
                        HTTP {log.responseStatus ?? 200}
                      </Badge>
                    ) : (
                      <Badge className="bg-rose-100 text-rose-800 border-rose-200">
                        <XCircle className="h-3 w-3" />
                        Lỗi HTTP {log.responseStatus ?? 0}
                      </Badge>
                    )}
                    <span className="font-mono font-bold text-slate-900">{log.event}</span>
                    <span className="text-xs text-muted-foreground">{log.durationMs}ms</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {new Date(log.createdAt).toLocaleString("vi-VN")}
                  </span>
                </div>

                <p className="font-mono text-xs text-slate-600 break-all">
                  POST {log.targetUrl} ·{" "}
                  <span className="text-indigo-700">
                    sig: sha256={log.signature.slice(0, 20)}...
                  </span>
                </p>

                <div className="grid sm:grid-cols-2 gap-2">
                  <div className="rounded-lg bg-slate-900 text-emerald-300 p-2 font-mono text-xs overflow-x-auto">
                    <p className="text-slate-300 mb-0.5">Request JSON:</p>
                    {log.requestPayload}
                  </div>
                  <div className="rounded-lg bg-white border border-slate-200 text-slate-700 p-2 font-mono text-xs overflow-x-auto">
                    <p className="text-slate-500 mb-0.5">Response Body:</p>
                    {log.responseBody || "(Trống)"}
                  </div>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
