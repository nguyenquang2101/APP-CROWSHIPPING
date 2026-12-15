"use client";
import { RetryLoad } from "@/components/ui/RetryLoad";

import { Workspace } from "@/components/Workspace";
import type { LucideIcon } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { LiveTrackingDashboard } from "@/components/LiveTrackingDashboard";
import type { AdminOverviewData } from "@/components/admin/types";

const AdminTabSkeleton = () => (
  <div className="space-y-3 py-4">
    <div className="h-24 rounded-2xl bg-secondary animate-pulse" />
    <div className="h-72 rounded-2xl bg-secondary animate-pulse" />
  </div>
);

const AdminBusinessTab = dynamic(
  () => import("@/components/admin/AdminBusinessTab").then((m) => m.AdminBusinessTab),
  { loading: AdminTabSkeleton }
);
const AdminLockersTab = dynamic(
  () => import("@/components/admin/AdminLockersTab").then((m) => m.AdminLockersTab),
  { loading: AdminTabSkeleton }
);
const AdminStudentsWalletTab = dynamic(
  () => import("@/components/admin/AdminStudentsWalletTab").then((m) => m.AdminStudentsWalletTab),
  { loading: AdminTabSkeleton }
);
const AdminIncidentsTab = dynamic(
  () => import("@/components/admin/AdminIncidentsTab").then((m) => m.AdminIncidentsTab),
  { loading: AdminTabSkeleton }
);
const AdminPartnersTab = dynamic(
  () => import("@/components/admin/AdminPartnersTab").then((m) => m.AdminPartnersTab),
  { loading: AdminTabSkeleton }
);
const AdminAiCenterTab = dynamic(
  () => import("@/components/admin/AdminAiCenterTab").then((m) => m.AdminAiCenterTab),
  { loading: AdminTabSkeleton }
);
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  BarChart3,
  Cpu,
  Users,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  Radio,
  Building2,
  Bot,
} from "lucide-react";

type AdminTab = "live" | "business" | "lockers" | "partners" | "students" | "incidents" | "ai";

export default function AdminWorkspace({ initialAccess }: { initialAccess: boolean }) {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(initialAccess);
  const [needsAdminAuth, setNeedsAdminAuth] = useState(!initialAccess);
  const [activeTab, setActiveTab] = useState<AdminTab>("live");
  const [toast, setToast] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setNeedsAdminAuth(true);
        setLoading(false);
        return;
      }
      const json = await res.json();
      if (res.ok) {
        setNeedsAdminAuth(false);
        setData(json);
      }
    } catch {
      // Keep the last successful snapshot during a brief network interruption.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialAccess) void loadOverview();
  }, [initialAccess, loadOverview]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 5500);
  }

  async function handleDemoAdmin() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "ADMIN" }),
      });
      if (!res.ok) {
        setLoading(false);
        return;
      }
      await loadOverview();
    } catch {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto max-w-7xl px-4 py-10 space-y-4">
          <div className="h-24 rounded-2xl bg-secondary animate-pulse" />
          <div className="h-96 rounded-2xl bg-secondary animate-pulse" />
        </div>
      </div>
    );
  }

  if (!data && !needsAdminAuth)
    return (
      <RetryLoad
        onRetry={() => {
          setLoading(true);
          void loadOverview();
        }}
      />
    );
  if (needsAdminAuth || !data) {
    return (
      <div className="min-h-screen bg-background">
        <main className="mx-auto max-w-lg px-4 py-14">
          <Card className="border-t-[3px] border-t-metro3">
            <CardContent className="p-6 text-center space-y-4">
              <div className="h-12 w-12 rounded-2xl bg-[var(--uw-metro3-bg)] text-metro3 flex items-center justify-center mx-auto border border-blue-200/80">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <h1 className="font-display text-xl font-bold text-foreground">Quản trị UniWay</h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Giám sát &amp; mở khóa từ xa 32 trạm tủ khóa Hà Nội, kiểm duyệt AI 3 làn, xác nhận
                chuyển khoản rút ví và phân xử tranh chấp 4 mốc ảnh.
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
                <Button onClick={handleDemoAdmin}>
                  <Sparkles className="h-4 w-4" />
                  Dùng thử quản trị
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
    id: AdminTab;
    label: string;
    icon: LucideIcon;
    badge?: number;
    liveDot?: boolean;
  }[] = [
    {
      id: "live",
      label: "Theo dõi đơn",
      icon: Radio,
      liveDot: true,
    },
    {
      id: "business",
      label: "Tổng quan",
      icon: BarChart3,
      badge: data.kpis.slaAlertCount,
    },
    {
      id: "lockers",
      label: "Quản lý tủ",
      icon: Cpu,
      badge: data.kpis.overdueCount,
    },
    {
      id: "partners",
      label: "Đối tác",
      icon: Building2,
      badge: data.providerStats?.length,
    },
    {
      id: "students",
      label: "Thẻ và rút tiền",
      icon: Users,
      badge: data.kpis.pendingKycCount + data.kpis.pendingWithdrawalsCount,
    },
    {
      id: "incidents",
      label: "Tranh chấp",
      icon: ShieldAlert,
      badge: data.kpis.openIncidentsCount,
    },
    {
      id: "ai",
      label: "Trung tâm AI",
      icon: Bot,
    },
  ];

  return (
    <div className="min-h-screen bg-background">
      <Workspace<AdminTab>
        label="Quản trị"
        name={data.admin.fullName}
        tools
        tabs={tabs}
        active={activeTab}
        onChange={setActiveTab}
        action={
          <Button variant="outline" onClick={loadOverview}>
            <RefreshCw size={17} />
            Làm mới
          </Button>
        }
      >
        {toast && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2 shadow-sm">
            <CheckCircle2 className="h-4 w-4 text-brand shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {/* Active Tab View */}
        {activeTab === "live" && <LiveTrackingDashboard portal="ADMIN" onToast={showToast} />}

        {activeTab === "business" && (
          <AdminBusinessTab
            data={data}
            onSwitchTab={(tab) => setActiveTab(tab)}
            onRefresh={loadOverview}
            onToast={showToast}
          />
        )}

        {activeTab === "lockers" && (
          <AdminLockersTab
            lockers={data.lockers}
            overdueOrders={data.overdueOrders}
            auditLogs={data.auditLogs}
            onRefresh={loadOverview}
            onToast={showToast}
          />
        )}

        {activeTab === "partners" && (
          <AdminPartnersTab
            providerStats={data.providerStats ?? []}
            pudoPartners={data.pudoPartners ?? []}
            lockers={data.lockers}
            onRefresh={loadOverview}
            onToast={showToast}
          />
        )}

        {activeTab === "students" && (
          <AdminStudentsWalletTab
            students={data.students}
            withdrawals={data.withdrawals}
            onRefresh={loadOverview}
            onToast={showToast}
          />
        )}

        {activeTab === "incidents" && (
          <AdminIncidentsTab
            incidents={data.incidents}
            onRefresh={loadOverview}
            onToast={showToast}
          />
        )}

        {activeTab === "ai" && (
          <AdminAiCenterTab
            students={data.students}
            withdrawals={data.withdrawals}
            incidents={data.incidents}
            onRefreshOverview={loadOverview}
            onToast={showToast}
          />
        )}
      </Workspace>
    </div>
  );
}
