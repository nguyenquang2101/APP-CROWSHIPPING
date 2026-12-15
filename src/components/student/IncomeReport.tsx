"use client";

import { useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/utils";
import {
  hanoiDay,
  incomeRange,
  incomeBars,
  incomeSummary,
  type Entry,
  type Period,
} from "@/lib/student-income";

const periods = { day: "Ngày", week: "Tuần", month: "Tháng" } as const;
const kinds = {
  delivery: ["Tiền giao hàng", "bg-brand"],
  bonus: ["Tiền thưởng", "bg-amber-400"],
  stipend: ["Phụ cấp", "bg-sky-500"],
} as const;
const localTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export function IncomeReport({ pending }: { pending: number }) {
  const [period, setPeriod] = useState<Period>("week");
  const today = hanoiDay(new Date());
  const [anchor, setAnchor] = useState(today);
  const [version, reload] = useState(0);
  const range = incomeRange(anchor, period);
  return (
    <section className="space-y-4" aria-label="Báo cáo thu nhập">
      <div className="uw-card space-y-3 bg-white p-3 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Thu nhập đã nhận</h2>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Cập nhật thu nhập"
            onClick={() => reload((n) => n + 1)}
          >
            <RefreshCw size={17} />
          </Button>
        </div>
        <div className="flex gap-1 rounded-xl bg-secondary p-1">
          {(Object.keys(periods) as Period[]).map((p) => (
            <Button
              key={p}
              variant={period === p ? "default" : "ghost"}
              className="flex-1"
              size="sm"
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
            >
              {periods[p]}
            </Button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-1">
          <Button
            size="icon"
            variant="outline"
            aria-label="Kỳ trước"
            disabled={range.previous < "2000-01-01"}
            onClick={() => setAnchor(range.previous)}
          >
            <ChevronLeft size={18} />
          </Button>
          <div className="text-center">
            <p className="text-sm font-bold" aria-live="polite">
              {range.name}
            </p>
            <form
              onSubmit={(event) => event.preventDefault()}
              className="flex flex-wrap items-center justify-center gap-3 text-brand-hover"
            >
              <label className="relative inline-flex min-h-10 items-center gap-1.5 rounded-lg px-1 text-xs font-semibold focus-within:ring-2 focus-within:ring-brand">
                <CalendarDays size={15} />
                Chọn ngày
                <input
                  type="date"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:size-full"
                  min="2000-01-01"
                  max={today}
                  value={anchor}
                  aria-label="Chọn ngày trong kỳ"
                  onChange={(e) => {
                    if (e.target.value && e.target.validity.valid) setAnchor(e.target.value);
                  }}
                />
              </label>
              {anchor !== today && (
                <button
                  type="button"
                  className="py-2 text-xs font-bold text-brand underline"
                  onClick={() => setAnchor(today)}
                >
                  Hôm nay
                </button>
              )}
            </form>
          </div>
          <Button
            size="icon"
            variant="outline"
            aria-label="Kỳ sau"
            disabled={range.next > today}
            onClick={() => setAnchor(range.next)}
          >
            <ChevronRight size={18} />
          </Button>
        </div>
        <IncomeDetails
          key={period + range.first + version}
          period={period}
          date={range.first}
          retry={() => reload((n) => n + 1)}
          pending={pending}
        />
      </div>
    </section>
  );
}

function IncomeDetails({
  period,
  date,
  retry,
  pending,
}: {
  period: Period;
  date: string;
  retry: () => void;
  pending: number;
}) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch("/api/student/wallet/income?period=" + period + "&date=" + date, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        setEntries(data.entries);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [period, date]);
  if (error)
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
        Chưa tải được thu nhập.
        <Button size="sm" variant="outline" onClick={retry}>
          Thử lại
        </Button>
      </div>
    );
  if (!entries)
    return (
      <p role="status" className="py-5 text-center text-sm">
        Đang tải thu nhập…
      </p>
    );
  const bars = incomeBars(entries, period, date);
  const summary = incomeSummary(entries);
  const amountWidth = Math.max(...bars.map((b) => formatVnd(b.total).length), 8);
  const max = Math.max(1, ...bars.map((b) => b.total));
  const detail = selected === null ? null : bars[selected];
  const items = detail?.entries ?? entries;
  const keys = Object.keys(kinds) as Entry["kind"][];
  return (
    <>
      <div className="grid gap-4 border-t pt-4 md:grid-cols-[2fr_3fr] md:grid-rows-[auto_1fr]">
        <div>
          <p className="text-3xl font-extrabold tracking-tight text-brand-deep tabular-nums">
            {formatVnd(summary.total)}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {summary.count} đơn được trả công · {entries.length} giao dịch
          </p>
        </div>
        <div className="order-3 md:order-none md:col-start-1 md:row-start-2">
          <dl className="space-y-3 text-sm">
            {keys.map((k) => (
              <div key={k} className="flex items-center justify-between gap-1">
                <dt className="flex items-center gap-2">
                  <span className={"size-2.5 rounded-full " + kinds[k][1]} />
                  {kinds[k][0]}
                </dt>
                <dd className="font-semibold tabular-nums">{formatVnd(summary[k])}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
            Tính theo giờ Việt Nam khi tiền vào ví.
            {pending > 0 && " Số dư đang tạm giữ (" + formatVnd(pending) + ") chưa được cộng."}
          </p>
        </div>
        {entries.length ? (
          <div className="md:col-start-2 md:row-span-2 md:row-start-1">
            <p className="mb-1 text-xs text-muted-foreground">
              Chọn một thanh để xem giao dịch bên dưới.
            </p>
            {bars.map((b, i) => (
              <button
                key={b.label}
                type="button"
                aria-pressed={selected === i}
                disabled={!b.total}
                className="grid min-h-11 w-full grid-cols-[3.5rem_1fr_auto] items-center gap-2 rounded-lg px-1 text-xs tabular-nums enabled:hover:bg-secondary aria-pressed:bg-brand-soft sm:text-sm"
                onClick={() => setSelected(selected === i ? null : i)}
              >
                <span className="text-left">{b.label}</span>
                <span className="flex h-3.5 overflow-hidden rounded bg-slate-100" aria-hidden>
                  {keys.map((k) => (
                    <span
                      key={k}
                      className={kinds[k][1]}
                      style={{ width: (100 * b[k]) / max + "%" }}
                    />
                  ))}
                </span>
                <span className="text-right font-semibold" style={{ width: amountWidth + "ch" }}>
                  {formatVnd(b.total)}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="grid place-items-center rounded-xl bg-secondary p-6 text-center text-sm text-muted-foreground md:col-start-2 md:row-span-2 md:row-start-1">
            Chưa có thu nhập đã nhận trong kỳ này.
          </p>
        )}
      </div>
      {!!items.length && (
        <div className="border-t pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold">
              {detail ? "Giao dịch · " + detail.label : "Giao dịch trong kỳ"}
            </h3>
            {detail && (
              <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
                Xem cả kỳ
              </Button>
            )}
          </div>
          <ul className="divide-y">
            {items.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 break-words">
                  <p className="font-semibold">
                    {kinds[item.kind][0]}
                    {item.code && " · " + item.code}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {localTime.format(new Date(item.createdAt))} · {item.description}
                  </p>
                </div>
                <strong className="shrink-0 text-brand-hover">+{formatVnd(item.amountVnd)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
