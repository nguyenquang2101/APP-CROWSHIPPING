"use client";

import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FadeIn, PulseBeacon } from "@/components/motion/MotionPrimitives";
import { KioskOnboarding } from "@/components/onboarding/KioskOnboarding";
import { formatVnd } from "@/lib/utils";
import {
  QrCode,
  LockOpen,
  CheckCircle2,
  AlertCircle,
  Delete,
  Sparkles,
  Leaf,
  RefreshCw,
  ArrowLeft,
  Camera,
  KeyRound,
  Store,
} from "lucide-react";

interface KioskSlot {
  id: string;
  slotCode: string;
  size: string;
  status: string;
  currentOrderId: string | null;
}

interface KioskOrderRef {
  id: string;
  trackingCode: string;
  status: string;
  itemTitle: string;
  pickupSlotCode?: string | null;
  dropoffSlotCode?: string | null;
  qrPickupCode?: string;
  otpPickup?: string;
  qrDropoffCode?: string;
  otpDropoff?: string;
  recipientOtp?: string;
  recipientName?: string;
  weightKg: number;
  rewardVnd: number;
}

interface KioskLocker {
  id: string;
  code: string;
  name: string;
  shortName: string;
  type: string;
  integrationMode?: string;
  district: string;
  totalSlots: number;
  availableSlots: number;
  smallSlotsAvail: number;
  mediumSlotsAvail: number;
  status: string;
  slots: KioskSlot[];
  pickupOrders: KioskOrderRef[];
  dropoffOrders: KioskOrderRef[];
}

type ActionType = "STUDENT_PICKUP" | "STUDENT_DROPOFF" | "RECIPIENT_PICKUP" | "DEPOSIT_ORIGIN";

interface KioskResult {
  openedSlotCode: string;
  slotSize: string;
  orderTrackingCode: string;
  newStatus: string;
  message: string;
  warmGlow?: {
    rewardVnd: number;
    co2SavedKg: number;
    passOffsetPercent: number;
    headline: string;
  };
}

