"use client";
import { requestsCod } from "@/lib/parcel-guards";

import React, { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/utils";
import {
  FileSpreadsheet,
  Download,
  Upload,
  CheckCircle2,
  XCircle,
  GitBranch,
  Sparkles,
  AlertTriangle,
} from "lucide-react";

interface BulkCsvTabProps {
  walletBalance: number;
  onBulkCreated: (message: string) => Promise<void>;
}

interface PreviewRow {
  rowIndex: number;
  valid: boolean;
  error?: string;
  pickupCode?: string;
  dropoffCode?: string;
  itemTitle?: string;
  weightKg?: number;
  isRelay?: boolean;
  transferCode?: string | null;
  merchantFeeVnd?: number;
  rewardVnd?: number;
}

const SAMPLE_CSV_CONTENT = `pickupCode,dropoffCode,itemTitle,itemCategory,weightKg,lengthCm,widthCm,heightCm,declaredValueVnd,recipientName,recipientPhone,peakLevel
S1,S6,Giáo trình Giải tích 1 & Vở ghi,BOOKS_DOCS,0.9,28,20,8,220000,Nguyễn Văn An,0981122334,OFF_PEAK
S1,C09,Tai nghe chụp tai Sony Bluetooth (Liên tuyến),ELECTRONICS_ACC,0.75,24,18,10,1250000,Trần Minh Châu,0974455667,OFF_PEAK
C12,C01,Áo sơ mi đồng phục ĐH GTVT,FASHION,0.6,30,22,7,350000,Lê Hoàng Đức,0912233445,PEAK
BUS_HUST,BUS_CG,Bộ sách ôn thi IELTS 4 kỹ năng,BOOKS_DOCS,1.4,30,22,12,480000,Phạm Linh Nhi,0869988776,OFF_PEAK`;

function parseCsvText(csvText: string): Record<string, string>[] {
  const lines = csvText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        out.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const headers = splitLine(lines[0]);
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitLine(lines[i]);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? "";
    });
    rows.push(obj);
  }
  return rows;
}

