"use client";
import { usePickupOrigin } from "@/components/student/usePickupOrigin";
import { PulseProvider } from "@/components/student/TransitPulse";
import { RetryLoad } from "@/components/ui/RetryLoad";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { SlidersHorizontal } from "lucide-react";
import {
  AnimatedNumber,
  PulseBeacon,
  SlideTabs,
  SpringProgressBar,
  StepTransition,
} from "@/components/motion/MotionPrimitives";
import Link from "next/link";
import { OrderFeedTab } from "@/components/student/OrderFeedTab";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";

const StudentTabSkeleton = () => (
  <div className="space-y-3 py-4">
    <div className="h-24 rounded-2xl bg-secondary animate-pulse" />
    <div className="h-64 rounded-2xl bg-secondary animate-pulse" />
  </div>
);

const ActiveTripsTab = dynamic(
  () => import("@/components/student/ActiveTripsTab").then((m) => m.ActiveTripsTab),
  { loading: StudentTabSkeleton }
);
const RoutesTab = dynamic(
  () => import("@/components/student/RoutesTab").then((m) => m.RoutesTab),
  { loading: StudentTabSkeleton }
);
const WalletGreenTab = dynamic(
  () => import("@/components/student/WalletGreenTab").then((m) => m.WalletGreenTab),
  { loading: StudentTabSkeleton }
);
import { UniWayCopilotDrawer, type CopilotDraftIssue } from "@/components/ai/UniWayCopilotDrawer";
import { StudentOnboardingLayer } from "@/components/onboarding/StudentOnboardingLayer";
import {
  createPracticeStudentOrder,
  PRACTICE_ORDER_ID,
} from "@/components/onboarding/practice-order";
import {
  saveOfflineActiveTrips,
  loadOfflineActiveTripsSync,
  type OfflineTripsSnapshot,
} from "@/lib/offline-cache";
import type {
  StudentDashboardData,
  StudentOrderItem,
  WarmGlowPayload,
} from "@/components/student/types";
import type { MapLocker } from "@/components/map/HanoiTransitMap";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/utils";
import { getTrustTierSpec, PROTECTION_LIMITS } from "@/lib/protection";
import {
  Compass,
  PackageCheck,
  Route,
  Wallet,
  ShieldCheck,
  Power,
  Sparkles,
  ShieldAlert,
  CheckCircle2,
  GraduationCap,
  WifiOff,
  Scale,
  X,
  ArrowRight,
  HardDriveDownload,
  Award,
  Flame,
  Camera,
  Train,
  Bus,
  Layers,
  Hand,
} from "lucide-react";

type TabId = "feed" | "trips" | "routes" | "wallet";

const ONBOARDING_STORAGE_KEY = "uniway_student_onboarding_dismissed_v1";

