export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { MAX_SAVED_STUDENT_ROUTES } from "@/lib/global-playbook";

const createRouteSchema = z.object({
  label: z.string().min(3, "Vui lòng đặt tên cho hành trình"),
  mode: z.enum(["METRO", "BUS"]),
  lineCode: z.string().min(1, "Vui lòng chọn tuyến Metro hoặc tuyến Xe buýt"),
  originLockerId: z.string().min(1),
  destLockerId: z.string().min(1),
  daysOfWeek: z.string().min(2),
  scheduleSlot: z.string().min(3),
  isPeakHour: z.boolean().default(true),
});

export async function POST(request: Request) {
  try {
    const { user, error } = await requireRole(["STUDENT"]);
    if (error) return error;

    const body = await request.json().catch(() => null);
    const parsed = createRouteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Thông tin lộ trình không hợp lệ" },
        { status: 400 }
      );
    }

    if (parsed.data.originLockerId === parsed.data.destLockerId) {
      return NextResponse.json(
        { error: "Trạm xuất phát và trạm đích phải khác nhau" },
        { status: 400 }
      );
    }

    const existingCount = await prisma.studentRoute.count({
      where: { userId: user.id },
    });
    if (existingCount >= MAX_SAVED_STUDENT_ROUTES) {
      return NextResponse.json(
        {
          error: `Bạn đã lưu tối đa ${MAX_SAVED_STUDENT_ROUTES} hành trình đi học/đi làm quen thuộc. Hãy xóa bớt 1 hành trình cũ trước khi thêm mới.`,
        },
        { status: 400 }
      );
    }

    const route = await prisma.studentRoute.create({
      data: {
        userId: user.id,
        ...parsed.data,
        isActive: true,
      },
      include: { originLocker: true, destLocker: true },
    });

    return NextResponse.json({ route }, { status: 201 });
  } catch (error) {
    console.error("POST /api/student/routes error:", error);
    return NextResponse.json({ error: "Không thể lưu hành trình" }, { status: 500 });
  }
}
