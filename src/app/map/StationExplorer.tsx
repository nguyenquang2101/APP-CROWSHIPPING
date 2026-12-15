"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import Link from "next/link";
import { HanoiTransitMap, type MapLocker } from "@/components/map/HanoiTransitMap";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { FadeIn, SPRING_SNAPPY } from "@/components/motion/MotionPrimitives";
import { motion, useReducedMotion } from "framer-motion";
import { TRANSIT_SCHEDULE } from "@/lib/hanoi-constants";
import { getProviderMeta, getIntegrationModeMeta } from "@/lib/lockers/types";
import { Search, TrainFront, Bus, Box, Clock, MapPin } from "lucide-react";

export default function StationExplorer() {
  const reduce = useReducedMotion();
  const [lockers, setLockers] = useState<MapLocker[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<"ALL" | "METRO_2A" | "METRO_3" | "BUS_HUB">("ALL");
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<MapLocker | null>(null);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/lockers", { cache: "no-store", signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!ctrl.signal.aborted && d?.lockers) setLockers(d.lockers);
      })
      .catch(() => {})
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, []);

  const filteredList = useMemo(() => {
    return lockers.filter((l) => {
      if (filterType !== "ALL" && l.type !== filterType) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          l.name.toLowerCase().includes(q) ||
          l.code.toLowerCase().includes(q) ||
          l.areaName.toLowerCase().includes(q) ||
          l.nearbyUniversities.toLowerCase().includes(q) ||
          l.busLines.toLowerCase().includes(q) ||
          l.district.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [lockers, filterType, search]);

  const activeLockers = lockers.filter((l) => l.status === "ACTIVE");
  const totalSlots = activeLockers.reduce((s, l) => s + l.totalSlots, 0);
  const availSlots = activeLockers.reduce((s, l) => s + l.availableSlots, 0);

  return (
    <div className="min-h-screen bg-background pb-14">
      <main className="mx-auto max-w-7xl px-4 sm:px-6 pt-6 space-y-6">
        {/* Clean Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-foreground">Điểm gửi nhận ở Hà Nội</h1>
            <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-brand" strokeWidth={1.85} />
                Giờ tàu và xe · {TRANSIT_SCHEDULE.operatingHours}
              </span>
              <span className="hidden sm:inline">·</span>
              <span className="font-semibold text-brand">
                {availSlots}/{totalSlots} ngăn đang trống tại {activeLockers.length} trạm
              </span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button asChild variant="outline">
              <Link href="/kiosk">
                <Box className="h-4 w-4 text-brand" strokeWidth={1.85} />
                <span>Thử mở tủ</span>
              </Link>
            </Button>
            <Button asChild>
              <Link href="/student">Tìm đơn tiện đường</Link>
            </Button>
          </div>
        </div>

        {/* Semantic Filter Pills with smooth shared indicator */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-white/90 p-1.5 w-fit shadow-card">
          {[
            {
              id: "ALL",
              label: `Tất cả (${lockers.length})`,
              activeCls: "bg-foreground text-white",
            },
            {
              id: "METRO_2A",
              label: "Metro 2A",
              activeCls: "bg-brand text-white",
            },
            {
              id: "METRO_3",
              label: "Metro 3",
              activeCls: "bg-metro3 text-white",
            },
            {
              id: "BUS_HUB",
              label: "Xe buýt",
              activeCls: "bg-bushub text-white",
            },
          ].map((tab) => {
            const active = filterType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedCode(null);
                  setFilterType(tab.id as typeof filterType);
                }}
                className={`relative isolate px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold ${
                  active
                    ? "text-white"
                    : "text-muted-foreground hover:text-foreground hover:bg-background"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={reduce ? undefined : "map-filter-pill"}
                    transition={SPRING_SNAPPY}
                    className={`absolute inset-0 -z-10 rounded-xl shadow-sm ${tab.activeCls}`}
                  />
                )}
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Map + Clean Station List */}
        <FadeIn className="grid lg:grid-cols-3 gap-6">
          <div className="relative isolate min-w-0 lg:col-span-2">
            {loading ? (
              <div className="h-[330px] lg:h-[560px] rounded-xl border border-border bg-slate-100 animate-pulse" />
            ) : (
              <HanoiTransitMap
                lockers={lockers}
                filterType={filterType}
                selectedLockerCode={selectedCode}
                heightClass="h-[330px] lg:h-[560px]"
                onSelectLocker={(l) => setSelectedCode(l.code)}
              />
            )}
          </div>

          <Card className="flex min-w-0 flex-col h-[520px] lg:h-[560px]">
            <CardHeader className="pb-3 space-y-3">
              <CardTitle className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Box className="h-5 w-5 text-brand" strokeWidth={1.85} />
                  <span>Danh sách điểm tủ</span>
                </span>
                <Badge variant="outline">{filteredList.length} trạm</Badge>
              </CardTitle>
              <div className="relative">
                <Search
                  className="h-4 w-4 text-muted-foreground absolute left-3 top-3"
                  strokeWidth={1.85}
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="Tìm điểm gửi nhận"
                  placeholder="Tìm ga, trường, tuyến buýt"
                  className="w-full h-10 rounded-xl border border-border bg-background pl-9 pr-3 text-sm text-foreground focus:bg-white focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </CardHeader>

            <CardContent className="flex-1 overflow-y-auto space-y-2.5 pr-4">
              {filteredList.length === 0 ? (
                <EmptyState
                  icon={MapPin}
                  title="Không tìm thấy trạm tủ phù hợp"
                  description="Thử xóa từ khóa hoặc chuyển sang bộ lọc Tất cả để xem mọi trạm ở Hà Nội."
                  actionLabel="Xem tất cả trạm"
                  onAction={() => {
                    setSearch("");
                    setFilterType("ALL");
                  }}
                  className="border-none px-2 py-8"
                />
              ) : (
                filteredList.map((l) => {
                  const isSelected = selectedCode === l.code;
                  const pMeta = getProviderMeta(l.provider);
                  const mMeta = getIntegrationModeMeta(l.integrationMode);
                  const fee = l.slotFeeVnd ?? pMeta.defaultSlotFeeVnd;
                  return (
                    <button
                      type="button"
                      key={l.id}
                      onClick={() => {
                        setSelectedCode(l.code);
                        setDetail(l);
                      }}
                      className={`w-full text-left rounded-xl border p-3.5 ${
                        isSelected
                          ? "border-brand bg-brand-soft/65 shadow-sm"
                          : "border-border bg-white hover:border-brand/35 hover:bg-background/60"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge
                              variant={
                                l.status === "UPCOMING"
                                  ? "secondary"
                                  : l.type === "METRO_2A"
                                    ? "metro2a"
                                    : l.type === "METRO_3"
                                      ? "metro3"
                                      : "bus"
                              }
                            >
                              {l.type === "BUS_HUB" ? (
                                <Bus className="h-3.5 w-3.5" strokeWidth={1.85} />
                              ) : (
                                <TrainFront className="h-3.5 w-3.5" strokeWidth={1.85} />
                              )}
                              {l.code}
                            </Badge>
                            <span className="text-sm font-semibold text-foreground truncate">
                              {l.shortName}
                            </span>
                          </div>
                          {l.status === "ACTIVE" && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <span
                                className={`px-2 py-0.5 rounded-full text-xs font-bold ${pMeta.badgeClass}`}
                              >
                                {pMeta.shortBadge}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-xs font-semibold ${mMeta.badgeClass}`}
                              >
                                {mMeta.shortLabel}
                              </span>
                              <span className="text-xs font-medium text-muted-foreground">
                                {fee > 0 ? `${fee.toLocaleString("vi-VN")}đ` : "0đ"}
                              </span>
                            </div>
                          )}
                          <p className="text-xs text-muted-foreground line-clamp-1">
                            Gần: {l.nearbyUniversities}
                          </p>
                          <p className="text-xs text-muted-foreground flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
                            <span className="truncate">
                              {l.areaName} · Buýt {l.busLines}
                            </span>
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          {l.status === "ACTIVE" ? (
                            <>
                              <span className="inline-block text-xs font-semibold text-brand bg-brand-soft border border-emerald-200 rounded-md px-2 py-0.5">
                                {l.availableSlots}/{l.totalSlots}
                              </span>
                              <p className="text-xs text-muted-foreground mt-0.5">ngăn trống</p>
                            </>
                          ) : (
                            <span className="text-xs font-medium text-muted-foreground">
                              Sắp mở rộng
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </CardContent>
          </Card>
        </FadeIn>
        <ResponsiveSheet
          open={!!detail}
          onClose={() => setDetail(null)}
          title={detail?.name ?? "Điểm gửi nhận"}
          subtitle={detail?.address}
        >
          {detail && (
            <div className="space-y-4 text-sm leading-relaxed">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="metro2a">{getProviderMeta(detail.provider).name}</Badge>
                <span>
                  {(
                    detail.slotFeeVnd ?? getProviderMeta(detail.provider).defaultSlotFeeVnd
                  ).toLocaleString("vi-VN")}
                  đ/lượt
                </span>
              </div>
              {detail.landmarkPhotoUrl && (
                <img
                  alt={"Lối đến " + detail.shortName}
                  src={detail.landmarkPhotoUrl}
                  className="w-full rounded-xl border"
                />
              )}
              <p>{detail.walkingHint || detail.areaName}</p>
              {detail.status === "ACTIVE" ? (
                <>
                  <p className="font-semibold">
                    {detail.availableSlots}/{detail.totalSlots}{" "}
                    {detail.integrationMode === "PUDO_COUNTER" ? "chỗ trống" : "ngăn trống"}
                  </p>
                  <p>
                    {detail.providerInstructions ||
                      getProviderMeta(detail.provider).defaultInstructions}
                  </p>
                  {detail.integrationMode !== "PUDO_COUNTER" && (
                    <Button asChild size="lg">
                      <Link href={"/kiosk?locker=" + encodeURIComponent(detail.code)}>
                        Thử mở tủ tại đây
                      </Link>
                    </Button>
                  )}
                </>
              ) : (
                <p>Điểm này chưa hoạt động.</p>
              )}
            </div>
          )}
        </ResponsiveSheet>
      </main>
    </div>
  );
}
