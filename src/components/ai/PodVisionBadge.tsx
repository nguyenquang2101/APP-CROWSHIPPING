"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

export interface PodInspectionResult {
  isBlurry: boolean;
  sealVisible: boolean;
  condition: "INTACT" | "MINOR_DENT" | "WET" | "SEAL_BROKEN";
  confidence: number;
  shortAdvice: string;
}

interface PodVisionBadgeProps {
  stage: "MERCHANT_DEPOSIT" | "STUDENT_PICKUP" | "STUDENT_DROPOFF";
  loading?: boolean;
  mode?: "GEMINI_VISION" | "FALLBACK";
  result: PodInspectionResult | null;
  dismissed?: boolean;
  onRetake?: () => void;
  onContinueAnyway?: () => void;
  onSuggestRejectAtPickup?: (condition: "MINOR_DENT" | "WET" | "SEAL_BROKEN") => void;
}

const CONDITION_VI: Record<PodInspectionResult["condition"], string> = {
  INTACT: "Nguyên vẹn",
  MINOR_DENT: "Móp nhẹ",
  WET: "Ẩm / Ướt",
  SEAL_BROKEN: "Rách tem VOID",
};

export function PodVisionBadge({
  stage,
  loading = false,
  mode,
  result,
  dismissed = false,
  onRetake,
  onContinueAnyway,
  onSuggestRejectAtPickup,
}: PodVisionBadgeProps) {
  if (loading) {
    return (
      <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-xs text-[#475569] flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-[#047857] shrink-0" />
        <span>Vision AI đang kiểm tra độ nét ảnh và tình trạng tem niêm phong...</span>
      </div>
    );
  }

  if (!result) return null;

  const isDamagedAtPickup =
    stage === "STUDENT_PICKUP" && result.condition !== "INTACT";
  const needsQualityWarning =
    !dismissed && (result.isBlurry || !result.sealVisible);

  // High-priority warning: defect spotted at Mốc 2 -> remind student of penalty-free rejection
  if (isDamagedAtPickup) {
    return (
      <div className="rounded-xl border border-red-200 bg-[#FEF2F2] p-3 space-y-2 text-xs">
        <div className="flex items-start gap-2 text-[#B91C1C]">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={1.85} />
          <div className="space-y-0.5">
            <p className="font-bold">
              Vision AI phát hiện dấu hiệu bất thường ({CONDITION_VI[result.condition]}
              {result.confidence > 0 ? ` · ${Math.round(result.confidence * 100)}%` : ""})
            </p>
            <p className="text-[#0F172A] leading-relaxed">{result.shortAdvice}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {onSuggestRejectAtPickup && (
            <Button
              type="button"
              size="sm"
              className="h-9 bg-[#B91C1C] hover:bg-red-800 text-white text-xs font-semibold"
              onClick={() =>
                onSuggestRejectAtPickup(
                  result.condition as "MINOR_DENT" | "WET" | "SEAL_BROKEN"
                )
              }
            >
              Báo bất thường &amp; Từ chối miễn phí tại tủ
            </Button>
          )}
          {onContinueAnyway && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-9 text-xs"
              onClick={onContinueAnyway}
            >
              Vẫn dùng ảnh này
            </Button>
          )}
        </div>
      </div>
    );
  }

  // Amber quality alert: blurry or seal not visible (never blocks delivery!)
  if (needsQualityWarning) {
    return (
      <div className="rounded-xl border border-amber-200 bg-[#FFFBEB] p-3 space-y-2 text-xs">
        <div className="flex items-start gap-2 text-[#B45309]">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={1.85} />
          <div className="space-y-0.5">
            <p className="font-bold">
              {result.isBlurry
                ? "Ảnh chụp hơi mờ — nên chụp lại rõ tem QR"
                : "Chưa thấy rõ tem niêm phong QR trên hộp"}
            </p>
            <p className="text-[#0F172A] leading-relaxed">{result.shortAdvice}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {onRetake && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-9 bg-white text-xs"
              onClick={onRetake}
            >
              <Camera className="h-3.5 w-3.5" strokeWidth={1.85} />
              Chụp lại rõ hơn
            </Button>
          )}
          {onContinueAnyway && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-9 text-xs text-[#475569] hover:text-[#0F172A]"
              onClick={onContinueAnyway}
            >
              Vẫn dùng ảnh này
            </Button>
          )}
        </div>
      </div>
    );
  }

  // Clean OK or Fallback note
  const isFallback = mode === "FALLBACK" || result.confidence === 0;
  return (
    <div
      className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
        isFallback
          ? "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]"
          : "border-emerald-200 bg-[#ECFDF5] text-[#047857]"
      }`}
    >
      {isFallback ? (
        <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-[#475569]" strokeWidth={1.85} />
      ) : (
        <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#047857]" strokeWidth={1.85} />
      )}
      <div className="leading-relaxed">
        <span className="font-semibold">
          {isFallback
            ? "Kiểm tra thủ công:"
            : `Vision AI đạt chuẩn (${CONDITION_VI[result.condition]} · ${Math.round(result.confidence * 100)}%):`}
        </span>{" "}
        {result.shortAdvice}
      </div>
    </div>
  );
}
