"use client";

import { driver, type Config, type DriveStep, type Driver, type PopoverDOM } from "driver.js";

/**
 * Attaches an always-accessible Vietnamese "Bỏ qua hướng dẫn" button inside every
 * driver.js popover footer (in addition to the × icon and Escape key).
 */
export function attachUniWaySkipButton(
  popover: PopoverDOM,
  driverObj: Driver,
  onSkip?: () => void
) {
  if (!popover.footer || popover.footer.querySelector(".uniway-tour-skip-btn")) {
    return;
  }
  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = "uniway-tour-skip-btn";
  skipBtn.textContent = "Bỏ qua";
  skipBtn.setAttribute("aria-label", "Bỏ qua hướng dẫn tân thủ");
  skipBtn.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    onSkip?.();
    driverObj.destroy();
  });
  popover.footerButtons.prepend(skipBtn);
}

/**
 * Checks whether the user prefers reduced motion on the client.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/**
 * Factory creating a UniWay Eco-Transit themed driver.js instance with:
 * - Spotlight lime-sprout glow (#BEF264) & Forest Canopy header (#0B3B2E)
 * - Automatic viewport centering on mobile 390px (never hidden behind bottom nav)
 * - Always-accessible Skip button + capture-phase Escape exit (even inside focused inputs)
 * - Gentle nudge when tapping outside the spotlighted target on action-driven steps
 */
export function createUniWayDriver(options: {
  steps: DriveStep[];
  onComplete?: () => void;
  onSkip?: () => void;
  onDestroyed?: (reason?: string) => void;
  extraConfig?: Partial<Config>;
}): Driver {
  const reduced = prefersReducedMotion();
  let completedNormally = false;
  let skippedHandled = false;
  let drvInstance: Driver | null = null;

  const triggerSkip = () => {
    if (skippedHandled || completedNormally) return;
    skippedHandled = true;
    options.onSkip?.();
  };

  // Capture-phase Escape listener so pressing Esc ALWAYS exits the tour, even when an <input> is focused
  const handleEscapeCapture = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    if (!drvInstance || !drvInstance.isActive()) return;
    e.preventDefault();
    e.stopPropagation();
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && typeof activeEl.blur === "function") {
      activeEl.blur();
    }
    triggerSkip();
    drvInstance.destroy();
  };

  if (typeof window !== "undefined") {
    window.addEventListener("keydown", handleEscapeCapture, { capture: true });
  }

  const cleanupEscape = () => {
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", handleEscapeCapture, { capture: true });
    }
  };

  const cfg: Config = {
    steps: options.steps,
    animate: !reduced,
    smoothScroll: !reduced,
    scrollIntoView: { block: "center", inline: "nearest" },
    allowClose: true,
    allowKeyboardControl: true,
    overlayColor: "#0b3b2e",
    overlayOpacity: 0.72,
    stagePadding: 8,
    stageRadius: 14,
    popoverOffset: 14,
    popoverClass: "uniway-tour-popover",
    showProgress: true,
    progressText: "Bước {{current}}/{{total}}",
    nextBtnText: "Tiếp theo",
    prevBtnText: "Quay lại",
    doneBtnText: "Hoàn tất",
    closeBtnLabel: "Đóng hướng dẫn",
    overlayClickBehavior: "none",
    onInteraction: (_el, step, opts) => {
      if (opts.region === "outside") {
        const hint =
          step.popover?.instruction ||
          "Hãy thao tác vào vùng đang được khoanh sáng màu xanh mầm chanh (hoặc bấm Bỏ qua / phím Esc).";
        opts.driver.nudge(hint);
        return false;
      }
    },
    onPopoverRender: (popover, opts) => {
      attachUniWaySkipButton(popover, opts.driver, triggerSkip);
      const stepRender = opts.state.activeStep?.popover?.onPopoverRender;
      if (stepRender) {
        stepRender(popover, opts);
      }
    },
    onDoneClick: (_el, _step, opts) => {
      completedNormally = true;
      options.onComplete?.();
      opts.driver.destroy();
    },
    onCloseClick: (_el, _step, opts) => {
      triggerSkip();
      opts.driver.destroy();
    },
    onDestroyed: (_el, _step, opts) => {
      cleanupEscape();
      if (opts.reason === "done" && !completedNormally) {
        completedNormally = true;
        options.onComplete?.();
      } else if (opts.reason === "escape" || opts.reason === "close") {
        triggerSkip();
      }
      options.onDestroyed?.(opts.reason);
    },
    ...options.extraConfig,
  };

  drvInstance = driver(cfg);
  return drvInstance;
}
