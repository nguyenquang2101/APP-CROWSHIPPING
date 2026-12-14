"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Pause, Play, Store, TrainFront, KeyRound } from "lucide-react";
import { EASE_OUT_EXPO, SPRING_SNAPPY } from "@/components/motion/MotionPrimitives";

const FLOW_STEPS = [
  {
    id: 0,
    short: "1. Gửi vào tủ",
    Icon: Store,
    highlightX: 162,
    caption: "Cửa hàng đóng gói ≤ 2 kg, dán tem và gửi vào ngăn tủ gần nhất chỉ trong 30 giây.",
  },
  {
    id: 1,
    short: "2. Tiện chuyến",
    Icon: TrainFront,
    highlightX: 320,
    caption: "Sinh viên đi Metro 2A, Metro 3 hoặc xe buýt ghép đơn cùng chiều đi học, không ứng tiền.",
  },
  {
    id: 2,
    short: "3. Lấy bằng mã",
    Icon: KeyRound,
    highlightX: 483,
    caption: "Hàng vào tủ đích — khách chủ động ra lấy bằng mã QR/OTP bất cứ lúc nào 24/7.",
  },
] as const;

function Locker({ x, glowing }: { x: number; glowing?: boolean }) {
  return (
    <g transform={`translate(${x} 150)`}>
      {glowing && (
        <rect
          x="-6"
          y="-6"
          width="74"
          height="96"
          rx="11"
          fill="none"
          stroke="#10b981"
          strokeWidth="3"
          strokeDasharray="6 4"
          opacity="0.85"
        />
      )}
      <rect width="62" height="84" rx="7" fill="#0b3b2e" />
      <rect x="4" y="5" width="54" height="74" rx="4" fill="#a7e3cb" />
      {[0, 1, 2].map((row) => (
        <g key={row} transform={`translate(6 ${7 + 24 * row})`}>
          <rect width="23" height="21" rx="2.5" fill="#f0fdf7" />
          <rect x="26" width="23" height="21" rx="2.5" fill="#c6f1df" />
          <path d="M18 9v3.5m12-3.5v3.5" stroke="#057a55" strokeWidth="2" strokeLinecap="round" />
        </g>
      ))}
      <rect x="29" y="28" width="27" height="24" rx="4" fill="#064e3b" />
      <rect x="34" y="32" width="16" height="10" rx="2" fill="#a7f3d0" />
      <circle cx="42" cy="46.5" r="2" fill="#fbbf24" />
    </g>
  );
}

