"use client";
import { PickupFinder, distanceText } from "./PickupFinder";
import type { PickupOrigin } from "./usePickupOrigin";
import type { MapLocker } from "@/components/map/HanoiTransitMap";
import { haversineMeters } from "@/lib/gps";
import { TransitPulse } from "./TransitPulse";

import React, { useMemo, useState } from "react";
import {
  ActionButton,
  EmptyState,
  LiftCard,
  StaggerList,
} from "@/components/motion/MotionPrimitives";
import { TransitLineBadge } from "@/components/ui/StatusBadge";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import { formatVnd } from "@/lib/utils";
import { getTrustTierSpec } from "@/lib/protection";
import { getProviderMeta, SERVICE_TIER_METADATA } from "@/lib/lockers/types";
import { estimateStudentCommuteImpact, getHanoiTransitAdvisory } from "@/lib/hanoi-transit";
import { PRACTICE_ORDER_ID } from "@/components/onboarding/practice-order";
import type { BundlingSummary, StudentOrderItem, TrustSummary } from "./types";
import {
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  ArrowRight,
  Leaf,
  Package,
  RotateCcw,
  SlidersHorizontal,
  Clock,
  Ticket,
  ShieldCheck,
} from "lucide-react";

function searchable(value: string) {
  return value
    .normalize("NFD")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/[\u0300-\u036f\s-]/g, "");
}

interface OrderFeedTabProps {
  origin: PickupOrigin;
  lockers: MapLocker[];
  onRefresh: () => Promise<void>;
  orders: StudentOrderItem[];
  isAvailable: boolean;
  bundling?: BundlingSummary;
  trustSummary?: TrustSummary;
  onAccepted: (order: StudentOrderItem, message: string) => void;
  onDismissed: (message: string) => void;
  onPracticeAccept?: () => void;
}

type FeedFilter =
  | "ALL"
  | "BEST"
  | "LIGHT_PEAK"
  | "METRO_2A"
  | "METRO_3"
  | "BUS"
  | "RELAY"
  | "RETURN";

function getTransitLine(order: StudentOrderItem) {
  const line = (order.pickupLocker.lineCode + " " + order.recommendedLine).toUpperCase();
  if (order.transitMode !== "METRO") return "BUS";
  if (line.includes("2A")) return "METRO_2A";
  if (order.pickupLocker.lineCode === "3" || line.includes("METRO 3")) return "METRO_3";
  return "BUS";
}

