"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import {
  LocateFixed,
  Map as MapIcon,
  MapPin,
  List,
  RefreshCw,
  Search,
  X,
  ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MapLocker } from "@/components/map/HanoiTransitMap";
import { formatVnd } from "@/lib/utils";
import type { PickupOrigin } from "./usePickupOrigin";
import type { StudentOrderItem } from "./types";

const PickupMap = dynamic(() => import("./PickupMap"), {
  ssr: false,
  loading: () => (
    <div
      role="status"
      className="grid h-[252px] place-items-center bg-secondary text-sm sm:h-[322px]"
    >
      Đang tải bản đồ…
    </div>
  ),
});

export function distanceText(meters: number) {
  return meters < 1
    ? "Tại điểm xuất phát"
    : meters < 1000
      ? Math.round(meters) + " m"
      : (meters / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 1 }) + " km";
}

export function PickupFinder({
  origin,
  lockers,
  orders,
  selectedId,
  select,
  query,
  search,
  onRefresh,
  onOpen,
  distance,
  eligible,
  toggleEligible,
  sort,
  setSort,
}: {
  origin: PickupOrigin;
  lockers: MapLocker[];
  orders: StudentOrderItem[];
  selectedId: string | null;
  select: (id: string | null) => void;
  query: string;
  search: (q: string) => void;
  onRefresh: () => Promise<void>;
  onOpen: (order: StudentOrderItem) => void;
  distance: (order: StudentOrderItem) => number;
  eligible: boolean;
  toggleEligible: () => void;
  sort: string;
  setSort: (s: string) => void;
}) {
  const [mapOpen, setMapOpen] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const { point, locating, error } = origin;
  const groups = new Map<string, { locker: MapLocker; best: number; count: number }>();
  for (const order of orders) {
    const group = groups.get(order.pickupLockerId);
    groups.set(order.pickupLockerId, {
      locker: order.pickupLocker,
      count: (group?.count ?? 0) + 1,
      best: Math.max(group?.best ?? 0, order.rewardVnd),
    });
  }
  const selected = orders.filter((o) => o.pickupLockerId === selectedId);
  const first = selected.length
    ? selected.reduce((best, order) => (order.rewardVnd > best.rewardVnd ? order : best))
    : selectedId
      ? undefined
      : orders[0];
  return (
    <section aria-label="Tìm đơn quanh điểm xuất phát" className="uw-card overflow-hidden bg-white">
      <div className="flex flex-wrap items-center gap-2 p-3">
        <label className="relative min-w-0 flex-1">
          <MapPin className="pointer-events-none absolute left-3 top-3.5 text-brand" size={17} />
          <select
            className="h-11 w-full min-w-0 truncate rounded-xl border bg-background pl-9 pr-3 text-sm font-semibold"
            aria-label="Điểm xuất phát"
            value={point?.lockerId ?? (point ? "gps" : "")}
            onChange={(e) => {
              origin.select(lockers.find((l) => l.id === e.target.value));
              select(null);
            }}
          >
            <option value="">Toàn Hà Nội</option>
            {point && !point.lockerId && <option value="gps">{point.name}</option>}
            {lockers.map((l) => (
              <option value={l.id} key={l.id}>
                {l.code} · {l.shortName}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="outline"
          size="icon"
          aria-label="Lấy vị trí hiện tại"
          title="Lấy vị trí hiện tại"
          disabled={locating}
          onClick={() => {
            select(null);
            origin.locate();
          }}
        >
          <LocateFixed size={19} className="text-brand" />
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label="Làm mới đơn"
          title="Làm mới đơn"
          disabled={refreshing}
          onClick={async () => {
            setRefreshing(true);
            try {
              await onRefresh();
            } finally {
              setRefreshing(false);
            }
          }}
        >
          <RefreshCw size={18} className={refreshing ? "animate-spin" : ""} />
        </Button>
        <Button
          className="hidden sm:inline-flex"
          variant="ghost"
          size="sm"
          onClick={() => setMapOpen(!mapOpen)}
        >
          {mapOpen ? <List size={17} /> : <MapIcon size={17} />}
          {mapOpen ? "Thu bản đồ" : "Mở bản đồ"}
        </Button>
      </div>
      {(locating || error) && (
        <p role="status" className="px-4 pb-3 text-sm text-amber-900">
          {locating ? "Đang xác định điểm xuất phát…" : error}
        </p>
      )}
      {point && (
        <div className="flex flex-wrap items-center justify-between gap-1 px-3 pb-3 text-xs">
          <span className="font-semibold text-muted-foreground">Bán kính lấy hàng</span>
          <div className="flex gap-1">
            {[1000, 3000, 5000, 10000].map((r) => (
              <Button
                key={r}
                size="sm"
                className="px-2"
                aria-pressed={origin.radius === r}
                variant={origin.radius === r ? "default" : "secondary"}
                onClick={() => {
                  origin.setRadius(r);
                  select(null);
                }}
              >
                {r / 1000} km
              </Button>
            ))}
          </div>
        </div>
      )}
      {mapOpen && (
        <PickupMap
          point={point}
          radius={origin.radius}
          lockers={lockers}
          groups={Array.from(groups.values())}
          selectedId={selectedId}
          onSelect={(id) => select(id === selectedId ? null : id)}
        />
      )}
      <div className="space-y-3 p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2 text-sm">
          <strong role="status">
            {selectedId ? selected.length : orders.length} đơn ·{" "}
            {selectedId ? Number(selected.length > 0) : groups.size} điểm lấy
          </strong>
          <Button
            variant="ghost"
            className="px-2 sm:hidden"
            size="sm"
            onClick={() => setMapOpen(!mapOpen)}
          >
            {mapOpen ? <List size={16} /> : <MapIcon size={16} />}
            {mapOpen ? "Thu bản đồ" : "Mở bản đồ"}
          </Button>
          {mapOpen && (
            <span className="hidden text-xs text-muted-foreground sm:block">
              Chọn cụm để phóng to · Ghim hiển thị giá cao nhất tại trạm
            </span>
          )}
        </div>
        {mapOpen && first && (
          <div className="rounded-xl border border-emerald-200 bg-brand-soft p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-brand-hover">
                  {first.trackingCode} · {first.weightKg.toLocaleString("vi-VN")} kg
                  {point && " · " + distanceText(distance(first))}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm font-bold">
                  {first.pickupLocker.shortName}
                  <ArrowRight size={15} className="text-brand" />
                  {first.dropoffLocker.shortName}
                </p>
              </div>
              <Button
                size="sm"
                className="shrink-0 flex-col gap-0.5 px-3 py-2"
                onClick={() => onOpen(first)}
              >
                <span className="text-sm">+{formatVnd(first.rewardVnd)}</span>Xem đơn
              </Button>
            </div>
            {selected.length > 1 && (
              <p className="pt-1 text-xs">
                Còn {selected.length - 1} đơn ở điểm này trong danh sách.
              </p>
            )}
          </div>
        )}
        {selectedId && (
          <Button size="sm" variant="secondary" onClick={() => select(null)}>
            <X size={15} />
            Bỏ lọc điểm lấy {lockers.find((l) => l.id === selectedId)?.shortName}
          </Button>
        )}
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (orders.length === 1) onOpen(orders[0]);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <label className="relative w-full sm:min-w-48 sm:flex-1">
            <Search className="absolute left-3 top-3.5 text-muted-foreground" size={17} />
            <input
              className="h-11 w-full rounded-xl border bg-background pl-9 pr-3 text-sm"
              type="search"
              aria-label="Tìm mã đơn, điểm lấy hoặc điểm trả"
              placeholder="Mã đơn, điểm lấy hoặc điểm trả"
              value={query}
              maxLength={90}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <select
            className="h-11 min-w-0 flex-1 rounded-xl border bg-white px-2 text-sm font-semibold sm:flex-none"
            aria-label="Sắp xếp đơn"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="auto">{point ? "Gần nhất" : "Hợp tuyến nhất"}</option>
            {point && <option value="match">Hợp tuyến nhất</option>}
            <option value="reward">Tiền công cao</option>
            <option value="time">Ít vòng đường</option>
          </select>
          <Button
            variant={eligible ? "default" : "outline"}
            size="sm"
            className="h-11"
            aria-pressed={eligible}
            type="button"
            onClick={toggleEligible}
          >
            Có thể nhận
          </Button>
        </form>
      </div>
    </section>
  );
}
