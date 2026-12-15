"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Radio } from "lucide-react";
import { pulseLabels, routeLabel, type PulseValue, type Signal } from "@/lib/eco";
import type { StudentOrderItem } from "./types";

const Context = createContext<{ signals: Signal[]; refresh: (rows: Signal[]) => void }>({
  signals: [],
  refresh: () => {},
});
export function PulseProvider({ children }: { children: ReactNode }) {
  const [signals, refresh] = useState<Signal[]>([]);
  useEffect(() => {
    const ctrl = new AbortController();
    const poll = async () => {
      try {
        const res = await fetch("/api/student/pulse", { cache: "no-store", signal: ctrl.signal });
        if (res.ok) {
          const json = await res.json();
          if (!ctrl.signal.aborted) refresh(json.signals);
        }
      } catch {
        if (!ctrl.signal.aborted) refresh([]);
      }
    };
    void poll();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void poll();
    }, 30000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      ctrl.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return <Context.Provider value={{ signals, refresh }}>{children}</Context.Provider>;
}

export function TransitPulse({
  order,
  compact = false,
  dropoff = false,
}: {
  order: StudentOrderItem;
  compact?: boolean;
  dropoff?: boolean;
}) {
  const { signals, refresh } = useContext(Context);
  const [busy, setBusy] = useState(false),
    [message, notify] = useState("");
  const effectiveDropoff =
    order.status === "REROUTING_FALLBACK" && order.fallbackLocker
      ? order.fallbackLocker
      : order.dropoffLocker;
  const station = dropoff ? effectiveDropoff : order.pickupLocker;
  const line = routeLabel(order);
  const route = signals.find((s) => s.scope === "line:" + line);
  const locker = signals.find((s) => s.scope === "locker:" + station.id);
  const hour = (s: Signal) =>
    new Date(s.reportedAt).toLocaleTimeString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
    });
  const summary = [route, locker]
    .map((s) =>
      s
        ? (s.value === "SPACE" && station.integrationMode === "PUDO_COUNTER"
            ? "Quầy còn chỗ"
            : pulseLabels[s.value]) +
          " · " +
          hour(s)
        : "",
    )
    .filter(Boolean)
    .join(" / ");
  async function vote(value: PulseValue) {
    if (busy) return;
    setBusy(true);
    notify("");
    try {
      const res = await fetch("/api/student/pulse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          legId: order.legId,
          value,
          end: dropoff ? "dropoff" : "pickup",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error);
        return;
      }
      refresh(data.signals);
      notify("Cảm ơn bạn đã báo tin!");
    } catch {
      notify("Chưa gửi được. Bạn thử lại nhé.");
    } finally {
      setBusy(false);
    }
  }
  if (compact)
    return summary ? (
      <p className="flex items-center gap-1 text-xs font-semibold text-brand">
        <Radio size={15} />
        {summary}
      </p>
    ) : null;
  return (
    <section className="space-y-2 rounded-xl border p-3 text-xs">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Radio className="text-brand" size={16} />
        {line} · {station.shortName}
      </h3>
      <p className="text-muted-foreground">
        {summary || "Chưa có tin trong 45 phút qua. Bạn thấy thế nào?"}
      </p>
      <div className="flex flex-wrap gap-1">
        {(Object.keys(pulseLabels) as PulseValue[]).map((v) => (
          <button
            key={v}
            type="button"
            disabled={busy}
            onClick={() => void vote(v)}
            className="min-h-11 rounded-lg bg-brand-soft px-2 font-semibold text-brand hover:bg-emerald-100 disabled:opacity-60"
          >
            {v === "CLEAR"
              ? order.transitMode === "BUS"
                ? "Xe thoáng"
                : "Tàu thoáng"
              : v === "SPACE"
                ? station.integrationMode === "PUDO_COUNTER"
                  ? "Quầy còn chỗ"
                  : "Tủ còn nhiều ngăn trống"
                : pulseLabels[v]}
          </button>
        ))}
      </div>
      <p className="text-muted-foreground">
        {route?.value === "CROWDED"
          ? "Tuyến đang rất đông. Nếu kịp giờ, chờ chuyến sau. "
          : route?.value === "CLEAR"
            ? "Tuyến vừa được báo thoáng. Bạn có thể đi ngay nếu kịp giờ. "
            : ""}
        Gợi ý giờ vắng theo lịch tuyến · 9h–16h30 hoặc sau 19h30.
      </p>
      <div role="status" className="text-brand">
        {busy ? "Đang gửi…" : message}
      </div>
    </section>
  );
}
