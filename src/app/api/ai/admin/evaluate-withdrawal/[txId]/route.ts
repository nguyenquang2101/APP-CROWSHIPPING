import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { HttpError } from "@/lib/http-error";
import { evaluateWithdrawalWithAi } from "@/lib/ai/admin-agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: { txId: string } }) {
  const { user, error } = await requireRole(["ADMIN"]);
  if (error) return error;

  try {
    const result = await evaluateWithdrawalWithAi(params.txId, user.id);
    return NextResponse.json({
      ...result,
      message:
        "AI đã đối soát rủi ro lệnh rút tiền và tạm dừng tại Hộp chờ Admin duyệt 1 chạm (không tự chuyển tiền).",
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/ai/admin/evaluate-withdrawal error:", err);
    return NextResponse.json(
      { error: "Không thể đối soát lệnh rút tiền bằng AI." },
      { status: 500 },
    );
  }
}
