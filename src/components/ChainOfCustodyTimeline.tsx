"use client";

import React from "react";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle2,
  Clock,
  Camera,
  GitBranch,
  UserCheck,
  ShieldCheck,
  RotateCcw,
  Box,
  Truck,
} from "lucide-react";

import {
  CHECKPOINT_STAGE_LABELS,
  CONDITION_STATUS_LABELS,
  type CheckpointStageKey,
  type ConditionStatusKey,
} from "@/lib/protection";

export interface CustodyCheckpoint {
  id: string;
  stage: string;
  actorRole: string;
  photoUrl: string;
  conditionStatus: string;
  note?: string | null;
  capturedAt: string;
}

export interface CustodyAuditLog {
  id: string;
  slotCode: string;
  actorRole: string;
  action: string;
  note: string;
  createdAt: string;
  locker?: { code: string; shortName: string };
  actor?: { fullName: string; role: string } | null;
}

export interface CustodyLeg {
  id: string;
  legNumber: number;
  status: string;
  recommendedLine?: string;
  pickupSlotCode?: string | null;
  dropoffSlotCode?: string | null;
  originLocker: { code: string; shortName: string };
  destLocker: { code: string; shortName: string };
  student?: { fullName: string } | null;
}

export interface CustodyOrderData {
  trackingCode: string;
  status: string;
  isRelay?: boolean;
  isReturn?: boolean;
  returnReason?: string | null;
  backupAssigned?: boolean;
  backupCourierName?: string | null;
  backupAssignedAt?: string | null;
  proxyRecipientName?: string | null;
  proxyAuthorizedAt?: string | null;
  proxyUsedAt?: string | null;
  pickupSlotCode?: string | null;
  transferSlotCode?: string | null;
  dropoffSlotCode?: string | null;
  sealCode: string;
  sealPhotoUrl?: string | null;
  sealVerifiedAt?: string | null;
  createdAt?: string;
  depositedAt?: string | null;
  matchedAt?: string | null;
  pickedUpAt?: string | null;
  droppedOffAt?: string | null;
  completedAt?: string | null;
  pickupLocker: { code: string; shortName: string; address?: string };
  transferLocker?: { code: string; shortName: string; address?: string } | null;
  dropoffLocker: { code: string; shortName: string; address?: string };
  student?: { fullName: string } | null;
  legs?: CustodyLeg[];
  checkpoints?: CustodyCheckpoint[];
  lockerAuditLogs?: CustodyAuditLog[];
}

function fmtTime(dt?: string | null): string {
  if (!dt) return "";
  return new Date(dt).toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
}

