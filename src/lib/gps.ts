// Pure GPS, Haversine distance, Geofencing & Route Simulation utilities (Client + Server safe)

export const GPS_CONSTANTS = {
  MAX_ACCURACY_METERS: 150,
  MIN_SERVER_MOVE_METERS: 20,
  HEARTBEAT_SECONDS: 60,
  STATION_GEOFENCE_METERS: 150,
  DEST_NEAR_METERS: 120,
  CLIENT_THROTTLE_MS: 10_000,
  CLIENT_MIN_MOVE_METERS: 30,
  DEFAULT_METRO_SPEED_KMH: 32,
  DEFAULT_BUS_SPEED_KMH: 16,
} as const;

const EARTH_RADIUS_M = 6_371_000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance between two WGS-84 GPS coordinates in meters.
 */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * Computes realistic ETA in minutes from remaining distance to destination locker.
 * Default operational speeds in Hanoi: Metro ~32 km/h, Bus ~16 km/h.
 */
export function computeGpsEtaMinutes(params: {
  distanceMeters: number;
  transitMode: string;
  speedKmh?: number | null;
}): number {
  const defaultSpeed =
    params.transitMode === "METRO"
      ? GPS_CONSTANTS.DEFAULT_METRO_SPEED_KMH
      : GPS_CONSTANTS.DEFAULT_BUS_SPEED_KMH;

  let effectiveSpeed = defaultSpeed;
  if (
    typeof params.speedKmh === "number" &&
    Number.isFinite(params.speedKmh) &&
    params.speedKmh >= 6 &&
    params.speedKmh <= 75
  ) {
    effectiveSpeed = defaultSpeed * 0.65 + params.speedKmh * 0.35;
  }

  const distKm = Math.max(0.05, params.distanceMeters / 1000);
  return Math.max(1, Math.round((distKm / effectiveSpeed) * 60));
}

export interface SimulatedWaypoint {
  lat: number;
  lng: number;
  stationCode: string;
  stationShortName: string;
  isStationPoint: boolean;
  speedKmh: number;
}

/**
 * Builds smooth interpolated GPS waypoints along real Hanoi Metro/Bus station coordinates
 * for desktop/laptop GPS route simulation.
 */
export function interpolateRouteWaypoints(
  stops: { code: string; shortName: string; lat: number; lng: number }[],
  transitMode: string,
  stepsPerSegment = 3
): SimulatedWaypoint[] {
  if (stops.length === 0) return [];
  const baseSpeed =
    transitMode === "METRO"
      ? GPS_CONSTANTS.DEFAULT_METRO_SPEED_KMH
      : GPS_CONSTANTS.DEFAULT_BUS_SPEED_KMH;

  if (stops.length === 1) {
    return [
      {
        lat: stops[0].lat,
        lng: stops[0].lng,
        stationCode: stops[0].code,
        stationShortName: stops[0].shortName,
        isStationPoint: true,
        speedKmh: baseSpeed,
      },
    ];
  }

  const waypoints: SimulatedWaypoint[] = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    const steps = Math.max(2, stepsPerSegment);
    for (let s = 0; s < steps; s++) {
      // Avoid duplicating boundary points between consecutive segments
      if (i > 0 && s === 0) continue;
      const t = s / steps;
      waypoints.push({
        lat: Number((a.lat + (b.lat - a.lat) * t).toFixed(6)),
        lng: Number((a.lng + (b.lng - a.lng) * t).toFixed(6)),
        stationCode: t < 0.5 ? a.code : b.code,
        stationShortName: t < 0.5 ? a.shortName : b.shortName,
        isStationPoint: s === 0,
        speedKmh: Math.round(baseSpeed + (s % 2 === 0 ? 2 : -1)),
      });
    }
  }

  const last = stops[stops.length - 1];
  waypoints.push({
    lat: Number(last.lat.toFixed(6)),
    lng: Number(last.lng.toFixed(6)),
    stationCode: last.code,
    stationShortName: last.shortName,
    isStationPoint: true,
    speedKmh: Math.max(8, Math.round(baseSpeed * 0.5)),
  });

  return waypoints;
}

export function formatTimeAgoVi(
  isoOrDate: string | Date | null | undefined,
  nowMs = Date.now()
): string {
  if (!isoOrDate) return "Chưa có tín hiệu";
  const diffSec = Math.max(0, Math.round((nowMs - new Date(isoOrDate).getTime()) / 1000));
  if (diffSec < 5) return "Vừa cập nhật";
  if (diffSec < 60) return `Cập nhật ${diffSec} giây trước`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `Cập nhật ${min} phút trước`;
  const hr = Math.floor(min / 60);
  return `Cập nhật ${hr} giờ trước`;
}
