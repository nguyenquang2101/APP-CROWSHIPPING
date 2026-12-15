"use client";

import { WorkTable, WorkRow } from "@/components/Workspace";
import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ORDER_STATUS_LABELS } from "@/lib/hanoi-constants";
import { formatVnd } from "@/lib/utils";
import { ChainOfCustodyTimeline } from "@/components/ChainOfCustodyTimeline";
import { OrderChatBox } from "@/components/OrderChatBox";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import type { MerchantOrderItem } from "./types";
import {
  QrCode,
  ArrowRight,
  ExternalLink,
  Copy,
  ShieldAlert,
  Camera,
  MessageSquare,
  LockOpen,
  GitBranch,
  RotateCcw,
  History,
  UserCheck,
  Truck,
  XCircle,
  RefreshCw,
} from "lucide-react";

interface MerchantOrdersTabProps {
  orders: MerchantOrderItem[];
  onOpenPrintModal: (order: MerchantOrderItem) => void;
  onQuickDeposit: (order: MerchantOrderItem) => Promise<void>;
  onOpenIncident: (order: MerchantOrderItem) => void;
  onOrderMutated?: (message: string) => Promise<void>;
}

function getTimelineStage(status: string): number {
  switch (status) {
    case "CREATED":
      return 0;
    case "DEPOSITED_ORIGIN":
    case "MATCHED":
      return 1;
    case "PICKED_UP":
      return 2;
    case "IN_TRANSIT":
    case "REROUTING_FALLBACK":
      return 3;
    case "DROPPED_OFF_DEST":
      return 4;
    case "COMPLETED":
      return 5;
    default:
      return 2;
  }
}

