"use client";

import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import React, { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/utils";
import type { AdminStudentItem, AdminWithdrawalItem } from "./types";
import { UserCheck, Landmark, CheckCircle2, XCircle, Eye } from "lucide-react";

interface AdminStudentsWalletTabProps {
  students: AdminStudentItem[];
  withdrawals: AdminWithdrawalItem[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function AdminStudentsWalletTab({
  students,
  withdrawals,
  onRefresh,
  onToast,
}: AdminStudentsWalletTabProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cardPreview, setCardPreview] = useState<AdminStudentItem | null>(null);

  async function handleVerify(studentId: string, decision: "VERIFIED" | "REJECTED") {
    setBusyId(studentId);
    try {
      const res = await fetch(`/api/admin/students/${studentId}/verify`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const json = await res.json();
      if (res.ok) {
        onToast(json.message);
        await onRefresh();
      } else {
        alert(json.error || "Không thể cập nhật KYC");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleWithdrawal(txId: string, decision: "COMPLETED" | "REJECTED") {
    setBusyId(txId);
    try {
      const res = await fetch(`/api/admin/withdrawals/${txId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const json = await res.json();
      if (res.ok) {
        onToast(json.message);
        await onRefresh();
      } else {
        alert(json.error || "Lỗi duyệt rút tiền");
      }
    } finally {
      setBusyId(null);
    }
  }

  const pendingStudents = students.filter((s) => s.verificationStatus === "PENDING");
  const pendingWithdrawals = withdrawals.filter((w) => w.status === "PENDING");

  return (
    <div className="space-y-6">
      {/* 1. STUDENT KYC VERIFICATION QUEUE */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-brand" />
                Quản trị Đối tác Sinh viên &amp; Duyệt thẻ SV (Kiểm tra ≥ 18 tuổi)
              </CardTitle>
              <CardDescription className="text-xs">
                Hiện có <b>{pendingStudents.length}</b> hồ sơ chờ duyệt / tổng {students.length}{" "}
                sinh viên
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {students.map((st) => {
            const isPending = st.verificationStatus === "PENDING";
            const ageOk = (st.age ?? 0) >= 18;
            return (
              <div
                key={st.id}
                className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
                  isPending ? "border-amber-300 bg-amber-50/50" : "border-slate-200 bg-white"
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-900">{st.fullName}</span>
                    <Badge
                      variant={
                        st.verificationStatus === "VERIFIED"
                          ? "metro2a"
                          : st.verificationStatus === "REJECTED"
                            ? "destructive"
                            : "bus"
                      }
                    >
                      {st.verificationStatus === "VERIFIED"
                        ? "Đã phê duyệt"
                        : st.verificationStatus === "REJECTED"
                          ? "Đã từ chối"
                          : "Chờ duyệt thẻ SV"}
                    </Badge>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                        ageOk ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"
                      }`}
                    >
                      {st.age != null
                        ? ageOk
                          ? `${st.age} tuổi (Đủ ≥ 18)`
                          : `${st.age} tuổi (Chưa đủ 18)`
                        : "Chưa rõ tuổi"}
                    </span>
                  </div>
                  <p className="text-slate-600">
                    {st.universityName || "Đại học Hà Nội"} · MSSV:{" "}
                    <b className="font-mono">{st.studentCode || "—"}</b> · Khu vực:{" "}
                    <b>{st.campusArea || "Hà Nội"}</b>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {st.email} · {st.phoneMasked} · Ví: <b>{formatVnd(st.walletBalance)}</b> ·{" "}
                    {st.completedOrders} chuyến hoàn tất
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {st.studentCardUrl && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setCardPreview(st)}
                      className="min-h-11 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Xem thẻ SV
                    </Button>
                  )}
                  {st.verificationStatus !== "VERIFIED" && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyId === st.id || !ageOk}
                      onClick={() => handleVerify(st.id, "VERIFIED")}
                      className="min-h-11 text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Phê duyệt
                    </Button>
                  )}
                  {st.verificationStatus !== "REJECTED" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={busyId === st.id}
                      onClick={() => handleVerify(st.id, "REJECTED")}
                      className="min-h-11 text-xs"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Từ chối
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* 2. STUDENT WALLET WITHDRAWAL REQUESTS */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Landmark className="h-5 w-5 text-blue-600" />
            Yêu cầu Rút tiền từ Ví Sinh viên ({pendingWithdrawals.length} chờ chuyển khoản)
          </CardTitle>
          <CardDescription className="text-xs">
            Kiểm tra thông tin tài khoản ngân hàng / MoMo và xác nhận đã chuyển khoản cho sinh viên
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {withdrawals.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">
              Chưa có yêu cầu rút tiền nào.
            </p>
          ) : (
            withdrawals.map((w) => {
              const absAmount = Math.abs(w.amountVnd);
              const isPending = w.status === "PENDING";
              return (
                <div
                  key={w.id}
                  className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 text-xs ${
                    isPending ? "border-blue-300 bg-blue-50/50" : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900">{w.user.fullName}</span>
                      <Badge
                        variant={
                          w.status === "COMPLETED"
                            ? "metro2a"
                            : w.status === "REJECTED"
                              ? "destructive"
                              : "bus"
                        }
                      >
                        {w.status === "COMPLETED"
                          ? "Đã chuyển khoản"
                          : w.status === "REJECTED"
                            ? "Đã từ chối & hoàn ví"
                            : "Chờ chuyển khoản"}
                      </Badge>
                      <span className="font-extrabold text-sm text-emerald-700">
                        {formatVnd(absAmount)}
                      </span>
                    </div>
                    <p className="break-words font-mono font-semibold text-blue-900">
                      Tài khoản nhận {w.bankInfo || w.description}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {w.user.universityName} · {w.user.email} · Gửi lúc{" "}
                      {new Date(w.createdAt).toLocaleString("vi-VN")}
                    </p>
                  </div>

                  {isPending && (
                    <div className="grid w-full min-w-0 gap-2 sm:flex sm:w-auto sm:flex-wrap">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === w.id}
                        onClick={() => handleWithdrawal(w.id, "COMPLETED")}
                        className="min-h-11 text-xs"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Xác nhận đã chuyển khoản
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyId === w.id}
                        onClick={() => handleWithdrawal(w.id, "REJECTED")}
                        className="min-h-11 text-xs text-red-600 border-red-200 hover:bg-red-50"
                      >
                        Từ chối và hoàn ví
                      </Button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <ResponsiveSheet
        open={!!cardPreview}
        onClose={() => setCardPreview(null)}
        title="Đối chiếu thẻ sinh viên"
        subtitle={cardPreview?.fullName}
      >
        {cardPreview && (
          <div className="space-y-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={cardPreview.studentCardUrl || "/demo/student-card-utc.svg"}
              alt="Thẻ sinh viên"
              className="w-full rounded-xl border border-slate-200"
            />
            <div className="text-xs text-slate-600 space-y-1 bg-slate-50 rounded-xl p-3">
              <p>
                <b>Trường:</b> {cardPreview.universityName}
              </p>
              <p>
                <b>MSSV:</b> {cardPreview.studentCode} · <b>Tuổi:</b> {cardPreview.age} tuổi
              </p>
            </div>
            {cardPreview.verificationStatus === "PENDING" && (
              <div className="flex gap-2">
                <Button
                  className="flex-1"
                  disabled={busyId === cardPreview.id || (cardPreview.age ?? 0) < 18}
                  onClick={async () => {
                    await handleVerify(cardPreview.id, "VERIFIED");
                    setCardPreview(null);
                  }}
                >
                  {(cardPreview.age ?? 0) < 18 ? "Chưa đủ 18 tuổi" : "Phê duyệt ngay"}
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1"
                  disabled={busyId === cardPreview.id}
                  onClick={async () => {
                    await handleVerify(cardPreview.id, "REJECTED");
                    setCardPreview(null);
                  }}
                >
                  Từ chối
                </Button>
              </div>
            )}
          </div>
        )}
      </ResponsiveSheet>
    </div>
  );
}
