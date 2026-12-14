import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { AdminTaskDecisionSchema, decideAiApprovalTask } from "@/lib/ai/admin-agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: { taskId: string } }) {
  const { user, error } = await requireRole(["ADMIN"]);
  if (error) return error;

  try {
    const body = await request.json().catch(() => null);
    const parsed = AdminTaskDecisionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Quyết định xử lý không hợp lệ." },
        { status: 400 },
      );
    }

    const result = await decideAiApprovalTask(params.taskId, user.id, parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/ai/admin/tasks/[taskId]/decide error:", err);
    return NextResponse.json(
      { error: "Không thể thực thi quyết định cho phiếu đề xuất AI." },
      { status: 500 },
    );
  }
}
