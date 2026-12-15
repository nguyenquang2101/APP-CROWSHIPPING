"use client";

import React, { useEffect, useState } from "react";
import { useOrderGpsTracker } from "@/hooks/useOrderGpsTracker";
import { formatTimeAgoVi } from "@/lib/gps";
import { Button } from "@/components/ui/button";
import type { StudentOrderItem } from "./types";
import {
  Navigation,
  ShieldCheck,
  Pause,
  Play,
  Sun,
  QrCode,
  AlertTriangle,
  WifiOff,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  MapPin,
  CheckCircle2,
  SlidersHorizontal,
} from "lucide-react";

interface LiveGpsTripCardProps {
  order: StudentOrderItem;
  isOffline?: boolean;
  checkinBusyCode: string | null;
  onManualCheckin: (order: StudentOrderItem, stationCode: string) => void;
  onOpenDropoffQr: () => void;
  onRefresh: () => Promise<void>;
}

const SHOW_DEMO_SIMULATOR = process.env.NEXT_PUBLIC_ENABLE_DEMO_LOGIN !== "false";

function GpsUpdatedAgo({ lastGpsAt }: { lastGpsAt?: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 5000);
    return () => clearInterval(t);
  }, []);
  return <>{formatTimeAgoVi(lastGpsAt, now)}</>;
}

