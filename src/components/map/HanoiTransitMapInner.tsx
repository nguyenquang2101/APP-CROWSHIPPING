"use client";

import React, { useEffect, useMemo, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapContainer, TileLayer, Polyline, Marker, Popup, useMap } from "react-leaflet";
import Link from "next/link";
import { getProviderMeta, getIntegrationModeMeta } from "@/lib/lockers/types";

export interface MapLocker {
  id: string;
  code: string;
  name: string;
  shortName: string;
  type: string; // METRO_2A | METRO_3 | BUS_HUB
  lineCode: string;
  stationOrder: number | null;
  areaName: string;
  address: string;
  district: string;
  nearbyUniversities: string;
  busLines: string;
  operatingHours: string;
  peakHeadwayMin: number;
  offPeakHeadwayMin: number;
  lat: number;
  lng: number;
  totalSlots: number;
  availableSlots: number;
  smallSlotsAvail: number;
  mediumSlotsAvail: number;
  status: string; // ACTIVE | MAINTENANCE | UPCOMING
  provider?: string;
  integrationMode?: string;
  slotFeeVnd?: number;
  providerInstructions?: string;
  landmarkPhotoUrl?: string;
  walkingHint?: string;
}

interface HanoiTransitMapInnerProps {
  lockers: MapLocker[];
  filterType?: "ALL" | "METRO_2A" | "METRO_3" | "BUS_HUB";
  selectedLockerCode?: string | null;
  highlightPair?: { fromId: string; toId: string; label?: string } | null;
  heightClass?: string;
  onSelectLocker?: (locker: MapLocker) => void;
}

function createMarkerIcon(locker: MapLocker, isSelected: boolean): L.DivIcon {
  const size = isSelected ? 34 : 26;

  if (locker.status === "UPCOMING") {
    return L.divIcon({
      className: "uniway-marker",
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      html: `<div style="
        width:24px;height:24px;border-radius:9999px;
        background:#f1f5f9;border:2px dashed #64748b;color:#475569;
        font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;
        box-shadow:0 1px 4px rgba(0,0,0,0.2);
      ">${locker.code}</div>`,
    });
  }

  let bg = "#047857";
  let radius = "9999px";
  let label = locker.code;

  if (locker.type === "METRO_3") {
    bg = "#1D4ED8";
  } else if (locker.type === "BUS_HUB") {
    bg = "#C2410C";
    radius = "7px";
    label = "B";
  }

  const ring = isSelected
    ? "0 0 0 4px rgba(16,185,129,0.35), 0 4px 10px rgba(0,0,0,0.3)"
    : "0 2px 6px rgba(0,0,0,0.28)";

  return L.divIcon({
    className: "uniway-marker",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="
      width:${size}px;height:${size}px;border-radius:${radius};
      background:${bg};border:2.5px solid #ffffff;color:#ffffff;
      font-size:${isSelected ? 10 : 9}px;font-weight:800;
      display:flex;align-items:center;justify-content:center;
      box-shadow:${ring};transition:transform 0.15s;
    ">${label}</div>`,
  });
}

function FlyToSelected({ locker }: { locker: MapLocker | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (locker) {
      map.flyTo([locker.lat, locker.lng], 14, {
        animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        duration: 0.7,
      });
    }
  }, [locker, map]);
  return null;
}

