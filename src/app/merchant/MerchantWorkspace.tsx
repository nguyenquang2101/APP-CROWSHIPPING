"use client";
import { RetryLoad } from "@/components/ui/RetryLoad";

import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import { Workspace } from "@/components/Workspace";
import type { LucideIcon } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { LiveTrackingDashboard } from "@/components/LiveTrackingDashboard";
import { MerchantOnboardingLayer } from "@/components/onboarding/MerchantOnboardingLayer";
import type { MerchantDashboardData, MerchantOrderItem } from "@/components/merchant/types";

const TabSkeleton = () => (
  <div className="space-y-3 py-4">
    <div className="h-24 rounded-2xl bg-secondary animate-pulse" />
    <div className="h-64 rounded-2xl bg-secondary animate-pulse" />
  </div>
);

const CreateOrderTab = dynamic(
  () => import("@/components/merchant/CreateOrderTab").then((m) => m.CreateOrderTab),
  { loading: TabSkeleton }
);
const BulkCsvTab = dynamic(
  () => import("@/components/merchant/BulkCsvTab").then((m) => m.BulkCsvTab),
  { loading: TabSkeleton }
);
const IntegrationsTab = dynamic(
  () => import("@/components/merchant/IntegrationsTab").then((m) => m.IntegrationsTab),
  { loading: TabSkeleton }
);
const MerchantOrdersTab = dynamic(
  () => import("@/components/merchant/MerchantOrdersTab").then((m) => m.MerchantOrdersTab),
  { loading: TabSkeleton }
);
const MerchantWalletTab = dynamic(
  () => import("@/components/merchant/MerchantWalletTab").then((m) => m.MerchantWalletTab),
  { loading: TabSkeleton }
);
const MerchantIncidentsTab = dynamic(
  () => import("@/components/merchant/MerchantIncidentsTab").then((m) => m.MerchantIncidentsTab),
  { loading: TabSkeleton }
);
const PrintSealModal = dynamic(
  () => import("@/components/merchant/PrintSealModal").then((m) => m.PrintSealModal),
  { ssr: false }
);
import type { MapLocker } from "@/components/map/HanoiTransitMap";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/utils";
import {
  Store,
  PackagePlus,
  Truck,
  Wallet,
  ShieldAlert,
  Sparkles,
  CheckCircle2,
  FileSpreadsheet,
  Webhook,
  Radio,
} from "lucide-react";

type MerchantTab = "live" | "create" | "bulk" | "orders" | "wallet" | "integrations" | "incidents";

