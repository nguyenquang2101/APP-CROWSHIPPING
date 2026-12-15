"use client";
import { TransitPulse } from "./TransitPulse";

import { ActionButton, StepTransition, EmptyState } from "@/components/motion/MotionPrimitives";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import { OrderChatBox } from "@/components/OrderChatBox";
import { LiveGpsTripCard } from "@/components/student/LiveGpsTripCard";
import { formatVnd } from "@/lib/utils";
import { getProviderMeta } from "@/lib/lockers/types";
import { compressImageForAi } from "@/lib/ai/client-image";
import { PodVisionBadge, type PodInspectionResult } from "@/components/ai/PodVisionBadge";
import { PRACTICE_ORDER_ID } from "@/components/onboarding/practice-order";
import type { BundlingSummary, StudentOrderItem, WarmGlowPayload } from "./types";
import {
  MapPin,
  Camera,
  CheckCircle2,
  ShieldAlert,
  Cpu,
  MessageSquare,
  ArrowRight,
  LockOpen,
  QrCode,
  GitBranch,
  WifiOff,
  Compass,
  XCircle,
  KeyRound,
  Route,
  Zap,
  RotateCcw,
} from "lucide-react";

function OtpDigits({ code }: { code: string }) {
  if (!/^\d{6}$/.test(code)) return <>{code}</>;
  return (
    <span className="whitespace-nowrap tabular-nums">
      {code.slice(0, 3)}
      <span className="ml-[0.35em]">{code.slice(3)}</span>
    </span>
  );
}

function isCounter(locker: StudentOrderItem["pickupLocker"]) {
  return locker.integrationMode === "PUDO_COUNTER" || locker.provider === "UNIWAY_PUDO";
}

interface ActiveTripsTabProps {
  orders: StudentOrderItem[];
  initialOrderId?: string;
  allowDemoPhotos?: boolean;
  bundling?: BundlingSummary;
  isOffline?: boolean;
  onRefresh: () => Promise<void>;
  incomingChat?: string;
  onChatOpened?: () => void;
  onWarmGlow: (payload: WarmGlowPayload) => void;
  onOpenIncident: (order: StudentOrderItem) => void;
  onPracticeAdvance?: (nextStatus: "PICKED_UP" | "IN_TRANSIT" | "COMPLETED") => void;
}

