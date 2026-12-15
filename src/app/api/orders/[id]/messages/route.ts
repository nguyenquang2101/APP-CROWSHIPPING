export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { isOrderPrivacyScrubbed, scrubMessageContent } from "@/lib/global-playbook";
import { internalOrderMessageError } from "@/lib/delivery-chat";
import { checkUploadRateLimit, getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const msgSchema = z.object({
  content: z.string().trim().min(1, "Vui lòng nhập nội dung").max(500),
});

async function authorizeOrderChat(orderId: string, userId: string, role: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      buyerConfirmedAt: true,
      claimDeadlineAt: true,
      privacyScrubbedAt: true,
      merchantId: true,
      studentId: true,
      legs: { select: { studentId: true } },
    },
  });
  if (!order) return { status: 404 as const, error: "Không tìm thấy đơn hàng", privacyScrubbed: false };
  const isLegStudent = order.legs.some((l) => l.studentId === userId);
  if (
    role !== "ADMIN" &&
    order.merchantId !== userId &&
    order.studentId !== userId &&
    !isLegStudent
  ) {
    return {
      status: 403 as const,
      error: "Bạn không có quyền truy cập hộp thoại của đơn hàng này",
      privacyScrubbed: false,
    };
  }
  return {
    status: 200 as const,
    error: null,
    orderStatus: order.status,
    privacyScrubbed: isOrderPrivacyScrubbed(order) || order.status === "CANCELLED",
  };
}

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const { user, error } = await requireRole(["STUDENT", "MERCHANT", "ADMIN"]);
  if (error) return error;

  const access = await authorizeOrderChat(params.id, user.id, user.role);
  if (access.error) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const rawMessages = await prisma.orderMessage.findMany({
    where: { orderId: params.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 60,
  });

  const messages = rawMessages.reverse().map((m) => ({
    ...m,
    content: scrubMessageContent(m.content, access.privacyScrubbed),
  }));

  return NextResponse.json({
    messages,
    privacyScrubbed: access.privacyScrubbed,
  });
}

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const { user, error } = await requireRole(["STUDENT", "MERCHANT", "ADMIN"]);
  if (error) return error;

  const access = await authorizeOrderChat(params.id, user.id, user.role);
  if (access.error) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }
  if (access.privacyScrubbed && user.role !== "ADMIN") {
    return NextResponse.json(
      {
        error:
          access.orderStatus === "CANCELLED"
            ? "Đơn hàng đã hủy — hộp thoại trao đổi đã đóng."
            : "Đơn hàng đã hoàn tất & đóng vòng — hộp thoại đã tự động ẩn thông tin liên hệ để bảo vệ quyền riêng tư.",
      },
      { status: 403 }
    );
  }

  const clientIp = getClientIp(request);
  const rl = checkUploadRateLimit(`order-msg:${user.id}`, clientIp, 30);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Bạn gửi tin nhắn quá nhanh. Vui lòng đợi ít giây rồi thử lại." },
      { status: 429 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = msgSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Nội dung tin nhắn không hợp lệ" }, { status: 400 });
    }

    const guardrailError = internalOrderMessageError(parsed.data.content, user.role);
    if (guardrailError) {
      return NextResponse.json({ error: guardrailError }, { status: 400 });
    }

    const message = await prisma.orderMessage.create({
      data: {
        orderId: params.id,
        senderId: user.id,
        senderRole: user.role,
        content: parsed.data.content,
      },
    });

    return NextResponse.json({ message }, { status: 201 });
  } catch (err) {
    console.error("POST /api/orders/[id]/messages error:", err);
    return NextResponse.json({ error: "Không thể gửi tin nhắn ẩn danh" }, { status: 500 });
  }
}