export function TransitFlow() {
  const [paused, setPaused] = useState(false);
  const [activeStep, setActiveStep] = useState<number>(1);
  const reduce = useReducedMotion();

  const currentStep = FLOW_STEPS[activeStep] ?? FLOW_STEPS[1];

  return (
    <figure className="transit-scene" data-paused={paused}>
      {/* Live Badge + Pause Control */}
      <div className="mb-1 flex items-center justify-between px-1.5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/90 border border-emerald-200/80 px-2.5 py-1 text-[11px] font-semibold text-brand shadow-sm">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Minh họa hành trình xanh Hà Nội
        </span>
        <button
          type="button"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-emerald-200/80 bg-white/90 text-brand hover:bg-white shadow-sm motion-reduce:hidden"
          onClick={() => setPaused((p) => !p)}
          aria-label={paused ? "Tiếp tục minh họa" : "Tạm dừng minh họa"}
        >
          {paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
      </div>

      <svg
        viewBox="0 0 640 282"
        className="w-full h-auto"
        role="img"
        aria-label="Cửa hàng gửi gói vào tủ. Sinh viên đi Metro mang đến tủ đích để khách nhận."
      >
        <defs>
          <pattern id="uw-windows" width="13" height="16" patternUnits="userSpaceOnUse">
            <rect width="6.5" height="8" rx="1" fill="#f3fbf7" />
          </pattern>
          <linearGradient id="uw-train-body" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#f0fdf7" />
          </linearGradient>
          <g id="uw-tree">
            <path d="M0 0v-36" stroke="#115e49" strokeWidth="5" strokeLinecap="round" />
            <ellipse cy="-43" rx="20" ry="29" fill="#34b383" />
            <ellipse cx="6" cy="-49" rx="11" ry="18" fill="#5fd1a5" opacity="0.6" />
            <path
              d="M0-13v-32m0 17-9-8m9 2 8-9"
              stroke="#057a55"
              strokeWidth="2.3"
              fill="none"
              strokeLinecap="round"
            />
          </g>
        </defs>

        {/* Warm Morning Sun with soft halo */}
        <circle className="sun-glow-breathe" cx="472" cy="66" r="56" fill="#fde68a" opacity="0.38" />
        <circle cx="472" cy="66" r="34" fill="#fcd34d" />

        {/* Gently drifting morning clouds */}
        <g className="cloud-drift-slow" fill="#ffffff" opacity="0.92">
          <path d="M36 72a16 16 0 0 1 16-16 28 28 0 0 1 54-3 18 18 0 0 1 22 19z" />
        </g>
        <g className="cloud-drift-fast" fill="#ffffff" opacity="0.88">
          <path d="M326 48a13 13 0 0 1 15-12 20 20 0 0 1 39 4 14 14 0 0 1 14 8z" />
        </g>

        {/* Subtle birds */}
        <path
          d="M214 42q8-3 13 4 6-9 15-7m23-13q6-2 10 3 4-6 11-5"
          stroke="#4b8378"
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
        />

        {/* Stylized Hanoi skyline */}
        {[
          [6, 54, 102],
          [60, 70, 122],
          [142, 42, 86],
          [186, 72, 106],
          [258, 42, 136],
          [334, 58, 124],
          [398, 42, 88],
          [446, 62, 118],
          [514, 48, 84],
          [564, 72, 112],
        ].map(([x, w, y]) => (
          <g key={x}>
            <rect
              x={x}
              y={y}
              width={w}
              height={234 - y}
              rx="4"
              fill={x % 2 ? "#c2e6dc" : "#d3eee7"}
            />
            <rect x={x + 6} y={y + 8} width={w - 12} height={206 - y} fill="url(#uw-windows)" />
          </g>
        ))}

        {/* Hanoi pagoda spire silhouette */}
        <path d="M289 150V96h9V76h9V49h4v27h8v20h10v54z" fill="#9bd5c8" />

        {/* Elevated Hanoi Metro Viaduct */}
        <path d="M166 198h308v13H166zM200 211h26v23h-26zm210 0h26v23h-26z" fill="#84bfb2" />
        <path d="M166 196h308M12 234h616" stroke="#2d6359" strokeWidth="4" strokeLinecap="round" />

        {/* Lush Hanoi street trees */}
        <use href="#uw-tree" x="109" y="234" />
        <use href="#uw-tree" x="546" y="234" />

        {/* Animated Hanoi Elevated Metro Train (Jade + Cobalt accent) */}
        <g className="metro-train">
          {activeStep === 1 && (
            <rect
              x="198"
              y="121"
              width="224"
              height="74"
              rx="14"
              fill="none"
              stroke="#057a55"
              strokeWidth="2.5"
              strokeDasharray="6 4"
              opacity="0.65"
            />
          )}
          <path
            d="M204 184v-46q0-10 12-10h159q18 0 27 16l13 24q6 16-12 16z"
            fill="url(#uw-train-body)"
            stroke="#0b3b2e"
            strokeWidth="2.8"
          />
          <path d="M205 140h193l14 23H205z" fill="#0b3b2e" />
          <path d="M205 166h208v8H205z" fill="#057a55" />
          <path d="M205 175h206v3.5H205z" fill="#2563eb" />
          {[214, 257, 307, 349].map((x) => (
            <g key={x}>
              <rect x={x} y="144" width="31" height="16" rx="3.5" fill="#99e2d8" />
              <path
                d={`M${x + 7} 160l10-16m-3 16 10-16`}
                stroke="#ffffff"
                opacity=".7"
                strokeWidth="2.6"
              />
            </g>
          ))}
          <path d="M298 128v54M208 184h191" stroke="#0b3b2e" strokeWidth="3.5" />
          {[232, 273, 331, 380].map((x) => (
            <circle key={x} cx={x} cy="189" r="5.5" fill="#0f241d" />
          ))}
          <rect x="397" y="167" width="12" height="5" rx="2.5" fill="#fde047" />
        </g>

        {/* Origin Shop Storefront */}
        <g transform="translate(16 132)">
          <rect x="5" y="25" width="80" height="76" rx="4" fill="#fff3d6" />
          <rect x="14" y="48" width="31" height="53" rx="2" fill="#057a55" />
          <rect x="19" y="53" width="21" height="30" rx="1.5" fill="#a7f3d0" />
          <rect x="51" y="48" width="27" height="30" rx="3" fill="#6ec4ae" />
          <path d="M9 0h73l10 28H-1z" fill="#fde6ba" />
          {[0, 1, 2, 3, 4].map((i) => (
            <path key={i} d={`M${9 + i * 16} 0h9l${i * 4 - 7} 28a6 6 0 0 1-12 0z`} fill="#ea7b3c" />
          ))}
          <path d="M9 0h73" stroke="#b95023" strokeWidth="4.5" strokeLinecap="round" />
        </g>

        {/* Origin & Destination Smart Lockers */}
        <Locker x={131} glowing={activeStep === 0} />
        <Locker x={452} glowing={activeStep === 2} />

        {/* Receiver picking up happily */}
        <g transform="translate(583 131)">
          <path
            d="M-11 52l-8 47m25-47 7 47"
            stroke="#0f241d"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <path d="M-19 98h-10m42 0H4" stroke="#057a55" strokeWidth="8" strokeLinecap="round" />
          <path d="M-10 12q-1 13 15 12Q29 11 13-5Q-5-18-10 12" fill="#f6b48b" />
          <path d="M-14 5q1-24 28-14 13 7 6 24H8L5 5z" fill="#0f241d" />
          <path d="M-18 57l5-30q12-12 25 0l6 30z" fill="#057a55" />
          <path
            d="M3 31l-8 14h-23"
            stroke="#f6b48b"
            strokeWidth="9"
            fill="none"
            strokeLinecap="round"
          />
        </g>

        {/* Transit Route Line & Station Nodes */}
        <path d="M60 256h518" stroke="#62a896" strokeWidth="3" strokeDasharray="5 6" />
        {[60, 161, 320, 483, 578].map((x) => {
          const isLit = Math.abs(x - currentStep.highlightX) < 5;
          return (
            <g key={x}>
              {isLit && <circle cx={x} cy="256" r="11" fill="#10b981" opacity="0.22" />}
              <circle
                cx={x}
                cy="256"
                r={isLit ? 7 : 5.5}
                stroke="#057a55"
                strokeWidth="3"
                fill={isLit ? "#057a55" : "#ffffff"}
              />
            </g>
          );
        })}

        {/* Animated Parcel Box */}
        <g className="flow-box">
          <rect
            x="-19"
            y="-17"
            width="38"
            height="34"
            rx="5"
            stroke="#9a4a16"
            strokeWidth="2.4"
            fill="#f59e0b"
          />
          <path d="M-5-16H5v14l-5-3-5 3z" fill="#fef3c7" />
          <path d="M-12 10h10" stroke="#78350f" strokeWidth="2.8" strokeLinecap="round" />
        </g>
      </svg>

      {/* Interactive 3-Step Selector */}
      <div className="mt-2 space-y-2.5 px-1">
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-white/80 p-1 border border-emerald-200/70 backdrop-blur-sm">
          {FLOW_STEPS.map((step) => {
            const Icon = step.Icon;
            const active = activeStep === step.id;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => setActiveStep(step.id)}
                className={`relative isolate flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-semibold transition-colors ${
                  active ? "text-brand-hover" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={reduce ? undefined : "flow-step-pill"}
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 -z-10 rounded-xl bg-brand-soft border border-emerald-200/90 shadow-sm"
                  />
                )}
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.1} />
                <span className="truncate">{step.short}</span>
              </button>
            );
          })}
        </div>

        <AnimatePresence mode="wait">
          <motion.figcaption
            key={currentStep.id}
            initial={reduce ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
            className="text-center text-xs sm:text-[13px] font-medium text-brand-deep/90 px-2 min-h-[2.4rem] flex items-center justify-center"
          >
            {currentStep.caption}
          </motion.figcaption>
        </AnimatePresence>
      </div>
    </figure>
  );
}
