import crypto from "crypto";
import type { Prisma } from "@prisma/client";

export const MAX_SAVED_STUDENT_ROUTES = 6;
export const EMERGENCY_RELEASE_STIPEND_VND = 5000;
export const REFERRAL_BONUS_VND = 15000;

export interface MerchantBranchPreset {
  id: string;
  name: string;
  lockerCode: string;
  managerName: string;
  managerPhone: string;
  address: string;
}

export const MERCHANT_DEMO_BRANCHES: MerchantBranchPreset[] = [
  {
    id: "branch-cau-giay",
    name: "Chi nhánh 1 — Nhà sách Cầu Giấy (Xuân Thủy)",
    lockerCode: "S8",
    managerName: "QL Kho Cầu Giấy (Trần Minh)",
    managerPhone: "0912880101",
    address: "18 Xuân Thủy, Cầu Giấy (cạnh Ga Cầu Giấy S8)",
  },
  {
    id: "branch-cat-linh",
    name: "Chi nhánh 2 — Nhà sách Đống Đa (Cát Linh)",
    lockerCode: "C01",
    managerName: "QL Kho Đống Đa (Lê Thu Trang)",
    managerPhone: "0912880202",
    address: "165 Hào Nam, Đống Đa (cạnh Ga Cát Linh C01)",
  },
  {
    id: "branch-ha-dong",
    name: "Chi nhánh 3 — Nhà sách Hà Đông (Nguyễn Trãi)",
    lockerCode: "C09",
    managerName: "QL Kho Hà Đông (Phạm Quốc Bảo)",
    managerPhone: "0912880303",
    address: "110 Quang Trung, Hà Đông (cạnh Ga Hà Đông C09)",
  },
  {
    id: "branch-bach-khoa",
    name: "Chi nhánh 4 — Nhà sách Bách – Kinh – Xây",
    lockerCode: "BUS_HUST",
    managerName: "QL Kho Bách Khoa (Nguyễn Hải Yến)",
    managerPhone: "0912880404",
    address: "Cổng Parabol ĐH Bách khoa, Hai Bà Trưng (Quầy PUDO)",
  },
  {
    id: "branch-nhon",
    name: "Chi nhánh 5 — Nhà sách Nhổn (ĐH Công nghiệp)",
    lockerCode: "S1",
    managerName: "QL Kho Nhổn (Đỗ Văn Khải)",
    managerPhone: "0912880505",
    address: "298 Cầu Diễn, Bắc Từ Liêm (cạnh Ga Nhổn S1)",
  },
];

export function generateReferralCode(fullName: string): string {
  const ascii = fullName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "D")
    .replace(/[^a-zA-Z\s]/g, "")
    .trim();
  const parts = ascii.split(/\s+/).filter(Boolean);
  const lastWord = (parts[parts.length - 1] || "SV").toUpperCase().slice(0, 5);
  const num = crypto.randomInt(10, 99);
  return `UNI-${lastWord}${num}`;
}

export function isOrderPrivacyScrubbed(order: {
  status: string;
  privacyScrubbedAt?: Date | string | null;
  buyerConfirmedAt?: Date | string | null;
  claimDeadlineAt?: Date | string | null;
}): boolean {
  if (order.status !== "COMPLETED") return false;
  if (order.privacyScrubbedAt || order.buyerConfirmedAt) return true;
  if (order.claimDeadlineAt) {
    const deadlineMs = new Date(order.claimDeadlineAt).getTime();
    if (!Number.isNaN(deadlineMs) && deadlineMs <= Date.now()) return true;
  }
  return false;
}

export function scrubContactForStudent(
  value: string | null | undefined,
  scrubbed: boolean
): string {
  if (!scrubbed) return value || "";
  return "Đã ẩn tự động (Bảo vệ quyền riêng tư)";
}

export function scrubMessageContent(content: string, scrubbed: boolean): string {
  if (!scrubbed) return content;
  // Redact any phone-like numbers or personal details once order is finalized
  const hasPhone = /(\+?84|0)\d[\d\s.-]{7,11}/.test(content);
  if (hasPhone) {
    return "[Nội dung có thông tin liên hệ đã được UniWay ẩn tự động sau khi hoàn tất đơn]";
  }
  return content;
}

/**
 * Shopopop-inspired Campus Peer Referral Bonus:
 * When a referred & student-ID-verified classmate completes their first delivery,
 * atomically credit +15.000đ to BOTH students exactly once.
 */
export async function maybeCreditMutualReferralBonus(
  tx: Prisma.TransactionClient,
  studentId: string,
  orderId: string,
  trackingCode: string
): Promise<{
  awarded: boolean;
  referrerId: string | null;
  studentName: string;
  bonusVnd: number;
}> {
  const student = await tx.user.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      fullName: true,
      studentIdVerified: true,
      referredById: true,
      referralRewarded: true,
      completedOrders: true,
    },
  });

  if (
    !student ||
    !student.studentIdVerified ||
    !student.referredById ||
    student.referralRewarded
  ) {
    return { awarded: false, referrerId: null, studentName: student?.fullName || "", bonusVnd: 0 };
  }

  // Atomic idempotent claim so concurrent completions can NEVER double-credit referral bonus
  const claimed = await tx.user.updateMany({
    where: {
      id: student.id,
      referralRewarded: false,
      studentIdVerified: true,
      referredById: student.referredById,
    },
    data: {
      referralRewarded: true,
      walletBalance: { increment: REFERRAL_BONUS_VND },
    },
  });

  if (claimed.count === 0) {
    return { awarded: false, referrerId: null, studentName: student.fullName, bonusVnd: 0 };
  }

  await tx.user.update({
    where: { id: student.referredById },
    data: {
      walletBalance: { increment: REFERRAL_BONUS_VND },
    },
  });

  await tx.walletTransaction.createMany({
    data: [
      {
        userId: student.id,
        orderId,
        type: "REFERRAL_BONUS",
        status: "COMPLETED",
        amountVnd: REFERRAL_BONUS_VND,
        description: `Thưởng hoàn thành đơn đầu tiên qua Mã giới thiệu bạn cùng trường (${trackingCode})`,
      },
      {
        userId: student.referredById,
        orderId,
        type: "REFERRAL_BONUS",
        status: "COMPLETED",
        amountVnd: REFERRAL_BONUS_VND,
        description: `Thưởng giới thiệu bạn ${student.fullName} hoàn thành đơn đầu tiên (${trackingCode})`,
      },
    ],
  });

  return {
    awarded: true,
    referrerId: student.referredById,
    studentName: student.fullName,
    bonusVnd: REFERRAL_BONUS_VND,
  };
}
