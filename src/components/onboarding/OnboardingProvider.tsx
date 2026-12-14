"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import "driver.js/dist/driver.css";
import "driver.js/dist/hints.css";
import "driver.js/dist/checklist.css";

export type TourId =
  | "student-first-trip"
  | "merchant-create-order"
  | "receiver-track"
  | "kiosk-unlock";

export interface OnboardingProgressState {
  welcomed: boolean;
  completedTours: TourId[];
  completedMissions: string[];
  dismissedHints: string[];
  badgeUnlocked: boolean;
}

const DEFAULT_PROGRESS: OnboardingProgressState = {
  welcomed: false,
  completedTours: [],
  completedMissions: [],
  dismissedHints: [],
  badgeUnlocked: false,
};

const STORAGE_PREFIX = "uniway_onboarding_v1_";

function makeStorageKey(role: string, userId: string): string {
  const safeRole = (role || "GUEST").toUpperCase();
  const safeId = userId || "guest";
  return `${STORAGE_PREFIX}${safeRole}_${safeId}`;
}

function readStoredProgress(key: string): OnboardingProgressState {
  if (typeof window === "undefined") return DEFAULT_PROGRESS;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return DEFAULT_PROGRESS;
    const parsed = JSON.parse(raw) as Partial<OnboardingProgressState>;
    return {
      welcomed: Boolean(parsed.welcomed),
      completedTours: Array.isArray(parsed.completedTours) ? parsed.completedTours : [],
      completedMissions: Array.isArray(parsed.completedMissions) ? parsed.completedMissions : [],
      dismissedHints: Array.isArray(parsed.dismissedHints) ? parsed.dismissedHints : [],
      badgeUnlocked: Boolean(parsed.badgeUnlocked),
    };
  } catch {
    return DEFAULT_PROGRESS;
  }
}

function writeStoredProgress(key: string, next: OnboardingProgressState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore private-browsing quota issues
  }
}

export function resolveTourIdForPath(pathname: string): TourId | null {
  if (pathname.startsWith("/student")) return "student-first-trip";
  if (pathname.startsWith("/merchant")) return "merchant-create-order";
  if (pathname.startsWith("/track/") && pathname.length > "/track/".length) {
    return "receiver-track";
  }
  if (pathname.startsWith("/kiosk")) return "kiosk-unlock";
  return null;
}

interface OnboardingContextValue {
  hydrated: boolean;
  role: string;
  userId: string;
  progress: OnboardingProgressState;
  currentPageTourId: TourId | null;
  setUserScope: (role: string, userId: string) => void;
  registerTourRunner: (tourId: TourId, runner: () => void) => () => void;
  startTour: (tourId?: TourId) => boolean;
  markWelcomed: () => void;
  markTourComplete: (tourId: TourId) => void;
  completeMission: (missionId: string) => void;
  dismissHint: (hintId: string) => void;
  unlockGreenBadge: () => void;
  resetAllTutorials: () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [hydrated, setHydrated] = useState(false);
  const [role, setRole] = useState<string>("GUEST");
  const [userId, setUserId] = useState<string>("guest");
  const [progress, setProgress] = useState<OnboardingProgressState>(DEFAULT_PROGRESS);
  const [pendingTourId, setPendingTourId] = useState<TourId | null>(null);

  const runnersRef = useRef<Map<TourId, () => void>>(new Map());
  const storageKey = useMemo(() => makeStorageKey(role, userId), [role, userId]);

  useEffect(() => {
    setHydrated(true);
  }, []);

