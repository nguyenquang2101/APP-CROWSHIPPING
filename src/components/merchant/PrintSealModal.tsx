"use client";

import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import React, { useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatVnd } from "@/lib/utils";
import { getProviderMeta, getIntegrationModeMeta } from "@/lib/lockers/types";
import { compressImageForAi } from "@/lib/ai/client-image";
import { PodVisionBadge, type PodInspectionResult } from "@/components/ai/PodVisionBadge";
import type { MerchantOrderItem } from "./types";
import {
  Printer,
  ShieldCheck,
  Cpu,
  CheckCircle2,
  LockOpen,
  ArrowRight,
  Copy,
  Camera,
  KeyRound,
  Store,
} from "lucide-react";

interface PrintSealModalProps {
  allowDemoPhotos: boolean;
  order: MerchantOrderItem;
  onClose: () => void;
  onDeposited: (message: string) => Promise<void>;
}

export function PrintSealModal({
  order,
  onClose,
  onDeposited,
  allowDemoPhotos,
}: PrintSealModalProps) {
  const [depositing, setDepositing] = useState(false);
  const [depositMsg, setDepositMsg] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [stage1PhotoUrl, setStage1PhotoUrl] = useState<string>("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [podInspecting, setPodInspecting] = useState(false);
  const [podMode, setPodMode] = useState<"GEMINI_VISION" | "FALLBACK" | undefined>(undefined);
  const [podResult, setPodResult] = useState<PodInspectionResult | null>(null);
  const [podDismissed, setPodDismissed] = useState(false);
  const [byolSlotCode, setByolSlotCode] = useState<string>(order.externalPickupSlot || "");
  const [byolAccessCode, setByolAccessCode] = useState<string>("");
  const [savingByol, setSavingByol] = useState(false);

  const pickupProviderMeta = getProviderMeta(order.pickupLocker.provider);
  const pickupModeMeta = getIntegrationModeMeta(order.pickupLocker.integrationMode);
  const isPickupByol = order.pickupLocker.integrationMode === "PASSTHROUGH_BYOL";
  const isPickupPudo = order.pickupLocker.integrationMode === "PUDO_COUNTER";

  async function handleSaveByolDeposit() {
    if (!byolSlotCode.trim() || !byolAccessCode.trim()) {
      alert("Vui lòng nhập đủ Số ngăn tủ đã thuê và Mã mở tủ (OTP/QR) lấy từ app hãng tủ!");
      return;
    }
    setSavingByol(true);
    try {
      const res = await fetch(`/api/merchant/orders/${order.id}/byol-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          externalPickupSlot: byolSlotCode.trim().toUpperCase(),
          externalPickupCode: byolAccessCode.trim(),
          checkpointPhotoUrl:
            stage1PhotoUrl || (allowDemoPhotos ? "/demo/checkpoint-intact.svg" : undefined),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setDepositMsg(data.message);
        await onDeposited(data.message);
      } else {
        alert(data.error || "Không thể lưu mã thuê tủ");
      }
    } finally {
      setSavingByol(false);
    }
  }

  const trackUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/track/${order.recipientPickupToken}`
      : `/track/${order.recipientPickupToken}`;

  async function handleStage1Upload(e: React.ChangeEvent<HTMLInputElement>) {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    setUploadingPhoto(true);
    setPodResult(null);
    setPodDismissed(false);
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
        // Fallback to raw file if Canvas compression is unavailable
      }

      const fd = new FormData();
      fd.append("file", uploadFile);
      fd.append("category", "checkpoints");
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (res.ok && json.url) {
        setStage1PhotoUrl(json.url);
        setPodInspecting(true);
        fetch("/api/ai/vision/inspect-pod", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stage: "MERCHANT_DEPOSIT",
            imageBase64: base64Data,
            mimeType,
            photoUrl: json.url,
            orderId: order.id,
          }),
        })
          .then((r) => r.json())
          .then((aiJson) => {
            if (aiJson?.inspection) {
              setPodMode(aiJson.mode);
              setPodResult(aiJson.inspection);
            }
          })
          .catch(() => {})
          .finally(() => setPodInspecting(false));
      } else {
        alert(json.error || "Không thể tải ảnh Mốc 1");
      }
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleQuickDeposit() {
    if (!stage1PhotoUrl) {
      alert(
        "Bắt buộc chụp hoặc tải lên Ảnh Mốc 1 (kiện hàng + tem VOID đặt trong tủ đi) để khóa bằng chứng ban đầu!",
      );
      return;
    }
    setDepositing(true);
    try {
      const res = await fetch("/api/kiosk/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lockerCode: order.pickupLocker.code,
          actionType: "DEPOSIT_ORIGIN",
          codeInput: order.qrPickupCode,
          checkpointPhotoUrl: stage1PhotoUrl,
          conditionStatus: "INTACT",
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setDepositMsg(data.message);
        await onDeposited(data.message);
      } else {
        alert(data.error || "Không thể nạp tủ xuất phát");
      }
    } finally {
      setDepositing(false);
    }
  }

  function handleCopyTrack() {
    navigator.clipboard?.writeText(trackUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  }

  return (
    <ResponsiveSheet
      open
      onClose={onClose}
      title="Tem niêm phong và mã gửi hàng"
      subtitle={order.trackingCode}
      maxWidthClass="md:max-w-2xl"
    >
      <div className="space-y-5">
        {depositMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-semibold text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-brand shrink-0" />
            <span>{depositMsg}</span>
          </div>
        )}

        {/* PRINTABLE SEAL LABEL */}
        <div className="uw-print-label rounded-2xl border-2 border-dashed border-slate-400 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
            <div>
              <p className="font-extrabold text-sm text-emerald-700 tracking-tight">
                UNIWAY · {order.trackingCode}
              </p>
              <p className="text-xs text-muted-foreground">
                TEM NIÊM PHONG CHỐNG MỞ · BẢO HIỂM {order.insurancePolicyNo}
              </p>
            </div>
            <Badge variant="metro2a" className="text-xs">
              <ShieldCheck className="h-3.5 w-3.5" />
              ZERO-COD · ĐÃ KÝ QUỸ
            </Badge>
          </div>

          <div className="grid sm:grid-cols-3 gap-4 items-center">
            <div className="sm:col-span-2 space-y-2 text-xs">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                <p className="text-xs font-bold uppercase text-muted-foreground">Tuyến tủ khóa</p>
                <p className="font-bold text-sm text-slate-900 flex items-center gap-1.5 flex-wrap mt-0.5">
                  <span>
                    [{order.pickupLocker.code}] {order.pickupLocker.shortName}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-brand" />
                  <span>
                    [{order.dropoffLocker.code}] {order.dropoffLocker.shortName}
                  </span>
                </p>
                <p className="text-xs text-slate-600 mt-0.5">{order.recommendedLine}</p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-slate-200 p-2">
                  <p className="text-xs text-muted-foreground">Kiện hàng chuẩn</p>
                  <p className="font-bold text-slate-800">{order.weightKg} kg</p>
                  <p className="text-xs text-muted-foreground">{order.sizeCm}</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-2">
                  <p className="text-xs text-muted-foreground">Người nhận cuối (24/7)</p>
                  <p className="font-bold text-slate-800 truncate">{order.recipientName}</p>
                  <p className="text-xs text-muted-foreground">{order.recipientPhoneMasked}</p>
                </div>
              </div>

              <p className="text-xs text-slate-700">
                <b>Nội dung:</b> {order.itemTitle} · Giá trị khai báo:{" "}
                <b>{formatVnd(order.declaredValueVnd)}</b>
              </p>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-3">
              <QRCodeSVG value={order.sealCode} size={116} level="M" />
              <p className="font-mono text-xs font-extrabold text-slate-900 mt-1.5">
                {order.sealCode}
              </p>
              <p className="text-xs text-muted-foreground text-center">
                Dán niêm phong nắp hộp hàng
              </p>
            </div>
          </div>
        </div>

        {/* DEPOSIT ORIGIN LOCKER SECTION WITH PROVIDER GUIDE & BYOL / PUDO / API */}
        <div className="rounded-2xl bg-brand-soft border border-emerald-200 p-4 space-y-3">
          <div className="grid sm:grid-cols-2 gap-4 items-center">
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="metro2a">Mốc 1 · Ảnh bằng chứng &amp; Nạp điểm gửi</Badge>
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
              </div>
              <p className="font-bold text-sm text-foreground">{order.pickupLocker.name}</p>
              <p className="text-xs text-muted-foreground bg-white/80 border border-emerald-200 rounded-lg p-2 whitespace-pre-line leading-relaxed">
                {order.pickupLocker.providerInstructions || pickupProviderMeta.defaultInstructions}
              </p>
            </div>

            <div className="flex flex-col items-center justify-center bg-white rounded-xl border border-emerald-200 p-3">
              <QRCodeSVG value={order.qrPickupCode} size={96} level="M" />
              <p className="font-mono text-xs font-bold text-brand mt-1">{order.qrPickupCode}</p>
            </div>
          </div>

          {order.status === "CREATED" && !depositMsg && isPickupByol && (
            <div className="rounded-xl bg-[#FFFBEB] border border-amber-300 p-3.5 space-y-2.5 text-xs">
              <p className="font-bold text-[#B45309] flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 shrink-0" />
                Nhập Số ngăn &amp; Mã mở tủ thuê ngoài ({pickupProviderMeta.shortBadge})
              </p>
              <p className="text-xs text-muted-foreground">
                Sau khi bạn thuê ngăn &amp; cất gói hàng vào tủ {pickupProviderMeta.shortBadge},
                nhập số ngăn và mã OTP/QR tại đây. Mã sẽ được mã hóa và chỉ hiển thị cho đúng Sinh
                viên nhận đơn.
              </p>
              <div className="grid sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={byolSlotCode}
                  onChange={(e) => setByolSlotCode(e.target.value)}
                  placeholder="Số ngăn đã thuê (VD: B12)"
                  className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-mono uppercase"
                />
                <input
                  type="text"
                  value={byolAccessCode}
                  onChange={(e) => setByolAccessCode(e.target.value)}
                  placeholder="Mã OTP / QR mở tủ (VD: 774411)"
                  className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-mono"
                />
              </div>
              <label className="flex items-center gap-2 rounded-lg border bg-white px-3 py-2 font-semibold text-brand cursor-pointer">
                <Camera size={16} />
                {uploadingPhoto
                  ? "Đang tải…"
                  : stage1PhotoUrl
                    ? "Đã có ảnh · Chụp lại"
                    : "Chụp ảnh kiện hàng và tem trong tủ"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => void handleStage1Upload(e)}
                />
              </label>
              {stage1PhotoUrl && (
                <div className="space-y-2">
                  <div className="flex items-center gap-3 rounded-lg bg-white border border-amber-200 p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={stage1PhotoUrl}
                      alt="Ảnh Mốc 1 tủ ngoài"
                      className="h-12 w-16 rounded object-cover border border-amber-300 bg-white"
                    />
                    <span className="text-xs font-semibold text-foreground">
                      Đã đính kèm Ảnh Mốc 1 kiện hàng &amp; tem VOID
                    </span>
                  </div>
                  <PodVisionBadge
                    stage="MERCHANT_DEPOSIT"
                    loading={podInspecting}
                    mode={podMode}
                    result={podResult}
                    dismissed={podDismissed}
                    onRetake={() => {
                      setStage1PhotoUrl("");
                      setPodResult(null);
                    }}
                    onContinueAnyway={() => setPodDismissed(true)}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  disabled={
                    savingByol ||
                    uploadingPhoto ||
                    (!allowDemoPhotos && !stage1PhotoUrl) ||
                    !byolSlotCode.trim() ||
                    !byolAccessCode.trim()
                  }
                  onClick={handleSaveByolDeposit}
                >
                  <LockOpen className="h-3.5 w-3.5" />
                  {savingByol ? "Đang mã hóa & kích hoạt đơn..." : "Lưu mã tủ và đăng đơn"}
                </Button>
              </div>
            </div>
          )}

          {order.status === "CREATED" && !depositMsg && isPickupPudo && (
            <div className="rounded-xl bg-white border border-emerald-200 p-3.5 space-y-2 text-xs">
              <p className="font-bold text-brand flex items-center gap-1.5">
                <Store className="h-4 w-4 shrink-0" />
                Bàn giao tại Quầy ký gửi đối tác UniWay PUDO
              </p>
              <p className="text-muted-foreground">
                Đưa mã QR <b>{order.qrPickupCode}</b> hoặc mã đơn <b>{order.trackingCode}</b> cho
                chủ quầy quét xác nhận nhận giữ hàng.
              </p>
              <Button asChild size="sm" variant="outline">
                <Link href="/pudo" target="_blank">
                  Mở Cổng Quầy ký gửi PUDO →
                </Link>
              </Button>
            </div>
          )}

          {order.status === "CREATED" && !depositMsg && !isPickupByol && !isPickupPudo && (
            <div className="rounded-xl bg-white border border-emerald-200 p-3 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Camera className="h-4 w-4 text-brand" />
                  Ảnh Mốc 1 (Kiện hàng + Tem VOID trong tủ đi) *
                </span>
                <div className="flex items-center gap-1.5">
                  <label className="inline-flex items-center gap-1 rounded-lg bg-brand text-white px-2.5 py-1.5 font-bold cursor-pointer hover:bg-emerald-700">
                    <Camera className="h-3.5 w-3.5" />
                    {uploadingPhoto ? "Đang tải..." : "Chụp / Tải Ảnh Mốc 1"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleStage1Upload(e)}
                      className="hidden"
                    />
                  </label>
                  {allowDemoPhotos && (
                    <button
                      type="button"
                      onClick={() => setStage1PhotoUrl("/demo/checkpoint-intact.svg")}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Dùng ảnh mẫu Mốc 1
                    </button>
                  )}
                </div>
              </div>

              {stage1PhotoUrl && (
                <div className="space-y-2">
                  <div className="flex items-center gap-3 rounded-lg bg-emerald-50 border border-emerald-200 p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={stage1PhotoUrl}
                      alt="Ảnh Mốc 1"
                      className="h-14 w-20 rounded-md object-cover border border-emerald-300 bg-white"
                    />
                    <div className="text-xs text-emerald-900">
                      <p className="font-bold">Đã đính kèm Ảnh Mốc 1 (Nguyên vẹn)</p>
                      <p className="opacity-80">
                        Sẵn sàng chốt cửa tủ &amp; đẩy đơn lên Bảng tin Sinh viên.
                      </p>
                    </div>
                  </div>
                  <PodVisionBadge
                    stage="MERCHANT_DEPOSIT"
                    loading={podInspecting}
                    mode={podMode}
                    result={podResult}
                    dismissed={podDismissed}
                    onRetake={() => {
                      setStage1PhotoUrl("");
                      setPodResult(null);
                    }}
                    onContinueAnyway={() => setPodDismissed(true)}
                  />
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  disabled={depositing || !stage1PhotoUrl}
                  onClick={handleQuickDeposit}
                >
                  <LockOpen className="h-3.5 w-3.5" />
                  {depositing
                    ? "Đang lưu Mốc 1 & nạp tủ..."
                    : "Xác nhận Ảnh Mốc 1 & Chốt nạp tủ đi"}
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link
                    href={`/kiosk?locker=${order.pickupLocker.code}&mode=DEPOSIT_ORIGIN&code=${order.qrPickupCode}`}
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    Mở Kiosk trạm đi
                  </Link>
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* CUSTOMER 24/7 PICKUP LINK */}
        <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <p className="font-bold text-blue-900">
              Link theo dõi & OTP nhận hàng 24/7 cho khách ({order.recipientName})
            </p>
            <p className="font-mono text-xs text-blue-700 truncate">
              {trackUrl} · OTP khách: <b>{order.recipientOtp}</b>
            </p>
          </div>
          <div className="flex gap-1.5">
            <Button type="button" size="sm" variant="outline" onClick={handleCopyTrack}>
              <Copy className="h-3.5 w-3.5" />
              {copiedLink ? "Đã chép!" : "Chép link"}
            </Button>
            <Button asChild size="sm" variant="secondary">
              <Link href={`/track/${order.recipientPickupToken}`} target="_blank">
                Xem trang khách →
              </Link>
            </Button>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap gap-2 justify-between items-center pt-1">
          <Button type="button" variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            In tem niêm phong
          </Button>
          <Button type="button" onClick={onClose}>
            Hoàn tất
          </Button>
        </div>
      </div>
    </ResponsiveSheet>
  );
}
