export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { fromRecipient, fromStudent } from "@/lib/delivery-chat";

export const dynamic = "force-dynamic";

export async function GET() {
  const { user, error } = await requireRole(["STUDENT", "MERCHANT", "ADMIN", "PUDO_PARTNER"]);
  if (error) return error;

  try {
    if (user.role === "MERCHANT" || user.role === "ADMIN") {
      const cutoff = new Date(Date.now() - 24 * 3600000);
      const overdue = await prisma.order.findMany({
        where: {
          ...(user.role === "MERCHANT" ? { merchantId: user.id } : {}),
          status: "DROPPED_OFF_DEST",
          OR: [
            { depositedAtDestAt: { lte: cutoff } },
            { depositedAtDestAt: null, droppedOffAt: { lte: cutoff } },
          ],
          notifications: { none: { userId: user.id, type: "OVERDUE" } },
        },
        select: { id: true, trackingCode: true, dropoffLocker: { select: { shortName: true } } },
        take: 25,
      });
      if (overdue.length > 0) {
        await prisma.notification.createMany({
          skipDuplicates: true,
          data: overdue.map((order) => ({
            id: "overdue:" + user.id + ":" + order.id,
            userId: user.id,
            orderId: order.id,
            type: "OVERDUE",
            title: "Quá 24 giờ · " + order.trackingCode,
            message:
              "Khách chưa lấy hàng ở " +
              order.dropoffLocker.shortName +
              ". Hãy nhắc khách đến nhận.",
          })),
        });
      }
    }
    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: user.id, type: { not: fromStudent } },
        orderBy: { createdAt: "desc" },
        include: { order: { select: { trackingCode: true } } },
        take: 25,
      }),
      prisma.notification.count({
        where: { userId: user.id, type: { not: fromStudent }, isRead: false },
      }),
    ]);

    return NextResponse.json({
      notifications: notifications.map((n) =>
        n.type === fromRecipient ? { ...n, message: "Mở cuộc trò chuyện trong chuyến giao." } : n,
      ),
      unreadCount,
    });
  } catch {
    return NextResponse.json({ error: "Chưa tải được thông báo." }, { status: 503 });
  }
}

const patchSchema = z.object({
  id: z.string().min(1).optional(),
  markAll: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  const { user, error } = await requireRole(["STUDENT", "MERCHANT", "ADMIN", "PUDO_PARTNER"]);
  if (error) return error;

  const body = await request.json().catch(() => ({}));
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  try {
    if (parsed.data.markAll) {
      // Preserve unread delivery-chat messages (fromRecipient) so opening bell "mark all" never clears chat badges
      await prisma.notification.updateMany({
        where: { userId: user.id, type: { notIn: [fromStudent, fromRecipient] }, isRead: false },
        data: { isRead: true },
      });
    } else if (parsed.data.id) {
      await prisma.notification.updateMany({
        where: { id: parsed.data.id, userId: user.id, type: { not: fromStudent } },
        data: { isRead: true },
      });
    }

    const unreadCount = await prisma.notification.count({
      where: { userId: user.id, type: { not: fromStudent }, isRead: false },
    });

    return NextResponse.json({ ok: true, unreadCount });
  } catch {
    return NextResponse.json({ error: "Chưa lưu được thay đổi." }, { status: 503 });
  }
}