export function OrderFeedTab({
  origin,
  lockers,
  onRefresh,
  orders,
  isAvailable,
  bundling,
  trustSummary,
  onAccepted,
  onDismissed,
  onPracticeAccept,
}: OrderFeedTabProps) {
  const tierSpec = getTrustTierSpec(trustSummary?.trustTier);
  const [filter, setFilter] = useState<FeedFilter>("ALL");
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [acceptError, setAcceptError] = useState("");
  const [query, setQuery] = useState("");
  const [eligible, setEligible] = useState(false);
  const [sort, setSort] = useState("auto");
  const [selectedId, select] = useState<string | null>(null);
  const itemKey = (o: StudentOrderItem) => o.legId ?? o.id;
  const detailOrder = orders.find((o) => itemKey(o) === detailKey);
  function setDetailOrder(order: StudentOrderItem | null) {
    setAcceptError("");
    setDetailKey(order ? itemKey(order) : null);
  }
  React.useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("order");
    if (!id) return;
    const current = orders.find((o) => o.id === id);
    if (current) setDetailOrder(current);
    else if (url.searchParams.get("code")) {
      location.replace("/track/" + encodeURIComponent(url.searchParams.get("code")!));
      return;
    }
    url.searchParams.delete("order");
    url.searchParams.delete("code");
    history.replaceState(history.state, "", url.toString());
  }, [orders]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [hiddenKeys, setHiddenKeys] = useState<string[]>([]);

  const visibleOrders = useMemo(
    () => orders.filter((o) => !hiddenKeys.includes(itemKey(o))),
    [orders, hiddenKeys],
  );

  const routeOrders = useMemo(() => {
    return visibleOrders.filter((o) => {
      if (filter === "BEST") return (o.matchScore ?? 0) >= 85;
      if (filter === "LIGHT_PEAK") return o.weightKg <= 1.2;
      if (filter === "METRO_2A")
        return o.transitMode === "METRO" && o.pickupLocker.lineCode === "2A";
      if (filter === "METRO_3") return o.transitMode === "METRO" && o.pickupLocker.lineCode === "3";
      if (filter === "BUS") return o.transitMode === "BUS";
      if (filter === "RELAY") return Boolean(o.isRelay);
      if (filter === "RETURN") return Boolean(o.isReturn);
      return true;
    });
  }, [visibleOrders, filter]);

  async function handleAccept(order: StudentOrderItem) {
    const key = itemKey(order);
    if (busyKey) return;
    setAcceptError("");
    setBusyKey(key);
    try {
      const res = await fetch(`/api/student/orders/${order.id}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(order.legId ? { legId: order.legId } : {}),
      });
      const data = await res.json();
      if (res.ok) {
        setDetailOrder(null);
        onAccepted(data.order, data.message);
      } else {
        setAcceptError(data.error || "Không thể nhận đơn");
        if (res.status === 409) await onRefresh();
      }
    } catch {
      setAcceptError("Mất kết nối. Kiểm tra mục Đang giao trước khi thử lại.");
    } finally {
      setBusyKey(null);
    }
  }

  function handleDismiss(order: StudentOrderItem) {
    setHiddenKeys((prev) => [...prev, itemKey(order)]);
    setDetailOrder(null);
    onDismissed(`Đã ẩn đơn ${order.trackingCode} khỏi danh sách (Không ảnh hưởng điểm uy tín).`);
  }

  function unavailableReason(order: StudentOrderItem) {
    if (!order.isZeroCod || !(order.weightKg > 0 && order.weightKg <= 2))
      return "Chỉ nhận đơn 0đ COD, tối đa 2 kg.";
    if (trustSummary && order.declaredValueVnd > trustSummary.maxOrderValueVnd)
      return (
        "Giá trị " +
        formatVnd(order.declaredValueVnd) +
        " vượt hạn mức " +
        tierSpec.label +
        " (" +
        formatVnd(trustSummary.maxOrderValueVnd) +
        "). " +
        (trustSummary.upgradeHint ?? "")
      );
    if (
      bundling?.hasDirectExpressActive ||
      (order.serviceTier === "DIRECT_EXPRESS" && (bundling?.activeCount ?? 0) > 0)
    )
      return "Đơn giao thẳng cần đi riêng. Hãy hoàn tất chuyến hiện tại trước.";
    if (bundling && bundling.canAddMoreCount <= 0) return "Bạn đã nhận đủ số đơn cho chuyến này.";
    if (bundling && order.weightKg > bundling.remainingWeightKg)
      return (
        "Chuyến này chỉ còn chỗ cho " + bundling.remainingWeightKg.toLocaleString("vi-VN") + " kg."
      );
    return null;
  }

  const practice = orders.some((o) => o.id === PRACTICE_ORDER_ID);
  const point = origin.point;
  const distance = (o: StudentOrderItem) =>
    point ? haversineMeters(point.lat, point.lng, o.pickupLocker.lat, o.pickupLocker.lng) : 0;
  const term = searchable(query);
  const matches = routeOrders
    .filter((o) => {
      if (eligible && unavailableReason(o)) return false;
      if (point && distance(o) > origin.radius) return false;
      return (
        !term ||
        [
          o.trackingCode,
          o.pickupLocker.code,
          o.pickupLocker.shortName,
          o.dropoffLocker.code,
          o.dropoffLocker.shortName,
        ].some((v) => searchable(v).includes(term))
      );
    })
    .sort((a, b) => {
      if (sort === "reward") return b.rewardVnd - a.rewardVnd;
      if (sort === "time") return a.extraTimeMin - b.extraTimeMin;
      if (sort === "auto" && point) return distance(a) - distance(b);
      return 0;
    });
  const selectedLocker = matches.some((o) => o.pickupLockerId === selectedId) ? selectedId : null;
  const filtered = practice
    ? orders
    : matches.filter((o) => !selectedLocker || o.pickupLockerId === selectedLocker);
  const transitAdvisory = useMemo(() => getHanoiTransitAdvisory(), []);
  const filterOptions: { id: FeedFilter; label: string }[] = [
    { id: "ALL", label: "Mọi tuyến" },
    { id: "BEST", label: "Khớp tuyến ≥ 85%" },
    { id: "LIGHT_PEAK", label: "Gọn ba lô ≤ 1,2 kg" },
    { id: "METRO_2A", label: "Metro 2A" },
    { id: "METRO_3", label: "Metro 3" },
    { id: "BUS", label: "Xe buýt" },
    { id: "RELAY", label: "Hai chặng" },
    { id: "RETURN", label: "Hàng hoàn" },
  ];

  if (!isAvailable) {
    return (
      <Card className="border-amber-200 bg-amber-50/60">
        <CardContent className="p-6 text-center space-y-2">
          <p className="font-bold text-slate-900">Bạn đang Tắt chế độ nhận đơn tiện chuyến</p>
          <p className="text-xs text-slate-600">
            UniWay không trừ điểm hay phạt khi bạn tạm nghỉ. Bật công tắc phía trên bất cứ lúc nào
            bạn chuẩn bị lên xe buýt hoặc Metro!
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="min-w-0 w-full space-y-4">
      {/* Live Hanoi Metro & Bus Operating Clock & Backpack Etiquette Strip */}
      {!practice && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
            transitAdvisory.tone === "rose"
              ? "border-rose-200 bg-rose-50/80 text-rose-950"
              : transitAdvisory.tone === "amber"
                ? "border-amber-200 bg-[#FFFBEB] text-amber-950"
                : "border-emerald-200 bg-brand-soft/65 text-brand-deep"
          }`}
        >
          <div className="space-y-0.5 min-w-0">
            <p className="font-bold flex items-center gap-1.5 flex-wrap">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>{transitAdvisory.studentHeadline}</span>
            </p>
            <p className="opacity-90 leading-relaxed">{transitAdvisory.studentTip}</p>
          </div>
          {transitAdvisory.recommendLightParcel && filter !== "LIGHT_PEAK" && (
            <button
              type="button"
              onClick={() => setFilter("LIGHT_PEAK")}
              className="shrink-0 rounded-xl bg-white border border-amber-300 px-3 py-1.5 font-bold text-amber-900 hover:bg-amber-100/70"
            >
              Lọc đơn gọn ≤ 1,2 kg
            </button>
          )}
        </div>
      )}

      {!practice && (
        <PickupFinder
          origin={origin}
          lockers={lockers.filter((l) => l.status === "ACTIVE")}
          orders={matches}
          selectedId={selectedLocker}
          select={select}
          query={query}
          search={(v) => {
            setQuery(v);
            select(null);
          }}
          eligible={eligible}
          toggleEligible={() => {
            setEligible(!eligible);
            select(null);
          }}
          sort={sort}
          setSort={setSort}
          onRefresh={onRefresh}
          onOpen={setDetailOrder}
          distance={distance}
        />
      )}
      {/* Compact Filter Bar + Mobile Filter Sheet Trigger */}
      <div className="flex min-w-0 w-full items-center justify-between gap-2">
        <div
          data-tour="student-route-filter"
          className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar rounded-xl"
        >
          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            className="md:hidden inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold bg-foreground text-white shrink-0"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Bộ lọc
          </button>
          {filterOptions.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => {
                setFilter(item.id);
                select(null);
              }}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border ${
                filter === item.id
                  ? "bg-brand text-white border-brand shadow-sm"
                  : "bg-white text-muted-foreground border-border hover:border-brand/40 hover:text-brand"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {hiddenKeys.length > 0 && (
          <button
            type="button"
            onClick={() => setHiddenKeys([])}
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Hiện lại ({hiddenKeys.length})
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Package}
          title="Chưa có đơn phù hợp"
          description={
            point ? "Thử tăng bán kính hoặc chọn trạm khác." : "Thử mã đơn khác hoặc bỏ bộ lọc."
          }
          actionLabel="Xem tất cả"
          onAction={() => {
            setFilter("ALL");
            select(null);
            setQuery("");
            setEligible(false);
            origin.select();
            setHiddenKeys([]);
          }}
        />
      ) : (
        <StaggerList
          key={filter}
          className="grid min-w-0 w-full gap-4 md:grid-cols-2 lg:grid-cols-3"
        >
          {filtered.map((order, idx) => {
            const line = getTransitLine(order);
            const isPractice = order.id === PRACTICE_ORDER_ID;
            const reason = isPractice ? null : unavailableReason(order);
            const isTopMatch = (order.matchScore ?? 0) >= 85;
            const topStripe =
              line === "METRO_2A"
                ? "border-t-brand"
                : line === "METRO_3"
                  ? "border-t-metro3"
                  : "border-t-bushub";
            return (
              <div
                key={itemKey(order)}
                className="min-w-0"
                data-tour={idx === 0 ? "student-first-order-card" : undefined}
              >
                <LiftCard
                  className={`h-full min-w-0 flex flex-col gap-3.5 p-4 sm:p-5 border-t-[3px] ${topStripe}`}
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <TransitLineBadge
                        line={line}
                        label={line === "BUS" ? "Xe buýt" : undefined}
                      />
                      {isPractice ? (
                        <span className="rounded-full bg-[#ECFDF5] text-[#065F46] border border-[#BEF264] px-2 py-0.5 text-[11px] font-bold">
                          Gợi ý Tân thủ
                        </span>
                      ) : isTopMatch ? (
                        <span className="rounded-full bg-sun-soft text-amber-900 border border-amber-200/80 px-2 py-0.5 text-[11px] font-bold">
                          Khớp {order.matchScore}%
                        </span>
                      ) : null}
                    </div>
                    <strong className="shrink-0 font-display text-lg sm:text-xl font-extrabold tracking-tight text-brand tabular-nums">
                      +{formatVnd(order.rewardVnd)}
                    </strong>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold">
                    <span className="font-mono text-muted-foreground">{order.trackingCode}</span>
                    {point && !isPractice && (
                      <span className="text-brand">{distanceText(distance(order))}</span>
                    )}
                  </div>
                  {/* Boarding-pass style route stops */}
                  <div className="rounded-xl bg-background/80 border border-border/70 px-3.5 py-3 flex-1 space-y-1">
                    <div className="uw-stops text-[15px] font-semibold text-foreground">
                      <p className="truncate">
                        <span className="sr-only">Lấy tại </span>
                        <span className="font-mono text-xs text-muted-foreground mr-1.5">
                          {order.pickupLocker.code}
                        </span>
                        {order.pickupLocker.shortName}
                      </p>
                      <p className="truncate">
                        <span className="sr-only">Giao đến </span>
                        <span className="font-mono text-xs text-muted-foreground mr-1.5">
                          {order.dropoffLocker.code}
                        </span>
                        {order.dropoffLocker.shortName}
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground truncate pt-1 border-t border-dashed border-border">
                      {order.itemTitle}
                    </p>
                  </div>

                  {!isPractice && <TransitPulse order={order} compact />}
                  {/* Quick scan metadata pills */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                    <span className="rounded-full bg-secondary px-2.5 py-0.5 text-foreground">
                      {order.weightKg.toLocaleString("vi-VN")} kg
                    </span>
                    <span className="rounded-full bg-secondary px-2.5 py-0.5">
                      +{order.extraTimeMin} phút
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft text-brand px-2.5 py-0.5">
                      <Leaf className="h-3 w-3" />-{order.co2SavedKg} kg CO₂
                    </span>
                    <span className="rounded-full bg-secondary px-2.5 py-0.5">0đ COD</span>
                  </div>

                  <ActionButton
                    aria-label={
                      isPractice
                        ? undefined
                        : (reason ? "Xem điều kiện nhận " : "Xem & nhận đơn ") + order.trackingCode
                    }
                    data-tour={idx === 0 ? "student-accept-order-btn" : undefined}
                    onClick={() => {
                      if (isPractice && onPracticeAccept) {
                        onPracticeAccept();
                        return;
                      }
                      setDetailOrder(order);
                    }}
                    className={
                      reason
                        ? "w-full bg-white text-foreground border border-border shadow-none hover:bg-background"
                        : "w-full"
                    }
                  >
                    {isPractice
                      ? "Nhận chuyến luyện tập (+20.000đ)"
                      : reason
                        ? "Xem điều kiện nhận"
                        : "Xem & nhận đơn"}{" "}
                    <ArrowRight size={18} />
                  </ActionButton>
                </LiftCard>
              </div>
            );
          })}
        </StaggerList>
      )}

      {/* Mobile Filter Bottom Sheet */}
      <ResponsiveSheet
        open={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        title="Lọc bảng tin đơn hàng"
        subtitle="Chọn tuyến phù hợp với chuyến đi học sắp tới của bạn"
      >
        <div className="space-y-2">
          {filterOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setFilter(opt.id);
                select(null);
                setFilterSheetOpen(false);
              }}
              className={`w-full text-left px-4 py-3.5 rounded-xl border text-sm font-bold flex items-center justify-between ${
                filter === opt.id
                  ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                  : "border-slate-200 bg-white text-slate-700"
              }`}
            >
              <span>{opt.label}</span>
              {filter === opt.id && <CheckCircle2 className="h-4 w-4 text-brand" />}
            </button>
          ))}
        </div>
      </ResponsiveSheet>

      {/* Order Detail Bottom Sheet (< 768px) / Modal (>= 768px) */}
      <ResponsiveSheet
        open={Boolean(detailKey)}
        onClose={() => setDetailOrder(null)}
        title={`Chi tiết đơn · ${detailOrder?.trackingCode ?? ""}`}
        subtitle={detailOrder?.recommendedLine}
      >
        {!detailOrder && detailKey && (
          <p role="status">Đơn vừa rời bảng tin. Hãy kiểm tra mục Đang giao hoặc chọn đơn khác.</p>
        )}
        {detailOrder && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border bg-background p-3 text-sm">
              <p className="font-semibold">Điểm lấy · {detailOrder.pickupLocker.shortName}</p>
              <p className="mt-1 text-muted-foreground">{detailOrder.pickupLocker.address}</p>
              {point && (
                <p className="mt-1 text-brand">
                  {distanceText(distance(detailOrder))} · Khoảng cách thẳng
                </p>
              )}
              <a
                className="mt-1 inline-flex min-h-11 items-center font-semibold text-brand underline"
                target="_blank"
                rel="noopener noreferrer"
                href={
                  "https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=" +
                  detailOrder.pickupLocker.lat +
                  "," +
                  detailOrder.pickupLocker.lng
                }
              >
                Chỉ đường đi bộ đến điểm lấy
              </a>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between font-bold text-sm text-slate-900">
                <span>
                  {detailOrder.pickupLocker.code} · {detailOrder.pickupLocker.shortName}
                </span>
                <ArrowRight className="h-4 w-4 text-brand" />
                <span>
                  {detailOrder.dropoffLocker.code} · {detailOrder.dropoffLocker.shortName}
                </span>
              </div>
              <p className="text-slate-600 flex items-center gap-1.5">
                <Package className="h-3.5 w-3.5 text-muted-foreground" />
                <span>{detailOrder.itemTitle}</span>
              </p>
              <p className="text-emerald-700 font-semibold">{detailOrder.matchReason}</p>
              <p className="mt-2 text-sm text-muted-foreground">
                {[
                  detailOrder.matchScore != null && "Khớp " + detailOrder.matchScore + "%",
                  detailOrder.matchedRouteLabel,
                  detailOrder.priorityShiftBadge,
                  detailOrder.scheduleMatchLabel,
                  detailOrder.bundleMatchLabel,
                  detailOrder.isRelay && "Chặng " + (detailOrder.legNumber ?? 1) + "/2",
                  detailOrder.isReturn && "Hàng hoàn trả",
                  detailOrder.orderKind === "INTER_STORE_TRANSFER" && "Chuyển hàng giữa chi nhánh",
                  (detailOrder.multiDropBatchSize ?? 1) > 1 &&
                    detailOrder.multiDropBatchSize + " điểm trả",
                  "Giá trị " + formatVnd(detailOrder.declaredValueVnd),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-xs text-muted-foreground">Kích cỡ &amp; Trọng lượng</p>
                <p className="font-bold text-slate-900 mt-0.5">
                  {detailOrder.weightKg.toLocaleString("vi-VN")} kg · {detailOrder.sizeCm}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-xs text-muted-foreground">Khung giờ và CO₂</p>
                <p className="font-bold text-slate-900 mt-0.5 flex items-center gap-1">
                  {detailOrder.peakLevel === "PEAK" && (
                    <AlertTriangle className="h-3.5 w-3.5 text-orange-500" />
                  )}
                  {detailOrder.peakLevel === "PEAK" ? "Cao điểm" : "Thấp điểm"} ·{" "}
                  <span className="text-emerald-700 inline-flex items-center gap-0.5">
                    <Leaf className="h-3 w-3" />-{detailOrder.co2SavedKg}kg CO₂
                  </span>
                </p>
              </div>
            </div>

            {/* Hanoi Student Class-Time Estimator & Metro Pass Equivalent */}
            {(() => {
              const impact = estimateStudentCommuteImpact({
                transitMode: detailOrder.transitMode,
                stationCount: detailOrder.stationCount,
                extraTimeMin: detailOrder.extraTimeMin,
                rewardVnd: detailOrder.rewardVnd,
              });
              return (
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-foreground flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-brand" />
                      Ước tính thời gian kịp giờ lên lớp: ~{impact.totalEstimatedMin} phút
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-sun-soft border border-amber-200 px-2 py-0.5 font-bold text-amber-900">
                      <Ticket className="h-3 w-3" />
                      Bù {impact.metroPassSharePct}% vé tháng Metro HSSV
                    </span>
                  </div>
                  <p className="text-muted-foreground">
                    ~{impact.inVehicleMin} phút ngồi trên tàu/xe + ~{impact.lockerHandlingMin} phút
                    mở tủ 2 đầu. Gói hàng bỏ gọn trong ba lô, đeo phía trước ngực khi tàu đông theo
                    nội quy Hanoi Metro.
                  </p>
                </div>
              );
            })()}

            {/* 100% Transparent 3-Line Earnings Breakdown */}
            <div className="rounded-xl bg-brand-soft border border-emerald-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-bold text-foreground">Tiền công và chi phí</p>
                <Badge variant="metro2a">
                  {detailOrder.serviceTier === "DIRECT_EXPRESS"
                    ? SERVICE_TIER_METADATA.DIRECT_EXPRESS.shortLabel
                    : SERVICE_TIER_METADATA.SAVER_BATCH.shortLabel}
                </Badge>
              </div>
              <div className="space-y-1 text-xs bg-white/85 rounded-lg p-2.5 border border-emerald-200/70">
                {!detailOrder.isRelay && detailOrder.merchantFeeVnd != null && (
                  <>
                    <div className="flex justify-between text-muted-foreground">
                      <span>Tổng phí cửa hàng trả</span>
                      <span className="font-bold text-foreground">
                        {formatVnd(detailOrder.merchantFeeVnd)}
                      </span>
                    </div>
                    <div className="flex justify-between text-muted-foreground">
                      <span>Phí tủ hoặc quầy ký gửi</span>
                      <span className="font-semibold text-foreground">
                        {formatVnd(
                          detailOrder.lockerFeeVnd ?? detailOrder.pickupLocker.slotFeeVnd ?? 0,
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between text-muted-foreground">
                      <span>Phí bảo vệ &amp; nền tảng</span>
                      <span className="font-semibold text-foreground">
                        {formatVnd(
                          Math.max(
                            0,
                            detailOrder.merchantFeeVnd -
                              detailOrder.rewardVnd -
                              (detailOrder.lockerFeeVnd ??
                                detailOrder.pickupLocker.slotFeeVnd ??
                                0),
                          ),
                        )}
                      </span>
                    </div>
                  </>
                )}
                <div className="flex justify-between border-t border-emerald-200 pt-1.5 text-sm font-extrabold text-brand">
                  <span>{detailOrder.isRelay ? "Tiền công chặng này" : "Tiền công của bạn"}</span>
                  <span>+{formatVnd(detailOrder.rewardVnd)}</span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Điểm lấy: <b>{getProviderMeta(detailOrder.pickupLocker.provider).name}</b> · Điểm
                trả: <b>{getProviderMeta(detailOrder.dropoffLocker.provider).name}</b>
              </p>
            </div>

            <TransitPulse key={detailOrder.id} order={detailOrder} />
            <div className="sticky -bottom-4 z-10 -mx-1 space-y-2 border-t bg-white px-1 py-3 sm:-bottom-6">
              {acceptError && (
                <p role="alert" className="text-sm text-red-700">
                  {acceptError}
                </p>
              )}
              {unavailableReason(detailOrder) && (
                <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                  {unavailableReason(detailOrder)}
                </p>
              )}
              <Button
                type="button"
                disabled={busyKey !== null || !!unavailableReason(detailOrder)}
                onClick={() => void handleAccept(detailOrder)}
                className="w-full min-h-[48px] text-sm font-extrabold rounded-xl"
              >
                <CheckCircle2 className="h-4 w-4" />
                {busyKey ? "Đang nhận…" : "Nhận đơn · +" + formatVnd(detailOrder.rewardVnd)}
              </Button>
            </div>
            <Button
              variant="ghost"
              className="w-full"
              disabled={!!busyKey}
              onClick={() => handleDismiss(detailOrder)}
            >
              <EyeOff size={17} /> Bỏ qua đơn này
            </Button>
          </div>
        )}
      </ResponsiveSheet>
    </div>
  );
}
