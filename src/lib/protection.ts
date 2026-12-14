// Pure commercial protection, Trust Tier & 4-Stage Dispute Arbitration Matrix (Client + Server safe)

export const PROTECTION_LIMITS = {
  MAX_DECLARED_VALUE_VND: 2_000_000,
  BASIC_COVERAGE_CAP_VND: 500_000,
  PLUS_COVERAGE_CAP_VND: 2_000_000,
  PLUS_FEE_RATE: 0.01, // 1% of declared value
  PLUS_MIN_FEE_VND: 5_000,
  NO_INVOICE_FEE_MULTIPLIER: 4, // 4x shipping fee cap if missing invoice proof on high-value claims
  SAFE_STREAK_TARGET: 10,
  SAFE_STREAK_BONUS_VND: 10_000,
  HOLD_RELEASE_HOURS: 2, // BRONZE / SILVER auto-release after 2h if no dispute
  BUYER_CLAIM_WINDOW_HOURS: 24,
} as const;

export type TrustTierKey = "BRONZE" | "SILVER" | "GOLD";
export type ProtectionTierKey = "BASIC" | "PLUS";
export type CheckpointStageKey =
  | "MERCHANT_DEPOSIT"
  | "STUDENT_PICKUP"
  | "STUDENT_DROPOFF"
  | "RECEIVER_CLAIM";
export type ConditionStatusKey = "INTACT" | "MINOR_DENT" | "DAMAGED" | "SEAL_BROKEN" | "WET" | "OVERWEIGHT";
export type FaultPartyKey =
  | "MERCHANT_PACKAGING"
  | "STUDENT_NEGLIGENCE"
  | "STUDENT_TAMPERING"
  | "LOCKER_FAULT"
  | "FORCE_MAJEURE"
  | "RECEIVER_INVALID";

export interface TrustTierSpec {
  key: TrustTierKey;
  label: string;
  shortLabel: string;
  maxOrderValueVnd: number;
  instantPayout: boolean;
  minCompletedOrders: number;
  minTrustScore: number;
  badgeClass: string;
  description: string;
}

export const TRUST_TIERS: Record<TrustTierKey, TrustTierSpec> = {
  BRONZE: {
    key: "BRONZE",
    label: "Hạng Đồng",
    shortLabel: "Đồng",
    maxOrderValueVnd: 300_000,
    instantPayout: false,
    minCompletedOrders: 0,
    minTrustScore: 0,
    badgeClass: "bg-amber-100 text-amber-900 border-amber-300",
    description: "Nhận đơn khai giá ≤ 300.000đ · Tiền công chờ đối soát 2h (hoặc khách xác nhận).",
  },
  SILVER: {
    key: "SILVER",
    label: "Hạng Bạc",
    shortLabel: "Bạc",
    maxOrderValueVnd: 1_000_000,
    instantPayout: false,
    minCompletedOrders: 5,
    minTrustScore: 90,
    badgeClass: "bg-slate-200 text-slate-900 border-slate-400",
    description: "Nhận đơn khai giá ≤ 1.000.000đ · Hoàn thành 12 đơn an toàn (≥95đ) để lên Vàng.",
  },
  GOLD: {
    key: "GOLD",
    label: "Hạng Vàng",
    shortLabel: "Vàng",
    maxOrderValueVnd: 2_000_000,
    instantPayout: true,
    minCompletedOrders: 12,
    minTrustScore: 95,
    badgeClass: "bg-yellow-100 text-yellow-900 border-yellow-400",
    description: "Nhận đơn tới 2.000.000đ · Giải ngân tức thì 100% vào Ví ngay khi nạp tủ đích!",
  },
};

export function getTrustTierSpec(tier?: string | null): TrustTierSpec {
  if (tier === "GOLD") return TRUST_TIERS.GOLD;
  if (tier === "SILVER") return TRUST_TIERS.SILVER;
  return TRUST_TIERS.BRONZE;
}

export function computeNextTrustTier(
  completedOrders: number,
  trustScore: number
): TrustTierKey {
  if (completedOrders >= 12 && trustScore >= 95) return "GOLD";
  if (completedOrders >= 5 && trustScore >= 90) return "SILVER";
  return "BRONZE";
}

