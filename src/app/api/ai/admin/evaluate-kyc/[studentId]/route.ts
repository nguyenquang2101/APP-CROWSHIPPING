import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { evaluateStudentKycWithAi } from "@/lib/ai/admin-agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: { studentId: string } }) {
  const { user, error } = await requireRole(["ADMIN"]);
  if (error) return error;

  try {
    const result = await evaluateStudentKycWithAi(params.studentId, user.id);
    return NextResponse.json({
      ...result,
      message: result.autoApproved
        ? "AI Làn 1 đã tự động phê duyệt thẻ sinh viên (đạt đủ 4 rào chắn an toàn)."
        : "Đã chuyển hồ sơ vào Hộp chờ Admin duyệt 1 chạm (kèm lý do chi tiết).",
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/ai/admin/evaluate-kyc error:", err);
    return NextResponse.json(
      { error: "Không thể đánh giá hồ sơ thẻ sinh viên bằng AI." },
      { status: 500 },
    );
  }
}
