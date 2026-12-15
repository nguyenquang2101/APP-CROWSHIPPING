import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hanoiDay, incomeKind, incomeRange, incomeTypes } from "@/lib/student-income";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const { user, error } = await requireRole(["STUDENT"]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const period = params.get("period") ?? "week";
  const date = params.get("date") ?? hanoiDay(new Date());
  if (!["day", "week", "month"].includes(period) || !/^20\d\d-\d\d-\d\d$/.test(date)) {
    return NextResponse.json({ error: "Kỳ thu nhập không hợp lệ." }, { status: 400 });
  }
  let range;
  try {
    range = incomeRange(date, period === "day" || period === "week" ? period : "month");
  } catch {
    return NextResponse.json({ error: "Ngày không hợp lệ." }, { status: 400 });
  }
  try {
    const rows = await prisma.walletTransaction.findMany({
      where: {
        userId: user.id,
        createdAt: { gte: range.from, lt: range.until },
        status: "COMPLETED",
        type: { in: incomeTypes },
        amountVnd: { gt: 0 },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        amountVnd: true,
        type: true,
        description: true,
        createdAt: true,
        order: { select: { trackingCode: true } },
      },
    });
    return NextResponse.json(
      {
        entries: rows.map(({ order, type, ...row }) => ({
          ...row,
          kind: incomeKind(type, row.description),
          code: order?.trackingCode ?? null,
        })),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "Chưa tải được thu nhập. Hãy thử lại." }, { status: 503 });
  }
}
