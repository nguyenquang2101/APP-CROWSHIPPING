"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/utils";
import {
  DAMAGE_PERCENT_STEPS,
  FAULT_PARTY_LABELS,
  type FaultPartyKey,
} from "@/lib/protection";
import type {
  AdminIncidentItem,
  AdminStudentItem,
  AdminWithdrawalItem,
} from "@/components/admin/types";
import {
  Bot,
  CheckCircle2,
  XCircle,
  Sparkles,
  Clock,
  ShieldCheck,
  Edit3,
  AlertTriangle,
  RefreshCw,
  UserCheck,
  Wallet,
  Scale,
  Loader2,
} from "lucide-react";

interface AiApprovalTaskItem {
  id: string;
  threadId: string;
  taskType: "KYC_REVIEW" | "WITHDRAWAL_REVIEW" | "DISPUTE_ARBITRATION";
  targetId: string;
  status:
    | "AUTO_APPROVED"
    | "PENDING_ADMIN"
    | "APPROVED"
    | "EDITED_APPROVED"
    | "REJECTED";
  confidence: number;
  aiSummary: string;
  proposedAction: Record<string, unknown>;
  evidenceSummary: Record<string, unknown> | null;
  decidedByAdminId: string | null;
  adminNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

interface AiAuditLogItem {
  id: string;
  feature: string;
  modelUsed: string;
  actorId: string | null;
  targetId: string | null;
  outcome: string;
  confidence: number | null;
  latencyMs: number;
  createdAt: string;
}

interface AiCenterResponse {
  geminiConfigured: boolean;
  models: { fast: string; reasoning: string };
  stats: {
    autoApprovedCount: number;
    pendingCount: number;
    decidedCount: number;
    totalAuditCount: number;
  };
  tasks: AiApprovalTaskItem[];
  auditLogs: AiAuditLogItem[];
}

interface AdminAiCenterTabProps {
  students: AdminStudentItem[];
  withdrawals: AdminWithdrawalItem[];
  incidents: AdminIncidentItem[];
  onRefreshOverview: () => Promise<void>;
  onToast: (msg: string) => void;
}

const TASK_TYPE_META: Record<
  AiApprovalTaskItem["taskType"],
  { label: string; laneLabel: string }
> = {
  KYC_REVIEW: {
    label: "Xác thực thẻ sinh viên",
    laneLabel: "Làn 1 → 2",
  },
  WITHDRAWAL_REVIEW: {
    label: "Đối soát lệnh rút tiền",
    laneLabel: "Làn 2 · Duyệt 1 chạm",
  },
  DISPUTE_ARBITRATION: {
    label: "Phân xử tranh chấp 4 mốc",
    laneLabel: "Làn 3 · Admin quyết định",
  },
};

const STATUS_BADGE: Record<
  AiApprovalTaskItem["status"],
  { label: string; cls: string }
> = {
  AUTO_APPROVED: {
    label: "Tự duyệt Làn 1",
    cls: "bg-brand-soft text-brand border-emerald-200",
  },
  PENDING_ADMIN: {
    label: "Chờ quản trị duyệt",
    cls: "bg-[#FEF9E7] text-[#B45309] border-amber-200",
  },
  APPROVED: {
    label: "Đã phê duyệt",
    cls: "bg-brand-soft text-brand border-emerald-200",
  },
  EDITED_APPROVED: {
    label: "Đã chỉnh sửa & duyệt",
    cls: "bg-[var(--uw-metro3-bg)] text-metro3 border-blue-200",
  },
  REJECTED: {
    label: "Đã từ chối",
    cls: "bg-[#FEF2F2] text-[#B91C1C] border-red-200",
  },
};

const FEATURE_LABELS: Record<string, string> = {
  CHAT_TO_ORDER: "Tạo đơn từ tin nhắn",
  POD_VISION: "Kiểm định ảnh 4 mốc",
  SUPPORT_COPILOT: "Trợ lý hỏi đáp",
  ADMIN_AUTOMATION: "Trung tâm duyệt AI",
};

export function AdminAiCenterTab({
  students,
  withdrawals,
  incidents,
  onRefreshOverview,
  onToast,
}: AdminAiCenterTabProps) {
  const [aiData, setAiData] = useState<AiCenterResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editFaultParty, setEditFaultParty] =
    useState<FaultPartyKey>("FORCE_MAJEURE");
  const [editDamagePercent, setEditDamagePercent] = useState<number>(20);
  const [editNote, setEditNote] = useState<string>("");

