export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { calculateAge } from "@/lib/utils";
import { PARCEL_LIMITS } from "@/lib/hanoi-constants";
import { sendNotification } from "@/lib/notify";

const verifySchema = z.object({
  decision: z.enum(["VERIFIED", "REJECTED"]),
});

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const { error } = await requireRole(["ADMIN"]);
    if (error) return error;

    const body = await request.json().catch(() => null);
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Trạng thái duyệt không hợp lệ" }, { status: 400 });
    }

    const student = await prisma.user.findUnique({ where: { id: params.id } });
    if (!student || student.role !== "STUDENT") {
      return NextResponse.json({ error: "Không tìm thấy hồ sơ sinh viên" }, { status: 404 });
    }

    if (parsed.data.decision === "VERIFIED") {
      if (!student.dob) {
        return NextResponse.json(
          { error: "Không thể phê duyệt: Sinh viên chưa cung cấp ngày sinh để xác minh đủ 18 tuổi." },
          { status: 400 }
        );
      }
      const age = calculateAge(student.dob);
      if (age < PARCEL_LIMITS.MIN_STUDENT_AGE) {
        return NextResponse.json(
          { error: `Không thể phê duyệt: Sinh viên chưa đủ ${PARCEL_LIMITS.MIN_STUDENT_AGE} tuổi.` },
          { status: 400 }
        );
      }
    }

    const approved = parsed.data.decision === "VERIFIED";
    const updated = await prisma.user.update({
      where: { id: student.id },
      data: {
        verificationStatus: parsed.data.decision,
        studentIdVerified: approved,
        isAvailable: approved,
      },
      select: {
        id: true,
        fullName: true,
        verificationStatus: true,
        studentIdVerified: true,
      },
    });

    await sendNotification({
      userId: updated.id,
      type: "KYC_DECISION",
      title: approved
        ? "Hồ sơ Thẻ sinh viên đã được duyệt!"
        : "Hồ sơ Thẻ sinh viên chưa được duyệt",
      message: approved
        ? `Chúc mừng ${updated.fullName}! Admin UniWay đã xác thực thẻ sinh viên & độ tuổi ≥ 18 của bạn. Bạn đã có thể bật chế độ nhận đơn ngay.`
        : `Hồ sơ thẻ sinh viên của bạn tạm thời bị từ chối. Vui lòng kiểm tra lại ảnh thẻ rõ nét và ngày sinh hợp lệ rồi cập nhật lại.`,
    });

    return NextResponse.json({
      student: updated,
      message: approved
        ? `Đã phê duyệt thẻ sinh viên ${updated.fullName} — Đối tác có thể nhận đơn ngay!`
        : `Đã từ chối hồ sơ thẻ sinh viên ${updated.fullName}.`,
    });
  } catch (error) {
    console.error("PATCH /api/admin/students/[id]/verify error:", error);
    return NextResponse.json({ error: "Lỗi cập nhật xác thực sinh viên" }, { status: 500 });
  }
}
