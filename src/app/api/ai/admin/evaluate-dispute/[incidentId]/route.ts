import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { evaluateDisputeWithAi } from "@/lib/ai/admin-agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: { incidentId: string } }) {
  const { user, error } = await requireRole(["ADMIN"]);
  if (error) return error;

  try {
    const result = await evaluateDisputeWithAi(params.incidentId, user.id);
    return NextResponse.json({
      ...result,
      message:
        "AI đã phân tích chuỗi 4 mốc ảnh và tạo đề xuất phán quyết chờ Admin phê duyệt hoặc chỉnh sửa.",
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/ai/admin/evaluate-dispute error:", err);
    return NextResponse.json(
      { error: "Không thể phân tích hồ sơ tranh chấp bằng AI." },
      { status: 500 },
    );
  }
}
