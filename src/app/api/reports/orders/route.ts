import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  const { user, error } = await requireRole(["MERCHANT", "ADMIN"]);
  if (error) return error;
  try {
    const station = { select: { name: true, code: true } };
    const orders = await prisma.order.findMany({
      where: user.role === "ADMIN" ? {} : { merchantId: user.id },
      select: {
        trackingCode: true,
        createdAt: true,
        recipientName: true,
        sealCode: true,
        status: true,
        weightKg: true,
        pickupLocker: station,
        dropoffLocker: station,
        recommendedLine: true,
        rewardVnd: true,
        merchantFeeVnd: true,
        itemTitle: true,
      },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ orders }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Chưa tải được danh sách đơn." }, { status: 503 });
  }
}
