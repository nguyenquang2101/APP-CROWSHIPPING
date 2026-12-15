"use client";
import { validLoad } from "@/lib/parcel-guards";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HanoiTransitMap, type MapLocker } from "@/components/map/HanoiTransitMap";
import { PARCEL_LIMITS } from "@/lib/hanoi-constants";
import { computeOrderPricing } from "@/lib/pricing";
import { evaluateRelaySuggestion } from "@/lib/relay";
import {
  calculateProtectionFee,
  PROTECTION_LIMITS,
  type ProtectionTierKey,
} from "@/lib/protection";
import { formatVnd } from "@/lib/utils";
import {
  getProviderMeta,
  getIntegrationModeMeta,
  SERVICE_TIER_METADATA,
  type DeliveryServiceTier,
} from "@/lib/lockers/types";
import { MERCHANT_DEMO_BRANCHES } from "@/lib/global-playbook";
import { getHanoiTransitAdvisory } from "@/lib/hanoi-transit";
import type { MerchantOrderItem } from "./types";
import {
  AlertTriangle,
  ShieldCheck,
  PackagePlus,
  Leaf,
  TrendingDown,
  MapPin,
  CheckCircle2,
  GitBranch,
  ArrowRight,
  FileCheck2,
  Upload,
  Zap,
  Layers,
  Plus,
  Trash2,
  KeyRound,
  Building2,
  UserCheck,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Loader2,
} from "lucide-react";

interface ExtraDropoffDraft {
  id: string;
  dropoffLockerId: string;
  itemTitle: string;
  weightKg: string;
  recipientName: string;
  recipientPhone: string;
}

interface CreateOrderTabProps {
  lockers: MapLocker[];
  walletBalance: number;
  allowDemoPhotos?: boolean;
  onCreated: (order: MerchantOrderItem, message: string) => void;
}

const BANNED_PREVIEW = [
  "xăng",
  "dầu",
  "cháy nổ",
  "pháo",
  "gas",
  "tươi sống",
  "hải sản",
  "đông lạnh",
  "vũ khí",
  "chất cấm",
];

