"use client";

import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import { WorkTable, WorkRow } from "@/components/Workspace";
import React, { useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { INCIDENT_TYPE_LABELS } from "@/lib/hanoi-constants";
import {
  CHECKPOINT_STAGE_LABELS,
  CONDITION_STATUS_LABELS,
  DAMAGE_PERCENT_STEPS,
  FAULT_PARTY_LABELS,
  calculateDisputeOutcome,
  getTrustTierSpec,
  type CheckpointStageKey,
  type ConditionStatusKey,
  type FaultPartyKey,
} from "@/lib/protection";
import { formatVnd } from "@/lib/utils";
import type { AdminIncidentItem } from "./types";
import {
  ShieldCheck,
  Camera,
  CheckCircle2,
  Scale,
  FileCheck2,
  Cpu,
  Gavel,
  Award,
  AlertTriangle,
} from "lucide-react";

interface AdminIncidentsTabProps {
  incidents: AdminIncidentItem[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

const ORDERED_STAGES: CheckpointStageKey[] = [
  "MERCHANT_DEPOSIT",
  "STUDENT_PICKUP",
  "STUDENT_DROPOFF",
  "RECEIVER_CLAIM",
];

function fmtDateTime(iso?: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
}

export function AdminIncidentsTab({ incidents, onRefresh, onToast }: AdminIncidentsTabProps) {
  const [caseOpen, setCaseOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(incidents[0]?.id ?? "");
  const [faultParty, setFaultParty] = useState<FaultPartyKey>("MERCHANT_PACKAGING");
  const [damagePercent, setDamagePercent] = useState<number>(30);
  const [customSummary, setCustomSummary] = useState<string>("");
  const [executing, setExecuting] = useState(false);

  const selectedCase = useMemo(
    () => incidents.find((i) => i.id === selectedId) ?? incidents[0] ?? null,
    [incidents, selectedId],
  );

  function handleSelectCase(inc: AdminIncidentItem) {
    setSelectedId(inc.id);
    setCaseOpen(true);
    if (inc.faultParty) {
      setFaultParty(inc.faultParty as FaultPartyKey);
    } else if (inc.type === "INNER_DAMAGE" && inc.sealIntact) {
      setFaultParty("MERCHANT_PACKAGING");
    } else if (inc.type === "WET_BOX" || inc.type === "WEATHER_EMERGENCY") {
      setFaultParty("FORCE_MAJEURE");
    } else if (inc.type === "LOCKER_FAULT") {
      setFaultParty("LOCKER_FAULT");
    } else if (inc.type === "DAMAGED_SEAL") {
      setFaultParty("STUDENT_TAMPERING");
    } else {
      setFaultParty("STUDENT_NEGLIGENCE");
    }
    setDamagePercent(inc.damagePercent || (inc.type === "INNER_DAMAGE" ? 50 : 30));
    setCustomSummary("");
  }

  const calculated = useMemo(() => {
    if (!selectedCase) return null;
    return calculateDisputeOutcome({
      faultParty,
      damagePercent,
      declaredValueVnd: selectedCase.order.declaredValueVnd,
      protectionTier: selectedCase.order.protectionTier || "BASIC",
      merchantFeeVnd: selectedCase.order.merchantFeeVnd ?? 28000,
      rewardVnd: selectedCase.order.rewardVnd ?? 20000,
      hasInvoiceProof: Boolean(selectedCase.order.invoiceProofUrl),
    });
  }, [selectedCase, faultParty, damagePercent]);

  async function handleExecuteVerdict() {
    if (!selectedCase || !calculated) return;
    setExecuting(true);
    try {
      const res = await fetch(`/api/incidents/${selectedCase.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          faultParty,
          damagePercent,
          resolutionSummary: customSummary.trim() || calculated.summaryText,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        onToast(json.message);
        setCustomSummary("");
        await onRefresh();
      } else {
        alert(json.error || "Không thể chốt phán quyết phân xử");
      }
    } catch {
      alert("Lỗi kết nối khi chốt phán quyết. Vui lòng thử lại.");
    } finally {
      setExecuting(false);
    }
  }

  const openCount = incidents.filter((i) => !i.resolvedAt).length;

  return (
    <div className="space-y-5">
      <Card className="border-slate-200">
        <CardHeader className="pb-3 bg-white rounded-t-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Gavel className="h-5 w-5 text-emerald-400" />
                Hồ sơ cần đối chiếu
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                Chọn một đơn để so sánh ảnh bàn giao, xác định trách nhiệm và tính bồi thường.
              </CardDescription>
            </div>
            <Badge className="bg-amber-50 text-amber-900 font-extrabold">
              {openCount} hồ sơ chờ phân xử / {incidents.length} tổng
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-5">
          {incidents.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-8">
              Chưa có hồ sơ tranh chấp nào trên toàn hệ thống.
            </p>
          ) : (
            <>
              <WorkTable headings={["Đơn hàng", "Trạng thái", "Sự cố", "Giá trị", "Ảnh"]}>
                {incidents.map((inc) => (
                  <WorkRow
                    key={inc.id}
                    onOpen={() => handleSelectCase(inc)}
                    cells={[
                      inc.order.trackingCode,
                      inc.resolvedAt ? "Đã xử lý" : "Chờ phân xử",
                      <span key="type">
                        {INCIDENT_TYPE_LABELS[inc.type] || inc.type}
                        <small className="line-clamp-2">{inc.description}</small>
                      </span>,
                      formatVnd(inc.order.declaredValueVnd),
                      (inc.order.checkpoints?.length ?? 0) + "/4 ảnh",
                    ]}
                  />
                ))}
              </WorkTable>
              <ResponsiveSheet
                open={caseOpen && selectedCase?.id === selectedId}
                onClose={() => setCaseOpen(false)}
                title="Hồ sơ tranh chấp"
                subtitle={selectedCase?.order.trackingCode}
                maxWidthClass="md:max-w-4xl"
              >
                {selectedCase && (
                  <div className="space-y-4">
                    {/* Case Summary Strip */}
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-sm font-extrabold text-slate-900">
                            {selectedCase.order.trackingCode}
                          </span>
                          <Badge variant="outline">Tem: {selectedCase.order.sealCode}</Badge>
                          <Badge
                            variant={
                              selectedCase.order.protectionTier === "PLUS" ? "metro3" : "metro2a"
                            }
                          >
                            Gói {selectedCase.order.protectionTier || "BASIC"} · Khai giá{" "}
                            {formatVnd(selectedCase.order.declaredValueVnd)}
                          </Badge>
                          {selectedCase.order.payoutStatus === "FROZEN" && (
                            <Badge variant="destructive">Tạm giữ tiền công</Badge>
                          )}
                        </div>
                        {selectedCase.order.invoiceProofUrl && (
                          <a
                            href={selectedCase.order.invoiceProofUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-100 text-blue-900 px-2.5 py-1 font-bold hover:bg-blue-200"
                          >
                            <FileCheck2 className="h-3.5 w-3.5" />
                            Xem Hóa đơn gốc
                          </a>
                        )}
                      </div>

                      <p className="font-bold text-slate-900">{selectedCase.order.itemTitle}</p>
                      <p className="text-slate-700 leading-relaxed">{selectedCase.description}</p>

                      <div className="grid sm:grid-cols-3 gap-2 pt-1 text-xs">
                        <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                          <p className="text-muted-foreground">Nhà bán hàng</p>
                          <p className="font-bold text-slate-900">
                            {selectedCase.order.merchant.shopName ||
                              selectedCase.order.merchant.fullName}
                          </p>
                        </div>
                        <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                          <p className="text-muted-foreground">Sinh viên vận chuyển</p>
                          {selectedCase.order.student ? (
                            <p className="font-bold text-slate-900 flex items-center gap-1 flex-wrap">
                              <span>{selectedCase.order.student.fullName}</span>
                              <span
                                className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.2 text-xs ${
                                  getTrustTierSpec(selectedCase.order.student.trustTier).badgeClass
                                }`}
                              >
                                <Award className="h-2.5 w-2.5" />
                                {selectedCase.order.student.trustScore ?? 100}đ
                              </span>
                            </p>
                          ) : (
                            <p className="text-muted-foreground">Chưa gán / Đã từ chối Mốc 2</p>
                          )}
                        </div>
                        <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                          <p className="text-muted-foreground">Tuyến &amp; Người báo</p>
                          <p className="font-bold text-slate-900">
                            {selectedCase.order.pickupLocker.shortName} →{" "}
                            {selectedCase.order.dropoffLocker.shortName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {selectedCase.reporterName ||
                              selectedCase.reporter?.fullName ||
                              "Khách nhận"}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* SIDE-BY-SIDE 4-STAGE VISUAL COMPARISON */}
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Camera className="h-4 w-4 text-brand" />
                        Ảnh tại bốn lần bàn giao
                      </p>
                      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5">
                        {ORDERED_STAGES.map((stageKey) => {
                          const meta = CHECKPOINT_STAGE_LABELS[stageKey];
                          const cp = selectedCase.order.checkpoints?.find(
                            (c) => c.stage === stageKey,
                          );
                          const cond = cp
                            ? CONDITION_STATUS_LABELS[cp.conditionStatus as ConditionStatusKey]
                            : null;
                          return (
                            <div
                              key={stageKey}
                              className={`rounded-2xl border overflow-hidden flex flex-col bg-white ${
                                cp && cp.conditionStatus !== "INTACT"
                                  ? "border-rose-300 ring-1 ring-rose-100"
                                  : "border-slate-200"
                              }`}
                            >
                              <div className="px-2.5 py-1.5 bg-slate-900 text-white text-xs font-bold flex items-center justify-between">
                                <span>{meta.shortTitle}</span>
                                {cp && (
                                  <span className="font-mono text-xs text-slate-300">
                                    {fmtDateTime(cp.capturedAt)}
                                  </span>
                                )}
                              </div>

                              {cp ? (
                                <>
                                  <a href={cp.photoUrl} target="_blank" rel="noreferrer">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={cp.photoUrl}
                                      alt={meta.shortTitle}
                                      className="h-28 w-full object-cover bg-slate-50 border-b border-slate-100 hover:opacity-90"
                                    />
                                  </a>
                                  <div className="p-2.5 space-y-1 flex-1 text-xs">
                                    {cond && (
                                      <span
                                        className={`inline-block rounded-full border px-2 py-0.5 text-xs font-bold ${cond.badgeClass}`}
                                      >
                                        {cond.label}
                                      </span>
                                    )}
                                    <p className="text-slate-600 leading-snug text-xs">
                                      {cp.note || "Đã xác nhận hình ảnh tại trạm"}
                                    </p>
                                  </div>
                                </>
                              ) : (
                                <div className="h-44 flex flex-col items-center justify-center p-3 text-center text-xs text-muted-foreground bg-slate-50">
                                  <Camera className="h-5 w-5 mb-1 opacity-40" />
                                  <span>Chưa có ảnh mốc này</span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* LockerAuditLog Trace for this Order */}
                    {selectedCase.order.lockerAuditLogs &&
                      selectedCase.order.lockerAuditLogs.length > 0 && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1 text-xs">
                          <p className="font-bold text-slate-700 flex items-center gap-1.5">
                            <Cpu className="h-3.5 w-3.5 text-muted-foreground" />
                            Nhật ký tủ khóa liên quan ({selectedCase.order.lockerAuditLogs.length})
                          </p>
                          {selectedCase.order.lockerAuditLogs.map((log) => (
                            <div key={log.id} className="flex justify-between gap-2 text-slate-600">
                              <span>
                                <b className="font-mono text-emerald-700">
                                  [{log.locker.code}·{log.slotCode}]
                                </b>{" "}
                                {log.note}
                              </span>
                              <span className="font-mono text-xs text-muted-foreground shrink-0">
                                {fmtDateTime(log.createdAt)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                    {/* FAULT MATRIX ARBITRATION CALCULATOR OR FINALIZED VERDICT */}
                    {selectedCase.resolvedAt ? (
                      <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50/70 p-4 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-extrabold text-emerald-950 flex items-center gap-1.5 text-sm">
                            <CheckCircle2 className="h-5 w-5 text-brand" />
                            Đã chốt Phán quyết &amp; Thực thi Tài chính
                          </span>
                          <span className="font-mono text-xs text-emerald-800">
                            {fmtDateTime(selectedCase.resolvedAt)}
                          </span>
                        </div>
                        <div className="grid sm:grid-cols-3 gap-2">
                          <div className="rounded-xl bg-white border border-emerald-200 p-2.5">
                            <p className="text-xs text-muted-foreground">Bên chịu lỗi</p>
                            <p className="font-bold text-slate-900">
                              {selectedCase.faultParty
                                ? FAULT_PARTY_LABELS[selectedCase.faultParty as FaultPartyKey]
                                    ?.label
                                : "Đã xử lý"}
                            </p>
                          </div>
                          <div className="rounded-xl bg-white border border-emerald-200 p-2.5">
                            <p className="text-xs text-muted-foreground">Quỹ Bảo vệ đền Shop</p>
                            <p className="font-extrabold text-emerald-700 text-base">
                              {formatVnd(
                                selectedCase.compensationAmountVnd ?? selectedCase.compensationVnd,
                              )}
                            </p>
                          </div>
                          <div className="rounded-xl bg-white border border-emerald-200 p-2.5">
                            <p className="text-xs text-muted-foreground">Khấu trừ Sinh viên</p>
                            <p className="font-extrabold text-slate-900 text-base">
                              {formatVnd(selectedCase.studentDeductionVnd ?? 0)}
                            </p>
                          </div>
                        </div>
                        <p className="text-emerald-950 leading-relaxed bg-white rounded-xl p-3 border border-emerald-200">
                          {selectedCase.resolutionSummary || selectedCase.resolutionNote}
                        </p>
                      </div>
                    ) : (
                      calculated && (
                        <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50/40 p-4 space-y-4 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-extrabold text-sm text-indigo-950 flex items-center gap-1.5">
                              <Scale className="h-4 w-4 text-indigo-600" />
                              Công cụ Tính Bồi thường Tự động theo Ma trận Lỗi
                            </p>
                            <Badge variant="outline" className="bg-white">
                              Trần áp dụng: {formatVnd(calculated.coverageCapVnd)}
                            </Badge>
                          </div>

                          {/* 1. Fault Party Selector */}
                          <div className="space-y-1.5">
                            <label className="block font-bold text-slate-800">
                              1. Xác định Bên chịu lỗi (faultParty) sau khi đối chiếu 4 Mốc Ảnh:
                            </label>
                            <div className="grid sm:grid-cols-2 gap-2">
                              {(Object.keys(FAULT_PARTY_LABELS) as FaultPartyKey[]).map((key) => {
                                const info = FAULT_PARTY_LABELS[key];
                                const active = faultParty === key;
                                return (
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() => setFaultParty(key)}
                                    className={`text-left rounded-xl border p-2.5 transition-transform ${
                                      active
                                        ? "border-indigo-600 bg-white ring-2 ring-indigo-200 shadow-sm"
                                        : "border-slate-200 bg-white/70 hover:bg-white"
                                    }`}
                                  >
                                    <p className="font-bold text-slate-900">{info.label}</p>
                                    <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
                                      {info.shortNote}
                                    </p>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* 2. Damage Percentage Selector */}
                          <div className="space-y-1.5">
                            <label className="block font-bold text-slate-800">
                              2. Chọn Mức độ hư hại thực tế (%):
                            </label>
                            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                              {DAMAGE_PERCENT_STEPS.map((pct) => (
                                <button
                                  key={pct}
                                  type="button"
                                  onClick={() => setDamagePercent(pct)}
                                  className={`py-2 rounded-xl border font-extrabold text-xs transition-transform ${
                                    damagePercent === pct
                                      ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                  }`}
                                >
                                  {pct}%
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* 3. Live Financial Settlement Preview */}
                          <div className="rounded-xl bg-slate-900 text-white p-3.5 space-y-2.5">
                            <div className="grid sm:grid-cols-3 gap-3">
                              <div>
                                <p className="text-xs text-slate-300">
                                  Quỹ Bảo vệ đền Ví Shop
                                </p>
                                <p className="text-xl font-extrabold text-emerald-400">
                                  +{formatVnd(calculated.compensationAmountVnd)}
                                </p>
                                <p className="text-xs text-slate-300 mt-0.5">
                                  {calculated.capReason}
                                </p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-300">Xử lý Ví Sinh viên</p>
                                <p className="text-sm font-extrabold text-white mt-0.5">
                                  {calculated.restoreStudentReward
                                    ? "Hoàn nguyên 100% tiền công · 0đ phạt"
                                    : `Hủy công đơn + Trừ ${formatVnd(calculated.studentDeductionVnd)}`}
                                </p>
                                <p className="text-xs text-slate-300 mt-0.5">
                                  {calculated.freezeStudentKyc
                                    ? "Đóng băng & Khóa xác thực vĩnh viễn"
                                    : "Bảo vệ SV khỏi đền bù quá khả năng"}
                                </p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-300">
                                  Điểm Uy tín Sinh viên
                                </p>
                                <p
                                  className={`text-xl font-extrabold ${
                                    calculated.trustScoreDelta < 0
                                      ? "text-rose-400"
                                      : "text-emerald-400"
                                  }`}
                                >
                                  {calculated.trustScoreDelta === 0
                                    ? "Giữ nguyên (0đ)"
                                    : `${calculated.trustScoreDelta} điểm`}
                                </p>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-slate-700 text-xs text-slate-200 flex items-start gap-2">
                              {calculated.restoreStudentReward ? (
                                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                              ) : (
                                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                              )}
                              <span>{calculated.summaryText}</span>
                            </div>
                          </div>

                          <div>
                            <label className="block font-bold text-slate-700 mb-1">
                              Ghi chú phán quyết bổ sung (Tùy chọn — gửi công khai cho 3 bên):
                            </label>
                            <textarea
                              rows={2}
                              value={customSummary}
                              onChange={(e) => setCustomSummary(e.target.value)}
                              placeholder={calculated.summaryText}
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                            />
                          </div>

                          <Button
                            type="button"
                            disabled={executing}
                            onClick={() => void handleExecuteVerdict()}
                            className="w-full min-h-[48px] bg-brand hover:bg-brand-hover text-white text-sm font-extrabold rounded-xl"
                          >
                            <Gavel className="h-4 w-4" />
                            {executing ? "Đang thanh toán…" : "Xác nhận phân xử và thanh toán"}
                          </Button>
                        </div>
                      )
                    )}
                  </div>
                )}
              </ResponsiveSheet>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
