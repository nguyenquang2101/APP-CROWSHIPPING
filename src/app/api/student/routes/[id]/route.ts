export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";

const patchSchema = z.object({
  isActive: z.boolean(),
});

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const { user, error } = await requireRole(["STUDENT"]);
    if (error) return error;

    const existing = await prisma.studentRoute.findUnique({ where: { id: params.id } });
    if (!existing || existing.userId !== user.id) {
      return NextResponse.json({ error: "Không tìm thấy hành trình" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
    }

    const route = await prisma.studentRoute.update({
      where: { id: params.id },
      data: { isActive: parsed.data.isActive },
      include: { originLocker: true, destLocker: true },
    });

    return NextResponse.json({ route });
  } catch (error) {
    console.error("PATCH /api/student/routes/[id] error:", error);
    return NextResponse.json({ error: "Lỗi cập nhật hành trình" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const { user, error } = await requireRole(["STUDENT"]);
    if (error) return error;

    const existing = await prisma.studentRoute.findUnique({ where: { id: params.id } });
    if (!existing || existing.userId !== user.id) {
      return NextResponse.json({ error: "Không tìm thấy hành trình" }, { status: 404 });
    }

    await prisma.studentRoute.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/student/routes/[id] error:", error);
    return NextResponse.json({ error: "Lỗi xóa hành trình" }, { status: 500 });
  }
}