export function getTierUpgradeHint(
  tier: string,
  completedOrders: number,
  trustScore: number
): string {
  if (tier === "GOLD") {
    return "Bạn đang ở hạng cao nhất (Vàng): nhận mọi đơn ≤ 2 triệu & giải ngân tức thì!";
  }
  if (tier === "SILVER") {
    const need = Math.max(0, 12 - completedOrders);
    return need > 0
      ? `Giao an toàn thêm ${need} đơn (giữ ≥ 95 điểm uy tín) để lên Hạng Vàng (≤ 2 triệu & giải ngân tức thì).`
      : trustScore < 95
        ? `Cần nâng điểm uy tín lên ≥ 95 điểm (hiện ${trustScore}) để lên Hạng Vàng.`
        : "Đủ điều kiện thăng Hạng Vàng sau chuyến giao tiếp theo!";
  }
  const need = Math.max(0, 5 - completedOrders);
  return need > 0
    ? `Giao an toàn thêm ${need} đơn (giữ ≥ 90 điểm uy tín) để mở khóa Hạng Bạc (nhận đơn ≤ 1 triệu).`
    : "Đủ điều kiện thăng Hạng Bạc sau chuyến giao tiếp theo!";
}

export function calculateProtectionFee(
  declaredValueVnd: number,
  protectionTier: ProtectionTierKey
): number {
  if (protectionTier === "BASIC") return 0;
  const raw = Math.round((declaredValueVnd * PROTECTION_LIMITS.PLUS_FEE_RATE) / 1000) * 1000;
  return Math.max(PROTECTION_LIMITS.PLUS_MIN_FEE_VND, raw);
}

export const CHECKPOINT_STAGE_LABELS: Record<
  CheckpointStageKey,
  { order: number; shortTitle: string; fullTitle: string; actorLabel: string }
> = {
  MERCHANT_DEPOSIT: {
    order: 1,
    shortTitle: "Mốc 1: Shop nạp tủ",
    fullTitle: "Mốc 1 — Nhà bán hàng nạp kiện & tem VOID vào tủ đi",
    actorLabel: "Nhà bán hàng",
  },
  STUDENT_PICKUP: {
    order: 2,
    shortTitle: "Mốc 2: SV lấy tủ đi",
    fullTitle: "Mốc 2 — Sinh viên kiểm tra vỏ & chụp tem VOID tại tủ đi",
    actorLabel: "Sinh viên",
  },
  STUDENT_DROPOFF: {
    order: 3,
    shortTitle: "Mốc 3: SV nạp tủ đích",
    fullTitle: "Mốc 3 — Sinh viên chụp ảnh bàn giao vào Smart Locker đích",
    actorLabel: "Sinh viên",
  },
  RECEIVER_CLAIM: {
    order: 4,
    shortTitle: "Mốc 4: Khách khiếu nại",
    fullTitle: "Mốc 4 — Khách mua chụp bằng chứng mở hộp / khiếu nại",
    actorLabel: "Khách nhận",
  },
};

export const CONDITION_STATUS_LABELS: Record<
  ConditionStatusKey,
  { label: string; badgeClass: string }
