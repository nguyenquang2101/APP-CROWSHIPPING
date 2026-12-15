export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";

const shiftSchema = z.object({
  lineCode: z.enum(["2A", "3", "BUS"]).nullable(),
  durationMin: z.number().int().min(30).max(240).optional().default(120),
});

const LINE_NAMES: Record<"2A" | "3" | "BUS", string> = {
  "2A": "Metro 2A (Cát Linh – Hà Đông)",
  "3": "Metro 3 (Nhổn – Cầu Giấy)",
  BUS: "Xe buýt các cụm Đại học Hà Nội",
};

export async function POST(request: Request) {
  const { user, error } = await requireRole(["STUDENT"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = shiftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Vui lòng chọn tuyến hợp lệ (Metro 2A, Metro 3, Xe buýt hoặc Kết thúc ca)." },
        { status: 400 }
      );
    }

    const { lineCode, durationMin } = parsed.data;
    if (lineCode && (!user.studentIdVerified || user.verificationStatus !== "VERIFIED")) {
      return NextResponse.json(
        {
          error:
            "Tài khoản Sinh viên cần hoàn tất xác thực thẻ sinh viên trước khi bật Ca đi học ưu tiên.",
        },
        { status: 403 }
      );
    }
    const now = new Date();
    const endsAt = lineCode ? new Date(now.getTime() + durationMin * 60 * 1000) : null;

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        activeShiftLine: lineCode,
        activeShiftStartedAt: lineCode ? now : null,
        activeShiftEndsAt: endsAt,
        ...(lineCode ? { isAvailable: true } : {}),
      },
      select: {
        id: true,
        isAvailable: true,
        activeShiftLine: true,
        activeShiftStartedAt: true,
        activeShiftEndsAt: true,
      },
    });

    return NextResponse.json({
      shift: updated,
      message: lineCode
        ? `Đã vào Ca đi học ưu tiên trên ${LINE_NAMES[lineCode]}! Hệ thống đang ưu tiên đẩy đơn trùng tuyến & đơn nhiều điểm dọc tuyến trước 10 phút.`
        : "Đã kết thúc Ca đi học ưu tiên (Không áp chỉ tiêu, 0 điểm phạt).",
    });
  } catch (err) {
    console.error("POST /api/student/shift error:", err);
    return NextResponse.json({ error: "Không thể cập nhật Ca đi học ưu tiên" }, { status: 500 });
  }
}
