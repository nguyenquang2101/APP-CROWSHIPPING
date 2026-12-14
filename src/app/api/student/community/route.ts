import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { weekStart, routeLabel, type Ranking } from "@/lib/eco";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { user, error } = await requireRole(["STUDENT"]);
  if (error) return error;
  try {
    const start = weekStart();
    const [orders, students, friends] = await Promise.all([
      prisma.order.findMany({
        where: { status: { in: ["DROPPED_OFF_DEST", "COMPLETED"] } },
        select: {
          transitMode: true,
          recommendedLine: true,
          studentId: true,
          co2SavedKg: true,
          droppedOffAt: true,
          depositedAtDestAt: true,
          completedAt: true,
          incidentReports: { select: { id: true }, take: 1 },
          legs: {
            select: { studentId: true, status: true, transitMode: true, droppedOffAt: true },
          },
        },
      }),
      prisma.user.findMany({
        where: { role: "STUDENT", studentIdVerified: true, completedOrders: { gt: 0 } },
        select: { id: true, universityName: true, totalCo2Saved: true, completedOrders: true },
        orderBy: [{ completedOrders: "desc" }, { totalCo2Saved: "desc" }],
        take: 10,
      }),
      user.universityName
        ? prisma.user.count({
            where: {
              role: "STUDENT",
              referredById: user.id,
              universityName: user.universityName,
              createdAt: { gte: start },
            },
          })
        : 0,
    ]);
    const lines = new Map<string, Ranking>(
      ["Metro 2A", "Metro 3", "Xe buýt"].map((label) => [label, { label, orders: 0, kg: 0 }]),
    );
    let clean = 0,
      metro = 0;
    for (const order of orders) {
      const group = order.transitMode === "BUS" ? "Xe buýt" : routeLabel(order);
      const label = routeLabel(order);
      for (const key of Array.from(new Set([group, label]))) {
        const row = lines.get(key) ?? { label: key, orders: 0, kg: 0 };
        row.orders++;
        row.kg += order.co2SavedKg;
        lines.set(key, row);
      }
      const ownLegs = order.legs.filter(
        (l) =>
          l.studentId === user.id &&
          l.status === "COMPLETED" &&
          l.droppedOffAt &&
          l.droppedOffAt >= start,
      );
      const time = order.droppedOffAt ?? order.depositedAtDestAt ?? order.completedAt;
      const ownSingle = !order.legs.length && order.studentId === user.id && time && time >= start;
      if (ownSingle || ownLegs.length) {
        if (!order.incidentReports.length) clean++;
        if (
          ownSingle ? order.transitMode === "METRO" : ownLegs.some((l) => l.transitMode === "METRO")
        )
          metro++;
      }
    }
    const leaders = students.map((s) => {
      const school = s.universityName?.match(/\(([A-Z0-9]{2,8})\)/)?.[1] || "HN";
      const badge = (createHash("sha256").update(s.id).digest().readUInt32BE(0) % 9000) + 1000;
      return {
        label: "SV " + school + " #" + badge,
        orders: s.completedOrders,
        kg: s.totalCo2Saved,
      };
    });
    return NextResponse.json({
      start,
      clean,
      metro,
      friends,
      leaders,
      lines: Array.from(lines.values()).sort((a, b) => b.orders - a.orders || b.kg - a.kg),
    });
  } catch {
    return NextResponse.json({ error: "Chưa tải được bảng xanh." }, { status: 503 });
  }
}
