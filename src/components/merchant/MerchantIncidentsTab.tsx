"use client";

import React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatVnd } from "@/lib/utils";
import { INCIDENT_TYPE_LABELS } from "@/lib/hanoi-constants";
import type { MerchantIncidentItem } from "./types";
import { ShieldCheck, ShieldAlert, CheckCircle2 } from "lucide-react";

interface MerchantIncidentsTabProps {
  incidents: MerchantIncidentItem[];
}

export function MerchantIncidentsTab({ incidents }: MerchantIncidentsTabProps) {
  return (
    <div className="space-y-4">
      <Card className="border-emerald-200 bg-emerald-50/60">
        <CardContent className="p-4 flex items-start gap-3 text-xs">
          <ShieldCheck className="h-5 w-5 text-brand shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-emerald-950 text-sm">
              Cơ chế Bảo hiểm Kiện hàng 2 chiều UniWay
            </p>
            <p className="text-slate-700 mt-0.5 leading-relaxed">
              Mọi đơn hàng đã bao gồm Gói Bảo hiểm kiện hàng theo giá trị khai báo. Nếu sự cố phát
              sinh từ tủ khóa hoặc vận chuyển khi <b>Tem niêm phong QR còn nguyên vẹn</b>, Quỹ Bảo
              hiểm UniWay bồi hoàn cho Shop và <b>miễn trừ 100% trách nhiệm cho Sinh viên</b>.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-amber-800" />
            Hồ sơ Sự cố & Bồi thường Bảo hiểm ({incidents.length})
          </CardTitle>
          <CardDescription className="text-xs">
            Theo dõi quá trình thẩm định từ Trung tâm Điều hành UniWay
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {incidents.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6 flex flex-col items-center gap-2">
              <CheckCircle2 className="h-6 w-6 text-brand" />
              Tuyệt vời! Tất cả đơn hàng của Shop đang vận hành an toàn, chưa có sự cố nào.
            </p>
          ) : (
            incidents.map((inc) => (
              <div
                key={inc.id}
                className="rounded-xl border border-slate-200 p-4 space-y-2 text-xs bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-slate-900">
                      {inc.order.trackingCode}
                    </span>
                    <Badge
                      variant={
                        inc.status === "RESOLVED_INSURED"
                          ? "metro2a"
                          : inc.status === "REJECTED"
                            ? "destructive"
                            : "bus"
                      }
                    >
                      {inc.status === "RESOLVED_INSURED"
                        ? "Đã chi trả Bảo hiểm"
                        : inc.status === "INVESTIGATING"
                          ? "Đang thẩm định"
                          : inc.status === "OPEN"
                            ? "Mới tiếp nhận"
                            : "Từ chối"}
                    </Badge>
                    <Badge variant="outline">{INCIDENT_TYPE_LABELS[inc.type] || inc.type}</Badge>
                  </div>
                  <span className="text-muted-foreground">
                    {new Date(inc.createdAt).toLocaleString("vi-VN")}
                  </span>
                </div>

                <p className="text-slate-800 font-medium">{inc.description}</p>

                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                    Người báo:{" "}
                    <b>{inc.reporter?.fullName || inc.reporterName || "Khách nhận hàng"}</b>
                    {inc.reporter?.role ? ` (${inc.reporter.role})` : ""}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 font-semibold">
                    Tem QR: {inc.sealIntact ? "Nguyên vẹn (Miễn trừ SV 100%)" : "Cần đối chiếu ảnh"}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-800">
                    Hợp đồng BH: {inc.order.insurancePolicyNo} (Khai báo{" "}
                    {formatVnd(inc.order.declaredValueVnd)})
                  </span>
                  {inc.compensationVnd > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 font-bold">
                      Đã chi trả: +{formatVnd(inc.compensationVnd)}
                    </span>
                  )}
                </div>

                {(inc.resolutionSummary || inc.resolutionNote) && (
                  <p className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-slate-600">
                    <b>Phán quyết / Phản hồi Điều phối:</b>{" "}
                    {inc.resolutionSummary || inc.resolutionNote}
                  </p>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
