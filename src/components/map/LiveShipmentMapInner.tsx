"use client";

import React, { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  MapContainer,
  TileLayer,
  Polyline,
  Marker,
  Popup,
  CircleMarker,
  useMap,
} from "react-leaflet";
import type { LivePickupState, RouteStationStop } from "@/lib/tracking";
import { formatDurationShort } from "@/lib/tracking";
import { formatTimeAgoVi } from "@/lib/gps";

export interface LiveMapLockerNode {
  id: string;
  code: string;
  name: string;
  shortName: string;
  type: string;
  lineCode: string;
  stationOrder: number | null;
  lat: number;
  lng: number;
  status: string;
}

export interface LiveLocationPingPoint {
  lat: number;
  lng: number;
  recordedAt: string;
}

export interface LiveMapOrderSnapshot {
  id: string;
  trackingCode: string;
  itemTitle: string;
  status: string;
  pickupState: LivePickupState;
  lineBucket: "METRO_2A" | "METRO_3" | "BUS";
  currentLat: number;
  currentLng: number;
  currentLocationLabel: string;
  estimatedArrivalAt: string | null;
  lastEventAt: string;
  lastGpsAt?: string | null;
  gpsActive?: boolean;
  locationPings?: LiveLocationPingPoint[];
  dwellMinutes: number | null;
  customerPickedUpAt: string | null;
  pickedUpBy: string | null;
  dropoffSlotCode: string | null;
  stationRoute: RouteStationStop[];
  pickupLocker: { shortName: string; code: string; lat: number; lng: number };
  dropoffLocker: { shortName: string; code: string; lat: number; lng: number };
}

interface LiveShipmentMapInnerProps {
  lockers: LiveMapLockerNode[];
  selectedOrder: LiveMapOrderSnapshot | null;
  heightClass?: string;
  hideLiveStudentMarker?: boolean;
}

