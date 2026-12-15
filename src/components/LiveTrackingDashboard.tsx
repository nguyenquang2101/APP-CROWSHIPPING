"use client";

import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import { WorkTable, WorkRow } from "@/components/Workspace";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { LiveShipmentMap, type LiveMapLockerNode } from "@/components/map/LiveShipmentMap";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDurationShort, type LivePickupState, type RouteStationStop } from "@/lib/tracking";
import { formatTimeAgoVi } from "@/lib/gps";
import {
  RefreshCw,
  Search,
  TrainFront,
  Bus,
  Clock,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  BellRing,
  Copy,
  Check,
  ExternalLink,
  UserCheck,
  Users,
  Timer,
  Package,
  ShieldCheck,
  Navigation,
} from "lucide-react";

interface TrackingEventItem {
  id: string;
  eventCode: string;
  title: string;
  description: string | null;
  locationName: string;
  slotNumber: string | null;
  lat: number | null;
  lng: number | null;
  actorRole: string;
  actorName: string | null;
  createdAt: string;
}

interface LiveOrderItem {
  id: string;
  trackingCode: string;
  publicTrackToken: string;
  status: string;
  pickupState: LivePickupState;
  lineBucket: "METRO_2A" | "METRO_3" | "BUS";
  transitMode: string;
  isRelay: boolean;
  isReturn: boolean;
  itemTitle: string;
  weightKg: number;
  rewardVnd: number;
  shippingFeeVnd: number;
  recipientName: string;
  recipientPhoneMasked: string;
  recipientOtp: string;
  proxyRecipientName: string | null;
  proxyUsedAt: string | null;
  pickupSlotCode: string | null;
  dropoffSlotCode: string | null;
  transferSlotCode: string | null;
  currentLat: number;
  currentLng: number;
  currentLocationLabel: string;
  lastGpsAt?: string | null;
  gpsAccuracyM?: number | null;
  gpsSpeedKmh?: number | null;
  gpsActive?: boolean;
  locationPings?: { lat: number; lng: number; recordedAt: string }[];
  estimatedArrivalAt: string | null;
  depositedAtDestAt: string | null;
  pickupDeadlineAt: string | null;
  customerPickedUpAt: string | null;
  pickedUpBy: string | null;
  buyerConfirmedAt: string | null;
  reminderCount: number;
  lastRemindedAt: string | null;
  dwellMinutes: number | null;
  remainingPickupMinutes: number | null;
  lastEventAt: string;
  createdAt: string;
  updatedAt: string;
  pickupLocker: {
    id: string;
    code: string;
    name: string;
    shortName: string;
    address: string;
    lineCode: string;
    lat: number;
    lng: number;
  };
  dropoffLocker: {
    id: string;
    code: string;
    name: string;
    shortName: string;
    address: string;
    lineCode: string;
    lat: number;
    lng: number;
  };
  transferLocker: {
    id: string;
    code: string;
    name: string;
    shortName: string;
    lat: number;
    lng: number;
  } | null;
  merchant: {
    id: string;
    fullName: string;
    shopName: string | null;
  };
  student: {
    id: string;
    fullName: string;
    universityName: string | null;
    trustTier: string;
    trustScore: number;
  } | null;
  stationRoute: RouteStationStop[];
  trackingEvents: TrackingEventItem[];
}

interface LiveTrackingResponse {
  syncedAt: string;
  role: string;
  kpis: {
    totalActive: number;
    inTransitCount: number;
    waitingPickupCount: number;
    overduePickupCount: number;
    collectedTodayCount: number;
    collectedTotalCount: number;
    avgDwellMinutes: number;
  };
  lockers: LiveMapLockerNode[];
  orders: LiveOrderItem[];
}

interface LiveTrackingDashboardProps {
  portal: "ADMIN" | "MERCHANT";
  onToast?: (msg: string) => void;
}

type PickupFilter = "ALL" | "IN_TRANSIT" | "WAITING_PICKUP" | "OVERDUE_PICKUP" | "COLLECTED";
type LineFilter = "ALL" | "METRO_2A" | "METRO_3" | "BUS";