export function MerchantOrdersTab({
  orders,
  onOpenPrintModal,
  onQuickDeposit,
  onOpenIncident,
  onOrderMutated,
}: MerchantOrdersTabProps) {
  const [detailId, setDetailId] = useState<string | null>(null);
  const detailOrder = orders.find((o) => o.id === detailId);
  const [filter, setFilter] = useState<
    "ALL" | "CREATED" | "ACTIVE" | "READY" | "DONE" | "INCIDENT"
  >("ALL");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sealPreviewOrder, setSealPreviewOrder] = useState<MerchantOrderItem | null>(null);
  const [custodyOrder, setCustodyOrder] = useState<MerchantOrderItem | null>(null);
  const [busyDepositId, setBusyDepositId] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [chatOrder, setChatOrder] = useState<MerchantOrderItem | null>(null);

  async function handleCancelOrder(order: MerchantOrderItem) {
    const matchedAgeMin = order.matchedAt
      ? Math.floor((Date.now() - new Date(order.matchedAt).getTime()) / 60000)
      : 0;
    const hasMatchedStudent =
      order.status === "MATCHED" ||
      Boolean(order.legs?.some((l) => l.status === "MATCHED"));
    const confirmMsg =
      hasMatchedStudent && matchedAgeMin >= 2
        ? `Hủy đơn ${order.trackingCode}?\n\nLưu ý công bằng: Sinh viên đã nhận đơn từ ${matchedAgeMin} phút trước và đang di chuyển tới tủ, hệ thống sẽ trích 5.000đ bù công di chuyển cho sinh viên và hoàn phần tiền tạm giữ còn lại về Ví Cửa hàng.`
        : `Xác nhận hủy đơn ${order.trackingCode} và hoàn 100% tiền tạm giữ (${formatVnd(order.merchantFeeVnd)}) về Ví Cửa hàng?`;

    if (!window.confirm(confirmMsg)) return;
    setBusyActionId(order.id);
    try {
      const res = await fetch(`/api/merchant/orders/${order.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: "Cửa hàng chủ động hủy đơn trên Cổng Nhà bán hàng",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        alert(json.error || "Không thể hủy đơn hàng");
        return;
      }
      setDetailId(null);
      if (onOrderMutated) await onOrderMutated(json.message);
    } catch {
      alert("Lỗi kết nối máy chủ khi hủy đơn hàng.");
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleRequeueStale(order: MerchantOrderItem) {
    if (
      !window.confirm(
        `Sinh viên nhận đơn ${order.trackingCode} đã quá 30 phút chưa ghé tủ lấy hàng.\nMở lại đơn cho sinh viên trên chuyến tàu/xe kế tiếp?`
      )
    ) {
      return;
    }
    setBusyActionId(order.id);
    try {
      const res = await fetch(`/api/orders/${order.id}/requeue-stale`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        alert(json.error || "Chưa thể đổi sinh viên khác");
        return;
      }
      if (onOrderMutated) await onOrderMutated(json.message);
    } catch {
      alert("Lỗi kết nối khi mở lại đơn.");
    } finally {
      setBusyActionId(null);
    }
  }

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (filter === "CREATED") return o.status === "CREATED";
      if (filter === "ACTIVE")
        return ["DEPOSITED_ORIGIN", "MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"].includes(o.status);
      if (filter === "READY") return o.status === "DROPPED_OFF_DEST";
      if (filter === "DONE") return o.status === "COMPLETED";
      if (filter === "INCIDENT") return o.status === "INCIDENT";
      return true;
    });
  }, [orders, filter]);

  function copyCustomerLink(order: MerchantOrderItem) {
    const url = `${window.location.origin}/track/${order.recipientPickupToken}`;
    const text = `UniWay: Đơn ${order.trackingCode} (${order.itemTitle}) đã sẵn sàng tại tủ khóa ${order.dropoffLocker.name}. Mã OTP mở tủ 24/7: ${order.recipientOtp}. Theo dõi tại: ${url}`;
    navigator.clipboard?.writeText(text);
    setCopiedId(order.id);
    setTimeout(() => setCopiedId(null), 2500);
  }

  function openChat(order: MerchantOrderItem) {
    setChatOrder(order);
  }

  const timelineSteps = ["Nạp tủ đi", "Kiểm tra tem", "Đang giao", "Nạp tủ đích", "Khách đã nhận"];

  return (
    <div className="space-y-4">
      {/* Status Filters */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: "ALL", label: `Tất cả (${orders.length})` },
          { id: "CREATED", label: "Chờ gửi" },
          { id: "ACTIVE", label: "Đang giao" },
          { id: "READY", label: "Chờ khách lấy 24/7" },
          { id: "DONE", label: "Hoàn tất" },
          { id: "INCIDENT", label: "Sự cố / Bảo hiểm" },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id as typeof filter)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-transform ${
              filter === f.id
                ? "bg-brand text-white border-emerald-600 shadow-sm"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Chưa có đơn hàng nào ở trạng thái này.
          </CardContent>
        </Card>
      ) : (
        <WorkTable
          headings={["Mã đơn", "Trạng thái", "Điểm lấy → Điểm trả", "Khối lượng", "Phí gửi"]}
        >
          {filtered.map((order) => (
            <WorkRow
              key={order.id}
              onOpen={() => setDetailId(order.id)}
              cells={[
                <span key="id">
                  {order.trackingCode}
                  <small>{order.itemTitle}</small>
                </span>,
                ORDER_STATUS_LABELS[order.status]?.label ?? order.status,
                order.pickupLocker.shortName + " → " + order.dropoffLocker.shortName,
                order.weightKg.toLocaleString("vi-VN") + " kg",
                formatVnd(order.merchantFeeVnd),
              ]}
            />
          ))}
        </WorkTable>
      )}
      <ResponsiveSheet
        open={!!detailOrder}
        onClose={() => setDetailId(null)}
        title="Chi tiết đơn hàng"
        subtitle={detailOrder?.trackingCode}
        maxWidthClass="md:max-w-2xl"
      >
        {detailOrder &&
          (() => {
            const order = detailOrder;
            const stInfo = ORDER_STATUS_LABELS[order.status] ?? {
              label: order.status,
              color: "bg-slate-100 text-slate-700",
            };
            const stage = getTimelineStage(order.status);
            const saveAmt = Math.max(0, order.motorbikeCompareVnd - order.merchantFeeVnd);

            return (
              <Card key={order.id} className="overflow-hidden border-slate-200">
                <CardContent className="p-4 sm:p-5 space-y-4">
                  {/* Top Row */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-extrabold text-sm text-slate-900">
                          {order.trackingCode}
                        </span>
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${stInfo.color}`}
                        >
                          {stInfo.label}
                        </span>
                        <Badge variant="outline" className="text-xs">
                          {order.weightKg} kg · {order.sizeCm}
                        </Badge>
                      </div>
                      <p className="text-sm font-bold text-slate-800">{order.itemTitle}</p>
                      <p className="text-xs text-slate-600 flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-emerald-800">
                          [{order.pickupLocker.code}] {order.pickupLocker.shortName}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="font-semibold text-blue-800">
                          [{order.dropoffLocker.code}] {order.dropoffLocker.shortName}
                        </span>
                        <span className="text-muted-foreground">· {order.recommendedLine}</span>
                      </p>
                    </div>

                    <div className="text-right text-xs">
                      <p className="font-extrabold text-base text-slate-900">
                        {formatVnd(order.merchantFeeVnd)}
                      </p>
                      <p className="text-xs text-emerald-700 font-semibold">
                        Tiết kiệm {formatVnd(saveAmt)} so với xe máy
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Bảo hiểm {order.insurancePolicyNo}
                      </p>
                    </div>
                  </div>

                  {/* 5-Stage Real-Time Tracking Timeline */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {timelineSteps.map((lbl, idx) => {
                      const stepNo = idx + 1;
                      const reached = stage >= stepNo;
                      return (
                        <div
                          key={lbl}
                          className={`rounded-lg px-2 py-1.5 text-center text-xs sm:text-xs font-bold border ${
                            reached
                              ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                              : "bg-slate-50 border-slate-200 text-muted-foreground"
                          }`}
                        >
                          {reached ? "✓ " : `${stepNo}. `}
                          {lbl}
                        </div>
                      );
                    })}
                  </div>

                  {/* Student & Recipient Details */}
                  <div className="grid md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold uppercase text-muted-foreground">
                          Sinh viên vận chuyển (Ẩn danh SĐT)
                        </p>
                        {order.student ? (
                          <>
                            <p className="font-bold text-slate-800 mt-0.5">
                              {order.student.fullName} ({order.student.ratingAvg.toFixed(1)}★)
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {order.student.universityName || "Sinh viên đã xác thực"}
                            </p>
                          </>
                        ) : (
                          <p className="text-muted-foreground mt-0.5">
                            {order.status === "CREATED"
                              ? "Chờ Shop nạp tủ để đẩy lên Bảng tin ghép tuyến"
                              : "Đang hiển thị trên Bảng tin ghép chuyến Sinh viên..."}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col gap-1 shrink-0">
                        {order.sealPhotoUrl && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => setSealPreviewOrder(order)}
                          >
                            <Camera className="h-3 w-3 text-brand" />
                            Ảnh tem QR
                          </Button>
                        )}
                        {order.student && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs"
                            onClick={() => openChat(order)}
                          >
                            <MessageSquare className="h-3 w-3 text-blue-600" />
                            Chat ẩn danh
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl bg-blue-50/50 border border-blue-200/80 p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold uppercase text-blue-500">
                          Khách nhận cuối · tủ khóa 24/7
                        </p>
                        <p className="font-bold text-slate-900 mt-0.5">
                          {order.recipientName} ({order.recipientPhoneMasked})
                        </p>
                        <p className="text-xs text-blue-800 font-mono font-bold mt-0.5">
                          OTP mở tủ đích: {order.recipientOtp}
                          {order.dropoffSlotCode ? ` · Ngăn ${order.dropoffSlotCode}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-col gap-1 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs bg-white"
                          onClick={() => copyCustomerLink(order)}
                        >
                          <Copy className="h-3 w-3" />
                          {copiedId === order.id ? "Đã chép!" : "Gửi OTP"}
                        </Button>
                        <Button asChild size="sm" variant="secondary" className="h-7 text-xs">
                          <Link href={`/track/${order.recipientPickupToken}`} target="_blank">
                            <ExternalLink className="h-3 w-3" />
                            Trang khách
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap gap-2">
                      {order.status === "CREATED" && (
                        <Button
                          size="sm"
                          disabled={busyDepositId === order.id}
                          onClick={async () => {
                            setBusyDepositId(order.id);
                            try {
                              await onQuickDeposit(order);
                            } finally {
                              setBusyDepositId(null);
                            }
                          }}
                        >
                          <LockOpen className="h-3.5 w-3.5" />
                          {busyDepositId === order.id ? "Đang nạp tủ..." : "Xác nhận gửi tại tủ"}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setDetailId(null);
                          onOpenPrintModal(order);
                        }}
                      >
                        <QrCode className="h-3.5 w-3.5 text-brand" />
                        In tem và lấy mã gửi
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setCustodyOrder(order)}
                      >
                        <History className="h-3.5 w-3.5 text-blue-600" />
                        Lịch sử bàn giao
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openChat(order)}
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-brand" />
                        Chat ẩn danh
                      </Button>
                      {order.isRelay && (
                        <Badge className="bg-indigo-100 text-indigo-800 border-indigo-200">
                          <GitBranch className="h-3 w-3" />
                          Tiếp sức 2 chặng
                        </Badge>
                      )}
                      {order.isReturn && (
                        <Badge className="bg-amber-100 text-amber-800 border-amber-200">
                          <RotateCcw className="h-3 w-3" />
                          Hoàn/Trả
                        </Badge>
                      )}
                      {order.backupAssigned && (
                        <Badge className="bg-purple-100 text-purple-800 border-purple-200">
                          <Truck className="h-3 w-3" />
                          Giao dự phòng
                        </Badge>
                      )}
                      {order.proxyRecipientName && (
                        <Badge className="bg-teal-100 text-teal-800 border-teal-200">
                          <UserCheck className="h-3 w-3" />
                          Nhận hộ: {order.proxyRecipientName}
                        </Badge>
                      )}
                    </div>

                    {order.status !== "COMPLETED" && order.status !== "CANCELLED" && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(order.status === "MATCHED" ||
                          order.legs?.some((l) => l.status === "MATCHED")) &&
                          (!order.matchedAt ||
                            Date.now() - new Date(order.matchedAt).getTime() >= 30 * 60 * 1000) && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busyActionId === order.id}
                              onClick={() => void handleRequeueStale(order)}
                              className="text-xs border-amber-300 text-amber-900 hover:bg-amber-50"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Đổi SV khác (&gt;30p chưa lấy)
                            </Button>
                          )}
                        {["CREATED", "DEPOSITED_ORIGIN", "MATCHED"].includes(order.status) &&
                          !order.pickedUpAt &&
                          !order.legs?.some((l) =>
                            ["PICKED_UP", "IN_TRANSIT", "COMPLETED"].includes(l.status)
                          ) && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busyActionId === order.id}
                              onClick={() => void handleCancelOrder(order)}
                              className="text-xs border-red-200 text-red-700 hover:bg-red-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Hủy đơn &amp; Hoàn tạm giữ
                            </Button>
                          )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setDetailId(null);
                            onOpenIncident(order);
                          }}
                          className="text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Báo sự cố / Bảo hiểm
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })()}
      </ResponsiveSheet>
      <ResponsiveSheet
        open={!!sealPreviewOrder}
        onClose={() => setSealPreviewOrder(null)}
        title="Ảnh niêm phong"
        subtitle={sealPreviewOrder?.trackingCode}
      >
        {sealPreviewOrder && (
          <>
            <img
              src={sealPreviewOrder.sealPhotoUrl || "/demo/seal-verified.svg"}
              alt="Ảnh tem niêm phong"
              className="w-full rounded-xl border"
            />
            <p className="mt-4">
              Sinh viên đã kiểm tra tem {sealPreviewOrder.sealCode} trước khi lên tuyến{" "}
              {sealPreviewOrder.recommendedLine}.
            </p>
          </>
        )}
      </ResponsiveSheet>

      {/* Unified Chain of Custody Sheet */}
      <ResponsiveSheet
        open={Boolean(custodyOrder)}
        onClose={() => setCustodyOrder(null)}
        title={`Lịch sử bàn giao · ${custodyOrder?.trackingCode ?? ""}`}
        subtitle={custodyOrder?.itemTitle}
        maxWidthClass="md:max-w-xl"
      >
        {custodyOrder && <ChainOfCustodyTimeline order={custodyOrder} />}
      </ResponsiveSheet>

      {/* Anonymous Chat Responsive Sheet */}
      <ResponsiveSheet
        open={Boolean(chatOrder)}
        onClose={() => setChatOrder(null)}
        title={`Chat ẩn danh · ${chatOrder?.trackingCode ?? ""}`}
        subtitle="Nhắn tin nội bộ giữa Shop – Sinh viên – Admin (ẩn SĐT 100%)"
      >
        {chatOrder && <OrderChatBox orderId={chatOrder.id} currentRole="MERCHANT" />}
      </ResponsiveSheet>
    </div>
  );
}
