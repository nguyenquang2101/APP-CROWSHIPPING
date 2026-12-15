"use client";

import React, { useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
  PieChart,
  Pie,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChainOfCustodyTimeline } from "@/components/ChainOfCustodyTimeline";
import { OrderChatBox } from "@/components/OrderChatBox";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import { ORDER_STATUS_LABELS } from "@/lib/hanoi-constants";
import { formatVnd } from "@/lib/utils";
import type { AdminOverviewData, AdminRecentOrder } from "./types";
import {
  Package,
  TrendingUp,
  Wallet,
  CheckCircle2,
  Leaf,
  Train,
  AlertTriangle,
  Clock,
  Truck,
  History,
  MessageSquare,
  GitBranch,
  RotateCcw,
} from "lucide-react";

interface AdminBusinessTabProps {
  data: AdminOverviewData;
  onSwitchTab: (tab: "business" | "lockers" | "students" | "incidents") => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function AdminBusinessTab({ data, onSwitchTab, onRefresh, onToast }: AdminBusinessTabProps) {
  const { kpis, lineBreakdown } = data;
  const slaAlerts = data.slaAlerts ?? [];
  const recentOrders = data.recentOrders ?? [];
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [custodyOrder, setCustodyOrder] = useState<AdminRecentOrder | null>(null);
  const [chatOrder, setChatOrder] = useState<AdminRecentOrder | null>(null);

  async function handleBackupDispatch(orderId: string) {
    setDispatchingId(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/backup-dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courierName: "Đội Điều phối Dự phòng UniWay Express Hà Nội",
        }),
      });
      const json = await res.json();
      if (res.ok) {
        onToast(json.message);
        await onRefresh();
      } else {
        alert(json.error || "Không thể điều phối Đối tác Dự phòng");
      }
    } finally {
      setDispatchingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* 4 Core Startup Business KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200">
          <CardContent className="p-4 flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Tổng đơn hàng toàn mạng</p>
              <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
                {kpis.totalOrders}
              </p>
              <p className="text-xs text-emerald-700 font-semibold mt-1">
                Tại {kpis.activeLockers} trạm tủ khóa HN
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-100 text-slate-700">
              <Package className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardContent className="p-4 flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-emerald-800">Doanh thu phí nền tảng</p>
              <p className="text-2xl sm:text-3xl font-extrabold text-emerald-700 mt-1">
                {formatVnd(kpis.platformRevenueVnd)}
              </p>
              <p className="text-xs text-emerald-700 mt-1">Phí hạ tầng tủ khóa &amp; bảo hiểm</p>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-700">
              <TrendingUp className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-blue-200 bg-blue-50/40">
          <CardContent className="p-4 flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-blue-800">Tổng thù lao đã trả SV</p>
              <p className="text-2xl sm:text-3xl font-extrabold text-blue-700 mt-1">
                {formatVnd(kpis.totalStudentRewardsVnd)}
              </p>
              <p className="text-xs text-blue-700 mt-1">Cộng trực tiếp vào Ví Sinh viên</p>
            </div>
            <div className="p-2.5 rounded-xl bg-blue-100 text-blue-700">
              <Wallet className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="p-4 flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-amber-900">Tỷ lệ ghép đơn thành công</p>
              <p className="text-2xl sm:text-3xl font-extrabold text-amber-700 mt-1">
                {kpis.matchSuccessRatePct}%
              </p>
              <p className="text-xs text-amber-800 mt-1">Đơn được SV nhận &amp; hoàn tất</p>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-100 text-amber-700">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Operational Action Queue Strip */}
      <div className="grid sm:grid-cols-3 gap-3 text-xs">
        <button
          type="button"
          onClick={() => onSwitchTab("lockers")}
          className="text-left rounded-2xl border border-orange-200 bg-orange-50/70 hover:bg-orange-100/70 p-3.5 transition flex items-center justify-between"
        >
          <div>
            <p className="font-bold text-orange-950 flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-orange-800" />
              Đơn lưu tủ quá hạn (&gt;24h)
            </p>
            <p className="text-orange-800 mt-0.5">Cần nhắc khách / Mở khóa từ xa</p>
          </div>
          <span className="text-xl font-extrabold text-orange-700">{kpis.overdueCount}</span>
        </button>

        <button
          type="button"
          onClick={() => onSwitchTab("students")}
          className="text-left rounded-2xl border border-blue-200 bg-blue-50/70 hover:bg-blue-100/70 p-3.5 transition flex items-center justify-between"
        >
          <div>
            <p className="font-bold text-blue-950">Hồ sơ SV &amp; Rút tiền chờ duyệt</p>
            <p className="text-blue-800 mt-0.5">
              {kpis.pendingKycCount} thẻ SV · {kpis.pendingWithdrawalsCount} lệnh rút tiền
            </p>
          </div>
          <span className="text-xl font-extrabold text-blue-700">
            {kpis.pendingKycCount + kpis.pendingWithdrawalsCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSwitchTab("incidents")}
          className="text-left rounded-2xl border border-red-200 bg-red-50/70 hover:bg-red-100/70 p-3.5 transition flex items-center justify-between"
        >
          <div>
            <p className="font-bold text-red-950">Ticket Sự cố &amp; Bảo hiểm mở</p>
            <p className="text-red-800 mt-0.5">Đối chiếu tem niêm phong &amp; chi trả</p>
          </div>
          <span className="text-xl font-extrabold text-red-700">{kpis.openIncidentsCount}</span>
        </button>
      </div>

      {/* Backup SLA Alert Panel (> 2h waiting without Student match) */}
      <Card
        className={
          slaAlerts.length > 0
            ? "border-rose-300 bg-rose-50/40"
            : "border-emerald-200 bg-emerald-50/30"
        }
      >
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2 text-slate-900">
                <Clock
                  className={`h-5 w-5 ${slaAlerts.length > 0 ? "text-rose-600" : "text-brand"}`}
                />
                Đơn chờ quá 2 giờ
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Đảm bảo cam kết 100% đơn không bị treo tại tủ khóa nếu vượt ngưỡng ghép chuyến 120
                phút.
              </CardDescription>
            </div>
            <Badge
              className={slaAlerts.length > 0 ? "bg-rose-600 text-white" : "bg-brand text-white"}
            >
              {slaAlerts.length > 0
                ? `${slaAlerts.length} đơn cần điều phối Backup`
                : "SLA 100% An toàn"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {slaAlerts.length === 0 ? (
            <p className="text-xs text-emerald-800 font-medium">
              Tuyệt vời! Hiện không có đơn hàng nào chờ ghép quá 2 giờ chưa có đối tác nhận.
            </p>
          ) : (
            slaAlerts.map((alertItem) => {
              const hrs = Math.floor(alertItem.waitingMinutes / 60);
              const mins = alertItem.waitingMinutes % 60;
              return (
                <div
                  key={alertItem.id}
                  className="rounded-xl border border-rose-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-extrabold text-slate-900">
                        {alertItem.trackingCode}
                      </span>
                      <Badge className="bg-rose-100 text-rose-800 border-rose-200">
                        Chờ {hrs}g {mins}p (quá 2 giờ)
                      </Badge>
                      {alertItem.isRelay && (
                        <Badge className="bg-indigo-100 text-indigo-800 border-indigo-200">
                          <GitBranch className="h-3 w-3" />
                          Tiếp sức 2 chặng
                        </Badge>
                      )}
                      {alertItem.isReturn && (
                        <Badge className="bg-amber-100 text-amber-800 border-amber-200">
                          <RotateCcw className="h-3 w-3" />
                          Hoàn trả
                        </Badge>
                      )}
                    </div>
                    <p className="font-semibold text-slate-800">{alertItem.itemTitle}</p>
                    <p className="text-xs text-muted-foreground">
                      {alertItem.pickupLockerName} ({alertItem.pickupLockerCode} · Ngăn{" "}
                      {alertItem.pickupSlotCode || "M01"}) → {alertItem.dropoffLockerName} (
                      {alertItem.dropoffLockerCode}) · {alertItem.weightKg} kg
                    </p>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    disabled={dispatchingId === alertItem.id}
                    onClick={() => void handleBackupDispatch(alertItem.id)}
                    className="bg-rose-600 hover:bg-rose-700 text-white font-bold shrink-0"
                  >
                    <Truck className="h-4 w-4" />
                    {dispatchingId === alertItem.id
                      ? "Đang điều phối..."
                      : "Điều phối Đối tác Dự phòng (Backup Courier)"}
                  </Button>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Charts Row: Orders by Transit Line + CO2 Environmental Impact */}
      <div className="grid lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Train className="h-5 w-5 text-brand" />
              Phân bổ Đơn hàng theo Tuyến Vận tải (Metro 2A / Metro 3 / Xe buýt)
            </CardTitle>
            <CardDescription className="text-xs">
              Số lượng đơn hàng vận chuyển qua từng mạng lưới giao thông công cộng Hà Nội
            </CardDescription>
          </CardHeader>
          <CardContent className="h-[290px] pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={lineBreakdown} margin={{ top: 10, right: 16, left: -12, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#334155" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#64748b" }} />
                <Tooltip
                  formatter={(value: number) => [`${value} đơn`, "Số lượng đơn"]}
                  contentStyle={{ borderRadius: 12, fontSize: 12 }}
                />
                <Bar dataKey="orders" radius={[8, 8, 0, 0]} maxBarSize={64}>
                  {lineBreakdown.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5 border-emerald-200 bg-white">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2 text-emerald-950">
                <Leaf className="h-5 w-5 text-brand" />
                Tác động Giảm phát thải CO₂
              </CardTitle>
              <Badge variant="metro2a">{kpis.totalCo2SavedKg} kg CO₂</Badge>
            </div>
            <CardDescription className="text-xs">
              Tỷ trọng đóng góp cắt giảm phát thải CO₂ theo từng tuyến vận tải xanh
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="h-[190px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={lineBreakdown}
                    dataKey="co2Kg"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={78}
                    paddingAngle={4}
                  >
                    {lineBreakdown.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: number) => [`${value} kg CO₂`, "Cắt giảm"]}
                    contentStyle={{ borderRadius: 12, fontSize: 12 }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-1.5 text-xs">
              {lineBreakdown.map((b) => (
                <div
                  key={b.name}
                  className="flex items-center justify-between rounded-lg bg-white border border-slate-200/80 px-3 py-1.5"
                >
                  <span className="flex items-center gap-2 font-semibold text-slate-700">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: b.color }}
                    />
                    {b.name}
                  </span>
                  <span className="text-slate-600">
                    <b>{b.orders} đơn</b> · <b className="text-emerald-700">{b.co2Kg} kg CO₂</b> ·{" "}
                    {formatVnd(b.revenueVnd)}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
      {/* Unified Chain of Custody & Anonymous Chat Order Monitor */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <History className="h-5 w-5 text-blue-600" />
            Giám sát Chuỗi lưu ký &amp; Chat ẩn danh vận đơn gần đây ({recentOrders.length})
          </CardTitle>
          <CardDescription className="text-xs">
            Đồng bộ thời gian thực cùng cổng Nhà bán hàng và trang Khách nhận /track — hỗ trợ can
            thiệp điều phối nhanh khi cần.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                <tr>
                  <th className="py-2.5 px-3">Mã vận đơn</th>
                  <th className="py-2.5 px-3">Tuyến &amp; Trạng thái</th>
                  <th className="py-2.5 px-3">Shop / Sinh viên</th>
                  <th className="py-2.5 px-3 text-right">Thao tác điều phối</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {recentOrders.slice(0, 12).map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-extrabold text-slate-900">
                          {o.trackingCode}
                        </span>
                        {o.isRelay && (
                          <span className="text-xs font-bold bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded">
                            2 chặng
                          </span>
                        )}
                        {o.isReturn && (
                          <span className="text-xs font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">
                            Hoàn trả
                          </span>
                        )}
                        {o.backupAssigned && (
                          <span className="text-xs font-bold bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded">
                            Backup
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground truncate max-w-[200px]">
                        {o.itemTitle}
                      </p>
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-800">
                        {o.pickupLocker.shortName}
                        {o.transferLocker ? ` → ${o.transferLocker.shortName}` : ""} →{" "}
                        {o.dropoffLocker.shortName}
                      </p>
                      <Badge variant="outline" className="mt-0.5 text-xs">
                        {ORDER_STATUS_LABELS[o.status]?.label || o.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">
                      <p className="font-semibold text-slate-800">
                        {o.merchant.shopName || o.merchant.fullName}
                      </p>
                      <p>
                        {o.backupAssigned
                          ? `Backup: ${o.backupCourierName}`
                          : o.student
                            ? `SV: ${o.student.fullName}`
                            : "Chưa ghép SV"}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => setCustodyOrder(o)}
                        >
                          <History className="h-3 w-3 text-blue-600" />
                          Chuỗi lưu ký
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => setChatOrder(o)}
                        >
                          <MessageSquare className="h-3 w-3 text-brand" />
                          Chat
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <ResponsiveSheet
        open={Boolean(custodyOrder)}
        onClose={() => setCustodyOrder(null)}
        title={`Chuỗi lưu ký Admin · ${custodyOrder?.trackingCode ?? ""}`}
        subtitle={custodyOrder?.itemTitle}
        maxWidthClass="md:max-w-xl"
      >
        {custodyOrder && <ChainOfCustodyTimeline order={custodyOrder} />}
      </ResponsiveSheet>

      <ResponsiveSheet
        open={Boolean(chatOrder)}
        onClose={() => setChatOrder(null)}
        title={`Chat điều phối ẩn danh · ${chatOrder?.trackingCode ?? ""}`}
        subtitle="Admin hỗ trợ trực tiếp Shop & Sinh viên (ẩn SĐT 100%)"
      >
        {chatOrder && <OrderChatBox orderId={chatOrder.id} currentRole="ADMIN" />}
      </ResponsiveSheet>
    </div>
  );
}