function formatDateTimeVn(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatTimeVn(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatSyncSeconds(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getLineMeta(line: "METRO_2A" | "METRO_3" | "BUS") {
  if (line === "METRO_2A") {
    return {
      label: "Metro 2A",
      badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
      icon: TrainFront,
    };
  }
  if (line === "METRO_3") {
    return {
      label: "Metro 3",
      badgeClass: "bg-blue-100 text-blue-800 border-blue-200",
      icon: TrainFront,
    };
  }
  return {
    label: "Xe buýt",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
    icon: Bus,
  };
}

function getActorBadge(role: string) {
  switch (role) {
    case "MERCHANT":
      return { label: "Shop", cls: "bg-amber-100 text-amber-800" };
    case "STUDENT":
      return { label: "Sinh viên", cls: "bg-blue-100 text-blue-800" };
    case "RECEIVER":
      return { label: "Khách nhận", cls: "bg-emerald-100 text-emerald-800" };
    case "PROXY":
      return { label: "Nhận hộ", cls: "bg-purple-100 text-purple-800" };
    case "ADMIN":
      return { label: "Admin", cls: "bg-slate-800 text-white" };
    default:
      return { label: "Hệ thống", cls: "bg-slate-100 text-slate-700" };
  }
}

export function LiveTrackingDashboard({ portal, onToast }: LiveTrackingDashboardProps) {
  const [data, setData] = useState<LiveTrackingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pickupFilter, setPickupFilter] = useState<PickupFilter>("ALL");
  const [lineFilter, setLineFilter] = useState<LineFilter>("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [isVisible, setIsVisible] = useState(true);
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [reminderBox, setReminderBox] = useState<{
    orderId: string;
    copyText: string;
    copied: boolean;
  } | null>(null);

  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedOrderId;

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchLive = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const params = new URLSearchParams();
        if (pickupFilter !== "ALL") params.set("pickupState", pickupFilter);
        if (lineFilter !== "ALL") params.set("line", lineFilter);
        if (debouncedQuery) params.set("q", debouncedQuery);
        const res = await fetch(`/api/tracking/live?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as LiveTrackingResponse;
        setData(json);
        setOpenOrderId((id) => (json.orders.some((o) => o.id === id) ? id : null));
        if (json.orders.length > 0) {
          const stillExists = json.orders.some((o) => o.id === selectedIdRef.current);
          if (!stillExists) {
            setSelectedOrderId(json.orders[0].id);
          }
        } else {
          setSelectedOrderId(null);
        }
      } catch {
        // Keep last live snapshot during transient network hiccups
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [pickupFilter, lineFilter, debouncedQuery],
  );

  // Initial + Filter change fetch
  useEffect(() => {
    fetchLive(false);
  }, [fetchLive]);

  // Smart Polling (5s) that auto-pauses when browser tab is hidden
  useEffect(() => {
    const handleVisibility = () => {
      const visible = document.visibilityState === "visible";
      setIsVisible(visible);
      if (visible) {
        void fetchLive(true);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchLive(true);
      }
    }, 5000);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchLive]);

  const selectedOrder = useMemo(
    () => data?.orders.find((o) => o.id === selectedOrderId) ?? data?.orders[0] ?? null,
    [data, selectedOrderId],
  );

  async function handleRemindPickup(order: LiveOrderItem) {
    setRemindingId(order.id);
    try {
      const res = await fetch(`/api/orders/${order.id}/remind-pickup`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        onToast?.(json.error || "Không thể gửi nhắc khách");
        return;
      }
      let copied = false;
      try {
        if (navigator.clipboard && json.copyText) {
          await navigator.clipboard.writeText(json.copyText);
          copied = true;
        }
      } catch {
        copied = false;
      }
      setReminderBox({ orderId: order.id, copyText: json.copyText, copied });
      onToast?.(
        copied
          ? `${json.message} Đã tự động sao chép vào bộ nhớ tạm để dán Zalo/SMS.`
          : json.message,
      );
      await fetchLive(true);
    } finally {
      setRemindingId(null);
    }
  }

  async function copyReminderAgain() {
    if (!reminderBox) return;
    try {
      await navigator.clipboard.writeText(reminderBox.copyText);
      setReminderBox((prev) => (prev ? { ...prev, copied: true } : null));
      onToast?.("Đã sao chép mẫu tin nhắn nhắc khách + mã OTP!");
    } catch {
      onToast?.("Vui lòng chọn đoạn văn bản bên dưới và nhấn Ctrl+C.");
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 h-[520px] rounded-2xl bg-slate-200 animate-pulse" />
          <div className="lg:col-span-7 h-[520px] rounded-2xl bg-slate-200 animate-pulse" />
        </div>
      </div>
    );
  }

  const kpis = data?.kpis ?? {
    totalActive: 0,
    inTransitCount: 0,
    waitingPickupCount: 0,
    overduePickupCount: 0,
    collectedTodayCount: 0,
    collectedTotalCount: 0,
    avgDwellMinutes: 0,
  };

  const kpiCards: {
    filter: PickupFilter;
    title: string;
    value: number;
    subtitle: string;
    icon: React.ElementType;
  }[] = [
    {
      filter: "ALL",
      title: "Đang hoạt động",
      value: kpis.totalActive,
      subtitle: `Trung bình ${formatDurationShort(kpis.avgDwellMinutes)}`,
      icon: Package,
    },
    {
      filter: "IN_TRANSIT",
      title: "Đang giao",
      value: kpis.inTransitCount,
      subtitle: "Đang trên Metro / Xe buýt",
      icon: Navigation,
    },
    {
      filter: "WAITING_PICKUP",
      title: "Chờ khách lấy",
      value: kpis.waitingPickupCount,
      subtitle: "Hàng đã tới điểm nhận",
      icon: Clock,
    },
    {
      filter: "OVERDUE_PICKUP",
      title: "Chờ quá 24 giờ",
      value: kpis.overduePickupCount,
      subtitle: "Cần nhắc khách trước 48h",
      icon: AlertTriangle,
    },
    {
      filter: "COLLECTED",
      title: "Đã lấy hôm nay",
      value: kpis.collectedTodayCount,
      subtitle: `Tổng đã giao: ${kpis.collectedTotalCount} đơn`,
      icon: CheckCircle2,
    },
  ];

  const reversedEvents = selectedOrder ? [...selectedOrder.trackingEvents].reverse() : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[var(--uw-dot)]" />
          {isVisible ? "Cập nhật mỗi 5 giây" : "Tạm dừng cập nhật"} ·{" "}
          {formatSyncSeconds(data?.syncedAt)}
        </p>
        <Button size="sm" variant="ghost" onClick={() => fetchLive(false)} disabled={refreshing}>
          <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} /> Cập nhật đơn
        </Button>
      </div>

      {/* 5 Clickable Color-Coded KPI Filter Cards */}
      <div className="uw-live-filters flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-3 xl:grid-cols-5">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const active = pickupFilter === card.filter;
          return (
            <button
              key={card.filter}
              type="button"
              onClick={() =>
                setPickupFilter((prev) =>
                  prev === card.filter && card.filter !== "ALL" ? "ALL" : card.filter,
                )
              }
              aria-pressed={active}
              className={`shrink-0 text-left rounded-xl border p-3 transition-transform ${
                active
                  ? "border-brand bg-brand-soft"
                  : "border-border bg-white hover:border-slate-300"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-600">{card.title}</p>
                  <p className="text-2xl font-black text-slate-900 mt-0.5 leading-none">
                    {card.value}
                  </p>
                </div>
                <div className="shrink-0 text-brand">
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="hidden text-xs font-medium text-muted-foreground mt-2 sm:block">
                {card.subtitle}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filter Bar: Line Pills + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: "ALL", label: "Tất cả tuyến" },
              { id: "METRO_2A", label: "Metro 2A" },
              { id: "METRO_3", label: "Metro 3" },
              { id: "BUS", label: "Xe buýt" },
            ] as { id: LineFilter; label: string }[]
          ).map((pill) => {
            const active = lineFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setLineFilter(pill.id)}
                className={`px-2 py-2 sm:px-3 rounded-xl text-xs font-semibold transition-transform ${
                  active
                    ? pill.id === "METRO_2A"
                      ? "bg-brand text-white"
                      : pill.id === "METRO_3"
                        ? "bg-blue-600 text-white"
                        : pill.id === "BUS"
                          ? "bg-amber-800 text-white"
                          : "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Tìm đơn"
            placeholder="Mã đơn, tên khách, ga, tủ…"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white"
          />
        </div>
      </div>

      <div>
        {!data || data.orders.length === 0 ? (
          <Card className="border-dashed border-slate-300">
            <CardContent className="p-8 text-center space-y-2">
              <Package className="h-8 w-8 text-muted-foreground mx-auto" />
              <p className="text-sm font-bold text-slate-700">
                Không có đơn hàng nào khớp bộ lọc hiện tại
              </p>
              <p className="text-xs text-muted-foreground">
                Thử chuyển sang &ldquo;Đang hoạt động&rdquo; hoặc xóa từ khóa tìm kiếm.
              </p>
              {(pickupFilter !== "ALL" || lineFilter !== "ALL" || searchInput) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPickupFilter("ALL");
                    setLineFilter("ALL");
                    setSearchInput("");
                  }}
                >
                  Đặt lại tất cả bộ lọc
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <WorkTable
            headings={["Mã đơn", "Tuyến", "Điểm lấy → Điểm trả", "Tình trạng", "Cập nhật"]}
          >
            {data.orders.map((order) => {
              const state = order.pickupState;
              const waiting = state === "OVERDUE_PICKUP" || state === "WAITING_PICKUP";
              const label =
                state === "COLLECTED"
                  ? order.pickedUpBy === "PROXY"
                    ? "Đã lấy hộ"
                    : "Đã nhận"
                  : state === "IN_TRANSIT"
                    ? "Đang giao"
                    : state === "OVERDUE_PICKUP"
                      ? "Chờ quá 24 giờ"
                      : waiting
                        ? "Chờ nhận"
                        : "Đang xử lý";
              return (
                <WorkRow
                  key={order.id}
                  onOpen={() => {
                    setSelectedOrderId(order.id);
                    setOpenOrderId(order.id);
                    setReminderBox(null);
                  }}
                  cells={[
                    <span key="id">
                      {order.trackingCode}
                      <small>{order.recipientName}</small>
                    </span>,
                    <span key="line">
                      {getLineMeta(order.lineBucket).label}
                      <small>
                        {[order.isRelay && "Hai chặng", order.isReturn && "Hoàn trả"]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>,
                    <span key="route">
                      {order.pickupLocker.shortName} → {order.dropoffLocker.shortName}
                      <small>
                        {portal === "ADMIN"
                          ? order.merchant.shopName || order.merchant.fullName
                          : order.itemTitle}
                      </small>
                    </span>,
                    <span
                      key="state"
                      className={
                        state === "OVERDUE_PICKUP"
                          ? "font-semibold text-red-700"
                          : "font-medium text-brand"
                      }
                    >
                      {label}
                      <small>
                        {waiting
                          ? formatDurationShort(order.dwellMinutes ?? 0)
                          : state === "COLLECTED"
                            ? formatTimeVn(order.customerPickedUpAt)
                            : order.currentLocationLabel}
                      </small>
                    </span>,
                    formatTimeVn(order.lastEventAt),
                  ]}
                />
              );
            })}
          </WorkTable>
        )}
      </div>
      <ResponsiveSheet
        open={!!openOrderId && selectedOrder?.id === openOrderId}
        onClose={() => setOpenOrderId(null)}
        title={selectedOrder?.trackingCode ?? "Hành trình"}
        subtitle={selectedOrder?.itemTitle}
        maxWidthClass="md:max-w-3xl"
      >
        {selectedOrder && (
          <div className="space-y-4">
            {/* 1. Dynamic Live Leaflet Map + Selected Order Header */}
            <Card className="overflow-hidden border-slate-200">
              <CardContent className="p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-black text-slate-900">
                        {selectedOrder.trackingCode}
                      </span>
                      <Badge
                        variant={
                          selectedOrder.lineBucket === "METRO_2A"
                            ? "metro2a"
                            : selectedOrder.lineBucket === "METRO_3"
                              ? "metro3"
                              : "bus"
                        }
                      >
                        {getLineMeta(selectedOrder.lineBucket).label}
                      </Badge>
                      {selectedOrder.student && (
                        <span className="text-xs font-semibold text-slate-600">
                          SV: <b className="text-slate-900">{selectedOrder.student.fullName}</b>
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-semibold text-slate-700 mt-1">
                      {selectedOrder.itemTitle} ({selectedOrder.weightKg} kg) ·{" "}
                      {selectedOrder.pickupLocker.shortName} →{" "}
                      {selectedOrder.dropoffLocker.shortName}
                    </p>
                  </div>

                  <Button asChild size="sm" variant="outline" className="h-8 text-xs font-bold">
                    <Link href={`/track/${selectedOrder.publicTrackToken}`} target="_blank">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Mở trang khách /track
                    </Link>
                  </Button>
                </div>

                {/* Leaflet Dynamic Map */}
                <LiveShipmentMap
                  lockers={data?.lockers ?? []}
                  selectedOrder={selectedOrder}
                  heightClass="h-[310px]"
                />

                {/* 2. Horizontal Station Stepper */}
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-brand" />
                      Tiến trình ga / trạm dọc tuyến ({selectedOrder.stationRoute.length} điểm)
                    </span>
                    {selectedOrder.pickupState === "IN_TRANSIT" &&
                      selectedOrder.estimatedArrivalAt && (
                        <span className="text-xs font-bold text-blue-700">
                          Dự kiến vào tủ đích: {formatTimeVn(selectedOrder.estimatedArrivalAt)}
                        </span>
                      )}
                  </div>

                  <div className="overflow-x-auto pb-1">
                    <div className="flex items-center min-w-max gap-0">
                      {selectedOrder.stationRoute.map((stop, idx) => {
                        const isLast = idx === selectedOrder.stationRoute.length - 1;
                        return (
                          <React.Fragment key={stop.id}>
                            <div className="flex flex-col items-center min-w-[74px] max-w-[92px] text-center">
                              <div
                                className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-extrabold border-2 transition-transform ${
                                  stop.state === "PASSED"
                                    ? "bg-emerald-600 border-emerald-600 text-white"
                                    : stop.state === "CURRENT"
                                      ? "bg-blue-600 border-blue-200 text-white ring-4 ring-blue-100"
                                      : "bg-white border-slate-300 text-muted-foreground"
                                }`}
                              >
                                {stop.state === "PASSED" ? "✓" : stop.code.slice(0, 3)}
                              </div>
                              <span
                                className={`mt-1 text-xs leading-tight line-clamp-2 ${
                                  stop.state === "CURRENT"
                                    ? "font-extrabold text-blue-700"
                                    : stop.state === "PASSED"
                                      ? "font-bold text-emerald-800"
                                      : "font-medium text-muted-foreground"
                                }`}
                              >
                                {stop.shortName}
                              </span>
                            </div>
                            {!isLast && (
                              <div
                                className={`h-1 w-6 sm:w-8 -mt-4 rounded-full ${
                                  stop.state === "PASSED"
                                    ? "bg-emerald-500"
                                    : "bg-slate-200 border-t border-dashed border-slate-400"
                                }`}
                              />
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* 3. CUSTOMER PICKUP CARD (Trả lời dứt khoát 4 câu hỏi nhận hàng) */}
            <Card
              className={`border-2 shadow-sm ${
                selectedOrder.pickupState === "COLLECTED"
                  ? "border-emerald-300 bg-emerald-50/40"
                  : selectedOrder.pickupState === "OVERDUE_PICKUP"
                    ? "border-red-300 bg-red-50/50"
                    : selectedOrder.pickupState === "WAITING_PICKUP"
                      ? "border-amber-300 bg-amber-50/50"
                      : "border-blue-200 bg-blue-50/30"
              }`}
            >
              <CardContent className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                      Trạng thái Khách nhận hàng tại tủ khóa
                    </span>
                  </div>

                  {selectedOrder.pickupState === "COLLECTED" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-brand text-white px-3 py-1 text-xs font-black">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      ĐÃ LẤY HÀNG
                    </span>
                  )}
                  {selectedOrder.pickupState === "WAITING_PICKUP" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 text-white px-3 py-1 text-xs font-black">
                      <Clock className="h-3.5 w-3.5" />
                      CHƯA LẤY HÀNG
                    </span>
                  )}
                  {selectedOrder.pickupState === "OVERDUE_PICKUP" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 text-white px-3 py-1 text-xs font-black animate-pulse">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      QUÁ 24H CHƯA LẤY
                    </span>
                  )}
                  {(selectedOrder.pickupState === "IN_TRANSIT" ||
                    selectedOrder.pickupState === "OTHER") && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 text-white px-3 py-1 text-xs font-black">
                      <Navigation className="h-3.5 w-3.5" />
                      CHƯA TỚI TỦ ĐÍCH
                    </span>
                  )}
                </div>

                {/* Case A: WAITING_PICKUP or OVERDUE_PICKUP */}
                {(selectedOrder.pickupState === "WAITING_PICKUP" ||
                  selectedOrder.pickupState === "OVERDUE_PICKUP") && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="rounded-xl bg-white border border-slate-200 p-3">
                        <p className="text-xs font-bold text-muted-foreground uppercase">
                          Giờ vào tủ đích &amp; Vị trí ngăn
                        </p>
                        <p className="text-xs font-extrabold text-slate-900 mt-1">
                          {formatDateTimeVn(selectedOrder.depositedAtDestAt)}
                        </p>
                        <p className="text-xs font-semibold text-indigo-700 mt-0.5">
                          {selectedOrder.dropoffLocker.shortName} · Ngăn{" "}
                          <b>{selectedOrder.dropoffSlotCode || "—"}</b>
                        </p>
                      </div>

                      <div className="rounded-xl bg-white border border-slate-200 p-3">
                        <p className="text-xs font-bold text-muted-foreground uppercase">
                          Đã nằm tủ / Còn lại (Hạn 48h)
                        </p>
                        <p
                          className={`text-sm font-black mt-1 flex items-center gap-1 ${
                            selectedOrder.pickupState === "OVERDUE_PICKUP"
                              ? "text-red-700"
                              : "text-amber-700"
                          }`}
                        >
                          <Timer className="h-4 w-4" />
                          Đã nằm {formatDurationShort(selectedOrder.dwellMinutes ?? 0)}
                        </p>
                        <p className="text-xs font-semibold text-slate-600 mt-0.5">
                          {selectedOrder.remainingPickupMinutes != null &&
                          selectedOrder.remainingPickupMinutes > 0
                            ? `Còn ${formatDurationShort(selectedOrder.remainingPickupMinutes)} trước hạn 48h`
                            : "Đã quá hạn lưu tủ miễn phí 48h!"}
                        </p>
                      </div>

                      <div className="rounded-xl bg-white border border-slate-200 p-3">
                        <p className="text-xs font-bold text-muted-foreground uppercase">
                          Người nhận &amp; Lịch sử nhắc
                        </p>
                        <p className="text-xs font-extrabold text-slate-900 mt-1">
                          {selectedOrder.recipientName} ({selectedOrder.recipientPhoneMasked})
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          OTP mở tủ:{" "}
                          <b className="font-mono text-emerald-700">{selectedOrder.recipientOtp}</b>{" "}
                          · Đã nhắc <b>{selectedOrder.reminderCount} lần</b>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-xs text-slate-600">
                        {selectedOrder.lastRemindedAt
                          ? `Nhắc gần nhất lúc ${formatDateTimeVn(selectedOrder.lastRemindedAt)}`
                          : "Chưa gửi tin nhắn nhắc khách nhận hàng."}
                      </p>
                      <Button
                        size="sm"
                        onClick={() => handleRemindPickup(selectedOrder)}
                        disabled={remindingId === selectedOrder.id}
                        className={`font-bold text-xs ${
                          selectedOrder.pickupState === "OVERDUE_PICKUP"
                            ? "bg-red-600 hover:bg-red-700 text-white"
                            : "bg-amber-600 hover:bg-amber-700 text-white"
                        }`}
                      >
                        <BellRing className="h-3.5 w-3.5" />
                        {remindingId === selectedOrder.id
                          ? "Đang ghi nhận..."
                          : "Nhắc khách lấy hàng (Copy tin nhắn + OTP)"}
                      </Button>
                    </div>

                    {reminderBox && reminderBox.orderId === selectedOrder.id && (
                      <div className="rounded-xl bg-white border border-emerald-300 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-emerald-800">
                            Mẫu tin nhắn Zalo / SMS đã sẵn sàng (đã lưu nhật ký hệ thống):
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={copyReminderAgain}
                            className="h-7 text-xs font-bold"
                          >
                            {reminderBox.copied ? (
                              <>
                                <Check className="h-3 w-3 text-brand" />
                                Đã sao chép
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Sao chép lại
                              </>
                            )}
                          </Button>
                        </div>
                        <pre className="whitespace-pre-wrap text-xs font-sans text-slate-700 bg-slate-50 rounded-lg p-2.5 border border-slate-200">
                          {reminderBox.copyText}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                {/* Case B: COLLECTED */}
                {selectedOrder.pickupState === "COLLECTED" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div className="rounded-xl bg-white border border-emerald-200 p-3">
                      <p className="text-xs font-bold text-muted-foreground uppercase">
                        Giờ khách mở tủ lấy
                      </p>
                      <p className="text-xs font-extrabold text-emerald-800 mt-1">
                        {formatDateTimeVn(selectedOrder.customerPickedUpAt)}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Tại {selectedOrder.dropoffLocker.shortName} (Ngăn{" "}
                        {selectedOrder.dropoffSlotCode || "—"})
                      </p>
                    </div>

                    <div className="rounded-xl bg-white border border-emerald-200 p-3">
                      <p className="text-xs font-bold text-muted-foreground uppercase">
                        Người thực tế lấy hàng
                      </p>
                      <p className="text-xs font-extrabold text-slate-900 mt-1 flex items-center gap-1">
                        {selectedOrder.pickedUpBy === "PROXY" ? (
                          <>
                            <Users className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                            <span>Người nhận hộ (Proxy)</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5 text-brand shrink-0" />
                            <span>Chính chủ nhận</span>
                          </>
                        )}
                      </p>
                      <p className="text-xs font-semibold text-slate-600 mt-0.5 truncate">
                        {selectedOrder.pickedUpBy === "PROXY"
                          ? selectedOrder.proxyRecipientName || "Người thân ủy quyền"
                          : selectedOrder.recipientName}
                      </p>
                    </div>

                    <div className="rounded-xl bg-white border border-emerald-200 p-3">
                      <p className="text-xs font-bold text-muted-foreground uppercase">
                        Tổng thời gian nằm tủ
                      </p>
                      <p className="text-sm font-black text-slate-900 mt-1">
                        {selectedOrder.dwellMinutes != null
                          ? formatDurationShort(selectedOrder.dwellMinutes)
                          : "—"}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Từ lúc nạp tủ đích → mở tủ
                      </p>
                    </div>

                    <div className="rounded-xl bg-white border border-emerald-200 p-3">
                      <p className="text-xs font-bold text-muted-foreground uppercase">
                        Xác nhận nguyên vẹn
                      </p>
                      {selectedOrder.buyerConfirmedAt ? (
                        <>
                          <p className="text-xs font-extrabold text-emerald-700 mt-1 flex items-center gap-1">
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                            Đã xác nhận nguyên vẹn
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Lúc {formatTimeVn(selectedOrder.buyerConfirmedAt)}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-xs font-bold text-amber-700 mt-1">
                            Chờ khách bấm xác nhận
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Trong khung 24h sau khi mở tủ
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Case C: IN_TRANSIT or OTHER */}
                {(selectedOrder.pickupState === "IN_TRANSIT" ||
                  selectedOrder.pickupState === "OTHER") && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-white border border-blue-200 p-3">
                      <p className="text-xs font-bold text-muted-foreground uppercase">
                        Vị trí cập nhật mới nhất
                      </p>
                      <p className="text-xs font-extrabold text-blue-800 mt-1">
                        {selectedOrder.currentLocationLabel}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {selectedOrder.gpsActive
                          ? `● GPS tự động · ${formatTimeAgoVi(selectedOrder.lastGpsAt || selectedOrder.lastEventAt)}`
                          : `Lúc ${formatDateTimeVn(selectedOrder.lastEventAt)}`}
                      </p>
                    </div>

                    <div className="rounded-xl bg-white border border-blue-200 p-3">
                      <p className="text-xs font-bold text-muted-foreground uppercase">
                        Dự kiến tới tủ đích (ETA)
                      </p>
                      <p className="text-xs font-extrabold text-slate-900 mt-1">
                        {selectedOrder.estimatedArrivalAt
                          ? formatDateTimeVn(selectedOrder.estimatedArrivalAt)
                          : "Đang chờ ghép / rời tủ đi"}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Đích: {selectedOrder.dropoffLocker.shortName}
                      </p>
                    </div>

                    <div className="rounded-xl bg-white border border-blue-200 p-3">
                      <p className="text-xs font-bold text-muted-foreground uppercase">
                        Khách nhận hàng dự kiến
                      </p>
                      <p className="text-xs font-extrabold text-slate-900 mt-1">
                        {selectedOrder.recipientName}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Hệ thống sẽ tự gửi OTP ngay khi kiện vào tủ đích
                      </p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* 4. Detailed Time & Location Timeline (OrderTrackingEvent) */}
            <Card className="border-slate-200">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <Clock className="h-4 w-4 text-brand" />
                    Nhật ký Hành trình Thời gian – Địa điểm ({reversedEvents.length} mốc)
                  </h3>
                  <span className="text-xs text-muted-foreground">Mới nhất hiển thị trên cùng</span>
                </div>

                {reversedEvents.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">
                    Chưa có sự kiện hành trình nào được ghi nhận cho đơn này.
                  </p>
                ) : (
                  <div className="relative pl-5 space-y-3 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                    {reversedEvents.map((ev, idx) => {
                      const isLatest = idx === 0;
                      const actor = getActorBadge(ev.actorRole);
                      const isAlert = ev.eventCode === "OVERDUE_ALERT";
                      const isDone =
                        ev.eventCode === "CUSTOMER_COLLECTED" ||
                        ev.eventCode === "RECEIVER_CONFIRMED";

                      return (
                        <div key={ev.id} className="relative">
                          <span
                            className={`absolute -left-5 top-1.5 h-3.5 w-3.5 rounded-full border-2 border-white shadow-sm ${
                              isAlert
                                ? "bg-red-600"
                                : isDone
                                  ? "bg-emerald-600"
                                  : isLatest
                                    ? "bg-blue-600 ring-4 ring-blue-100"
                                    : "bg-slate-400"
                            }`}
                          />
                          <div
                            className={`rounded-xl border p-3 ${
                              isAlert
                                ? "bg-red-50/70 border-red-200"
                                : isLatest
                                  ? "bg-blue-50/40 border-blue-200"
                                  : "bg-white border-slate-200"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-extrabold text-slate-900">
                                  {ev.title}
                                </span>
                                {isLatest && (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-xs font-black uppercase">
                                    Mới nhất
                                  </span>
                                )}
                                {ev.slotNumber && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-xs font-bold font-mono">
                                    Ngăn {ev.slotNumber}
                                  </span>
                                )}
                              </div>
                              <span className="text-xs font-mono font-bold text-slate-600">
                                {formatDateTimeVn(ev.createdAt)}
                              </span>
                            </div>

                            {ev.description && (
                              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                {ev.description}
                              </p>
                            )}

                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                                <MapPin className="h-3 w-3 text-brand" />
                                {ev.locationName}
                              </span>
                              <span>•</span>
                              <span className={`px-1.5 py-0.5 rounded font-bold ${actor.cls}`}>
                                {actor.label}
                                {ev.actorName ? `: ${ev.actorName}` : ""}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </ResponsiveSheet>
    </div>
  );
}