function formatClock(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createPulsingParcelIcon(state: LivePickupState): L.DivIcon {
  const palette: Record<LivePickupState, { main: string; ring: string; label: string }> = {
    IN_TRANSIT: { main: "#047857", ring: "rgba(4,120,87,0.42)", label: "●" },
    WAITING_PICKUP: { main: "#B45309", ring: "rgba(180,83,9,0.4)", label: "⏳" },
    OVERDUE_PICKUP: { main: "#B91C1C", ring: "rgba(185,28,28,0.45)", label: "!" },
    COLLECTED: { main: "#047857", ring: "rgba(4,120,87,0.35)", label: "✓" },
    OTHER: { main: "#475569", ring: "rgba(71,85,105,0.35)", label: "•" },
  };
  const p = palette[state];

  return L.divIcon({
    className: "uniway-live-parcel-marker",
    iconSize: [38, 38],
    iconAnchor: [19, 19],
    html: `<div style="position:relative;width:38px;height:38px;display:flex;align-items:center;justify-content:center;">
      <span class="animate-ping" style="position:absolute;inset:2px;border-radius:9999px;background:${p.ring};"></span>
      <span style="position:relative;width:24px;height:24px;border-radius:9999px;background:${p.main};border:3px solid #ffffff;color:#ffffff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(15,23,42,0.3);">
        ${p.label}
      </span>
    </div>`,
  });
}

function createTerminalIcon(label: string, bg: string): L.DivIcon {
  return L.divIcon({
    className: "uniway-terminal-marker",
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    html: `<div style="width:30px;height:30px;border-radius:9999px;background:${bg};border:2.5px solid #ffffff;color:#ffffff;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(15,23,42,0.28);">${label}</div>`,
  });
}

/**
 * Smoothly updates the live marker position using marker.setLatLng() in-place
 * without destroying/re-creating the marker or jarring the map viewport.
 */
function SmoothLiveMarker({ order, hidden }: { order: LiveMapOrderSnapshot; hidden: boolean }) {
  const map = useMap();
  const markerRef = useRef<L.Marker | null>(null);
  const lastStateRef = useRef<LivePickupState>(order.pickupState);

  const tooltipHtml = useMemo(() => {
    const parts: string[] = [escapeHtml(order.currentLocationLabel)];
    if (order.pickupState === "IN_TRANSIT" && order.estimatedArrivalAt) {
      parts.push(`Dự kiến tới tủ đích lúc ${formatClock(order.estimatedArrivalAt)}`);
    }
    const updatedRef = order.lastGpsAt || order.lastEventAt;
    parts.push(escapeHtml(formatTimeAgoVi(updatedRef)));
    return `<div style="font-size:11px;font-weight:600;color:#0F172A;white-space:nowrap;">${parts.join(
      " • ",
    )}</div>`;
  }, [
    order.currentLocationLabel,
    order.pickupState,
    order.estimatedArrivalAt,
    order.lastGpsAt,
    order.lastEventAt,
  ]);

  const popupHtml = useMemo(() => {
    const lines = [
      `<div style="font-size:12px;color:#0F172A;line-height:1.45;min-width:200px;">`,
      `<div style="font-weight:700;margin-bottom:2px;">${escapeHtml(order.trackingCode)} · ${escapeHtml(order.itemTitle)}</div>`,
      `<div style="font-weight:600;color:#047857;">${escapeHtml(order.currentLocationLabel)}</div>`,
      `<div style="font-size:11px;color:#475569;margin-top:2px;">${escapeHtml(formatTimeAgoVi(order.lastGpsAt || order.lastEventAt))} (${formatClock(order.lastGpsAt || order.lastEventAt)})</div>`,
    ];
    if (order.pickupState === "IN_TRANSIT" && order.estimatedArrivalAt) {
      lines.push(
        `<div style="font-size:11px;font-weight:600;color:#1D4ED8;margin-top:2px;">Dự kiến tới tủ đích lúc ${formatClock(order.estimatedArrivalAt)}</div>`,
      );
    } else if (
      (order.pickupState === "WAITING_PICKUP" || order.pickupState === "OVERDUE_PICKUP") &&
      order.dwellMinutes != null
    ) {
      lines.push(
        `<div style="font-size:11px;font-weight:600;color:#B45309;margin-top:2px;">Đang nằm tủ đích ${escapeHtml(formatDurationShort(order.dwellMinutes))} (Chưa lấy)</div>`,
      );
    } else if (order.pickupState === "COLLECTED") {
      lines.push(
        `<div style="font-size:11px;font-weight:600;color:#047857;margin-top:2px;">${
          order.pickedUpBy === "PROXY" ? "Người nhận hộ đã lấy" : "Khách đã lấy"
        } lúc ${formatClock(order.customerPickedUpAt)}</div>`,
      );
    }
    lines.push(`</div>`);
    return lines.join("");
  }, [order]);

  // Create/destroy marker only when visibility or order.id changes
  useEffect(() => {
    if (hidden) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      return;
    }

    const marker = L.marker([order.currentLat, order.currentLng], {
      icon: createPulsingParcelIcon(order.pickupState),
      zIndexOffset: 1000,
    }).addTo(map);

    marker.bindPopup(popupHtml, {
      autoPanPaddingTopLeft: [20, 64],
      autoPanPaddingBottomRight: [20, 20],
    });
    if (order.pickupState === "IN_TRANSIT") {
      marker.bindTooltip(tooltipHtml, {
        direction: "top",
        offset: [0, -18],
        permanent: true,
        className: "uniway-live-tooltip",
      });
    }

    markerRef.current = marker;
    lastStateRef.current = order.pickupState;

    return () => {
      marker.remove();
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, order.id, hidden]);

  // Smoothly slide marker coordinates & content without re-mounting map
  useEffect(() => {
    const marker = markerRef.current;
    if (!marker || hidden) return;

    marker.setLatLng([order.currentLat, order.currentLng]);

    if (lastStateRef.current !== order.pickupState) {
      marker.setIcon(createPulsingParcelIcon(order.pickupState));
      lastStateRef.current = order.pickupState;
    }

    marker.setPopupContent(popupHtml);
    if (order.pickupState === "IN_TRANSIT") {
      if (marker.getTooltip()) {
        marker.setTooltipContent(tooltipHtml);
      } else {
        marker.bindTooltip(tooltipHtml, {
          direction: "top",
          offset: [0, -18],
          permanent: true,
          className: "uniway-live-tooltip",
        });
      }
    } else if (marker.getTooltip()) {
      marker.unbindTooltip();
    }
  }, [order.currentLat, order.currentLng, order.pickupState, tooltipHtml, popupHtml, hidden]);

  return null;
}

/**
 * Fits map bounds ONLY when switching to a different order or entering post-delivery focus,
 * preventing jittery zoom jumps during live 4-5s GPS pings.
 */
function MapViewportController({
  order,
  focusDestinationOnly,
}: {
  order: LiveMapOrderSnapshot | null;
  focusDestinationOnly: boolean;
}) {
  const map = useMap();

  useEffect(() => {
    if (!order) return;

    if (focusDestinationOnly) {
      map.flyTo([order.dropoffLocker.lat, order.dropoffLocker.lng], 15, {
        animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        duration: 0.65,
      });
      return;
    }

    const pts: [number, number][] = [];
    for (const s of order.stationRoute) {
      pts.push([s.lat, s.lng]);
    }
    pts.push([order.currentLat, order.currentLng]);

    if (pts.length >= 2) {
      const bounds = L.latLngBounds(pts);
      map.fitBounds(bounds, {
        padding: [46, 46],
        maxZoom: 14,
        animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      });
    } else if (pts.length === 1) {
      map.flyTo(pts[0], 14, {
        animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        duration: 0.6,
      });
    }
    // Intentionally depend on order.id + focusDestinationOnly so live pings slide smoothly without re-fitting!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id, focusDestinationOnly, map]);

  return null;
}

export default function LiveShipmentMapInner({
  lockers,
  selectedOrder,
  heightClass = "h-[310px]",
  hideLiveStudentMarker = false,
}: LiveShipmentMapInnerProps) {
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
    return (s8 ? [s8, ...upcoming] : upcoming).map((l) => [l.lat, l.lng] as [number, number]);
  }, [lockers]);

  const { passedCoords, remainingCoords } = useMemo(() => {
    if (!selectedOrder || selectedOrder.stationRoute.length === 0) {
      return {
        passedCoords: [] as [number, number][],
        remainingCoords: [] as [number, number][],
      };
    }

    const route = selectedOrder.stationRoute;
    const currentIdx = route.findIndex((s) => s.state === "CURRENT");

    if (
      hideLiveStudentMarker ||
      selectedOrder.pickupState === "COLLECTED" ||
      selectedOrder.status === "DROPPED_OFF_DEST"
    ) {
      return {
        passedCoords: route.map((s) => [s.lat, s.lng] as [number, number]),
        remainingCoords: [] as [number, number][],
      };
    }

    // Prefer real OrderLocationPing GPS trail for the solid emerald path when available
    const pings = selectedOrder.locationPings ?? [];
    if (pings.length > 0) {
      const passed: [number, number][] = [
        [selectedOrder.pickupLocker.lat, selectedOrder.pickupLocker.lng],
        ...pings.map((p) => [p.lat, p.lng] as [number, number]),
      ];
      const lastPing = pings[pings.length - 1];
      if (lastPing.lat !== selectedOrder.currentLat || lastPing.lng !== selectedOrder.currentLng) {
        passed.push([selectedOrder.currentLat, selectedOrder.currentLng]);
      }

      const upcomingStops = route
        .filter((s) => s.state === "UPCOMING")
        .map((s) => [s.lat, s.lng] as [number, number]);
      const remaining: [number, number][] = [
        [selectedOrder.currentLat, selectedOrder.currentLng],
        ...upcomingStops,
      ];
      const destPt: [number, number] = [
        selectedOrder.dropoffLocker.lat,
        selectedOrder.dropoffLocker.lng,
      ];
      const lastRem = remaining[remaining.length - 1];
      if (lastRem[0] !== destPt[0] || lastRem[1] !== destPt[1]) {
        remaining.push(destPt);
      }

      return { passedCoords: passed, remainingCoords: remaining };
    }

    if (currentIdx <= 0) {
      return {
        passedCoords: [[route[0].lat, route[0].lng] as [number, number]],
        remainingCoords: route.map((s) => [s.lat, s.lng] as [number, number]),
      };
    }

    const passed = route.slice(0, currentIdx + 1).map((s) => [s.lat, s.lng] as [number, number]);
    const remaining = route.slice(currentIdx).map((s) => [s.lat, s.lng] as [number, number]);

    return { passedCoords: passed, remainingCoords: remaining };
  }, [selectedOrder, hideLiveStudentMarker]);

  return (
    <div
      className={`relative isolate w-full ${heightClass} rounded-xl overflow-hidden border border-border bg-slate-100`}
    >
      <MapContainer
        fadeAnimation={!window.matchMedia("(prefers-reduced-motion: reduce)").matches}
        zoomAnimation={!window.matchMedia("(prefers-reduced-motion: reduce)").matches}
        center={
          selectedOrder
            ? hideLiveStudentMarker
              ? [selectedOrder.dropoffLocker.lat, selectedOrder.dropoffLocker.lng]
              : [selectedOrder.currentLat, selectedOrder.currentLng]
            : [21.012, 105.798]
        }
        zoom={13}
        scrollWheelZoom={true}
        className="h-full w-full z-0"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapViewportController order={selectedOrder} focusDestinationOnly={hideLiveStudentMarker} />

        {/* Base Hanoi Metro lines */}
        {metro2aLine.length > 1 && (
          <Polyline
            positions={metro2aLine}
            pathOptions={{ color: "#047857", weight: 3.5, opacity: 0.28 }}
          />
        )}
        {metro3ActiveLine.length > 1 && (
          <Polyline
            positions={metro3ActiveLine}
            pathOptions={{ color: "#1D4ED8", weight: 3.5, opacity: 0.28 }}
          />
        )}
        {metro3UpcomingLine.length > 1 && (
          <Polyline
            positions={metro3UpcomingLine}
            pathOptions={{ color: "#64748B", weight: 2.5, opacity: 0.25, dashArray: "5, 7" }}
          />
        )}

        {/* Selected Order: Passed GPS Trail (Solid #047857) & Remaining Leg (Dashed #1D4ED8) */}
        {passedCoords.length > 1 && (
          <Polyline
            positions={passedCoords}
            pathOptions={{ color: "#047857", weight: 5.5, opacity: 0.95 }}
          />
        )}
        {remainingCoords.length > 1 && (
          <Polyline
            positions={remainingCoords}
            pathOptions={{
              color: "#1D4ED8",
              weight: 4,
              opacity: 0.9,
              dashArray: "8, 8",
            }}
          />
        )}

        {/* Intermediate station dots along selected order route */}
        {selectedOrder?.stationRoute.map((stop, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === selectedOrder.stationRoute.length - 1;
          if (isFirst || isLast) return null;
          return (
            <CircleMarker
              key={stop.id}
              center={[stop.lat, stop.lng]}
              radius={5.5}
              pathOptions={{
                color: "#ffffff",
                weight: 2,
                fillColor:
                  stop.state === "PASSED"
                    ? "#047857"
                    : stop.state === "CURRENT"
                      ? "#1D4ED8"
                      : "#94A3B8",
                fillOpacity: 1,
              }}
            >
              <Popup autoPanPaddingTopLeft={[20, 64]}>
                <div className="text-xs">
                  <p className="font-semibold text-foreground">
                    {stop.shortName} ({stop.code})
                  </p>
                  <p className="text-muted-foreground">
                    {stop.state === "PASSED"
                      ? "Đã đi qua"
                      : stop.state === "CURRENT"
                        ? "Vị trí hiện tại của kiện hàng"
                        : "Ga/trạm sắp đi qua"}
                  </p>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}

        {/* Origin & Destination Locker Pins + Smooth Live Student Marker */}
        {selectedOrder && (
          <>
            <Marker
              position={[selectedOrder.pickupLocker.lat, selectedOrder.pickupLocker.lng]}
              icon={createTerminalIcon("Đi", "#0F766E")}
            >
              <Popup autoPanPaddingTopLeft={[20, 64]}>
                <div className="text-xs">
                  <p className="font-semibold text-brand">Tủ gửi hàng</p>
                  <p className="font-semibold text-foreground">
                    {selectedOrder.pickupLocker.shortName} ({selectedOrder.pickupLocker.code})
                  </p>
                </div>
              </Popup>
            </Marker>

            <Marker
              position={[selectedOrder.dropoffLocker.lat, selectedOrder.dropoffLocker.lng]}
              icon={createTerminalIcon("Đích", "#1D4ED8")}
            >
              <Popup autoPanPaddingTopLeft={[20, 64]}>
                <div className="text-xs">
                  <p className="font-semibold text-metro3">Tủ nhận hàng (Đích)</p>
                  <p className="font-semibold text-foreground">
                    {selectedOrder.dropoffLocker.shortName} ({selectedOrder.dropoffLocker.code})
                  </p>
                  {selectedOrder.dropoffSlotCode && (
                    <p className="text-muted-foreground mt-0.5">
                      Ngăn tủ: <b>{selectedOrder.dropoffSlotCode}</b>
                    </p>
                  )}
                </div>
              </Popup>
            </Marker>

            <SmoothLiveMarker order={selectedOrder} hidden={hideLiveStudentMarker} />
          </>
        )}
      </MapContainer>

      {/* Compact Legend */}
      <div className="absolute bottom-6 left-2.5 z-[400] max-w-[calc(100%-20px)] rounded-lg bg-white/95 backdrop-blur border border-border px-2.5 py-1.5 text-xs flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          <span className="h-1.5 w-4 rounded-full bg-brand inline-block" />
          Chặng đã đi (GPS)
        </span>
        {!hideLiveStudentMarker && (
          <>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-[#1D4ED8] inline-block" />
              Chặng còn lại
            </span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <span className="h-2.5 w-2.5 rounded-full bg-brand ring-2 ring-emerald-200 inline-block" />
              Vị trí trực tiếp
            </span>
          </>
        )}
      </div>
    </div>
  );
}
