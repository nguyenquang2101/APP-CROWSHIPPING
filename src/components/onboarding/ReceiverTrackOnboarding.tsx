"use client";

import { useCallback, useEffect, useRef } from "react";
import type { DriveStep, Driver } from "driver.js";
import { useOnboarding } from "@/components/onboarding/OnboardingProvider";
import { createUniWayDriver } from "@/components/onboarding/tour-utils";

interface ReceiverTrackOnboardingProps {
  ready: boolean;
}

export function ReceiverTrackOnboarding({ ready }: ReceiverTrackOnboardingProps) {
  const { hydrated, progress, registerTourRunner, markTourComplete, markWelcomed } =
    useOnboarding();
  const driverRef = useRef<Driver | null>(null);
  const runnerRef = useRef<() => void>(() => {});
  const autoTriggeredRef = useRef(false);

  const runTrackTour = useCallback(() => {
    driverRef.current?.destroy();

    const steps: DriveStep[] = [
      {
        element: '[data-tour="track-location-hero"]',
        waitForElement: 3000,
        popover: {
          title: "1. Vị trí gói hàng theo từng ga",
          description:
            "Xem ngay gói hàng đang trên chuyến Metro/xe buýt nào hay đã sẵn sàng trong ngăn tủ đích để bạn ra lấy.",
          side: "bottom",
          align: "center",
          showButtons: ["next", "close"],
        },
      },
      {
        element: '[data-tour="track-otp-section"]',
        waitForElement: 3000,
        popover: {
          title: "2. Mã mở tủ 24/7 & Nhờ người lấy hộ",
          description:
            "Xác nhận 4 số cuối SĐT để mở mã QR/OTP lấy hàng tại tủ khóa, hoặc tạo mã 1 lần ủy quyền cho người thân.",
          side: "top",
          align: "center",
          showButtons: ["previous", "next", "close"],
        },
      },
      {
        element: '[data-tour="track-details-section"]',
        waitForElement: 3000,
        popover: {
          title: "3. Chuỗi ảnh 4 mốc & Bảo vệ 24 giờ",
          description:
            "Mở chi tiết để đối chiếu ảnh niêm phong 4 mốc, xác nhận nguyên vẹn hoặc gọi Trợ lý AI ở góc dưới phải khi cần.",
          side: "top",
          align: "center",
          showButtons: ["previous", "next", "close"],
          doneBtnText: "Đã hiểu",
        },
      },
    ];

    const drv = createUniWayDriver({
      steps,
      onComplete: () => markTourComplete("receiver-track"),
      onSkip: () => {
        markWelcomed();
        markTourComplete("receiver-track");
      },
      onDestroyed: () => {
        driverRef.current = null;
      },
    });
    driverRef.current = drv;
    drv.drive(0);
  }, [markTourComplete, markWelcomed]);

  runnerRef.current = runTrackTour;

  useEffect(() => {
    const unregister = registerTourRunner("receiver-track", () => runnerRef.current());
    return unregister;
  }, [registerTourRunner]);

  useEffect(() => {
    return () => {
      driverRef.current?.destroy();
      driverRef.current = null;
    };
  }, []);

  // First-time quick 3-step guide for receivers (skip cleanly anytime)
  useEffect(() => {
    if (!hydrated || !ready || autoTriggeredRef.current) return;
    if (progress.completedTours.includes("receiver-track")) return;
    autoTriggeredRef.current = true;
    const t = window.setTimeout(() => runTrackTour(), 650);
    return () => window.clearTimeout(t);
  }, [hydrated, ready, progress.completedTours, runTrackTour]);

  return null;
}
