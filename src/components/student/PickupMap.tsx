"use client";

import { useEffect, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import type { MapLocker } from "@/components/map/HanoiTransitMap";
import type { Origin } from "./usePickupOrigin";

interface PickupMapProps {
  point: Origin | null;
  radius: number;
  lockers: MapLocker[];
  groups: { locker: MapLocker; count: number; best: number }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function FitPickupArea({
  point,
  radius,
  lockers,
}: Pick<PickupMapProps, "point" | "radius" | "lockers">) {
  const map = useMap();
  const lat = point?.lat;
  const lng = point?.lng;
  const bounds = L.latLngBounds(lockers.map((l) => [l.lat, l.lng] as L.LatLngTuple));
  const extent = bounds.isValid() ? bounds.toBBoxString() : "";
  useEffect(() => {
    const fit = () => {
      map.invalidateSize({ pan: false });
      if (lat !== undefined && lng !== undefined) {
        map.fitBounds(L.latLng(lat, lng).toBounds(radius * 2), {
          padding: [32, 36],
          animate: false,
        });
      } else if (extent) {
        const [west, south, east, north] = extent.split(",").map(Number);
        map.fitBounds(
          [
            [south, west],
            [north, east],
          ],
          { padding: [44, 44], maxZoom: 14, animate: false },
        );
      }
    };
    const observer = new ResizeObserver(fit);
    observer.observe(map.getContainer());
    fit();
    return () => observer.disconnect();
  }, [map, lat, lng, radius, extent]);
  return null;
}

function pin(label: string, selected: boolean, cluster: boolean) {
  return L.divIcon({
    className: "uw-price-pin" + (selected ? " is-selected" : cluster ? " is-cluster" : ""),
    html: '<span role="presentation">' + label + "</span>",
    iconSize: [cluster ? 80 : 68, 40],
    iconAnchor: [cluster ? 40 : 34, 40],
  });
}

// Cluster by the rendered pin footprint, independent of order value or user location.
function Prices({
  groups,
  selectedId,
  onSelect,
}: Pick<PickupMapProps, "groups" | "selectedId" | "onSelect">) {
  const map = useMap();
  const [zoom, setZoom] = useState(map.getZoom());
  useEffect(() => setZoom(map.getZoom()), [map]);
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  const clusters: { x: number; y: number; members: PickupMapProps["groups"] }[] = [];
  for (const group of groups) {
    const { lat, lng } = group.locker;
    const { x, y } = map.project([lat, lng], zoom);
    const nearby =
      zoom < 18 && clusters.find((c) => Math.abs(c.x - x) < 78 && Math.abs(c.y - y) < 40);
    if (nearby) nearby.members.push(group);
    else clusters.push({ x, y, members: [group] });
  }
  return (
    <>
      {clusters.map(({ members }) => {
        const { locker, count, best } = members[0];
        const selected = members.some((m) => m.locker.id === selectedId);
        const cluster = members.length > 1;
        const amount = (best / 1000).toLocaleString("vi-VN") + "k";
        const label = cluster ? members.length + " điểm" : amount + (count > 1 ? " ×" + count : "");
        const title = cluster
          ? "Phóng to " + members.length + " điểm lấy"
          : locker.shortName + " · " + count + " đơn · cao nhất " + amount;
        function activate() {
          if (!cluster) return onSelect(locker.id);
          const bounds = L.latLngBounds(
            members.map((m) => [m.locker.lat, m.locker.lng] as L.LatLngTuple),
          );
          map.setView(
            bounds.getCenter(),
            Math.min(18, Math.max(zoom + 1, map.getBoundsZoom(bounds, false, L.point(100, 100)))),
          );
        }
        return (
          <Marker
            key={locker.id + title}
            position={[locker.lat, locker.lng]}
            icon={pin(label, selected, cluster)}
            riseOnHover
            zIndexOffset={selected ? 1000 : 0}
            title={title}
            alt={title}
            eventHandlers={{
              add: (e) => e.target.getElement()?.setAttribute("aria-label", title),
              click: activate,
              keydown: (e) => {
                if (["Enter", " "].includes(e.originalEvent.key)) {
                  e.originalEvent.preventDefault();
                  activate();
                }
              },
            }}
          />
        );
      })}
    </>
  );
}

export default function PickupMap({
  point,
  radius,
  lockers,
  groups,
  selectedId,
  onSelect,
}: PickupMapProps) {
  const [tilesUnavailable, setTilesUnavailable] = useState(false);
  return (
    <div className="relative isolate overflow-hidden bg-emerald-50">
      <MapContainer
        className="uw-pickup-map h-[252px] w-full sm:h-[322px]"
        center={[21.018, 105.795]}
        zoom={12}
        scrollWheelZoom={false}
        zoomSnap={0.25}
        attributionControl
      >
        <FitPickupArea point={point} radius={radius} lockers={lockers} />
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          eventHandlers={{
            tileloadstart: ({ tile }) => {
              tile.setAttribute("width", "256");
              tile.setAttribute("height", "256");
            },
            tileerror: () => setTilesUnavailable(true),
            tileload: () => setTilesUnavailable(false),
          }}
        />
        {["2A", "3"].map((line) => {
          const stops = lockers
            .filter((l) => l.lineCode === line)
            .sort((a, b) => (a.stationOrder ?? 0) - (b.stationOrder ?? 0));
          return (
            <Polyline
              key={line}
              interactive={false}
              positions={stops.map((l) => [l.lat, l.lng])}
              pathOptions={{
                color: line === "3" ? "#1D4ED8" : "#047857",
                opacity: 0.52,
                weight: 4,
              }}
            />
          );
        })}
        {lockers.map((l) => (
          <CircleMarker
            key={l.id}
            center={[l.lat, l.lng]}
            radius={4}
            pathOptions={{ color: "#475569", weight: 1.5, fillColor: "white", fillOpacity: 1 }}
          >
            <Tooltip>
              {l.code} · {l.shortName}
            </Tooltip>
          </CircleMarker>
        ))}
        {point && (
          <>
            <Circle
              center={[point.lat, point.lng]}
              radius={radius}
              interactive={false}
              pathOptions={{ color: "#047857", weight: 2, fillOpacity: 0.09, dashArray: "6 5" }}
            />
            <CircleMarker
              center={[point.lat, point.lng]}
              radius={8}
              pathOptions={{ color: "white", weight: 3, fillColor: "#1D4ED8", fillOpacity: 1 }}
            >
              <Tooltip>{point.name}</Tooltip>
            </CircleMarker>
          </>
        )}
        <Prices groups={groups} selectedId={selectedId} onSelect={onSelect} />
      </MapContainer>
      {tilesUnavailable && (
        <p className="absolute bottom-5 left-3 z-[500] rounded-lg bg-white px-2 py-1 text-xs">
          Đang hiển thị sơ đồ trạm
        </p>
      )}
    </div>
  );
}
