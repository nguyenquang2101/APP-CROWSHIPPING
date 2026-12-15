export type Period = "day" | "week" | "month";
const dayMs = 86400000;
const offset = 7 * 3600000;
const iso = (date: Date) => date.toISOString().slice(0, 10);
export const hanoiDay = (date: Date) => iso(new Date(date.getTime() + offset));
export const shortDay = (date: string) => date.slice(8) + "/" + date.slice(5, 7);

export function incomeRange(anchor: string, period: Period) {
  // UTC date arithmetic on local calendar labels avoids the browser/server timezone.
  const start = new Date(anchor + "T00:00:00Z");
  if (!Number.isFinite(start.getTime()) || iso(start) !== anchor)
    throw new Error("Ngày không hợp lệ");
  if (period === "month") start.setUTCDate(1);
  if (period === "week") start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  function shift(step: number) {
    const moved = new Date(start);
    if (period === "month") moved.setUTCMonth(start.getUTCMonth() + step);
    else moved.setUTCDate(start.getUTCDate() + step * (period === "day" ? 1 : 7));
    return moved;
  }
  const end = shift(1);
  const first = iso(start),
    last = iso(new Date(end.getTime() - dayMs));
  const name =
    period === "day"
      ? shortDay(first) + "/" + first.slice(0, 4)
      : period === "week"
        ? shortDay(first) + " – " + shortDay(last) + "/" + last.slice(0, 4)
        : "Tháng " + first.slice(5, 7) + "/" + first.slice(0, 4);
  return {
    name,
    first,
    last,
    previous: iso(shift(-1)),
    next: iso(end),
    from: new Date(start.getTime() - offset),
    until: new Date(end.getTime() - offset),
  };
}

export const incomeTypes = ["STUDENT_REWARD", "WAIT_STIPEND", "REFERRAL_BONUS"];
export type Entry = {
  id: string;
  createdAt: string;
  amountVnd: number;
  kind: "delivery" | "bonus" | "stipend";
  code: string | null;
  description: string;
};
export function incomeKind(type: string, description: string): Entry["kind"] {
  if (type === "WAIT_STIPEND") return "stipend";
  // Streak rewards in the existing ledger use STUDENT_REWARD too.
  return type === "REFERRAL_BONUS" || /^Thưởng nóng Chuỗi/i.test(description)
    ? "bonus"
    : "delivery";
}

export function incomeSummary(entries: Entry[]) {
  const sum = { delivery: 0, bonus: 0, stipend: 0 };
  const orders = new Set<string>();
  for (const e of entries) {
    sum[e.kind] += e.amountVnd;
    if (e.kind === "delivery" && e.code) orders.add(e.code);
  }
  return { ...sum, total: sum.delivery + sum.bonus + sum.stipend, count: orders.size };
}

export function incomeBars(entries: Entry[], period: Period, anchor: string) {
  const { first, last } = incomeRange(anchor, period);
  const start = Date.parse(first);
  const days = 1 + (Date.parse(last) - start) / dayMs;
  const step = period === "month" ? 7 : 1;
  const count = period === "day" ? 6 : Math.ceil(days / step);
  const bars = Array.from({ length: count }, (_, idx) => {
    const begin = iso(new Date(start + idx * step * dayMs));
    const end = iso(new Date(start + (Math.min(days, (idx + 1) * step) - 1) * dayMs));
    const label =
      period === "day"
        ? String(idx * 4).padStart(2, "0") + "–" + (idx + 1) * 4 + "h"
        : period === "week"
          ? shortDay(begin)
          : begin === end
            ? shortDay(begin)
            : begin.slice(8) + "–" + end.slice(8);
    return { label, entries: [] as Entry[] };
  });
  for (const entry of entries) {
    const localTime = Date.parse(entry.createdAt) + offset - start;
    // The last monthly bucket may cover fewer than seven days.
    if (localTime < 0 || localTime >= days * dayMs) continue;
    const idx = Math.floor(localTime / (period === "day" ? 4 * 3600000 : step * dayMs));
    bars[idx]?.entries.push(entry);
  }
  return bars.map((bar) => ({ ...bar, ...incomeSummary(bar.entries) }));
}
