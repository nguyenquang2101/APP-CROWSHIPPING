"use client";

import React, { useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { MapLocker } from "@/components/map/HanoiTransitMap";
import {
  HANOI_STUDENT_ROUTE_PRESETS,
  type HanoiStudentRoutePreset,
} from "@/lib/hanoi-transit";
import type { StudentRouteItem } from "./types";
import {
  Train,
  Bus,
  Plus,
  Trash2,
  Clock,
  ArrowRight,
  Power,
  CalendarDays,
  Sparkles,
} from "lucide-react";

interface RoutesTabProps {
  routes: StudentRouteItem[];
  lockers: MapLocker[];
  onRefresh: () => Promise<void>;
}

const WEEKDAYS = [
  { key: "T2", label: "Thứ 2" },
  { key: "T3", label: "Thứ 3" },
  { key: "T4", label: "Thứ 4" },
  { key: "T5", label: "Thứ 5" },
  { key: "T6", label: "Thứ 6" },
  { key: "T7", label: "Thứ 7" },
  { key: "CN", label: "Chủ nhật" },
];

const SLOT_PRESETS = [
  { label: "Ca sáng", slot: "06:45–08:15", peak: true },
  { label: "Ca trưa", slot: "12:15–13:45", peak: false },
  { label: "Ca chiều", slot: "16:45–18:30", peak: true },
  { label: "Buổi tối", slot: "19:00–20:30", peak: false },
];

const HANOI_WEEKDAY_MAP: Record<string, string> = {
  Sun: "CN",
  Mon: "T2",
  Tue: "T3",
  Wed: "T4",
  Thu: "T5",
  Fri: "T6",
  Sat: "T7",
};

function getHanoiTodayKey(): string {
  try {
    const short = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(new Date());
    return HANOI_WEEKDAY_MAP[short] ?? "T2";
  } catch {
    return ["CN", "T2", "T3", "T4", "T5", "T6", "T7"][new Date().getDay()];
  }
}

export function RoutesTab({ routes, lockers, onRefresh }: RoutesTabProps) {
  const [mode, setMode] = useState<"METRO" | "BUS">("METRO");
  const [lineCode, setLineCode] = useState("2A");
  const [originLockerId, setOriginLockerId] = useState("");
  const [destLockerId, setDestLockerId] = useState("");
  const [label, setLabel] = useState("");
  const [selectedDays, setSelectedDays] = useState<string[]>(["T2", "T4", "T6"]);
  const [scheduleSlot, setScheduleSlot] = useState("06:45–08:15");
  const [isPeakHour, setIsPeakHour] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const todayKey = getHanoiTodayKey();

  const selectableLockers = useMemo(() => {
    const active = lockers.filter((l) => l.status === "ACTIVE");
    if (mode === "METRO") {
      return active.filter((l) => l.lineCode === lineCode);
    }
    return active.filter((l) => l.type === "BUS_HUB" || l.code === "S8" || l.code === "C01");
  }, [lockers, mode, lineCode]);

  const weeklyMatrix = useMemo(() => {
    return WEEKDAYS.map((day) => {
      const matching = routes.filter((r) => {
        if (!r.isActive) return false;
        const d = r.daysOfWeek.toUpperCase();
        return (
          d.includes(day.key) ||
          d.includes("HÀNG NGÀY") ||
          d.includes("T2-CN") ||
          (d.includes("T2-T6") && ["T2", "T3", "T4", "T5", "T6"].includes(day.key))
        );
      });
      return { ...day, routes: matching };
    });
  }, [routes]);

  function toggleDay(dayKey: string) {
    setSelectedDays((prev) =>
      prev.includes(dayKey) ? prev.filter((d) => d !== dayKey) : [...prev, dayKey],
    );
  }

  function applyCampusPreset(preset: HanoiStudentRoutePreset) {
    setError(null);
    setMode(preset.mode);
    setLineCode(preset.lineCode);
    setSelectedDays(preset.daysOfWeek);
    setScheduleSlot(preset.scheduleSlot);
    setIsPeakHour(preset.isPeakHour);
    setLabel(preset.shortTitle);
    const active = lockers.filter((l) => l.status === "ACTIVE");
    const orig = active.find((l) => l.code === preset.originCode);
    const dest = active.find((l) => l.code === preset.destCode);
    if (orig) setOriginLockerId(orig.id);
    if (dest) setDestLockerId(dest.id);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!originLockerId || !destLockerId) {
      setError("Vui lòng chọn trạm xuất phát và trạm đích");
      return;
    }
    if (originLockerId === destLockerId) {
      setError("Trạm đi và trạm đến phải khác nhau");
      return;
    }
    if (selectedDays.length === 0) {
      setError("Vui lòng chọn ít nhất 1 ngày trong tuần (T2–CN)");
      return;
    }

    setSaving(true);
    try {
      const daysStr = WEEKDAYS.filter((w) => selectedDays.includes(w.key))
        .map((w) => w.key)
        .join(",");
      const origin = selectableLockers.find((l) => l.id === originLockerId);
      const dest = selectableLockers.find((l) => l.id === destLockerId);
      const autoLabel =
        label.trim() ||
        `${daysStr}: ${origin?.shortName ?? ""} → ${dest?.shortName ?? ""} (${
          mode === "METRO" ? `Metro ${lineCode}` : `Buýt ${lineCode}`
        })`;

      const res = await fetch("/api/student/routes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: autoLabel,
          mode,
          lineCode,
          originLockerId,
          destLockerId,
          daysOfWeek: daysStr,
          scheduleSlot,
          isPeakHour,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Không thể thêm lịch đi học");
        return;
      }
      setLabel("");
      await onRefresh();
    } catch {
      setError("Mất kết nối mạng khi lưu lịch đi học. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleRoute(route: StudentRouteItem) {
    setBusyId(route.id);
    setError(null);
    try {
      const res = await fetch(`/api/student/routes/${route.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !route.isActive }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error || "Không thể cập nhật trạng thái tuyến.");
        return;
      }
      await onRefresh();
    } catch {
      setError("Mất kết nối khi cập nhật trạng thái tuyến.");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteRoute(route: StudentRouteItem) {
    if (!window.confirm(`Xóa hành trình "${route.label}" khỏi lịch đi học?`)) return;
    setBusyId(route.id);
    setError(null);
    try {
      const res = await fetch(`/api/student/routes/${route.id}`, { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error || "Không thể xóa tuyến.");
        return;
      }
      await onRefresh();
    } catch {
      setError("Mất kết nối khi xóa tuyến.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Weekly Class Schedule Overview (Thứ 2 -> Chủ nhật) */}
      <Card className="border-emerald-200 bg-white">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2 text-slate-900">
                <CalendarDays className="h-5 w-5 text-brand" />
                Lịch đi học cố định trong tuần (Thứ 2 → Chủ nhật)
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                UniWay tự động đẩy ưu tiên các đơn hàng khớp đúng thứ &amp; khung giờ sắp lên tàu/xe
                của bạn.
              </CardDescription>
            </div>
            <Badge variant="metro2a">
              <Sparkles className="h-3 w-3" />
              Hôm nay: {WEEKDAYS.find((d) => d.key === todayKey)?.label}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {weeklyMatrix.map((day) => {
              const isToday = day.key === todayKey;
              return (
                <div
                  key={day.key}
                  className={`rounded-xl border p-2.5 space-y-1.5 min-h-[96px] ${
                    isToday
                      ? "border-emerald-500 bg-emerald-50/80 ring-1 ring-emerald-200"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-extrabold ${
                        isToday ? "text-emerald-800" : "text-slate-700"
                      }`}
                    >
                      {day.label}
                    </span>
                    {isToday && (
                      <span className="text-xs font-extrabold bg-brand text-white px-1.5 py-0.5 rounded-full">
                        Nay
                      </span>
                    )}
                  </div>
                  {day.routes.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic pt-1">Không có lịch</p>
                  ) : (
                    <div className="space-y-1">
                      {day.routes.map((r) => (
                        <div
                          key={r.id}
                          className={`rounded-lg px-2 py-1 text-xs font-semibold leading-tight ${
                            r.mode === "METRO"
                              ? r.lineCode === "2A"
                                ? "bg-emerald-100 text-emerald-900"
                                : "bg-blue-100 text-blue-900"
                              : "bg-orange-100 text-orange-900"
                          }`}
                        >
                          <p className="font-extrabold">
                            {r.mode === "METRO" ? `M${r.lineCode}` : `B${r.lineCode}`} ·{" "}
                            {r.scheduleSlot}
                          </p>
                          <p className="truncate opacity-85">
                            {r.originLocker.shortName} → {r.destLocker.shortName}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className="grid lg:grid-cols-5 gap-5">
        {/* Saved Routes List */}
        <div className="lg:col-span-3 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="font-bold text-base text-foreground">
                Hành trình đi học/đi làm cố định ({routes.length}/6 tuyến)
              </h3>
              <p className="text-xs text-muted-foreground">
                Lưu tối đa 6 hành trình quen thuộc để tự gắn nhãn &ldquo;Trùng tuyến đi học của
                bạn&rdquo; (0 phạt khi tắt/bật).
              </p>
            </div>
            <Badge variant={routes.length >= 6 ? "bus" : "metro2a"}>
              {routes.length}/6 hành trình
            </Badge>
          </div>

          {routes.map((r) => (
            <Card
              key={r.id}
              className={r.isActive ? "border-emerald-200 bg-white" : "border-slate-200 opacity-70"}
            >
              <CardContent className="p-4 flex items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Badge
                      variant={
                        r.mode === "METRO" ? (r.lineCode === "2A" ? "metro2a" : "metro3") : "bus"
                      }
                    >
                      {r.mode === "METRO" ? (
                        <Train className="h-3 w-3" />
                      ) : (
                        <Bus className="h-3 w-3" />
                      )}
                      {r.mode === "METRO" ? `Metro ${r.lineCode}` : `Buýt ${r.lineCode}`}
                    </Badge>
                    <span className="text-xs font-bold text-slate-900">{r.label}</span>
                  </div>
                  <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <span>
                      {r.originLocker.code} · {r.originLocker.shortName}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-brand" />
                    <span>
                      {r.destLocker.code} · {r.destLocker.shortName}
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <Clock className="h-3 w-3 text-brand" />
                      {r.daysOfWeek} · {r.scheduleSlot}
                    </span>
                    <span>·</span>
                    <span>{r.isPeakHour ? "Giờ cao điểm" : "Giờ thấp điểm"}</span>
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant={r.isActive ? "default" : "outline"}
                    disabled={busyId === r.id}
                    onClick={() => void toggleRoute(r)}
                    className="h-9 px-3 text-xs"
                  >
                    <Power className="h-3.5 w-3.5" />
                    {r.isActive ? "Bật" : "Tắt"}
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={busyId === r.id}
                    aria-label={`Xóa hành trình ${r.label}`}
                    onClick={() => void deleteRoute(r)}
                    className="h-9 w-9 text-muted-foreground hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Add New Weekly Schedule Route Form */}
        <Card className="lg:col-span-2 h-fit">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Plus className="h-4 w-4 text-brand" />
              Thêm Lịch đi học &amp; Tuyến quen thuộc
            </CardTitle>
            <CardDescription className="text-xs">
              Tự động tăng Điểm tương thích (Match Score) khi gần giờ lên tàu/xe.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-3 text-xs">
              {/* 1-Tap Hanoi Campus Route Presets */}
              <div className="rounded-xl border border-emerald-200 bg-brand-soft/50 p-2.5 space-y-1.5">
                <p className="font-bold text-foreground flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5 text-brand" />
                  Điền nhanh tuyến trường ĐH Hà Nội (1 chạm)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {HANOI_STUDENT_ROUTE_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyCampusPreset(p)}
                      className="rounded-lg border border-emerald-200 bg-white hover:bg-emerald-50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-800 transition-colors"
                    >
                      <span className="block font-bold text-brand">{p.shortTitle}</span>
                      <span className="text-[10px] text-muted-foreground">{p.campusNote}</span>
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <p className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-red-700 font-medium">
                  {error}
                </p>
              )}

              {/* Weekday Toggle Chips T2 -> CN */}
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">
                  Chọn các thứ đi học trong tuần *
                </label>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                  {WEEKDAYS.map((day) => {
                    const active = selectedDays.includes(day.key);
                    return (
                      <button
                        key={day.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleDay(day.key)}
                        className={`min-h-[40px] py-2 rounded-lg text-xs font-extrabold border transition-transform ${
                          active
                            ? "bg-brand text-white border-emerald-600 shadow-sm"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        {day.key}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Time Slot Presets */}
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Khung giờ đi học</label>
                <div className="grid grid-cols-2 gap-1.5 mb-2">
                  {SLOT_PRESETS.map((p) => (
                    <button
                      key={p.slot}
                      type="button"
                      onClick={() => {
                        setScheduleSlot(p.slot);
                        setIsPeakHour(p.peak);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-left ${
                        scheduleSlot === p.slot
                          ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                          : "border-slate-200 text-slate-600"
                      }`}
                    >
                      <span className="font-bold">{p.label}:</span> {p.slot}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={scheduleSlot}
                  onChange={(e) => setScheduleSlot(e.target.value)}
                  placeholder="07:00–08:30"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>

              {/* Mode Selector */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMode("METRO");
                    setLineCode("2A");
                    setOriginLockerId("");
                    setDestLockerId("");
                  }}
                  className={`py-2 rounded-xl border font-bold flex items-center justify-center gap-1.5 ${
                    mode === "METRO"
                      ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                      : "border-slate-200 text-slate-600"
                  }`}
                >
                  <Train className="h-3.5 w-3.5" />
                  Metro Hà Nội
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("BUS");
                    setLineCode("26");
                    setOriginLockerId("");
                    setDestLockerId("");
                  }}
                  className={`py-2 rounded-xl border font-bold flex items-center justify-center gap-1.5 ${
                    mode === "BUS"
                      ? "border-orange-500 bg-orange-50 text-orange-800"
                      : "border-slate-200 text-slate-600"
                  }`}
                >
                  <Bus className="h-3.5 w-3.5" />
                  Xe buýt
                </button>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {mode === "METRO"
                    ? "Chọn tuyến Metro"
                    : "Số hiệu tuyến Buýt (VD: 26, 32, 01, BRT01)"}
                </label>
                {mode === "METRO" ? (
                  <select
                    value={lineCode}
                    onChange={(e) => {
                      setLineCode(e.target.value);
                      setOriginLockerId("");
                      setDestLockerId("");
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="2A">Tuyến 2A (Cát Linh – Yên Nghĩa)</option>
                    <option value="3">Tuyến số 3 (Nhổn – Cầu Giấy)</option>
                  </select>
                ) : (
                  <input
                    type="text"
                    value={lineCode}
                    onChange={(e) => setLineCode(e.target.value)}
                    placeholder="26"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Ga / Trạm xuất phát *
                </label>
                <select
                  value={originLockerId}
                  onChange={(e) => setOriginLockerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                >
                  <option value="">-- Chọn trạm đi --</option>
                  {selectableLockers.map((l) => (
                    <option key={l.id} value={l.id}>
                      [{l.code}] {l.shortName} — {l.district}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Ga / Trạm đích *</label>
                <select
                  value={destLockerId}
                  onChange={(e) => setDestLockerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                >
                  <option value="">-- Chọn trạm đến --</option>
                  {selectableLockers.map((l) => (
                    <option key={l.id} value={l.id}>
                      [{l.code}] {l.shortName} — {l.district}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Tên gợi nhớ (Tùy chọn)
                </label>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="VD: Sáng T2-T4-T6 đi học ĐH GTVT"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>

              <Button
                type="submit"
                disabled={saving || routes.length >= 6}
                className="w-full min-h-[44px] font-bold"
              >
                <Plus className="h-4 w-4" />
                {routes.length >= 6
                  ? "Đã đủ 6/6 hành trình (Hãy xóa bớt 1 tuyến cũ)"
                  : saving
                    ? "Đang lưu hành trình..."
                    : `Lưu hành trình (${routes.length}/6)`}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
