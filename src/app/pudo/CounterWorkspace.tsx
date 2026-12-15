"use client";
import { RetryLoad } from "@/components/ui/RetryLoad";

import { Workspace, WorkRow, WorkTable } from "@/components/Workspace";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatVnd } from "@/lib/utils";
import {
  Store,
  QrCode,
  Wallet,
  PackageCheck,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  MapPin,
  Clock,
} from "lucide-react";

interface PudoStation {
  id: string;
  code: string;
  name: string;
  shortName: string;
  address: string;
  district: string;
  slotFeeVnd: number;
  operatingHours: string;
}

interface PudoOrder {
  id: string;
  trackingCode: string;
  itemTitle: string;
  weightKg: number;
  status: string;
  isRelay?: boolean;
  recipientName: string;
  pickupLockerId: string;
  dropoffLockerId: string;
  transferLockerId?: string | null;
  fallbackLockerId?: string | null;
  pickupLocker: { id: string; code: string; shortName: string };
  dropoffLocker: { id: string; code: string; shortName: string };
  transferLocker?: { id: string; code: string; shortName: string } | null;
  merchant: { shopName: string | null; fullName: string };
  student: { fullName: string } | null;
}

interface PudoTx {
  id: string;
  amountVnd: number;
  description: string;
  createdAt: string;
}

interface PudoDashboardData {
  partner: {
    fullName: string;
    email: string;
    shopName: string | null;
    shopAddress: string | null;
    walletBalance: number;
  };
  stations: PudoStation[];
  storedAtCounter: PudoOrder[];
  incomingForCustody: PudoOrder[];
  transactions: PudoTx[];
  summary: {
    stationCount: number;
    storedCount: number;
    incomingCount: number;
    handoverCount: number;
    totalCommissionEarned: number;
  };
}

