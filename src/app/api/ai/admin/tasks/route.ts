import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { GEMINI_FAST_MODEL, GEMINI_REASONING_MODEL, isGeminiConfigured } from "@/lib/ai/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { error } = await requireRole(["ADMIN"]);
  if (error) return error;

  try {
    const [tasks, auditLogs, autoApprovedCount, pendingCount, decidedCount, totalAuditCount] =
      await Promise.all([
        prisma.aiApprovalTask.findMany({
          orderBy: [{ createdAt: "desc" }],
          take: 50,
        }),
        prisma.aiAuditLog.findMany({
          orderBy: [{ createdAt: "desc" }],
          take: 30,
        }),
        prisma.aiApprovalTask.count({ where: { status: "AUTO_APPROVED" } }),
        prisma.aiApprovalTask.count({ where: { status: "PENDING_ADMIN" } }),
        prisma.aiApprovalTask.count({
          where: { status: { in: ["APPROVED", "EDITED_APPROVED", "REJECTED"] } },
        }),
        prisma.aiAuditLog.count(),
      ]);

    const parsedTasks = tasks.map((t) => {
      let proposedAction: Record<string, unknown> = {};
      let evidenceSummary: Record<string, unknown> | null = null;
      try {
        proposedAction = JSON.parse(t.proposedActionJson);
      } catch {
        proposedAction = {};
      }
      if (t.evidenceSummaryJson) {
        try {
          evidenceSummary = JSON.parse(t.evidenceSummaryJson);
        } catch {
          evidenceSummary = null;
        }
      }
      return {
        ...t,
        proposedAction,
        evidenceSummary,
      };
    });

    return NextResponse.json({
      geminiConfigured: isGeminiConfigured(),
      models: {
        fast: GEMINI_FAST_MODEL,
        reasoning: GEMINI_REASONING_MODEL,
      },
      stats: {
        autoApprovedCount,
        pendingCount,
        decidedCount,
        totalAuditCount,
      },
      tasks: parsedTasks,
      auditLogs,
    });
  } catch (err) {
    console.error("GET /api/ai/admin/tasks error:", err);
    return NextResponse.json({ error: "Không thể tải danh sách đề xuất AI." }, { status: 500 });
  }
}