  const loadAiCenter = useCallback(async () => {
    try {
      const res = await fetch("/api/ai/admin/tasks", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setAiData(json);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAiCenter();
  }, [loadAiCenter]);

  const pendingStudents = students.filter(
    (s) => !s.studentIdVerified && s.verificationStatus !== "VERIFIED"
  );
  const pendingWithdrawals = withdrawals.filter((w) => w.status === "PENDING");
  const openIncidents = incidents.filter(
    (inc) => !inc.resolvedAt && !["RESOLVED_INSURED", "REJECTED"].includes(inc.status)
  );

  async function runEvaluator(endpoint: string, key: string) {
    setBusyKey(key);
    try {
      const res = await fetch(endpoint, { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        onToast(json.error || "Không thể chạy phân tích AI lúc này.");
      } else {
        onToast(json.message || "Đã hoàn tất phân tích AI.");
        await Promise.all([loadAiCenter(), onRefreshOverview()]);
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function submitDecision(
    taskId: string,
    decision: "APPROVE" | "EDIT_APPROVE" | "REJECT",
    editedArgs?: Record<string, unknown>
  ) {
    setBusyKey(`decide-${taskId}`);
    try {
      const res = await fetch(`/api/ai/admin/tasks/${taskId}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          adminNote: editNote.trim() || undefined,
          editedArgs,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onToast(json.error || "Không thể xử lý phiếu đề xuất AI.");
      } else {
        onToast(json.message || "Đã thực thi quyết định thành công.");
        setEditingTaskId(null);
        setEditNote("");
        await Promise.all([loadAiCenter(), onRefreshOverview()]);
      }
    } finally {
      setBusyKey(null);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl border border-[#E2E8F0] bg-white animate-pulse" />
        <div className="h-64 rounded-xl border border-[#E2E8F0] bg-white animate-pulse" />
      </div>
    );
  }

  const pendingTasks = (aiData?.tasks ?? []).filter(
    (t) => t.status === "PENDING_ADMIN"
  );
  const historyTasks = (aiData?.tasks ?? []).filter(
    (t) => t.status !== "PENDING_ADMIN"
  );

  return (
    <div className="space-y-6">
      {/* Status Banner */}
      <Card className="border-t-[3px] border-t-brand bg-white">
        <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand border border-emerald-200/80">
              <Bot className="h-5 w-5" strokeWidth={1.9} />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold text-foreground">
                  Trung tâm Kiểm duyệt AI 3 Làn An toàn
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                    aiData?.geminiConfigured
                      ? "bg-brand-soft text-brand border-emerald-200"
                      : "bg-[#FEF9E7] text-[#B45309] border-amber-200"
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  {aiData?.geminiConfigured
                    ? `Gemini đã kết nối (${aiData.models.reasoning})`
                    : "Chế độ dự phòng cục bộ (chưa cấu hình khóa Gemini)"}
                </span>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Làn 1 chỉ tự duyệt thẻ sinh viên khi đủ 18 tuổi, không trùng mã SV và độ tin cậy
                thị giác ≥ 92%. Mọi lệnh rút tiền (Làn 2) và phân xử tranh chấp (Làn 3) đều bắt
                buộc quản trị viên xác nhận.
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => void loadAiCenter()}
            className="shrink-0 h-10"
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.9} />
            <span>Tải lại AI</span>
          </Button>
        </CardContent>
      </Card>

      {/* 3 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-[#E2E8F0] bg-white">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-[#475569]">Chờ quản trị duyệt 1 chạm</p>
              <p className="mt-1 text-2xl font-bold text-[#B45309]">
                {aiData?.stats.pendingCount ?? 0}
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-[#FFFBEB] text-[#B45309] flex items-center justify-center">
              <Clock className="h-5 w-5" strokeWidth={1.85} />
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#E2E8F0] bg-white">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-[#475569]">Tự duyệt đạt chuẩn (Làn 1)</p>
              <p className="mt-1 text-2xl font-bold text-[#047857]">
                {aiData?.stats.autoApprovedCount ?? 0}
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-[#ECFDF5] text-[#047857] flex items-center justify-center">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.85} />
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#E2E8F0] bg-white">
          <CardContent className="p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-[#475569]">Tổng lượt kiểm toán AI</p>
              <p className="mt-1 text-2xl font-bold text-[#0F172A]">
                {aiData?.stats.totalAuditCount ?? 0}
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] flex items-center justify-center">
              <Bot className="h-5 w-5" strokeWidth={1.85} />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Quick AI Evaluation Triggers across the 3 Lanes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Lane 1: Pending Student Verifications */}
        <Card className="border-[#E2E8F0] bg-white">
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[#047857]" strokeWidth={1.85} />
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Làn 1 · Thẻ sinh viên chờ duyệt
                </h3>
              </div>
              <span className="text-xs font-semibold text-[#475569]">
                {pendingStudents.length}
              </span>
            </div>

            {pendingStudents.length === 0 ? (
              <p className="text-xs text-[#475569]">
                Không còn hồ sơ sinh viên nào đang chờ kiểm duyệt.
              </p>
            ) : (
              <div className="space-y-2">
                {pendingStudents.slice(0, 4).map((s) => {
                  const key = `kyc-${s.id}`;
                  return (
                    <div
                      key={s.id}
                      className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0F172A] truncate">
                          {s.fullName}
                        </p>
                        <p className="text-[11px] text-[#475569] truncate">
                          {s.universityName || "Chưa cập nhật trường"} ·{" "}
                          {s.age ? `${s.age} tuổi` : "Thiếu ngày sinh"}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runEvaluator(`/api/ai/admin/evaluate-kyc/${s.id}`, key)
                        }
                        className="h-8 px-2.5 text-xs bg-[#047857] hover:bg-[#065F46] text-white shrink-0"
                      >
                        {busyKey === key ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          "AI Kiểm tra"
                        )}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Lane 2: Pending Withdrawals */}
        <Card className="border-[#E2E8F0] bg-white">
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-[#B45309]" strokeWidth={1.85} />
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Làn 2 · Rút tiền chờ đối soát
                </h3>
              </div>
              <span className="text-xs font-semibold text-[#475569]">
                {pendingWithdrawals.length}
              </span>
            </div>

            {pendingWithdrawals.length === 0 ? (
              <p className="text-xs text-[#475569]">
                Hiện không có yêu cầu rút tiền nào đang chờ duyệt.
              </p>
            ) : (
              <div className="space-y-2">
                {pendingWithdrawals.slice(0, 4).map((w) => {
                  const key = `wd-${w.id}`;
                  return (
                    <div
                      key={w.id}
                      className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0F172A] truncate">
                          {w.user.fullName} · {formatVnd(Math.abs(w.amountVnd))}
                        </p>
                        <p className="text-[11px] text-[#475569] truncate">
                          {w.bankInfo || "Chưa ghi số tài khoản"}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runEvaluator(`/api/ai/admin/evaluate-withdrawal/${w.id}`, key)
                        }
                        className="h-8 px-2.5 text-xs shrink-0"
                      >
                        {busyKey === key ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          "AI Đối soát"
                        )}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Lane 3: Open Disputes */}
        <Card className="border-[#E2E8F0] bg-white">
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-[#B91C1C]" strokeWidth={1.85} />
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  Làn 3 · Tranh chấp cần phân tích
                </h3>
              </div>
              <span className="text-xs font-semibold text-[#475569]">
                {openIncidents.length}
              </span>
            </div>

            {openIncidents.length === 0 ? (
              <p className="text-xs text-[#475569]">
                Không có hồ sơ tranh chấp nào đang mở.
              </p>
            ) : (
              <div className="space-y-2">
                {openIncidents.slice(0, 4).map((inc) => {
                  const key = `disp-${inc.id}`;
                  return (
                    <div
                      key={inc.id}
                      className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0F172A] truncate">
                          {inc.order.trackingCode} · {inc.order.itemTitle}
                        </p>
                        <p className="text-[11px] text-[#475569] truncate">
                          Khai giá {formatVnd(inc.order.declaredValueVnd)} ·{" "}
                          {inc.order.checkpoints?.length ?? 0} mốc ảnh
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runEvaluator(`/api/ai/admin/evaluate-dispute/${inc.id}`, key)
                        }
                        className="h-8 px-2.5 text-xs shrink-0"
                      >
                        {busyKey === key ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          "AI Đọc 4 mốc"
                        )}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Pending Admin Approval Inbox */}
      <Card className="border-[#E2E8F0] bg-white">
        <CardContent className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#0F172A]">
                Hộp chờ AI Đề xuất ({pendingTasks.length})
              </h3>
              <p className="text-xs text-[#475569]">
                Mọi đề xuất tại đây đang tạm dừng an toàn chờ bạn bấm phê duyệt, chỉnh sửa hoặc từ chối.
              </p>
            </div>
          </div>

          {pendingTasks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center text-sm text-[#475569]">
              Chưa có phiếu đề xuất nào đang chờ duyệt. Hãy bấm &ldquo;AI Kiểm tra&rdquo;,
              &ldquo;AI Đối soát&rdquo; hoặc &ldquo;AI Đọc 4 mốc&rdquo; ở 3 cột phía trên để tạo
              đề xuất mới.
            </div>
          ) : (
            <div className="space-y-4">
              {pendingTasks.map((task) => {
                const meta = TASK_TYPE_META[task.taskType];
                const badge = STATUS_BADGE[task.status];
                const isEditing = editingTaskId === task.id;
                const isBusy = busyKey === `decide-${task.id}`;
                const proposedFault =
                  typeof task.proposedAction.faultParty === "string"
                    ? (task.proposedAction.faultParty as FaultPartyKey)
                    : null;
                const proposedDmg =
                  typeof task.proposedAction.damagePercent === "number"
                    ? task.proposedAction.damagePercent
                    : null;
                const failedReasons = Array.isArray(task.proposedAction.failedReasons)
                  ? (task.proposedAction.failedReasons as string[])
                  : [];
                const recommendedDecision =
                  typeof task.proposedAction.recommendedDecision === "string"
                    ? task.proposedAction.recommendedDecision
                    : null;
                const riskLevel =
                  typeof task.proposedAction.riskLevel === "string"
                    ? task.proposedAction.riskLevel
                    : null;
                const evidenceChecks =
                  task.evidenceSummary && Array.isArray(task.evidenceSummary.checks)
                    ? (task.evidenceSummary.checks as string[])
                    : [];
                const aiRecommendsReject =
                  recommendedDecision === "REJECT" || recommendedDecision === "REJECTED";

                return (
                  <div
                    key={task.id}
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#0F172A]">
                          {meta.label}
                        </span>
                        <span className="rounded-md bg-white border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                          {meta.laneLabel}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <span className="text-xs font-medium text-[#475569]">
                        Độ tin cậy AI: {Math.round(task.confidence * 100)}%
                      </span>
                    </div>

                    <p className="text-sm text-[#0F172A] leading-relaxed bg-white rounded-lg border border-[#E2E8F0] p-3">
                      {task.aiSummary}
                    </p>

                    {failedReasons.length > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-[#FFFBEB] p-3 space-y-1">
                        <p className="text-xs font-semibold text-[#B45309] flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Lý do chuyển sang quản trị viên tự kiểm tra:
                        </p>
                        <ul className="list-disc pl-5 text-xs text-[#0F172A] space-y-0.5">
                          {failedReasons.map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {task.taskType === "DISPUTE_ARBITRATION" && proposedFault && (
                      <div className="rounded-lg border border-[#E2E8F0] bg-white p-3 text-xs space-y-1">
                        <p className="font-semibold text-[#0F172A]">
                          Phương án AI đề xuất:{" "}
                          <span className="text-[#047857]">
                            {FAULT_PARTY_LABELS[proposedFault]?.label || proposedFault}
                          </span>{" "}
                          · Mức hư hại {proposedDmg ?? 0}%
                        </p>
                        <p className="text-[#475569]">
                          Dự kiến bồi thường Shop:{" "}
                          <strong className="text-[#0F172A]">
                            {formatVnd(
                              Number(task.proposedAction.previewCompensationVnd ?? 0)
                            )}
                          </strong>{" "}
                          · Khấu trừ Sinh viên:{" "}
                          <strong className="text-[#0F172A]">
                            {formatVnd(
                              Number(task.proposedAction.previewStudentDeductionVnd ?? 0)
                            )}
                          </strong>
                        </p>
                      </div>
                    )}

                    {/* Optional inline edit panel for Dispute Arbitration */}
                    {isEditing && task.taskType === "DISPUTE_ARBITRATION" && (
                      <div className="rounded-lg border border-emerald-200 bg-white p-3.5 space-y-3 text-xs">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block font-semibold text-[#0F172A] mb-1">
                              Chỉnh sửa bên chịu trách nhiệm
                            </label>
                            <select
                              value={editFaultParty}
                              onChange={(e) =>
                                setEditFaultParty(e.target.value as FaultPartyKey)
                              }
                              className="w-full h-10 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs"
                            >
                              {(Object.keys(FAULT_PARTY_LABELS) as FaultPartyKey[]).map(
                                (k) => (
                                  <option key={k} value={k}>
                                    {FAULT_PARTY_LABELS[k].label}
                                  </option>
                                )
                              )}
                            </select>
                          </div>

                          <div>
                            <label className="block font-semibold text-[#0F172A] mb-1">
                              Tỷ lệ hư hại (%)
                            </label>
                            <select
                              value={editDamagePercent}
                              onChange={(e) =>
                                setEditDamagePercent(Number(e.target.value))
                              }
                              className="w-full h-10 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs"
                            >
                              {DAMAGE_PERCENT_STEPS.map((pct) => (
                                <option key={pct} value={pct}>
                                  {pct}%
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block font-semibold text-[#0F172A] mb-1">
                            Ghi chú của quản trị viên (tuỳ chọn)
                          </label>
                          <input
                            type="text"
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            placeholder="Nhập lý do điều chỉnh phán quyết..."
                            className="w-full h-10 rounded-lg border border-[#E2E8F0] px-3 text-xs"
                          />
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void submitDecision(task.id, "EDIT_APPROVE", {
                                faultParty: editFaultParty,
                                damagePercent: editDamagePercent,
                              })
                            }
                            className="h-10 bg-[#047857] hover:bg-[#065F46] text-white text-xs"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>Lưu chỉnh sửa &amp; Thực thi</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setEditingTaskId(null)}
                            className="h-10 text-xs"
                          >
                            Hủy chỉnh sửa
                          </Button>
                        </div>
                      </div>
                    )}

                    {task.taskType === "WITHDRAWAL_REVIEW" && (riskLevel || evidenceChecks.length > 0) && (
                      <div
                        className={`rounded-lg border p-3 text-xs space-y-1.5 ${
                          aiRecommendsReject
                            ? "border-red-200 bg-[#FEF2F2]"
                            : "border-emerald-200 bg-brand-soft/60"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#0F172A]">
                            Đề xuất AI:{" "}
                            <strong
                              className={aiRecommendsReject ? "text-[#B91C1C]" : "text-[#047857]"}
                            >
                              {aiRecommendsReject
                                ? "TỪ CHỐI & HOÀN VÍ"
                                : "ĐỦ ĐIỀU KIỆN CHUYỂN KHOẢN"}
                            </strong>
                          </span>
                          {riskLevel && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                riskLevel === "HIGH"
                                  ? "bg-red-100 text-[#B91C1C]"
                                  : riskLevel === "MEDIUM"
                                    ? "bg-amber-100 text-[#B45309]"
                                    : "bg-emerald-100 text-[#047857]"
                              }`}
                            >
                              Rủi ro: {riskLevel === "HIGH" ? "Cao" : riskLevel === "MEDIUM" ? "Trung bình" : "Thấp"}
                            </span>
                          )}
                        </div>
                        {evidenceChecks.length > 0 && (
                          <ul className="list-disc pl-5 text-xs text-[#0F172A] space-y-0.5">
                            {evidenceChecks.map((c, idx) => (
                              <li key={idx}>{c}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    {/* Action Buttons (1 primary CTA rule — respects AI recommendedDecision!) */}
                    {!isEditing && (
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <Button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void submitDecision(task.id, "APPROVE")}
                          className={`h-10 text-xs font-semibold text-white ${
                            aiRecommendsReject
                              ? "bg-[#B91C1C] hover:bg-red-800"
                              : "bg-[#047857] hover:bg-[#065F46]"
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : aiRecommendsReject ? (
                            <XCircle className="h-4 w-4" strokeWidth={1.85} />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" strokeWidth={1.85} />
                          )}
                          <span>
                            {task.taskType === "WITHDRAWAL_REVIEW"
                              ? aiRecommendsReject
                                ? "Theo AI: Từ chối & hoàn ví"
                                : "Xác nhận chuyển khoản"
                              : task.taskType === "DISPUTE_ARBITRATION"
                                ? "Phê duyệt phán quyết"
                                : aiRecommendsReject
                                  ? "Theo AI: Từ chối hồ sơ SV"
                                  : "Phê duyệt thẻ sinh viên"}
                          </span>
                        </Button>

                        {aiRecommendsReject && task.taskType === "WITHDRAWAL_REVIEW" && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() =>
                              void submitDecision(task.id, "EDIT_APPROVE", {
                                withdrawalDecision: "COMPLETED",
                              })
                            }
                            className="h-10 text-xs border-emerald-300 text-[#047857] hover:bg-emerald-50"
                          >
                            <CheckCircle2 className="h-4 w-4" strokeWidth={1.85} />
                            <span>Vẫn duyệt chuyển khoản</span>
                          </Button>
                        )}

                        {aiRecommendsReject && task.taskType === "KYC_REVIEW" && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() =>
                              void submitDecision(task.id, "EDIT_APPROVE", {
                                kycDecision: "VERIFIED",
                              })
                            }
                            className="h-10 text-xs border-emerald-300 text-[#047857] hover:bg-emerald-50"
                          >
                            <CheckCircle2 className="h-4 w-4" strokeWidth={1.85} />
                            <span>Vẫn phê duyệt thẻ SV</span>
                          </Button>
                        )}

                        {task.taskType === "DISPUTE_ARBITRATION" && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => {
                              setEditFaultParty(proposedFault || "FORCE_MAJEURE");
                              setEditDamagePercent(proposedDmg ?? 20);
                              setEditingTaskId(task.id);
                            }}
                            className="h-10 text-xs"
                          >
                            <Edit3 className="h-4 w-4" strokeWidth={1.85} />
                            <span>Chỉnh sửa &amp; Duyệt</span>
                          </Button>
                        )}

                        {!aiRecommendsReject && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => void submitDecision(task.id, "REJECT")}
                            className="h-10 text-xs text-[#B91C1C] border-red-200 hover:bg-[#FEF2F2]"
                          >
                            <XCircle className="h-4 w-4" strokeWidth={1.85} />
                            <span>
                              {task.taskType === "DISPUTE_ARBITRATION"
                                ? "Bác đề xuất AI"
                                : "Từ chối"}
                            </span>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Decided & Auto-Approved History */}
      {historyTasks.length > 0 && (
        <Card className="border-[#E2E8F0] bg-white">
          <CardContent className="p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0F172A]">
              Lịch sử phiếu AI đã xử lý ({historyTasks.length})
            </h3>
            <div className="divide-y divide-[#E2E8F0]">
              {historyTasks.slice(0, 10).map((t) => {
                const meta = TASK_TYPE_META[t.taskType];
                const badge = STATUS_BADGE[t.status];
                return (
                  <div
                    key={t.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#0F172A]">
                          {meta.label}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="text-[#475569] line-clamp-2">{t.aiSummary}</p>
                    </div>
                    <span className="text-[11px] text-[#475569] shrink-0">
                      {new Date(t.decidedAt || t.createdAt).toLocaleString("vi-VN")}
                    </span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* AI Audit Log Table */}
      <Card className="border-[#E2E8F0] bg-white">
        <CardContent className="p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#0F172A]">
            Nhật ký kiểm toán AI gần đây ({aiData?.auditLogs.length ?? 0})
          </h3>
          {(aiData?.auditLogs.length ?? 0) === 0 ? (
            <p className="text-xs text-[#475569]">Chưa có lượt gọi AI nào được ghi nhận.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[#475569]">
                    <th className="py-2 pr-3 font-medium">Tính năng</th>
                    <th className="py-2 pr-3 font-medium">Mô hình</th>
                    <th className="py-2 pr-3 font-medium">Kết quả</th>
                    <th className="py-2 pr-3 font-medium">Độ trễ</th>
                    <th className="py-2 font-medium">Thời điểm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {(aiData?.auditLogs ?? []).slice(0, 15).map((log) => (
                    <tr key={log.id} className="text-[#0F172A]">
                      <td className="py-2 pr-3 font-medium">
                        {FEATURE_LABELS[log.feature] || log.feature}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-[#475569]">
                        {log.modelUsed}
                      </td>
                      <td className="py-2 pr-3 text-[#475569]">{log.outcome}</td>
                      <td className="py-2 pr-3 tabular-nums">{log.latencyMs} ms</td>
                      <td className="py-2 text-[#475569] whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleTimeString("vi-VN")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
