"use client";

import { useState } from "react";
import { Calculator, Ticket, Leaf } from "lucide-react";
import { HANOI_CAMPUS_AREAS, PARCEL_LIMITS, calculateRewardAndFee } from "@/lib/hanoi-constants";
import { AnimatedNumber } from "@/components/motion/MotionPrimitives";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";

const options = ["Metro 3", "Metro 2A", "Xe buýt"];
export function IncomeCalculator({ campus }: { campus?: string | null }) {
  const [open, setOpen] = useState(false);
  const [area, setArea] = useState(
    Math.max(
      0,
      HANOI_CAMPUS_AREAS.findIndex((a) => a.key === campus),
    ),
  );
  const [line, setLine] = useState(Math.min(area, 2));
  const [days, setDays] = useState(5);
  const [daily, setDaily] = useState(1);
  const [bus, setBus] = useState("100000");
  const fare = line === 2 ? Number(bus) : PARCEL_LIMITS.STUDENT_MONTHLY_PASS_VND;
  const count = 4 * days * daily;
  const stops = [5, 6, 3][line];
  const { rewardVnd, co2SavedKg } = calculateRewardAndFee({
    transitMode: line === 2 ? "BUS" : "METRO",
    stationCount: stops,
    weightKg: 0.6,
    peakLevel: "OFF_PEAK",
  });
  const earnings = rewardVnd * count,
    co2 = co2SavedKg * count;
  return (
    <>
      <button
        className="uw-action inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand hover:underline"
        onClick={() => setOpen(true)}
      >
        <Calculator size={18} />
        Tính thu nhập và vé tháng
      </button>
      <ResponsiveSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Tính thu nhập"
        subtitle="Ước tính cho 4 tuần đi học"
      >
        <div className="space-y-5 text-sm">
          <div className="uw-canopy-card space-y-3 p-5 text-white" aria-live="polite">
            <div>Tiền công cho {count} đơn</div>
            <div className="font-display text-3xl font-bold">
              <AnimatedNumber value={earnings} />
            </div>
            <div className="flex items-center gap-2">
              <Ticket size={18} />
              {fare > 0 && Number.isFinite(fare) ? (
                <span>
                  Bù{" "}
                  <b>
                    <AnimatedNumber value={Math.round((earnings * 100) / fare)} suffix="%" />
                  </b>{" "}
                  giá vé tháng
                </span>
              ) : (
                "Nhập giá vé để tính tỉ lệ"
              )}
            </div>
            <div className="flex items-center gap-2">
              <Leaf size={18} />
              <span>
                Giảm <AnimatedNumber value={co2} decimals={2} suffix=" kg CO₂" /> · khoảng{" "}
                <AnimatedNumber value={Math.round(co2 * 11.5)} suffix=" km" /> xe máy
              </span>
            </div>
          </div>
          <label className="block font-medium">
            Cụm trường
            <select
              className="uw-field mt-2"
              value={area}
              onChange={(e) => {
                const i = Number(e.target.value);
                setArea(i);
                setLine(Math.min(i, 2));
              }}
            >
              {HANOI_CAMPUS_AREAS.map((a, i) => (
                <option key={a.key} value={i}>
                  {a.shortName}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {options.map((name, i) => (
              <button
                key={name}
                aria-pressed={i === line}
                onClick={() => setLine(i)}
                className="min-h-11 rounded-lg text-sm font-semibold aria-pressed:bg-white aria-pressed:text-brand aria-pressed:shadow-sm"
              >
                {name}
              </button>
            ))}
          </div>
          {line === 2 && (
            <label className="block">
              Giá vé buýt tháng của bạn (đồng)
              <input
                className="uw-field mt-1"
                type="number"
                min="1"
                step="1000"
                value={bus}
                onChange={(e) => setBus(e.target.value)}
              />
            </label>
          )}
          <label className="block font-semibold">
            Đi học {days} ngày mỗi tuần
            <input
              className="block h-11 w-full accent-brand"
              type="range"
              aria-label="Số ngày đi học mỗi tuần"
              min={1}
              max={7}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            />
          </label>
          <label className="block font-semibold">
            Mang {daily} đơn mỗi ngày
            <input
              className="block h-11 w-full accent-brand"
              type="range"
              aria-label="Số đơn mỗi ngày"
              min={1}
              max={3}
              value={daily}
              onChange={(e) => setDaily(Number(e.target.value))}
            />
          </label>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Tính với {stops} trạm, 0,6 kg/đơn ngoài giờ cao điểm,{" "}
            {rewardVnd.toLocaleString("vi-VN")}đ/đơn.{" "}
            {line === 2
              ? "Giá vé buýt mẫu có thể thay đổi."
              : "Vé tháng Metro học sinh, sinh viên 140.000đ."}{" "}
            Mỗi kg CO₂ tương đương khoảng 11,5 km xe máy theo ước tính của UniWay. Thu nhập thực tế
            tùy đơn có sẵn.
          </p>
        </div>
      </ResponsiveSheet>
    </>
  );
}
