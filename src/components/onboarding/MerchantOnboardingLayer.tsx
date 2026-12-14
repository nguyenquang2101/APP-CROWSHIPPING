"use client";

import React, { useCallback, useEffect, useRef } from "react";
import type { DriveStep, Driver } from "driver.js";
import { Compass, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOnboarding } from "@/components/onboarding/OnboardingProvider";
import { createUniWayDriver } from "@/components/onboarding/tour-utils";

interface MerchantOnboardingLayerProps {
  userId: string;
  onSwitchToCreate: () => void;
  onShowToast: (msg: string) => void;
}

export function MerchantOnboardingLayer({
  userId,
  onSwitchToCreate,
  onShowToast,
}: MerchantOnboardingLayerProps) {
  const {
    hydrated,
    progress,
    setUserScope,
    registerTourRunner,
    markWelcomed,
    markTourComplete,
  } = useOnboarding();

  const launchTimer = useRef<number | undefined>(undefined);
  const driverRef = useRef<Driver | null>(null);
  const runnerRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (userId) {
      setUserScope("MERCHANT", userId);
    }
  }, [userId, setUserScope]);

  const runMerchantCreateTour = useCallback(() => {
    markWelcomed();
    driverRef.current?.destroy();
    onSwitchToCreate();

    const steps: DriveStep[] = [
      {
        element: '[data-tour="merchant-ai-paste"]',
        waitForElement: 5000,
        popover: {
          title: "1. Dán tin nhắn tạo đơn bằng AI",
          description:
            "Bấm mở hộp này để dán tin nhắn khách từ Zalo/Facebook — AI sẽ tự điền tên món, SĐT và gợi ý tủ gần khách nhất.",
          side: "bottom",
          align: "start",
          showButtons: ["next", "close"],
          nextBtnText: "Tiếp theo",
        },
      },
      {
        element: '[data-tour="merchant-locker-selectors"]',
        waitForElement: 4000,
        popover: {
          title: "2. Chọn Tủ gửi & Tủ nhận",
          description:
            "Chọn điểm nạp hàng gần cửa hàng và điểm tủ đích gần khách nhận (giữ hàng miễn phí 48 giờ).",
          side: "bottom",
          align: "center",
          showButtons: ["previous", "next", "close"],
        },
      },
      {
        element: '[data-tour="merchant-weight-input"]',
        waitForElement: 4000,
        advanceOn: {
          event: ["input", "change"],
          when: (el, _step, opts) => {
            const val = parseFloat((el as HTMLInputElement).value);
            if (Number.isNaN(val) || val <= 0) return false;
            if (val > 2) {
              opts.driver.nudge(
                "UniWay chỉ nhận kiện tối đa 2 kg để sinh viên mang gọn trên Metro/buýt nhé!"
              );
              return false;
            }
            return true;
          },
        },
        popover: {
          title: "3. Nhập cân nặng kiện hàng (≤ 2 kg)",
          description:
            "Thử nhập cân nặng kiện hàng (tối đa 2,0 kg). Nếu bạn nhập vượt quá 2 kg, hệ thống sẽ nhắc nhẹ ngay lập tức!",
          instruction: "Nhập cân nặng ≤ 2 kg (hoặc thử nhập 2.5 để xem cảnh báo)",
          side: "bottom",
          align: "start",
          showButtons: ["previous", "next", "close"],
          onNextClick: (el, _step, opts) => {
            const val = parseFloat((el as HTMLInputElement | undefined)?.value ?? "0");
            if (Number.isNaN(val) || val <= 0 || val > 2) {
              opts.driver.nudge(
                "UniWay chỉ nhận kiện tối đa 2 kg để sinh viên mang gọn trên Metro/buýt nhé!"
              );
              return;
            }
            opts.driver.moveNext();
          },
        },
      },
      {
        element: '[data-tour="merchant-packaging-checklist"]',
        waitForElement: 4000,
        popover: {
          title: "4. Tick xác nhận đóng gói chống sốc",
          description:
            "Xác nhận hộp carton cứng, chèn chống sốc kín và không chứa hàng cấm/dễ cháy nổ để kích hoạt gói bảo vệ 4 mốc ảnh.",
          side: "top",
          align: "center",
          showButtons: ["previous", "next", "close"],
        },
      },
      {
        element: '[data-tour="merchant-submit-btn"]',
        waitForElement: 4000,
        popover: {
          title: "5. Tạo đơn & Lấy mã gửi tủ",
          description:
            "Bấm nút này để tạm giữ cước an toàn (0đ COD) và nhận ngay phiếu tem niêm phong QR để nạp vào tủ đi.",
          side: "top",
          align: "center",
          showButtons: ["previous", "next", "close"],
          doneBtnText: "Hoàn tất hướng dẫn",
        },
      },
    ];

    window.clearTimeout(launchTimer.current);
    launchTimer.current = window.setTimeout(() => {
      const drv = createUniWayDriver({
        steps,
        onComplete: () => {
          markTourComplete("merchant-create-order");
          onShowToast("Đã hoàn tất hướng dẫn tạo đơn 5 bước! Bạn có thể tạo đơn ngay bây giờ.");
        },
        onSkip: () => {
          markWelcomed();
        },
        onDestroyed: () => {
          driverRef.current = null;
        },
      });
      driverRef.current = drv;
      drv.drive(0);
    }, 220);
  }, [markWelcomed, onSwitchToCreate, markTourComplete, onShowToast]);

  runnerRef.current = runMerchantCreateTour;

  useEffect(() => {
    const unregister = registerTourRunner("merchant-create-order", () => runnerRef.current());
    return unregister;
  }, [registerTourRunner]);

  useEffect(() => {
    return () => {
      window.clearTimeout(launchTimer.current);
      driverRef.current?.destroy();
      driverRef.current = null;
    };
  }, []);

  if (!hydrated || progress.welcomed || progress.completedTours.includes("merchant-create-order")) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-emerald-200 bg-brand-soft/85 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#065F46] text-white">
          <Compass className="h-4 w-4" />
        </span>
        <p className="text-foreground leading-snug">
          <strong>Lần đầu gửi hàng qua UniWay?</strong> Xem nhanh 5 bước tạo đơn chuẩn ≤ 2 kg &amp;
          xuất tem QR trong 30 giây.
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Button
          type="button"
          size="sm"
          onClick={runMerchantCreateTour}
          className="h-9 bg-[#065F46] hover:bg-[#044E3A] text-white text-xs font-bold"
        >
          Hướng dẫn tạo đơn (5 bước)
        </Button>
        <button
          type="button"
          onClick={markWelcomed}
          aria-label="Ẩn gợi ý hướng dẫn"
          className="uw-icon h-8 w-8"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