export default function MerchantWorkspace({
  initialAccess,
  allowDemoPhotos,
}: {
  initialAccess: boolean;
  allowDemoPhotos: boolean;
}) {
  const [data, setData] = useState<MerchantDashboardData | null>(null);
  const [lockers, setLockers] = useState<MapLocker[]>([]);
  const [loading, setLoading] = useState(initialAccess);
  const [needsMerchantAuth, setNeedsMerchantAuth] = useState(!initialAccess);
  const [activeTab, setActiveTab] = useState<MerchantTab>("live");
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [printOrder, setPrintOrder] = useState<MerchantOrderItem | null>(null);
  const [incidentOrder, setIncidentOrder] = useState<MerchantOrderItem | null>(null);
  const [incidentType, setIncidentType] = useState("DAMAGED_SEAL");
  const [incidentDesc, setIncidentDesc] = useState("");
  const [submittingIncident, setSubmittingIncident] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [dashRes, lockerRes] = await Promise.all([
        fetch("/api/merchant/dashboard", { cache: "no-store" }),
        fetch("/api/lockers", { cache: "no-store" }),
      ]);
      if (dashRes.status === 401 || dashRes.status === 403) {
        setNeedsMerchantAuth(true);
        setLoading(false);
        return;
      }
      const dashJson = await dashRes.json();
      const lockerJson = await lockerRes.json();
      if (dashRes.ok) {
        if (dashJson.user?.role !== "MERCHANT" && dashJson.user?.role !== "ADMIN") {
          setNeedsMerchantAuth(true);
        } else {
          setNeedsMerchantAuth(false);
          setData(dashJson);
        }
      }
      if (lockerRes.ok) {
        setLockers(lockerJson.lockers ?? []);
      }
    } catch {
      // Keep the last successful snapshot during a brief network interruption.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialAccess) void loadData();
  }, [initialAccess, loadData]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 5500);
  }, []);

  const handleSwitchToCreate = useCallback(() => {
    setActiveTab("create");
  }, []);

  async function handleDemoMerchant() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "MERCHANT" }),
      });
      if (!res.ok) {
        setLoading(false);
        return;
      }
      await loadData();
    } catch {
      setLoading(false);
    }
  }

  async function handleQuickDeposit(order: MerchantOrderItem) {
    // Open Mốc 1 Photo Capture & Seal Modal so Merchant always records Stage 1 photo proof
    setPrintOrder(order);
  }

  async function handleFileIncident(e: React.FormEvent) {
    e.preventDefault();
    if (!incidentOrder) return;
    setSubmittingIncident(true);
    try {
      const res = await fetch("/api/incidents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: incidentOrder.id,
          type: incidentType,
          description: incidentDesc,
          sealIntact: incidentType === "LOCKER_FAULT" || incidentType === "DELAY_TRANSIT",
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setIncidentOrder(null);
        setIncidentDesc("");
        showToast(json.message);
        await loadData();
        setActiveTab("incidents");
      } else {
        alert(json.error || "Không thể gửi yêu cầu bảo hiểm");
      }
    } finally {
      setSubmittingIncident(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto max-w-6xl px-4 py-10 space-y-4">
          <div className="h-24 rounded-2xl bg-secondary animate-pulse" />
          <div className="h-80 rounded-2xl bg-secondary animate-pulse" />
        </div>
      </div>
    );
  }

  if (!data && !needsMerchantAuth)
    return (
      <RetryLoad
        onRetry={() => {
          setLoading(true);
          void loadData();
        }}
      />
    );
  if (needsMerchantAuth || !data) {
    return (
      <div className="min-h-screen bg-background">
        <main className="mx-auto max-w-lg px-4 py-14">
          <Card className="border-t-[3px] border-t-bushub">
            <CardContent className="p-6 text-center space-y-4">
              <div className="h-12 w-12 rounded-2xl bg-[var(--uw-bus-bg)] text-bushub flex items-center justify-center mx-auto border border-orange-200/80">
                <Store className="h-6 w-6" />
              </div>
              <h1 className="font-display text-xl font-bold text-foreground">Đăng nhập cửa hàng</h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Tạo đơn gửi tủ khóa, in tem niêm phong QR và theo dõi từng chặng Metro đến khi khách
                lấy hàng.
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
                <Button onClick={handleDemoMerchant}>
                  <Sparkles className="h-4 w-4" />
                  Dùng thử cửa hàng
                </Button>
                <Button asChild variant="outline">
                  <Link href="/login">Tới trang Đăng nhập</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  const tabs: {
    id: MerchantTab;
    label: string;
    icon: LucideIcon;
    badge?: number;
    liveDot?: boolean;
  }[] = [
    { id: "live", label: "Theo dõi đơn", icon: Radio, liveDot: true },
    { id: "create", label: "Tạo đơn mới", icon: PackagePlus },
    { id: "bulk", label: "Nhập từ CSV", icon: FileSpreadsheet },
    { id: "orders", label: "Đơn và tem QR", icon: Truck, badge: data.orders.length },
    { id: "wallet", label: "Ví cửa hàng", icon: Wallet },
    { id: "integrations", label: "Kết nối", icon: Webhook },
    {
      id: "incidents",
      label: "Sự cố và bảo hiểm",
      icon: ShieldAlert,
      badge: data.incidents.length,
    },
  ];

  return (
    <div className="min-h-screen bg-background">
      <Workspace<MerchantTab>
        label="Cửa hàng"
        name={data.user.shopName || data.user.fullName}
        tools
        tabs={tabs}
        active={activeTab}
        onChange={setActiveTab}
        action={
          activeTab === "create" ? null : (
            <Button onClick={() => setActiveTab("create")}>
              <PackagePlus size={17} />
              Tạo đơn
            </Button>
          )
        }
      >
        {data.user.shopAddress && (
          <p className="text-xs text-muted-foreground">{data.user.shopAddress}</p>
        )}
        <div className="uw-stats">
          <div>
            Số dư gửi hàng<strong>{formatVnd(data.user.walletBalance)}</strong>
          </div>
          <div>
            Đang giao / Chờ lấy
            <strong>
              {data.summary.inProgress} / {data.summary.readyForRecipient}
            </strong>
          </div>
          <div>
            Tiết kiệm so với xe máy<strong>{formatVnd(data.summary.totalSavedVsMotorbike)}</strong>
          </div>
          <div>
            CO₂ giảm ước tính<strong>{data.summary.totalCo2Saved} kg</strong>
          </div>
        </div>
        {toast && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2 shadow-sm">
            <CheckCircle2 className="h-4 w-4 text-brand shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {/* Tab Views */}
        {activeTab === "live" && <LiveTrackingDashboard portal="MERCHANT" onToast={showToast} />}

        {activeTab === "create" && (
          <CreateOrderTab
            lockers={lockers}
            walletBalance={data.user.walletBalance}
            allowDemoPhotos={allowDemoPhotos}
            onCreated={async (order, message) => {
              showToast(message);
              await loadData();
              setPrintOrder(order);
              setActiveTab("orders");
            }}
          />
        )}

        {activeTab === "bulk" && (
          <BulkCsvTab
            walletBalance={data.user.walletBalance}
            onBulkCreated={async (message) => {
              showToast(message);
              await loadData();
              setActiveTab("orders");
            }}
          />
        )}

        {activeTab === "orders" && (
          <MerchantOrdersTab
            orders={data.orders}
            onOpenPrintModal={(o) => setPrintOrder(o)}
            onQuickDeposit={handleQuickDeposit}
            onOrderMutated={async (msg) => {
              showToast(msg);
              await loadData();
            }}
            onOpenIncident={(o) => {
              setIncidentOrder(o);
              setIncidentType("LOCKER_FAULT");
            }}
          />
        )}

        {activeTab === "wallet" && (
          <MerchantWalletTab
            data={data}
            onTopupSuccess={async (msg) => {
              showToast(msg);
              await loadData();
            }}
          />
        )}

        {activeTab === "integrations" && <IntegrationsTab onToast={showToast} />}

        {activeTab === "incidents" && <MerchantIncidentsTab incidents={data.incidents} />}
      </Workspace>

      <MerchantOnboardingLayer
        userId={data.user.id}
        onSwitchToCreate={handleSwitchToCreate}
        onShowToast={showToast}
      />

      {/* Printable QR Seal & Origin Deposit Modal */}
      {printOrder && (
        <PrintSealModal
          allowDemoPhotos={allowDemoPhotos}
          order={printOrder}
          onClose={() => setPrintOrder(null)}
          onDeposited={async (msg) => {
            showToast(msg);
            await loadData();
          }}
        />
      )}

      <ResponsiveSheet
        open={!!incidentOrder}
        onClose={() => setIncidentOrder(null)}
        title={"Báo sự cố · " + (incidentOrder?.trackingCode ?? "")}
        subtitle={
          incidentOrder
            ? "Bảo hiểm " +
              incidentOrder.insurancePolicyNo +
              " · " +
              formatVnd(incidentOrder.declaredValueVnd)
            : undefined
        }
      >
        {incidentOrder && (
          <form onSubmit={handleFileIncident} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Loại sự cố</label>
              <select
                value={incidentType}
                onChange={(e) => setIncidentType(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
              >
                <option value="LOCKER_FAULT">Lỗi tủ không nhận mã / kẹt ngăn</option>
                <option value="DAMAGED_SEAL">Hộp hàng móp méo / nghi rách tem niêm phong</option>
                <option value="PARCEL_LOST">Quá hạn chưa tới tủ đích / thất lạc</option>
                <option value="DELAY_TRANSIT">Chậm giao trên tuyến xe buýt hoặc Metro</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Mô tả chi tiết để Ban Điều phối thẩm định *
              </label>
              <textarea
                required
                rows={3}
                value={incidentDesc}
                onChange={(e) => setIncidentDesc(e.target.value)}
                placeholder="Mô tả sự cố thực tế và yêu cầu hỗ trợ bảo hiểm..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => setIncidentOrder(null)}
              >
                Đóng
              </Button>
              <Button type="submit" disabled={submittingIncident} className="flex-1">
                {submittingIncident ? "Đang gửi..." : "Gửi hồ sơ bảo hiểm"}
              </Button>
            </div>
          </form>
        )}
      </ResponsiveSheet>
    </div>
  );
}