export function ActiveTripsTab({
  orders,
  initialOrderId,
  allowDemoPhotos = false,
  incomingChat,
  onChatOpened,
  bundling,
  isOffline = false,
  onRefresh,
  onWarmGlow,
  onOpenIncident,
  onPracticeAdvance,
}: ActiveTripsTabProps) {
  const [selectedIdx, setSelectedIdx] = useState(() =>
    Math.max(
      0,
      orders.findIndex((o) => o.id === initialOrderId),
    ),
  );

  useEffect(() => {
    if (!initialOrderId) return;
    const found = orders.findIndex((o) => o.id === initialOrderId);
    if (found >= 0) {
      setSelectedIdx(found);
    }
  }, [initialOrderId, orders]);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [qrOrder, setQrOrder] = useState<StudentOrderItem | null>(null);
  const [chatOrder, setChatOrder] = useState<StudentOrderItem | null>(null);
  const [recipientChat, setRecipientChat] = useState(false);
  useEffect(() => {
    const incoming = incomingChat && orders.find((order) => order.id === incomingChat);
    if (!incoming) return;
    setRecipientChat(true);
    setChatOrder(incoming);
    onChatOpened?.();
  }, [incomingChat, orders, onChatOpened]);

  // Mốc 2 Reject at Pickup sheet state (0 penalty)
  const [rejectOrder, setRejectOrder] = useState<StudentOrderItem | null>(null);
  const [rejectCondition, setRejectCondition] = useState<
    "MINOR_DENT" | "WET" | "DAMAGED" | "SEAL_BROKEN" | "OVERWEIGHT"
  >("WET");
  const [rejectPhotoUrl, setRejectPhotoUrl] = useState<string>("");
  const [rejectNote, setRejectNote] = useState<string>("");
  const [rejectBusy, setRejectBusy] = useState(false);

  // Mốc 3 Dropoff mandatory photo & BYOL destination code state (keyed by orderId)
  const [dropoffPhotos, setDropoffPhotos] = useState<Record<string, string>>({});
  const [byolDropoffSlots, setByolDropoffSlots] = useState<Record<string, string>>({});
  const [byolDropoffCodes, setByolDropoffCodes] = useState<Record<string, string>>({});
  const [uploadingStagePhoto, setUploadingStagePhoto] = useState(false);

  // Vision AI POD Guard state (Mốc 2 & Mốc 3)
  const [pendingStage2, setPendingStage2] = useState<{
    orderId: string;
    photoUrl: string;
    mode?: "GEMINI_VISION" | "FALLBACK";
    result: PodInspectionResult | null;
    loading: boolean;
    dismissed: boolean;
  } | null>(null);
  const [stage3Vision, setStage3Vision] = useState<
    Record<
      string,
      {
        mode?: "GEMINI_VISION" | "FALLBACK";
        result: PodInspectionResult | null;
        loading: boolean;
        dismissed: boolean;
      }
    >
  >({});

  // 1-Tap Live Station Check-in state
  const [checkinBusyCode, setCheckinBusyCode] = useState<string | null>(null);
  const [cancellingBundleId, setCancellingBundleId] = useState<string | null>(null);

  // Roadie Anti-Lockup: Emergency Release + 5,000đ Stipend sheet state
  const [emergencyOrder, setEmergencyOrder] = useState<{
    order: StudentOrderItem;
    stage: "ORIGIN_LOCKER" | "DEST_LOCKER";
  } | null>(null);
  const [emergencyReason, setEmergencyReason] = useState<
    "LOCKER_DOOR_JAMMED" | "SLOT_EMPTY_NO_PARCEL" | "DEST_LOCKER_FULL" | "BYOL_CODE_FAILED"
  >("LOCKER_DOOR_JAMMED");
  const [emergencyPhotoUrl, setEmergencyPhotoUrl] = useState<string>("");
  const [emergencyNote, setEmergencyNote] = useState<string>("");
  const [emergencyBusy, setEmergencyBusy] = useState(false);

  async function handleEmergencyRelease(e: React.FormEvent) {
    e.preventDefault();
    if (!emergencyOrder) return;
    if (!emergencyPhotoUrl) {
      alert("Hãy chụp hoặc chọn ảnh hiện trường để gửi báo cáo.");
      return;
    }
    setEmergencyBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/student/orders/${emergencyOrder.order.id}/emergency-release`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          faultStage: emergencyOrder.stage,
          reasonCode: emergencyReason,
          photoUrl: emergencyPhotoUrl,
          note: emergencyNote.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setEmergencyOrder(null);
        setEmergencyPhotoUrl("");
        setEmergencyNote("");
        setSelectedIdx(0);
        setFeedback(json.message);
        await onRefresh();
      } else {
        alert(json.error || "Không thể giải phóng đơn khẩn cấp");
      }
    } finally {
      setEmergencyBusy(false);
    }
  }

  async function handleReleaseBundleOrder(order: StudentOrderItem) {
    setCancellingBundleId(order.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/student/orders/${order.id}/cancel-bundle-item`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason:
            "Sinh viên gỡ đơn khỏi chuỗi ghép trước khi lấy tủ — tính lại lộ trình tối ưu (0 phạt)",
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setFeedback(json.message);
        setSelectedIdx(0);
        await onRefresh();
      } else {
        alert(json.error || "Không thể gỡ đơn khỏi chuỗi ghép");
      }
    } finally {
      setCancellingBundleId(null);
    }
  }

  // Arrival changes the instructions only. The server confirms the handoff after the photo.
  const [atDestination, setAtDestination] = useState<string | null>(null);
  const safeIdx = Math.min(selectedIdx, Math.max(0, orders.length - 1));
  const focusedOrder = useMemo(() => orders[safeIdx] ?? null, [orders, safeIdx]);

  function getCurrentStep(status: string): number {
    if (status === "MATCHED") return 1;
    if (status === "PICKED_UP") return 2;
    if (status === "IN_TRANSIT") return 3;
    return 4;
  }

  async function handleQuickPickup(order: StudentOrderItem) {
    if (order.id === PRACTICE_ORDER_ID && onPracticeAdvance) {
      setFeedback(
        "Luyện tập an toàn: Đã mở ngăn S04 tại Ga Cát Linh — chuyển sang kiểm tra tem Mốc 2!",
      );
      onPracticeAdvance("PICKED_UP");
      return;
    }
    setBusyOrderId(order.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/kiosk/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lockerCode: order.pickupLocker.code,
          actionType: "STUDENT_PICKUP",
          codeInput: order.qrPickupCode,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setFeedback(data.message);
        await onRefresh();
      } else {
        alert(data.error || "Chưa thể xác nhận lấy hàng");
      }
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleVerifySeal(order: StudentOrderItem, customPhoto?: string) {
    if (order.id === PRACTICE_ORDER_ID && onPracticeAdvance) {
      setDropoffPhotos((p) => ({ ...p, [order.id]: "/demo/checkpoint-intact.svg" }));
      setFeedback(
        "Luyện tập an toàn: Đã lưu ảnh Mốc 2 nguyên vẹn — bật GPS và tới tủ đích Ga Hà Đông!",
      );
      onPracticeAdvance("IN_TRANSIT");
      return;
    }
    setBusyOrderId(order.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/student/orders/${order.id}/verify-seal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sealPhotoUrl: customPhoto || "/demo/seal-verified.svg",
          ...(order.legId ? { legId: order.legId } : {}),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setFeedback(data.message);
        await onRefresh();
      } else {
        alert(data.error || "Không thể xác nhận tem niêm phong");
      }
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleSealFileChange(
    order: StudentOrderItem,
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    if (rawFile.size > 10 * 1024 * 1024) {
      alert("Dung lượng ảnh quá lớn (tối đa 10 MB trước khi nén).");
      return;
    }
    setBusyOrderId(order.id);
    setFeedback(null);
    setPendingStage2({
      orderId: order.id,
      photoUrl: "",
      result: null,
      loading: true,
      dismissed: false,
    });
    try {
      let uploadFile = rawFile;
      let base64Data: string | undefined;
      let mimeType: string | undefined;

      try {
        const compressed = await compressImageForAi(rawFile, 1024, 0.8);
        uploadFile = compressed.file;
        base64Data = compressed.base64Data;
        mimeType = compressed.mimeType;
      } catch {
        // Fallback to raw file if Canvas unavailable
      }

      const formData = new FormData();
      formData.append("file", uploadFile);
      formData.append("category", "seal-photos");
      const uploadRes = await fetch("/api/uploads", {
        method: "POST",
        body: formData,
      });
      const uploadData = await uploadRes.json();
      if (!uploadRes.ok) {
        alert(uploadData.error || "Không thể tải ảnh tem niêm phong");
        setPendingStage2(null);
        setBusyOrderId(null);
        return;
      }

      const uploadedUrl = uploadData.url as string;

      // Run Gemini Vision POD inspection (<= 10s timeout + graceful fallback)
      let inspection: PodInspectionResult | null = null;
      let mode: "GEMINI_VISION" | "FALLBACK" = "FALLBACK";
      try {
        const aiRes = await fetch("/api/ai/vision/inspect-pod", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stage: "STUDENT_PICKUP",
            imageBase64: base64Data,
            mimeType,
            photoUrl: uploadedUrl,
            orderId: order.id,
          }),
        });
        const aiJson = await aiRes.json();
        if (aiJson?.inspection) {
          inspection = aiJson.inspection as PodInspectionResult;
          mode = aiJson.mode === "GEMINI_VISION" ? "GEMINI_VISION" : "FALLBACK";
        }
      } catch {
        // Graceful fallback -> never block delivery
      }

      const needsAttention =
        inspection &&
        mode === "GEMINI_VISION" &&
        (inspection.isBlurry || !inspection.sealVisible || inspection.condition !== "INTACT");

      if (needsAttention) {
        setPendingStage2({
          orderId: order.id,
          photoUrl: uploadedUrl,
          mode,
          result: inspection,
          loading: false,
          dismissed: false,
        });
        setBusyOrderId(null);
        return;
      }

      setPendingStage2(null);
      await handleVerifySeal(order, uploadedUrl);
    } catch {
      alert("Lỗi kết nối khi tải ảnh tem niêm phong");
      setPendingStage2(null);
      setBusyOrderId(null);
    }
  }

  async function uploadCheckpointPhoto(
    rawFile: File,
    inspectOrderId?: string,
  ): Promise<string | null> {
    if (rawFile.size > 10 * 1024 * 1024) {
      alert("Dung lượng ảnh tối đa 10 MB (JPEG, PNG, WebP).");
      return null;
    }
    setUploadingStagePhoto(true);
    try {
      let uploadFile = rawFile;
      let base64Data: string | undefined;
      let mimeType: string | undefined;
      try {
        const compressed = await compressImageForAi(rawFile, 1024, 0.8);
        uploadFile = compressed.file;
        base64Data = compressed.base64Data;
        mimeType = compressed.mimeType;
      } catch {
        // Fallback to raw file
      }

      const fd = new FormData();
      fd.append("file", uploadFile);
      fd.append("category", "checkpoints");
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) {
        alert(json.error || "Không thể tải ảnh bằng chứng");
        return null;
      }
      const uploadedUrl = json.url as string;

      if (inspectOrderId) {
        setStage3Vision((prev) => ({
          ...prev,
          [inspectOrderId]: { result: null, loading: true, dismissed: false },
        }));
        fetch("/api/ai/vision/inspect-pod", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stage: "STUDENT_DROPOFF",
            imageBase64: base64Data,
            mimeType,
            photoUrl: uploadedUrl,
            orderId: inspectOrderId,
          }),
        })
          .then((r) => r.json())
          .then((aiJson) => {
            if (aiJson?.inspection) {
              setStage3Vision((prev) => ({
                ...prev,
                [inspectOrderId]: {
                  mode: aiJson.mode,
                  result: aiJson.inspection,
                  loading: false,
                  dismissed: false,
                },
              }));
            } else {
              setStage3Vision((prev) => ({
                ...prev,
                [inspectOrderId]: { result: null, loading: false, dismissed: false },
              }));
            }
          })
          .catch(() => {
            setStage3Vision((prev) => ({
              ...prev,
              [inspectOrderId]: { result: null, loading: false, dismissed: false },
            }));
          });
      }

      return uploadedUrl;
    } finally {
      setUploadingStagePhoto(false);
    }
  }

  async function handleRejectAtPickup(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectOrder) return;
    if (!rejectPhotoUrl) {
      alert("Vui lòng chụp/tải ảnh Mốc 2 bằng chứng lỗi hộp/tem trước khi từ chối.");
      return;
    }
    setRejectBusy(true);
    try {
      const res = await fetch(`/api/student/orders/${rejectOrder.id}/reject-pickup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          photoUrl: rejectPhotoUrl,
          conditionStatus: rejectCondition,
          note: rejectNote.trim() || `Phát hiện lỗi ${rejectCondition} ngay tại tủ đi.`,
          ...(rejectOrder.legId ? { legId: rejectOrder.legId } : {}),
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setRejectOrder(null);
        setRejectPhotoUrl("");
        setRejectNote("");
        setFeedback(json.message);
        await onRefresh();
      } else {
        alert(json.error || "Chưa thể gửi yêu cầu từ chối nhận hàng");
      }
    } finally {
      setRejectBusy(false);
    }
  }

  async function handleStationCheckin(order: StudentOrderItem, stationCode: string) {
    setCheckinBusyCode(stationCode);
    setFeedback(null);
    try {
      const res = await fetch(`/api/student/orders/${order.id}/checkin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stationCode }),
      });
      const json = await res.json();
      if (res.ok) {
        setFeedback(json.message);
        await onRefresh();
      } else {
        alert(json.error || "Không thể cập nhật ga/trạm hiện tại");
      }
    } finally {
      setCheckinBusyCode(null);
    }
  }

  async function handleQuickDropoff(order: StudentOrderItem) {
    if (order.id === PRACTICE_ORDER_ID && onPracticeAdvance) {
      setFeedback("Luyện tập an toàn: Đã nạp ngăn S09 tại Ga Hà Đông! +20.000đ mẫu.");
      onPracticeAdvance("COMPLETED");
      return;
    }
    const targetDropoff =
      order.status === "REROUTING_FALLBACK" && order.fallbackLocker
        ? order.fallbackLocker
        : order.dropoffLocker;
    if (isCounter(targetDropoff)) {
      setQrOrder(order);
      return;
    }
    const stage3Photo = dropoffPhotos[order.id];
    if (!stage3Photo) {
      alert("Hãy chụp ảnh gói hàng trước khi xác nhận.");
      return;
    }
    const isDropByol = targetDropoff.integrationMode === "PASSTHROUGH_BYOL";
    const extSlot = (byolDropoffSlots[order.id] || "").trim().toUpperCase();
    const extCode = (byolDropoffCodes[order.id] || "").trim();
    if (isDropByol && (!extSlot || extCode.length < 4)) {
      alert(
        `Trạm ${targetDropoff.shortName} là tủ đối tác thuê ngoài — vui lòng nhập Số ngăn và Mã mở tủ (≥ 4 ký tự) từ app tủ để gửi người nhận.`,
      );
      return;
    }
    setBusyOrderId(order.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/kiosk/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lockerCode: targetDropoff.code,
          actionType: "STUDENT_DROPOFF",
          codeInput: order.qrDropoffCode,
          checkpointPhotoUrl: stage3Photo,
          conditionStatus: "INTACT",
          ...(isDropByol
            ? { externalDropoffSlot: extSlot, externalDropoffCode: extCode }
            : {}),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setQrOrder(null);
        await onRefresh();
        if (data.warmGlow) {
          onWarmGlow(data.warmGlow);
        } else {
          setFeedback(data.message);
        }
      } else {
        alert(data.error || "Chưa thể xác nhận gửi hàng");
      }
    } finally {
      setBusyOrderId(null);
    }
  }

  if (!focusedOrder) {
    return (
      <EmptyState
        icon={Compass}
        title="Chưa có chuyến đang giao"
        description="Vào Tìm đơn để chọn một gói hàng cùng đường đi học."
      />
    );
  }

  const stepLabels = ["Lấy hàng", "Kiểm tra", "Di chuyển", "Gửi hàng"];
  const isPractice = focusedOrder.id === PRACTICE_ORDER_ID;
  const routeStep = getCurrentStep(focusedOrder.status);
  const tripKey = focusedOrder.legId ?? focusedOrder.id;
  const step = routeStep === 3 && (atDestination === tripKey || isPractice) ? 4 : routeStep;
  const isPickupStage = step === 1;
  const isReroutingFallback = focusedOrder.status === "REROUTING_FALLBACK";
  const effectiveDropoffLocker =
    isReroutingFallback && focusedOrder.fallbackLocker
      ? focusedOrder.fallbackLocker
      : focusedOrder.dropoffLocker;
  const activeQrCode = isPickupStage ? focusedOrder.qrPickupCode : focusedOrder.qrDropoffCode;
  const activeOtp =
    isPickupStage && focusedOrder.decryptedExternalPickupCode
      ? focusedOrder.decryptedExternalPickupCode
      : isPickupStage
        ? focusedOrder.otpPickup
        : focusedOrder.otpDropoff;
  const activeLocker = isPickupStage ? focusedOrder.pickupLocker : effectiveDropoffLocker;
  const pickupProvider = getProviderMeta(focusedOrder.pickupLocker.provider);
  const pickupCounter = isCounter(focusedOrder.pickupLocker);
  const dropoffProvider = getProviderMeta(effectiveDropoffLocker.provider);
  const dropoffCounter = isCounter(effectiveDropoffLocker);
  const isDropoffByol = effectiveDropoffLocker.integrationMode === "PASSTHROUGH_BYOL";
  const atCounter = isCounter(activeLocker);
  const bundledStops = bundling?.bundledRouteStops ?? [];
  const totalBundleReward =
    bundling?.totalActiveRewardVnd ?? orders.reduce((s, o) => s + o.rewardVnd, 0);

  return (
    <div className="space-y-4">
      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-brand shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Multi-Order Bundle Switcher + Auto-Ordered Stop Sequence (Lalamove/GrabExpress reroute pattern) */}
      {orders.length > 1 && (
        <div className="rounded-2xl border border-border bg-white p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-foreground flex items-center gap-1.5">
              <Route className="h-4 w-4 text-brand" />
              Chuỗi ghép {orders.length} đơn cùng tuyến · Thứ tự dừng tối ưu
            </span>
            <span className="font-extrabold text-brand">
              Tổng thực nhận: +{formatVnd(totalBundleReward)}
            </span>
          </div>

          {bundledStops.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {bundledStops.map((stop) => (
                <div
                  key={`${stop.orderId}-${stop.action}-${stop.sequence}`}
                  className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    stop.action === "PICKUP"
                      ? "bg-[var(--uw-metro3-bg)] border-blue-200 text-metro3"
                      : "bg-brand-soft border-emerald-200 text-brand"
                  }`}
                >
                  <span className="font-extrabold mr-1">#{stop.sequence}</span>
                  <span>
                    {stop.action === "PICKUP" ? "Lấy" : "Trả"} {stop.lockerShortName}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 overflow-x-auto pt-1">
            {orders.map((o, idx) => {
              const active = idx === safeIdx;
              return (
                <button
                  key={o.legId ? `${o.id}-${o.legId}` : o.id}
                  type="button"
                  onClick={() => setSelectedIdx(idx)}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-bold whitespace-nowrap transition-transform ${
                    active
                      ? "bg-[#0F172A] text-white border-[#0F172A]"
                      : "bg-background text-muted-foreground border-border hover:bg-slate-100"
                  }`}
                >
                  Chuyến {idx + 1}: {o.pickupLocker.shortName} → {o.dropoffLocker.shortName} (
                  {o.weightKg} kg · +{formatVnd(o.rewardVnd)})
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ACTIVE TRIP FOCUS MODE CARD */}
      <Card className="border-border overflow-hidden">
        {/* Focus Header + 4-Step Visual Stepper */}
        <div className="bg-brand-hover text-white p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Badge className="bg-white/20 text-white border border-white/30 text-xs">
                  <Compass className="h-3 w-3" />
                  Đang giao
                </Badge>
                <span className="font-mono text-xs font-bold bg-black/20 px-2 py-0.5 rounded">
                  {focusedOrder.trackingCode}
                </span>
                {focusedOrder.isRelay && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold bg-indigo-500/80 px-2 py-0.5 rounded-full">
                    <GitBranch className="h-3 w-3" />
                    Tiếp sức chặng {focusedOrder.legNumber ?? 1}/2
                  </span>
                )}
                {focusedOrder.serviceTier === "DIRECT_EXPRESS" && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold bg-blue-500 px-2 py-0.5 rounded-full">
                    <Zap className="h-3 w-3" />
                    Giao thẳng 1-1
                  </span>
                )}
                {isReroutingFallback && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold bg-amber-400 text-slate-950 px-2 py-0.5 rounded-full">
                    <RotateCcw className="h-3 w-3" />
                    Đang chuyển điểm dự phòng (+5.000đ)
                  </span>
                )}
              </div>
              <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-1.5 flex-wrap">
                <span>{focusedOrder.pickupLocker.shortName}</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
                <span>{effectiveDropoffLocker.shortName}</span>
              </h2>
              <p className="text-xs text-emerald-100 truncate">
                {focusedOrder.itemTitle} · {focusedOrder.weightKg} kg
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-xs text-emerald-100">Tiền công</p>
              <p className="text-xl font-extrabold">+{formatVnd(focusedOrder.rewardVnd)}</p>
            </div>
          </div>

          {/* 4-Step Progress Indicator */}
          <div className="grid grid-cols-4 gap-1.5">
            {stepLabels.map((lbl, idx) => {
              const sNum = idx + 1;
              const isDone = step > sNum;
              const isCurrent = step === sNum;
              return (
                <div
                  key={lbl}
                  aria-current={isCurrent ? "step" : undefined}
                  className={`rounded-lg px-1 py-2 text-center text-xs font-semibold transition-transform ${
                    isCurrent
                      ? "bg-white text-emerald-800 shadow-sm"
                      : isDone
                        ? "bg-emerald-900/40 text-emerald-100"
                        : "bg-white/10 text-white"
                  }`}
                >
                  {isDone ? (
                    <>
                      <CheckCircle2 aria-hidden className="uw-check inline h-4 w-4" />
                      <span className="sr-only">Xong · </span>
                    </>
                  ) : null}
                  <span className={isDone ? "sr-only sm:not-sr-only sm:ml-1" : ""}>{lbl}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* SINGLE NEXT ACTION PANEL (Focus Mode) */}
        <CardContent className="p-4 sm:p-5 space-y-4">
          {!isPractice && (
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                className="px-2 text-xs text-brand"
                disabled={isOffline}
                onClick={() => {
                  setRecipientChat(true);
                  setChatOrder(focusedOrder);
                }}
              >
                <MessageSquare size={16} />
                Nhắn người nhận
              </Button>
              <Button
                variant="outline"
                className="px-2 text-xs"
                disabled={isOffline}
                onClick={() => {
                  setRecipientChat(false);
                  setChatOrder(focusedOrder);
                }}
              >
                <MessageSquare size={16} />
                Nhắn cửa hàng
              </Button>
              <Button asChild variant="secondary" size="sm" className="col-span-2 text-brand-hover">
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={
                    "https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=" +
                    activeLocker.lat +
                    "," +
                    activeLocker.lng
                  }
                >
                  <Compass size={16} />
                  Chỉ đường đến {activeLocker.shortName}
                </a>
              </Button>
            </div>
          )}
          <StepTransition step={tripKey + "-" + step}>
            {step === 1 && (
              <div className="rounded-2xl border-2 border-emerald-200 bg-brand-soft p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-xs font-extrabold uppercase tracking-wider text-brand">
                        Bước 1 · Lấy hàng tại điểm gửi
                      </p>
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-bold ${pickupProvider.badgeClass}`}
                      >
                        {pickupCounter ? "Quầy ký gửi" : pickupProvider.shortBadge}
                      </span>
                    </div>
                    <h3 className="text-base font-extrabold text-foreground">
                      {focusedOrder.pickupLocker.name}
                    </h3>
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-brand shrink-0" />
                      <span>
                        {focusedOrder.pickupLocker.address}
                        {focusedOrder.pickupSlotCode
                          ? ` · ${pickupCounter ? "Vị trí" : "Ngăn"} ${focusedOrder.pickupSlotCode}`
                          : ""}
                      </span>
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-emerald-200 px-3 py-1.5 text-center shrink-0">
                    <p className="text-xs text-muted-foreground font-bold uppercase">
                      {focusedOrder.decryptedExternalPickupCode ? "Mã mở tủ" : "Mã lấy"}
                    </p>
                    <p className="font-mono text-base font-extrabold text-brand">
                      {focusedOrder.decryptedExternalPickupCode || (
                        <OtpDigits code={focusedOrder.otpPickup} />
                      )}
                    </p>
                  </div>
                </div>

                {/* Decrypted BYOL External Access Code Callout (shown ONLY to assigned student) */}
                {focusedOrder.decryptedExternalPickupCode && (
                  <div className="rounded-xl bg-[#FFFBEB] border border-amber-300 p-3 text-xs space-y-1">
                    <p className="font-bold text-[#B45309] flex items-center gap-1.5">
                      <KeyRound className="h-4 w-4 shrink-0" />
                      Mã thuê tủ ngoài ({pickupProvider.shortBadge})
                    </p>
                    <p className="text-foreground">
                      Ngăn tủ:{" "}
                      <b className="font-mono">
                        {focusedOrder.externalPickupSlot || focusedOrder.pickupSlotCode}
                      </b>{" "}
                      · Mã mở tủ:{" "}
                      <b className="font-mono text-sm text-brand bg-white px-2 py-0.5 rounded border border-amber-200">
                        {focusedOrder.decryptedExternalPickupCode}
                      </b>
                    </p>
                  </div>
                )}

                {/* Denmark CrowdShip Visual Locker Wayfinding Card + Pickup Action */}
                <div data-tour="active-trip-locker-guide" className="space-y-3 rounded-xl">
                  <div className="rounded-xl bg-white border border-emerald-200 overflow-hidden">
                    <div className="px-3 py-2 bg-background border-b border-border flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-brand" />
                        Lối vào điểm lấy ({focusedOrder.pickupLocker.shortName})
                      </span>
                      <span className="text-xs font-semibold text-brand bg-brand-soft px-2 py-0.5 rounded-full">
                        Định vị lối vào
                      </span>
                    </div>
                    <div className="p-2.5 grid sm:grid-cols-5 gap-3 items-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={
                          focusedOrder.pickupLocker.landmarkPhotoUrl ||
                          "/demo/wayfinding-metro-2a.svg"
                        }
                        alt={`Vị trí điểm lấy ${focusedOrder.pickupLocker.shortName}`}
                        className="sm:col-span-2 w-full h-24 object-cover rounded-lg border border-border bg-background"
                      />
                      <div className="sm:col-span-3 space-y-1 text-xs">
                        <p className="font-semibold text-foreground leading-snug">
                          {focusedOrder.pickupLocker.walkingHint ||
                            focusedOrder.pickupLocker.address}
                        </p>
                        <p className="text-xs text-muted-foreground whitespace-pre-line leading-relaxed">
                          {focusedOrder.pickupLocker.providerInstructions ||
                            pickupProvider.defaultInstructions}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <Button
                      type="button"
                      onClick={() => setQrOrder(focusedOrder)}
                      className="min-h-[48px] text-sm font-extrabold rounded-xl"
                    >
                      <QrCode className="h-4 w-4" />
                      {pickupCounter ? "Đưa mã QR cho Quầy PUDO" : "Mã lấy hàng"}
                    </Button>
                    {pickupCounter ? (
                      <Button
                        asChild
                        variant="outline"
                        className="min-h-[48px] text-sm font-bold rounded-xl border-emerald-300 bg-white text-brand hover:bg-emerald-50"
                      >
                        <Link href="/pudo" target="_blank">
                          <LockOpen className="h-4 w-4" />
                          Mở Cổng Quầy PUDO xác nhận
                        </Link>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        data-tour="active-trip-qr-btn"
                        variant="outline"
                        disabled={(!isPractice && isOffline) || busyOrderId === focusedOrder.id}
                        onClick={() => void handleQuickPickup(focusedOrder)}
                        className="min-h-[48px] text-sm font-bold rounded-xl border-emerald-300 bg-white text-brand hover:bg-emerald-50"
                      >
                        <LockOpen className="h-4 w-4" />
                        {busyOrderId === focusedOrder.id
                          ? "Đang xác nhận..."
                          : isPractice
                            ? "Đã mở tủ lấy hàng (Luyện tập)"
                            : "Đã mở tủ lấy hàng"}
                      </Button>
                    )}
                  </div>
                </div>

                {!isPractice && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-emerald-200/70 text-xs text-muted-foreground">
                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => {
                        setEmergencyOrder({ order: focusedOrder, stage: "ORIGIN_LOCKER" });
                        setEmergencyReason("LOCKER_DOOR_JAMMED");
                        setEmergencyPhotoUrl("");
                        setEmergencyNote("");
                      }}
                      className="inline-flex items-center gap-1 font-bold text-[#B91C1C] bg-[#FEF2F2] border border-red-200 px-2.5 py-1.5 rounded-lg hover:bg-red-100"
                    >
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                      Không lấy được hàng · Báo sự cố
                    </button>
                    <button
                      type="button"
                      disabled={isOffline || cancellingBundleId === focusedOrder.id}
                      onClick={() => void handleReleaseBundleOrder(focusedOrder)}
                      className="inline-flex items-center gap-1 font-semibold text-[#B45309] hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {cancellingBundleId === focusedOrder.id
                        ? "Đang tính lại lộ trình..."
                        : orders.length > 1
                          ? "Gỡ đơn và cập nhật lộ trình"
                          : "Trả đơn trước khi lấy"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="rounded-2xl border-2 border-blue-200 bg-blue-50/60 p-4 space-y-3">
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-wider text-blue-700">
                    Bước 2 · Kiểm tra hộp và tem
                  </p>
                  <h3 className="text-base font-extrabold text-slate-900 mt-0.5">
                    Kiểm tra vỏ hộp &amp; tem {focusedOrder.sealCode} trước khi rời trạm
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Nếu hộp móp, ướt hoặc rách tem, bạn có thể từ chối ngay tại điểm lấy mà không bị
                    trừ điểm.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-2.5">
                  {isPractice ? (
                    <Button
                      type="button"
                      data-tour="active-trip-pickup-photo"
                      onClick={() =>
                        void handleVerifySeal(focusedOrder, "/demo/checkpoint-intact.svg")
                      }
                      className="min-h-[48px] rounded-xl bg-brand hover:bg-brand-hover text-white text-xs sm:text-sm font-extrabold"
                    >
                      <Camera className="h-4 w-4 shrink-0" />
                      <span>Chụp &amp; xác nhận tem nguyên vẹn</span>
                    </Button>
                  ) : (
                    <label
                      data-tour="active-trip-pickup-photo"
                      className="min-h-[48px] rounded-xl bg-brand hover:bg-brand-hover text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer px-3 text-center"
                    >
                      <Camera className="h-4 w-4 shrink-0" />
                      <span>Chụp ảnh hộp và tem nguyên vẹn</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        capture="environment"
                        disabled={isOffline || busyOrderId === focusedOrder.id}
                        onChange={(e) => void handleSealFileChange(focusedOrder, e)}
                        className="hidden"
                      />
                    </label>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    disabled={isOffline || busyOrderId === focusedOrder.id}
                    onClick={() => {
                      setRejectOrder(focusedOrder);
                      setRejectCondition("WET");
                      setRejectPhotoUrl("");
                      setRejectNote("");
                    }}
                    className="min-h-[48px] text-xs sm:text-sm font-bold rounded-xl border-rose-300 bg-white text-rose-700 hover:bg-rose-50"
                  >
                    <XCircle className="h-4 w-4 shrink-0" />
                    Hộp hoặc tem hỏng · Từ chối nhận
                  </Button>
                </div>

                {pendingStage2 && pendingStage2.orderId === focusedOrder.id && (
                  <PodVisionBadge
                    stage="STUDENT_PICKUP"
                    loading={pendingStage2.loading}
                    mode={pendingStage2.mode}
                    result={pendingStage2.result}
                    dismissed={pendingStage2.dismissed}
                    onRetake={() => setPendingStage2(null)}
                    onContinueAnyway={() => {
                      const url = pendingStage2.photoUrl;
                      setPendingStage2(null);
                      if (url) void handleVerifySeal(focusedOrder, url);
                    }}
                    onSuggestRejectAtPickup={(cond) => {
                      setRejectOrder(focusedOrder);
                      setRejectCondition(cond);
                      setRejectPhotoUrl(pendingStage2.photoUrl);
                      setRejectNote(
                        pendingStage2.result?.shortAdvice ||
                          `Vision AI phát hiện tình trạng ${cond} ngay tại tủ đi.`,
                      );
                      setPendingStage2(null);
                    }}
                  />
                )}

                <div className="flex justify-end">
                  {allowDemoPhotos && (
                    <button
                      type="button"
                      disabled={isOffline || busyOrderId === focusedOrder.id}
                      onClick={() =>
                        void handleVerifySeal(focusedOrder, "/demo/checkpoint-intact.svg")
                      }
                      className="text-xs font-bold text-blue-700 hover:underline"
                    >
                      Dùng ảnh mẫu để xác nhận →
                    </button>
                  )}
                </div>

                {/* Automatically preview Destination Locker Wayfinding right after closing origin locker! */}
                <div className="rounded-xl bg-white border border-blue-200 overflow-hidden">
                  <div className="px-3 py-2 bg-[var(--uw-metro3-bg)] border-b border-blue-100 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-metro3 flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5" />
                      Lối vào điểm trả ({focusedOrder.dropoffLocker.shortName})
                    </span>
                  </div>
                  <div className="p-2.5 grid sm:grid-cols-5 gap-3 items-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={
                        focusedOrder.dropoffLocker.landmarkPhotoUrl ||
                        "/demo/wayfinding-metro-2a.svg"
                      }
                      alt={`Vị trí điểm trả ${focusedOrder.dropoffLocker.shortName}`}
                      className="sm:col-span-2 w-full h-24 object-cover rounded-lg border border-border bg-background"
                    />
                    <div className="sm:col-span-3 space-y-1 text-xs">
                      <p className="font-semibold text-foreground leading-snug">
                        {focusedOrder.dropoffLocker.walkingHint ||
                          focusedOrder.dropoffLocker.address}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Bạn sẽ gửi hàng tại đây khi đến nơi.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-3 rounded-xl bg-background p-4">
                {focusedOrder.dropoffLocker.landmarkPhotoUrl && (
                  <img
                    className="w-full max-h-44 rounded-lg object-contain"
                    alt={"Lối vào " + focusedOrder.dropoffLocker.shortName}
                    src={focusedOrder.dropoffLocker.landmarkPhotoUrl}
                  />
                )}
                <h3 className="text-lg font-semibold">
                  Bước 3 · Đến {focusedOrder.dropoffLocker.shortName}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {focusedOrder.dropoffLocker.walkingHint || focusedOrder.dropoffLocker.address}
                </p>
                <ActionButton className="w-full" onClick={() => setAtDestination(tripKey)}>
                  Đã đến điểm trả <ArrowRight size={17} />
                </ActionButton>
              </div>
            )}
            {step === 4 && (
              <div data-tour="active-trip-dropoff-section" className="space-y-3">
                {isPractice && (
                  <div
                    data-tour="active-trip-gps-bar"
                    className="rounded-xl border border-emerald-200 bg-brand-soft/85 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 text-brand-deep"
                  >
                    <span className="font-semibold flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                      GPS tự động: Đã qua Ga Láng → Sắp tới tủ đích Ga Hà Đông
                    </span>
                    <span className="font-bold text-brand shrink-0">Tự tắt khi xong</span>
                  </div>
                )}
                <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs font-extrabold uppercase tracking-wider text-teal-800">
                          Bước 4 · Gửi hàng tại điểm đích
                        </p>
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-bold ${dropoffProvider.badgeClass}`}
                        >
                          {dropoffCounter ? "Quầy ký gửi" : dropoffProvider.shortBadge}
                        </span>
                      </div>
                      <h3 className="text-base font-extrabold text-foreground">
                        {effectiveDropoffLocker.name}
                      </h3>
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                        <span>{effectiveDropoffLocker.address}</span>
                      </p>
                    </div>
                    <div className="rounded-xl bg-white border border-teal-200 px-3 py-1.5 text-center shrink-0">
                      <p className="text-xs text-muted-foreground font-bold uppercase">Mã gửi</p>
                      <p className="font-mono text-base font-extrabold text-teal-800">
                        <OtpDigits code={focusedOrder.otpDropoff} />
                      </p>
                    </div>
                  </div>

                  {/* Denmark CrowdShip Visual Locker Wayfinding Card (Destination / Fallback Locker) */}
                  <div className="rounded-xl bg-white border border-teal-200 overflow-hidden">
                    <div className="px-3 py-2 bg-background border-b border-border flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-brand" />
                        Lối vào điểm trả ({effectiveDropoffLocker.shortName})
                      </span>
                      <span className="text-xs font-semibold text-brand bg-brand-soft px-2 py-0.5 rounded-full">
                        {isReroutingFallback ? "Điểm dự phòng" : "Điểm trả"}
                      </span>
                    </div>
                    <div className="p-2.5 grid sm:grid-cols-5 gap-3 items-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={
                          effectiveDropoffLocker.landmarkPhotoUrl ||
                          "/demo/wayfinding-metro-2a.svg"
                        }
                        alt={`Vị trí điểm trả ${effectiveDropoffLocker.shortName}`}
                        className="sm:col-span-2 w-full h-24 object-cover rounded-lg border border-border bg-background"
                      />
                      <div className="sm:col-span-3 space-y-1 text-xs">
                        <p className="font-semibold text-foreground leading-snug">
                          {effectiveDropoffLocker.walkingHint || effectiveDropoffLocker.address}
                        </p>
                        <p className="text-xs text-muted-foreground whitespace-pre-line leading-relaxed">
                          {effectiveDropoffLocker.providerInstructions ||
                            dropoffProvider.defaultInstructions}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* BYOL Destination Slot & Code inputs when destination is PASSTHROUGH_BYOL */}
                  {isDropoffByol && !isPractice && (
                    <div className="rounded-xl border border-amber-300 bg-[#FFFBEB] p-3 space-y-2 text-xs">
                      <p className="font-bold text-[#B45309] flex items-center gap-1.5">
                        <KeyRound className="h-4 w-4 shrink-0" />
                        Nhập Số ngăn &amp; Mã mở tủ {dropoffProvider.shortBadge} để gửi khách nhận
                      </p>
                      <div className="grid sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={byolDropoffSlots[focusedOrder.id] || ""}
                          onChange={(e) =>
                            setByolDropoffSlots((prev) => ({
                              ...prev,
                              [focusedOrder.id]: e.target.value,
                            }))
                          }
                          placeholder="Số ngăn đã nạp (VD: B12)"
                          className="h-10 rounded-lg border border-amber-300 bg-white px-3 font-mono uppercase text-xs"
                        />
                        <input
                          type="text"
                          value={byolDropoffCodes[focusedOrder.id] || ""}
                          onChange={(e) =>
                            setByolDropoffCodes((prev) => ({
                              ...prev,
                              [focusedOrder.id]: e.target.value,
                            }))
                          }
                          placeholder="Mã OTP/QR mở tủ (≥ 4 ký tự)"
                          className="h-10 rounded-lg border border-amber-300 bg-white px-3 font-mono text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {/* Mandatory Stage 3 Photo Capture */}
                  <div className="rounded-xl bg-white border border-teal-200 p-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 flex items-center gap-1.5">
                        <Camera className="h-4 w-4 text-teal-600" />
                        Chụp ảnh khi gửi hàng *
                      </span>
                      <div className="flex items-center gap-1.5">
                        <label className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-brand text-white px-2.5 py-1.5 font-bold cursor-pointer hover:bg-teal-700">
                          <Camera className="h-3.5 w-3.5" />
                          {uploadingStagePhoto ? "Đang tải..." : "Chụp ảnh"}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            capture="environment"
                            disabled={isOffline}
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              const url = await uploadCheckpointPhoto(f, focusedOrder.id);
                              if (url) setDropoffPhotos((p) => ({ ...p, [focusedOrder.id]: url }));
                            }}
                            className="hidden"
                          />
                        </label>
                        {allowDemoPhotos && (
                          <button
                            type="button"
                            onClick={() =>
                              setDropoffPhotos((p) => ({
                                ...p,
                                [focusedOrder.id]: "/demo/checkpoint-intact.svg",
                              }))
                            }
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Dùng ảnh mẫu
                          </button>
                        )}
                      </div>
                    </div>

                    {dropoffPhotos[focusedOrder.id] && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2.5 rounded-lg bg-emerald-50 border border-emerald-200 p-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={dropoffPhotos[focusedOrder.id]}
                            alt="Ảnh Mốc 3"
                            className="h-12 w-16 rounded object-cover border border-emerald-300 bg-white"
                          />
                          <p className="text-xs font-semibold text-emerald-900">
                            Đã lưu ảnh. Kiểm tra lại trước khi xác nhận.
                          </p>
                        </div>
                        {stage3Vision[focusedOrder.id] && (
                          <PodVisionBadge
                            stage="STUDENT_DROPOFF"
                            loading={stage3Vision[focusedOrder.id].loading}
                            mode={stage3Vision[focusedOrder.id].mode}
                            result={stage3Vision[focusedOrder.id].result}
                            dismissed={stage3Vision[focusedOrder.id].dismissed}
                            onRetake={() => {
                              setDropoffPhotos((p) => {
                                const next = { ...p };
                                delete next[focusedOrder.id];
                                return next;
                              });
                              setStage3Vision((prev) => {
                                const next = { ...prev };
                                delete next[focusedOrder.id];
                                return next;
                              });
                            }}
                            onContinueAnyway={() =>
                              setStage3Vision((prev) => ({
                                ...prev,
                                [focusedOrder.id]: {
                                  ...prev[focusedOrder.id],
                                  dismissed: true,
                                },
                              }))
                            }
                          />
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {dropoffCounter && !isPractice ? (
                      <Button
                        asChild
                        className="min-h-[48px] text-sm font-extrabold rounded-xl bg-brand hover:bg-brand-hover"
                      >
                        <Link href="/pudo" target="_blank">
                          <CheckCircle2 className="h-4 w-4" />
                          Bàn giao cho Quầy PUDO (+{formatVnd(focusedOrder.rewardVnd)})
                        </Link>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        data-tour="active-trip-dropoff-btn"
                        disabled={
                          (!isPractice && isOffline) ||
                          busyOrderId === focusedOrder.id ||
                          (!isPractice && !dropoffPhotos[focusedOrder.id]) ||
                          (!isPractice &&
                            isDropoffByol &&
                            (!(byolDropoffSlots[focusedOrder.id] || "").trim() ||
                              (byolDropoffCodes[focusedOrder.id] || "").trim().length < 4))
                        }
                        onClick={() => void handleQuickDropoff(focusedOrder)}
                        className="min-h-[48px] text-sm font-extrabold rounded-xl bg-brand hover:bg-brand-hover"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {busyOrderId === focusedOrder.id
                          ? "Đang xác nhận…"
                          : isPractice
                            ? `Xác nhận gửi tủ đích (+${formatVnd(focusedOrder.rewardVnd)})`
                            : `Xác nhận gửi hàng (+${formatVnd(focusedOrder.rewardVnd)})`}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setQrOrder(focusedOrder)}
                      className="min-h-[48px] text-sm font-bold rounded-xl border-teal-300 text-teal-900"
                    >
                      <QrCode className="h-4 w-4" />
                      Mã gửi hàng
                    </Button>
                  </div>

                  {!isPractice && !isReroutingFallback && (
                    <div className="pt-1 border-t border-teal-200/70">
                      <button
                        type="button"
                        disabled={isOffline}
                        onClick={() => {
                          setEmergencyOrder({ order: focusedOrder, stage: "DEST_LOCKER" });
                          setEmergencyReason("DEST_LOCKER_FULL");
                          setEmergencyPhotoUrl("");
                          setEmergencyNote("");
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#B91C1C] bg-[#FEF2F2] border border-red-200 px-3 py-1.5 rounded-lg hover:bg-red-100"
                      >
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        Không gửi được · Tìm điểm thay thế
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </StepTransition>
          {!isPractice && (
            <TransitPulse key={tripKey + step} order={focusedOrder} dropoff={step >= 3} />
          )}
          {routeStep >= 3 && !isPractice && (
            <div data-tour="active-trip-gps-bar">
              <LiveGpsTripCard
                key={tripKey}
                order={focusedOrder}
                isOffline={isOffline}
                checkinBusyCode={checkinBusyCode}
                onManualCheckin={(ord, code) => void handleStationCheckin(ord, code)}
                onOpenDropoffQr={() => {
                  setAtDestination(tripKey);
                  setQrOrder(focusedOrder);
                }}
                onRefresh={onRefresh}
              />
            </div>
          )}

          {/* Pinned 1-Tap Utility Row: QR/Kiosk | Anonymous Chat | Emergency Support */}
          <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => setQrOrder(focusedOrder)}
              className="min-h-[44px] px-2 text-xs font-bold rounded-xl"
            >
              <QrCode className="h-4 w-4 text-brand" />
              Mở QR
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={isOffline || isPractice}
              onClick={() => {
                setRecipientChat(true);
                setChatOrder(focusedOrder);
              }}
              className="min-h-[44px] text-xs font-bold rounded-xl"
            >
              <MessageSquare className="h-4 w-4 text-blue-600" />
              Nhắn tin
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={isOffline}
              onClick={() => onOpenIncident(focusedOrder)}
              className="min-h-[44px] px-2 text-xs font-bold rounded-xl border-red-200 text-red-700 hover:bg-red-50"
            >
              <ShieldAlert className="h-4 w-4" />
              Hỗ trợ
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* QR / OTP High-Contrast Offline-Ready Bottom Sheet */}
      <ResponsiveSheet
        open={Boolean(qrOrder)}
        onClose={() => setQrOrder(null)}
        title={`${atCounter ? "Mã giao nhận tại quầy" : "Mã mở tủ"} · ${activeLocker.shortName} (${activeLocker.code})`}
        subtitle={`${isPickupStage ? "Lấy hàng" : "Gửi hàng"} · ${focusedOrder.trackingCode}`}
      >
        <div className="space-y-4 text-center">
          {isOffline && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-xs font-bold text-amber-900 flex items-center justify-center gap-1.5">
              <WifiOff className="h-4 w-4 text-amber-800" />
              <span>Bạn vẫn có thể dùng mã khi mất mạng.</span>
            </div>
          )}

          <div className="inline-flex flex-col items-center justify-center rounded-2xl border-2 border-emerald-200 bg-white p-5 shadow-sm">
            <QRCodeSVG value={activeQrCode} size={190} level="M" />
            <p className="font-mono text-xs font-bold text-muted-foreground mt-2">{activeQrCode}</p>
          </div>

          <div className="rounded-xl bg-slate-900 text-white p-3.5">
            <p className="text-xs text-slate-300">
              {atCounter
                ? "Đưa mã QR hoặc đọc 6 số này cho nhân viên"
                : "Hoặc nhập 6 số này trên màn hình tủ"}
            </p>
            <p className="font-mono text-3xl font-extrabold tracking-[0.12em] text-emerald-100 mt-1">
              <OtpDigits code={activeOtp} />
            </p>
          </div>

          <p className="text-xs text-slate-600">
            Vị trí: <b>{activeLocker.name}</b> — {activeLocker.address}
            {isPickupStage && focusedOrder.pickupSlotCode
              ? ` · ${pickupCounter ? "Vị trí" : "Ngăn"} ${focusedOrder.pickupSlotCode}`
              : ""}
          </p>

          {!isOffline && (
            <Button asChild variant="outline" className="w-full min-h-[44px]">
              <Link
                href={
                  atCounter
                    ? "/pudo"
                    : `/kiosk?locker=${activeLocker.code}&mode=${
                        isPickupStage ? "STUDENT_PICKUP" : "STUDENT_DROPOFF"
                      }&code=${activeQrCode}`
                }
              >
                <Cpu className="h-4 w-4" />
                {atCounter ? "Mở Cổng Quầy PUDO (/pudo)" : "Mở màn hình tủ"}
              </Link>
            </Button>
          )}
        </div>
      </ResponsiveSheet>

      {/* Anonymous Chat Bottom Sheet with 4 1-Tap Quick Replies */}
      <ResponsiveSheet
        open={Boolean(chatOrder)}
        onClose={() => setChatOrder(null)}
        title={
          (recipientChat ? "Người nhận" : "Cửa hàng") + " · " + (chatOrder?.trackingCode ?? "")
        }
        subtitle={
          recipientChat
            ? "Trao đổi với khách trong chặng đang giao."
            : "Kênh nội bộ có điều phối hỗ trợ."
        }
      >
        {chatOrder && (
          <OrderChatBox
            key={chatOrder.id + String(recipientChat)}
            orderId={chatOrder.id}
            currentRole="STUDENT"
            delivery={recipientChat}
          />
        )}
      </ResponsiveSheet>

      {/* Mốc 2 Reject at Pickup Bottom Sheet (0 Penalty) */}
      <ResponsiveSheet
        open={Boolean(rejectOrder)}
        onClose={() => setRejectOrder(null)}
        title={`Từ chối nhận hàng · ${rejectOrder?.trackingCode ?? ""}`}
        subtitle="Chụp rõ phần hỏng ngay tại điểm lấy để được hỗ trợ."
      >
        <form onSubmit={handleRejectAtPickup} className="space-y-3 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Tình trạng phát hiện *</label>
            <select
              value={rejectCondition}
              onChange={(e) => setRejectCondition(e.target.value as typeof rejectCondition)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-semibold"
            >
              <option value="WET">Hộp bị ướt / rò rỉ nước</option>
              <option value="MINOR_DENT">Hộp bị móp góc / méo vỏ</option>
              <option value="DAMAGED">Hộp rách / nghe tiếng vỡ bên trong</option>
              <option value="SEAL_BROKEN">Tem niêm phong VOID bị rách / hở</option>
              <option value="OVERWEIGHT">Kiện hàng thực tế vượt quá 2,0 kg (Sai cân nặng)</option>
            </select>
          </div>

          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-rose-900">Ảnh hộp hoặc tem bị hỏng *</span>
              <div className="flex gap-1.5">
                <label className="inline-flex items-center gap-1 rounded-lg bg-rose-600 text-white px-2.5 py-1.5 font-bold cursor-pointer">
                  <Camera className="h-3.5 w-3.5" />
                  Chụp ảnh lỗi
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = await uploadCheckpointPhoto(f);
                      if (url) setRejectPhotoUrl(url);
                    }}
                    className="hidden"
                  />
                </label>
                {allowDemoPhotos && (
                  <button
                    type="button"
                    onClick={() => setRejectPhotoUrl("/demo/checkpoint-wet-corner.svg")}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
                  >
                    Ảnh lỗi mẫu
                  </button>
                )}
              </div>
            </div>
            {rejectPhotoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={rejectPhotoUrl}
                alt="Ảnh lỗi Mốc 2"
                className="h-24 rounded-lg border border-rose-200 object-cover bg-white"
              />
            )}
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Ghi chú tình trạng *</label>
            <textarea
              required
              minLength={5}
              rows={2}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="VD: Mở tủ thấy hộp bị ướt góc dưới và bung mép băng keo..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
          </div>

          <Button
            type="submit"
            disabled={rejectBusy || !rejectPhotoUrl}
            className="w-full min-h-[48px] bg-rose-600 hover:bg-rose-700 text-white font-bold"
          >
            <XCircle className="h-4 w-4" />
            {rejectBusy ? "Đang gửi ảnh…" : "Từ chối nhận · Không trừ điểm"}
          </Button>
        </form>
      </ResponsiveSheet>

      {/* Roadie Anti-Lockup: Emergency Self-Release + 5,000đ Travel Stipend Sheet */}
      <ResponsiveSheet
        open={Boolean(emergencyOrder)}
        onClose={() => setEmergencyOrder(null)}
        title={`Báo sự cố · Hỗ trợ 5.000đ · ${emergencyOrder?.order.trackingCode ?? ""}`}
        subtitle="Chụp ảnh tại điểm giao nhận để được hỗ trợ."
      >
        <form onSubmit={handleEmergencyRelease} className="space-y-3 text-xs">
          <div className="rounded-xl bg-brand-soft border border-emerald-200 p-3 text-brand font-medium leading-relaxed">
            {emergencyOrder?.stage === "ORIGIN_LOCKER" ? (
              <>
                Khi báo cáo được xác nhận, bạn có thể trả đơn mà không bị trừ điểm. UniWay sẽ cộng{" "}
                <b>5.000đ hỗ trợ di chuyển</b> vào ví và báo cho cửa hàng.
              </>
            ) : (
              <>
                UniWay sẽ tìm điểm gửi gần nhất còn chỗ. Khi gửi xong, bạn nhận{" "}
                <b>đủ tiền công và thêm 5.000đ</b>, không bị trừ điểm.
              </>
            )}
          </div>

          <div>
            <label className="block font-bold text-foreground mb-1">Sự cố bạn gặp *</label>
            <select
              value={emergencyReason}
              onChange={(e) => setEmergencyReason(e.target.value as typeof emergencyReason)}
              className="w-full rounded-xl border border-border bg-white px-3 py-2.5 font-semibold"
            >
              {emergencyOrder?.stage === "ORIGIN_LOCKER" ? (
                <>
                  <option value="LOCKER_DOOR_JAMMED">
                    Cửa ngăn tủ bị kẹt / màn hình tủ lỗi không mở
                  </option>
                  <option value="SLOT_EMPTY_NO_PARCEL">Điểm lấy chưa có hàng của cửa hàng</option>
                  <option value="BYOL_CODE_FAILED">Mã mở tủ thuê ngoài bị sai / hết hạn</option>
                </>
              ) : (
                <>
                  <option value="DEST_LOCKER_FULL">
                    Điểm trả đã đầy hoặc không nhận được hàng
                  </option>
                  <option value="LOCKER_DOOR_JAMMED">
                    Cửa ngăn tủ đích bị kẹt chốt không đóng được
                  </option>
                </>
              )}
            </select>
          </div>

          <div className="rounded-xl border border-red-200 bg-[#FEF2F2] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#B91C1C]">Ảnh hiện trường *</span>
              <div className="flex gap-1.5">
                <label className="inline-flex items-center gap-1 rounded-lg bg-[#B91C1C] text-white px-2.5 py-1.5 font-bold cursor-pointer">
                  <Camera className="h-3.5 w-3.5" />
                  Chụp ảnh
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = await uploadCheckpointPhoto(f);
                      if (url) setEmergencyPhotoUrl(url);
                    }}
                    className="hidden"
                  />
                </label>
                {allowDemoPhotos && (
                  <button
                    type="button"
                    onClick={() => setEmergencyPhotoUrl("/demo/checkpoint-wet-corner.svg")}
                    className="rounded-lg border border-border bg-white px-2.5 py-1.5 font-semibold text-foreground"
                  >
                    Dùng ảnh mẫu
                  </button>
                )}
              </div>
            </div>
            {emergencyPhotoUrl && (
              <p className="text-xs font-bold text-brand">
                ✓ Đã đính kèm ảnh hiện trường ({emergencyPhotoUrl.split("/").pop()})
              </p>
            )}
          </div>

          <div>
            <label className="block font-bold text-foreground mb-1">Ghi chú nhanh (Tùy chọn)</label>
            <textarea
              rows={2}
              value={emergencyNote}
              onChange={(e) => setEmergencyNote(e.target.value)}
              placeholder="VD: Màn hình tủ Viettel SmartBox báo lỗi kết nối mạng, ngăn không bật..."
              className="w-full rounded-xl border border-border px-3 py-2"
            />
          </div>

          <Button
            type="submit"
            disabled={emergencyBusy || !emergencyPhotoUrl}
            className="w-full min-h-[48px] bg-[#B91C1C] hover:bg-red-800 text-white font-bold"
          >
            <ShieldAlert className="h-4 w-4" />
            {emergencyBusy
              ? "Đang gửi xử lý sự cố..."
              : emergencyOrder?.stage === "ORIGIN_LOCKER"
                ? "Trả đơn và nhận hỗ trợ (+5.000đ)"
                : "Nhận điểm gửi khác (+5.000đ)"}
          </Button>
        </form>
      </ResponsiveSheet>
    </div>
  );
}
