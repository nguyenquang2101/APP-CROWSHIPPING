export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";

const availabilitySchema = z.object({
  isAvailable: z.boolean(),
});

export async function PATCH(request: Request) {
  try {
    const { user, error } = await requireRole(["STUDENT"]);
    if (error) return error;

    const body = await request.json().catch(() => null);
    const parsed = availabilitySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
    }

    if (
      parsed.data.isAvailable &&
      (!user.studentIdVerified || user.verificationStatus !== "VERIFIED")
    ) {
      return NextResponse.json(
        {
          error:
            "Tài khoản Sinh viên chưa hoàn tất xác thực thẻ sinh viên (hoặc đã bị tạm khóa) — chưa thể bật chế độ nhận đơn.",
        },
        { status: 403 }
      );
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { isAvailable: parsed.data.isAvailable },
      select: { id: true, isAvailable: true },
    });

    return NextResponse.json({
      user: updated,
      message: updated.isAvailable
        ? "Đã bật nhận đơn tiện chuyến theo hành trình đi học"
        : "Đã tạm tắt nhận đơn (Không bị trừ điểm hay phạt)",
    });
  } catch (error) {
    console.error("PATCH /api/student/availability error:", error);
    return NextResponse.json({ error: "Lỗi cập nhật trạng thái" }, { status: 500 });
  }
}