export default function StudentPortal({
  initialAccess,
  allowDemoPhotos,
}: {
  initialAccess: boolean;
  allowDemoPhotos: boolean;
}) {
  const [data, setData] = useState<StudentDashboardData | null>(null);
  const [lockers, setLockers] = useState<MapLocker[]>([]);
  const [loading, setLoading] = useState(initialAccess);
  const [authError, setAuthError] = useState(!initialAccess);
  const [acceptedId, setAcceptedId] = useState<string>();
  const [activeTab, setActiveTab] = useState<TabId>("feed");
  const [toast, setToast] = useState<string | null>(null);
  const [togglingAvail, setTogglingAvail] = useState(false);
  const origin = usePickupOrigin(data?.user.isAvailable);
  const loadVersion = React.useRef(0);
  const [loadNotice, setLoadNotice] = useState("");
  const [incomingChat, setIncomingChat] = useState<string>();
  const [savingPref, setSavingPref] = useState(false);
  const [savingShift, setSavingShift] = useState(false);

  // Offline status & cached trips
  const [isOffline, setIsOffline] = useState(false);
  const [offlineSnapshot, setOfflineSnapshot] = useState<OfflineTripsSnapshot | null>(null);

  // Safe client-only practice order state for interactive 7-step onboarding
  const [practiceStage, setPracticeStage] = useState<
    null | "FEED" | "MATCHED" | "PICKED_UP" | "IN_TRANSIT"
  >(null);

  // 3-step onboarding card (dismissible, persisted in localStorage)
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);

  // Warm Glow Celebration Modal
  const [warmGlow, setWarmGlow] = useState<WarmGlowPayload | null>(null);

  // Emergency / Insurance Incident Bottom Sheet
  const [incidentOrder, setIncidentOrder] = useState<StudentOrderItem | null>(null);
  const [incidentType, setIncidentType] = useState("WEATHER_EMERGENCY");
  const [incidentDesc, setIncidentDesc] = useState("");
  const [incidentPhotoUrl, setIncidentPhotoUrl] = useState("");
  const [sealIntact, setSealIntact] = useState(true);
  const [submittingIncident, setSubmittingIncident] = useState(false);

  useEffect(() => {
    try {
      const dismissed = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
      if (!dismissed) setShowOnboarding(true);
    } catch {
      // ignore
    }

    const syncOnlineStatus = () => setIsOffline(!navigator.onLine);
    syncOnlineStatus();
    window.addEventListener("online", syncOnlineStatus);
    window.addEventListener("offline", syncOnlineStatus);

    const cached = loadOfflineActiveTripsSync();
    if (cached) setOfflineSnapshot(cached);

    return () => {
      window.removeEventListener("online", syncOnlineStatus);
      window.removeEventListener("offline", syncOnlineStatus);
    };
  }, []);

  const loadData = useCallback(async () => {
    const version = ++loadVersion.current;
    try {
      const [dashRes, lockerRes] = await Promise.all([
        fetch("/api/student/dashboard", { cache: "no-store" }),
        fetch("/api/lockers", { cache: "no-store" }),
      ]);
      if (version !== loadVersion.current) return;
      if (dashRes.status === 401 || dashRes.status === 403) {
        setAuthError(true);
        setLoading(false);
        return;
      }
      const dashJson = await dashRes.json();
      const lockerJson = await lockerRes.json();
      if (version !== loadVersion.current) return;
      setLoadNotice(
        dashRes.ok && lockerRes.ok ? "" : "Chưa cập nhật được dữ liệu. Hãy thử tải lại.",
      );
      if (dashRes.ok) {
        setAuthError(false);
        setIsOffline(false);
        setData(dashJson);
        void saveOfflineActiveTrips(
          dashJson.user.id,
          dashJson.user.fullName,
          dashJson.activeOrders ?? [],
        );
        setOfflineSnapshot({
          userId: dashJson.user.id,
          userName: dashJson.user.fullName,
          savedAt: new Date().toISOString(),
          trips: dashJson.activeOrders ?? [],
        });
      }
      if (lockerRes.ok) {
        setLockers(lockerJson.lockers ?? []);
      }
    } catch {
      // Network offline fallback: hydrate cached active trips so QR/OTP remain usable
      if (version !== loadVersion.current) return;
      setIsOffline(true);
      const cached = loadOfflineActiveTripsSync();
      if (cached) {
        setOfflineSnapshot(cached);
        setActiveTab("trips");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialAccess) void loadData();
  }, [initialAccess, loadData]);

  useEffect(() => {
    if (!data) return;
    const url = new URL(window.location.href);
    const id = url.searchParams.get("chat");
    if (!id) return;
    url.searchParams.delete("chat");
    history.replaceState(history.state, "", url.toString());
    if (data.activeOrders.some((order) => order.id === id)) {
      setAcceptedId(id);
      setIncomingChat(id);
      setActiveTab("trips");
    } else {
      setLoadNotice("Cuộc trò chuyện đã kết thúc hoặc đơn đã chuyển chặng.");
    }
  }, [data]);

  useEffect(() => {
    if (
      !data?.user.isAvailable ||
      activeTab !== "feed" ||
      practiceStage ||
      togglingAvail ||
      isOffline ||
      authError
    )
      return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadData();
    }, 45000);
    return () => window.clearInterval(timer);
  }, [
    data?.user.isAvailable,
    activeTab,
    practiceStage,
    togglingAvail,
    isOffline,
    authError,
    loadData,
  ]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 5000);
  }, []);

  const handleOnboardingSwitchTab = useCallback((tab: TabId) => {
    setActiveTab(tab);
    window.scrollTo(0, 0);
  }, []);

  const handleStartPracticeOrder = useCallback(() => {
    setPracticeStage("FEED");
  }, []);

  const handleEndPracticeOrder = useCallback(() => {
    setPracticeStage(null);
  }, []);

  function dismissOnboarding() {
    setShowOnboarding(false);
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    } catch {
      // ignore
    }
  }

  async function handleQuickDemoStudent() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "STUDENT" }),
      });
      if (!res.ok) {
        setLoadNotice("Không thể bật chế độ dùng thử sinh viên. Vui lòng thử lại.");
        setLoading(false);
        return;
      }
      await loadData();
    } catch {
      setLoadNotice("Mất kết nối mạng khi chuyển sang chế độ dùng thử.");
      setLoading(false);
    }
  }

  async function handleToggleAvailability() {
    if (!data) return;
    loadVersion.current++;
    setTogglingAvail(true);
    try {
      const res = await fetch("/api/student/availability", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isAvailable: !data.user.isAvailable }),
      });
      const json = await res.json();
      if (res.ok) {
        setData((prev) =>
          prev ? { ...prev, user: { ...prev.user, isAvailable: json.user.isAvailable } } : prev,
        );
        showToast(json.message);
        if (json.user.isAvailable) {
          await loadData();
        }
      } else setLoadNotice(json.error || "Chưa đổi được trạng thái nhận đơn.");
    } catch {
      setLoadNotice("Chưa đổi được trạng thái. Vui lòng kiểm tra kết nối.");
    } finally {
      setTogglingAvail(false);
    }
  }

  async function handleTogglePreference(
    field: "autoSuggestBundling" | "manualAcceptMode",
    nextVal: boolean,
  ) {
    if (!data) return;
    setSavingPref(true);
    try {
      const res = await fetch("/api/student/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: nextVal }),
      });
      const json = await res.json();
      if (res.ok) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                user: {
                  ...prev.user,
                  autoSuggestBundling: json.user.autoSuggestBundling,
                  manualAcceptMode: json.user.manualAcceptMode,
                },
              }
            : prev,
        );
        showToast(json.message);
        await loadData();
      } else {
        setLoadNotice(json.error || "Chưa cập nhật được chế độ ghép đơn.");
      }
    } catch {
      setLoadNotice("Mất kết nối khi lưu cài đặt ghép đơn.");
    } finally {
      setSavingPref(false);
    }
  }

  async function handleSetPriorityShift(lineCode: "2A" | "3" | "BUS" | null) {
    if (!data) return;
    setSavingShift(true);
    try {
      const res = await fetch("/api/student/shift", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineCode }),
      });
      const json = await res.json();
      if (res.ok) {
        showToast(json.message);
        await loadData();
      } else {
        setLoadNotice(json.error || "Chưa đổi được ca ưu tiên trên tuyến.");
      }
    } catch {
      setLoadNotice("Mất kết nối khi cập nhật ca ưu tiên.");
    } finally {
      setSavingShift(false);
    }
  }

  async function handleSubmitIncident(e: React.FormEvent) {
    e.preventDefault();
    if (!incidentOrder) return;
    setSubmittingIncident(true);
    try {
      const res = await fetch("/api/incidents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: incidentOrder.id,
          type: incidentType,
          description: incidentDesc,
          sealIntact,
          photoUrl: incidentPhotoUrl || null,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setIncidentOrder(null);
        setIncidentDesc("");
        setIncidentPhotoUrl("");
        showToast(json.message);
        await loadData();
      } else {
        alert(json.error || "Không thể gửi báo cáo sự cố");
      }
    } finally {
      setSubmittingIncident(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto max-w-5xl px-4 py-12 space-y-4">
          <div className="h-24 rounded-2xl bg-secondary animate-pulse" />
          <div className="h-64 rounded-2xl bg-secondary animate-pulse" />
        </div>
      </div>
    );
  }

  // Offline-only fallback shell when page was opened without internet but cached active trips exist
  if (!data && isOffline && offlineSnapshot && offlineSnapshot.trips.length > 0) {
    return (
      <div className="min-h-screen bg-background pb-16">
        <main className="mx-auto max-w-4xl px-3 sm:px-4 pt-4 space-y-4">
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-950 flex items-center gap-2 shadow-sm">
            <WifiOff className="h-4 w-4 text-amber-800 shrink-0" />
            <span>
              Mất kết nối · Mã mở tủ đã lưu lúc{" "}
              {new Date(offlineSnapshot.savedAt).toLocaleTimeString("vi-VN")}
            </span>
          </div>
          <ActiveTripsTab
            orders={offlineSnapshot.trips}
            isOffline
            onRefresh={loadData}
            onWarmGlow={setWarmGlow}
            onOpenIncident={setIncidentOrder}
          />
        </main>
      </div>
    );
  }

  if (!data && !authError)
    return (
      <RetryLoad
        onRetry={() => {
          setLoading(true);
          void loadData();
        }}
      />
    );
  if (authError || !data) {
    return (
      <div className="min-h-screen bg-background">
        <main className="mx-auto max-w-lg px-4 py-14">
          <Card className="border-t-[3px] border-t-brand overflow-hidden">
            <div className="h-40 bg-[#E7F7F0] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/illustrations/hanoi-student-transit.jpg"
                alt="Sinh viên đi Metro Hà Nội cùng UniWay"
                className="h-full w-full object-cover"
              />
            </div>
            <CardContent className="p-6 text-center space-y-4">
              <div className="h-12 w-12 rounded-2xl bg-brand-soft text-brand flex items-center justify-center mx-auto border border-emerald-200/80">
                <GraduationCap className="h-6 w-6" />
              </div>
              <h1 className="font-display text-xl font-bold text-foreground">
                Đăng nhập Sinh viên UniWay
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Nhận đơn nhỏ ≤ 2 kg đúng tuyến Xe buýt &amp; Metro đi học hằng ngày — 0đ ứng tiền,
                chủ động thời gian.
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
                <Button onClick={handleQuickDemoStudent} className="min-h-[48px]">
                  <Sparkles className="h-4 w-4" />
                  Dùng thử vai sinh viên
                </Button>
                <Button asChild variant="outline" className="min-h-[48px]">
                  <Link href="/login">Đăng nhập / Đăng ký</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  const bundling = data.bundling ?? {
    activeCount: data.activeOrders.length,
    maxCount: 3,
    currentWeightKg: Number(data.activeOrders.reduce((s, o) => s + o.weightKg, 0).toFixed(2)),
    maxWeightKg: 2.0,
    remainingWeightKg: Number(
      Math.max(0, 2.0 - data.activeOrders.reduce((s, o) => s + o.weightKg, 0)).toFixed(2),
    ),
    canAddMoreCount: Math.max(0, 3 - data.activeOrders.length),
    suggestedExtraRewardVnd: 18000,
  };
  const weightPct = Math.min(
    100,
    Math.round((bundling.currentWeightKg / bundling.maxWeightKg) * 100),
  );
  const trustSpec = getTrustTierSpec(data.trustSummary?.trustTier ?? data.user.trustTier);
  const streakCount = data.trustSummary?.safeDeliveryStreak ?? data.user.safeDeliveryStreak ?? 0;
  const streakTarget = data.trustSummary?.streakTarget ?? PROTECTION_LIMITS.SAFE_STREAK_TARGET;
  const streakBonusVnd = PROTECTION_LIMITS.SAFE_STREAK_BONUS_VND;
  const pendingBal = data.trustSummary?.pendingBalance ?? data.user.pendingBalance ?? 0;

  const tabs = [
    {
      key: "feed",
      label: "Tìm đơn",
      icon: Compass,
      dot: data.feedOrders.length > 0 && activeTab !== "feed",
      count: data.feedOrders.length,
    },
    {
      key: "trips",
      label: "Đang giao",
      icon: PackageCheck,
      dot: data.activeOrders.length > 0,
      count: data.activeOrders.length,
    },
    {
      key: "routes",
      label: "Lịch đi học",
      icon: Route,
      count: data.routes.filter((r) => r.isActive).length,
    },
    {
      key: "wallet",
      label: "Ví của tôi",
      icon: Wallet,
      dot: pendingBal > 0,
      dataTour: "student-wallet-tab",
    },
  ] satisfies Parameters<typeof SlideTabs<TabId>>[0]["items"];

  const displayFeedOrders =
    practiceStage === "FEED"
      ? [createPracticeStudentOrder("CREATED"), ...data.feedOrders]
      : data.feedOrders;

  const displayActiveOrders =
    practiceStage === "MATCHED" || practiceStage === "PICKED_UP" || practiceStage === "IN_TRANSIT"
      ? [createPracticeStudentOrder(practiceStage), ...data.activeOrders]
      : data.activeOrders;

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-background pb-28 md:pb-12">
      <main className="mx-auto w-full max-w-5xl min-w-0 space-y-4 px-4 pt-5">
        <SlideTabs
          variant="bottom"
          label="Giao hàng"
          items={tabs}
          value={activeTab}
          onChange={(key) => {
            setActiveTab(key);
            window.scrollTo(0, 0);
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <span className="truncate">{data.user.fullName}</span>
              <span>·</span>
              <span className="font-semibold text-brand">
                <AnimatedNumber value={data.user.walletBalance} />
              </span>
            </p>
            <h1 className="mt-0.5 font-display text-[23px] font-bold tracking-tight text-foreground sm:text-3xl">
              {activeTab === "feed"
                ? "Đơn tiện đường"
                : tabs.find((t) => t.key === activeTab)?.label}
            </h1>
          </div>
          <button
            type="button"
            onClick={handleToggleAvailability}
            disabled={togglingAvail || isOffline}
            aria-pressed={data.user.isAvailable}
            className={`uw-card flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold ${
              data.user.isAvailable
                ? "border-emerald-300 bg-brand-soft/80 text-brand-hover"
                : "border-border bg-white text-muted-foreground"
            }`}
          >
            <PulseBeacon tone={data.user.isAvailable ? "brand" : "muted"} />
            {data.user.isAvailable ? "Đang nhận đơn" : "Bật nhận đơn"}
          </button>
        </div>

        {loadNotice && (
          <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {loadNotice}
          </p>
        )}
        {/* Visual Backpack Capacity + Shift Strip (One-Glance Mobile UX) */}
        {activeTab !== "wallet" && (
          <div
            data-tour="student-bundling-bar"
            className="uw-card px-4 py-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground flex items-center gap-1.5">
                  <Scale className="h-3.5 w-3.5 text-brand" />
                  Tải trọng ba lô: {bundling.currentWeightKg.toLocaleString("vi-VN")} /{" "}
                  {bundling.maxWeightKg} kg
                </span>
                <span className="font-semibold text-brand tabular-nums">
                  {bundling.activeCount}/{bundling.maxCount} đơn
                </span>
              </div>
              <SpringProgressBar
                percent={weightPct}
                heightClassName="h-2"
                barClassName={weightPct >= 85 ? "bg-amber-500" : "bg-brand"}
                trackClassName="bg-emerald-100/80"
              />
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              <span className="inline-flex items-center gap-1 rounded-full bg-sun-soft text-amber-900 border border-amber-200/80 px-2.5 py-1 text-[11px] font-semibold">
                <Flame className="h-3 w-3 text-amber-600" />
                Chuỗi {streakCount}/{streakTarget}
              </span>
              <button
                type="button"
                onClick={() => setPreferencesOpen(true)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-background hover:bg-brand-soft hover:border-brand/30 hover:text-brand px-3 py-1.5 text-xs font-semibold text-foreground"
              >
                <SlidersHorizontal size={15} className="text-brand" />
                <span>
                  {data.user.activeShiftLine
                    ? data.user.activeShiftLine === "BUS"
                      ? "Ca Xe buýt"
                      : "Ca Metro " + data.user.activeShiftLine
                    : "Tuyến ưu tiên"}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Offline Banner (shown whenever browser loses network) */}
        {isOffline && (
          <div className="rounded-2xl border border-amber-300 bg-[#FEF9E7] px-4 py-3 text-xs font-bold text-amber-950 flex items-center justify-between gap-2 shadow-sm">
            <span className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 text-amber-800 shrink-0" />
              Bạn vẫn có thể dùng mã khi mất mạng.
            </span>
            {data.activeOrders.length > 0 && activeTab !== "trips" && (
              <Button
                size="sm"
                onClick={() => {
                  setPreferencesOpen(false);
                  setActiveTab("trips");
                }}
                className="h-8 px-3 text-xs"
              >
                Mở QR ngay
              </Button>
            )}
          </div>
        )}

        {activeTab === "feed" && showOnboarding && (
          <div className="rounded-2xl border border-emerald-200/90 bg-brand-soft/85 px-4 py-3 text-xs leading-relaxed text-brand-deep flex items-start gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand text-white mt-0.5">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <div className="flex-1 space-y-0.5">
              <p className="font-bold text-foreground">Mẹo cho chuyến đầu tiên</p>
              <p className="text-muted-foreground">
                1. Lưu lịch đi học · 2. Nhận tối đa 3 đơn cùng tuyến (≤ 2 kg, 0đ ứng tiền) · 3. Quét
                QR nạp tủ đích để nhận tiền công ngay.
              </p>
            </div>
            <button
              type="button"
              className="uw-icon h-8 w-8"
              aria-label="Ẩn hướng dẫn"
              onClick={dismissOnboarding}
            >
              <X size={16} />
            </button>
          </div>
        )}
        <ResponsiveSheet
          open={preferencesOpen}
          onClose={() => setPreferencesOpen(false)}
          title="Tuyến ưu tiên và cài đặt"
          maxWidthClass="md:max-w-xl"
        >
          <div className="space-y-4">
            {/* Student Identity + Free Availability Toggle Strip */}
            <Card className="border-emerald-200/80 bg-white">
              <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-bold text-base sm:text-lg text-slate-900">
                      {data.user.fullName}
                    </h2>
                    {data.user.studentIdVerified ? (
                      <Badge variant="metro2a">
                        <ShieldCheck className="h-3 w-3" />
                        SV ≥ 18 tuổi
                      </Badge>
                    ) : (
                      <Badge variant="bus">Chờ duyệt thẻ SV</Badge>
                    )}
                    <Badge className={`border ${trustSpec.badgeClass}`}>
                      <Award className="h-3 w-3" />
                      {trustSpec.label} ·{" "}
                      {data.trustSummary?.trustScore ?? data.user.trustScore ?? 100}đ
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {data.user.universityName || "Sinh viên Hà Nội"} · Ví khả dụng:{" "}
                    <b className="text-emerald-700">{formatVnd(data.user.walletBalance)}</b>
                    {pendingBal > 0 && (
                      <>
                        {" "}
                        · Tạm giữ 2h: <b className="text-amber-700">{formatVnd(pendingBal)}</b>
                      </>
                    )}{" "}
                    · Hạn mức đơn: <b>≤ {formatVnd(trustSpec.maxOrderValueVnd)}</b>
                  </p>

                  {/* Safe Delivery Streak Progress Bar */}
                  <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 font-bold text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-full">
                      <Flame className="h-3 w-3 text-orange-500" />
                      Chuỗi an toàn: {streakCount}/{streakTarget} → Thưởng nóng +{formatVnd(streakBonusVnd)}
                    </span>
                    <span className="text-muted-foreground">{data.trustSummary?.upgradeHint}</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={togglingAvail || isOffline}
                  onClick={handleToggleAvailability}
                  className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold border transition-transform min-h-[40px] ${
                    data.user.isAvailable
                      ? "bg-brand text-white border-[#047857] hover:bg-brand-hover"
                      : "bg-slate-100 text-muted-foreground border-slate-300 hover:bg-slate-200"
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                  {data.user.isAvailable ? "Đang nhận đơn" : "Đã tạm nghỉ"}
                </button>
              </CardContent>
            </Card>

            {/* Priority Commute Shift ("Ca đi học ưu tiên" - AhaHub) & 2 Independent Mode Toggles (Ahamove) */}
            <Card className="border-border bg-white">
              <CardContent className="p-4 space-y-3">
                {/* 1-Tap Priority Commute Shift */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4 text-brand" />
                      Chọn tuyến bạn sắp đi
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {data.user.activeShiftLine
                        ? `Đang bật ưu tiên đẩy đơn trùng tuyến ${
                            data.user.activeShiftLine === "BUS"
                              ? "Xe buýt Hà Nội"
                              : `Metro ${data.user.activeShiftLine}`
                          } & đơn nhiều điểm dọc đường trước 10 phút.`
                        : "Bấm chọn tuyến bạn sắp đi học để ưu tiên thấy các đơn đúng đường trước."}
                    </p>
                  </div>
                  {data.user.activeShiftLine && (
                    <button
                      type="button"
                      disabled={savingShift || isOffline}
                      onClick={() => void handleSetPriorityShift(null)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-border text-muted-foreground hover:bg-slate-50"
                    >
                      Kết thúc ca
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        code: "2A" as const,
                        label: "Metro 2A",
                        sub: "Cát Linh–Hà Đông",
                        icon: Train,
                      },
                      { code: "3" as const, label: "Metro 3", sub: "Nhổn–Cầu Giấy", icon: Train },
                      { code: "BUS" as const, label: "Xe buýt", sub: "4 cụm Đại học", icon: Bus },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = data.user.activeShiftLine === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        disabled={savingShift || isOffline}
                        onClick={() => void handleSetPriorityShift(active ? null : opt.code)}
                        className={`rounded-xl border px-3 py-2 text-left transition-transform ${
                          active
                            ? "border-[#047857] bg-brand-soft text-brand ring-1 ring-emerald-200"
                            : "border-border bg-background text-foreground hover:bg-slate-100"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span>{active ? `● Đang ca ${opt.label}` : `Vào ca ${opt.label}`}</span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">{opt.sub}</p>
                      </button>
                    );
                  })}
                </div>

                {/* 2 Independent Switches: Auto-Suggest Bundling vs Manual Select */}
                <div className="grid sm:grid-cols-2 gap-2 pt-2 border-t border-border">
                  <button
                    type="button"
                    disabled={savingPref || isOffline}
                    onClick={() =>
                      void handleTogglePreference(
                        "autoSuggestBundling",
                        !(data.user.autoSuggestBundling ?? true),
                      )
                    }
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-transform ${
                      (data.user.autoSuggestBundling ?? true)
                        ? "border-emerald-200 bg-brand-soft text-brand"
                        : "border-border bg-white text-muted-foreground"
                    }`}
                  >
                    <span className="flex items-center gap-2 font-semibold">
                      <Layers className="h-4 w-4 shrink-0" />
                      <span>Gợi ý đơn dọc tuyến</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                        (data.user.autoSuggestBundling ?? true)
                          ? "bg-brand text-white"
                          : "bg-slate-200 text-muted-foreground"
                      }`}
                    >
                      {(data.user.autoSuggestBundling ?? true) ? "Đang bật" : "Đang tắt"}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={savingPref || isOffline}
                    onClick={() =>
                      void handleTogglePreference(
                        "manualAcceptMode",
                        !(data.user.manualAcceptMode ?? true),
                      )
                    }
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-transform ${
                      (data.user.manualAcceptMode ?? true)
                        ? "border-blue-200 bg-[var(--uw-metro3-bg)] text-metro3"
                        : "border-border bg-white text-muted-foreground"
                    }`}
                  >
                    <span className="flex items-center gap-2 font-semibold">
                      <Hand className="h-4 w-4 shrink-0" />
                      <span>Tự chọn đơn</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                        (data.user.manualAcceptMode ?? true)
                          ? "bg-[#1D4ED8] text-white"
                          : "bg-slate-200 text-muted-foreground"
                      }`}
                    >
                      {(data.user.manualAcceptMode ?? true) ? "Đang bật" : "Đang tắt"}
                    </span>
                  </button>
                </div>
              </CardContent>
            </Card>

            {/* Smart Bundling Capacity Bar (Max 3 orders & <= 2.0 kg) */}
            <Card className="border-slate-200 bg-white">
              <CardContent className="p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Scale className="h-4 w-4 text-brand" />
                    Đang mang:{" "}
                    <span className="text-emerald-700 font-extrabold">
                      {bundling.currentWeightKg.toFixed(1).replace(".", ",")} /{" "}
                      {bundling.maxWeightKg.toFixed(1).replace(".", ",")} kg
                    </span>
                    <span className="text-muted-foreground">
                      ({bundling.activeCount}/{bundling.maxCount} đơn)
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-emerald-800">
                    {bundling.canAddMoreCount > 0 && bundling.remainingWeightKg >= 0.2
                      ? `Có thể ghép thêm ${bundling.canAddMoreCount} đơn cùng tuyến (+${formatVnd(bundling.suggestedExtraRewardVnd)})`
                      : "Đã đạt mức tải trọng tối ưu an toàn"}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-transform duration-300 ${
                      weightPct >= 85
                        ? "bg-amber-500"
                        : weightPct > 0
                          ? "bg-emerald-500"
                          : "bg-slate-300"
                    }`}
                    style={{ transformOrigin: "left", transform: `scaleX(${weightPct / 100})` }}
                  />
                </div>
                {data.activeOrders.length > 0 && (
                  <div className="flex items-center justify-between text-xs text-muted-foreground pt-0.5">
                    <span className="inline-flex items-center gap-1 text-teal-700 font-medium">
                      <HardDriveDownload className="h-3.5 w-3.5" />
                      Mã mở tủ dùng được khi mất mạng cho {data.activeOrders.length} chuyến đang
                      giao
                    </span>
                    {activeTab !== "trips" && (
                      <button
                        type="button"
                        onClick={() => {
                          setPreferencesOpen(false);
                          setActiveTab("trips");
                        }}
                        className="inline-flex items-center gap-1 font-extrabold text-emerald-700 hover:underline"
                      >
                        Xem chuyến
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </ResponsiveSheet>

        {/* Live Feedback Toast */}
        {toast && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2 shadow-sm">
            <CheckCircle2 className="h-4 w-4 text-brand shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {/* Active Tab Content with smooth directional transition */}
        <PulseProvider>
          <StepTransition step={activeTab}>
            {activeTab === "feed" && (
              <OrderFeedTab
                orders={displayFeedOrders}
                origin={origin}
                lockers={lockers}
                onRefresh={loadData}
                isAvailable={practiceStage !== null ? true : data.user.isAvailable}
                bundling={bundling}
                trustSummary={data.trustSummary}
                onPracticeAccept={() => {
                  setPracticeStage("MATCHED");
                  setAcceptedId(PRACTICE_ORDER_ID);
                  setActiveTab("trips");
                  window.scrollTo(0, 0);
                }}
                onAccepted={async (order, message) => {
                  setAcceptedId(order.id);
                  showToast(message);
                  await loadData();
                  setActiveTab("trips");
                  window.scrollTo(0, 0);
                }}
                onDismissed={(message) => {
                  showToast(message);
                }}
              />
            )}

            {activeTab === "trips" && (
              <ActiveTripsTab
                orders={displayActiveOrders}
                incomingChat={incomingChat}
                onChatOpened={() => setIncomingChat(undefined)}
                initialOrderId={practiceStage ? PRACTICE_ORDER_ID : acceptedId}
                allowDemoPhotos={allowDemoPhotos}
                bundling={bundling}
                isOffline={isOffline}
                onPracticeAdvance={(nextStatus) => {
                  if (nextStatus === "COMPLETED") {
                    setPracticeStage(null);
                    showToast(
                      "Chúc mừng! Bạn đã hoàn thành chuyến luyện tập đầu tiên (+20.000đ mẫu).",
                    );
                  } else {
                    setPracticeStage(nextStatus);
                  }
                }}
                onRefresh={loadData}
                onWarmGlow={(payload) => setWarmGlow(payload)}
                onOpenIncident={(order) => {
                  setIncidentOrder(order);
                  setIncidentType("LOCKER_FAULT");
                  setSealIntact(true);
                }}
              />
            )}

            {activeTab === "routes" && (
              <RoutesTab routes={data.routes} lockers={lockers} onRefresh={loadData} />
            )}

            {activeTab === "wallet" && (
              <WalletGreenTab
                data={data}
                onWithdrawSuccess={async (msg) => {
                  showToast(msg);
                  await loadData();
                }}
              />
            )}
          </StepTransition>
        </PulseProvider>
      </main>

      {/* Warm Glow Celebration Bottom Sheet / Modal */}
      <ResponsiveSheet
        open={Boolean(warmGlow)}
        onClose={() => setWarmGlow(null)}
        title="Đã giao đến điểm nhận"
        subtitle={
          warmGlow?.payoutMode === "PENDING_HOLD"
            ? "Tiền công đang chờ xác nhận, tối đa 2 giờ."
            : "Tiền công đã vào ví của bạn."
        }
      >
        {warmGlow && (
          <div className="space-y-4 text-center">
            <div className="h-14 w-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="uw-check h-8 w-8" />
            </div>
            <p className="text-3xl font-extrabold text-emerald-700">
              +<AnimatedNumber from={0} value={warmGlow.rewardVnd} />
            </p>
            <p className="text-xs text-slate-700 leading-relaxed bg-emerald-50 border border-emerald-200 rounded-xl p-3">
              {warmGlow.headline}
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <p className="text-xs text-muted-foreground">Số dư khả dụng</p>
                <p className="font-extrabold text-slate-900 mt-0.5">
                  <AnimatedNumber
                    from={
                      warmGlow.payoutMode === "PENDING_HOLD"
                        ? warmGlow.newWalletBalance
                        : Math.max(
                            0,
                            warmGlow.newWalletBalance -
                              warmGlow.rewardVnd -
                              (warmGlow.streakBonusVnd ?? 0),
                          )
                    }
                    value={warmGlow.newWalletBalance}
                  />
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <p className="text-xs text-muted-foreground">Tổng CO₂ đã giảm</p>
                <p className="font-extrabold text-emerald-700 mt-0.5">
                  {warmGlow.totalCo2Saved} kg CO₂
                </p>
              </div>
            </div>
            <Button
              type="button"
              onClick={() => {
                setWarmGlow(null);
                setActiveTab("wallet");
              }}
              className="w-full min-h-[48px] font-bold"
            >
              Xem ví và bảng xếp hạng
            </Button>
          </div>
        )}
      </ResponsiveSheet>

      {/* Emergency Support / Insurance Incident Bottom Sheet */}
      <ResponsiveSheet
        open={Boolean(incidentOrder)}
        onClose={() => setIncidentOrder(null)}
        title={`Hỗ trợ khẩn cấp & Bảo hiểm · ${incidentOrder?.trackingCode ?? ""}`}
        subtitle="Chụp rõ tình trạng kiện hàng để UniWay hỗ trợ."
      >
        <form onSubmit={handleSubmitIncident} className="space-y-3 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Loại sự cố</label>
            <select
              value={incidentType}
              onChange={(e) => setIncidentType(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5"
            >
              <option value="WEATHER_EMERGENCY">Mưa lớn / Va chạm bất khả kháng dọc đường</option>
              <option value="LOCKER_FAULT">Lỗi tủ (không bật ngăn / kẹt chốt)</option>
              <option value="DAMAGED_SEAL">Nghi rách tem niêm phong / hộp hàng móp</option>
              <option value="DELAY_TRANSIT">Tàu Metro / Xe buýt bị chậm chuyến</option>
              <option value="PROHIBITED_SUSPECT">Nghi ngờ hàng cấm / chất lỏng rò rỉ</option>
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-700">Ảnh gửi cho bộ phận hỗ trợ</span>
            <div className="flex gap-1.5">
              <label className="inline-flex items-center gap-1 rounded-lg bg-slate-900 text-white px-2.5 py-1.5 font-bold cursor-pointer">
                <Camera className="h-3.5 w-3.5" />
                Chụp hiện trường
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const fd = new FormData();
                    fd.append("file", f);
                    fd.append("category", "checkpoints");
                    const r = await fetch("/api/uploads", { method: "POST", body: fd });
                    const j = await r.json();
                    if (r.ok && j.url) setIncidentPhotoUrl(j.url);
                  }}
                  className="hidden"
                />
              </label>
              {allowDemoPhotos && (
                <button
                  type="button"
                  onClick={() => setIncidentPhotoUrl("/demo/checkpoint-wet-corner.svg")}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
                >
                  Ảnh mưa mẫu
                </button>
              )}
            </div>
            {incidentPhotoUrl && (
              <p className="w-full text-xs font-semibold text-emerald-700">
                ✓ Đã đính kèm ảnh hiện trường ({incidentPhotoUrl.split("/").pop()})
              </p>
            )}
          </div>

          <label className="flex items-start gap-2 rounded-xl bg-emerald-50 border border-emerald-200 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={sealIntact}
              onChange={(e) => setSealIntact(e.target.checked)}
              className="mt-0.5 rounded text-brand"
            />
            <span className="text-emerald-900">
              <b>Tem niêm phong QR vẫn nguyên vẹn 100%</b> (Tự động áp dụng chính sách Bảo hiểm miễn
              trừ đền bù cho sinh viên).
            </span>
          </label>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Mô tả nhanh tình huống *</label>
            <textarea
              required
              rows={3}
              value={incidentDesc}
              onChange={(e) => setIncidentDesc(e.target.value)}
              placeholder="Ví dụ: Ngăn M03 tại Ga Cầu Giấy không mở chốt sau khi nhập OTP..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <Button
            type="submit"
            disabled={submittingIncident}
            className="w-full min-h-[48px] bg-red-600 hover:bg-red-700 text-white font-bold"
          >
            <ShieldAlert className="h-4 w-4" />
            {submittingIncident ? "Đang gửi tới Điều hành viên..." : "Gửi yêu cầu hỗ trợ ngay"}
          </Button>
        </form>
      </ResponsiveSheet>

      <StudentOnboardingLayer
        userId={data.user.id}
        activeTab={activeTab}
        hasSavedRoutes={data.routes.some((r) => r.isActive)}
        onSwitchTab={handleOnboardingSwitchTab}
        onStartPracticeOrder={handleStartPracticeOrder}
        onEndPracticeOrder={handleEndPracticeOrder}
        onShowToast={showToast}
      />

      <UniWayCopilotDrawer
        roleContext="STUDENT"
        orderId={data.activeOrders[0]?.id}
        trackingCode={data.activeOrders[0]?.trackingCode}
        bottomOffsetClass="bottom-[calc(84px+env(safe-area-inset-bottom))] md:bottom-5 right-4"
        onApplySupportDraft={(draft: CopilotDraftIssue) => {
          const targetOrder = data.activeOrders[0] ?? null;
          if (targetOrder) {
            if (
              draft.suggestedCategory === "LOCKER_FAULT" ||
              draft.suggestedCategory === "DAMAGED_SEAL" ||
              draft.suggestedCategory === "WEATHER_EMERGENCY" ||
              draft.suggestedCategory === "DELAY_TRANSIT"
            ) {
              setIncidentType(draft.suggestedCategory);
            }
            setIncidentDesc(draft.draftBody);
            setIncidentOrder(targetOrder);
          } else {
            showToast("Đã sao chép nội dung báo lỗi — hãy chọn đơn đang giao để gửi hỗ trợ.");
          }
        }}
        onEscalateToHuman={(draft) => {
          const targetOrder = data.activeOrders[0] ?? null;
          if (targetOrder) {
            if (draft?.draftBody) setIncidentDesc(draft.draftBody);
            setIncidentOrder(targetOrder);
          } else {
            showToast("Tổng đài điều hành sinh viên UniWay: 1900 6868 (06:00–22:00).");
          }
        }}
      />
    </div>
  );
}
