export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { notifyAdmins } from "@/lib/notify";
import { withIdempotency } from "@/lib/order-state-machine";

const withdrawSchema = z.object({
  amountVnd: z
    .number()
    .int()
    .min(50000, "Số tiền rút tối thiểu 50.000đ")
    .max(100_000_000, "Số tiền rút mỗi lần tối đa 100.000.000đ"),
  bankInfo: z.string().trim().min(6, "Vui lòng nhập Ngân hàng / MoMo và số tài khoản").max(160),
});

export async function POST(request: Request) {
  const { user, error } = await requireRole(["STUDENT"]);
  if (error) return error;

  // Hard server-side KYC gate (P0-08): unverified or rejected/banned students CANNOT withdraw
  if (!user.studentIdVerified || user.verificationStatus !== "VERIFIED") {
    return NextResponse.json(
      {
        error:
          "Tài khoản Sinh viên chưa được xác thực thẻ sinh viên hoặc đang bị tạm khóa KYC — tạm khóa rút tiền để bảo vệ tài khoản.",
      },
      { status: 403 }
    );
  }

  return withIdempotency(request, user.id, "POST:/api/student/wallet/withdraw", async () => {
    try {
      const body = await request.json().catch(() => null);
      const parsed = withdrawSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Thông tin rút tiền không hợp lệ" },
          { status: 400 }
        );
      }

      const txRecord = await prisma.$transaction(async (tx) => {
        // Prevent duplicate concurrent pending withdrawals
        const openPending = await tx.walletTransaction.findFirst({
          where: {
            userId: user.id,
            type: "WITHDRAWAL_REQUEST",
            status: "PENDING",
          },
          select: { id: true },
        });
        if (openPending) {
          throw new HttpError(
            409,
            "Bạn đang có 1 yêu cầu rút tiền chờ xử lý. Vui lòng chờ hoàn tất trước khi tạo lệnh mới."
          );
        }

        // Atomic balance guard prevents negative wallet balance under double-click / concurrent calls
        const debited = await tx.user.updateMany({
          where: {
            id: user.id,
            walletBalance: { gte: parsed.data.amountVnd },
          },
          data: {
            walletBalance: { decrement: parsed.data.amountVnd },
          },
        });

        if (debited.count === 0) {
          throw new HttpError(
            409,
            "Số dư ví không đủ hoặc yêu cầu rút tiền trước đó đang được xử lý."
          );
        }

        return tx.walletTransaction.create({
          data: {
            userId: user.id,
            type: "WITHDRAWAL_REQUEST",
            status: "PENDING",
            bankInfo: parsed.data.bankInfo,
            amountVnd: -parsed.data.amountVnd,
            description: `Yêu cầu rút tiền về ${parsed.data.bankInfo}`,
          },
        });
      });

      await notifyAdmins({
        type: "WITHDRAWAL_DECISION",
        title: `Yêu cầu rút tiền mới · ${parsed.data.amountVnd.toLocaleString("vi-VN")}đ`,
        message: `Sinh viên ${user.fullName} vừa gửi yêu cầu rút ${parsed.data.amountVnd.toLocaleString("vi-VN")}đ về ${parsed.data.bankInfo}.`,
      });

      return NextResponse.json(
        {
          transaction: txRecord,
          message: `Đã gửi yêu cầu rút ${parsed.data.amountVnd.toLocaleString("vi-VN")}đ! Đội ngũ vận hành UniWay sẽ chuyển khoản trong ngày.`,
        },
        { status: 201 }
      );
    } catch (err) {
      if (err instanceof HttpError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      console.error("POST /api/student/wallet/withdraw error:", err);
      return NextResponse.json({ error: "Lỗi gửi yêu cầu rút tiền" }, { status: 500 });
    }
  });
}
