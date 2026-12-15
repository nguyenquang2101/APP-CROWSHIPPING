export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { VN_COLLABORATOR_TAX_RULES } from "@/lib/legal-compliance";

export const dynamic = "force-dynamic";

function csvEscape(val: string | number | null | undefined): string {
  const s = String(val ?? "");
  // Prevent CSV formula injection in Excel / Google Sheets
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Exports a transparent UTF-8 BOM CSV earnings & tax-compliance statement for the authenticated Student.
 * Complies with Vietnam Circular 111/2013/TT-BTC transparency for independent student collaborators.
 */
export async function GET() {
  const { user, error } = await requireRole(["STUDENT"]);
  if (error) return error;

  const txs = await prisma.walletTransaction.findMany({
    where: { userId: user.id },
    include: {
      order: { select: { trackingCode: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  const headers = [
    "Ma_Giao_Dich",
    "Thoi_Gian_VN",
    "Ma_Van_Don",
    "Loai_Giao_Dich",
    "Trang_Thai",
    "So_Tien_VND",
    "Khau_Tru_Thue_Tai_Nguon_VND",
    "Ghi_Chu_Doi_Soat",
  ];

  const rows = txs.map((tx) => {
    const vnTime = new Date(tx.createdAt).toLocaleString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });

    const isLargeWithdrawal =
      tx.type === "WITHDRAWAL_REQUEST" &&
      Math.abs(tx.amountVnd) >= VN_COLLABORATOR_TAX_RULES.WITHHOLDING_THRESHOLD_VND;
    const taxNote = isLargeWithdrawal
      ? Math.round(Math.abs(tx.amountVnd) * VN_COLLABORATOR_TAX_RULES.PROVISIONAL_WITHHOLDING_RATE)
      : 0;

    return [
      csvEscape(tx.id),
      csvEscape(vnTime),
      csvEscape(tx.order?.trackingCode || ""),
      csvEscape(tx.type),
      csvEscape(tx.status),
      csvEscape(tx.amountVnd),
      csvEscape(taxNote),
      csvEscape(tx.description),
    ].join(",");
  });

  const csvBody = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
  const dateTag = new Date().toISOString().slice(0, 10);

  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="uniway-sao-ke-cong-tac-vien-${dateTag}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
