"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MapLocker } from "@/components/map/HanoiTransitMap";

export type Origin = { lat: number; lng: number; name: string; lockerId?: string };

export function usePickupOrigin(available?: boolean) {
  const [point, setPoint] = useState<Origin | null>(null);
  const [radius, setRadius] = useState(3000);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const previous = useRef<boolean>();

  const select = useCallback((locker?: MapLocker) => {
    request.current++;
    setLocating(false);
    setError("");
    setPoint(
      locker
        ? {
            name: locker.shortName,
            lockerId: locker.id,
            lat: locker.lat,
            lng: locker.lng,
          }
        : null,
    );
  }, []);

  // Fix the start once. The separate in-trip tracker owns live location sharing.
  const locate = useCallback(() => {
    const id = ++request.current;
    const fail = () => {
      if (request.current !== id) return;
      setLocating(false);
      setError("Chưa lấy được vị trí. Hãy chọn ga hoặc trạm xuất phát, hoặc thử lại GPS.");
    };
    if (!navigator.geolocation) return fail();
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request.current !== id) return;
        setLocating(false);
        setPoint({ name: "Vị trí khi bật GPS", lat: coords.latitude, lng: coords.longitude });
        if (coords.accuracy > 300)
          setError("GPS có sai số lớn. Chọn ga gần bạn để lọc chính xác hơn.");
      },
      fail,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  }, []);

  useEffect(() => {
    const enabling = previous.current === false && available;
    previous.current = available;
    if (!available) {
      select();
      return;
    }
    const id = request.current;
    // On an already active account only reuse a previously granted permission.
    if (enabling) locate();
    else
      navigator.permissions
        ?.query({ name: "geolocation" })
        .then((permission) => {
          if (permission.state === "granted" && request.current === id) locate();
        })
        .catch(() => {});
    return () => {
      request.current++;
    };
  }, [available, locate, select]);
  return { point, radius, setRadius, locating, error, select, locate };
}

export type PickupOrigin = ReturnType<typeof usePickupOrigin>;
