"use client";

import { useCallback, useEffect, useRef } from "react";
import type { DriveStep, Driver } from "driver.js";
import { useOnboarding } from "@/components/onboarding/OnboardingProvider";
import { createUniWayDriver } from "@/components/onboarding/tour-utils";

interface KioskOnboardingProps {
  ready: boolean;
}

export function KioskOnboarding({ ready }: KioskOnboardingProps) {
  const { hydrated, progress, registerTourRunner, markTourComplete, markWelcomed } =
    useOnboarding();
  const driverRef = useRef<Driver | null>(null);
  const runnerRef = useRef<() => void>(() => {});
  const autoTriggeredRef = useRef(false);

  const runKioskTour = useCallback(() => {
    driverRef.current?.destroy();

    const steps: DriveStep[] = [
      {
        element: '[data-tour="kiosk-station-select"]',
        waitForElement: 3000,
        popover: {
          title: "1. Chọn trạm tủ khóa tại Hà Nội",
          description:
            "Chọn nhà ga Metro hoặc điểm trung chuyển buýt đang có đơn chờ để mô phỏng thao tác mở tủ thực tế.",
          side: "bottom",
          align: "start",
          showButtons: ["next", "close"],
        },
      },
      {
        element: '[data-tour="kiosk-code-panel"]',
        waitForElement: 3000,
        popover: {
          title: "2. Nhập OTP 6 số hoặc Quét QR mở ngăn",
          description:
            "Bấm bàn phím số hoặc chọn nút Quét mở tủ nhanh ở cột bên phải để xem cánh cửa tủ 3D bật mở ngay lập tức!",
          side: "top",
          align: "center",
          showButtons: ["previous", "next", "close"],
          doneBtnText: "Bắt đầu thử tủ",
        },
      },
    ];

    const drv = createUniWayDriver({
      steps,
      onComplete: () => markTourComplete("kiosk-unlock"),
      onSkip: () => {
        markWelcomed();
        markTourComplete("kiosk-unlock");
      },
      onDestroyed: () => {
        driverRef.current = null;
      },
    });
    driverRef.current = drv;
    drv.drive(0);
  }, [markTourComplete, markWelcomed]);

  runnerRef.current = runKioskTour;

  useEffect(() => {
    const unregister = registerTourRunner("kiosk-unlock", () => runnerRef.current());
    return unregister;
  }, [registerTourRunner]);

  useEffect(() => {
    return () => {
      driverRef.current?.destroy();
      driverRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !ready || autoTriggeredRef.current) return;
    if (progress.completedTours.includes("kiosk-unlock")) return;
    autoTriggeredRef.current = true;
    const t = window.setTimeout(() => runKioskTour(), 650);
    return () => window.clearTimeout(t);
  }, [hydrated, ready, progress.completedTours, runKioskTour]);

  return null;
}
