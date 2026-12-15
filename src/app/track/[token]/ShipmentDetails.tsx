"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FadeIn, PulseBeacon } from "@/components/motion/MotionPrimitives";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import type { MapLocker } from "@/components/map/HanoiTransitMap";
import { LiveShipmentMap, type LiveMapLockerNode } from "@/components/map/LiveShipmentMap";
import { ChainOfCustodyTimeline, type CustodyOrderData } from "@/components/ChainOfCustodyTimeline";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import { OrderChatBox } from "@/components/OrderChatBox";
import {
  UniWayCopilotDrawer,
  type CopilotDraftIssue,
} from "@/components/ai/UniWayCopilotDrawer";
import { ReceiverTrackOnboarding } from "@/components/onboarding/ReceiverTrackOnboarding";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ORDER_STATUS_LABELS } from "@/lib/hanoi-constants";
import { deriveLineBucket, deriveLivePickupState, type RouteStationStop } from "@/lib/tracking";
import { formatTimeAgoVi } from "@/lib/gps";
import { getProviderMeta, getIntegrationModeMeta } from "@/lib/lockers/types";
import {
  MapPin,
  MessageSquare,
  ShieldCheck,
  CheckCircle2,
  LockOpen,
  Box,
  Leaf,
  Clock,
  AlertCircle,
  UserCheck,
  RotateCcw,
  Copy,
  Check,
  ExternalLink,
  ShieldAlert,
  Camera,
  Navigation,
  Timer,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
} from "lucide-react";

interface TrackOrder extends CustodyOrderData {
  id: string;
  recipientPickupToken: string | null;
  canChatWithCourier: boolean;
  unreadChatCount: number;
  itemTitle: string;
  weightKg: number;
  sizeCm: string;
  transitMode: string;
  recommendedLine: string;
  isZeroCod: boolean;
  isInsured: boolean;
  insurancePolicyNo: string;
  declaredValueVnd?: number;
  protectionTier?: string;
  payoutStatus?: string;
  claimDeadlineAt?: string | null;
  buyerConfirmedAt?: string | null;
  co2SavedKg: number;
  recipientName: string;
  recipientPhoneMasked: string;
  recipientOtp: string | null;
  privacyScrubbed?: boolean;
  privacyScrubbedAt?: string | null;
  orderKind?: string;
  sourceBranchName?: string | null;
  destBranchName?: string | null;
  externalDropoffSlot?: string | null;
  decryptedExternalDropoffCode?: string | null;
  proxyOtp?: string | null;
  parentOrder?: { trackingCode: string; recipientPickupToken: string } | null;
  returnOrders?: {
    id: string;
    trackingCode: string;
    recipientPickupToken: string;
    status: string;
    createdAt: string;
  }[];
  incidentReports?: {
    id: string;
    type: string;
    status: string;
    faultParty?: string | null;
    damagePercent: number;
    compensationAmountVnd: number;
    resolutionSummary?: string | null;
    resolvedAt?: string | null;
    createdAt: string;
  }[];
  pickupLocker: MapLocker;
  dropoffLocker: MapLocker;
  fallbackLocker?: MapLocker | null;
  transferLocker?: MapLocker | null;
  currentLat?: number | null;
  currentLng?: number | null;
  currentLocationLabel?: string | null;
  lastGpsAt?: string | null;
  gpsAccuracyM?: number | null;
  gpsSpeedKmh?: number | null;
  gpsActive?: boolean;
  locationPings?: { lat: number; lng: number; recordedAt: string }[];
  estimatedArrivalAt?: string | null;
  depositedAtDestAt?: string | null;
  pickupDeadlineAt?: string | null;
  customerPickedUpAt?: string | null;
  pickedUpBy?: string | null;
  reminderCount?: number;
  stationRoute?: RouteStationStop[];
  trackingEvents?: {
    id: string;
    eventCode: string;
    title: string;
    description: string | null;
    locationName: string;
    slotNumber: string | null;
    actorRole: string;
    actorName: string | null;
    createdAt: string;
  }[];
  merchant: { shopName?: string | null; fullName: string };
  student?: { fullName: string; universityName?: string | null; ratingAvg: number } | null;
}