export default function HanoiTransitMapInner({
  lockers,
  filterType = "ALL",
  selectedLockerCode,
  highlightPair,
  heightClass = "h-[520px]",
  onSelectLocker,
}: HanoiTransitMapInnerProps) {
  const [legendOpen, setLegendOpen] = useState(false);
  const metro2aLine = useMemo(
    () =>
      lockers
        .filter((l) => l.type === "METRO_2A")
        .sort((a, b) => (a.stationOrder ?? 0) - (b.stationOrder ?? 0))
        .map((l) => [l.lat, l.lng] as [number, number]),
    [lockers],
  );

  const metro3ActiveLine = useMemo(
    () =>
      lockers
        .filter((l) => l.type === "METRO_3" && l.status === "ACTIVE")
        .sort((a, b) => (a.stationOrder ?? 0) - (b.stationOrder ?? 0))
        .map((l) => [l.lat, l.lng] as [number, number]),
    [lockers],
  );

  const metro3UpcomingLine = useMemo(() => {
    const s8 = lockers.find((l) => l.code === "S8");
    const upcoming = lockers
      .filter((l) => l.type === "METRO_3" && l.status === "UPCOMING")
      .sort((a, b) => (a.stationOrder ?? 0) - (b.stationOrder ?? 0));
    const pts = s8 ? [s8, ...upcoming] : upcoming;
    return pts.map((l) => [l.lat, l.lng] as [number, number]);
  }, [lockers]);

  const visibleLockers = useMemo(() => {
    if (filterType === "ALL") return lockers;
    return lockers.filter((l) => l.type === filterType);
  }, [lockers, filterType]);

  const selectedLocker = useMemo(
    () => lockers.find((l) => l.code === selectedLockerCode),
    [lockers, selectedLockerCode],
  );

  const highlightCoords = useMemo(() => {
    if (!highlightPair) return null;
    const from = lockers.find((l) => l.id === highlightPair.fromId);
    const to = lockers.find((l) => l.id === highlightPair.toId);
    if (!from || !to) return null;
    return [[from.lat, from.lng] as [number, number], [to.lat, to.lng] as [number, number]];
  }, [highlightPair, lockers]);

  return (
    <div
      className={`relative isolate w-full ${heightClass} rounded-2xl overflow-hidden border border-slate-200 shadow-sm`}
    >
      <MapContainer
        fadeAnimation={!window.matchMedia("(prefers-reduced-motion: reduce)").matches}
        zoomAnimation={!window.matchMedia("(prefers-reduced-motion: reduce)").matches}
        center={selectedLocker ? [selectedLocker.lat, selectedLocker.lng] : [21.007, 105.798]}
        zoom={selectedLocker ? 14 : 12}
        scrollWheelZoom={true}
        className="h-full w-full z-0"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <FlyToSelected locker={selectedLocker} />

        {(filterType === "ALL" || filterType === "METRO_2A") && metro2aLine.length > 1 && (
          <Polyline
            positions={metro2aLine}
            pathOptions={{ color: "#047857", weight: 5, opacity: 0.9 }}
          />
        )}

        {(filterType === "ALL" || filterType === "METRO_3") && metro3ActiveLine.length > 1 && (
          <Polyline
            positions={metro3ActiveLine}
            pathOptions={{ color: "#1D4ED8", weight: 5, opacity: 0.9 }}
          />
        )}

        {(filterType === "ALL" || filterType === "METRO_3") && metro3UpcomingLine.length > 1 && (
          <Polyline
            positions={metro3UpcomingLine}
            pathOptions={{ color: "#64748B", weight: 3.5, opacity: 0.75, dashArray: "6, 8" }}
          />
        )}

        {highlightCoords && (
          <Polyline
            positions={highlightCoords}
            pathOptions={{ color: "#E11D48", weight: 4, opacity: 0.9, dashArray: "8, 6" }}
          />
        )}

        {visibleLockers.map((locker) => {
          const isSelected = locker.code === selectedLockerCode;
          const providerMeta = getProviderMeta(locker.provider);
          const modeMeta = getIntegrationModeMeta(locker.integrationMode);
          return (
            <Marker
              key={locker.id}
              position={[locker.lat, locker.lng]}
              icon={createMarkerIcon(locker, isSelected)}
              eventHandlers={{
                click: () => onSelectLocker?.(locker),
              }}
            >
              <Popup
                minWidth={260}
                maxWidth={305}
                autoPanPaddingTopLeft={[20, 72]}
                autoPanPaddingBottomRight={[20, 24]}
              >
                <div className="space-y-2 py-0.5 text-foreground">
                  <div>
                    <div className="flex flex-wrap items-center gap-1 mb-1">
                      <span
                        className="inline-block text-xs font-semibold px-2 py-0.5 rounded-full text-white"
                        style={{
                          background:
                            locker.status === "UPCOMING"
                              ? "#64748b"
                              : locker.type === "METRO_2A"
                                ? "#047857"
                                : locker.type === "METRO_3"
                                  ? "#1D4ED8"
                                  : "#C2410C",
                        }}
                      >
                        {locker.status === "UPCOMING"
                          ? "Sắp mở rộng (Đoạn ngầm)"
                          : locker.type === "METRO_2A"
                            ? `Metro 2A · ${locker.code}`
                            : locker.type === "METRO_3"
                              ? `Metro 3 · ${locker.code}`
                              : `Trạm buýt · ${locker.areaName}`}
                      </span>
                      {locker.status === "ACTIVE" && (
                        <span
                          className={`inline-block text-xs font-bold px-2 py-0.5 rounded-full ${providerMeta.badgeClass}`}
                        >
                          {providerMeta.shortBadge}
                        </span>
                      )}
                    </div>
                    <h4 className="font-semibold text-sm leading-snug text-foreground">
                      {locker.name}
                    </h4>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    {locker.address} ({locker.district})
                  </p>

                  {locker.status === "ACTIVE" ? (
                    <div className="rounded-lg bg-brand-soft border border-emerald-200 p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-xs font-semibold text-brand">
                        <span>
                          {locker.integrationMode === "PUDO_COUNTER"
                            ? "Quầy ký gửi đối tác"
                            : "Ngăn tủ đang trống"}
                        </span>
                        <span>
                          {locker.availableSlots} / {locker.totalSlots} ngăn
                        </span>
                      </div>
                      <p className="text-xs text-brand">
                        {modeMeta.shortLabel} · Phí:{" "}
                        <b>
                          {(locker.slotFeeVnd ?? providerMeta.defaultSlotFeeVnd) > 0
                            ? `${(locker.slotFeeVnd ?? providerMeta.defaultSlotFeeVnd).toLocaleString("vi-VN")}đ/lượt`
                            : "Miễn phí"}
                        </b>
                      </p>
                      {(locker.walkingHint ||
                        locker.providerInstructions ||
                        providerMeta.defaultInstructions) && (
                        <div className="space-y-1">
                          {locker.walkingHint && (
                            <p className="text-xs font-medium text-foreground bg-white rounded px-2 py-1 border border-emerald-200">
                              📍 <b>Lối vào tủ:</b> {locker.walkingHint}
                            </p>
                          )}
                          <p className="text-xs text-slate-700 bg-white/80 rounded px-2 py-1 border border-emerald-200/70 whitespace-pre-line leading-snug">
                            {locker.providerInstructions || providerMeta.defaultInstructions}
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg bg-slate-100 border border-border p-2.5 text-xs text-muted-foreground">
                      Ga ngầm chưa khai thác thương mại — dự kiến mở điểm giao nhận ở giai đoạn 2.
                    </div>
                  )}

                  <div className="text-xs space-y-1 text-muted-foreground">
                    <p>
                      <b className="text-foreground">Khu vực:</b> {locker.areaName} (
                      {locker.nearbyUniversities})
                    </p>
                    <p>
                      <b className="text-foreground">Tuyến buýt qua trạm:</b> {locker.busLines}
                    </p>
                    <p>
                      <b className="text-foreground">Giờ chạy:</b> {locker.operatingHours} (Cao điểm{" "}
                      {locker.peakHeadwayMin}p · Thấp điểm 10–15p)
                    </p>
                  </div>

                  {locker.status === "ACTIVE" && (
                    <div className="pt-1 flex gap-2">
                      <Link
                        href={
                          locker.integrationMode === "PUDO_COUNTER"
                            ? `/pudo`
                            : `/kiosk?locker=${locker.code}`
                        }
                        className="flex-1 text-center rounded-lg bg-brand hover:bg-brand-hover !text-white text-xs font-semibold py-2 px-3 transition-transform"
                      >
                        {locker.integrationMode === "PUDO_COUNTER"
                          ? "Trang điểm ký gửi →"
                          : "Thử mở tủ này →"}
                      </Link>
                    </div>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      <div className="absolute bottom-5 left-3 z-[400] max-w-[calc(100%-24px)] rounded-xl border border-border bg-white/95 px-3 text-xs backdrop-blur">
        <button
          type="button"
          className="flex w-full items-center justify-between gap-3 font-semibold text-brand sm:hidden"
          aria-expanded={legendOpen}
          onClick={() => setLegendOpen(!legendOpen)}
        >
          Chú giải <span aria-hidden>{legendOpen ? "−" : "+"}</span>
        </button>
        <div className={(legendOpen ? "block" : "hidden") + " space-y-1 py-2 sm:block"}>
          <div className="flex items-center gap-2">
            <span className="h-2 w-5 rounded-full bg-brand inline-block" />
            <span className="font-medium text-foreground">Metro 2A (12 ga C01–C12)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2 w-5 rounded-full bg-[#1D4ED8] inline-block" />
            <span className="font-medium text-foreground">Metro 3 trên cao (8 ga S1–S8)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-0.5 w-5 border-t-2 border-dashed border-slate-500 inline-block" />
            <span className="text-muted-foreground">Metro 3 ngầm (S9–S12 sắp mở rộng)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 rounded bg-[#C2410C] inline-block" />
            <span className="font-medium text-foreground">Trạm xe buýt (Tủ gửi đồ tự động)</span>
          </div>
        </div>
      </div>
    </div>
  );
}
