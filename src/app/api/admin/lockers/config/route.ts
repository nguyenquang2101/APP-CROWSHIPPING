export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";

const configSchema = z.object({
  provider: z
    .enum(["VIETTEL_SMARTBOX", "VNPOST_POSTSMART", "SANTAPOCKET", "UNIWAY_PUDO"])
    .optional(),
  lockerId: z.string().min(1).optional(),
  slotFeeVnd: z.number().int().min(0).max(20000).optional(),
  integrationMode: z.enum(["PARTNER_API", "PASSTHROUGH_BYOL", "PUDO_COUNTER"]).optional(),
  providerInstructions: z.string().trim().min(5).max(400).optional(),
});

export async function PATCH(request: Request) {
  const { error } = await requireRole(["ADMIN"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = configSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Cấu hình đối tác tủ không hợp lệ" },
        { status: 400 }
      );
    }

    const { provider, lockerId, slotFeeVnd, integrationMode, providerInstructions } = parsed.data;
    if (!provider && !lockerId) {
      return NextResponse.json(
        { error: "Cần chỉ định hãng tủ (provider) hoặc mã trạm (lockerId)." },
        { status: 400 }
      );
    }

    const updateData: {
      slotFeeVnd?: number;
      integrationMode?: string;
      providerInstructions?: string;
    } = {};
    if (typeof slotFeeVnd === "number") updateData.slotFeeVnd = slotFeeVnd;
    if (integrationMode) updateData.integrationMode = integrationMode;
    if (providerInstructions) updateData.providerInstructions = providerInstructions;

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: "Không có trường nào thay đổi." }, { status: 400 });
    }

    const result = await prisma.smartLocker.updateMany({
      where: lockerId ? { id: lockerId } : { provider },
      data: updateData,
    });

    return NextResponse.json({
      ok: true,
      updatedCount: result.count,
      message: `Đã cập nhật cấu hình cho ${result.count} điểm giao nhận (${provider ?? lockerId})!`,
    });
  } catch (err) {
    console.error("PATCH /api/admin/lockers/config error:", err);
    return NextResponse.json(
      { error: "Lỗi cập nhật cấu hình đối tác tủ khóa" },
      { status: 500 }
    );
  }
}