  // Sync user scope from session cookie on mount / route change so guest & signed-in tours persist accurately
  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active) return;
        if (d?.user?.id && d?.user?.role) {
          setRole(String(d.user.role));
          setUserId(String(d.user.id));
        } else {
          setRole("GUEST");
          setUserId("guest");
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  // Reload progress whenever active user scope changes
  useEffect(() => {
    if (!hydrated) return;
    setProgress(readStoredProgress(storageKey));
  }, [hydrated, storageKey]);

  const setUserScope = useCallback((nextRole: string, nextUserId: string) => {
    setRole(nextRole || "GUEST");
    setUserId(nextUserId || "guest");
  }, []);

  const updateProgress = useCallback(
    (updater: (prev: OnboardingProgressState) => OnboardingProgressState) => {
      setProgress((prev) => {
        const next = updater(prev);
        writeStoredProgress(storageKey, next);
        return next;
      });
    },
    [storageKey]
  );

  const registerTourRunner = useCallback((tourId: TourId, runner: () => void) => {
    runnersRef.current.set(tourId, runner);
    return () => {
      if (runnersRef.current.get(tourId) === runner) {
        runnersRef.current.delete(tourId);
      }
    };
  }, []);

  const currentPageTourId = useMemo(() => resolveTourIdForPath(pathname), [pathname]);

  const startTour = useCallback(
    (explicitId?: TourId): boolean => {
      const targetId = explicitId ?? currentPageTourId;
      if (!targetId) return false;
      const runner = runnersRef.current.get(targetId);
      if (runner) {
        runner();
        return true;
      }
      setPendingTourId(targetId);
      return false;
    },
    [currentPageTourId]
  );

  // If a tour was requested just before a page finished registering its runner, launch it once mounted
  useEffect(() => {
    if (!pendingTourId) return;
    const timer = window.setTimeout(() => {
      const runner = runnersRef.current.get(pendingTourId);
      if (runner) {
        runner();
      }
      setPendingTourId(null);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [pendingTourId, pathname]);

  const markWelcomed = useCallback(() => {
    updateProgress((prev) => (prev.welcomed ? prev : { ...prev, welcomed: true }));
  }, [updateProgress]);

  const markTourComplete = useCallback(
    (tourId: TourId) => {
      updateProgress((prev) => ({
        ...prev,
        welcomed: true,
        completedTours: prev.completedTours.includes(tourId)
          ? prev.completedTours
          : [...prev.completedTours, tourId],
      }));
    },
    [updateProgress]
  );

  const completeMission = useCallback(
    (missionId: string) => {
      updateProgress((prev) => ({
        ...prev,
        completedMissions: prev.completedMissions.includes(missionId)
          ? prev.completedMissions
          : [...prev.completedMissions, missionId],
      }));
    },
    [updateProgress]
  );

  const dismissHint = useCallback(
    (hintId: string) => {
      updateProgress((prev) => ({
        ...prev,
        dismissedHints: prev.dismissedHints.includes(hintId)
          ? prev.dismissedHints
          : [...prev.dismissedHints, hintId],
      }));
    },
    [updateProgress]
  );

  const unlockGreenBadge = useCallback(() => {
    updateProgress((prev) => (prev.badgeUnlocked ? prev : { ...prev, badgeUnlocked: true }));
  }, [updateProgress]);

  const resetAllTutorials = useCallback(() => {
    if (typeof window !== "undefined") {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const k = window.localStorage.key(i);
          if (k && (k.startsWith(STORAGE_PREFIX) || k.startsWith("driver-checklist:"))) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => window.localStorage.removeItem(k));
      } catch {
        // ignore storage errors
      }
    }
    setProgress(DEFAULT_PROGRESS);
  }, []);

  const value = useMemo<OnboardingContextValue>(
    () => ({
      hydrated,
      role,
      userId,
      progress,
      currentPageTourId,
      setUserScope,
      registerTourRunner,
      startTour,
      markWelcomed,
      markTourComplete,
      completeMission,
      dismissHint,
      unlockGreenBadge,
      resetAllTutorials,
    }),
    [
      hydrated,
      role,
      userId,
      progress,
      currentPageTourId,
      setUserScope,
      registerTourRunner,
      startTour,
      markWelcomed,
      markTourComplete,
      completeMission,
      dismissHint,
      unlockGreenBadge,
      resetAllTutorials,
    ]
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding(): OnboardingContextValue {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error("useOnboarding must be used inside <OnboardingProvider>");
  }
  return ctx;
}
