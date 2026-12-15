"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  GPS_CONSTANTS,
  haversineMeters,
  interpolateRouteWaypoints,
} from "@/lib/gps";
import type { RouteStationStop } from "@/lib/tracking";

const CONSENT_STORAGE_KEY = "uniway_gps_consent_v1";
const OFFLINE_PING_KEY = "uniway_pending_gps_ping_v1";

export type GpsErrorKind =
  | null
  | "UNSUPPORTED"
  | "PERMISSION_DENIED"
  | "WEAK_SIGNAL"
  | "OFFLINE";

export interface NearestStationInfo {
  id: string;
  code: string;
  shortName: string;
  name: string;
  distanceM: number;
}

interface PendingOfflinePing {
  orderId: string;
  lat: number;
  lng: number;
  accuracyM?: number;
  speedKmh?: number;
  savedAt: string;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

function getNavigatorWakeLock(): { request: (type: "screen") => Promise<WakeLockSentinelLike> } | null {
  if (typeof navigator === "undefined") return null;
  const wl = (navigator as unknown as { wakeLock?: { request?: (type: "screen") => Promise<WakeLockSentinelLike> } }).wakeLock;
  if (wl && typeof wl.request === "function") {
    return { request: wl.request.bind(wl) };
  }
  return null;
}

export interface UseOrderGpsTrackerParams {
  orderId: string | null;
  orderStatus: string | null;
  transitMode?: string;
  stationRoute?: RouteStationStop[];
  initialLocationLabel?: string | null;
  initialEstimatedArrivalAt?: string | null;
  initialLastGpsAt?: string | null;
  onOrderUpdated?: () => void;
}

export function useOrderGpsTracker({
  orderId,
  orderStatus,
  transitMode = "METRO",
  stationRoute = [],
  initialLocationLabel = null,
  initialEstimatedArrivalAt = null,
  initialLastGpsAt = null,
  onOrderUpdated,
}: UseOrderGpsTrackerParams) {
  const isTrackableStatus =
    Boolean(orderId) &&
    (orderStatus === "PICKED_UP" ||
      orderStatus === "IN_TRANSIT" ||
      orderStatus === "REROUTING_FALLBACK");

  const [consentGiven, setConsentGiven] = useState<boolean>(false);
  const [trackingEnabled, setTrackingEnabled] = useState<boolean>(false);
  const [usingFallbackAccuracy, setUsingFallbackAccuracy] = useState<boolean>(false);
  const [errorKind, setErrorKind] = useState<GpsErrorKind>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasPendingOfflinePing, setHasPendingOfflinePing] = useState<boolean>(false);

  // Live telemetry state returned by server
  const [lastGpsAt, setLastGpsAt] = useState<string | null>(initialLastGpsAt);
  const [nearestStation, setNearestStation] = useState<NearestStationInfo | null>(null);
  const [destDistanceM, setDestDistanceM] = useState<number | null>(null);
  const [nearDestination, setNearDestination] = useState<boolean>(false);
  const [currentLocationLabel, setCurrentLocationLabel] = useState<string | null>(
    initialLocationLabel
  );
  const [estimatedArrivalAt, setEstimatedArrivalAt] = useState<string | null>(
    initialEstimatedArrivalAt
  );
  const [lastAutoEventTitle, setLastAutoEventTitle] = useState<string | null>(null);

  // Screen Wake Lock state
  const [keepAwake, setKeepAwake] = useState<boolean>(false);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [wakeLockSupported, setWakeLockSupported] = useState<boolean>(false);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  // Laptop Route Simulator state
  const [simRunning, setSimRunning] = useState<boolean>(false);
  const [simSpeed, setSimSpeed] = useState<1 | 2>(1);
  const [simIndex, setSimIndex] = useState<number>(0);

  // Refs for throttle & watch management
  const watchIdRef = useRef<number | null>(null);
  const lastSentRef = useRef<{ lat: number; lng: number; timeMs: number } | null>(null);
  const sendingRef = useRef<boolean>(false);
  const simIndexRef = useRef<number>(0);
  const onOrderUpdatedRef = useRef(onOrderUpdated);
  onOrderUpdatedRef.current = onOrderUpdated;

  const simWaypoints = useMemo(
    () => interpolateRouteWaypoints(stationRoute, transitMode, 3),
    [stationRoute, transitMode]
  );

  // Reset tracking & simulator ONLY when switching to a different orderId
  useEffect(() => {
    setNearDestination(false);
    setDestDistanceM(null);
    setNearestStation(null);
    setLastAutoEventTitle(null);
    setSimRunning(false);
    setSimIndex(0);
    simIndexRef.current = 0;
    lastSentRef.current = null;
  }, [orderId]);

