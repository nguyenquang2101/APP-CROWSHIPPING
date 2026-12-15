"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { checklist, type Checklist } from "driver.js/checklist";
import { hints, type Hints } from "driver.js/hints";
import type { DriveStep, Driver } from "driver.js";
import { Award, Compass, Leaf, ShieldCheck, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOnboarding } from "@/components/onboarding/OnboardingProvider";
import { createUniWayDriver, prefersReducedMotion } from "@/components/onboarding/tour-utils";
import { EASE_OUT_EXPO } from "@/components/motion/MotionPrimitives";

interface StudentOnboardingLayerProps {
  userId: string;
  activeTab: "feed" | "trips" | "routes" | "wallet";
  hasSavedRoutes: boolean;
  onSwitchTab: (tab: "feed" | "trips" | "routes" | "wallet") => void;
  onStartPracticeOrder: () => void;
  onEndPracticeOrder: () => void;
  onShowToast: (msg: string) => void;
}

export function StudentOnboardingLayer({
  userId,
  activeTab,
  hasSavedRoutes,
  onSwitchTab,
  onStartPracticeOrder,
  onEndPracticeOrder,
  onShowToast,
}: StudentOnboardingLayerProps) {
  const {
    hydrated,
    progress,
    setUserScope,
    registerTourRunner,
    markWelcomed,
    markTourComplete,
    completeMission,
    dismissHint,
    unlockGreenBadge,
  } = useOnboarding();

  const reduce = useReducedMotion();
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [badgeCelebrationOpen, setBadgeCelebrationOpen] = useState(false);

  const launchTimer = useRef<number | undefined>(undefined);
  const driverRef = useRef<Driver | null>(null);
  const checklistRef = useRef<Checklist | null>(null);
  const hintsRef = useRef<Hints | null>(null);
  const runnerRef = useRef<() => void>(() => {});

  // Bind onboarding persistence to this specific student account
  useEffect(() => {
    if (userId) {
      setUserScope("STUDENT", userId);
    }
  }, [userId, setUserScope]);

  // Show the concise 1-screen Welcome Modal ONLY on first visit
  useEffect(() => {
    if (!hydrated || !userId) return;
    if (!progress.welcomed && !progress.completedTours.includes("student-first-trip")) {
      const t = window.setTimeout(() => setWelcomeOpen(true), 350);
      // Close welcome / victory modals with Escape key
  useEffect(() => {
    if (!welcomeOpen && !badgeCelebrationOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (welcomeOpen) {
        markWelcomed();
        setWelcomeOpen(false);
      }
      if (badgeCelebrationOpen) {
        setBadgeCelebrationOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [welcomeOpen, badgeCelebrationOpen, markWelcomed]);

  return () => window.clearTimeout(t);
    }
  }, [hydrated, userId, progress.welcomed, progress.completedTours]);

  // Auto-sync missions from real student actions
  useEffect(() => {
    if (!hydrated) return;
    if (hasSavedRoutes && !progress.completedMissions.includes("setup_route")) {
      completeMission("setup_route");
    }
  }, [hydrated, hasSavedRoutes, progress.completedMissions, completeMission]);

  useEffect(() => {
    if (!hydrated) return;
    if (activeTab === "wallet" && !progress.completedMissions.includes("check_wallet")) {
      completeMission("check_wallet");
    }
  }, [hydrated, activeTab, progress.completedMissions, completeMission]);

  // Launch the full 7-step Action-Driven Student Walkthrough (Practice-Safe!)
  const runStudentFirstTripTour = useCallback(() => {
    setWelcomeOpen(false);
    markWelcomed();

    // Clean any existing instance before starting
    driverRef.current?.destroy();
    checklistRef.current?.close();
    hintsRef.current?.close();

    // Inject safe practice order and focus Feed tab so Step 1..7 works 100% deterministically
    onStartPracticeOrder();
    onSwitchTab("feed");

    const steps: DriveStep[] = [
      {
        element: '[data-tour="student-route-filter"]',
        waitForElement: 4000,
        advanceOn: "click",
        popover: {
          title: "Chọn tuyến đi học quen thuộc",
          description:
            "Lọc nhanh đơn hàng dọc theo tuyến Metro 2A, Metro 3 hoặc Xe buýt bạn đi học mỗi ngày.",
          instruction: "Ấn vào 1 nút tuyến (ví dụ: Tất cả hoặc Metro 2A) để qua bước tiếp",
          side: "bottom",
          align: "start",
          showButtons: ["next", "close"],
          nextBtnText: "Tiếp theo",
        },
      },
      {
        element: '[data-tour="student-first-order-card"]',
        waitForElement: 4000,
        popover: {
          title: "Đọc nhanh 3 con số cốt lõi",
          description:
            "Đơn có nhãn Gợi ý cho Tân thủ luôn hiện rõ: Tiền công (+20.000đ), Cân nặng gọn ba lô (≤ 2 kg) và 0đ ứng tiền (không thu hộ).",
          side: "top",
          align: "center",
          showButtons: ["previous", "next", "close"],
          nextBtnText: "Xem nút nhận đơn",
        },
      },
      {
        element: '[data-tour="student-accept-order-btn"]',
        waitForElement: 4000,
        advanceOn: "click",
        advanceDelay: 220,
        popover: {
          title: "Ấn vào đây để nhận chuyến đầu tiên",
          description:
            "Đây là đơn luyện tập an toàn — bạn cứ bấm thử thoải mái mà không ảnh hưởng đơn thật hay số dư ví.",
          instruction: 'Ấn nút "Nhận chuyến luyện tập" đang được khoanh sáng',
          side: "top",
          align: "center",
          showButtons: ["previous", "close"],
        },
      },
      {
        element: '[data-tour="active-trip-locker-guide"]',
        waitForElement: 6000,
        advanceOn: {
          event: "click",
          when: (_el, _step, opts) => {
            const target = opts.event.target as Element | null;
            const clickedQrOrPickup = Boolean(target?.closest('[data-tour="active-trip-qr-btn"]'));
            if (!clickedQrOrPickup) {
              opts.driver.nudge(
                'Hãy bấm nút "Đã mở tủ lấy hàng (Luyện tập)" bên dưới ảnh lối vào nhé!'
              );
            }
            return clickedQrOrPickup;
          },
        },
        advanceDelay: 220,
        popover: {
          title: "Tìm vị trí tủ đi & Mở ngăn lấy hàng",
          description:
            "Xem ảnh cửa ra ga để tìm tủ trong 10 giây, sau đó mở mã QR/OTP tại Kiosk tủ để lấy gói hàng.",
          instruction: 'Bấm nút "Đã mở tủ lấy hàng (Luyện tập)" để sang bước kiểm tra tem',
          side: "top",
          align: "center",
          showButtons: ["close"],
        },
      },
      {
        element: '[data-tour="active-trip-pickup-photo"]',
        waitForElement: 6000,
        advanceOn: "click",
        advanceDelay: 240,
        popover: {
          title: "Chụp ảnh Mốc 2 bảo vệ bản thân",
          description:
            "Chụp rõ vỏ hộp & tem QR làm bằng chứng ban đầu. Nếu vỏ hộp móp hoặc ướt, bạn có quyền từ chối miễn phí không phạt!",
          instruction: "Bấm nút chụp / xác nhận tem nguyên vẹn đang phát sáng",
          side: "top",
          align: "center",
          showButtons: ["close"],
        },
      },
      {
        element: '[data-tour="active-trip-dropoff-section"]',
        waitForElement: 6000,
        advanceOn: {
          event: "click",
          when: (_el, _step, opts) => {
            const target = opts.event.target as Element | null;
            const clickedDrop = Boolean(target?.closest('[data-tour="active-trip-dropoff-btn"]'));
            if (!clickedDrop) {
              opts.driver.nudge(
                'Bấm nút "Xác nhận gửi tủ đích (+20.000đ)" để hoàn tất chuyến luyện tập!'
              );
            }
            return clickedDrop;
          },
        },
        advanceDelay: 240,
        popover: {
          title: "GPS tự động & Chốt ảnh Mốc 3 nạp tủ đích",
          description:
            "Định vị GPS tự nhận diện ga đi qua và tự tắt khi xong đơn. Bấm chốt gửi tủ đích để nhận thưởng!",
          instruction: 'Bấm nút "Xác nhận gửi tủ đích (+20.000đ)" ngay bên trong vùng sáng',
          side: "top",
          align: "center",
          showButtons: ["close"],
        },
      },
      {
        element: '[data-tour="student-wallet-tab"]',
        waitForElement: 5000,
        advanceOn: { event: "click", strict: false },
        popover: {
          title: "Chúc mừng! Mở khóa Tân thủ Giao Xanh",
          description:
            "Bạn đã nắm trọn quy trình giao tiện chuyến! Bấm sang tab Ví của tôi để xem thu nhập bù vé tháng Metro và lượng CO₂ đã giảm.",
          instruction: 'Chạm tab "Ví của tôi" hoặc bấm Hoàn tất',
          side: "top",
          align: "center",
          showButtons: ["next", "close"],
          doneBtnText: "Mở Ví & Hoàn tất",
          onNextClick: (_el, _step, opts) => {
            onSwitchTab("wallet");
            opts.driver.destroy();
            markTourComplete("student-first-trip");
            completeMission("first_trip");
            completeMission("check_wallet");
            unlockGreenBadge();
            onEndPracticeOrder();
            setBadgeCelebrationOpen(true);
          },
        },
      },
    ];

    window.clearTimeout(launchTimer.current);
    launchTimer.current = window.setTimeout(() => {
      const drv = createUniWayDriver({
        steps,
        onComplete: () => {
          markTourComplete("student-first-trip");
          completeMission("first_trip");
          completeMission("check_wallet");
          unlockGreenBadge();
          onEndPracticeOrder();
          onSwitchTab("wallet");
          setBadgeCelebrationOpen(true);
        },
        onSkip: () => {
          markWelcomed();
          onEndPracticeOrder();
          onShowToast("Đã tắt hướng dẫn tân thủ. Bạn có thể mở lại bất cứ lúc nào từ nút La bàn ở thanh trên.");
        },
        onDestroyed: () => {
          onEndPracticeOrder();
          driverRef.current = null;
        },
      });
      driverRef.current = drv;
      drv.drive(0);
    }, 180);
  }, [
    markWelcomed,
    onStartPracticeOrder,
    onSwitchTab,
    markTourComplete,
    completeMission,
    unlockGreenBadge,
    onEndPracticeOrder,
    onShowToast,
  ]);

  // Keep latest tour runner in ref so re-renders NEVER destroy an active walkthrough!
  runnerRef.current = runStudentFirstTripTour;

  // Register tour runner ONCE for Navbar replay button ("Hướng dẫn tân thủ")
  useEffect(() => {
    const unregister = registerTourRunner("student-first-trip", () => runnerRef.current());
    return unregister;
  }, [registerTourRunner]);

  // Destroy active tour ONLY when the Student page unmounts cleanly
  useEffect(() => {
    // Close welcome / victory modals with Escape key
  useEffect(() => {
    if (!welcomeOpen && !badgeCelebrationOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (welcomeOpen) {
        markWelcomed();
        setWelcomeOpen(false);
      }
      if (badgeCelebrationOpen) {
        setBadgeCelebrationOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [welcomeOpen, badgeCelebrationOpen, markWelcomed]);

  return () => {
      window.clearTimeout(launchTimer.current);
      driverRef.current?.destroy();
      driverRef.current = null;
    };
  }, []);

  // Mount driver.js/checklist ("Nhiệm vụ Tân thủ" widget, collapses into pill "Tân thủ: X/4")
  useEffect(() => {
    if (!hydrated || !userId) return;

    const cl = checklist({
      id: `uniway-student-missions-${userId}`,
      title: "Nhiệm vụ Tân thủ UniWay",
      description: "Hoàn thành 4 bước nhỏ để tự tin giao xanh cùng Metro & xe buýt.",
      launcherText: "Tân thủ",
      completeTitle: "Xuất sắc! Đã xong 4/4 nhiệm vụ",
      completeDescription: "Bạn đã sẵn sàng nhận đơn thật trên tuyến đi học Hà Nội!",
      completeLauncherText: "Tân thủ Giao Xanh",
      progressText: "{{done}}/{{total}} xong",
      launcherProgressText: "{{done}}/{{total}}",
      position: "bottom-left",
      className: "uniway-checklist",
      completed: progress.completedMissions,
      items: [
        {
          id: "setup_route",
          title: "1. Cài tuyến đi học quen thuộc",
          description: "Lưu tuyến Metro 2A/3 hoặc xe buýt để ưu tiên hiện đơn trùng đường.",
          completeWhen: () => hasSavedRoutes || progress.completedMissions.includes("setup_route"),
          action: (_item, { checklist: inst }) => {
            inst.close();
            onSwitchTab("routes");
            completeMission("setup_route");
          },
        },
        {
          id: "first_trip",
          title: "2. Nhận & hoàn thành chuyến đầu tiên",
          description: "Thực hành 7 bước tương tác trên đơn luyện tập an toàn (60 giây).",
          completeWhen: () =>
            progress.completedTours.includes("student-first-trip") ||
            progress.completedMissions.includes("first_trip"),
          action: (_item, { checklist: inst }) => {
            inst.close();
            runStudentFirstTripTour();
          },
        },
        {
          id: "check_wallet",
          title: "3. Mở Ví & xem lượng CO₂ tiết kiệm",
          description: "Theo dõi tiến độ bù vé tháng Metro 140.000đ và Hộ chiếu Xanh.",
          completeWhen: () =>
            activeTab === "wallet" || progress.completedMissions.includes("check_wallet"),
          action: (_item, { checklist: inst }) => {
            inst.close();
            onSwitchTab("wallet");
            completeMission("check_wallet");
          },
        },
        {
          id: "know_support",
          title: "4. Biết nơi gọi Trợ lý AI / Báo tủ kẹt",
          description: "Góc phải màn hình luôn có Trợ lý AI UniWay hỗ trợ 24/7.",
          completeWhen: () => progress.completedMissions.includes("know_support"),
          action: (_item, { checklist: inst }) => {
            inst.close();
            completeMission("know_support");
            const spot = createUniWayDriver({
              steps: [
                {
                  element: '[data-tour="copilot-launcher"]',
                  waitForElement: 2000,
                  popover: {
                    title: "Trợ lý AI & Hỗ trợ sự cố 24/7",
                    description:
                      "Bấm nút này bất cứ lúc nào cần hỏi đường vào tủ hoặc soạn báo lỗi kẹt ngăn gửi điều hành.",
                    side: "top",
                    align: "end",
                    showButtons: ["next"],
                    doneBtnText: "Đã nắm rõ",
                  },
                },
              ],
            });
            spot.drive(0);
          },
        },
      ],
    });

    checklistRef.current = cl;
    cl.show();

    // Close welcome / victory modals with Escape key
  useEffect(() => {
    if (!welcomeOpen && !badgeCelebrationOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (welcomeOpen) {
        markWelcomed();
        setWelcomeOpen(false);
      }
      if (badgeCelebrationOpen) {
        setBadgeCelebrationOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [welcomeOpen, badgeCelebrationOpen, markWelcomed]);

  return () => {
      cl.hide();
      checklistRef.current = null;
    };
  }, [
    hydrated,
    userId,
    hasSavedRoutes,
    activeTab,
    progress.completedMissions,
    progress.completedTours,
    onSwitchTab,
    completeMission,
    runStudentFirstTripTour,
  ]);

  // Mount non-blocking driver.js/hints beacons on secondary controls (auto-dismiss after 1 view)
  useEffect(() => {
    if (!hydrated || !userId || welcomeOpen) return;

    const reduced = prefersReducedMotion();
    const activeHints = [
      {
        id: "hint-bundling",
        element: '[data-tour="student-bundling-bar"]',
        beacon: {
          side: "top" as const,
          align: "end" as const,
          animate: !reduced,
          className: "uniway-hint-beacon",
          offsetX: -12,
          offsetY: 4,
        },
        popover: {
          title: "Mẹo gộp đơn cùng tuyến",
          description:
            "Bạn có thể nhận đồng thời tối đa 3 đơn cùng tuyến (tổng ≤ 2 kg) để nhân đôi thu nhập trên cùng 1 chuyến xe buýt/Metro.",
          side: "bottom" as const,
          align: "center" as const,
          buttonText: "Đã hiểu",
        },
      },
      {
        id: "hint-ai-copilot",
        element: '[data-tour="copilot-launcher"]',
        beacon: {
          side: "top" as const,
          align: "start" as const,
          animate: !reduced,
          className: "uniway-hint-beacon",
          offsetX: 6,
          offsetY: 4,
        },
        popover: {
          title: "Trợ lý AI UniWay 24/7",
          description:
            "Cần hỏi lối vào tủ khóa hoặc báo lỗi kẹt ngăn? Chạm nút này để Trợ lý AI hỗ trợ ngay lập tức.",
          side: "top" as const,
          align: "end" as const,
          buttonText: "Đã hiểu",
        },
      },
    ].filter((h) => !progress.dismissedHints.includes(h.id));

    if (activeHints.length === 0) return;

    const timer = window.setTimeout(() => {
      const h = hints({
        hints: activeHints,
        overlay: false,
        popoverClass: "uniway-tour-popover",
        onDismiss: (_el, hint) => {
          if (hint.id) {
            dismissHint(hint.id);
            if (hint.id === "hint-ai-copilot") {
              completeMission("know_support");
            }
          }
        },
      });
      hintsRef.current = h;
      h.show();
    }, 650);

    // Close welcome / victory modals with Escape key
  useEffect(() => {
    if (!welcomeOpen && !badgeCelebrationOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (welcomeOpen) {
        markWelcomed();
        setWelcomeOpen(false);
      }
      if (badgeCelebrationOpen) {
        setBadgeCelebrationOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [welcomeOpen, badgeCelebrationOpen, markWelcomed]);

  return () => {
      window.clearTimeout(timer);
      hintsRef.current?.hide();
      hintsRef.current = null;
    };
  }, [hydrated, userId, welcomeOpen, activeTab, progress.dismissedHints, dismissHint, completeMission]);

  // Close welcome / victory modals with Escape key
  useEffect(() => {
    if (!welcomeOpen && !badgeCelebrationOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (welcomeOpen) {
        markWelcomed();
        setWelcomeOpen(false);
      }
      if (badgeCelebrationOpen) {
        setBadgeCelebrationOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [welcomeOpen, badgeCelebrationOpen, markWelcomed]);

  return (
    <>
      {/* 1. First-Time Welcome Modal (Single concise screen) */}
      <AnimatePresence>
        {welcomeOpen && (
          <motion.div
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduce ? undefined : { opacity: 0 }}
            className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#0B3B2E]/65 backdrop-blur-[2px] p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="uw-welcome-title"
          >
            <motion.div
              initial={reduce ? false : { opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
              className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl border border-emerald-200 bg-white shadow-2xl"
            >
              <div className="uw-canopy-card rounded-none px-6 py-5 relative">
                <button
                  type="button"
                  onClick={() => {
                    markWelcomed();
                    setWelcomeOpen(false);
                  }}
                  aria-label="Đóng hộp chào mừng"
                  className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-emerald-100 hover:bg-white/25"
                >
                  <X className="h-4 w-4" />
                </button>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#BEF264]/20 border border-[#BEF264]/60 px-2.5 py-0.5 text-[11px] font-bold text-[#BEF264]">
                  <Sparkles className="h-3.5 w-3.5" />
                  Hướng dẫn tân thủ · 60 giây
                </span>
                <h2
                  id="uw-welcome-title"
                  className="mt-2 font-display text-xl font-extrabold text-white leading-snug"
                >
                  Chào tân thủ UniWay!
                </h2>
              </div>

              <div className="p-6 space-y-4">
                <p className="text-sm text-foreground leading-relaxed">
                  Hãy cùng thực hành <strong>1 chuyến giao hàng mẫu trong 60 giây</strong> để nắm
                  chắc cách nhận đơn, mở tủ và nhận{" "}
                  <strong className="text-brand">20.000đ</strong>.
                </p>

                <div className="rounded-2xl border border-emerald-200/80 bg-brand-soft/70 p-3.5 flex items-start gap-2.5 text-xs text-brand-deep">
                  <ShieldCheck className="h-4 w-4 text-brand shrink-0 mt-0.5" />
                  <span>
                    <strong>Luyện tập an toàn 100%:</strong> Dùng đơn hàng mẫu riêng biệt, không ảnh
                    hưởng tiền thật hay đơn thật của cửa hàng.
                  </span>
                </div>

                <div className="space-y-2.5 pt-1">
                  <Button
                    type="button"
                    size="lg"
                    onClick={runStudentFirstTripTour}
                    className="w-full min-h-[48px] bg-[#065F46] hover:bg-[#044E3A] text-white font-bold"
                  >
                    <Compass className="h-4 w-4" />
                    <span>Bắt đầu hướng dẫn tân thủ</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={() => {
                      markWelcomed();
                      setWelcomeOpen(false);
                    }}
                    className="w-full min-h-[44px] text-muted-foreground"
                  >
                    Tôi đã biết cách dùng (Bỏ qua)
                  </Button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 2. Step 7 Victory Celebration Modal — "Tân thủ Giao Xanh" Badge */}
      <AnimatePresence>
        {badgeCelebrationOpen && (
          <motion.div
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduce ? undefined : { opacity: 0 }}
            className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#0B3B2E]/65 backdrop-blur-[2px] p-4"
            role="dialog"
            aria-modal="true"
          >
            <motion.div
              initial={reduce ? false : { opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.26, ease: EASE_OUT_EXPO }}
              className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl border border-emerald-200 bg-white shadow-2xl text-center p-6 space-y-4"
            >
              <div className="mx-auto h-20 w-20 rounded-2xl overflow-hidden border-2 border-[#BEF264] shadow-md bg-[#0B3B2E]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/illustrations/green-passport-badge.jpg"
                  alt="Huy hiệu Tân thủ Giao Xanh"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft text-brand border border-emerald-200 px-3 py-1 text-xs font-bold">
                  <Award className="h-3.5 w-3.5" />
                  Mở khóa huy hiệu: Tân thủ Giao Xanh
                </span>
                <h3 className="font-display text-xl font-extrabold text-foreground pt-1">
                  Bạn đã sẵn sàng ra quân!
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Bạn đã thực hành xong trọn bộ 7 bước nhận đơn, kiểm tra tem 4 mốc và chốt tủ đích.
                </p>
              </div>
              <div className="rounded-xl bg-background border border-border p-3 text-xs text-muted-foreground flex items-center justify-center gap-2">
                <Leaf className="h-4 w-4 text-brand shrink-0" />
                <span>Mỗi chuyến giao tiện đường giúp Hà Nội giảm ~0,48 kg CO₂.</span>
              </div>
              <Button
                type="button"
                size="lg"
                onClick={() => {
                  setBadgeCelebrationOpen(false);
                  onSwitchTab("feed");
                }}
                className="w-full bg-[#065F46] hover:bg-[#044E3A] text-white font-bold"
              >
                Bắt đầu nhận đơn thật ngay
              </Button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
