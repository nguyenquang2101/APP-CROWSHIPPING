"use client";
import { useEffect, useState, useRef } from "react";
import { Search, FileDown, Printer, ArrowUpRight } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { ORDER_STATUS_LABELS } from "@/lib/hanoi-constants";
import { localDay } from "@/lib/eco";
import { Button } from "@/components/ui/button";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import { RetryLoad } from "@/components/ui/RetryLoad";

type Point = { name: string; code: string };
interface Shipment {
  trackingCode: string;
  createdAt: string;
  recipientName: string;
  sealCode: string;
  status: string;
  weightKg: number;
  pickupLocker: Point;
  dropoffLocker: Point;
  recommendedLine: string;
  rewardVnd: number;
  merchantFeeVnd: number;
  itemTitle: string;
}
const status = (o: Shipment) => ORDER_STATUS_LABELS[o.status]?.label ?? o.status;
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
function cell(v: string | number) {
  let value = String(v);
  if (/^[\s]*[=+@-]/.test(value)) value = "'" + value;
  return '"' + value.replace(/"/g, '""') + '"';
}
function download(orders: Shipment[], day: string) {
  const rows = [
    [
      "Mã đơn",
      "Ngày tạo",
      "Khách nhận",
      "Từ",
      "Đến",
      "Tuyến",
      "Khối lượng (kg)",
      "Trạng thái",
      "Tiền công (đ)",
      "Phí gửi (đ)",
    ],
    ...orders.map((o) => [
      o.trackingCode,
      localDay(new Date(o.createdAt)),
      o.recipientName,
      o.pickupLocker.name,
      o.dropoffLocker.name,
      o.recommendedLine,
      o.weightKg,
      status(o),
      o.rewardVnd,
      o.merchantFeeVnd,
    ]),
  ];
  const file = new Blob(["\uFEFF", rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n"], {
    type: "text/csv;charset=utf-8",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = "UniWay-" + day + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function WorkspaceTools<K extends string>({
  tabs,
  onChange,
}: {
  tabs: { id: K; label: string }[];
  onChange: (k: K) => void;
}) {
  const [mode, setMode] = useState<"search" | "export" | null>(null);
  const [orders, setOrders] = useState<Shipment[]>([]);
  const [day, setDay] = useState("");
  const [query, search] = useState("");
  const [filter, setFilter] = useState("");
  const [selected, select] = useState<Shipment | null>(null);
  const [loading, load] = useState(false),
    [error, fail] = useState(false),
    [retry, again] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  function open(next: "search" | "export") {
    setDay(localDay(new Date()));
    setMode(next);
    select(null);
    search("");
    setFilter("");
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!e.repeat) open("search");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!mode) return;
    const ctrl = new AbortController();
    load(true);
    fail(false);
    fetch("/api/reports/orders", { cache: "no-store", signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const json = await r.json();
        if (!ctrl.signal.aborted) setOrders(json.orders);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) load(false);
      });
    return () => ctrl.abort();
  }, [mode, retry]);
  const term = norm(query.trim());
  const results = orders.filter(
    (o) =>
      (!filter || filter === o.status) &&
      norm(
        [
          o.trackingCode,
          o.recipientName,
          o.pickupLocker.name,
          o.pickupLocker.code,
          o.dropoffLocker.name,
          o.dropoffLocker.code,
          o.recommendedLine,
          status(o),
        ].join(" "),
      ).includes(term),
  );
  const daily = orders.filter((o) => localDay(new Date(o.createdAt)) === day);
  const nav = tabs.filter((t) => norm(t.label).includes(term));
  function jump(id: K) {
    setMode(null);
    onChange(id);
    window.scrollTo(0, 0);
  }
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => open("search")}
          aria-keyshortcuts="Control+k Meta+k"
        >
          <Search size={16} />
          Tìm nhanh <kbd className="hidden text-xs text-muted-foreground sm:block">Ctrl K</kbd>
        </Button>
        <Button
          variant="outline"
          onClick={() => open("export")}
          aria-label="Xuất báo cáo CSV theo ngày"
        >
          <FileDown size={16} />
          Xuất CSV
        </Button>
      </div>
      <ResponsiveSheet
        open={mode !== null}
        onClose={() => setMode(null)}
        title={
          selected
            ? "Phiếu vận đơn"
            : mode === "search"
              ? "Tìm nhanh"
              : "Xuất báo cáo CSV theo ngày"
        }
      >
        {selected ? (
          <div className="space-y-4">
            <article className="uw-print-label rounded-xl border-2 border-dashed border-slate-400 p-4">
              <div className="flex justify-between gap-2 border-b pb-3 font-semibold">
                <span className="text-brand">UniWay</span>
                {selected.trackingCode}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4 pt-4">
                <div className="min-w-0 flex-1 space-y-2 text-sm">
                  <p>{selected.pickupLocker.name}</p>
                  <p className="font-semibold">→ {selected.dropoffLocker.name}</p>
                  <p>{selected.recipientName}</p>
                  <p>{selected.weightKg} kg · 0đ COD</p>
                </div>
                <QRCodeSVG value={selected.sealCode} size={116} level="M" marginSize={4} />
              </div>
              <p className="mt-4 break-all text-center text-xs">{selected.sealCode}</p>
            </article>
            <Button onClick={() => window.print()}>
              <Printer size={16} />
              In phiếu QR
            </Button>
            <div className="flex flex-wrap gap-4">
              <button className="font-semibold text-brand" onClick={() => select(null)}>
                Quay lại
              </button>
              <a
                className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand"
                href={"/track/" + encodeURIComponent(selected.trackingCode)}
              >
                Xem hành trình
                <ArrowUpRight size={15} />
              </a>
            </div>
          </div>
        ) : error ? (
          <RetryLoad onRetry={() => again((i) => i + 1)} />
        ) : mode === "export" ? (
          <div className="space-y-4 text-sm">
            <label className="block font-medium">
              Ngày tạo đơn tại Hà Nội
              <input
                type="date"
                value={day}
                onChange={(e) => setDay(e.target.value)}
                className="uw-field mt-2"
              />
            </label>
            <p>{loading ? "Đang tải…" : daily.length + " đơn trong ngày"}</p>
            <Button disabled={loading || !daily.length} onClick={() => download(daily, day)}>
              <FileDown size={16} />
              Tải CSV
            </Button>
            {!loading && !daily.length && orders.length > 0 && (
              <button
                className="block text-brand"
                onClick={() => setDay(localDay(new Date(orders[0].createdAt)))}
              >
                Chọn ngày có đơn mới nhất
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <input
              ref={input}
              autoFocus
              className="uw-field"
              aria-label="Tìm đơn hoặc chức năng"
              placeholder="Mã đơn, tủ, khách, chức năng…"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (results[0] && term) select(results[0]);
                  else if (nav[0]) jump(nav[0].id);
                }
              }}
            />
            <div className="flex flex-wrap gap-1">
              {nav.map((t) => (
                <button
                  key={t.id}
                  className="min-h-11 rounded-lg bg-brand-soft px-3 text-xs font-medium text-brand"
                  onClick={() => jump(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <select
              className="uw-field"
              aria-label="Lọc trạng thái"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">Mọi trạng thái</option>
              {Object.entries(ORDER_STATUS_LABELS).map(([v, t]) => (
                <option key={v} value={v}>
                  {t.label}
                </option>
              ))}
            </select>
            {loading ? (
              <p>Đang tải…</p>
            ) : results.length === 0 ? (
              <button
                className="text-brand"
                onClick={() => {
                  search("");
                  setFilter("");
                }}
              >
                Chưa có đơn phù hợp · Xóa bộ lọc
              </button>
            ) : (
              results.map((o) => (
                <button
                  key={o.trackingCode}
                  onClick={() => select(o)}
                  className="block w-full rounded-xl border p-3 text-left text-sm hover:bg-brand-soft"
                >
                  <b>{o.trackingCode}</b> · {o.recipientName}
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {o.pickupLocker.code} → {o.dropoffLocker.code} · {status(o)}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </ResponsiveSheet>
    </>
  );
}
