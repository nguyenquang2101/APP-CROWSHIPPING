export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { sendNotification } from "@/lib/notify";

const actionSchema = z.object({
  decision: z.enum(["COMPLETED", "REJECTED"]),
});

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const { error } = await requireRole(["ADMIN"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Quyết định không hợp lệ" }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      // Optimistic Concurrency Control: only transition PENDING -> COMPLETED/REJECTED once
      const claimed = await tx.walletTransaction.updateMany({
        where: {
          id: params.id,
          type: "WITHDRAWAL_REQUEST",
          status: "PENDING",
        },
        data: {
          status: parsed.data.decision,
        },
      });

      if (claimed.count === 0) {
        const exists = await tx.walletTransaction.findUnique({
          where: { id: params.id },
          select: { id: true, type: true },
        });
        if (!exists || exists.type !== "WITHDRAWAL_REQUEST") {
          throw new HttpError(404, "Không tìm thấy yêu cầu rút tiền.");
        }
        throw new HttpError(
          409,
          "Yêu cầu rút tiền này vừa được quản trị viên khác xử lý trước đó."
        );
      }

      const txRecord = await tx.walletTransaction.findUniqueOrThrow({
        where: { id: params.id },
        include: { user: { select: { fullName: true } } },
      });

      // Refund wallet atomically ONLY inside the winning transaction when rejected
      if (parsed.data.decision === "REJECTED") {
        await tx.user.update({
          where: { id: txRecord.userId },
          data: { walletBalance: { increment: Math.abs(txRecord.amountVnd) } },
        });
      }

      return txRecord;
    });

    const absAmt = Math.abs(result.amountVnd).toLocaleString("vi-VN");
    await sendNotification({
      userId: result.userId,
      type: "WITHDRAWAL_DECISION",
      title:
        parsed.data.decision === "COMPLETED"
          ? `Đã chuyển khoản rút tiền ${absAmt}đ`
          : `Yêu cầu rút tiền ${absAmt}đ bị từ chối`,
      message:
        parsed.data.decision === "COMPLETED"
          ? `Admin UniWay đã xác nhận chuyển khoản ${absAmt}đ tới ${result.bankInfo || "tài khoản của bạn"}. Vui lòng kiểm tra biến động số dư.`
          : `Yêu cầu rút ${absAmt}đ chưa được duyệt và toàn bộ số dư đã được hoàn lại vào Ví Sinh viên UniWay của bạn.`,
    });

    return NextResponse.json({
      transaction: result,
      message:
        parsed.data.decision === "COMPLETED"
          ? `Đã xác nhận chuyển khoản ${absAmt}đ cho sinh viên ${result.user.fullName}!`
          : `Đã từ chối yêu cầu rút ${absAmt}đ và hoàn lại số dư vào Ví của ${result.user.fullName}.`,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("PATCH /api/admin/withdrawals/[id] error:", err);
    return NextResponse.json({ error: "Lỗi xử lý yêu cầu rút tiền" }, { status: 500 });
  }
}
