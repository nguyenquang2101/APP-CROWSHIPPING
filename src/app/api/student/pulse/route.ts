import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { routeLabel } from "@/lib/eco";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const input = z.object({
  orderId: z.string().min(1),
  legId: z.string().nullish(),
  value: z.enum(["CLEAR", "BUSY", "CROWDED", "SPACE"]),
  end: z.enum(["pickup", "dropoff"]).default("pickup"),
});
const failed = () =>
  NextResponse.json({ error: "Chưa cập nhật được tình hình tuyến. Hãy thử lại." }, { status: 503 });
async function recent() {
  const rows = await prisma.transitPulse.findMany({
    where: { reportedAt: { gte: new Date(Date.now() - 45 * 60000) } },
    select: { scope: true, value: true, reportedAt: true },
    orderBy: { reportedAt: "desc" },
  });
  const latest = new Map<string, (typeof rows)[number] & { votes: number }>();
  for (const row of rows) {
    const found = latest.get(row.scope);
    if (found) found.votes++;
    else latest.set(row.scope, { ...row, votes: 1 });
  }
  return NextResponse.json({ signals: Array.from(latest.values()) });
}
export async function GET() {
  const { error } = await requireRole(["STUDENT"]);
  if (error) return error;
  try {
    return await recent();
  } catch {
    return failed();
  }
}
export async function POST(request: Request) {
  const { user, error } = await requireRole(["STUDENT"]);
  if (error) return error;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "Chọn lại tình trạng tuyến." }, { status: 400 });
  try {
    const { orderId, legId, value, end } = parsed.data;
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        isRelay: true,
        studentId: true,
        status: true,
        transitMode: true,
        recommendedLine: true,
        pickupLockerId: true,
        dropoffLockerId: true,
        legs: {
          select: {
            id: true,
            status: true,
            studentId: true,
            transitMode: true,
            recommendedLine: true,
            originLockerId: true,
            destLockerId: true,
          },
        },
      },
    });
    const leg = order?.legs.find((l) => l.id === legId);
    const journey = order?.isRelay ? leg : order;
    if (
      !order ||
      !journey ||
      !(
        (["OPEN", "DEPOSITED_ORIGIN"].includes(journey.status) && !journey.studentId) ||
        (journey.studentId === user.id &&
          ["MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"].includes(journey.status))
      )
    )
      return NextResponse.json({ error: "Đơn này không còn trên tuyến của bạn." }, { status: 403 });
    const lockerId =
      end === "pickup"
        ? (leg?.originLockerId ?? order.pickupLockerId)
        : (leg?.destLockerId ?? order.dropoffLockerId);
    const scope = value === "SPACE" ? "locker:" + lockerId : "line:" + routeLabel(journey);
    const userId = user.id;
    await prisma.transitPulse.upsert({
      where: { userId_scope: { userId, scope } },
      create: { userId, scope, value },
      update: { value, reportedAt: new Date() },
    });
    return await recent();
  } catch {
    return failed();
  }
}
