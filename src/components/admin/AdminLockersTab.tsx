"use client";

import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import React, { useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HanoiTransitMap } from "@/components/map/HanoiTransitMap";
import type { AdminAuditLog, AdminLocker, AdminOverdueOrder } from "./types";
import { AlertTriangle, LockOpen, Wrench, CheckCircle2, ClipboardList, Cpu } from "lucide-react";

interface AdminLockersTabProps {
  lockers: AdminLocker[];
  overdueOrders: AdminOverdueOrder[];
  auditLogs: AdminAuditLog[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

const AUDIT_ACTION_BADGE: Record<string, { label: string; cls: string }> = {
  REMOTE_UNLOCK: { label: "Mở khóa từ xa", cls: "bg-amber-100 text-amber-900" },
  MAINTENANCE_LOCK: { label: "Khóa bảo trì", cls: "bg-red-100 text-red-800" },
  MAINTENANCE_UNLOCK: { label: "Mở lại hoạt động", cls: "bg-emerald-100 text-emerald-800" },
  DEPOSIT_ORIGIN: { label: "Shop nạp hàng", cls: "bg-blue-100 text-blue-800" },
  STUDENT_PICKUP: { label: "SV lấy hàng", cls: "bg-indigo-100 text-indigo-800" },
  STUDENT_DROPOFF: { label: "SV nạp tủ đích", cls: "bg-teal-100 text-teal-800" },
  RECIPIENT_PICKUP: { label: "Khách nhận 24/7", cls: "bg-green-100 text-green-800" },
};

export function AdminLockersTab({
  lockers,
  overdueOrders,
  auditLogs,
  onRefresh,
  onToast,
}: AdminLockersTabProps) {
  const activeLockers = useMemo(() => lockers.filter((l) => l.status === "ACTIVE"), [lockers]);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [selectedCode, setSelectedCode] = useState<string>(
    activeLockers.find((l) => l.code === "BUS_HUST")?.code || activeLockers[0]?.code || "C01",
  );
  const [busySlot, setBusySlot] = useState<string | null>(null);

  const selectedLocker = useMemo(
    () => activeLockers.find((l) => l.code === selectedCode) ?? activeLockers[0],
    [activeLockers, selectedCode],
  );

  async function runSlotCommand(
    lockerId: string,
    slotCode: string,
    action: "REMOTE_UNLOCK" | "MAINTENANCE_LOCK" | "MAINTENANCE_UNLOCK",
  ) {
    setBusySlot(`${lockerId}-${slotCode}`);
    try {
      const res = await fetch("/api/admin/lockers/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lockerId, slotCode, action }),
      });
      const json = await res.json();
      if (res.ok) {
        onToast(json.message);
        await onRefresh();
      } else {
        alert(json.error || "Lỗi điều khiển tủ khóa");
      }
    } finally {
      setBusySlot(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Overdue Parcel Warning Banner (>24h in tủ khóa) */}
      {overdueOrders.length > 0 && (
        <Card className="border-orange-300 bg-orange-50/80">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-orange-950 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-orange-800" />
              Cảnh báo {overdueOrders.length} đơn lưu tủ quá hạn (&gt; 24 giờ)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {overdueOrders.map((o) => {
              const targetLocker = activeLockers.find((l) => l.code === o.lockerCode);
              return (
                <div
                  key={o.id}
                  className="rounded-xl bg-white border border-orange-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-mono font-bold text-slate-900 mr-2">
                      {o.trackingCode}
                    </span>
                    <Badge variant="destructive" className="mr-2">
                      Đã lưu {o.hoursStored} giờ
                    </Badge>
                    <span className="text-slate-700">
                      {o.lockerName} (Ngăn <b>{o.slotCode || "S01"}</b>) · {o.itemTitle}
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedCode(o.lockerCode)}
                      className="h-7 text-xs"
                    >
                      Xem trạm
                    </Button>
                    {targetLocker && o.slotCode && (
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busySlot === `${targetLocker.id}-${o.slotCode}`}
                        onClick={() =>
                          runSlotCommand(targetLocker.id, o.slotCode!, "REMOTE_UNLOCK")
                        }
                        className="h-7 text-xs"
                      >
                        <LockOpen className="h-3 w-3" />
                        Mở khóa từ xa
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Map + Station Slot Controller */}
      <div className="space-y-4">
        <div className="relative isolate min-w-0 space-y-3">
          <HanoiTransitMap
            lockers={lockers}
            selectedLockerCode={selectedCode}
            heightClass="h-[300px] lg:h-[390px]"
            onSelectLocker={(l) => {
              if (l.status === "ACTIVE") {
                setSelectedCode(l.code);
                setControlsOpen(true);
              }
            }}
          />
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Trạm cần kiểm tra</label>
            <select
              aria-label="Trạm cần kiểm tra"
              value={selectedCode}
              onChange={(e) => setSelectedCode(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
            >
              {activeLockers.map((l) => (
                <option key={l.id} value={l.code}>
                  [{l.code}] {l.name} — Trống {l.availableSlots}/{l.totalSlots} ngăn
                </option>
              ))}
            </select>
          </div>
        </div>

        <Button onClick={() => setControlsOpen(true)} disabled={!selectedLocker}>
          Quản lý ngăn tủ · {selectedLocker?.shortName}
        </Button>
        <ResponsiveSheet
          open={controlsOpen}
          onClose={() => setControlsOpen(false)}
          title="Điều khiển ngăn tủ"
          subtitle={selectedLocker?.name}
          maxWidthClass="md:max-w-3xl"
        >
          {selectedLocker && (
            <Card className="lg:col-span-7">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base flex items-center gap-2">
                      <Cpu className="h-4 w-4 text-brand" />
                      Điều khiển ngăn tủ: [{selectedLocker.code}] {selectedLocker.name}
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {selectedLocker.address} ({selectedLocker.district}) · Trống{" "}
                      <b>
                        {selectedLocker.availableSlots}/{selectedLocker.totalSlots}
                      </b>{" "}
                      ngăn (S: {selectedLocker.smallSlotsAvail} · M:{" "}
                      {selectedLocker.mediumSlotsAvail})
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-[430px] overflow-y-auto">
                {selectedLocker.slots.map((slot) => {
                  const isBusy = busySlot === `${selectedLocker.id}-${slot.slotCode}`;
                  const isMaint = slot.status === "MAINTENANCE" || slot.status === "FAULTY";
                  const isOccupied = slot.status === "OCCUPIED";
                  const isReserved = slot.status === "RESERVED";
                  return (
                    <div
                      key={slot.id}
                      className={`rounded-xl border p-2.5 text-xs space-y-2 ${
                        isMaint
                          ? "bg-red-50 border-red-300"
                          : isReserved
                            ? "bg-purple-50 border-purple-300"
                            : isOccupied
                              ? "bg-blue-50 border-blue-300"
                              : "bg-emerald-50/60 border-emerald-200"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-extrabold text-slate-900">
                          {slot.slotCode}
                        </span>
                        <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-white/80 text-slate-700">
                          Cỡ {slot.size}
                        </span>
                      </div>

                      <p
                        className={`text-xs font-bold truncate ${
                          isMaint
                            ? "text-red-700"
                            : isReserved
                              ? "text-purple-800"
                              : isOccupied
                                ? "text-blue-800"
                                : "text-emerald-700"
                        }`}
                      >
                        {isMaint
                          ? "Đang bảo trì"
                          : isReserved
                            ? `Giữ chỗ (${slot.orderTrackingCode || "Shop"})`
                            : isOccupied
                              ? slot.orderTrackingCode || "Đang chứa hàng"
                              : "Trống"}
                      </p>

                      <div className="flex flex-col gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            runSlotCommand(selectedLocker.id, slot.slotCode, "REMOTE_UNLOCK")
                          }
                          className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white py-1 px-2 text-xs font-bold transition disabled:opacity-50"
                        >
                          <LockOpen className="h-3 w-3" />
                          Mở từ xa
                        </button>

                        {isMaint ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              runSlotCommand(selectedLocker.id, slot.slotCode, "MAINTENANCE_UNLOCK")
                            }
                            className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-brand hover:bg-brand-hover text-white py-1 px-2 text-xs font-bold transition disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Mở hoạt động
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy || isReserved || isOccupied}
                            onClick={() =>
                              runSlotCommand(selectedLocker.id, slot.slotCode, "MAINTENANCE_LOCK")
                            }
                            className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-white hover:bg-red-50 text-red-700 border border-red-200 py-1 px-2 text-xs font-bold transition disabled:opacity-50"
                          >
                            <Wrench className="h-3 w-3" />
                            Khóa bảo trì
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </ResponsiveSheet>
      </div>

      {/* Live LockerAuditLog History Table */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-slate-700" />
            Nhật ký tủ · {auditLogs.length} thao tác gần nhất
          </CardTitle>
          <CardDescription className="text-xs">
            Tự động ghi nhận mọi thao tác mở khóa từ xa, khóa bảo trì và quét QR/OTP tại Kiosk
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-muted-foreground">
                <th className="py-2 pr-3 font-semibold">Thời gian</th>
                <th className="py-2 pr-3 font-semibold">Trạm · Ngăn</th>
                <th className="py-2 pr-3 font-semibold">Thao tác</th>
                <th className="py-2 pr-3 font-semibold">Người thực hiện</th>
                <th className="py-2 font-semibold">Ghi chú chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((log) => {
                const badge = AUDIT_ACTION_BADGE[log.action] ?? {
                  label: log.action,
                  cls: "bg-slate-100 text-slate-700",
                };
                return (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 whitespace-nowrap text-muted-foreground">
                      {new Date(log.createdAt).toLocaleString("vi-VN")}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap font-bold text-slate-900">
                      [{log.locker.code}] {log.locker.shortName} ·{" "}
                      <span className="font-mono text-emerald-700">{log.slotCode}</span>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-slate-700">
                      {log.actor ? `${log.actor.fullName} (${log.actorRole})` : log.actorRole}
                    </td>
                    <td className="py-2.5 text-slate-600">{log.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