function Storage48hCountdownBanner({ deadline }: { deadline?: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => clearInterval(t);
  }, []);

  if (!deadline) {
    return (
      <div className="rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm bg-[#FFFBEB] border-amber-200 text-[#B45309]">
        <span className="font-semibold flex items-center gap-2">
          <Timer className="h-4 w-4 shrink-0" strokeWidth={1.85} />
          Thời hạn giữ tủ miễn phí (48 giờ)
        </span>
        <span className="font-mono font-bold">Còn 48 giờ 00 phút</span>
      </div>
    );
  }
  const diff = new Date(deadline).getTime() - now;
  const expired = diff <= 0;
  const h = expired ? 0 : Math.floor(diff / 3600000);
  const m = expired ? 0 : Math.floor((diff % 3600000) / 60000);
  const s = expired ? 0 : Math.floor((diff % 60000) / 1000);
  const urgent = expired || h < 24;
  const text = expired
    ? "Đã quá hạn giữ tủ miễn phí 48 giờ"
    : `Còn ${String(h).padStart(2, "0")}g ${String(m).padStart(2, "0")}p ${String(s).padStart(2, "0")}s`;

  return (
    <div
      className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm ${
        urgent
          ? "bg-[#FEF2F2] border-red-200 text-[#B91C1C]"
          : "bg-[#FFFBEB] border-amber-200 text-[#B45309]"
      }`}
    >
      <span className="font-semibold flex items-center gap-2">
        <Timer className="h-4 w-4 shrink-0" strokeWidth={1.85} />
        Thời hạn giữ tủ miễn phí (48 giờ)
      </span>
      <span className="font-mono font-bold">{text}</span>
    </div>
  );
}

function Claim24hCountdownBadge({ deadline }: { deadline?: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => clearInterval(t);
  }, []);
  const diff = deadline ? Math.max(0, new Date(deadline).getTime() - now) : 24 * 3600000;
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  return (
    <span className="font-mono text-xs font-semibold bg-[#FFFBEB] border border-amber-200 text-[#B45309] px-2.5 py-1 rounded-full">
      Còn {`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`}
    </span>
  );
}

function LiveGpsAgoBadge({ lastGpsAt }: { lastGpsAt?: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 5000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand bg-brand-soft border border-emerald-200 px-2.5 py-1 rounded-full">
      <span className="h-2 w-2 rounded-full bg-brand animate-ping" />
      <span>GPS trực tiếp • {formatTimeAgoVi(lastGpsAt, now)}</span>
    </span>
  );
}

export default function ShipmentDetails({
  params,
  allowDemoPhotos = false,
}: {
  params: { token: string };
  allowDemoPhotos?: boolean;
}) {
  const [order, setOrder] = useState<TrackOrder | null>(null);
  const [lockers, setLockers] = useState<MapLocker[]>([]);
  const [mapNetworkLockers, setMapNetworkLockers] = useState<LiveMapLockerNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);

  // Recipient phone last-4 verification (when opened via public trackingCode)
  const [isVerifiedRecipient, setIsVerifiedRecipient] = useState(true);
  const [phoneLast4Input, setPhoneLast4Input] = useState("");
  const verifiedLast4 = React.useRef("");
  const verifyingPhone = React.useRef(false);
  const loadSequence = React.useRef(0);
  const phoneVerifyFormRef = React.useRef<HTMLFormElement | null>(null);
  const [phoneVerifyError, setPhoneVerifyError] = useState<string | null>(null);

  // Proxy pickup modal state
  const [proxyOpen, setProxyOpen] = useState(false);
  const [proxyName, setProxyName] = useState("");
  const [proxyBusy, setProxyBusy] = useState(false);

  // Return parcel modal state
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnLockerId, setReturnLockerId] = useState("");
  const [returnReason, setReturnReason] = useState("");
  const [returnBusy, setReturnBusy] = useState(false);

  // Buyer 24h Confirm / Dispute state
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeType, setDisputeType] = useState<"WET_BOX" | "DAMAGED_SEAL" | "INNER_DAMAGE">(
    "WET_BOX",
  );
  const [disputePhotoUrl, setDisputePhotoUrl] = useState("");
  const [disputeDesc, setDisputeDesc] = useState("");
  const [disputeBusy, setDisputeBusy] = useState(false);
  const [uploadingM4, setUploadingM4] = useState(false);
  const [coarseNowMs, setCoarseNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) setCoarseNowMs(Date.now());
    }, 30000);
    return () => clearInterval(t);
  }, []);

  // Load active lockers once for the return-order selector (not inside 4.5s order polling)
  useEffect(() => {
    let active = true;
    fetch("/api/lockers?activeOnly=true", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((lJson) => {
        if (active && lJson?.lockers) {
          setLockers((lJson.lockers as MapLocker[]).filter((l) => l.status === "ACTIVE"));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const loadOrder = useCallback(
    async (overrideLast4?: string) => {
      if (verifyingPhone.current) return;
      const sequence = ++loadSequence.current;
      verifyingPhone.current = Boolean(overrideLast4);
      try {
        const effectiveLast4 = overrideLast4 ?? verifiedLast4.current;
        const qs =
          effectiveLast4.length === 4 ? `?last4=${encodeURIComponent(effectiveLast4)}` : "";
        const orderRes = await fetch(
          `/api/track/${encodeURIComponent(params.token)}${qs}`,
          { cache: "no-store" }
        );
        const data = await orderRes.json();
        if (sequence !== loadSequence.current) return;
        if (orderRes.status === 429 && overrideLast4) {
          setPhoneVerifyError(data.error);
          return;
        }
        if (!orderRes.ok) {
          setError(data.error || "Không tìm thấy đơn hàng này");
        } else {
          setError(null);
          setOrder(data.order);
          if (overrideLast4 && data.isVerifiedRecipient) verifiedLast4.current = overrideLast4;
          if (!data.order.canChatWithCourier) setChatOpen(false);
          setIsVerifiedRecipient(Boolean(data.isVerifiedRecipient));
          if (data.phoneVerificationFailed) {
            setPhoneVerifyError("4 số cuối SĐT nhận hàng chưa khớp. Vui lòng kiểm tra lại.");
          } else if (overrideLast4) {
            setPhoneVerifyError(null);
          }
          if (Array.isArray(data.lockers)) {
            setMapNetworkLockers(data.lockers);
          }
          setReturnLockerId((prev) => prev || data.order.dropoffLocker.id);
        }
      } catch {
        if (sequence === loadSequence.current) setError("Lỗi kết nối máy chủ");
      } finally {
        if (sequence === loadSequence.current) {
          verifyingPhone.current = false;
          setLoading(false);
        }
      }
    },
    [params.token],
  );

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const isTerminalOrder =
    order?.status === "CANCELLED" ||
    (order?.status === "COMPLETED" && Boolean(order?.buyerConfirmedAt));

  // Smart 4.5s live polling (pauses automatically when tab is hidden or order is terminal)
  useEffect(() => {
    if (isTerminalOrder) return;
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadOrder();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const t = setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadOrder();
      }
    }, 4500);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loadOrder, isTerminalOrder]);

  async function handleInstantRecipientPickup(otpCode?: string | null) {
    if (!order || (!otpCode && !order.recipientOtp)) return;
    setUnlocking(true);
    setBannerMsg(null);
    try {
      const res = await fetch("/api/kiosk/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lockerCode: order.dropoffLocker.code,
          actionType: "RECIPIENT_PICKUP",
          codeInput: otpCode || order.recipientOtp || "",
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setBannerMsg(data.message);
        await loadOrder();
      } else {
        alert(data.error || "Không thể mở ngăn tủ");
      }
    } finally {
      setUnlocking(false);
    }
  }

  async function handleCreateProxy(e: React.FormEvent) {
    e.preventDefault();
    if (!order || !order.recipientPickupToken || !proxyName.trim()) return;
    setProxyBusy(true);
    try {
      const res = await fetch(
        `/api/track/${encodeURIComponent(order.recipientPickupToken)}/proxy`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ proxyRecipientName: proxyName.trim() }),
        },
      );
      const json = await res.json();
      if (res.ok) {
        setProxyOpen(false);
        setProxyName("");
        setBannerMsg(json.message);
        await loadOrder();
      } else {
        alert(json.error || "Không thể tạo mã lấy hộ");
      }
    } finally {
      setProxyBusy(false);
    }
  }

  async function handleCreateReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!order || !order.recipientPickupToken || !returnLockerId || !returnReason.trim()) return;
    setReturnBusy(true);
    try {
      const res = await fetch(
        `/api/track/${encodeURIComponent(order.recipientPickupToken)}/return`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            returnLockerId,
            returnReason: returnReason.trim(),
          }),
        },
      );
      const json = await res.json();
      if (res.ok) {
        setReturnOpen(false);
        setReturnReason("");
        setBannerMsg(json.message);
        await loadOrder();
      } else {
        alert(json.error || "Không thể tạo yêu cầu gửi trả");
      }
    } finally {
      setReturnBusy(false);
    }
  }

  async function handleConfirmIntact() {
    if (!order || !order.recipientPickupToken) return;
    setConfirmBusy(true);
    try {
      const res = await fetch(
        `/api/track/${encodeURIComponent(order.recipientPickupToken)}/confirm`,
        { method: "POST" },
      );
      const json = await res.json();
      if (res.ok) {
        setBannerMsg(json.message);
        await loadOrder();
      } else {
        alert(json.error || "Không thể xác nhận hoàn tất đơn");
      }
    } finally {
      setConfirmBusy(false);
    }
  }

  async function handleDisputeUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !order?.recipientPickupToken) return;
    setUploadingM4(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("category", "disputes");
      fd.append("trackToken", order.recipientPickupToken);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (res.ok && json.url) {
        setDisputePhotoUrl(json.url);
      } else {
        alert(json.error || "Không thể tải ảnh lên");
      }
    } finally {
      setUploadingM4(false);
    }
  }

  async function handleSubmitDispute(e: React.FormEvent) {
    e.preventDefault();
    if (!order || !order.recipientPickupToken) return;
    if (!disputePhotoUrl) {
      alert("Vui lòng đính kèm ảnh chụp thực tế tình trạng gói hàng trước khi gửi.");
      return;
    }
    setDisputeBusy(true);
    try {
      const res = await fetch(
        `/api/track/${encodeURIComponent(order.recipientPickupToken)}/dispute`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            issueType: disputeType,
            photoUrl: disputePhotoUrl,
            description: disputeDesc.trim(),
          }),
        },
      );
      const json = await res.json();
      if (res.ok) {
        setDisputeOpen(false);
        setDisputePhotoUrl("");
        setDisputeDesc("");
        setBannerMsg(json.message);
        await loadOrder();
      } else {
        alert(json.error || "Không thể gửi yêu cầu kiểm tra hư hỏng");
      }
    } finally {
      setDisputeBusy(false);
    }
  }

  function getEffectiveDestLocker(o: TrackOrder): MapLocker {
    return o.status === "REROUTING_FALLBACK" && o.fallbackLocker
      ? o.fallbackLocker
      : o.dropoffLocker;
  }

  function isStorageUrgentOrExpired(deadline?: string | null): {
    urgent: boolean;
    expired: boolean;
  } {
    if (!deadline) return { urgent: false, expired: false };
    const diff = new Date(deadline).getTime() - coarseNowMs;
    if (diff <= 0) return { urgent: true, expired: true };
    return { urgent: Math.floor(diff / 3600000) < 24, expired: false };
  }

  function copyText(key: string, val: string) {
    navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 2000);
  }

  function buildClearStatusHeadline(o: TrackOrder): {
    tone: "success" | "warning" | "danger" | "info" | "neutral";
    badge: string;
    headline: string;
    subline: string;
  } {
    const dest = getEffectiveDestLocker(o);
    const slot = o.externalDropoffSlot || o.dropoffSlotCode;
    const place = [dest.name, slot && "Ngăn " + slot, dest.address].filter(Boolean).join(" · ");
    if (o.status === "COMPLETED" || o.customerPickedUpAt) {
      const when = o.customerPickedUpAt || o.completedAt;
      return {
        tone: "success",
        badge: "Đã lấy hàng",
        headline:
          o.pickedUpBy === "PROXY"
            ? (o.proxyRecipientName || "Người nhận hộ") + " đã lấy hàng"
            : "Khách đã nhận hàng",
        subline: [when && new Date(when).toLocaleString("vi-VN"), place]
          .filter(Boolean)
          .join(" · "),
      };
    }
    if (o.status === "DROPPED_OFF_DEST") {
      const storage = isStorageUrgentOrExpired(o.pickupDeadlineAt);
      return {
        tone: storage.urgent ? "danger" : "warning",
        badge: storage.expired ? "Đã quá hạn · Chưa lấy hàng" : "Chờ khách lấy hàng",
        headline: "Hàng đã đến " + dest.shortName,
        subline: place,
      };
    }
    if (["PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"].includes(o.status)) {
      const eta =
        o.estimatedArrivalAt &&
        new Date(o.estimatedArrivalAt).toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        });
      return {
        tone: o.status === "REROUTING_FALLBACK" ? "warning" : "info",
        badge:
          o.status === "REROUTING_FALLBACK"
            ? "Đang chuyển sang tủ dự phòng"
            : "Đang giao · Chưa nhận",
        headline: o.currentLocationLabel || "Đang đến " + dest.shortName,
        subline: [o.recommendedLine, dest.name, eta && "Dự kiến đến lúc " + eta]
          .filter(Boolean)
          .join(" · "),
      };
    }
    const issue = ["CANCELLED", "INCIDENT", "REJECTED_AT_PICKUP"].includes(o.status);
    return {
      tone: issue ? "danger" : "neutral",
      badge: issue ? "Cần chú ý" : "Chưa nhận hàng",
      headline: issue
        ? (ORDER_STATUS_LABELS[o.status]?.label ?? o.status)
        : o.status === "CREATED"
          ? "Cửa hàng đang chuẩn bị gói hàng"
          : "Hàng ở " + o.pickupLocker.shortName,
      subline: [o.pickupLocker.name, dest.name].join(" → "),
    };
  }

  const effectiveDestLocker = order ? getEffectiveDestLocker(order) : null;
  const hideLiveStudentMarker =
    order?.status === "DROPPED_OFF_DEST" || order?.status === "COMPLETED";

  const liveMapOrder = order && effectiveDestLocker
    ? {
        id: order.id,
        trackingCode: order.trackingCode,
        itemTitle: order.itemTitle,
        status: order.status,
        pickupState: deriveLivePickupState(order, coarseNowMs),
        lineBucket: deriveLineBucket({
          transitMode: order.transitMode,
          pickupLocker: { lineCode: order.pickupLocker.lineCode },
          dropoffLocker: { lineCode: effectiveDestLocker.lineCode },
        }),
        currentLat: hideLiveStudentMarker
          ? effectiveDestLocker.lat
          : (order.currentLat ?? order.pickupLocker.lat),
        currentLng: hideLiveStudentMarker
          ? effectiveDestLocker.lng
          : (order.currentLng ?? order.pickupLocker.lng),
        currentLocationLabel: order.currentLocationLabel || `Tại ${order.pickupLocker.shortName}`,
        estimatedArrivalAt: hideLiveStudentMarker ? null : (order.estimatedArrivalAt ?? null),
        lastEventAt:
          order.trackingEvents && order.trackingEvents.length > 0
            ? order.trackingEvents[order.trackingEvents.length - 1].createdAt
            : (order.createdAt ?? new Date().toISOString()),
        lastGpsAt: hideLiveStudentMarker ? null : (order.lastGpsAt ?? null),
        gpsActive: hideLiveStudentMarker ? false : Boolean(order.gpsActive),
        locationPings: hideLiveStudentMarker ? [] : (order.locationPings ?? []),
        dwellMinutes: null,
        customerPickedUpAt: order.customerPickedUpAt ?? null,
        pickedUpBy: order.pickedUpBy ?? null,
        dropoffSlotCode: order.dropoffSlotCode ?? null,
        stationRoute: order.stationRoute ?? [],
        pickupLocker: {
          shortName: order.pickupLocker.shortName,
          code: order.pickupLocker.code,
          lat: order.pickupLocker.lat,
          lng: order.pickupLocker.lng,
        },
        dropoffLocker: {
          shortName: effectiveDestLocker.shortName,
          code: effectiveDestLocker.code,
          lat: effectiveDestLocker.lat,
          lng: effectiveDestLocker.lng,
        },
      }
    : null;

  return (
    <div className="min-h-screen bg-background pb-16">
      <main className="mx-auto max-w-3xl px-4 sm:px-6 pt-6 space-y-5">
        {/* Top Back Link */}
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/track"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.85} />
            <span>Tra cứu mã đơn khác</span>
          </Link>
          {order && (
            <span className="font-mono text-xs font-semibold text-muted-foreground bg-white border border-border px-2.5 py-1 rounded-md">
              Mã đơn: {order.trackingCode}
            </span>
          )}
        </div>

        {loading ? (
          <div className="space-y-4">
            <div className="h-56 rounded-xl border border-border bg-white animate-pulse" />
            <div className="h-64 rounded-xl border border-border bg-white animate-pulse" />
          </div>
        ) : error || !order ? (
          <EmptyState
            icon={AlertCircle}
            title="Không tìm thấy thông tin đơn hàng"
            description={error || "Vui lòng kiểm tra lại mã vận đơn và thử tra cứu lại."}
            actionLabel="Nhập lại mã đơn hàng"
            actionHref="/track"
          />
        ) : (
          (() => {
            const hero = buildClearStatusHeadline(order);
            return (
              <>
                {bannerMsg && (
                  <div className="rounded-xl bg-brand-soft border border-emerald-200 p-4 text-sm font-medium text-brand flex items-center gap-2.5">
                    <CheckCircle2 className="h-5 w-5 shrink-0" strokeWidth={1.85} />
                    <span>{bannerMsg}</span>
                  </div>
                )}

                <Card className="border-t-4 border-t-brand overflow-hidden">
                  <CardContent className="p-5 sm:p-6 space-y-5">
                    <div data-tour="track-location-hero" className="rounded-xl">
                      <FadeIn key={order.status} className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {(hero.tone === "info" || hero.tone === "warning") && (
                              <PulseBeacon tone={hero.tone === "info" ? "blue" : "amber"} />
                            )}
                            <StatusBadge tone={hero.tone} label={hero.badge} />
                          </div>
                          <span className="text-xs text-muted-foreground">
                            Gửi từ{" "}
                            <strong className="text-foreground">
                              {order.merchant.shopName || order.merchant.fullName}
                            </strong>
                          </span>
                        </div>

                        <h1 className="uw-title break-words">{hero.headline}</h1>

                        {/* Compact origin -> destination route strip */}
                        <div className="rounded-xl bg-background border border-border/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-foreground">
                            {order.pickupLocker.shortName} →{" "}
                            {getEffectiveDestLocker(order).shortName}
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-brand">
                            <Leaf className="h-3.5 w-3.5" />-{order.co2SavedKg} kg CO₂
                          </span>
                        </div>

                        <p className="text-sm text-muted-foreground">
                          <span className="mb-2 block text-base font-medium text-foreground">
                            {hero.subline}
                          </span>
                          <strong className="text-foreground">{order.itemTitle}</strong> (
                          {order.weightKg} kg) · Người nhận{" "}
                          <strong className="text-foreground">{order.recipientName}</strong> (
                          {order.recipientPhoneMasked}).
                        </p>
                      </FadeIn>
                    </div>

                    {/* RECIPIENT PHONE LAST-4 VERIFICATION GATE & OTP PICKUP AREA */}
                    <div data-tour="track-otp-section" className="space-y-4 rounded-xl">
                      {!isVerifiedRecipient && (
                        <form
                          ref={phoneVerifyFormRef}
                          onSubmit={(e) => {
                            e.preventDefault();
                            const digits = phoneLast4Input.replace(/\D/g, "").slice(-4);
                            if (digits.length !== 4) {
                              setPhoneVerifyError("Vui lòng nhập đủ 4 chữ số cuối SĐT người nhận.");
                              return;
                            }
                            void loadOrder(digits);
                          }}
                          className="rounded-xl border border-border bg-background p-4 space-y-3"
                        >
                          <div className="space-y-1">
                            <p className="text-sm font-bold text-foreground flex items-center gap-2">
                              <ShieldCheck className="h-4 w-4 text-[#B45309]" strokeWidth={1.85} />
                              Xác nhận người nhận
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Nhập 4 số cuối điện thoại để xem mã mở tủ khi hàng đến, nhờ người lấy
                              hộ, nhắn với sinh viên hoặc xác nhận đã nhận hàng.
                            </p>
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={4}
                              value={phoneLast4Input}
                              onChange={(e) =>
                                setPhoneLast4Input(e.target.value.replace(/\D/g, "").slice(0, 4))
                              }
                              aria-label="4 số cuối điện thoại người nhận"
                              placeholder="4 số cuối điện thoại"
                              className="min-h-12 min-w-0 sm:flex-1 rounded-lg border border-border bg-white px-3 font-mono text-base font-bold tracking-widest text-foreground focus:border-[#047857] focus:outline-none"
                            />
                            <Button type="submit" className="h-11 px-5">
                              Xác nhận
                            </Button>
                          </div>
                          {phoneVerifyError && (
                            <p className="text-xs font-semibold text-[#B91C1C]">
                              {phoneVerifyError}
                            </p>
                          )}
                        </form>
                      )}

                      {order.canChatWithCourier && order.recipientPickupToken && (
                        <>
                          <Button
                            className="w-full"
                            variant="outline"
                            aria-label="Nhắn sinh viên giao hàng"
                            onClick={() => setChatOpen(true)}
                          >
                            <MessageSquare size={18} className="text-brand" />
                            Nhắn sinh viên giao hàng
                            {order.unreadChatCount > 0 && (
                              <span role="status" className="shrink-0 rounded-full bg-brand px-2 py-1 text-xs text-white">
                                {order.unreadChatCount} tin mới
                              </span>
                            )}
                          </Button>
                          <ResponsiveSheet
                            open={chatOpen}
                            onClose={() => {
                              setChatOpen(false);
                              void loadOrder();
                            }}
                            title={"Sinh viên · " + order.trackingCode}
                            subtitle="Trao đổi với người đang phụ trách chặng này."
                          >
                            {chatOpen && (
                              <OrderChatBox
                                key={order.id}
                                currentRole="RECIPIENT"
                                delivery
                                orderId={order.id}
                                recipientToken={order.recipientPickupToken}
                              />
                            )}
                          </ResponsiveSheet>
                        </>
                      )}
                      {/* ACTION AREA BY STATUS */}
                    {order.status === "DROPPED_OFF_DEST" &&
                      isVerifiedRecipient &&
                      order.recipientOtp && (
                        <div className="space-y-4 pt-2 border-t border-border">
                          <Storage48hCountdownBanner deadline={order.pickupDeadlineAt} />

                          {(() => {
                            const dropProvider = getProviderMeta(order.dropoffLocker.provider);
                            const dropMode = getIntegrationModeMeta(
                              order.dropoffLocker.integrationMode,
                            );
                            const isPudoDest =
                              order.dropoffLocker.integrationMode === "PUDO_COUNTER";
                            const displayCode =
                              order.decryptedExternalDropoffCode || order.recipientOtp || "";
                            const displaySlot =
                              order.externalDropoffSlot || order.dropoffSlotCode || "S01";
                            return (
                              <div className="space-y-3">
                                <div className="grid sm:grid-cols-2 gap-4 items-center rounded-xl bg-background border border-border p-4">
                                  <div className="space-y-2.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`px-2 py-0.5 rounded-full text-xs font-bold ${dropProvider.badgeClass}`}
                                      >
                                        {dropProvider.shortBadge}
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${dropMode.badgeClass}`}
                                      >
                                        {dropMode.shortLabel}
                                      </span>
                                    </div>
                                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                                      {isPudoDest
                                        ? "Mã OTP 6 số đọc cho nhân viên quầy nhận hàng"
                                        : order.decryptedExternalDropoffCode
                                          ? `Mã mở tủ thuê ngoài (${dropProvider.shortBadge}) · Ngăn ${displaySlot}`
                                          : `Mã OTP 6 số mở ngăn ${displaySlot}`}
                                    </p>
                                    <p className="text-3xl font-mono font-bold tracking-[0.18em] text-brand">
                                      {displayCode}
                                    </p>
                                    <p className="text-xs text-muted-foreground flex items-start gap-1.5">
                                      <MapPin
                                        className="h-4 w-4 text-brand shrink-0 mt-0.5"
                                        strokeWidth={1.85}
                                      />
                                      <span>
                                        {order.dropoffLocker.name} — {order.dropoffLocker.address}
                                      </span>
                                    </p>
                                  </div>

                                  <div className="flex flex-col items-center justify-center bg-white rounded-xl border border-border p-3.5">
                                    <QRCodeSVG value={displayCode} size={126} level="M" />
                                    <p className="text-xs text-muted-foreground mt-2 text-center">
                                      {isPudoDest
                                        ? `Đọc mã OTP hoặc đưa mã QR này cho nhân viên tại ${order.dropoffLocker.shortName}`
                                        : `Đưa mã QR vào máy quét tại ${dropProvider.shortBadge} (${order.dropoffLocker.shortName})`}
                                    </p>
                                  </div>
                                </div>

                                {/* Denmark CrowdShip Visual Locker Wayfinding Photo for Final Recipient */}
                                <div className="rounded-xl bg-white border border-border overflow-hidden">
                                  <div className="px-3.5 py-2 bg-background border-b border-border flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                                      <MapPin className="h-4 w-4 text-brand" strokeWidth={1.85} />
                                      Ảnh vị trí &amp; lối vào điểm nhận hàng (
                                      {order.dropoffLocker.shortName})
                                    </span>
                                    <span className="text-xs font-semibold text-brand bg-brand-soft px-2 py-0.5 rounded-full">
                                      Dễ tìm lối vào
                                    </span>
                                  </div>
                                  <div className="p-3 grid sm:grid-cols-5 gap-3 items-center">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={
                                        order.dropoffLocker.landmarkPhotoUrl ||
                                        "/demo/wayfinding-metro-2a.svg"
                                      }
                                      alt={`Vị trí tủ ${order.dropoffLocker.shortName}`}
                                      className="sm:col-span-2 w-full h-28 object-cover rounded-lg border border-border bg-background"
                                    />
                                    <div className="sm:col-span-3 space-y-1.5 text-xs">
                                      <p className="font-semibold text-foreground leading-snug">
                                        {order.dropoffLocker.walkingHint ||
                                          `Điểm nhận đặt tại ${order.dropoffLocker.name}, cách lối ra khoảng 20m.`}
                                      </p>
                                      <p className="text-muted-foreground whitespace-pre-line leading-relaxed">
                                        {order.dropoffLocker.providerInstructions ||
                                          dropProvider.defaultInstructions}
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })()}

                          {order.dropoffLocker.integrationMode === "PUDO_COUNTER" ? (
                            <div className="rounded-xl bg-brand-soft border border-emerald-200 p-4 text-sm text-brand space-y-1">
                              <p className="font-semibold flex items-center gap-2">
                                <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.85} />
                                Nhận hàng trực tiếp tại Quầy Ký Gửi ({order.dropoffLocker.shortName})
                              </p>
                              <p className="text-xs text-slate-700">
                                Điểm nhận là quầy đối tác có nhân viên trực ({order.dropoffLocker.operatingHours || "06:30–21:30"}).
                                Bạn chỉ cần đọc mã OTP 6 số ở trên cho chủ quầy để nhận kiện hàng và hoàn tất đơn.
                              </p>
                            </div>
                          ) : (
                            <div className="flex flex-col sm:flex-row gap-2.5">
                              <Button
                                size="lg"
                                disabled={unlocking}
                                onClick={() =>
                                  void handleInstantRecipientPickup(
                                    order.decryptedExternalDropoffCode || order.recipientOtp
                                  )
                                }
                                className="flex-1"
                              >
                                <LockOpen className="h-5 w-5" strokeWidth={1.85} />
                                <span>
                                  {unlocking ? "Đang mở ngăn tủ..." : "Mở ngăn tủ nhận hàng ngay"}
                                </span>
                              </Button>
                              <Button asChild size="lg" variant="outline">
                                <Link
                                  href={`/kiosk?locker=${order.dropoffLocker.code}&mode=RECIPIENT_PICKUP&code=${encodeURIComponent(
                                    order.decryptedExternalDropoffCode || order.recipientOtp || ""
                                  )}`}
                                >
                                  <Box className="h-5 w-5" strokeWidth={1.85} />
                                  <span>Mở trên màn hình Tủ khóa</span>
                                </Link>
                              </Button>
                            </div>
                          )}
                        </div>
                      )}

                    {order.status === "COMPLETED" && isVerifiedRecipient && (
                      <div className="space-y-4 pt-2 border-t border-border">
                        {order.buyerConfirmedAt ? (
                          <div className="space-y-2.5">
                            <div className="rounded-xl bg-brand-soft border border-emerald-200 p-4 text-sm text-brand flex items-center gap-2.5 font-semibold">
                              <ShieldCheck className="h-5 w-5 shrink-0" strokeWidth={1.85} />
                              <span>
                                Bạn đã xác nhận hàng nguyên vẹn lúc{" "}
                                {new Date(order.buyerConfirmedAt).toLocaleString("vi-VN")}. Tiền
                                công đã chuyển đủ cho sinh viên giao hàng.
                              </span>
                            </div>
                            {order.privacyScrubbed && (
                              <div className="rounded-xl bg-background border border-border px-4 py-2.5 text-xs text-brand font-semibold flex items-center gap-2">
                                <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.85} />
                                <span>
                                  Dữ liệu liên hệ đã được bảo vệ &amp; ẩn tự động (đã ẩn số điện
                                  thoại, mã OTP và dấu vết GPS sinh viên).
                                </span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="rounded-xl bg-background border border-border p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                                <ShieldCheck className="h-5 w-5 text-brand" strokeWidth={1.85} />
                                Kiểm tra hàng &amp; Xác nhận (trong 24 giờ)
                              </p>
                              <Claim24hCountdownBadge deadline={order.claimDeadlineAt} />
                            </div>
                            <p className="text-sm text-muted-foreground">
                              Hãy kiểm tra vỏ hộp, tem niêm phong{" "}
                              <strong className="font-mono text-foreground">
                                {order.sealCode}
                              </strong>{" "}
                              và món đồ bên trong ngay khi nhận:
                            </p>
                            <div className="flex flex-col sm:flex-row gap-2.5">
                              <Button
                                type="button"
                                size="lg"
                                disabled={confirmBusy}
                                onClick={() => void handleConfirmIntact()}
                                className="flex-1"
                              >
                                <CheckCircle2 className="h-5 w-5" strokeWidth={1.85} />
                                <span>
                                  {confirmBusy ? "Đang xác nhận..." : "Xác nhận hàng nguyên vẹn"}
                                </span>
                              </Button>
                              <Button
                                type="button"
                                size="lg"
                                variant="outline"
                                onClick={() => setDisputeOpen(true)}
                                className="border-red-200 text-[#B91C1C] hover:bg-[#FEF2F2]"
                              >
                                <ShieldAlert className="h-5 w-5" strokeWidth={1.85} />
                                <span>Báo hàng móp / rách tem</span>
                              </Button>
                            </div>
                          </div>
                        )}

                        {!order.isReturn && (
                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            {order.returnOrders && order.returnOrders.length > 0 ? (
                              <div className="w-full rounded-xl bg-[#FFFBEB] border border-amber-200 p-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                                <div>
                                  <p className="font-semibold text-[#B45309]">
                                    Đã tạo đơn gửi trả lại: {order.returnOrders[0].trackingCode}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    Gói hàng trả lại đã sẵn sàng cho sinh viên chiều về mang trả cửa
                                    hàng.
                                  </p>
                                </div>
                                <Button asChild size="sm" variant="outline">
                                  <Link
                                    href={`/track/${order.returnOrders[0].recipientPickupToken}`}
                                  >
                                    <ExternalLink className="h-4 w-4" strokeWidth={1.85} />
                                    <span>Xem đơn trả</span>
                                  </Link>
                                </Button>
                              </div>
                            ) : (
                              <>
                                <span className="text-sm text-muted-foreground">
                                  Cần đổi size hoặc gửi trả lại hàng cho cửa hàng?
                                </span>
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={() => setReturnOpen(true)}
                                >
                                  <RotateCcw className="h-4 w-4" strokeWidth={1.85} />
                                  <span>Gửi trả hàng qua tủ</span>
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {![
                      "DROPPED_OFF_DEST",
                      "COMPLETED",
                      "CANCELLED",
                      "INCIDENT",
                      "REJECTED_AT_PICKUP",
                    ].includes(order.status) && (
                      <div className="rounded-xl bg-background border border-border p-4 flex flex-wrap items-center justify-between gap-4">
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                            {order.status === "REROUTING_FALLBACK" && order.fallbackLocker
                              ? "Tủ dự phòng đang chuyển tới"
                              : "Tủ gửi đồ sẽ nhận hàng"}
                          </p>
                          <p className="text-base font-semibold text-foreground">
                            {getEffectiveDestLocker(order).name}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {getEffectiveDestLocker(order).address}
                            {isVerifiedRecipient && order.recipientOtp ? (
                              <>
                                {" "}
                                · Mã OTP dự kiến:{" "}
                                <strong className="font-mono text-brand">
                                  {order.recipientOtp}
                                </strong>
                              </>
                            ) : (
                              " · Nhập 4 số cuối SĐT ở trên để xem mã OTP"
                            )}
                          </p>
                        </div>
                        {isVerifiedRecipient && order.recipientOtp && (
                          <QRCodeSVG value={order.recipientOtp} size={64} level="M" />
                        )}
                      </div>
                    )}

                    {order.incidentReports && order.incidentReports.length > 0 && (
                      <div className="rounded-xl border border-red-200 bg-[#FEF2F2] p-4 space-y-1.5 text-sm">
                        <p className="font-semibold text-[#B91C1C] flex items-center gap-2">
                          <ShieldAlert className="h-5 w-5 shrink-0" strokeWidth={1.85} />
                          <span>Hồ sơ kiểm tra hư hỏng / bảo vệ đơn hàng</span>
                        </p>
                        <p className="text-foreground">
                          {order.incidentReports[0].resolutionSummary ||
                            "Ảnh chụp bạn gửi đã chuyển cho bộ phận hỗ trợ đối chiếu với ảnh lúc gửi tủ để xử lý minh bạch."}
                        </p>
                      </div>
                    )}
                    </div>
                  </CardContent>
                </Card>

                {/* CARD 2: STATION STEPPER + DESTINATION MAP */}
                <Card>
                  <CardContent className="p-5 sm:p-6 space-y-5">
                    {order.stationRoute && order.stationRoute.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
                            <Navigation className="h-5 w-5 text-brand" strokeWidth={1.85} />
                            <span>Hành trình các ga / trạm ({order.recommendedLine})</span>
                          </h2>
                          {order.estimatedArrivalAt &&
                            ["PICKED_UP", "IN_TRANSIT"].includes(order.status) && (
                              <StatusBadge
                                tone="info"
                                label={`Dự kiến tới tủ: ${new Date(
                                  order.estimatedArrivalAt,
                                ).toLocaleTimeString("vi-VN", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}`}
                              />
                            )}
                        </div>

                        <div className="overflow-x-auto no-scrollbar pb-1">
                          <div className="flex items-center min-w-max">
                            {order.stationRoute.map((stop, idx) => {
                              const isLast = idx === order.stationRoute!.length - 1;
                              return (
                                <React.Fragment key={stop.id}>
                                  <div className="flex flex-col items-center min-w-[76px] max-w-[96px] text-center">
                                    <div
                                      className={`h-7 w-7 rounded-full flex items-center justify-center text-xs font-semibold border-2 ${
                                        stop.state === "PASSED"
                                          ? "bg-brand border-[#047857] text-white"
                                          : stop.state === "CURRENT"
                                            ? "bg-[#1D4ED8] border-blue-200 text-white ring-4 ring-blue-100"
                                            : "bg-white border-border text-muted-foreground"
                                      }`}
                                    >
                                      {stop.state === "PASSED" ? "✓" : stop.code.slice(0, 3)}
                                    </div>
                                    <span
                                      className={`mt-1.5 text-xs leading-tight line-clamp-2 ${
                                        stop.state === "CURRENT"
                                          ? "font-semibold text-metro3"
                                          : stop.state === "PASSED"
                                            ? "font-medium text-brand"
                                            : "text-muted-foreground"
                                      }`}
                                    >
                                      {stop.shortName}
                                    </span>
                                  </div>
                                  {!isLast && (
                                    <div
                                      className={`h-0.5 w-7 -mt-5 ${
                                        stop.state === "PASSED"
                                          ? "bg-brand"
                                          : "border-t-2 border-dashed border-slate-300"
                                      }`}
                                    />
                                  )}
                                </React.Fragment>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <p className="font-medium text-muted-foreground flex items-center gap-1.5">
                          <MapPin className="h-4 w-4 text-brand" strokeWidth={1.85} />
                          <span>
                            {hideLiveStudentMarker
                              ? `Vị trí Tủ gửi đồ nhận hàng: ${getEffectiveDestLocker(order).name}`
                              : `Theo dõi trực tiếp trên bản đồ Hà Nội · Đích: ${getEffectiveDestLocker(order).shortName}`}
                          </span>
                        </p>
                        {!hideLiveStudentMarker && order.gpsActive && (
                          <LiveGpsAgoBadge lastGpsAt={order.lastGpsAt} />
                        )}
                      </div>
                      <LiveShipmentMap
                        lockers={mapNetworkLockers}
                        selectedOrder={liveMapOrder}
                        heightClass="h-[320px]"
                        hideLiveStudentMarker={Boolean(hideLiveStudentMarker)}
                      />
                    </div>
                  </CardContent>
                </Card>

                {/* CARD 3: TIMESTAMPED JOURNEY LOG */}
                {order.trackingEvents && order.trackingEvents.length > 0 && (
                  <Card>
                    <CardContent className="p-5 sm:p-6 space-y-4">
                      <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
                        <Clock className="h-5 w-5 text-brand" strokeWidth={1.85} />
                        <span>Lịch sử di chuyển chi tiết ({order.trackingEvents.length} mốc)</span>
                      </h2>

                      <div className="relative pl-5 space-y-3.5 before:content-[''] before:absolute before:left-[6px] before:top-2 before:bottom-2 before:w-0.5 before:bg-[#E2E8F0]">
                        {[...order.trackingEvents].reverse().map((ev, idx) => (
                          <div key={ev.id} className="relative">
                            <span
                              className={`absolute -left-5 top-1.5 h-3.5 w-3.5 rounded-full border-2 border-white ${
                                idx === 0 ? "bg-brand ring-2 ring-emerald-200" : "bg-slate-400"
                              }`}
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-semibold text-foreground">
                                {ev.title}
                                {ev.slotNumber ? ` (Ngăn ${ev.slotNumber})` : ""}
                              </p>
                              <span className="font-mono text-xs text-muted-foreground">
                                {new Date(ev.createdAt).toLocaleString("vi-VN", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  day: "2-digit",
                                  month: "2-digit",
                                  year: "numeric",
                                })}
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {ev.locationName}
                              {ev.description ? ` — ${ev.description}` : ""}
                            </p>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* CARD 4: PROXY PICKUP (Before Completed, requires recipient verification) */}
                {isVerifiedRecipient &&
                  !["COMPLETED", "CANCELLED", "INCIDENT", "REJECTED_AT_PICKUP"].includes(
                    order.status
                  ) && (
                    <Card>
                      <CardContent className="p-5 sm:p-6 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-0.5">
                            <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
                              <UserCheck className="h-5 w-5 text-brand" strokeWidth={1.85} />
                              <span>Nhờ người thân lấy hộ</span>
                            </h2>
                            <p className="text-sm text-muted-foreground">
                              Tạo 1 mã OTP dùng một lần gửi cho bạn bè hoặc người thân ghé tủ lấy
                              giúp.
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setProxyOpen(true)}
                          >
                            <UserCheck className="h-4 w-4" strokeWidth={1.85} />
                            <span>{order.proxyOtp ? "Đổi người lấy hộ" : "Tạo mã lấy hộ"}</span>
                          </Button>
                        </div>

                        {order.proxyOtp && order.proxyRecipientName && (
                          <div className="rounded-xl bg-background border border-border p-4 flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <p className="text-xs text-muted-foreground">
                                Người được nhờ lấy hộ:{" "}
                                <strong className="text-foreground">
                                  {order.proxyRecipientName}
                                </strong>
                              </p>
                              <p className="font-mono text-xl font-bold text-brand tracking-widest mt-0.5">
                                {order.proxyOtp}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  copyText(
                                    "proxy",
                                    `UniWay: Bạn được nhờ lấy hộ đơn ${order.trackingCode} tại ${order.dropoffLocker.name}. Mã OTP mở tủ 1 lần: ${order.proxyOtp}`,
                                  )
                                }
                              >
                                {copiedKey === "proxy" ? (
                                  <>
                                    <Check className="h-4 w-4 text-brand" strokeWidth={1.85} />
                                    <span>Đã sao chép</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-4 w-4" strokeWidth={1.85} />
                                    <span>Chép mã gửi người thân</span>
                                  </>
                                )}
                              </Button>
                              {order.status === "DROPPED_OFF_DEST" &&
                                order.dropoffLocker.integrationMode !== "PUDO_COUNTER" && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={unlocking}
                                    onClick={() => void handleInstantRecipientPickup(order.proxyOtp!)}
                                  >
                                    Mở bằng mã lấy hộ
                                  </Button>
                                )}
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  )}

                {/* CARD 5: PROGRESSIVE DISCLOSURE — 4-Stage Photo Evidence & Locker Open/Close History */}
                <Card data-tour="track-details-section">
                  <CardContent className="p-5 sm:p-6 space-y-4">
                    <button
                      type="button"
                      onClick={() => setShowDetails((v) => !v)}
                      className="w-full flex items-center justify-between gap-3 text-left"
                      aria-expanded={showDetails}
                    >
                      <div className="space-y-0.5">
                        <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
                          <ShieldCheck className="h-5 w-5 text-brand" strokeWidth={1.85} />
                          <span>Ảnh niêm phong đối chiếu &amp; Lịch sử đóng mở tủ</span>
                        </h2>
                        <p className="text-sm text-muted-foreground">
                          Bấm để xem đầy đủ ảnh chụp vỏ hộp tại từng tủ và dấu thời gian mở ngăn.
                        </p>
                      </div>
                      {showDetails ? (
                        <ChevronUp
                          className="h-5 w-5 text-muted-foreground shrink-0"
                          strokeWidth={1.85}
                        />
                      ) : (
                        <ChevronDown
                          className="h-5 w-5 text-muted-foreground shrink-0"
                          strokeWidth={1.85}
                        />
                      )}
                    </button>

                    {showDetails && (
                      <div className="pt-3 border-t border-border">
                        <ChainOfCustodyTimeline order={order} />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 text-brand font-medium">
                        <ShieldCheck className="h-4 w-4" strokeWidth={1.85} />
                        <span>Đã bảo vệ {order.insurancePolicyNo} · Không thu thêm tiền hàng</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-brand font-medium">
                        <Leaf className="h-4 w-4" strokeWidth={1.85} />
                        <span>Giảm ~{order.co2SavedKg} kg CO₂ nhờ đi tàu/xe buýt</span>
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </>
            );
          })()
        )}
      </main>

      {/* Proxy Authorization Sheet */}
      <ResponsiveSheet
        open={proxyOpen}
        onClose={() => setProxyOpen(false)}
        title="Nhờ người thân lấy hộ"
        subtitle="Tạo 1 mã OTP 6 số dùng một lần để người thân mở tủ nhận hàng"
      >
        <form onSubmit={handleCreateProxy} className="space-y-4 text-sm">
          <div>
            <label className="block font-medium text-foreground mb-1.5">
              Họ tên người thân / bạn bè lấy hộ *
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={proxyName}
              onChange={(e) => setProxyName(e.target.value)}
              placeholder="Ví dụ: Nguyễn Minh Anh (Em gái)"
              className="w-full h-11 rounded-lg border border-border px-3.5 text-sm focus:border-[#047857] focus:outline-none"
            />
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Mã lấy hộ chỉ dùng được đúng 1 lần mở ngăn tủ. Ngay khi người thân mở tủ lấy hàng, hệ
            thống sẽ tự ghi nhận vào lịch sử đóng mở tủ.
          </p>
          <Button type="submit" size="lg" disabled={proxyBusy} className="w-full">
            <UserCheck className="h-5 w-5" strokeWidth={1.85} />
            <span>{proxyBusy ? "Đang tạo mã lấy hộ..." : "Tạo mã OTP lấy hộ ngay"}</span>
          </Button>
        </form>
      </ResponsiveSheet>

      {/* Reverse Return Sheet */}
      <ResponsiveSheet
        open={returnOpen}
        onClose={() => setReturnOpen(false)}
        title="Gửi trả hàng lại cửa hàng qua tủ"
        subtitle="Chọn trạm tủ gần bạn để gửi lại — sinh viên chiều về sẽ mang trả cửa hàng"
      >
        <form onSubmit={handleCreateReturn} className="space-y-4 text-sm">
          <div>
            <label className="block font-medium text-foreground mb-1.5">
              Chọn Tủ gửi đồ gần bạn nhất *
            </label>
            <select
              value={returnLockerId}
              onChange={(e) => setReturnLockerId(e.target.value)}
              className="w-full h-11 rounded-lg border border-border bg-white px-3 text-sm"
            >
              {lockers.map((l) => (
                <option key={l.id} value={l.id}>
                  [{l.code}] {l.name} — {l.district} (Trống {l.availableSlots})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-foreground mb-1.5">
              Lý do đổi / trả hàng *
            </label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Ví dụ: Đổi size lớn hơn hoặc đổi màu sản phẩm..."
              className="w-full rounded-lg border border-border px-3.5 py-2.5 text-sm focus:border-[#047857] focus:outline-none"
            />
          </div>
          <Button type="submit" size="lg" disabled={returnBusy} className="w-full">
            <RotateCcw className="h-5 w-5" strokeWidth={1.85} />
            <span>{returnBusy ? "Đang tạo đơn gửi trả..." : "Xác nhận tạo đơn gửi trả"}</span>
          </Button>
        </form>
      </ResponsiveSheet>

      {/* Buyer Damage Report Sheet */}
      <ResponsiveSheet
        open={disputeOpen}
        onClose={() => setDisputeOpen(false)}
        title="Báo hàng hư hỏng hoặc rách tem"
        subtitle="Hệ thống sẽ tạm giữ thanh toán và đối chiếu ảnh chụp giữa 4 mốc đóng mở tủ"
      >
        <form onSubmit={handleSubmitDispute} className="space-y-4 text-sm">
          <div>
            <label className="block font-medium text-foreground mb-1.5">
              Tình trạng bạn gặp phải *
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "WET_BOX", label: "Vỏ móp / Ướt" },
                { id: "DAMAGED_SEAL", label: "Rách tem dán" },
                { id: "INNER_DAMAGE", label: "Vỡ đồ bên trong" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDisputeType(opt.id as typeof disputeType)}
                  className={`py-2.5 px-2 rounded-lg border text-xs font-semibold transition-transform ${
                    disputeType === opt.id
                      ? "border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]"
                      : "border-border bg-white text-muted-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-foreground">Ảnh chụp thực tế *</span>
              <div className="flex gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#B91C1C] text-white px-3 py-1.5 text-xs font-semibold cursor-pointer hover:bg-[#991B1B]">
                  <Camera className="h-4 w-4" strokeWidth={1.85} />
                  <span>{uploadingM4 ? "Đang tải..." : "Tải ảnh lên"}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleDisputeUpload(e)}
                    className="hidden"
                  />
                </label>
                {allowDemoPhotos && (
                  <button
                    type="button"
                    onClick={() =>
                      setDisputePhotoUrl(
                        disputeType === "INNER_DAMAGE"
                          ? "/demo/checkpoint-inner-break.svg"
                          : "/demo/checkpoint-wet-corner.svg",
                      )
                    }
                    className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
                  >
                    Dùng ảnh mẫu
                  </button>
                )}
              </div>
            </div>
            {disputePhotoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={disputePhotoUrl}
                alt="Ảnh tình trạng hàng"
                className="h-28 rounded-lg border border-border object-cover bg-white"
              />
            )}
          </div>

          <div>
            <label className="block font-medium text-foreground mb-1.5">
              Mô tả tình trạng gói hàng *
            </label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={disputeDesc}
              onChange={(e) => setDisputeDesc(e.target.value)}
              placeholder="Mô tả rõ tình trạng vỏ hộp, tem dán và sản phẩm bên trong..."
              className="w-full rounded-lg border border-border px-3.5 py-2.5 text-sm focus:border-[#047857] focus:outline-none"
            />
          </div>

          <Button
            type="submit"
            size="lg"
            variant="destructive"
            disabled={disputeBusy || !disputePhotoUrl}
            className="w-full"
          >
            <ShieldAlert className="h-5 w-5" strokeWidth={1.85} />
            <span>{disputeBusy ? "Đang gửi yêu cầu..." : "Gửi yêu cầu kiểm tra & bảo vệ"}</span>
          </Button>
        </form>
      </ResponsiveSheet>

      {order && <ReceiverTrackOnboarding ready={!loading && !chatOpen} />}

      {order && (
        <UniWayCopilotDrawer
          roleContext="RECEIVER"
          trackingCode={order.trackingCode}
          trackToken={params.token}
          onApplySupportDraft={(draft: CopilotDraftIssue) => {
            if (!order.recipientPickupToken) {
              setPhoneVerifyError(
                "Vui lòng nhập 4 số cuối SĐT người nhận trước khi gửi yêu cầu kiểm tra đơn hàng."
              );
              phoneVerifyFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
              return;
            }
            if (
              draft.suggestedCategory === "WET_BOX" ||
              draft.suggestedCategory === "DAMAGED_SEAL" ||
              draft.suggestedCategory === "INNER_DAMAGE"
            ) {
              setDisputeType(draft.suggestedCategory);
            }
            setDisputeDesc(draft.draftBody);
            setDisputeOpen(true);
          }}
          onEscalateToHuman={(draft) => {
            if (draft?.draftBody) {
              setDisputeDesc(draft.draftBody);
            }
            if (order.status === "COMPLETED") {
              if (!order.recipientPickupToken) {
                setPhoneVerifyError(
                  "Vui lòng nhập 4 số cuối SĐT người nhận trước khi gửi khiếu nại."
                );
                phoneVerifyFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                return;
              }
              setDisputeOpen(true);
            } else {
              setBannerMsg(
                "Tổng đài hỗ trợ UniWay Hà Nội: 1900 6868 (06:00–22:00) — nhân viên đang tiếp nhận hỗ trợ đơn " +
                  order.trackingCode
              );
            }
          }}
        />
      )}
    </div>
  );
}