export function ChainOfCustodyTimeline({ order }: { order: CustodyOrderData }) {
  const milestones: {
    key: string;
    title: string;
    detail: string;
    slot?: string | null;
    time?: string | null;
    done: boolean;
  }[] = [
    {
      key: "origin",
      title: order.isReturn
        ? `Khách đặt gói trả lại vào tủ ${order.pickupLocker.shortName} (${order.pickupLocker.code})`
        : `Cửa hàng đặt gói vào tủ ${order.pickupLocker.shortName} (${order.pickupLocker.code})`,
      detail: order.returnReason
        ? `Lý do gửi trả: ${order.returnReason}`
        : `Tem niêm phong ${order.sealCode} · Đã bật bảo vệ đơn hàng`,
      slot: order.pickupSlotCode,
      time: order.depositedAt || order.createdAt,
      done: Boolean(order.depositedAt || order.status !== "CREATED"),
    },
    {
      key: "match",
      title: order.backupAssigned
        ? `Chuyển đối tác giao dự phòng (${order.backupCourierName})`
        : order.isRelay
          ? "Giao tiếp sức 2 chặng theo từng tuyến"
          : "Sinh viên cùng tuyến nhận đơn & lấy hàng khỏi tủ đi",
      detail: order.backupAssigned
        ? "Đơn quá thời hạn chờ ghép nên được điều phối giao dự phòng"
        : order.student
          ? `Sinh viên mang giúp: ${order.student.fullName}`
          : "Đang chờ sinh viên đi cùng tuyến nhận đơn",
      slot: order.pickupSlotCode,
      time: order.backupAssignedAt || order.pickedUpAt || order.matchedAt,
      done: ["MATCHED", "PICKED_UP", "IN_TRANSIT", "DROPPED_OFF_DEST", "COMPLETED"].includes(
        order.status,
      ),
    },
    {
      key: "seal",
      title: "Chụp ảnh đối chiếu tem niêm phong nguyên vẹn",
      detail: order.sealVerifiedAt
        ? `Đã lưu ảnh tem ${order.sealCode} trước khi di chuyển`
        : "Chờ ảnh đối chiếu tem niêm phong khi lấy hàng",
      time: order.sealVerifiedAt,
      done: Boolean(
        order.sealVerifiedAt ||
          ["IN_TRANSIT", "DROPPED_OFF_DEST", "COMPLETED"].includes(order.status),
      ),
    },
  ];

  if (order.isRelay && order.transferLocker) {
    const leg1 = order.legs?.find((l) => l.legNumber === 1);
    const leg2 = order.legs?.find((l) => l.legNumber === 2);
    milestones.push({
      key: "relay_hub",
      title: `Chuyển tiếp tại tủ trung chuyển ${order.transferLocker.shortName} (${order.transferLocker.code})`,
      detail: `Chặng 1: ${leg1?.student?.fullName || "Đang chờ SV 1"} · Chặng 2: ${leg2?.student?.fullName || "Đang chờ SV 2"}`,
      slot: order.transferSlotCode || leg1?.dropoffSlotCode,
      time: leg1?.status === "COMPLETED" ? order.pickedUpAt : null,
      done:
        leg1?.status === "COMPLETED" || ["DROPPED_OFF_DEST", "COMPLETED"].includes(order.status),
    });
  }

  milestones.push(
    {
      key: "dest",
      title: `Đặt hàng vào tủ đích ${order.dropoffLocker.shortName} (${order.dropoffLocker.code})`,
      detail: order.proxyRecipientName
        ? `Đã cấp mã lấy hộ 1 lần cho: ${order.proxyRecipientName}`
        : "Sẵn sàng mở tủ tự động 24/7 bằng mã OTP 6 số",
      slot: order.dropoffSlotCode,
      time: order.droppedOffAt,
      done: ["DROPPED_OFF_DEST", "COMPLETED"].includes(order.status),
    },
    {
      key: "completed",
      title: order.proxyUsedAt
        ? `Người thân "${order.proxyRecipientName}" đã mở tủ lấy hộ`
        : "Khách nhận đã mở tủ lấy hàng hoàn tất",
      detail: order.completedAt
        ? "Hoàn tất giao nhận và mở khóa ngăn tủ trống"
        : "Đang chờ khách ghé tủ đích lấy hàng",
      slot: order.dropoffSlotCode,
      time: order.completedAt,
      done: order.status === "COMPLETED",
    },
  );

  return (
    <div className="space-y-5 text-sm">
      {/* Status Summary Badges */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="font-mono">
          <ShieldCheck className="h-3.5 w-3.5 text-brand" strokeWidth={1.85} />
          <span>Hành trình bảo vệ · {order.trackingCode}</span>
        </Badge>
        {order.isRelay && (
          <Badge variant="metro3">
            <GitBranch className="h-3.5 w-3.5" strokeWidth={1.85} />
            <span>Tiếp sức 2 chặng</span>
          </Badge>
        )}
        {order.isReturn && (
          <Badge variant="warning">
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.85} />
            <span>Đơn gửi trả lại</span>
          </Badge>
        )}
        {order.backupAssigned && (
          <Badge variant="secondary">
            <Truck className="h-3.5 w-3.5" strokeWidth={1.85} />
            <span>Giao dự phòng</span>
          </Badge>
        )}
        {order.proxyRecipientName && (
          <Badge variant="success">
            <UserCheck className="h-3.5 w-3.5" strokeWidth={1.85} />
            <span>Nhờ lấy hộ: {order.proxyRecipientName}</span>
          </Badge>
        )}
      </div>

      {/* Main Custody Steps */}
      <div className="space-y-3 border-l-2 border-border ml-2.5 pl-4">
        {milestones.map((m) => (
          <div key={m.key} className="relative">
            <span
              className={`absolute -left-[25px] top-0.5 h-5 w-5 rounded-full flex items-center justify-center border ${
                m.done
                  ? "bg-brand border-[#047857] text-white"
                  : "bg-white border-border text-muted-foreground"
              }`}
            >
              {m.done ? (
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
              ) : (
                <Clock className="h-3 w-3" strokeWidth={1.85} />
              )}
            </span>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                className={`text-sm font-semibold ${m.done ? "text-foreground" : "text-muted-foreground"}`}
              >
                {m.title}
              </p>
              <div className="flex items-center gap-1.5">
                {m.slot && (
                  <span className="font-mono text-xs font-semibold bg-background border border-border px-2 py-0.5 rounded text-foreground">
                    Ngăn {m.slot}
                  </span>
                )}
                {m.time && (
                  <span className="text-xs text-muted-foreground font-mono">{fmtTime(m.time)}</span>
                )}
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{m.detail}</p>
          </div>
        ))}
      </div>

      {/* 4-Stage Visual Photo Evidence Strip */}
      {order.checkpoints && order.checkpoints.length > 0 && (
        <div className="space-y-2.5">
          <p className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Camera className="h-4 w-4 text-brand" strokeWidth={1.85} />
            <span>Ảnh chụp đối chiếu niêm phong ({order.checkpoints.length}/4 mốc)</span>
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {order.checkpoints.map((cp) => {
              const stageInfo = CHECKPOINT_STAGE_LABELS[cp.stage as CheckpointStageKey];
              const condInfo = CONDITION_STATUS_LABELS[cp.conditionStatus as ConditionStatusKey];
              return (
                <div
                  key={cp.id}
                  className="rounded-xl border border-border bg-white overflow-hidden"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={cp.photoUrl}
                    alt={stageInfo?.shortTitle || cp.stage}
                    className="h-24 w-full object-cover bg-background border-b border-border"
                  />
                  <div className="p-2.5 space-y-1">
                    <p className="text-xs font-semibold text-foreground truncate">
                      {stageInfo?.shortTitle || cp.stage}
                    </p>
                    <span
                      className={`inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ${
                        condInfo?.badgeClass || "bg-slate-100 text-muted-foreground"
                      }`}
                    >
                      {condInfo?.label || cp.conditionStatus}
                    </span>
                    <p className="text-xs font-mono text-muted-foreground">
                      {fmtTime(cp.capturedAt)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Hardware Locker Open/Close History */}
      {order.lockerAuditLogs && order.lockerAuditLogs.length > 0 && (
        <div className="rounded-xl border border-border bg-background p-4 space-y-2">
          <p className="text-xs font-semibold text-foreground flex items-center gap-2">
            <Box className="h-4 w-4 text-muted-foreground" strokeWidth={1.85} />
            <span>Lịch sử đóng mở tủ ({order.lockerAuditLogs.length} lần)</span>
          </p>
          <div className="space-y-1.5 max-h-44 overflow-y-auto">
            {order.lockerAuditLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-start justify-between gap-2 text-xs bg-white rounded-lg border border-border px-3 py-2"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-brand mr-1.5">
                    [{log.locker?.code || "TỦ"} · {log.slotCode}]
                  </span>
                  <span className="text-foreground">{log.note}</span>
                </div>
                <span className="text-xs font-mono text-muted-foreground shrink-0">
                  {fmtTime(log.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