> = {
  INTACT: { label: "Nguyên vẹn", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  MINOR_DENT: { label: "Móp nhẹ", badgeClass: "bg-amber-100 text-amber-800 border-amber-200" },
  WET: { label: "Ẩm / Ướt nước", badgeClass: "bg-blue-100 text-blue-800 border-blue-200" },
  DAMAGED: { label: "Hư hại / Vỡ", badgeClass: "bg-rose-100 text-rose-800 border-rose-200" },
  SEAL_BROKEN: { label: "Rách tem VOID", badgeClass: "bg-red-600 text-white border-red-600" },
  OVERWEIGHT: { label: "Vượt quá 2,0 kg", badgeClass: "bg-orange-100 text-orange-800 border-orange-200" },
};

export const FAULT_PARTY_LABELS: Record<
  FaultPartyKey,
  { label: string; shortNote: string; badgeClass: string }
> = {
  MERCHANT_PACKAGING: {
    label: "Lỗi đóng gói Nhà bán hàng (Nguyên đai nguyên kiện)",
    shortNote: "Vỏ & tem VOID nguyên 4 mốc → Miễn trừ SV 100%, không bồi thường từ Quỹ.",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-300",
  },
  FORCE_MAJEURE: {
    label: "Bất khả kháng / Thời tiết mưa giông đột ngột",
    shortNote: "Quỹ Bảo vệ đền Shop theo trần gói · Hoàn nguyên thù lao & 0 phạt SV.",
    badgeClass: "bg-blue-100 text-blue-900 border-blue-300",
  },
  LOCKER_FAULT: {
    label: "Lỗi kỹ thuật Smart Locker / Hạ tầng tủ",
    shortNote: "Quỹ Bảo vệ đền Shop theo trần gói · Hoàn nguyên thù lao & 0 phạt SV.",
    badgeClass: "bg-teal-100 text-teal-900 border-teal-300",
  },
  STUDENT_NEGLIGENCE: {
    label: "Sơ suất nhẹ không cố ý của Sinh viên",
    shortNote: "Quỹ Bảo vệ đền Shop · Hủy công đơn này + khấu trừ nhẹ trần 50k–100k (-5đ uy tín).",
    badgeClass: "bg-orange-100 text-orange-900 border-orange-300",
  },
  STUDENT_TAMPERING: {
    label: "Cố ý bóc rách tem VOID / Gian lận",
    shortNote: "Quỹ Bảo vệ đền Shop · Đóng băng ví, hủy thù lao & khóa KYC sinh viên (-40đ uy tín).",
    badgeClass: "bg-red-100 text-red-900 border-red-300",
  },
  RECEIVER_INVALID: {
    label: "Khiếu nại của Khách không hợp lệ",
    shortNote: "Từ chối bồi thường · Giải ngân đầy đủ tiền công cho Sinh viên.",
    badgeClass: "bg-slate-100 text-slate-800 border-slate-300",
  },
};

export const DAMAGE_PERCENT_STEPS = [0, 10, 20, 30, 50, 100] as const;

export interface DisputeCalculationInput {
  faultParty: FaultPartyKey;
  damagePercent: number;
  declaredValueVnd: number;
  protectionTier: string;
  merchantFeeVnd: number;
  rewardVnd: number;
  hasInvoiceProof: boolean;
}

export interface DisputeCalculationResult {
  coverageCapVnd: number;
  capReason: string;
  compensationAmountVnd: number;
  studentDeductionVnd: number;
  restoreStudentReward: boolean;
  cancelPendingReward: boolean;
  trustScoreDelta: number;
  freezeStudentKyc: boolean;
  resolvedStatus: "RESOLVED_INSURED" | "REJECTED";
  summaryText: string;
}

/**
 * Deterministic 4-Party Arbitration Fault Matrix Calculator
 * Guarantees fair Shop protection while strictly protecting Students from unfair ruinous penalties.
 */
export function calculateDisputeOutcome(
  input: DisputeCalculationInput
): DisputeCalculationResult {
  const pct = Math.max(0, Math.min(100, Math.round(input.damagePercent)));
  const isPlus = input.protectionTier === "PLUS";

  // Coverage cap: PLUS <= 2M with invoice; BASIC <= 500k; missing invoice on PLUS/high-value -> 4x shipping fee
  let coverageCapVnd = 0;
  let capReason = "";
  if (isPlus && input.hasInvoiceProof) {
    coverageCapVnd = Math.min(input.declaredValueVnd, PROTECTION_LIMITS.PLUS_COVERAGE_CAP_VND);
    capReason = `Gói Bảo vệ PLUS có hóa đơn chứng từ (Trần ${coverageCapVnd.toLocaleString("vi-VN")}đ)`;
  } else if (!isPlus && input.declaredValueVnd <= PROTECTION_LIMITS.BASIC_COVERAGE_CAP_VND) {
    coverageCapVnd = Math.min(input.declaredValueVnd, PROTECTION_LIMITS.BASIC_COVERAGE_CAP_VND);
    capReason = `Gói Bảo vệ Cơ bản BASIC (Trần ${coverageCapVnd.toLocaleString("vi-VN")}đ)`;
  } else {
    const fourTimesFee = Math.max(
      100_000,
      input.merchantFeeVnd * PROTECTION_LIMITS.NO_INVOICE_FEE_MULTIPLIER
    );
    coverageCapVnd = Math.min(
      input.declaredValueVnd,
      isPlus ? fourTimesFee : Math.min(PROTECTION_LIMITS.BASIC_COVERAGE_CAP_VND, fourTimesFee)
    );
    capReason = `Thiếu hóa đơn chứng từ / Vượt trần gói BASIC → Áp mức 4× cước vận chuyển (${coverageCapVnd.toLocaleString("vi-VN")}đ)`;
  }

  const rawComp = Math.round(((coverageCapVnd * pct) / 100) / 1000) * 1000;

  if (input.faultParty === "MERCHANT_PACKAGING") {
    return {
      coverageCapVnd,
      capReason,
      compensationAmountVnd: 0,
      studentDeductionVnd: 0,
      restoreStudentReward: true,
      cancelPendingReward: false,
      trustScoreDelta: 0,
      freezeStudentKyc: false,
      resolvedStatus: "REJECTED",
      summaryText:
        "Phán quyết: Vỏ hộp và tem VOID nguyên vẹn cả 4 mốc → Áp dụng nguyên tắc 'Nguyên đai, nguyên kiện' (Lỗi đóng gói phía Shop). Từ chối chi trả quỹ bảo vệ, hoàn nguyên 100% tiền công và bảo toàn điểm uy tín cho Sinh viên.",
    };
  }

  if (input.faultParty === "RECEIVER_INVALID") {
    return {
      coverageCapVnd,
      capReason,
      compensationAmountVnd: 0,
      studentDeductionVnd: 0,
      restoreStudentReward: true,
      cancelPendingReward: false,
      trustScoreDelta: 0,
      freezeStudentKyc: false,
      resolvedStatus: "REJECTED",
      summaryText:
        "Phán quyết: Bằng chứng 4 mốc ảnh không ghi nhận hư hại từ quá trình vận chuyển (Khiếu nại không hợp lệ). Giải ngân đầy đủ tiền công cho Sinh viên.",
    };
  }

  if (input.faultParty === "FORCE_MAJEURE" || input.faultParty === "LOCKER_FAULT") {
    const label =
      input.faultParty === "FORCE_MAJEURE"
        ? "bất khả kháng (thời tiết/sự cố khách quan)"
        : "lỗi kỹ thuật Smart Locker";
    return {
      coverageCapVnd,
      capReason,
      compensationAmountVnd: rawComp,
      studentDeductionVnd: 0,
      restoreStudentReward: true,
      cancelPendingReward: false,
      trustScoreDelta: 0,
      freezeStudentKyc: false,
      resolvedStatus: "RESOLVED_INSURED",
      summaryText: `Phán quyết: Xác định nguyên nhân ${label} (mức hư hại ${pct}%). Quỹ Bảo vệ UniWay bồi thường ${rawComp.toLocaleString("vi-VN")}đ vào Ví Shop (${capReason}). Miễn trừ 100% đền bù, hoàn nguyên thù lao & không trừ điểm Sinh viên.`,
    };
  }

  if (input.faultParty === "STUDENT_NEGLIGENCE") {
    const deductionCap = pct >= 50 ? 100_000 : pct >= 20 ? 50_000 : 0;
    const studentDeductionVnd = Math.min(deductionCap, rawComp);
    return {
      coverageCapVnd,
      capReason,
      compensationAmountVnd: rawComp,
      studentDeductionVnd,
      restoreStudentReward: false,
      cancelPendingReward: true,
      trustScoreDelta: -5,
      freezeStudentKyc: false,
      resolvedStatus: "RESOLVED_INSURED",
      summaryText: `Phán quyết: Sơ suất nhẹ không cố ý (hư hại ${pct}%). Quỹ Bảo vệ UniWay chi trả ${rawComp.toLocaleString("vi-VN")}đ vào Ví Shop. Sinh viên không nhận thù lao đơn này, khấu trừ tối đa theo trần bảo vệ ${studentDeductionVnd.toLocaleString("vi-VN")}đ và -5 điểm uy tín.`,
    };
  }

  // STUDENT_TAMPERING
  const studentDeductionVnd = Math.min(100_000, rawComp);
  return {
    coverageCapVnd,
    capReason,
    compensationAmountVnd: rawComp,
    studentDeductionVnd,
    restoreStudentReward: false,
    cancelPendingReward: true,
    trustScoreDelta: -40,
    freezeStudentKyc: true,
    resolvedStatus: "RESOLVED_INSURED",
    summaryText: `Phán quyết: Phát hiện dấu hiệu cố ý bóc rách tem VOID (hư hại ${pct}%). Quỹ Bảo vệ chi trả ${rawComp.toLocaleString("vi-VN")}đ cho Shop; đóng băng thù lao, trừ ${studentDeductionVnd.toLocaleString("vi-VN")}đ, giảm 40 điểm uy tín và tạm khóa KYC tài khoản Sinh viên.`,
  };
}