  // Sync refreshed server metadata without interrupting an active simulator run
  useEffect(() => {
    setCurrentLocationLabel(initialLocationLabel);
    setEstimatedArrivalAt(initialEstimatedArrivalAt);
    setLastGpsAt(initialLastGpsAt);
  }, [orderId, initialLocationLabel, initialEstimatedArrivalAt, initialLastGpsAt]);

  // Restore saved consent & wake-lock capability on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedConsent = localStorage.getItem(CONSENT_STORAGE_KEY) === "accepted";
    if (savedConsent) {
      setConsentGiven(true);
    }
    setWakeLockSupported(Boolean(getNavigatorWakeLock()));
    if (localStorage.getItem(OFFLINE_PING_KEY)) {
      setHasPendingOfflinePing(true);
    }
  }, []);

  // Auto-stop everything if order leaves PICKED_UP / IN_TRANSIT
  useEffect(() => {
    if (!isTrackableStatus) {
      setTrackingEnabled(false);
      setSimRunning(false);
      if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    }
  }, [isTrackableStatus]);

  const sendPingToServer = useCallback(
    async (payload: {
      lat: number;
      lng: number;
      accuracyM?: number;
      speedKmh?: number;
      isSimulated?: boolean;
      force?: boolean;
    }) => {
      if (!orderId || !isTrackableStatus) return;

      // Client-side battery-saving throttle: max 1 request / 10s OR >= 30m movement
      if (!payload.isSimulated && !payload.force && lastSentRef.current) {
        const elapsedMs = Date.now() - lastSentRef.current.timeMs;
        const movedM = haversineMeters(
          lastSentRef.current.lat,
          lastSentRef.current.lng,
          payload.lat,
          payload.lng
        );
        if (
          elapsedMs < GPS_CONSTANTS.CLIENT_THROTTLE_MS &&
          movedM < GPS_CONSTANTS.CLIENT_MIN_MOVE_METERS
        ) {
          return;
        }
      }

      if (sendingRef.current) return;

      // Queue offline if no network
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const queued: PendingOfflinePing = {
          orderId,
          lat: payload.lat,
          lng: payload.lng,
          accuracyM: payload.accuracyM,
          speedKmh: payload.speedKmh,
          savedAt: new Date().toISOString(),
        };
        try {
          localStorage.setItem(OFFLINE_PING_KEY, JSON.stringify(queued));
          setHasPendingOfflinePing(true);
        } catch {
          // ignore storage quota
        }
        setErrorKind("OFFLINE");
        setErrorMessage("Đang mất kết nối 4G — Đã lưu tọa độ tạm, sẽ tự gửi khi có mạng lại.");
        return;
      }

      sendingRef.current = true;
      try {
        const res = await fetch(`/api/student/orders/${orderId}/gps`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lat: payload.lat,
            lng: payload.lng,
            accuracyM: payload.accuracyM,
            speedKmh: payload.speedKmh,
            isSimulated: Boolean(payload.isSimulated),
          }),
        });
        const data = await res.json();

        if (data.stopTracking) {
          setTrackingEnabled(false);
          setSimRunning(false);
          return;
        }

        if (res.ok) {
          lastSentRef.current = {
            lat: payload.lat,
            lng: payload.lng,
            timeMs: Date.now(),
          };
          setErrorKind(null);
          setErrorMessage(null);
          if (data.lastGpsAt) setLastGpsAt(data.lastGpsAt);
          if (data.nearestStation) setNearestStation(data.nearestStation);
          if (typeof data.destDistanceM === "number") setDestDistanceM(data.destDistanceM);
          if (typeof data.nearDestination === "boolean") {
            setNearDestination(data.nearDestination);
          }
          if (data.currentLocationLabel) {
            setCurrentLocationLabel(data.currentLocationLabel);
          }
          if (data.estimatedArrivalAt) {
            setEstimatedArrivalAt(data.estimatedArrivalAt);
          }
          if (data.createdStationEvent?.title) {
            setLastAutoEventTitle(data.createdStationEvent.title);
            onOrderUpdatedRef.current?.();
          }
        }
      } catch {
        // Save offline backup ping on transient network drop
        const queued: PendingOfflinePing = {
          orderId,
          lat: payload.lat,
          lng: payload.lng,
          accuracyM: payload.accuracyM,
          speedKmh: payload.speedKmh,
          savedAt: new Date().toISOString(),
        };
        try {
          localStorage.setItem(OFFLINE_PING_KEY, JSON.stringify(queued));
          setHasPendingOfflinePing(true);
        } catch {
          // ignore
        }
        setErrorKind("OFFLINE");
        setErrorMessage("Mạng chập chờn — Tọa độ gần nhất đã được lưu tạm và sẽ tự đẩy lại.");
      } finally {
        sendingRef.current = false;
      }
    },
    [orderId, isTrackableStatus]
  );

  // Flush offline queued ping automatically when browser regains internet
  useEffect(() => {
    const flushPending = async () => {
      if (!orderId || !isTrackableStatus) return;
      try {
        const raw = localStorage.getItem(OFFLINE_PING_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as PendingOfflinePing;
        if (parsed.orderId !== orderId) return;
        localStorage.removeItem(OFFLINE_PING_KEY);
        setHasPendingOfflinePing(false);
        await sendPingToServer({
          lat: parsed.lat,
          lng: parsed.lng,
          accuracyM: parsed.accuracyM,
          speedKmh: parsed.speedKmh,
          force: true,
        });
      } catch {
        // ignore parse errors
      }
    };

    window.addEventListener("online", flushPending);
    if (typeof navigator !== "undefined" && navigator.onLine) {
      void flushPending();
    }
    return () => window.removeEventListener("online", flushPending);
  }, [orderId, isTrackableStatus, sendPingToServer]);

  // Core Browser Geolocation watchPosition with automatic high->low accuracy fallback
  useEffect(() => {
    if (!trackingEnabled || !isTrackableStatus || simRunning) {
      if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErrorKind("UNSUPPORTED");
      setErrorMessage("Trình duyệt này không hỗ trợ định vị GPS. Bạn có thể chọn ga thủ công bên dưới.");
      return;
    }

    const handlePosition = (pos: GeolocationPosition) => {
      const speedKmh =
        pos.coords.speed != null && pos.coords.speed >= 0
          ? Number((pos.coords.speed * 3.6).toFixed(1))
          : undefined;
      void sendPingToServer({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracyM: Math.round(pos.coords.accuracy),
        speedKmh,
      });
    };

    const handleGeoError = (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        setErrorKind("PERMISSION_DENIED");
        setErrorMessage(
          "Bạn chưa cấp quyền Vị trí. Hãy bấm biểu tượng ổ khóa trên thanh địa chỉ trình duyệt → Vị trí → Cho phép, rồi bật lại GPS."
        );
        setTrackingEnabled(false);
        return;
      }
      // TIMEOUT or POSITION_UNAVAILABLE: fall back to Wi-Fi/Cell accuracy gracefully
      if (!usingFallbackAccuracy) {
        setUsingFallbackAccuracy(true);
      }
      setErrorKind("WEAK_SIGNAL");
      setErrorMessage(
        "Tín hiệu GPS yếu (trong hầm hoặc nhà cao tầng). Hệ thống đang dò qua Wi-Fi/4G — bạn cũng có thể bấm chọn ga thủ công bên dưới."
      );
    };

    const options: PositionOptions = usingFallbackAccuracy
      ? { enableHighAccuracy: false, timeout: 10000, maximumAge: 15000 }
      : { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 };

    const watchId = navigator.geolocation.watchPosition(
      handlePosition,
      handleGeoError,
      options
    );
    watchIdRef.current = watchId;

    return () => {
      navigator.geolocation.clearWatch(watchId);
      if (watchIdRef.current === watchId) {
        watchIdRef.current = null;
      }
    };
  }, [trackingEnabled, isTrackableStatus, simRunning, usingFallbackAccuracy, sendPingToServer]);

  // Screen Wake Lock API + Instant Position Refresh on Tab Visibility Return
  const acquireWakeLock = useCallback(async () => {
    try {
      const wl = getNavigatorWakeLock();
      if (!wl) return;
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      const sentinel = await wl.request("screen");
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    } catch {
      // ignore
    } finally {
      setWakeLockActive(false);
    }
  }, []);

  useEffect(() => {
    if (keepAwake && isTrackableStatus) {
      void acquireWakeLock();
    } else {
      void releaseWakeLock();
    }
    return () => {
      void releaseWakeLock();
    };
  }, [keepAwake, isTrackableStatus, acquireWakeLock, releaseWakeLock]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (keepAwake && isTrackableStatus) {
        void acquireWakeLock();
      }
      if (
        trackingEnabled &&
        isTrackableStatus &&
        !simRunning &&
        typeof navigator !== "undefined" &&
        navigator.geolocation
      ) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const speedKmh =
              pos.coords.speed != null && pos.coords.speed >= 0
                ? Number((pos.coords.speed * 3.6).toFixed(1))
                : undefined;
            void sendPingToServer({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracyM: Math.round(pos.coords.accuracy),
              speedKmh,
              force: true,
            });
          },
          () => {
            // handled by watchPosition
          },
          { enableHighAccuracy: !usingFallbackAccuracy, timeout: 10000, maximumAge: 5000 }
        );
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [
    keepAwake,
    trackingEnabled,
    isTrackableStatus,
    simRunning,
    usingFallbackAccuracy,
    acquireWakeLock,
    sendPingToServer,
  ]);

  // Laptop Route GPS Simulator Loop (2.5s at 1x, 1.25s at 2x)
  useEffect(() => {
    if (!simRunning || !isTrackableStatus || simWaypoints.length === 0) return;

    const pushCurrentPoint = (idx: number) => {
      const wp = simWaypoints[idx];
      if (!wp) {
        setSimRunning(false);
        return;
      }
      void sendPingToServer({
        lat: wp.lat,
        lng: wp.lng,
        accuracyM: 12,
        speedKmh: wp.speedKmh,
        isSimulated: true,
        force: true,
      });
    };

    // Push current point right away when starting
    pushCurrentPoint(simIndexRef.current);

    const intervalMs = simSpeed === 2 ? 1250 : 2500;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      const next = simIndexRef.current + 1;
      if (next >= simWaypoints.length) {
        setSimRunning(false);
        return;
      }
      simIndexRef.current = next;
      setSimIndex(next);
      pushCurrentPoint(next);
    }, intervalMs);

    return () => clearInterval(timer);
  }, [simRunning, simSpeed, isTrackableStatus, simWaypoints, sendPingToServer]);

  // Public Controls
  const acceptConsentAndStart = useCallback(() => {
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, "accepted");
    } catch {
      // ignore
    }
    setConsentGiven(true);
    setUsingFallbackAccuracy(false);
    setErrorKind(null);
    setErrorMessage(null);
    setTrackingEnabled(true);
  }, []);

  const toggleTracking = useCallback(async () => {
    if (trackingEnabled) {
      setTrackingEnabled(false);
      setSimRunning(false);
      if (orderId) {
        await fetch(`/api/student/orders/${orderId}/gps`, { method: "DELETE" }).catch(
          () => {}
        );
      }
    } else {
      setUsingFallbackAccuracy(false);
      setErrorKind(null);
      setErrorMessage(null);
      setTrackingEnabled(true);
    }
  }, [trackingEnabled, orderId]);

  const toggleKeepAwake = useCallback(() => {
    setKeepAwake((v) => !v);
  }, []);

  const startSimulator = useCallback(() => {
    if (!isTrackableStatus || simWaypoints.length === 0) return;
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, "accepted");
    } catch {
      // ignore
    }
    setConsentGiven(true);
    setErrorKind(null);
    setErrorMessage(null);
    if (simIndexRef.current >= simWaypoints.length - 1) {
      simIndexRef.current = 0;
      setSimIndex(0);
    }
    setSimRunning(true);
  }, [isTrackableStatus, simWaypoints.length]);

  const pauseSimulator = useCallback(() => {
    setSimRunning(false);
  }, []);

  const resetSimulator = useCallback(() => {
    setSimRunning(false);
    simIndexRef.current = 0;
    setSimIndex(0);
  }, []);

  const activeWaypoint = simWaypoints[simIndex] ?? null;

  return {
    isTrackableStatus,
    consentGiven,
    trackingEnabled,
    isLiveActive: (trackingEnabled && !errorKind) || simRunning,
    usingFallbackAccuracy,
    errorKind,
    errorMessage,
    hasPendingOfflinePing,
    lastGpsAt,
    nearestStation,
    destDistanceM,
    nearDestination,
    currentLocationLabel,
    estimatedArrivalAt,
    lastAutoEventTitle,
    keepAwake,
    wakeLockActive,
    wakeLockSupported,
    acceptConsentAndStart,
    toggleTracking,
    toggleKeepAwake,
    simulator: {
      running: simRunning,
      speed: simSpeed,
      currentStep: Math.min(simIndex + 1, simWaypoints.length),
      totalSteps: simWaypoints.length,
      currentStationLabel: activeWaypoint
        ? `${activeWaypoint.stationShortName} (${activeWaypoint.stationCode})`
        : null,
      start: startSimulator,
      pause: pauseSimulator,
      reset: resetSimulator,
      setSpeed: setSimSpeed,
    },
  };
}