export function BulkCsvTab({ walletBalance, onBulkCreated }: BulkCsvTabProps) {
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [summary, setSummary] = useState<{
    validCount: number;
    invalidCount: number;
    totalFeeVnd: number;
  } | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [validating, setValidating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleDownloadTemplate() {
    const blob = new Blob(["\uFEFF" + SAMPLE_CSV_CONTENT], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "uniway-bulk-orders-template.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function runDryRun(rows: Record<string, string>[], label: string) {
    setError(null);
    setFileName(label);
    if (rows.some(requestsCod)) {
      setError("Chỉ nhận đơn 0đ COD. Vui lòng kiểm tra cột thu hộ.");
      setRawRows([]);
      setPreviewRows([]);
      setSummary(null);
      return;
    }
    setRawRows(rows);
    if (rows.length === 0) {
      setError("File CSV không có dòng dữ liệu hợp lệ nào.");
      setPreviewRows([]);
      setSummary(null);
      return;
    }

    setValidating(true);
    try {
      const res = await fetch("/api/merchant/orders/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun: true, rows }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Không thể kiểm định danh sách CSV");
        return;
      }
      setPreviewRows(json.rows ?? []);
      setSummary({
        validCount: json.validCount ?? 0,
        invalidCount: json.invalidCount ?? 0,
        totalFeeVnd: json.totalFeeVnd ?? 0,
      });
    } catch {
      setError("Lỗi kết nối máy chủ khi kiểm định CSV.");
    } finally {
      setValidating(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const rows = parseCsvText(text);
    await runDryRun(rows, file.name);
  }

  async function handleLoadSample() {
    const rows = parseCsvText(SAMPLE_CSV_CONTENT);
    await runDryRun(rows, "uniway-sample-4-orders.csv");
  }

  async function handleCreateBulk() {
    if (creating || validating || rawRows.length === 0) return;
    setError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/merchant/orders/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun: false, rows: rawRows }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Không thể tạo đơn hàng loạt");
        return;
      }
      setRawRows([]);
      setPreviewRows([]);
      setSummary(null);
      setFileName("");
      await onBulkCreated(json.message);
    } catch {
      setError("Lỗi kết nối khi tạo đơn hàng loạt.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="border-emerald-200">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-brand" />
                Tạo đơn hàng loạt từ file CSV (Bulk Upload)
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Tải lên tối đa 50 đơn/lượt — Hệ thống tự động kiểm tra cân nặng ≤ 2,0 kg, cỡ hộp
                giày, tự tách Tiếp sức 2 chặng cho đơn liên tuyến và tính tổng cước ký quỹ.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handleDownloadTemplate}>
                <Download className="h-3.5 w-3.5" />
                Tải file CSV mẫu
              </Button>
              <Button type="button" size="sm" onClick={handleLoadSample}>
                <Sparkles className="h-3.5 w-3.5" />
                Nạp thử 4 đơn mẫu Hà Nội
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* File Dropzone */}
          <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 hover:border-emerald-400 bg-slate-50/70 hover:bg-emerald-50/40 p-6 cursor-pointer transition-transform text-center">
            <Upload className="h-7 w-7 text-brand mb-2" />
            <p className="text-sm font-bold text-slate-800">
              {fileName ? `Đã chọn: ${fileName}` : "Chọn file .CSV danh sách đơn hàng của Shop"}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Các cột bắt buộc:{" "}
              <code className="font-mono">
                pickupCode, dropoffCode, itemTitle, weightKg, recipientName, recipientPhone
              </code>
            </p>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {validating && (
            <p className="text-xs font-semibold text-emerald-700 text-center">
              Đang kiểm định trọng lượng ≤ 2,0 kg &amp; tính cước từng dòng CSV...
            </p>
          )}

          {/* Validation Preview Table */}
          {previewRows.length > 0 && summary && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900 text-white p-4">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
                    <CheckCircle2 className="h-4 w-4" />
                    Hợp lệ: {summary.validCount} đơn
                  </span>
                  {summary.invalidCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-rose-300 font-bold">
                      <XCircle className="h-4 w-4" />
                      Lỗi bị chặn: {summary.invalidCount} dòng
                    </span>
                  )}
                  <span className="text-slate-300">
                    Ví hiện tại: <b className="text-white">{formatVnd(walletBalance)}</b>
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="text-xs text-slate-300">Tổng tiền tạm giữ không thu hộ</p>
                    <p className="text-lg font-extrabold text-emerald-400">
                      {formatVnd(summary.totalFeeVnd)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    disabled={
                      creating || summary.validCount === 0 || summary.totalFeeVnd > walletBalance
                    }
                    onClick={handleCreateBulk}
                    className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold"
                  >
                    {creating
                      ? "Đang tạo hàng loạt..."
                      : `Tạo ngay ${summary.validCount} đơn hợp lệ`}
                  </Button>
                </div>
              </div>

              {summary.totalFeeVnd > walletBalance && (
                <p className="text-xs text-rose-700 font-semibold">
                  Số dư ví hiện tại không đủ tổng cước {formatVnd(summary.totalFeeVnd)}. Vui lòng
                  nạp thêm VietQR ở tab Ví ký quỹ.
                </p>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Tuyến tủ khóa</th>
                      <th className="py-2.5 px-3">Kiện hàng</th>
                      <th className="py-2.5 px-3">Cân nặng</th>
                      <th className="py-2.5 px-3">Cước Shop</th>
                      <th className="py-2.5 px-3">Trạng thái kiểm định</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {previewRows.map((row) => (
                      <tr key={row.rowIndex} className={row.valid ? "" : "bg-rose-50/60"}>
                        <td className="py-2.5 px-3 font-mono text-muted-foreground">
                          {row.rowIndex}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-800 whitespace-nowrap">
                          {row.pickupCode || "—"} → {row.dropoffCode || "—"}
                          {row.isRelay && row.transferCode && (
                            <Badge className="ml-1.5 bg-indigo-100 text-indigo-800 border-indigo-200 text-xs">
                              <GitBranch className="h-2.5 w-2.5" />
                              Tiếp sức {row.transferCode}
                            </Badge>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 max-w-xs truncate">
                          {row.itemTitle || "—"}
                        </td>
                        <td className="py-2.5 px-3 font-semibold whitespace-nowrap">
                          {row.weightKg != null ? `${row.weightKg} kg` : "—"}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-emerald-700 whitespace-nowrap">
                          {row.merchantFeeVnd ? formatVnd(row.merchantFeeVnd) : "—"}
                        </td>
                        <td className="py-2.5 px-3">
                          {row.valid ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Hợp lệ
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                              <XCircle className="h-3.5 w-3.5 shrink-0" />
                              {row.error}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