export function CreateOrderTab({
  lockers,
  walletBalance,
  allowDemoPhotos = false,
  onCreated,
}: CreateOrderTabProps) {
  const activeLockers = useMemo(() => lockers.filter((l) => l.status === "ACTIVE"), [lockers]);
  const transitAdvisory = useMemo(() => getHanoiTransitAdvisory(), []);

  const defaultPickup =
    activeLockers.find((l) => l.code === "S1")?.id || activeLockers[0]?.id || "";
  const defaultDropoff =
    activeLockers.find((l) => l.code === "S8")?.id || activeLockers[1]?.id || "";

  const [pickupLockerId, setPickupLockerId] = useState(defaultPickup);
  const [dropoffLockerId, setDropoffLockerId] = useState(defaultDropoff);
  const [orderKind, setOrderKind] = useState<"CUSTOMER_DELIVERY" | "INTER_STORE_TRANSFER">(
    "CUSTOMER_DELIVERY",
  );
  const [sourceBranchId, setSourceBranchId] = useState(MERCHANT_DEMO_BRANCHES[0].id);
  const [destBranchId, setDestBranchId] = useState(MERCHANT_DEMO_BRANCHES[2].id);
  const [serviceTier, setServiceTier] = useState<DeliveryServiceTier>("SAVER_BATCH");
  const [extraDropoffs, setExtraDropoffs] = useState<ExtraDropoffDraft[]>([]);
  const [externalPickupSlot, setExternalPickupSlot] = useState("");
  const [externalPickupCode, setExternalPickupCode] = useState("");
  const [useRelay, setUseRelay] = useState(false);
  const [transferLockerId, setTransferLockerId] = useState<string>("");
  const [pickMode, setPickMode] = useState<"pickup" | "dropoff">("pickup");
  const [itemTitle, setItemTitle] = useState("");
  const [itemCategory, setItemCategory] = useState<
    "BOOKS_DOCS" | "ELECTRONICS_ACC" | "FASHION" | "COSMETICS" | "GIFT_OTHER"
  >("BOOKS_DOCS");
  const [weightKg, setWeightKg] = useState<string>("0.85");
  const [lengthCm, setLengthCm] = useState<string>("28");
  const [widthCm, setWidthCm] = useState<string>("20");
  const [heightCm, setHeightCm] = useState<string>("10");
  const [declaredValueVnd, setDeclaredValueVnd] = useState<string>("350000");
  const [protectionTier, setProtectionTier] = useState<ProtectionTierKey>("BASIC");
  const [invoiceProofUrl, setInvoiceProofUrl] = useState<string>("");
  const [uploadingInvoice, setUploadingInvoice] = useState(false);
  const [peakLevel, setPeakLevel] = useState<"OFF_PEAK" | "PEAK">("OFF_PEAK");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");

  // Mandatory 3-point safety + 3-step rigid packaging checklist
  const [noProhibited, setNoProhibited] = useState(false);
  const [noPerishableOrFlammable, setNoPerishableOrFlammable] = useState(false);
  const [shockproofPacked, setShockproofPacked] = useState(false);
  const [rigidCartonAndVoidSeal, setRigidCartonAndVoidSeal] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // AI Chat-to-Order collapsible assistant state
  const [aiPasteOpen, setAiPasteOpen] = useState(false);
  const [aiRawMessage, setAiRawMessage] = useState("");
  const [aiParsing, setAiParsing] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiWarning, setAiWarning] = useState<string | null>(null);

  const AI_SAMPLE_MESSAGES = [
    {
      label: "Mẫu 1: Sách tới Ga Cầu Giấy",
      text: "Chị gửi giúp em bộ 3 giáo trình Kinh tế lượng + vở ghi nặng khoảng 1.1kg, giá 280k nhé. Người nhận: Nguyễn Minh Anh - SĐT 0987654321. Em học ở ĐH GTVT nên chị gửi tủ ở Ga Cầu Giấy giúp em nha!",
    },
    {
      label: "Mẫu 2: Tai nghe về ĐH Bách khoa",
      text: "Shop ơi ship cho bạn Trần Quốc Huy 0912889900 chiếc tai nghe chụp tai Sony hộp nhỏ ~0.45kg trị giá 950k về quầy ký gửi cổng ĐH Bách khoa (Đại Cồ Việt) nhé, cảm ơn shop!",
    },
  ];

  async function handleAiParseMessage() {
    if (aiRawMessage.trim().length < 6) {
      setAiWarning("Vui lòng dán tin nhắn đặt hàng của khách (tối thiểu 6 ký tự).");
      return;
    }
    setAiParsing(true);
    setAiWarning(null);
    setAiNotice(null);
    try {
      const res = await fetch("/api/ai/merchant/parse-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawMessage: aiRawMessage.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAiWarning(
          json.error || "Không thể phân tích tin nhắn lúc này. Bạn có thể tự nhập bên dưới.",
        );
        return;
      }
      const draft = json.draft;
      if (draft) {
        setOrderKind("CUSTOMER_DELIVERY");
        if (draft.itemName) setItemTitle(draft.itemName);
        if (draft.itemCategory) setItemCategory(draft.itemCategory);
        if (typeof draft.estimatedWeightKg === "number" && draft.estimatedWeightKg > 0) {
          setWeightKg(String(draft.estimatedWeightKg));
        }
        if (typeof draft.declaredValueVnd === "number" && draft.declaredValueVnd >= 20000) {
          setDeclaredValueVnd(String(draft.declaredValueVnd));
          if (draft.declaredValueVnd > PROTECTION_LIMITS.BASIC_COVERAGE_CAP_VND) {
            setProtectionTier("PLUS");
          }
        }
        if (draft.receiverName) setRecipientName(draft.receiverName);
        if (draft.receiverPhone) setRecipientPhone(draft.receiverPhone);
        if (draft.suggestedDropoffLockerId && draft.suggestedDropoffLockerId !== pickupLockerId) {
          setDropoffLockerId(draft.suggestedDropoffLockerId);
        }
        if (draft.warningReason) {
          setAiWarning(draft.warningReason);
        }
        const matchNote = draft.suggestedDropoffLockerName
          ? ` Đã gợi ý tủ nhận: ${draft.suggestedDropoffLockerName}.`
          : "";
        setAiNotice(`${json.notice || "Đã điền tự động vào biểu mẫu."}${matchNote}`);
      }
    } catch {
      setAiWarning("Kết nối AI bị gián đoạn — bạn vẫn có thể điền biểu mẫu thủ công bên dưới.");
    } finally {
      setAiParsing(false);
    }
  }

  const pickupLocker = activeLockers.find((l) => l.id === pickupLockerId);
  const dropoffLocker = activeLockers.find((l) => l.id === dropoffLockerId);
  const sourceBranch =
    MERCHANT_DEMO_BRANCHES.find((b) => b.id === sourceBranchId) ?? MERCHANT_DEMO_BRANCHES[0];
  const destBranch =
    MERCHANT_DEMO_BRANCHES.find((b) => b.id === destBranchId) ?? MERCHANT_DEMO_BRANCHES[2];

  function applyBranchPreset(srcId: string, dstId: string) {
    const src = MERCHANT_DEMO_BRANCHES.find((b) => b.id === srcId);
    const dst = MERCHANT_DEMO_BRANCHES.find((b) => b.id === dstId);
    if (src) {
      const l = activeLockers.find((x) => x.code === src.lockerCode);
      if (l) setPickupLockerId(l.id);
    }
    if (dst) {
      const l = activeLockers.find((x) => x.code === dst.lockerCode);
      if (l) setDropoffLockerId(l.id);
      setRecipientName(dst.managerName);
      setRecipientPhone(dst.managerPhone);
    }
    if (src && dst && !itemTitle.trim()) {
      setItemTitle(
        `Chuyển hàng nội bộ: Bổ sung tồn kho sang ${dst.name.split("—")[1]?.trim() || dst.name}`,
      );
    }
  }
  const pickupProviderMeta = getProviderMeta(pickupLocker?.provider);
  const pickupModeMeta = getIntegrationModeMeta(pickupLocker?.integrationMode);
  const dropoffProviderMeta = getProviderMeta(dropoffLocker?.provider);
  const dropoffModeMeta = getIntegrationModeMeta(dropoffLocker?.integrationMode);
  const isPickupByol = pickupLocker?.integrationMode === "PASSTHROUGH_BYOL";

  const sameCorridorDropoffOptions = useMemo(() => {
    if (!pickupLocker) return activeLockers;
    return activeLockers.filter(
      (l) =>
        l.id !== pickupLocker.id &&
        (pickupLocker.lineCode === "BUS" ||
          l.lineCode === pickupLocker.lineCode ||
          l.lineCode === "BUS"),
    );
  }, [activeLockers, pickupLocker]);

  function handleAddExtraDropoff() {
    if (extraDropoffs.length >= 2 || serviceTier === "DIRECT_EXPRESS") return;
    const usedIds = new Set([dropoffLockerId, ...extraDropoffs.map((d) => d.dropoffLockerId)]);
    const nextCandidate =
      sameCorridorDropoffOptions.find((l) => !usedIds.has(l.id)) ||
      activeLockers.find((l) => l.id !== pickupLockerId && !usedIds.has(l.id)) ||
      activeLockers.find((l) => l.id !== pickupLockerId);
    if (!nextCandidate) return;
    setUseRelay(false);
    setExtraDropoffs((prev) => [
      ...prev,
      {
        id: `extra-${Date.now()}-${prev.length}`,
        dropoffLockerId: nextCandidate.id,
        itemTitle: itemTitle || "Kiện hàng cùng tuyến",
        weightKg: "0.5",
        recipientName: "",
        recipientPhone: "",
      },
    ]);
  }

  function updateExtraDropoff(id: string, patch: Partial<ExtraDropoffDraft>) {
    setExtraDropoffs((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function removeExtraDropoff(id: string) {
    setExtraDropoffs((prev) => prev.filter((row) => row.id !== id));
  }

  const weightNum = parseFloat(weightKg) || 0;
  const lenNum = parseInt(lengthCm, 10) || 0;
  const widNum = parseInt(widthCm, 10) || 0;
  const hgtNum = parseInt(heightCm, 10) || 0;
  const declaredNum = parseInt(declaredValueVnd, 10) || 0;

  const weightViolation = !validLoad([
    weightNum,
    ...extraDropoffs.map((row) => Number(row.weightKg)),
  ]);
  const declaredViolation = declaredNum > PROTECTION_LIMITS.MAX_DECLARED_VALUE_VND;
  const protectionFeeVnd = calculateProtectionFee(
    Math.min(PROTECTION_LIMITS.MAX_DECLARED_VALUE_VND, Math.max(0, declaredNum)),
    protectionTier,
  );
  const dimViolation =
    lenNum > PARCEL_LIMITS.MAX_LENGTH_CM ||
    widNum > PARCEL_LIMITS.MAX_WIDTH_CM ||
    hgtNum > PARCEL_LIMITS.MAX_HEIGHT_CM;
  const bannedKeyword = BANNED_PREVIEW.find((kw) => itemTitle.toLowerCase().includes(kw));

  const relaySuggestion = useMemo(() => {
    if (!pickupLocker || !dropoffLocker) return null;
    return evaluateRelaySuggestion({
      pickup: pickupLocker,
      dropoff: dropoffLocker,
      allLockers: activeLockers,
      weightKg: Math.min(2, Math.max(0.1, weightNum)),
      peakLevel,
      preferredHubId: transferLockerId || undefined,
    });
  }, [pickupLocker, dropoffLocker, activeLockers, weightNum, peakLevel, transferLockerId]);

  useEffect(() => {
    if (serviceTier === "DIRECT_EXPRESS" || extraDropoffs.length > 0) {
      setUseRelay(false);
      return;
    }
    if (relaySuggestion?.suggested && relaySuggestion.recommendedHub) {
      setUseRelay(true);
      setTransferLockerId((prev) =>
        relaySuggestion.alternateHubs.some((h) => h.id === prev)
          ? prev
          : relaySuggestion.recommendedHub!.id,
      );
    } else {
      setUseRelay(false);
    }
  }, [pickupLockerId, dropoffLockerId, relaySuggestion?.suggested, serviceTier, extraDropoffs.length]);

  const livePricing = useMemo(() => {
    const pickupFee = pickupLocker?.slotFeeVnd ?? pickupProviderMeta.defaultSlotFeeVnd;
    const transferLockerObj = transferLockerId
      ? activeLockers.find((l) => l.id === transferLockerId)
      : undefined;

    const computeSingleParcel = (
      targetDrop: MapLocker | undefined,
      wKg: number,
      allowRelay: boolean,
      parcelDeclaredVnd: number,
    ) => {
      const dropoffFee = targetDrop?.slotFeeVnd ?? 0;
      const isRelayParcel = Boolean(
        serviceTier === "SAVER_BATCH" &&
          allowRelay &&
          useRelay &&
          relaySuggestion?.leg1 &&
          relaySuggestion?.leg2,
      );

      let mode: "METRO" | "BUS" = "BUS";
      let stops = 5;
      if (isRelayParcel && relaySuggestion?.leg1 && relaySuggestion?.leg2) {
        mode =
          relaySuggestion.leg1.transitMode === "METRO" ||
          relaySuggestion.leg2.transitMode === "METRO"
            ? "METRO"
            : "BUS";
        stops = relaySuggestion.leg1.stationCount + relaySuggestion.leg2.stationCount;
      } else if (
        pickupLocker &&
        targetDrop &&
        pickupLocker.lineCode === targetDrop.lineCode &&
        (pickupLocker.lineCode === "2A" || pickupLocker.lineCode === "3")
      ) {
        mode = "METRO";
        stops = Math.max(
          1,
          Math.abs((targetDrop.stationOrder ?? 1) - (pickupLocker.stationOrder ?? 1)),
        );
      }

      return computeOrderPricing({
        transitMode: mode,
        stationCount: stops,
        weightKg: Math.min(2, Math.max(0.1, wKg)),
        peakLevel,
        serviceTier,
        isRelay: isRelayParcel,
        declaredValueVnd: Math.min(
          PROTECTION_LIMITS.MAX_DECLARED_VALUE_VND,
          Math.max(20000, parcelDeclaredVnd),
        ),
        protectionTier,
        pickupLockerFeeVnd: pickupFee,
        dropoffLockerFeeVnd: dropoffFee,
        transferLockerFeeVnd: isRelayParcel ? (transferLockerObj?.slotFeeVnd ?? 0) : 0,
      });
    };

    const primary = computeSingleParcel(
      dropoffLocker,
      weightNum,
      extraDropoffs.length === 0,
      declaredNum,
    );
    const extras = extraDropoffs.map((row) =>
      computeSingleParcel(
        activeLockers.find((l) => l.id === row.dropoffLockerId),
        parseFloat(row.weightKg) || 0.5,
        false,
        200000,
      ),
    );

    const all = [primary, ...extras];
    const rewardVnd = all.reduce((s, x) => s + x.rewardVnd, 0);
    const lockerFeeVnd = all.reduce((s, x) => s + x.lockerFeeVnd, 0);
    const platformFeeVnd = all.reduce((s, x) => s + x.platformFeeVnd, 0);
    const totalProtectionFeeVnd = all.reduce((s, x) => s + x.protectionFeeVnd, 0);
    const merchantFeeVnd = all.reduce((s, x) => s + x.merchantFeeVnd, 0);
    const motorbikeCompareVnd = all.reduce((s, x) => s + x.motorbikeCompareVnd, 0);
    const co2SavedKg = Number(all.reduce((s, x) => s + x.co2SavedKg, 0).toFixed(2));
    const savingsPct = Math.max(
      15,
      Math.round(((motorbikeCompareVnd - merchantFeeVnd) / Math.max(1, motorbikeCompareVnd)) * 100),
    );

    return {
      parcelCount: all.length,
      rewardVnd,
      lockerFeeVnd,
      platformFeeVnd,
      protectionFeeVnd: totalProtectionFeeVnd,
      merchantFeeVnd,
      motorbikeCompareVnd,
      co2SavedKg,
      savingsPct,
    };
  }, [
    pickupLocker,
    dropoffLocker,
    transferLockerId,
    pickupProviderMeta.defaultSlotFeeVnd,
    weightNum,
    peakLevel,
    useRelay,
    relaySuggestion,
    declaredNum,
    protectionTier,
    serviceTier,
    extraDropoffs,
    activeLockers,
  ]);

  const checklistComplete =
    noProhibited && noPerishableOrFlammable && shockproofPacked && rigidCartonAndVoidSeal;
  const canSubmit =
    !submitting &&
    !weightViolation &&
    !dimViolation &&
    !declaredViolation &&
    !bannedKeyword &&
    checklistComplete &&
    pickupLockerId &&
    dropoffLockerId &&
    pickupLockerId !== dropoffLockerId;

  async function handleInvoiceUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingInvoice(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("category", "invoices");
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (res.ok && json.url) {
        setInvoiceProofUrl(json.url);
      } else {
        alert(json.error || "Không thể tải ảnh hóa đơn");
      }
    } finally {
      setUploadingInvoice(false);
    }
  }

  function handleMapClick(locker: MapLocker) {
    if (locker.status !== "ACTIVE") return;
    if (pickMode === "pickup") {
      setPickupLockerId(locker.id);
      setPickMode("dropoff");
    } else {
      setDropoffLockerId(locker.id);
      setPickMode("pickup");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/merchant/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isZeroCod: true,
          pickupLockerId,
          dropoffLockerId,
          orderKind,
          sourceBranchName: orderKind === "INTER_STORE_TRANSFER" ? sourceBranch.name : null,
          destBranchName: orderKind === "INTER_STORE_TRANSFER" ? destBranch.name : null,
          serviceTier,
          isRelay:
            serviceTier === "SAVER_BATCH" &&
            extraDropoffs.length === 0 &&
            useRelay &&
            Boolean(transferLockerId),
          transferLockerId:
            serviceTier === "SAVER_BATCH" && extraDropoffs.length === 0 && useRelay
              ? transferLockerId
              : null,
          itemTitle,
          itemCategory,
          weightKg: weightNum,
          lengthCm: lenNum,
          widthCm: widNum,
          heightCm: hgtNum,
          declaredValueVnd: declaredNum || 200000,
          protectionTier,
          invoiceProofUrl: invoiceProofUrl || null,
          packagingConfirmed: rigidCartonAndVoidSeal,
          peakLevel,
          recipientName,
          recipientPhone,
          noProhibited,
          noPerishableOrFlammable,
          shockproofPacked,
          externalPickupSlot:
            isPickupByol && extraDropoffs.length === 0 && externalPickupSlot.trim()
              ? externalPickupSlot.trim()
              : null,
          externalPickupCode:
            isPickupByol && extraDropoffs.length === 0 && externalPickupCode.trim()
              ? externalPickupCode.trim()
              : null,
          extraDropoffs:
            serviceTier === "SAVER_BATCH" && extraDropoffs.length > 0
              ? extraDropoffs.map((row) => ({
                  dropoffLockerId: row.dropoffLockerId,
                  itemTitle: row.itemTitle,
                  weightKg: parseFloat(row.weightKg) || 0.5,
                  declaredValueVnd: 200000,
                  recipientName: row.recipientName,
                  recipientPhone: row.recipientPhone,
                }))
              : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Không thể tạo đơn hàng");
        return;
      }
      setItemTitle("");
      setRecipientName("");
      setRecipientPhone("");
      setInvoiceProofUrl("");
      setExternalPickupSlot("");
      setExternalPickupCode("");
      setExtraDropoffs([]);
      setNoProhibited(false);
      setNoPerishableOrFlammable(false);
      setShockproofPacked(false);
      setRigidCartonAndVoidSeal(false);
      onCreated(data.order, data.message);
    } catch {
      setError("Lỗi kết nối khi tạo đơn hàng");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid lg:grid-cols-12 gap-5">
      {/* LEFT: ORDER FORM WITH HARD GUARDRAILS */}
      <Card className="lg:col-span-7">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <PackagePlus className="h-5 w-5 text-brand" />
                Thông tin gói hàng
              </CardTitle>
              <CardDescription className="text-xs">
                Gói hàng tối đa 2 kg, vừa hộp giày. Cửa hàng trả trước phí giao.
              </CardDescription>
            </div>
            <Badge variant="metro2a">Phí bảo vệ gói đầu · {formatVnd(protectionFeeVnd)}</Badge>
          </div>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            {/* Real-Time Hanoi Metro & Bus Operating Window Advisory for Merchant */}
            <div
              className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                !transitAdvisory.isOperating || transitAdvisory.isLastTrainWindow
                  ? "border-amber-200 bg-[#FFFBEB] text-amber-950"
                  : "border-emerald-200 bg-brand-soft/60 text-brand-deep"
              }`}
            >
              <span className="leading-relaxed">
                <b>Nhịp tuyến Hà Nội ({transitAdvisory.clockVi}):</b> {transitAdvisory.merchantTip}
              </span>
              <Link
                href="/legal#postal-metro-safety"
                target="_blank"
                className="font-bold text-brand underline shrink-0"
              >
                Quy chuẩn hàng hóa &amp; pháp lý
              </Link>
            </div>

            {error && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-red-700 font-semibold flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Collapsible Gemini AI Chat-to-Order Assistant */}
            <div
              data-tour="merchant-ai-paste"
              className="rounded-xl border border-border bg-background overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setAiPasteOpen((v) => !v)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition-colors"
              >
                <span className="flex items-center gap-2 font-bold text-[#0F172A]">
                  <Sparkles className="h-4 w-4 text-[#047857] shrink-0" strokeWidth={1.85} />
                  <span>Tạo nhanh bằng AI (Dán tin nhắn khách)</span>
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#047857]">
                  {aiPasteOpen ? "Thu gọn" : "Mở hộp dán"}
                  {aiPasteOpen ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </span>
              </button>

              {aiPasteOpen && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 border-t border-[#E2E8F0] bg-white">
                  <p className="text-xs text-[#475569] leading-relaxed">
                    Dán tin nhắn khách đặt hàng từ Zalo / Facebook để AI tự điền tên món, cân nặng,
                    SĐT và chọn sẵn trạm tủ gần khách nhất.
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {AI_SAMPLE_MESSAGES.map((sample) => (
                      <button
                        key={sample.label}
                        type="button"
                        onClick={() => {
                          setAiRawMessage(sample.text);
                          setAiWarning(null);
                          setAiNotice(null);
                        }}
                        className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A]"
                      >
                        {sample.label}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={3}
                    value={aiRawMessage}
                    onChange={(e) => setAiRawMessage(e.target.value)}
                    placeholder="Dán tin nhắn khách hàng vào đây (VD: Chị gửi giúp em 2 cuốn sách 0.8kg về Ga Cầu Giấy cho Minh 0987654321...)"
                    className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#047857] focus:outline-none"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[#475569]">
                      Cước phí và giới hạn ≤ 2 kg vẫn được kiểm tra tự động trước khi trừ ví.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      disabled={aiParsing || aiRawMessage.trim().length < 6}
                      onClick={() => void handleAiParseMessage()}
                      className="h-10 px-4"
                    >
                      {aiParsing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Đang phân tích...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" strokeWidth={1.85} />
                          <span>Phân tích điền form</span>
                        </>
                      )}
                    </Button>
                  </div>

                  {aiNotice && (
                    <div className="rounded-lg border border-emerald-200 bg-[#ECFDF5] px-3 py-2 text-xs font-medium text-[#047857] flex items-start gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{aiNotice}</span>
                    </div>
                  )}

                  {aiWarning && (
                    <div className="rounded-lg border border-amber-200 bg-[#FFFBEB] px-3 py-2 text-xs font-semibold text-[#B45309] flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{aiWarning}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Order Kind Toggle: Customer Delivery vs Inter-Store Stock Transfer (Shopopop + BringBee lesson) */}
            <div className="space-y-2">
              <label className="block font-bold text-foreground">Loại vận đơn cửa hàng</label>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setOrderKind("CUSTOMER_DELIVERY")}
                  className={`rounded-xl border p-3 text-left transition-transform flex items-start gap-2.5 ${
                    orderKind === "CUSTOMER_DELIVERY"
                      ? "border-[#047857] bg-brand-soft ring-1 ring-emerald-200"
                      : "border-border bg-white hover:bg-slate-50"
                  }`}
                >
                  <UserCheck className="h-4 w-4 text-brand shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-foreground">Giao cho khách mua</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Gửi hàng tới tủ gần khách hàng, khách tự lấy 24/7 bằng OTP.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOrderKind("INTER_STORE_TRANSFER");
                    applyBranchPreset(sourceBranchId, destBranchId);
                  }}
                  className={`rounded-xl border p-3 text-left transition-transform flex items-start gap-2.5 ${
                    orderKind === "INTER_STORE_TRANSFER"
                      ? "border-[#1D4ED8] bg-[var(--uw-metro3-bg)] ring-1 ring-blue-200"
                      : "border-border bg-white hover:bg-slate-50"
                  }`}
                >
                  <Building2 className="h-4 w-4 text-metro3 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-foreground">Chuyển hàng giữa 2 chi nhánh Shop</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Tự điền nhanh tủ khóa &amp; quản lý kho chi nhánh nhận cùng hệ thống.
                    </p>
                  </div>
                </button>
              </div>

              {orderKind === "INTER_STORE_TRANSFER" && (
                <div className="rounded-2xl border border-blue-200 bg-[var(--uw-metro3-bg)] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-metro3 flex items-center gap-1.5">
                      <Building2 className="h-4 w-4 shrink-0" />
                      Điều chuyển tồn kho nội bộ giữa các chi nhánh Hà Nội
                    </p>
                    <Badge variant="metro3">B2B Chuỗi cửa hàng</Badge>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-foreground mb-1">
                        Chi nhánh GỬI hàng
                      </label>
                      <select
                        value={sourceBranchId}
                        onChange={(e) => {
                          setSourceBranchId(e.target.value);
                          applyBranchPreset(e.target.value, destBranchId);
                        }}
                        className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs font-medium"
                      >
                        {MERCHANT_DEMO_BRANCHES.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} [{b.lockerCode}]
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-foreground mb-1">
                        Chi nhánh NHẬN hàng
                      </label>
                      <select
                        value={destBranchId}
                        onChange={(e) => {
                          setDestBranchId(e.target.value);
                          applyBranchPreset(sourceBranchId, e.target.value);
                        }}
                        className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs font-medium"
                      >
                        {MERCHANT_DEMO_BRANCHES.map((b) => (
                          <option key={b.id} value={b.id} disabled={b.id === sourceBranchId}>
                            {b.name} [{b.lockerCode}]
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Đã tự điền tủ gửi <b>{sourceBranch.lockerCode}</b> → tủ nhận{" "}
                    <b>{destBranch.lockerCode}</b> và đầu mối nhận <b>{destBranch.managerName}</b>.
                  </p>
                </div>
              )}
            </div>

            {/* Service Tier Selector: Saver Batch vs Direct Express */}
            <div className="space-y-1.5">
              <label className="block font-bold text-foreground">Chọn Gói Dịch Vụ Giao Hàng</label>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setServiceTier("SAVER_BATCH")}
                  className={`rounded-xl border p-3 text-left transition-transform ${
                    serviceTier === "SAVER_BATCH"
                      ? "border-[#047857] bg-brand-soft ring-1 ring-emerald-200"
                      : "border-border bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-foreground flex items-center gap-1.5">
                      <Layers className="h-4 w-4 text-brand" />
                      Tiết kiệm (Ghép tuyến)
                    </span>
                    <Badge variant="metro2a">Phổ biến</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    Sinh viên có thể ghép tối đa 3 đơn ≤ 2 kg cùng tuyến. Hỗ trợ gửi nhiều điểm trả.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setServiceTier("DIRECT_EXPRESS");
                    setExtraDropoffs([]);
                    setUseRelay(false);
                  }}
                  className={`rounded-xl border p-3 text-left transition-transform ${
                    serviceTier === "DIRECT_EXPRESS"
                      ? "border-[#1D4ED8] bg-[var(--uw-metro3-bg)] ring-1 ring-blue-200"
                      : "border-border bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-foreground flex items-center gap-1.5">
                      <Zap className="h-4 w-4 text-metro3" />
                      Giao thẳng Không Ghép Đơn
                    </span>
                    <Badge variant="metro3">+6.000đ</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    Cam kết 1 sinh viên chỉ mang duy nhất đơn này đi thẳng tới tủ đích, ưu tiên tối
                    đa.
                  </p>
                </button>
              </div>
            </div>

            {/* Locker Selectors with Provider Ownership Badges */}
            <div
              data-tour="merchant-locker-selectors"
              className="grid sm:grid-cols-2 gap-3 rounded-xl"
            >
              <div className="space-y-1.5">
                <label className="block font-bold text-foreground">
                  1. Điểm GỬI hàng (Shop nạp) *
                </label>
                <select
                  value={pickupLockerId}
                  onChange={(e) => setPickupLockerId(e.target.value)}
                  className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs font-medium"
                >
                  {activeLockers.map((l) => {
                    const pMeta = getProviderMeta(l.provider);
                    return (
                      <option key={l.id} value={l.id}>
                        [{l.code}] {l.shortName} · {pMeta.shortBadge} (Trống {l.availableSlots}/
                        {l.totalSlots})
                      </option>
                    );
                  })}
                </select>
                {pickupLocker && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold ${pickupProviderMeta.badgeClass}`}
                    >
                      {pickupProviderMeta.shortBadge}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold ${pickupModeMeta.badgeClass}`}
                    >
                      {pickupModeMeta.shortLabel}
                    </span>
                    <span className="text-xs font-semibold text-muted-foreground">
                      Phí điểm:{" "}
                      {formatVnd(pickupLocker.slotFeeVnd ?? pickupProviderMeta.defaultSlotFeeVnd)}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold text-foreground">
                  2. Điểm NHẬN hàng (Khách lấy 24/7) *
                </label>
                <select
                  value={dropoffLockerId}
                  onChange={(e) => setDropoffLockerId(e.target.value)}
                  className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs font-medium"
                >
                  {activeLockers.map((l) => {
                    const pMeta = getProviderMeta(l.provider);
                    return (
                      <option key={l.id} value={l.id}>
                        [{l.code}] {l.shortName} · {pMeta.shortBadge} (Trống {l.availableSlots}/
                        {l.totalSlots})
                      </option>
                    );
                  })}
                </select>
                {dropoffLocker && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold ${dropoffProviderMeta.badgeClass}`}
                    >
                      {dropoffProviderMeta.shortBadge}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold ${dropoffModeMeta.badgeClass}`}
                    >
                      {dropoffModeMeta.shortLabel}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* BYOL Immediate Access Code Box (only for single-parcel PASSTHROUGH_BYOL) */}
            {isPickupByol && pickupLocker && extraDropoffs.length === 0 && (
              <div className="rounded-2xl border border-amber-200 bg-[#FFFBEB] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-[#B45309] flex items-center gap-1.5">
                    <KeyRound className="h-4 w-4 shrink-0" />
                    Chế độ Thuê tủ công cộng chuyển tiếp mã ({pickupProviderMeta.shortBadge})
                  </p>
                  <Badge variant="outline" className="bg-white border-amber-300 text-[#B45309]">
                    Mã hóa an toàn
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground whitespace-pre-line leading-relaxed">
                  {pickupLocker.providerInstructions || pickupProviderMeta.defaultInstructions}
                </p>
                <div className="grid sm:grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <label className="block text-xs font-bold text-foreground mb-1">
                      Số ngăn tủ đã thuê (Tùy chọn nạp ngay)
                    </label>
                    <input
                      type="text"
                      value={externalPickupSlot}
                      onChange={(e) => setExternalPickupSlot(e.target.value)}
                      placeholder="VD: B12 hoặc S04"
                      className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-foreground mb-1">
                      Mã OTP / QR mở tủ từ app {pickupProviderMeta.shortBadge}
                    </label>
                    <input
                      type="text"
                      value={externalPickupCode}
                      onChange={(e) => setExternalPickupCode(e.target.value)}
                      placeholder="VD: 849201 (bỏ trống để nhập sau)"
                      className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>
                <p className="text-xs text-[#B45309]">
                  Nếu nhập mã ngay, đơn sẽ tự chuyển trạng thái Đã nạp tủ &amp; chỉ mở khóa mã cho
                  đúng Sinh viên nhận đơn.
                </p>
              </div>
            )}

            {/* Multi-Drop Same Corridor Section (up to 5 parcels total in SAVER_BATCH) */}
            {serviceTier === "SAVER_BATCH" && (
              <div className="rounded-2xl border border-border bg-background p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-foreground">
                      Gửi nhiều điểm trả cùng tuyến ({1 + extraDropoffs.length}/3 kiện)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Nạp cùng lúc tại {pickupLocker?.shortName || "tủ gửi"} để 1 sinh viên gom và
                      thả dọc tuyến (tối đa 3 kiện ≤ 2 kg).
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={extraDropoffs.length >= 2}
                    onClick={handleAddExtraDropoff}
                    className="bg-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm điểm trả cùng tuyến
                  </Button>
                </div>

                {extraDropoffs.map((row, idx) => (
                  <div
                    key={row.id}
                    className="rounded-xl border border-border bg-white p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-brand">Điểm trả thêm #{idx + 2}</span>
                      <button
                        type="button"
                        onClick={() => removeExtraDropoff(row.id)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Xóa điểm này
                      </button>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2">
                      <select
                        value={row.dropoffLockerId}
                        onChange={(e) =>
                          updateExtraDropoff(row.id, { dropoffLockerId: e.target.value })
                        }
                        className="rounded-lg border border-border px-2.5 py-2 text-xs font-medium"
                      >
                        {sameCorridorDropoffOptions.map((l) => (
                          <option key={l.id} value={l.id}>
                            [{l.code}] {l.shortName} · {getProviderMeta(l.provider).shortBadge}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        required
                        value={row.itemTitle}
                        onChange={(e) => updateExtraDropoff(row.id, { itemTitle: e.target.value })}
                        placeholder="Tên kiện hàng thêm"
                        className="rounded-lg border border-border px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div className="grid sm:grid-cols-3 gap-2">
                      <input
                        type="number"
                        step="0.05"
                        min="0.1"
                        max="2"
                        required
                        value={row.weightKg}
                        onChange={(e) => updateExtraDropoff(row.id, { weightKg: e.target.value })}
                        placeholder="Cân nặng (kg)"
                        className="rounded-lg border border-border px-2.5 py-2 text-xs font-bold"
                      />
                      <input
                        type="text"
                        required
                        value={row.recipientName}
                        onChange={(e) =>
                          updateExtraDropoff(row.id, { recipientName: e.target.value })
                        }
                        placeholder="Tên người nhận *"
                        className="rounded-lg border border-border px-2.5 py-2 text-xs"
                      />
                      <input
                        type="tel"
                        required
                        value={row.recipientPhone}
                        onChange={(e) =>
                          updateExtraDropoff(row.id, { recipientPhone: e.target.value })
                        }
                        placeholder="SĐT người nhận *"
                        className="rounded-lg border border-border px-2.5 py-2 text-xs"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Auto 2-Hop Relay Suggestion Banner (only in SAVER_BATCH single-drop) */}
            {serviceTier === "SAVER_BATCH" &&
              extraDropoffs.length === 0 &&
              relaySuggestion?.suggested &&
              relaySuggestion.recommendedHub && (
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-indigo-950 font-bold">
                    <GitBranch className="h-4 w-4 text-indigo-600 shrink-0" />
                    <span>Gợi ý Tiếp sức 2 chặng qua Hub trung chuyển</span>
                  </div>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs font-bold text-indigo-900 bg-white px-2.5 py-1 rounded-full border border-indigo-200">
                    <input
                      type="checkbox"
                      checked={useRelay}
                      onChange={(e) => setUseRelay(e.target.checked)}
                      className="rounded text-indigo-600"
                    />
                    Bật tiếp sức 2 chặng
                  </label>
                </div>
                <p className="text-xs text-indigo-900/90 leading-relaxed">
                  {relaySuggestion.reason}
                </p>

                {useRelay && relaySuggestion.leg1 && relaySuggestion.leg2 && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-indigo-950">
                        Chọn Hub trung chuyển:
                      </span>
                      {relaySuggestion.alternateHubs.map((hub) => (
                        <button
                          key={hub.id}
                          type="button"
                          onClick={() => setTransferLockerId(hub.id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-transform ${
                            transferLockerId === hub.id
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white text-indigo-800 border-indigo-200 hover:bg-indigo-100"
                          }`}
                        >
                          Hub {hub.shortName} ({hub.code})
                        </button>
                      ))}
                    </div>

                    <div className="grid sm:grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-white border border-indigo-200/80 p-2.5">
                        <p className="font-bold text-indigo-900 flex items-center gap-1">
                          <span>Chặng 1:</span>
                          <span>{relaySuggestion.leg1.origin.shortName}</span>
                          <ArrowRight className="h-3 w-3 text-indigo-500" />
                          <span>Hub {relaySuggestion.leg1.dest.shortName}</span>
                        </p>
                        <p className="text-muted-foreground mt-0.5">
                          Thù lao SV 1:{" "}
                          <b className="text-emerald-700">
                            {formatVnd(relaySuggestion.leg1.rewardVnd)}
                          </b>
                        </p>
                      </div>
                      <div className="rounded-xl bg-white border border-indigo-200/80 p-2.5">
                        <p className="font-bold text-indigo-900 flex items-center gap-1">
                          <span>Chặng 2:</span>
                          <span>Hub {relaySuggestion.leg2.origin.shortName}</span>
                          <ArrowRight className="h-3 w-3 text-indigo-500" />
                          <span>{relaySuggestion.leg2.dest.shortName}</span>
                        </p>
                        <p className="text-muted-foreground mt-0.5">
                          Thù lao SV 2:{" "}
                          <b className="text-emerald-700">
                            {formatVnd(relaySuggestion.leg2.rewardVnd)}
                          </b>
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Item Info */}
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">
                  Tên & Mô tả kiện hàng *
                </label>
                <input
                  type="text"
                  required
                  value={itemTitle}
                  onChange={(e) => setItemTitle(e.target.value)}
                  placeholder="VD: Giáo trình Logistics Đô thị & Sổ tay sinh viên"
                  className={`w-full rounded-xl border px-3 py-2 text-sm focus:outline-none ${
                    bannedKeyword
                      ? "border-red-500 bg-red-50/40"
                      : "border-slate-200 focus:border-emerald-500"
                  }`}
                />
                {bannedKeyword && (
                  <p className="text-xs font-bold text-red-600 mt-1 flex items-center gap-1">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Chặn tự động: Danh mục &ldquo;{bannedKeyword}&rdquo; thuộc diện hàng cấm/tươi
                    sống không được phép vận chuyển trên xe buýt hoặc Metro!
                  </p>
                )}
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Nhóm hàng chuẩn</label>
                <select
                  value={itemCategory}
                  onChange={(e) => setItemCategory(e.target.value as typeof itemCategory)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs"
                >
                  <option value="BOOKS_DOCS">Sách / Giáo trình / Hồ sơ</option>
                  <option value="ELECTRONICS_ACC">Phụ kiện điện tử nhỏ</option>
                  <option value="FASHION">Quần áo / Giày vải</option>
                  <option value="COSMETICS">Mỹ phẩm đóng hộp kín</option>
                  <option value="GIFT_OTHER">Văn phòng phẩm / Quà tặng</option>
                </select>
              </div>
            </div>

            {/* Weight & Dimensions with Real-Time Hard Block */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <p className="font-bold text-slate-800">
                  Thông số Kiện hàng (Chuẩn hộp giày ≤ 2,0 kg · ≤ 35×25×15 cm)
                </p>
                <Badge variant={weightViolation || dimViolation ? "destructive" : "metro2a"}>
                  {weightViolation || dimViolation
                    ? "VƯỢT NGƯỠNG — BỊ CHẶN"
                    : "Đạt chuẩn xe buýt hoặc Metro"}
                </Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Trọng lượng (kg) *
                  </label>
                  <input
                    type="number"
                    data-tour="merchant-weight-input"
                    step="0.05"
                    min="0.1"
                    max="10"
                    required
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    className={`w-full rounded-xl border px-2.5 py-2 text-sm font-bold ${
                      weightViolation
                        ? "border-red-500 bg-red-50 text-red-700"
                        : "border-slate-200 bg-white"
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Dài ≤ 35 (cm)
                  </label>
                  <input
                    type="number"
                    min="5"
                    max="80"
                    required
                    value={lengthCm}
                    onChange={(e) => setLengthCm(e.target.value)}
                    className={`w-full rounded-xl border px-2.5 py-2 text-sm font-bold ${
                      lenNum > 35
                        ? "border-red-500 bg-red-50 text-red-700"
                        : "border-slate-200 bg-white"
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Rộng ≤ 25 (cm)
                  </label>
                  <input
                    type="number"
                    min="5"
                    max="60"
                    required
                    value={widthCm}
                    onChange={(e) => setWidthCm(e.target.value)}
                    className={`w-full rounded-xl border px-2.5 py-2 text-sm font-bold ${
                      widNum > 25
                        ? "border-red-500 bg-red-50 text-red-700"
                        : "border-slate-200 bg-white"
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Cao ≤ 15 (cm)
                  </label>
                  <input
                    type="number"
                    min="2"
                    max="50"
                    required
                    value={heightCm}
                    onChange={(e) => setHeightCm(e.target.value)}
                    className={`w-full rounded-xl border px-2.5 py-2 text-sm font-bold ${
                      hgtNum > 15
                        ? "border-red-500 bg-red-50 text-red-700"
                        : "border-slate-200 bg-white"
                    }`}
                  />
                </div>
              </div>

              {(weightViolation || dimViolation) && (
                <div className="rounded-xl bg-red-100 border border-red-300 px-3 py-2 text-xs font-bold text-red-800 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    {weightViolation
                      ? "Mỗi kiện phải nặng hơn 0 kg. Tổng các kiện cùng chuyến tối đa 2 kg."
                      : `Kích thước ${lenNum}×${widNum}×${hgtNum} cm vượt ngăn tủ khóa cỡ M (tối đa 35×25×15 cm).`}
                  </span>
                </div>
              )}
            </div>

            {/* Recipient + Declared Value + Time Slot */}
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tên người nhận cuối *</label>
                <input
                  type="text"
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Nguyễn Khánh Linh"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  SĐT khách nhận OTP 24/7 (Ẩn danh với SV) *
                </label>
                <input
                  type="tel"
                  required
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="0978123456"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {/* Declared Value (<= 2M) + Protection Tier + Invoice Upload */}
            <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Giá trị khai báo hàng hóa (VNĐ · Tối đa 2.000.000đ) *
                  </label>
                  <input
                    type="number"
                    min="20000"
                    max="3000000"
                    step="10000"
                    required
                    value={declaredValueVnd}
                    onChange={(e) => {
                      setDeclaredValueVnd(e.target.value);
                      const v = parseInt(e.target.value, 10) || 0;
                      if (v > 500000) setProtectionTier("PLUS");
                    }}
                    className={`w-full rounded-xl border px-3 py-2 text-sm font-bold ${
                      declaredViolation
                        ? "border-red-500 bg-red-50 text-red-700"
                        : "border-slate-200 bg-white"
                    }`}
                  />
                  {declaredViolation && (
                    <p className="text-xs font-bold text-red-600 mt-1">
                      Chặn tự động: Không nhận kiện hàng giá trị vượt trần 2.000.000đ.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Khung giờ dự kiến giao
                  </label>
                  <select
                    value={peakLevel}
                    onChange={(e) => setPeakLevel(e.target.value as "OFF_PEAK" | "PEAK")}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="OFF_PEAK">Giờ thấp điểm (Thoáng · Phí tối ưu)</option>
                    <option value="PEAK">
                      Giờ cao điểm (06:30–09:00 / 16:30–19:30 · +2.000đ ưu tiên)
                    </option>
                  </select>
                </div>
              </div>

              <div>
                <p className="font-bold text-slate-800 mb-1.5">Chọn Gói Bảo vệ Hàng hóa 4 Bên:</p>
                <div className="grid sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setProtectionTier("BASIC")}
                    className={`rounded-xl border p-3 text-left transition-transform ${
                      protectionTier === "BASIC"
                        ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-200"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">Gói Cơ bản (BASIC)</span>
                      <Badge variant="metro2a">0đ · Đã kèm cước</Badge>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Bảo vệ tối đa <b>≤ 500.000đ</b>/đơn. Phù hợp sách vở, thời trang, phụ kiện phổ
                      thông.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProtectionTier("PLUS")}
                    className={`rounded-xl border p-3 text-left transition-transform ${
                      protectionTier === "PLUS"
                        ? "border-blue-600 bg-blue-50 ring-1 ring-blue-200"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">Gói Khai giá Nâng cao (PLUS)</span>
                      <Badge variant="metro3">
                        +
                        {formatVnd(
                          calculateProtectionFee(
                            Math.min(2000000, Math.max(0, declaredNum)),
                            "PLUS",
                          ),
                        )}{" "}
                        (1%)
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Bảo vệ lên tới <b>2.000.000đ</b> khi đính kèm ảnh hóa đơn / xác nhận đơn hàng.
                    </p>
                  </button>
                </div>
              </div>

              {protectionTier === "PLUS" && (
                <div className="rounded-xl bg-white border border-blue-200 p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-blue-950 flex items-center gap-1">
                      <FileCheck2 className="h-3.5 w-3.5 text-blue-600" />
                      Chứng từ hóa đơn / Xác nhận giá trị đơn (Gói PLUS)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {invoiceProofUrl
                        ? `Đã đính kèm chứng từ hợp lệ (${invoiceProofUrl.split("/").pop()})`
                        : "Đính kèm ảnh hóa đơn để hưởng trần đền bù tới 2 triệu (thiếu hóa đơn áp mức tối đa 4× cước)."}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-800 cursor-pointer hover:bg-blue-100">
                      <Upload className="h-3 w-3" />
                      {uploadingInvoice ? "Đang tải..." : "Tải ảnh hóa đơn"}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => void handleInvoiceUpload(e)}
                        className="hidden"
                      />
                    </label>
                    {allowDemoPhotos && !invoiceProofUrl && (
                      <button
                        type="button"
                        onClick={() => setInvoiceProofUrl("/demo/invoice-proof-sample.svg")}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Dùng HĐ mẫu
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* MANDATORY 3-STEP PACKAGING & SAFETY COMPLIANCE CHECKLIST */}
            <div
              data-tour="merchant-packaging-checklist"
              className="rounded-2xl bg-amber-50/70 border border-amber-200 p-3.5 space-y-2"
            >
              <p className="font-bold text-amber-950 flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-amber-700" />
                Checklist Đóng gói 3 Bước &amp; Cam kết An toàn Bắt buộc:
              </p>
              <label className="flex items-start gap-2 cursor-pointer text-slate-800">
                <input
                  type="checkbox"
                  checked={rigidCartonAndVoidSeal}
                  onChange={(e) => setRigidCartonAndVoidSeal(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-brand"
                />
                <span>
                  <b>Bước 1–3 Đóng gói chuẩn:</b> Dùng <b>hộp carton cứng</b> +{" "}
                  <b>chèn chống sốc kín không rỗng</b> +{" "}
                  <b>dán kín băng keo &amp; Tem niêm phong VOID</b> ngang mép mở hộp.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer text-slate-800">
                <input
                  type="checkbox"
                  checked={noProhibited}
                  onChange={(e) => setNoProhibited(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-brand"
                />
                <span>
                  Cam kết <b>KHÔNG chứa hàng cấm, vũ khí, chất cháy nổ, hóa chất</b> theo quy định
                  vận tải hành khách công cộng Hà Nội.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer text-slate-800">
                <input
                  type="checkbox"
                  checked={noPerishableOrFlammable}
                  onChange={(e) => setNoPerishableOrFlammable(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-brand"
                />
                <span>
                  Cam kết <b>KHÔNG chứa hàng tươi sống, thực phẩm nặng mùi, chất lỏng dễ tràn</b>.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer text-slate-800">
                <input
                  type="checkbox"
                  checked={shockproofPacked}
                  onChange={(e) => setShockproofPacked(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-brand"
                />
                <span>
                  Đồng ý nguyên tắc <b>&ldquo;Nguyên đai, nguyên kiện&rdquo;</b> (miễn trừ vận
                  chuyển nếu vỏ ngoài &amp; tem VOID nguyên vẹn cả 4 mốc mà đồ bên trong vỡ do đóng
                  gói thiếu chống sốc) và ký quỹ <b>không thu hộ</b>.
                </span>
              </label>
            </div>

            {/* LIVE COST & 3-LINE TRANSPARENT BREAKDOWN */}
            <div className="rounded-2xl bg-brand-soft border border-emerald-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-brand">
                    Tổng tiền tạm giữ an toàn ({livePricing.parcelCount} kiện · Không thu hộ COD)
                  </p>
                  <div className="flex items-baseline gap-2.5 mt-0.5 flex-wrap">
                    <span className="text-2xl font-extrabold text-brand">
                      {formatVnd(livePricing.merchantFeeVnd)}
                    </span>
                    <span className="text-xs line-through text-muted-foreground">
                      {formatVnd(livePricing.motorbikeCompareVnd)} (Ship xe máy)
                    </span>
                    <Badge variant="metro2a" className="bg-brand text-white">
                      <TrendingDown className="h-3 w-3" />
                      Tiết kiệm {livePricing.savingsPct}%
                    </Badge>
                  </div>
                </div>
                <div className="text-right text-xs text-brand">
                  <p className="font-semibold">{SERVICE_TIER_METADATA[serviceTier].shortLabel}</p>
                  <p className="flex items-center justify-end gap-1 font-semibold">
                    <Leaf className="h-3 w-3" />
                    Giảm ~{livePricing.co2SavedKg} kg CO₂
                  </p>
                </div>
              </div>

              {/* Transparent 3-Line Breakdown */}
              <div className="rounded-xl bg-white/90 border border-emerald-200/80 p-3 space-y-1.5 text-xs">
                <p className="font-bold text-foreground text-xs">
                  Bảng tách bạch cước phí 100% minh bạch:
                </p>
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>1. Tiền công thực nhận của Sinh viên</span>
                  <span className="font-bold text-brand">{formatVnd(livePricing.rewardVnd)}</span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>2. Phí tủ khóa đối tác / Quầy PUDO ({pickupProviderMeta.shortBadge})</span>
                  <span className="font-bold text-foreground">
                    {formatVnd(livePricing.lockerFeeVnd)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>3. Phí bảo vệ hàng hóa &amp; vận hành nền tảng</span>
                  <span className="font-bold text-foreground">
                    {formatVnd(livePricing.platformFeeVnd + livePricing.protectionFeeVnd)}
                  </span>
                </div>
              </div>

              <p className="text-xs text-muted-foreground border-t border-emerald-200/80 pt-2">
                Số dư Ví cửa hàng hiện tại:{" "}
                <b className="text-foreground">{formatVnd(walletBalance)}</b> → Sau khi tạo đơn còn{" "}
                <b className="text-brand">
                  {formatVnd(Math.max(0, walletBalance - livePricing.merchantFeeVnd))}
                </b>
              </p>
            </div>

            <Button
              type="submit"
              data-tour="merchant-submit-btn"
              disabled={!canSubmit}
              className="w-full h-12 text-sm font-bold"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting
                ? "Đang tạm giữ an toàn & sinh tem QR..."
                : livePricing.parcelCount > 1
                  ? `Tạo ${livePricing.parcelCount} đơn cùng tuyến (${formatVnd(livePricing.merchantFeeVnd)})`
                  : `Tạm giữ ${formatVnd(livePricing.merchantFeeVnd)} & Xuất tem QR ngay`}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* RIGHT: INTERACTIVE MAP LOCKER PICKER */}
      <div className="lg:col-span-5 space-y-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-brand" />
                Chọn nhanh Tủ gửi / Tủ nhận trên Bản đồ
              </span>
            </CardTitle>
            <CardDescription className="text-xs">
              Bấm vào trạm trên bản đồ để gán nhanh tủ gửi hoặc tủ nhận (chỉ chọn các ga hoạt động).
            </CardDescription>
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setPickMode("pickup")}
                className={`py-1.5 px-2.5 rounded-lg text-xs font-bold border ${
                  pickMode === "pickup"
                    ? "bg-brand text-white border-emerald-600"
                    : "bg-slate-50 text-slate-600 border-slate-200"
                }`}
              >
                Đang chọn: Tủ GỬI ({pickupLocker?.code})
              </button>
              <button
                type="button"
                onClick={() => setPickMode("dropoff")}
                className={`py-1.5 px-2.5 rounded-lg text-xs font-bold border ${
                  pickMode === "dropoff"
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-slate-50 text-slate-600 border-slate-200"
                }`}
              >
                Đang chọn: Tủ NHẬN ({dropoffLocker?.code})
              </button>
            </div>
          </CardHeader>
          <CardContent className="p-3 pt-1">
            <HanoiTransitMap
              lockers={lockers}
              selectedLockerCode={pickMode === "pickup" ? pickupLocker?.code : dropoffLocker?.code}
              highlightPair={
                pickupLockerId && dropoffLockerId
                  ? { fromId: pickupLockerId, toId: dropoffLockerId }
                  : null
              }
              heightClass="h-[510px]"
              onSelectLocker={handleMapClick}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