export function LiveGpsTripCard({
  order,
  isOffline = false,
  checkinBusyCode,
  onManualCheckin,
  onOpenDropoffQr,
  onRefresh,
}: LiveGpsTripCardProps) {
  const [simOpen, setSimOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);

  const effectiveDropoff =
    order.status === "REROUTING_FALLBACK" && order.fallbackLocker
      ? order.fallbackLocker
      : order.dropoffLocker;

  const gps = useOrderGpsTracker({
    orderId: order.id,
    orderStatus: order.status,
    transitMode: order.transitMode,
    stationRoute: order.stationRoute ?? [],
    initialLocationLabel: order.currentLocationLabel ?? null,
    initialEstimatedArrivalAt: order.estimatedArrivalAt ?? null,
    initialLastGpsAt: order.lastGpsAt ?? null,
    onOrderUpdated: () => {
      void onRefresh();
    },
  });

  if (!gps.isTrackableStatus) return null;

  const nearestText = gps.nearestStation
    ? `Gần nhất: ${gps.nearestStation.shortName} (cách ${gps.nearestStation.distanceM}m)`
    : gps.currentLocationLabel || `Đang hướng tới ${effectiveDropoff.shortName}`;

  const etaClock = gps.estimatedArrivalAt
    ? new Date(gps.estimatedArrivalAt).toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <div className="space-y-3">
      {/* 1. NEAR-DESTINATION BANNER (<= 120m to destination locker) */}
      {gps.nearDestination && (
        <div className="rounded-xl border-2 border-[#047857] bg-brand-soft p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-brand flex items-center gap-2">
              <MapPin className="h-5 w-5 shrink-0" strokeWidth={1.85} />
              <span>Sắp đến {effectiveDropoff.shortName}</span>
            </p>
            <p className="text-xs text-foreground">
              Còn khoảng <strong>{gps.destDistanceM ?? 0} m</strong>. Bạn có thể mở sẵn mã QR gửi
              hàng.
            </p>
          </div>
          <Button type="button" size="lg" onClick={onOpenDropoffQr} className="shrink-0">
            <QrCode className="h-5 w-5" strokeWidth={1.85} />
            <span>Mở mã QR trả hàng</span>
          </Button>
        </div>
      )}

      {/* 2. PRIVACY CONSENT CARD (First-time transparent disclosure) OR LIVE GPS STATUS BAR */}
      {!gps.consentGiven && !gps.simulator.running ? (
        <div className="rounded-xl border border-border bg-white p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-lg bg-brand-soft text-brand flex items-center justify-center shrink-0">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.85} />
            </div>
            <div className="space-y-1">
              <h4 className="text-base font-semibold text-foreground">
                Bật định vị tự động trong chuyến giao này
              </h4>
              <p className="text-sm text-muted-foreground leading-relaxed">
                UniWay chỉ chia sẻ vị trí của bạn trong lúc đang mang đơn để cửa hàng và khách yên
                tâm theo dõi. Định vị sẽ tự động tắt ngay khi bạn giao hàng xong.
              </p>
            </div>
          </div>

          <Button
            type="button"
            size="lg"
            disabled={isOffline}
            onClick={gps.acceptConsentAndStart}
            className="w-full"
          >
            <Navigation className="h-5 w-5" strokeWidth={1.85} />
            <span>Đồng ý bật định vị tự động</span>
          </Button>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-white p-4 space-y-3">
          {/* Status Header + Pause Toggle + Keep Screen Awake */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                {gps.isLiveActive && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                    gps.errorKind === "PERMISSION_DENIED"
                      ? "bg-[#B91C1C]"
                      : gps.errorKind === "WEAK_SIGNAL" || gps.errorKind === "OFFLINE"
                        ? "bg-[#B45309]"
                        : gps.isLiveActive
                          ? "bg-brand"
                          : "bg-slate-400"
                  }`}
                />
              </span>
              <span className="text-sm font-semibold text-foreground truncate">
                {gps.simulator.running
                  ? "Đang chạy giả lập định vị dọc tuyến"
                  : gps.isLiveActive
                    ? "Đang tự động cập nhật vị trí"
                    : gps.errorKind === "PERMISSION_DENIED"
                      ? "Chưa cấp quyền vị trí"
                      : "Định vị GPS đang tạm dừng"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={gps.toggleKeepAwake}
                title={
                  gps.wakeLockSupported
                    ? "Giữ sáng màn hình khi đang giao"
                    : "Bật chế độ giữ sáng màn hình"
                }
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-semibold transition-transform ${
                  gps.keepAwake
                    ? "bg-brand-soft border-emerald-200 text-brand"
                    : "bg-white border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                <Sun className="h-4 w-4" strokeWidth={1.85} />
                <span>{gps.keepAwake ? "Đang giữ sáng" : "Giữ sáng màn hình"}</span>
              </button>

              <button
                type="button"
                onClick={() => void gps.toggleTracking()}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-semibold transition-transform ${
                  gps.trackingEnabled || gps.simulator.running
                    ? "bg-[#FFFBEB] border-amber-200 text-[#B45309] hover:bg-amber-100"
                    : "bg-brand border-[#047857] text-white hover:bg-brand-hover"
                }`}
              >
                {gps.trackingEnabled || gps.simulator.running ? (
                  <>
                    <Pause className="h-3.5 w-3.5" strokeWidth={1.85} />
                    <span>Tạm dừng GPS</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" strokeWidth={1.85} />
                    <span>Bật lại GPS</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Nearest Station + Last Updated Time + ETA */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground bg-background border border-border rounded-lg px-3.5 py-2.5">
            <span className="font-medium text-foreground">
              {nearestText} • <GpsUpdatedAgo lastGpsAt={gps.lastGpsAt} />
            </span>
            {etaClock && (
              <span className="font-semibold text-brand">Dự kiến đến điểm trả lúc {etaClock}</span>
            )}
          </div>

          {/* Latest Auto-Geofence Station Toast */}
          {gps.lastAutoEventTitle && (
            <div className="rounded-lg bg-brand-soft border border-emerald-200 px-3 py-2 text-xs font-semibold text-brand flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.85} />
              <span>{gps.lastAutoEventTitle}</span>
            </div>
          )}

          {/* Friendly Error / Weak Signal / Offline Notice */}
          {gps.errorMessage && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium flex items-start gap-2 ${
                gps.errorKind === "PERMISSION_DENIED"
                  ? "bg-[#FEF2F2] border-red-200 text-[#B91C1C]"
                  : "bg-[#FFFBEB] border-amber-200 text-[#B45309]"
              }`}
            >
              {gps.errorKind === "OFFLINE" ? (
                <WifiOff className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={1.85} />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={1.85} />
              )}
              <span>{gps.errorMessage}</span>
            </div>
          )}
        </div>
      )}

      {/* 3. LAPTOP GPS ROUTE SIMULATOR (Only shown in Dev / Demo mode) */}
      {SHOW_DEMO_SIMULATOR && order.stationRoute && order.stationRoute.length > 0 && (
        <div className="rounded-xl border border-border bg-background overflow-hidden">
          <button
            type="button"
            onClick={() => setSimOpen((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition-transform"
            aria-expanded={simOpen}
          >
            <div className="flex items-center gap-2 min-w-0">
              <SlidersHorizontal className="h-4 w-4 text-brand shrink-0" strokeWidth={1.85} />
              <span className="text-sm font-semibold text-foreground truncate">
                Mô phỏng chuyến đi
              </span>
              {gps.simulator.running && (
                <span className="px-2 py-0.5 rounded-full bg-brand-soft text-brand text-xs font-semibold shrink-0">
                  Đang chạy {gps.simulator.currentStep}/{gps.simulator.totalSteps}
                </span>
              )}
            </div>
            {simOpen ? (
              <ChevronUp className="h-4 w-4 text-muted-foreground shrink-0" strokeWidth={1.85} />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" strokeWidth={1.85} />
            )}
          </button>

          {simOpen && (
            <div className="px-4 pb-4 pt-1 border-t border-border space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Tự động gửi tọa độ chạy dọc tuyến từ{" "}
                <strong className="text-foreground">{order.pickupLocker.shortName}</strong> qua các
                ga trung gian tới{" "}
                <strong className="text-foreground">{effectiveDropoff.shortName}</strong> để bạn
                xem thử hành trình trên bản đồ.
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                {gps.simulator.running ? (
                  <Button
                    type="button"
                    size="lg"
                    variant="outline"
                    onClick={gps.simulator.pause}
                    className="flex-1 border-amber-300 bg-[#FFFBEB] text-[#B45309] hover:bg-amber-100"
                  >
                    <Pause className="h-5 w-5" strokeWidth={1.85} />
                    <span>Tạm dừng giả lập</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="lg"
                    disabled={isOffline}
                    onClick={gps.simulator.start}
                    className="flex-1"
                  >
                    <Play className="h-5 w-5" strokeWidth={1.85} />
                    <span>Chạy giả lập di chuyển dọc tuyến</span>
                  </Button>
                )}

                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  onClick={gps.simulator.reset}
                  title="Chạy lại từ ga đầu"
                >
                  <RotateCcw className="h-4 w-4" strokeWidth={1.85} />
                  <span>Đặt lại</span>
                </Button>
              </div>

              {/* Speed Slider 1x / 2x + Progress */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white border border-border px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="font-semibold text-foreground">Tốc độ:</span>
                  <input
                    type="range"
                    min={1}
                    max={2}
                    step={1}
                    value={gps.simulator.speed}
                    onChange={(e) => gps.simulator.setSpeed(Number(e.target.value) === 2 ? 2 : 1)}
                    aria-label="Tốc độ giả lập GPS"
                    className="w-20 accent-[#047857]"
                  />
                  <span className="font-mono font-bold text-brand">
                    {gps.simulator.speed}x ({gps.simulator.speed === 2 ? "1,25s" : "2,5s"}/điểm)
                  </span>
                </div>
                <span className="text-muted-foreground">
                  Mốc{" "}
                  <strong className="text-foreground">
                    {gps.simulator.currentStep}/{gps.simulator.totalSteps}
                  </strong>
                  {gps.simulator.currentStationLabel
                    ? ` · ${gps.simulator.currentStationLabel}`
                    : ""}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. MANUAL 1-TAP STATION BACKUP (Progressive Disclosure when underground / weak GPS) */}
      {order.stationRoute && order.stationRoute.length > 0 && (
        <div className="rounded-xl border border-border bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setManualOpen((v) => !v)}
            className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left text-xs font-semibold text-muted-foreground hover:text-foreground"
            aria-expanded={manualOpen}
          >
            <span>Chọn ga khi tín hiệu yếu</span>
            {manualOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0" strokeWidth={1.85} />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0" strokeWidth={1.85} />
            )}
          </button>

          {manualOpen && (
            <div className="px-4 pb-3.5 pt-1 border-t border-border">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 pt-1">
                {order.stationRoute.map((stop) => {
                  const isCurrent = stop.state === "CURRENT";
                  const isPassed = stop.state === "PASSED";
                  const isBusy = checkinBusyCode === stop.code;
                  return (
                    <button
                      key={stop.id}
                      type="button"
                      disabled={isOffline || checkinBusyCode !== null}
                      onClick={() => onManualCheckin(order, stop.code)}
                      className={`h-10 px-3 rounded-lg border text-xs font-semibold whitespace-nowrap transition-transform flex items-center gap-1.5 ${
                        isCurrent
                          ? "bg-brand border-[#047857] text-white"
                          : isPassed
                            ? "bg-brand-soft border-emerald-200 text-brand"
                            : "bg-white border-border text-foreground hover:border-[#047857]"
                      }`}
                    >
                      <span className="font-mono text-xs opacity-80">{stop.code}</span>
                      <span>{isBusy ? "Đang gửi..." : stop.shortName}</span>
                      {isPassed && <span>✓</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