function KioskSimulatorInner() {
  const searchParams = useSearchParams();
  const initialLocker = searchParams.get("locker") || "S4";
  const initialMode = (searchParams.get("mode") as ActionType | null) || "STUDENT_PICKUP";
  const initialCode = searchParams.get("code") || "";

  const [lockers, setLockers] = useState<KioskLocker[]>([]);
  const [selectedCode, setSelectedCode] = useState<string>(initialLocker);
  const [actionType, setActionType] = useState<ActionType>(initialMode);
  const [codeInput, setCodeInput] = useState<string>(initialCode);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<KioskResult | null>(null);
  const [openedSlotHighlight, setOpenedSlotHighlight] = useState<string | null>(null);
  const [checkpointPhotoUrl, setCheckpointPhotoUrl] = useState<string>("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [byolDropoffSlot, setByolDropoffSlot] = useState("");
  const [byolDropoffCode, setByolDropoffCode] = useState("");

  const doorRef = React.useRef<HTMLButtonElement>(null);
  const [detail, setDetail] = useState<{ code: string; size: string; state: string } | null>(null);
  useEffect(() => {
    if (!openedSlotHighlight) return;
    doorRef.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
    const timer = setTimeout(() => setOpenedSlotHighlight(null), 7000);
    return () => clearTimeout(timer);
  }, [openedSlotHighlight]);

  const loadLockers = useCallback(async () => {
    try {
      const res = await fetch("/api/lockers?slots=true&orders=true&activeOnly=true", {
        cache: "no-store",
      });
      if (!res.ok) {
        setError("Không thể tải danh sách trạm tủ khóa. Vui lòng thử làm mới.");
        return;
      }
      const data = await res.json();
      const list: KioskLocker[] = data.lockers ?? [];
      setLockers(list);
      setSelectedCode((prev) => {
        if (list.length === 0) return prev;
        return list.some((l) => l.code === prev) ? prev : list[0].code;
      });
    } catch {
      setError("Mất kết nối khi tải danh sách trạm tủ khóa.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLockers();
  }, [loadLockers]);

  const currentLocker = useMemo(
    () => lockers.find((l) => l.code === selectedCode) ?? lockers[0],
    [lockers, selectedCode],
  );

  const counter = currentLocker?.integrationMode === "PUDO_COUNTER";
  const isByolStation = currentLocker?.integrationMode === "PASSTHROUGH_BYOL";
  const needsPhoto = actionType === "DEPOSIT_ORIGIN" || actionType === "STUDENT_DROPOFF";
  const needsByolDropoff = actionType === "STUDENT_DROPOFF" && isByolStation;
  const atCounter = counter || !!result?.openedSlotCode?.startsWith("QUAY-");

  async function handleKioskPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("category", "checkpoints");
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (res.ok && json.url) {
        setCheckpointPhotoUrl(json.url);
      } else {
        setError(json.error || "Không thể tải ảnh bằng chứng lên.");
      }
    } catch {
      setError("Lỗi kết nối khi tải ảnh lên.");
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function submitKioskCommand(overrideCode?: string, overrideMode?: ActionType) {
    if (!currentLocker || submitting) return;
    if (counter) {
      setError("Điểm này là Quầy ký gửi PUDO — vui lòng bàn giao trực tiếp tại Cổng Quầy PUDO (/pudo).");
      return;
    }
    const finalCode = (overrideCode ?? codeInput).trim();
    const finalMode = overrideMode ?? actionType;
    if (!finalCode) {
      setError("Vui lòng nhập mã OTP 6 số hoặc bấm Quét QR đơn đang chờ bên cạnh");
      return;
    }
    if (
      finalMode === "STUDENT_DROPOFF" &&
      isByolStation &&
      (!byolDropoffSlot.trim() || byolDropoffCode.trim().length < 4)
    ) {
      setError("Trạm tủ đối tác thuê ngoài cần nhập Số ngăn tủ và Mã mở tủ (≥ 4 ký tự) trước khi xác nhận trả hàng.");
      return;
    }

    setError(null);
    setResult(null);
    setOpenedSlotHighlight(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/kiosk/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lockerCode: currentLocker.code,
          actionType: finalMode,
          codeInput: finalCode,
          ...(checkpointPhotoUrl ? { checkpointPhotoUrl } : {}),
          ...(finalMode === "STUDENT_DROPOFF" && isByolStation
            ? {
                externalDropoffSlot: byolDropoffSlot.trim().toUpperCase(),
                externalDropoffCode: byolDropoffCode.trim(),
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Lệnh mở tủ không hợp lệ");
        return;
      }

      setResult(data);
      if (!counter && data.openedSlotCode && !data.openedSlotCode.startsWith("QUAY-"))
        setOpenedSlotHighlight(data.openedSlotCode);
      setCodeInput("");
      setCheckpointPhotoUrl("");
      setByolDropoffSlot("");
      setByolDropoffCode("");
      await loadLockers();
    } catch {
      setError("Không thể kết nối với tủ");
    } finally {
      setSubmitting(false);
    }
  }

  function handleKeypadDigit(digit: string) {
    setCodeInput((prev) => (prev.length < 18 ? prev + digit : prev));
  }

  const actionableHelpers = useMemo(() => {
    if (!currentLocker) return [];
    const items: {
      badge: string;
      mode: ActionType;
      trackingCode: string;
      title: string;
      qrOrOtp: string;
      otpLabel: string;
    }[] = [];

    for (const o of currentLocker.pickupOrders || []) {
      if (o.status === "CREATED") {
        items.push({
          badge: "Shop nạp tủ đi",
          mode: "DEPOSIT_ORIGIN",
          trackingCode: o.trackingCode,
          title: o.itemTitle,
          qrOrOtp: o.qrPickupCode || o.trackingCode,
          otpLabel: `QR: ${o.qrPickupCode}`,
        });
      } else if (o.status === "MATCHED") {
        items.push({
          badge: "SV lấy hàng (Bước 1)",
          mode: "STUDENT_PICKUP",
          trackingCode: o.trackingCode,
          title: o.itemTitle,
          qrOrOtp: o.otpPickup || o.qrPickupCode || o.trackingCode,
          otpLabel: `OTP: ${o.otpPickup} · Ngăn ${o.pickupSlotCode || "M01"}`,
        });
      }
    }

    for (const o of currentLocker.dropoffOrders || []) {
      if (o.status === "PICKED_UP" || o.status === "IN_TRANSIT") {
        items.push({
          badge: "SV nạp tủ đích (Bước 4)",
          mode: "STUDENT_DROPOFF",
          trackingCode: o.trackingCode,
          title: o.itemTitle,
          qrOrOtp: o.otpDropoff || o.qrDropoffCode || o.trackingCode,
          otpLabel: `OTP: ${o.otpDropoff} · +${formatVnd(o.rewardVnd)}`,
        });
      } else if (o.status === "DROPPED_OFF_DEST") {
        items.push({
          badge: "Khách lấy hàng 24/7",
          mode: "RECIPIENT_PICKUP",
          trackingCode: o.trackingCode,
          title: `${o.recipientName} · ${o.itemTitle}`,
          qrOrOtp: o.recipientOtp || o.trackingCode,
          otpLabel: `OTP Khách: ${o.recipientOtp} · Ngăn ${o.dropoffSlotCode || "S01"}`,
        });
      }
    }

    return items;
  }, [currentLocker]);

  return (
    <main className="mx-auto max-w-7xl px-4 py-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="uw-title">Thử mở tủ</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Chọn trạm, nhập mã hoặc thử quét QR. Mở tủ thành công sẽ cập nhật đơn hàng.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/student">
              <ArrowLeft className="h-3.5 w-3.5" />
              Trang sinh viên
            </Link>
          </Button>
          <Button size="sm" variant="ghost" aria-label="Làm mới danh sách" onClick={loadLockers}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Station Selector */}
      <Card data-tour="kiosk-station-select">
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-0 basis-64">
            <label className="block text-xs font-bold text-slate-700 mb-1">Điểm gửi nhận</label>
            <select
              aria-label="Điểm gửi nhận"
              disabled={submitting}
              value={selectedCode}
              onChange={(e) => {
                setSelectedCode(e.target.value);
                setError(null);
                setResult(null);
                setOpenedSlotHighlight(null);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
            >
              {lockers.map((l) => {
                const pendingCount =
                  (l.pickupOrders?.filter((o) => o.status === "CREATED" || o.status === "MATCHED")
                    .length ?? 0) + (l.dropoffOrders?.length ?? 0);
                return (
                  <option key={l.id} value={l.code}>
                    [{l.code}] {l.name} · {l.availableSlots}/{l.totalSlots} chỗ trống
                    {pendingCount > 0 ? ` · (${pendingCount} đơn chờ)` : ""}
                  </option>
                );
              })}
            </select>
          </div>
          {currentLocker && (
            <div className="flex items-center gap-2 text-xs">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-center">
                <p className="text-muted-foreground">{counter ? "Chỗ trống" : "Ngăn trống"}</p>
                <p className="font-extrabold text-emerald-700 text-base">
                  {currentLocker.availableSlots}/{currentLocker.totalSlots}
                </p>
              </div>
              <div className="rounded-xl bg-slate-100 border border-slate-200 px-3 py-2 text-center">
                <p className="text-muted-foreground">Cỡ S / Cỡ M</p>
                <p className="font-bold text-slate-800 text-base">
                  {currentLocker.smallSlotsAvail} / {currentLocker.mediumSlotsAvail}
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {loading || !currentLocker ? (
        <div className="h-96 rounded-2xl bg-slate-200 animate-pulse" />
      ) : (
        <div className="grid lg:grid-cols-12 gap-5">
          {/* LEFT: KIOSK TOUCH SCREEN TERMINAL */}
          <FadeIn className="lg:col-span-5 space-y-4">
            <div className="uw-card overflow-hidden min-w-0">
              {/* Hardware Canopy Header Bezel */}
              <div className="uw-canopy-card rounded-none rounded-t-[17px] px-5 py-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-emerald-200 flex items-center gap-1.5">
                    <PulseBeacon tone="brand" />
                    {counter ? "Quầy ký gửi UniWay" : "Màn hình Tủ thông minh"}
                  </p>
                  <h2 className="font-display font-bold text-base sm:text-lg mt-0.5 text-white truncate">
                    {currentLocker.name}
                  </h2>
                </div>
                <span className="font-mono text-xs font-bold rounded-lg bg-white/15 border border-white/20 px-2.5 py-1 text-emerald-100 shrink-0">
                  {currentLocker.code}
                </span>
              </div>

              <div className="p-4 sm:p-5 space-y-4 bg-white">
                {/* Action Mode Selector */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {(
                    [
                      { id: "STUDENT_PICKUP", label: "Sinh viên lấy hàng" },
                      { id: "STUDENT_DROPOFF", label: "Sinh viên trả hàng" },
                      { id: "RECIPIENT_PICKUP", label: "Khách lấy hàng" },
                      { id: "DEPOSIT_ORIGIN", label: "Cửa hàng gửi" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={submitting}
                      aria-pressed={actionType === m.id}
                      onClick={() => {
                        setActionType(m.id);
                        setError(null);
                      }}
                      className={`py-2.5 px-3 rounded-xl font-semibold border text-left ${
                        actionType === m.id
                          ? "bg-brand-soft text-brand-hover border-brand shadow-sm"
                          : "bg-background text-muted-foreground border-border hover:border-brand/35 hover:text-foreground"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {/* QR / OTP Input Display */}
                <div
                  data-tour="kiosk-code-panel"
                  className="rounded-2xl bg-background border border-border p-3.5 space-y-2.5"
                >
                  <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <QrCode className="h-3.5 w-3.5 text-brand" />
                    Nhập mã OTP 6 số hoặc Quét mã QR đơn hàng:
                  </label>
                  <input
                    type="text"
                    aria-label="Mã mở tủ"
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void submitKioskCommand();
                    }}
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    placeholder="OTP 6 số hoặc mã QR"
                    className="w-full h-12 rounded-xl bg-white border border-border px-3.5 font-mono text-lg font-bold text-brand tracking-[0.14em] placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
                  />

                  {/* Touch Numeric Keypad */}
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => handleKeypadDigit(d)}
                        className="h-12 rounded-xl border border-border bg-white shadow-sm hover:border-brand/40 hover:bg-brand-soft/45 font-mono font-bold text-lg text-foreground"
                      >
                        {d}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setCodeInput("")}
                      className="h-12 rounded-xl border border-red-200 bg-[#FEF2F2] hover:bg-red-100/80 text-xs font-bold text-[#B91C1C]"
                    >
                      Xóa hết
                    </button>
                    <button
                      type="button"
                      onClick={() => handleKeypadDigit("0")}
                      className="h-12 rounded-xl border border-border bg-white shadow-sm hover:border-brand/40 hover:bg-brand-soft/45 font-mono font-bold text-lg text-foreground"
                    >
                      0
                    </button>
                    <button
                      type="button"
                      aria-label="Xóa một ký tự"
                      onClick={() => setCodeInput((p) => p.slice(0, -1))}
                      className="h-12 rounded-xl border border-border bg-white shadow-sm hover:border-brand/40 hover:bg-background flex items-center justify-center text-muted-foreground"
                    >
                      <Delete className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {needsPhoto && !counter && (
                  <div className="rounded-xl border border-emerald-200 bg-brand-soft/60 p-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-foreground flex items-center gap-1.5">
                        <Camera className="h-4 w-4 text-brand" />
                        {actionType === "DEPOSIT_ORIGIN"
                          ? "Ảnh Mốc 1 (Kiện + tem trong tủ đi)"
                          : "Ảnh Mốc 3 (Kiện đặt trong tủ đích)"}
                      </span>
                      <label className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-brand px-3 py-1.5 font-bold text-white cursor-pointer hover:bg-brand-hover">
                        <Camera className="h-3.5 w-3.5" />
                        {uploadingPhoto
                          ? "Đang tải..."
                          : checkpointPhotoUrl
                            ? "Đổi ảnh"
                            : "Chụp / Tải ảnh"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          capture="environment"
                          onChange={(e) => void handleKioskPhotoUpload(e)}
                          className="hidden"
                        />
                      </label>
                    </div>
                    {checkpointPhotoUrl && (
                      <div className="flex items-center gap-2 rounded-lg bg-white border border-emerald-200 p-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={checkpointPhotoUrl}
                          alt="Ảnh bằng chứng tủ khóa"
                          className="h-10 w-14 rounded object-cover border border-border"
                        />
                        <span className="text-xs font-semibold text-brand">
                          Đã đính kèm ảnh bằng chứng hợp lệ
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {needsByolDropoff && (
                  <div className="rounded-xl border border-amber-300 bg-[#FFFBEB] p-3 space-y-2 text-xs">
                    <p className="font-bold text-[#B45309] flex items-center gap-1.5">
                      <KeyRound className="h-4 w-4 shrink-0" />
                      Tủ đối tác thuê ngoài — Nhập số ngăn &amp; mã mở tủ đích
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={byolDropoffSlot}
                        onChange={(e) => setByolDropoffSlot(e.target.value)}
                        placeholder="Số ngăn (VD: B12)"
                        className="h-10 rounded-lg border border-amber-300 bg-white px-2.5 font-mono uppercase text-xs"
                      />
                      <input
                        type="text"
                        value={byolDropoffCode}
                        onChange={(e) => setByolDropoffCode(e.target.value)}
                        placeholder="Mã mở tủ (≥ 4 ký tự)"
                        className="h-10 rounded-lg border border-amber-300 bg-white px-2.5 font-mono text-xs"
                      />
                    </div>
                  </div>
                )}

                {counter ? (
                  <Button asChild size="lg" className="w-full h-12 text-sm font-bold">
                    <Link href="/pudo">
                      <Store className="h-4 w-4" />
                      Chuyển sang Cổng Quầy PUDO (/pudo)
                    </Link>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="lg"
                    disabled={submitting || uploadingPhoto}
                    onClick={() => submitKioskCommand()}
                    className="w-full h-12 text-sm font-bold"
                  >
                    <LockOpen className="h-4 w-4" />
                    {submitting ? "Đang kiểm tra…" : "Mở ngăn tủ ngay"}
                  </Button>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FEF2F2] border border-red-200 p-3.5 text-xs font-medium text-[#B91C1C] flex items-start gap-2.5"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {result && (
                  <div
                    role="status"
                    className="rounded-2xl bg-brand-soft border border-emerald-300 p-4 space-y-2 text-xs text-brand-deep"
                  >
                    <div className="flex items-center gap-2 font-bold text-brand text-sm">
                      <CheckCircle2 className="h-5 w-5 shrink-0 uw-check" />
                      <span>
                        {atCounter
                          ? "Đã xác nhận tại quầy " + result.openedSlotCode
                          : "Đã bật mở ngăn " + result.openedSlotCode + " · Cỡ " + result.slotSize}
                      </span>
                    </div>
                    <p className="leading-relaxed text-foreground">
                      {atCounter ? "Đơn " + result.orderTrackingCode : result.message}
                    </p>
                    {result.warmGlow && (
                      <div className="rounded-xl bg-white/90 border border-emerald-200 p-3 space-y-1">
                        <p className="font-bold text-amber-700 flex items-center gap-1.5">
                          <Leaf className="h-4 w-4 text-brand" />
                          Tiền công · +{formatVnd(result.warmGlow.rewardVnd)}
                        </p>
                        <p className="text-muted-foreground">{result.warmGlow.headline}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </FadeIn>

          {/* RIGHT: PHYSICAL LOCKER GRID + 1-CLICK DEMO SCANNER HELPER */}
          <div className="lg:col-span-7 space-y-4">
            {counter && (
              <Card className="space-y-4 p-5">
                <h2 className="text-lg font-semibold">Bàn giao tại quầy</h2>
                <p className="text-sm text-muted-foreground">
                  Đưa mã QR hoặc đọc mã nhận hàng cho nhân viên tại {currentLocker.shortName}.
                </p>
                <Button asChild variant="outline">
                  <Link href="/pudo">Mở trang nhân viên</Link>
                </Button>
              </Card>
            )}
            <details key={currentLocker.code} open={!counter} className="group">
              <summary
                className={
                  counter ? "mb-2 cursor-pointer text-sm font-medium text-brand" : "hidden"
                }
              >
                Xem chỗ giữ hàng tại quầy
              </summary>
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">
                        Sơ đồ tủ · {currentLocker.shortName} ({currentLocker.slots.length} ngăn)
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Chọn một ngăn để xem kích cỡ và tình trạng.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs font-semibold">
                      <span className="flex items-center gap-1">
                        <span className="h-2.5 w-2.5 rounded border border-slate-400 bg-background" />{" "}
                        Trống
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="h-2.5 w-2.5 rounded bg-blue-600" /> Có hàng
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="h-2.5 w-2.5 rounded bg-brand" /> Đang mở
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="h-2.5 w-2.5 rounded bg-red-500" /> Bảo trì / Lỗi
                      </span>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                    {currentLocker.slots.map((slot) => {
                      const open = openedSlotHighlight === slot.slotCode;
                      const occupied = slot.status === "OCCUPIED";
                      const reserved = slot.status === "RESERVED";
                      const fault = ["FAULTY", "MAINTENANCE"].includes(slot.status);
                      const state = open
                        ? "Đang mở"
                        : fault
                          ? "Bảo trì"
                          : reserved
                            ? "Giữ chỗ"
                            : occupied
                              ? "Có hàng"
                              : "Trống";
                      const color = fault
                        ? "bg-red-50 text-red-800"
                        : reserved
                          ? "bg-amber-50 text-amber-900"
                          : occupied
                            ? "bg-blue-50 text-blue-900"
                            : "bg-background text-muted-foreground";
                      return (
                        <button
                          type="button"
                          key={slot.id}
                          data-open={open}
                          ref={open ? doorRef : null}
                          className={"locker-cell " + color}
                          aria-label={slot.slotCode + " · " + state}
                          onClick={() => setDetail({ code: slot.slotCode, size: slot.size, state })}
                        >
                          {open && (
                            <span className="flex flex-col items-center gap-1 pl-2">
                              <LockOpen size={18} />
                              <strong>{slot.slotCode}</strong>
                            </span>
                          )}
                          <span className="locker-door">
                            {!open && (
                              <>
                                <span
                                  className={`absolute top-2 right-2 h-2 w-2 rounded-full ${
                                    fault
                                      ? "bg-red-500"
                                      : reserved
                                        ? "bg-amber-500"
                                        : occupied
                                          ? "bg-blue-600"
                                          : "bg-emerald-500/75"
                                  }`}
                                  aria-hidden
                                />
                                <strong className="font-mono text-base font-bold">
                                  {slot.slotCode}
                                </strong>
                                <span className="text-[11px] font-medium">{state}</span>
                              </>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <ResponsiveSheet
                    open={!!detail}
                    onClose={() => setDetail(null)}
                    title={"Ngăn " + (detail?.code ?? "")}
                    subtitle={currentLocker.name}
                  >
                    <p className="text-lg font-semibold">
                      Cỡ {detail?.size} · {detail?.state}
                    </p>
                    <p className="mt-2 text-muted-foreground">
                      Tủ tự chọn ngăn theo mã đơn. Nhập mã mở tủ hoặc quét QR để tiếp tục.
                    </p>
                  </ResponsiveSheet>
                </CardContent>
              </Card>
            </details>
            {/* Demo Helper: Actionable Orders at This Station */}
            <Card className="border-emerald-200 bg-emerald-50/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-1.5 text-emerald-900">
                  <Sparkles className="h-4 w-4 text-brand" />
                  Đơn đang chờ thao tác tại {currentLocker.shortName}
                </CardTitle>
                <CardDescription className="text-xs">
                  Thao tác nhanh các đơn đang chờ tại trạm mà không cần nhập tay mã OTP 6 số.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {actionableHelpers.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-2">
                    Chưa có đơn cần xác nhận tại đây. Chọn điểm có ghi số đơn chờ trong danh sách
                    phía trên.
                  </p>
                ) : (
                  actionableHelpers.map((item) => (
                    <div
                      key={`${item.mode}-${item.trackingCode}`}
                      className="rounded-xl bg-white border border-emerald-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge variant="metro2a">{item.badge}</Badge>
                          <span className="font-mono font-bold text-slate-900">
                            {item.trackingCode}
                          </span>
                        </div>
                        <p className="text-slate-700 font-medium truncate mt-0.5">{item.title}</p>
                        <p className="font-mono text-xs text-emerald-700 mt-0.5">{item.otpLabel}</p>
                      </div>
                      <Button
                        size="sm"
                        disabled={submitting}
                        onClick={() => {
                          setActionType(item.mode);
                          setCodeInput(item.qrOrOtp);
                          submitKioskCommand(item.qrOrOtp, item.mode);
                        }}
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        {counter ? "Quét tại quầy" : "Quét mở tủ ngay"}
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
      <KioskOnboarding ready={!loading && Boolean(currentLocker)} />
    </main>
  );
}

export default function LockerConsole() {
  return (
    <div className="min-h-screen bg-background pb-12">
      <Suspense
        fallback={
          <div className="mx-auto max-w-7xl px-4 py-10">
            <div className="h-96 rounded-2xl bg-slate-200 animate-pulse" />
          </div>
        }
      >
        <KioskSimulatorInner />
      </Suspense>
    </div>
  );
}
