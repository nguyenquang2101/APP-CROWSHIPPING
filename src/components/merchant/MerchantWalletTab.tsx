"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatVnd } from "@/lib/utils";
import type { MerchantDashboardData, MerchantPaymentOrderItem } from "./types";
import {
  Wallet,
  QrCode,
  TrendingDown,
  Leaf,
  ArrowDownLeft,
  ArrowUpRight,
  Copy,
  Check,
  Clock,
  RefreshCw,
  CheckCircle2,
  XCircle,
  FlaskConical,
  Building2,
  Sparkles,
  AlertCircle,
} from "lucide-react";

interface MerchantWalletTabProps {
  data: MerchantDashboardData;
  onTopupSuccess: (message: string) => Promise<void>;
}

interface ActiveVietQrState {
  paymentOrder: MerchantPaymentOrderItem;
  vietqr: {
    bankCode: string;
    bankDisplayName: string;
    accountNo: string;
    accountName: string;
    amountVnd: number;
    paymentCode: string;
    qrImageUrl: string;
  };
}

const AMOUNT_PRESETS = [200000, 500000, 1000000, 2000000];

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export function MerchantWalletTab({ data, onTopupSuccess }: MerchantWalletTabProps) {
  const [selectedAmount, setSelectedAmount] = useState<number>(500000);
  const [customAmountInput, setCustomAmountInput] = useState<string>("500000");
  const [creatingQr, setCreatingQr] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [checkingNow, setCheckingNow] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [qrImgFailed, setQrImgFailed] = useState(false);

  const [activeTopup, setActiveTopup] = useState<ActiveVietQrState | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const paidHandledRef = useRef<Set<string>>(new Set());

  const sandboxEnabled = Boolean(
    data.sandboxEnabled ?? process.env.NEXT_PUBLIC_ENABLE_LOCAL_SEPAY_SANDBOX === "true",
  );

  // Resume an unexpired pending PaymentOrder automatically on mount if none is open
  useEffect(() => {
    if (activeTopup || !data.paymentOrders?.length || !data.bankConfig) return;
    const latestPending = data.paymentOrders.find(
      (po) => po.status === "PENDING" && new Date(po.expiresAt).getTime() > Date.now(),
    );
    if (!latestPending) return;

    const cfg = data.bankConfig;
    const qs = new URLSearchParams({
      acc: cfg.accountNo,
      bank: cfg.bankCode,
      amount: String(latestPending.amountVnd),
      des: latestPending.paymentCode,
      template: "compact",
    });

    setActiveTopup({
      paymentOrder: latestPending,
      vietqr: {
        bankCode: cfg.bankCode,
        bankDisplayName: cfg.bankDisplayName,
        accountNo: cfg.accountNo,
        accountName: cfg.accountName,
        amountVnd: latestPending.amountVnd,
        paymentCode: latestPending.paymentCode,
        qrImageUrl: `https://vietqr.app/img?${qs.toString()}`,
      },
    });
    setQrImgFailed(false);
  }, [activeTopup, data.paymentOrders, data.bankConfig]);

  // 1-second countdown ticker while an order is PENDING (pauses when tab is hidden)
  useEffect(() => {
    if (!activeTopup || activeTopup.paymentOrder.status !== "PENDING") return;
    setNowMs(Date.now());
    const timer = setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [activeTopup?.paymentOrder.paymentCode, activeTopup?.paymentOrder.status]);

  const remainingMs = useMemo(() => {
    if (!activeTopup) return 0;
    return Math.max(0, new Date(activeTopup.paymentOrder.expiresAt).getTime() - nowMs);
  }, [activeTopup, nowMs]);

  const pollPaymentOrder = useCallback(
    async (paymentCode: string, manual = false) => {
      if (manual) setCheckingNow(true);
      try {
        const res = await fetch(`/api/merchant/wallet/topup/${encodeURIComponent(paymentCode)}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = await res.json();
        const latestOrder: MerchantPaymentOrderItem | undefined = json.paymentOrder;
        if (!latestOrder) return;

        setActiveTopup((prev) => {
          if (!prev || prev.paymentOrder.paymentCode !== paymentCode) return prev;
          return {
            paymentOrder: latestOrder,
            vietqr: json.vietqr ?? prev.vietqr,
          };
        });

        if (latestOrder.status === "PAID" && !paidHandledRef.current.has(latestOrder.paymentCode)) {
          paidHandledRef.current.add(latestOrder.paymentCode);
          window.dispatchEvent(new Event("uniway:notifications-refresh"));
          await onTopupSuccess(
            `Nạp ví VietQR thành công +${formatVnd(latestOrder.amountVnd)} (Mã ${latestOrder.paymentCode} · đối soát tự động SePay).`,
          );
        }
      } catch {
        // Ignore transient network polling glitches
      } finally {
        if (manual) setCheckingNow(false);
      }
    },
    [onTopupSuccess],
  );

  // Automatic 3-second polling while PaymentOrder is PENDING (pauses when tab is hidden)
  useEffect(() => {
    if (!activeTopup || activeTopup.paymentOrder.status !== "PENDING") return;
    const code = activeTopup.paymentOrder.paymentCode;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void pollPaymentOrder(code, false);
      }
    }, 3000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        setNowMs(Date.now());
        void pollPaymentOrder(code, false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeTopup?.paymentOrder.paymentCode, activeTopup?.paymentOrder.status, pollPaymentOrder]);

  async function handleCreateVietQr(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setErrorMsg(null);

    const parsedAmount = Math.floor(Number(customAmountInput.replace(/[^\d]/g, "")));
    if (!Number.isFinite(parsedAmount) || parsedAmount < 10000 || parsedAmount > 50000000) {
      setErrorMsg("Số tiền nạp hợp lệ từ 10.000đ đến 50.000.000đ.");
      return;
    }

    setCreatingQr(true);
    try {
      const res = await fetch("/api/merchant/wallet/topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountVnd: parsedAmount }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || "Không thể tạo mã VietQR nạp ví.");
        return;
      }

      setQrImgFailed(false);
      setActiveTopup({
        paymentOrder: json.paymentOrder,
        vietqr: json.vietqr,
      });
      setNowMs(Date.now());
    } catch {
      setErrorMsg("Lỗi kết nối máy chủ khi tạo mã VietQR.");
    } finally {
      setCreatingQr(false);
    }
  }

  async function handleSimulateLocalSandbox() {
    if (!activeTopup) return;
    setErrorMsg(null);
    setSimulating(true);
    try {
      const code = activeTopup.paymentOrder.paymentCode;
      const res = await fetch(`/api/merchant/wallet/topup/${encodeURIComponent(code)}/simulate`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || "Không thể giả lập chuyển khoản SePay.");
        return;
      }

      if (json.paymentOrder) {
        setActiveTopup((prev) =>
          prev
            ? {
                ...prev,
                paymentOrder: json.paymentOrder,
              }
            : prev,
        );
      }

      if (!paidHandledRef.current.has(code)) {
        paidHandledRef.current.add(code);
        window.dispatchEvent(new Event("uniway:notifications-refresh"));
        await onTopupSuccess(
          json.message ||
            `Đối soát SePay thành công +${formatVnd(activeTopup.paymentOrder.amountVnd)} (${code}).`,
        );
      }
    } catch {
      setErrorMsg("Không thể mô phỏng chuyển khoản.");
    } finally {
      setSimulating(false);
    }
  }

  async function handleCopy(fieldKey: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(fieldKey);
      setTimeout(() => {
        setCopiedField((prev) => (prev === fieldKey ? null : prev));
      }, 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  }

  function handleSelectPreset(amount: number) {
    setSelectedAmount(amount);
    setCustomAmountInput(String(amount));
  }

  const effectiveStatus =
    activeTopup?.paymentOrder.status === "PENDING" && remainingMs <= 0
      ? "EXPIRED"
      : activeTopup?.paymentOrder.status;

  return (
    <div className="space-y-5">
      {/* Top KPI Cards */}
      <div className="grid md:grid-cols-3 gap-4">
        <Card className="bg-slate-900 text-white border-0">
          <CardContent className="p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-300 flex items-center gap-1.5">
                <Wallet className="h-4 w-4 text-emerald-400" />
                Số dư ví cửa hàng
              </p>
              <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                Khả dụng
              </Badge>
            </div>
            <p className="text-3xl font-extrabold">{formatVnd(data.user.walletBalance)}</p>
            <p className="text-xs text-slate-200">
              Đang ký quỹ đơn chạy:{" "}
              <b className="text-amber-300">{formatVnd(data.user.escrowBalance)}</b>
            </p>
            <p className="text-xs text-emerald-300/90 flex items-center gap-1 pt-0.5">
              <Sparkles className="h-3.5 w-3.5" />
              Hỗ trợ nạp tự động 24/7 qua VietQR & SePay
            </p>
          </CardContent>
        </Card>

        <Card className="border-emerald-200 bg-emerald-50/50">
          <CardContent className="p-5 space-y-2">
            <TrendingDown className="h-6 w-6 text-brand" />
            <p className="text-xs font-semibold text-slate-600">Tiết kiệm so với ship xe máy</p>
            <p className="text-2xl font-extrabold text-emerald-800">
              {formatVnd(data.summary.totalSavedVsMotorbike)}
            </p>
            <p className="text-xs text-emerald-700">
              Trung bình rẻ hơn <b>{data.summary.avgSavingsPercent}%</b> mỗi đơn nội đô Hà Nội
            </p>
          </CardContent>
        </Card>

        <Card className="border-teal-200 bg-teal-50/50">
          <CardContent className="p-5 space-y-2">
            <Leaf className="h-6 w-6 text-teal-600" />
            <p className="text-xs font-semibold text-slate-600">Dấu ấn Logistics Xanh của Shop</p>
            <p className="text-2xl font-extrabold text-teal-800">
              {data.summary.totalCo2Saved} kg CO₂
            </p>
            <p className="text-xs text-teal-700">
              Cắt giảm nhờ tận dụng {data.summary.totalOrders} chuyến đi học Metro & Xe buýt
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Dynamic VietQR Top-Up Panel */}
      <Card className="border-emerald-200 shadow-sm overflow-hidden">
        <CardHeader className="bg-white border-b border-emerald-100 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2 text-slate-900">
                <QrCode className="h-5 w-5 text-brand" />
                Nạp ví Cửa hàng tự động bằng mã VietQR động (Chuẩn SePay)
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                Quét mã VietQR từ mọi ứng dụng ngân hàng Việt Nam — Tiền cộng tự động vào Ví ký quỹ
                không thu hộ sau vài giây đối soát Webhook.
              </CardDescription>
            </div>
            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200">
              Đối soát 24/7 · Phí 0đ
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="p-5">
          {errorMsg && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid lg:grid-cols-12 gap-6 items-start">
            {/* Left: Create Top-Up Order Form */}
            <form onSubmit={handleCreateVietQr} className="lg:col-span-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  1. Chọn nhanh hạn mức nạp ví
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {AMOUNT_PRESETS.map((preset) => {
                    const isSelected =
                      selectedAmount === preset && customAmountInput === String(preset);
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleSelectPreset(preset)}
                        className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition-transform ${
                          isSelected
                            ? "border-emerald-600 bg-brand text-white shadow-sm"
                            : "border-slate-200 bg-white text-slate-700 hover:border-emerald-400 hover:bg-emerald-50/50"
                        }`}
                      >
                        {formatVnd(preset)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  2. Hoặc nhập số tiền tùy chỉnh (VNĐ)
                </label>
                <input
                  type="number"
                  min={10000}
                  max={50000000}
                  step={10000}
                  value={customAmountInput}
                  onChange={(e) => {
                    setCustomAmountInput(e.target.value);
                    setSelectedAmount(Number(e.target.value) || 0);
                  }}
                  placeholder="Ví dụ: 500000"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Tối thiểu 10.000đ · Tối đa 50.000.000đ/lần nạp.
                </p>
              </div>

              <Button
                type="submit"
                disabled={creatingQr}
                className="w-full bg-brand hover:bg-brand-hover font-bold h-11"
              >
                <QrCode className="h-4 w-4" />
                {creatingQr ? "Đang tạo mã VietQR động..." : "Tạo mã VietQR nạp ví ngay"}
              </Button>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1.5 text-xs text-slate-600">
                <p className="font-bold text-slate-800">Lưu ý đối soát tự động:</p>
                <p>
                  • Mỗi lệnh nạp có 01 mã nội dung viết hoa duy nhất (dạng{" "}
                  <code className="font-mono font-bold text-emerald-700">UW10482</code>), không chứa
                  dấu gạch nối để tránh ngân hàng cắt nội dung.
                </p>
                <p>
                  • Mã QR có hiệu lực trong <b>15 phút</b>. Hệ thống tự kiểm tra trạng thái thanh
                  toán mỗi <b>3 giây</b>.
                </p>
              </div>
            </form>

            {/* Right: Active Dynamic VietQR Display + Polling + Local Sandbox */}
            <div className="lg:col-span-7">
              {!activeTopup ? (
                <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/70 p-8 text-center space-y-2.5">
                  <div className="h-12 w-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                    <QrCode className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-bold text-slate-800">
                    Chọn số tiền và bấm &ldquo;Tạo mã VietQR nạp ví ngay&rdquo;
                  </p>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    Hệ thống sẽ sinh mã VietQR chuẩn ngân hàng kèm nội dung chuyển khoản định danh
                    và tự động cộng số dư ngay khi nhận Webhook từ SePay.
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
                  {/* Status & Countdown Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-slate-900">
                        {activeTopup.paymentOrder.paymentCode}
                      </span>
                      {effectiveStatus === "PAID" && (
                        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200">
                          <CheckCircle2 className="h-3 w-3" />
                          Đã thanh toán
                        </Badge>
                      )}
                      {effectiveStatus === "PENDING" && (
                        <Badge className="bg-amber-100 text-amber-800 border-amber-200">
                          <Clock className="h-3 w-3" />
                          Chờ chuyển khoản
                        </Badge>
                      )}
                      {effectiveStatus === "EXPIRED" && (
                        <Badge className="bg-rose-100 text-rose-800 border-rose-200">
                          <XCircle className="h-3 w-3" />
                          Đã hết hạn
                        </Badge>
                      )}
                    </div>

                    {effectiveStatus === "PENDING" && (
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-xs font-mono font-extrabold text-amber-800">
                          <Clock className="h-3.5 w-3.5 text-amber-800" />
                          Còn {formatCountdown(remainingMs)}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={checkingNow}
                          onClick={() =>
                            void pollPaymentOrder(activeTopup.paymentOrder.paymentCode, true)
                          }
                          className="h-7 px-2.5 text-xs"
                        >
                          <RefreshCw className={`h-3 w-3 ${checkingNow ? "animate-spin" : ""}`} />
                          Kiểm tra
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* PAID State Banner */}
                  {effectiveStatus === "PAID" ? (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-5 text-center space-y-2.5">
                      <div className="h-12 w-12 rounded-full bg-brand text-white flex items-center justify-center mx-auto shadow-sm">
                        <CheckCircle2 className="h-7 w-7" />
                      </div>
                      <h3 className="text-base font-extrabold text-emerald-900">
                        Nạp thành công +{formatVnd(activeTopup.paymentOrder.amountVnd)}!
                      </h3>
                      <p className="text-xs text-emerald-800">
                        Lệnh <b className="font-mono">{activeTopup.paymentOrder.paymentCode}</b> đã
                        được đối soát tự động qua{" "}
                        <b>{activeTopup.paymentOrder.gateway || "VietQR"}</b>
                        {activeTopup.paymentOrder.externalTxId
                          ? ` (Mã GD SePay #${activeTopup.paymentOrder.externalTxId})`
                          : ""}
                        . Số dư ví đã cập nhật tức thì.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setActiveTopup(null)}
                        className="mt-1 border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                      >
                        Tạo lệnh nạp mới
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="grid sm:grid-cols-12 gap-4 items-center">
                        {/* Dynamic VietQR Image */}
                        <div className="sm:col-span-5 flex flex-col items-center">
                          <div className="relative rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm">
                            {!qrImgFailed ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={activeTopup.vietqr.qrImageUrl}
                                alt={`Mã VietQR nạp ví ${activeTopup.vietqr.paymentCode}`}
                                onError={() => setQrImgFailed(true)}
                                className="w-48 h-auto max-h-56 object-contain rounded-lg"
                              />
                            ) : (
                              <div className="w-48 p-2 flex flex-col items-center gap-2">
                                <QRCodeSVG
                                  value={`VIETQR|${activeTopup.vietqr.bankCode}|${activeTopup.vietqr.accountNo}|${activeTopup.vietqr.amountVnd}|${activeTopup.vietqr.paymentCode}`}
                                  size={168}
                                  level="M"
                                />
                                <p className="text-xs text-muted-foreground text-center">
                                  QR dự phòng ngoại tuyến (dùng STK & nội dung bên cạnh)
                                </p>
                              </div>
                            )}

                            {effectiveStatus === "EXPIRED" && (
                              <div className="absolute inset-0 rounded-2xl bg-white/90 backdrop-blur-[1px] flex flex-col items-center justify-center p-3 text-center">
                                <XCircle className="h-8 w-8 text-rose-500 mb-1" />
                                <p className="text-xs font-bold text-rose-700">Mã QR đã hết hạn</p>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  Vui lòng tạo mã mới
                                </p>
                              </div>
                            )}
                          </div>
                          {effectiveStatus === "PENDING" && (
                            <p className="mt-2 text-xs text-emerald-700 font-medium flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-ping" />
                              Đang tự động đối soát mỗi 3 giây...
                            </p>
                          )}
                        </div>

                        {/* Bank Info & Copy Buttons */}
                        <div className="sm:col-span-7 space-y-2.5 text-xs">
                          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-muted-foreground flex items-center gap-1">
                                <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                                Ngân hàng
                              </span>
                              <span className="font-bold text-slate-900 text-right">
                                {activeTopup.vietqr.bankDisplayName}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
                              <span className="text-muted-foreground">Số tài khoản</span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-extrabold text-slate-900 text-sm">
                                  {activeTopup.vietqr.accountNo}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopy("acc", activeTopup.vietqr.accountNo)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  {copiedField === "acc" ? (
                                    <>
                                      <Check className="h-3 w-3 text-brand" />
                                      <span className="text-emerald-700">Đã chép</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      Chép
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
                              <span className="text-muted-foreground">Chủ tài khoản</span>
                              <span className="font-bold text-slate-800 text-right">
                                {activeTopup.vietqr.accountName}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
                              <span className="text-muted-foreground">Số tiền chính xác</span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-extrabold text-emerald-700 text-sm">
                                  {formatVnd(activeTopup.vietqr.amountVnd)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopy("amount", String(activeTopup.vietqr.amountVnd))
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  {copiedField === "amount" ? (
                                    <>
                                      <Check className="h-3 w-3 text-brand" />
                                      <span className="text-emerald-700">Đã chép</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      Chép
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                              <span className="text-muted-foreground font-semibold">
                                Nội dung CK *
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-extrabold text-amber-800 bg-amber-100 border border-amber-300 px-2.5 py-0.5 rounded-lg text-sm">
                                  {activeTopup.vietqr.paymentCode}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopy("code", activeTopup.vietqr.paymentCode)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                                >
                                  {copiedField === "code" ? (
                                    <>
                                      <Check className="h-3 w-3 text-brand" />
                                      <span className="text-emerald-700">Đã chép</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      Chép
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>

                          <p className="text-xs text-muted-foreground leading-relaxed">
                            Quét mã QR sẽ tự điền sẵn Số tài khoản, Số tiền và Nội dung{" "}
                            <b className="font-mono text-slate-700">
                              {activeTopup.vietqr.paymentCode}
                            </b>
                            . Không sửa nội dung để hệ thống tự động cộng ví.
                          </p>
                        </div>
                      </div>

                      {/* Local Sandbox Test Trigger (Dev/Demo Mode Only) */}
                      {sandboxEnabled && effectiveStatus === "PENDING" && (
                        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5 text-xs">
                            <FlaskConical className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                            <div>
                              <p className="font-bold text-indigo-950">Chuyển khoản thử nghiệm</p>
                              <p className="text-xs text-indigo-800/90">
                                Gửi thông báo thanh toán mẫu chuẩn SePay để kiểm chứng luồng đối
                                soát và cộng số dư ví tự động ngay lập tức.
                              </p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            disabled={simulating}
                            onClick={() => void handleSimulateLocalSandbox()}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold shrink-0"
                          >
                            <FlaskConical className="h-3.5 w-3.5" />
                            {simulating
                              ? "Đang gửi Webhook SePay..."
                              : "Giả lập chuyển khoản thành công"}
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Recent VietQR PaymentOrders */}
      {data.paymentOrders && data.paymentOrders.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Lịch sử Lệnh nạp VietQR gần đây</CardTitle>
            <CardDescription className="text-xs">
              Theo dõi trạng thái đối soát từng mã chuyển khoản định danh SePay.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.paymentOrders.map((po) => (
              <div
                key={po.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono font-extrabold text-slate-900 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                    {po.paymentCode}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">
                      {formatVnd(po.amountVnd)}
                      {po.gateway ? ` · ${po.gateway}` : ""}
                      {po.externalTxId ? ` · SePay #${po.externalTxId}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Tạo lúc {new Date(po.createdAt).toLocaleString("vi-VN")}
                      {po.paidAt
                        ? ` · Đối soát lúc ${new Date(po.paidAt).toLocaleString("vi-VN")}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {po.status === "PAID" && (
                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200">
                      Đã đối soát
                    </Badge>
                  )}
                  {po.status === "PENDING" && (
                    <Badge className="bg-amber-100 text-amber-800 border-amber-200">
                      Chờ thanh toán
                    </Badge>
                  )}
                  {po.status === "EXPIRED" && (
                    <Badge className="bg-slate-200 text-slate-700 border-slate-300">Hết hạn</Badge>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Wallet Transactions Ledger */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Lịch sử Ký quỹ không thu hộ & Biến động số dư</CardTitle>
          <CardDescription className="text-xs">
            Mọi đơn hàng đều ký quỹ trước — Sinh viên không phải ứng 1 đồng tiền hàng (không thu
            hộ).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.transactions.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">Chưa có giao dịch.</p>
          ) : (
            data.transactions.map((tx) => {
              const positive = tx.amountVnd >= 0;
              return (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                        positive ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {positive ? (
                        <ArrowDownLeft className="h-4 w-4" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="font-semibold text-slate-800">{tx.description}</p>
                        {tx.type === "DEPOSIT" && (
                          <span className="rounded-md bg-emerald-100 text-emerald-800 px-1.5 py-0.5 text-xs font-bold">
                            VietQR
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {new Date(tx.createdAt).toLocaleString("vi-VN")}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`font-extrabold shrink-0 ${
                      positive ? "text-emerald-700" : "text-slate-800"
                    }`}
                  >
                    {positive ? "+" : ""}
                    {formatVnd(tx.amountVnd)}
                  </span>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
