"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/utils";
import {
  getProviderMeta,
  getIntegrationModeMeta,
  type StationIntegrationMode,
} from "@/lib/lockers/types";
import type { AdminLocker, AdminProviderStat, AdminPudoPartner } from "./types";
import { Building2, Store, Save, ExternalLink, CheckCircle2, Sliders, MapPin } from "lucide-react";

interface AdminPartnersTabProps {
  providerStats: AdminProviderStat[];
  pudoPartners: AdminPudoPartner[];
  lockers: AdminLocker[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function AdminPartnersTab({
  providerStats,
  pudoPartners,
  lockers,
  onRefresh,
  onToast,
}: AdminPartnersTabProps) {
  const [feeInputs, setFeeInputs] = useState<Record<string, string>>(() =>
    Object.fromEntries(providerStats.map((s) => [s.provider, String(s.avgSlotFeeVnd)])),
  );
  const [modeInputs, setModeInputs] = useState<Record<string, StationIntegrationMode>>(() =>
    Object.fromEntries(
      providerStats.map((s) => [
        s.provider,
        s.pudoCount > 0 ? "PUDO_COUNTER" : s.apiCount > 0 ? "PARTNER_API" : "PASSTHROUGH_BYOL",
      ]),
    ),
  );
  const [savingProvider, setSavingProvider] = useState<string | null>(null);

  async function handleSaveProviderConfig(provider: string) {
    const slotFeeVnd = parseInt(feeInputs[provider] ?? "0", 10);
    if (Number.isNaN(slotFeeVnd) || slotFeeVnd < 0) {
      alert("Phí ngăn tủ phải là số nguyên không âm (VNĐ).");
      return;
    }
    setSavingProvider(provider);
    try {
      const res = await fetch("/api/admin/lockers/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          slotFeeVnd,
          integrationMode: modeInputs[provider],
        }),
      });
      const json = await res.json();
      if (res.ok) {
        onToast(json.message);
        await onRefresh();
      } else {
        alert(json.error || "Không thể lưu cấu hình đối tác");
      }
    } finally {
      setSavingProvider(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Architecture Overview Banner */}
      <Card className="border-emerald-200 bg-brand-soft">
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-sm font-bold text-brand flex items-center gap-2">
              <Building2 className="h-4 w-4" strokeWidth={1.85} />
              Mạng lưới Tủ khóa Đa đối tác &amp; Điểm ký gửi PUDO (Không cần sở hữu phần cứng)
            </p>
            <p className="text-xs text-muted-foreground">
              Kết nối đồng thời 4 nhà cung cấp hạ tầng qua kiến trúc{" "}
              <code className="font-mono font-semibold text-foreground">LockerProviderAdapter</code>
              : Viettel SmartBox, VNPost Post Smart, SantaPocket và Quầy ký gửi đối tác UniWay PUDO.
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="bg-white">
            <Link href="/pudo" target="_blank">
              <Store className="h-4 w-4 text-brand" />
              Mở Cổng Quầy PUDO
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </CardContent>
      </Card>

      {/* 4 Provider Cards with Live Integration Status & Fee Config */}
      <div className="grid md:grid-cols-2 gap-4">
        {providerStats.map((stat) => {
          const pMeta = getProviderMeta(stat.provider);
          const isApiAndByol = stat.apiCount > 0 && stat.byolCount > 0;
          const primaryModeMeta = getIntegrationModeMeta(
            stat.pudoCount > 0
              ? "PUDO_COUNTER"
              : stat.apiCount > 0
                ? "PARTNER_API"
                : "PASSTHROUGH_BYOL",
          );

          return (
            <Card key={stat.provider} className="border-border bg-white">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-bold ${pMeta.badgeClass}`}
                    >
                      {pMeta.name}
                    </span>
                    <Badge variant="outline">{stat.stationCount} điểm</Badge>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${primaryModeMeta.badgeClass}`}
                  >
                    {isApiAndByol
                      ? `Kết nối thử (${stat.apiCount}) + thuê ngoài (${stat.byolCount})`
                      : primaryModeMeta.label}
                  </span>
                </div>
                <CardDescription className="text-xs pt-1">
                  Điểm tiêu biểu: {stat.sampleCodes.join(" · ")}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">
                      Phí sử dụng tủ / Hoa hồng PUDO (VNĐ)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={20000}
                      step={500}
                      value={feeInputs[stat.provider] ?? String(stat.avgSlotFeeVnd)}
                      onChange={(e) =>
                        setFeeInputs((prev) => ({ ...prev, [stat.provider]: e.target.value }))
                      }
                      className="w-full rounded-lg border border-border px-3 py-2 text-sm font-bold text-foreground"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">
                      Chế độ tích hợp mặc định
                    </label>
                    <select
                      value={modeInputs[stat.provider] ?? "PASSTHROUGH_BYOL"}
                      onChange={(e) =>
                        setModeInputs((prev) => ({
                          ...prev,
                          [stat.provider]: e.target.value as StationIntegrationMode,
                        }))
                      }
                      className="w-full rounded-lg border border-border bg-white px-2.5 py-2 text-xs font-semibold text-foreground"
                    >
                      <option value="PARTNER_API">Kết nối thử nghiệm</option>
                      <option value="PASSTHROUGH_BYOL">Thuê tủ ngoài</option>
                      <option value="PUDO_COUNTER">Quầy PUDO đối tác</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-border">
                  <span className="text-xs text-muted-foreground">
                    Hiện tại:{" "}
                    <b className="text-foreground">{formatVnd(stat.avgSlotFeeVnd)}/lượt</b>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    disabled={savingProvider === stat.provider}
                    onClick={() => void handleSaveProviderConfig(stat.provider)}
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingProvider === stat.provider ? "Đang lưu..." : "Lưu cấu hình hãng"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* PUDO Campus Partners Directory */}
      <Card className="border-border bg-white">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Store className="h-5 w-5 text-brand" strokeWidth={1.85} />
            Danh sách Đối tác Quầy ký gửi PUDO cổng trường ({pudoPartners.length})
          </CardTitle>
          <CardDescription className="text-xs">
            Quán photo / tạp hóa / cà phê đối tác dùng màn hình quét QR tại{" "}
            <code className="font-mono">/pudo</code> và nhận hoa hồng tự động 2.000đ/lượt.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {pudoPartners.map((partner) => (
            <div
              key={partner.id}
              className="rounded-xl border border-border bg-background p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-bold text-sm text-foreground">
                      {partner.shopName || partner.fullName}
                    </p>
                    <Badge variant="metro2a">
                      <CheckCircle2 className="h-3 w-3" />
                      Đang hoạt động
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Chủ quầy: <b>{partner.fullName}</b> · {partner.email} · {partner.phoneMasked}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground">Ví hoa hồng PUDO</p>
                  <p className="text-lg font-extrabold text-brand">
                    {formatVnd(partner.walletBalance)}
                  </p>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {partner.managedLockers.map((st) => (
                  <div
                    key={st.id}
                    className="rounded-lg bg-white border border-border p-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-foreground">
                        [{st.code}] {st.shortName}
                      </span>
                      <span className="text-xs font-bold text-brand">
                        +{formatVnd(st.slotFeeVnd)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground flex items-start gap-1 line-clamp-1">
                      <MapPin className="h-3 w-3 shrink-0 mt-0.5" />
                      <span>{st.address}</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Station Matrix by Provider */}
      <Card className="border-border bg-white">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Sliders className="h-4 w-4 text-brand" strokeWidth={1.85} />
            Bảng phân bổ {lockers.filter((l) => l.status === "ACTIVE").length} Điểm Giao Nhận theo
            Đối tác
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 font-semibold">Mã &amp; Tên điểm</th>
                  <th className="py-2 pr-3 font-semibold">Đơn vị sở hữu</th>
                  <th className="py-2 pr-3 font-semibold">Chế độ kết nối</th>
                  <th className="py-2 pr-3 font-semibold text-right">Phí / Hoa hồng</th>
                  <th className="py-2 font-semibold text-right">Ngăn trống</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lockers
                  .filter((l) => l.status === "ACTIVE")
                  .map((l) => {
                    const pMeta = getProviderMeta(l.provider);
                    const mMeta = getIntegrationModeMeta(l.integrationMode);
                    return (
                      <tr key={l.id} className="hover:bg-slate-50">
                        <td className="py-2 pr-3 font-medium text-foreground">
                          <span className="font-mono font-bold mr-1.5">{l.code}</span>
                          {l.shortName}
                        </td>
                        <td className="py-2 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-bold ${pMeta.badgeClass}`}
                          >
                            {pMeta.shortBadge}
                          </span>
                        </td>
                        <td className="py-2 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-semibold ${mMeta.badgeClass}`}
                          >
                            {mMeta.label}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-right font-semibold text-foreground">
                          {formatVnd(l.slotFeeVnd ?? pMeta.defaultSlotFeeVnd)}
                        </td>
                        <td className="py-2 text-right font-semibold text-brand">
                          {l.availableSlots}/{l.totalSlots}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
