export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";

const preferencesSchema = z.object({
  autoSuggestBundling: z.boolean().optional(),
  manualAcceptMode: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  const { user, error } = await requireRole(["STUDENT"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = preferencesSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu tùy chọn không hợp lệ" }, { status: 400 });
    }

    const data: { autoSuggestBundling?: boolean; manualAcceptMode?: boolean } = {};
    if (typeof parsed.data.autoSuggestBundling === "boolean") {
      data.autoSuggestBundling = parsed.data.autoSuggestBundling;
    }
    if (typeof parsed.data.manualAcceptMode === "boolean") {
      data.manualAcceptMode = parsed.data.manualAcceptMode;
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data,
      select: {
        id: true,
        autoSuggestBundling: true,
        manualAcceptMode: true,
      },
    });

    return NextResponse.json({
      user: updated,
      message: "Đã cập nhật tùy chọn nhận & ghép đơn (Tự do tuyệt đối, 0 phạt khi tắt/bật).",
    });
  } catch (err) {
    console.error("PATCH /api/student/preferences error:", err);
    return NextResponse.json({ error: "Không thể cập nhật tùy chọn" }, { status: 500 });
  }
}