export default function CounterWorkspace({ initialAccess }: { initialAccess: boolean }) {
  const [data, setData] = useState<PudoDashboardData | null>(null);
  const [loading, setLoading] = useState(initialAccess);
  const [needsAuth, setNeedsAuth] = useState(!initialAccess);
  const [stationCode, setStationCode] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [busyAction, setBusyAction] = useState<"RECEIVE_CUSTODY" | "RELEASE_HANDOVER" | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"stored" | "incoming" | "wallet">("stored");

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/pudo/dashboard", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setNeedsAuth(true);
        setLoading(false);
        return;
      }
      const json = (await res.json()) as PudoDashboardData;
      if (res.ok) {
        setNeedsAuth(false);
        setData(json);
        if (json.stations.length > 0) {
          setStationCode((prev) => prev || json.stations[0].code);
        }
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

  async function handleQuickPudoLogin() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "PUDO_PARTNER" }),
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: "Không thể chuyển sang tài khoản dùng thử Quầy PUDO." });
        return;
      }
      await loadData();
    } catch {
      setFeedback({ ok: false, text: "Lỗi kết nối khi đăng nhập Quầy PUDO." });
    } finally {
      setLoading(false);
    }
  }

  async function handleHandover(actionType: "RECEIVE_CUSTODY" | "RELEASE_HANDOVER") {
    if (!stationCode || !codeInput.trim()) {
      setFeedback({ ok: false, text: "Vui lòng chọn điểm quầy và nhập mã đơn / mã QR / OTP." });
      return;
    }
    setBusyAction(actionType);
    setFeedback(null);
    try {
      const res = await fetch("/api/pudo/handover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stationCode,
          actionType,
          codeInput: codeInput.trim(),
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setFeedback({ ok: true, text: json.message });
        setCodeInput("");
        await loadData();
      } else {
        setFeedback({ ok: false, text: json.error || "Không thể xác nhận thao tác" });
      }
    } finally {
      setBusyAction(null);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto max-w-4xl px-4 py-8 space-y-4">
          <div className="h-28 rounded-xl bg-white border border-border animate-pulse" />
          <div className="h-64 rounded-xl bg-white border border-border animate-pulse" />
        </div>
      </div>
    );
  }

  if (!data && !needsAuth)
    return (
      <RetryLoad
        onRetry={() => {
          setLoading(true);
          void loadData();
        }}
      />
    );
  if (needsAuth || !data) {
    return (
      <div className="min-h-screen bg-background">
        <main className="mx-auto max-w-lg px-4 py-14">
          <Card>
            <CardContent className="p-6 text-center space-y-4">
              <div className="h-12 w-12 rounded-xl bg-brand-soft text-brand flex items-center justify-center mx-auto">
                <Store className="h-6 w-6" strokeWidth={1.85} />
              </div>
              <h1 className="text-xl font-bold text-foreground">Đăng nhập điểm ký gửi</h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Dành cho quán photo, cà phê và cửa hàng tiện lợi cổng trường đại học: quét QR nhận
                giữ &amp; bàn giao gói hàng nhỏ gọn, tự động cộng ngay{" "}
                <strong className="text-foreground">2.000đ hoa hồng/lượt</strong>.
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
                <Button size="lg" onClick={handleQuickPudoLogin}>
                  Dùng thử điểm ký gửi
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="/login">Đăng nhập tài khoản khác</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  const queue =
    activeTab === "stored"
      ? data.storedAtCounter
      : activeTab === "incoming"
        ? data.incomingForCustody
        : [];
  const selected = queue.find((o) => o.id === selectedId);
  const activeStation = data.stations.find((s) => s.code === stationCode) ?? data.stations[0];

  return (
    <div className="min-h-screen bg-background pb-16">
      <Workspace<"stored" | "incoming" | "wallet">
        name={data.partner.shopName || data.partner.fullName}
        label="Điểm ký gửi"
        tabs={[
          {
            id: "stored",
            label: "Đang giữ",
            icon: PackageCheck,
            badge: data.storedAtCounter.length,
          },
          {
            id: "incoming",
            label: "Sắp tới quầy",
            icon: Clock,
            badge: data.incomingForCustody.length,
          },
          { id: "wallet", label: "Hoa hồng", icon: Wallet, badge: data.transactions.length },
        ]}
        active={activeTab}
        onChange={setActiveTab}
        action={
          <Button variant="outline" onClick={() => void loadData()}>
            <RefreshCw size={16} /> Làm mới
          </Button>
        }
      >
        <p className="break-words text-xs text-muted-foreground">
          {data.partner.shopAddress} · {data.partner.email}
        </p>
        <div className="uw-stats">
          <div>
            Đang giữ<strong>{data.summary.storedCount} gói</strong>
          </div>
          <div>
            Sắp tới quầy<strong>{data.summary.incomingCount} gói</strong>
          </div>
          <div>
            Hoa hồng đã nhận<strong>{formatVnd(data.summary.totalCommissionEarned)}</strong>
          </div>
          <div>
            Số dư khả dụng<strong>{formatVnd(data.partner.walletBalance)}</strong>
          </div>
        </div>
        {/* Main 2-Action QR Handover Card */}
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-brand" strokeWidth={1.85} />
              <span>Nhận giữ và bàn giao</span>
            </CardTitle>
            <CardDescription>
              Chọn quầy và nhập mã. Mỗi lượt xác nhận thành công được cộng 2.000đ.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {feedback && (
              <div
                className={`rounded-xl border p-4 text-sm font-medium flex items-center gap-2.5 ${
                  feedback.ok
                    ? "bg-brand-soft border-emerald-200 text-brand"
                    : "bg-[#FEF2F2] border-red-200 text-[#B91C1C]"
                }`}
              >
                {feedback.ok ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0" strokeWidth={1.85} />
                ) : (
                  <AlertCircle className="h-5 w-5 shrink-0" strokeWidth={1.85} />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1.5">
                  Quầy đang trực
                </label>
                <select
                  aria-label="Quầy đang trực"
                  value={stationCode}
                  onChange={(e) => setStationCode(e.target.value)}
                  className="w-full h-12 rounded-lg border border-border bg-white px-3.5 text-sm font-medium text-foreground"
                >
                  {data.stations.map((s) => (
                    <option key={s.id} value={s.code}>
                      [{s.code}] {s.shortName} — {s.district} (+{formatVnd(s.slotFeeVnd)}/lượt)
                    </option>
                  ))}
                </select>
                {activeStation && (
                  <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-brand" strokeWidth={1.85} />
                    <span>
                      {activeStation.address} · Giờ mở: {activeStation.operatingHours}
                    </span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1.5">
                  Mã đơn hàng, mã QR hoặc OTP 6 số
                </label>
                <input
                  type="text"
                  aria-label="Mã bàn giao"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="VD: UW-BS-1006 hoặc mã OTP 6 số..."
                  className="w-full h-12 rounded-lg border border-border bg-background px-3.5 text-base font-mono font-semibold text-foreground focus:bg-white focus:border-[#047857] focus:outline-none"
                />
                <p className="text-xs text-muted-foreground mt-1.5">
                  Có thể chọn đơn bên dưới để điền mã.
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 pt-1">
              <Button
                type="button"
                size="lg"
                variant="outline"
                disabled={busyAction !== null}
                onClick={() => void handleHandover("RECEIVE_CUSTODY")}
              >
                <ArrowDownToLine className="h-5 w-5 text-metro3" strokeWidth={1.85} />
                <span>
                  {busyAction === "RECEIVE_CUSTODY" ? "Đang xác nhận..." : "Nhận giữ hàng"}
                </span>
              </Button>

              <Button
                type="button"
                size="lg"
                disabled={busyAction !== null}
                onClick={() => void handleHandover("RELEASE_HANDOVER")}
              >
                <ArrowUpFromLine className="h-5 w-5" strokeWidth={1.85} />
                <span>
                  {busyAction === "RELEASE_HANDOVER" ? "Đang xác nhận..." : "Xác nhận bàn giao"}
                </span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {activeTab !== "wallet" &&
          (queue.length === 0 ? (
            <EmptyState
              icon={PackageCheck}
              title={activeTab === "stored" ? "Chưa có gói hàng tại quầy" : "Chưa có đơn sắp tới"}
              description="Đơn hàng mới của quầy sẽ xuất hiện tại đây."
            />
          ) : (
            <WorkTable headings={["Mã đơn", "Trạng thái", "Điểm ký gửi", "Mặt hàng", "Khối lượng"]}>
              {queue.map((order) => {
                const dest = ["DROPPED_OFF_DEST", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"].includes(
                  order.status,
                );
                const statusText =
                  activeTab === "stored"
                    ? order.status === "DROPPED_OFF_DEST"
                      ? "Chờ khách đọc OTP lấy"
                      : order.status === "DEPOSITED_ORIGIN"
                        ? "Chờ sinh viên nhận đơn"
                        : "Chờ sinh viên tới quầy lấy"
                    : order.status === "CREATED"
                      ? "Chờ cửa hàng gửi"
                      : "Sinh viên đang mang tới quầy";
                return (
                  <WorkRow
                    key={order.id}
                    onOpen={() => setSelectedId(order.id)}
                    cells={[
                      order.trackingCode,
                      statusText,
                      (dest ? order.dropoffLocker : order.pickupLocker).shortName,
                      order.itemTitle,
                      order.weightKg.toLocaleString("vi-VN") + " kg",
                    ]}
                  />
                );
              })}
            </WorkTable>
          ))}
        <ResponsiveSheet
          open={!!selected}
          onClose={() => setSelectedId(null)}
          title={selected?.trackingCode ?? "Đơn tại quầy"}
          subtitle={selected?.itemTitle}
        >
          {selected && (
            <div className="space-y-4 text-sm">
              <p>
                {selected.pickupLocker.shortName} → {selected.dropoffLocker.shortName}
              </p>
              <p>Cửa hàng · {selected.merchant.shopName || selected.merchant.fullName}</p>
              <p>Sinh viên · {selected.student?.fullName || "Chưa có sinh viên nhận đơn"}</p>
              <p>Người nhận · {selected.recipientName}</p>
              {selected.status === "DROPPED_OFF_DEST" && (
                <p className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                  Khách hàng hoặc người nhận hộ phải đọc đúng <b>mã OTP 6 số bí mật</b> trên trang
                  tra cứu của họ để quầy xác nhận bàn giao (mã không hiển thị công khai tại quầy).
                </p>
              )}
              {selected.status === "DEPOSITED_ORIGIN" && (
                <p className="rounded-lg bg-slate-50 border border-border p-3 text-xs text-muted-foreground">
                  Đơn đang chờ sinh viên nhận trên ứng dụng. Sau khi có sinh viên nhận, sinh viên sẽ
                  đưa mã QR lấy hàng để quầy quét bàn giao.
                </p>
              )}
              <Button
                className="w-full"
                disabled={selected.status === "DEPOSITED_ORIGIN"}
                onClick={() => {
                  const dest = [
                    "DROPPED_OFF_DEST",
                    "PICKED_UP",
                    "IN_TRANSIT",
                    "REROUTING_FALLBACK",
                  ].includes(selected.status);
                  setStationCode((dest ? selected.dropoffLocker : selected.pickupLocker).code);
                  // Never auto-fill secret buyer OTP; clear input when waiting for customer OTP
                  setCodeInput(
                    selected.status === "DROPPED_OFF_DEST" ? "" : selected.trackingCode,
                  );
                  setSelectedId(null);
                  setFeedback(null);
                  window.scrollTo(0, 0);
                }}
              >
                {selected.status === "DROPPED_OFF_DEST"
                  ? "Chọn quầy này & nhập OTP khách đọc"
                  : activeTab === "stored"
                    ? "Điền mã bàn giao"
                    : "Điền mã nhận giữ"}
              </Button>
            </div>
          )}
        </ResponsiveSheet>
        {activeTab === "wallet" && (
          <Card>
            <CardContent className="p-5 space-y-3">
              {data.transactions.length === 0 ? (
                <EmptyState
                  icon={Wallet}
                  title="Chưa có giao dịch hoa hồng"
                  description="Mỗi lần quét xác nhận bàn giao đơn thành công, hệ thống tự cộng +2.000đ vào ví."
                  className="border-none"
                />
              ) : (
                data.transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-3 py-3 border-b border-border last:border-none"
                  >
                    <div>
                      <p className="text-sm font-medium text-foreground">{tx.description}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(tx.createdAt).toLocaleString("vi-VN")}
                      </p>
                    </div>
                    <span className="text-sm font-bold text-brand shrink-0">
                      +{formatVnd(tx.amountVnd)}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        )}
      </Workspace>
    </div>
  );
}
