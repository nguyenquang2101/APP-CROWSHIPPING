import { deliveryMailbox } from "@/lib/delivery-mailbox";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { HttpError } from "@/lib/http-error";
import { checkUploadRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  activeChatStatuses,
  deliveryMessageError,
  fromRecipient,
  fromStudent,
} from "@/lib/delivery-chat";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const send = z.object({
  thread: z.string().length(64),
  requestId: z.string().uuid(),
  content: z.string().trim().min(1).max(500),
});
const read = z.object({ ids: z.array(z.string().max(120)).min(1).max(60) });
const fields = { id: true, type: true, message: true, createdAt: true, isRead: true } as const;

function present(m: {
  id: string;
  type: string;
  message: string;
  createdAt: Date;
  isRead: boolean;
}) {
  return {
    id: m.id,
    senderRole: m.type === fromRecipient ? "RECIPIENT" : "STUDENT",
    content: m.message,
    createdAt: m.createdAt,
    isRead: m.isRead,
  };
}

// The recipient has an order token, not a User row. The assigned student's
// notification mailbox stores both directions, isolated from internal OrderMessage history.
async function handle(request: Request, { params }: { params: { id: string } }) {
  try {
    const token = request.headers.get("X-Recipient-Token");
    const recipient = token !== null;
    let studentId: string | undefined;
    if (!recipient) {
      const { user, error } = await requireRole(["STUDENT"]);
      if (error) return error;
      studentId = user.id;
    } else if (!token || token.length > 256) {
      throw new HttpError(403, "Liên kết nhận hàng không hợp lệ.");
    }
    const body = request.method === "GET" ? null : await request.json().catch(() => null);
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: params.id },
        select: {
          id: true,
          trackingCode: true,
          status: true,
          matchedAt: true,
          isRelay: true,
          studentId: true,
          recipientPickupToken: true,
          privacyScrubbedAt: true,
          legs: {
            where: { status: { in: activeChatStatuses }, studentId: { not: null } },
            orderBy: { legNumber: "desc" },
            take: 1,
            select: { id: true, studentId: true, matchedAt: true, legNumber: true, status: true },
          },
        },
      });
      if (!order || (recipient && token !== order.recipientPickupToken))
        throw new HttpError(403, "Hãy mở đúng liên kết nhận hàng đã xác minh.");
      const mailbox = deliveryMailbox(order);
      if (!mailbox)
        throw new HttpError(409, "Cuộc trò chuyện chỉ mở khi sinh viên đang phụ trách đơn.");
      const { courier, thread, scope } = mailbox;
      if (!recipient && courier !== studentId)
        throw new HttpError(403, "Bạn không phụ trách chặng này.");
      if (request.method === "GET") {
        const rows = await tx.notification.findMany({
          where: { ...scope, type: { in: [fromRecipient, fromStudent] } },
          select: fields,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 60,
        });
        return { thread, messages: rows.reverse().map(present) };
      }
      if (request.method === "PATCH") {
        const seen = read.safeParse(body);
        if (!seen.success) throw new HttpError(400, "Không thể đánh dấu đã đọc.");
        await tx.notification.updateMany({
          where: {
            ...scope,
            type: recipient ? fromStudent : fromRecipient,
            isRead: false,
            AND: { id: { in: seen.data.ids } },
          },
          data: { isRead: true },
        });
        return { ok: true };
      }
      const limit = checkUploadRateLimit(
        "delivery-chat:" + order.id,
        studentId ?? getClientIp(request),
        60,
      );
      if (!limit.allowed) throw new HttpError(429, "Bạn gửi tin quá nhanh. Vui lòng thử lại sau.");
      const parsed = send.safeParse(body);
      if (!parsed.success) throw new HttpError(400, "Tin nhắn không hợp lệ.");
      if (parsed.data.thread !== thread)
        throw new HttpError(409, "Đơn đã đổi người giao. Vui lòng mở lại cuộc trò chuyện.");
      const { content, requestId } = parsed.data;
      const issue = deliveryMessageError(content);
      if (issue || content.includes(order.recipientPickupToken))
        throw new HttpError(400, issue || "Hãy bỏ mã nhận hàng trước khi gửi.");
      const type = recipient ? fromRecipient : fromStudent;
      const id = thread + "-" + type + "-" + requestId;
      const message = await tx.notification.upsert({
        where: { id },
        update: {},
        select: fields,
        create: {
          id,
          type,
          userId: courier,
          orderId: order.id,
          isRead: false,
          title: (recipient ? "Người nhận" : "Sinh viên") + " · " + order.trackingCode,
          message: content,
        },
      });
      return { message: present(message) };
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof HttpError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Chưa kết nối được hộp thư. Hãy thử lại." }, { status: 503 });
  }
}

export { handle as GET, handle as POST, handle as PATCH };
