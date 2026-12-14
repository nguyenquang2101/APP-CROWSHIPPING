import React, { CSSProperties as CSS, ReactNode as Kids } from "react";
import { spring, interpolate, useCurrentFrame } from "remotion";
import { Check, MapPin, ArrowRight } from "lucide-react";

export const forest = "#0B3B2E",
  jade = "#065F46",
  lime = "#BEF264",
  mint = "#D9F99D",
  paper = "#F5F7F4",
  blue = "#1D4ED8",
  amber = "#B45309",
  ink = "#102F29",
  teal = "#087B65",
  muted = "#45645B";
export const lift = "0 12px 28px #082f2520,0 2px 3px #0a41250d";
export const abs = (left: number, top: number, width?: number | string, height?: number | string): CSS => ({
  position: "absolute",
  left,
  top,
  width,
  height,
});
export const row = (gap = 16): CSS => ({ display: "flex", alignItems: "center", gap });
export const text = (size: number, weight = 700, color = forest): CSS => ({
  fontSize: size,
  fontWeight: weight,
  letterSpacing: -size * 0.032,
  color,
  lineHeight: 1.22,
});
export const panel = (r = 34, bg = "#fff"): CSS => ({
  background: bg,
  borderRadius: r,
  boxShadow: lift,
  border: "1px solid #11463511",
});
export const line = (f: number, a: number, b: number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
export const ease = (f: number, a: number, b: number) => {
  const u = line(f, a, b);
  return u * u * (3 - 2 * u);
};
export const pop = (f: number, delay = 0) =>
  spring({ frame: Math.max(0, f - delay), fps: 30, config: { damping: 18, mass: 0.76, stiffness: 138 } });
export const movement = (f: number, delay = 0, amt = 35): CSS => {
  const p = pop(f, delay);
  return {
    transform: "translateY(" + (1 - p) * amt + "px) scale(" + (0.982 + 0.018 * p) + ")",
    opacity: line(f, delay, delay + 8),
  };
};
export function In({
  at = 0,
  children,
  style,
  exit = 9999,
}: {
  at?: number;
  children: Kids;
  style?: CSS;
  exit?: number;
}) {
  const f = useCurrentFrame(),
    p = ease(f, exit - 8, exit);
  if (f < at || f >= exit) return null;
  const tr = movement(f, at);
  return (
    <div
      style={{
        ...style,
        ...tr,
        opacity: line(f, at, at + 7) * (1 - p),
        transform: tr.transform + " translateY(" + -p * 18 + "px)",
      }}
    >
      {children}
    </div>
  );
}
export function Logo({ size = 58, light = false }: { size?: number; light?: boolean }) {
  return (
    <div
      style={{
        ...row(size * 0.23),
        ...text(size * 0.83, 800, light ? "white" : forest),
        letterSpacing: -size * 0.054,
      }}
    >
      <svg width={size} height={size} viewBox="0 0 40 40">
        <rect width={40} height={40} rx="12" fill={light ? lime : jade} />
        <path
          d="M10 11v10a10 10 0 0 0 20 0V10m-5 5 5-5 5 5"
          fill="none"
          stroke={light ? forest : "#fff"}
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="10" cy="11" r="3.6" fill={light ? amber : "#fde68a"} />
      </svg>
      <span>
        Uni<span style={{ color: light ? lime : teal }}>Way</span>
      </span>
    </div>
  );
}
export function Badge({
  children,
  bg = mint,
  fg = forest,
  sz = 26,
}: {
  children: Kids;
  bg?: string;
  fg?: string;
  sz?: number;
}) {
  return (
    <div
      style={{
        ...row(10),
        ...text(sz, 700, fg),
        background: bg,
        padding: "11px 20px",
        borderRadius: 90,
        width: "fit-content",
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </div>
  );
}
export function Dot({
  children,
  bg = mint,
  color = forest,
  size = 70,
}: {
  children: Kids;
  bg?: string;
  color?: string;
  size?: number;
}) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.31,
        background: bg,
        color,
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
      }}
    >
      {children}
    </div>
  );
}
export function Heading({
  hint,
  title,
  dark = false,
  top = 150,
}: {
  hint: string;
  title: string;
  dark?: boolean;
  top?: number;
}) {
  return (
    <In style={{ ...abs(98, top, 1760), ...row(28) }}>
      <Badge sz={26} bg={dark ? lime : forest} fg={dark ? forest : "white"}>
        {hint}
      </Badge>
      <div style={text(59, 800, dark ? "white" : forest)}>{title}</div>
    </In>
  );
}
export function Phone({ children, w = 455, h = 704 }: { children: Kids; w?: number; h?: number }) {
  return (
    <div
      style={{
        position: "relative",
        background: "#12362E",
        padding: 11,
        borderRadius: 58,
        width: w,
        height: h,
        boxShadow: "0 26px 44px #0B3B2E36, inset 0 0 0 3px #45665D",
      }}
    >
      <div
        style={{
          position: "relative",
          borderRadius: 48,
          background: "#FCFDFB",
          height: "100%",
          overflow: "hidden",
        }}
      >
        <div
          style={{ height: 54, ...row(), justifyContent: "space-between", padding: "0 32px", ...text(21) }}
        >
          08:15
          <div style={{ borderRadius: 30, width: 112, height: 26, background: ink, marginLeft: 12 }} />
          <svg width="66" height="23">
            <path d="M3 18v-4m6 4v-8m6 8V6m6 12V2" stroke={ink} strokeWidth="4" />
            <rect x="30" y="4" width="31" height="15" rx="4" stroke={ink} strokeWidth="2" fill="none" />
            <rect x="33" y="7" width="23" height="9" rx="2" fill={ink} />
          </svg>
        </div>
        {children}
        <div style={{ ...abs(w * 0.33, h - 42, "32%", 6), background: ink, borderRadius: 9 }} />
      </div>
    </div>
  );
}
export function Ticket({ to = false }: { to?: boolean }) {
  return (
    <div style={{ ...row(11), ...text(27, 700, blue) }}>
      <MapPin size={29} /> {to ? "Ga Cầu Giấy" : "Ga Cầu Diễn"} <ArrowRight size={23} />
    </div>
  );
}
export function Tick({ size = 32 }: { size?: number }) {
  return (
    <div
      style={{
        display: "grid",
        placeItems: "center",
        borderRadius: 50,
        background: lime,
        color: forest,
        width: size,
        height: size,
        flexShrink: 0,
      }}
    >
      <Check size={size * 0.68} strokeWidth={3.5} />
    </div>
  );
}
export function Matrix({ size = 90 }: { size?: number }) {
  const eye = (x: number, y: number) => x >= 0 && x <= 6 && y >= 0 && y <= 6;
  return (
    <svg width={size} height={size} viewBox="-1 -1 23 23" style={{ display: "block" }}>
      <rect x="-1" y="-1" width="23" height="23" fill="white" />
      {[
        [0, 0],
        [14, 0],
        [0, 14],
      ].map(([x, y], i) => (
        <g key={i} transform={"translate(" + x + " " + y + ")"}>
          <path fill={ink} fillRule="evenodd" d="M0 0H7V7H0Z M1 1H6V6H1Z M2 2H5V5H2Z" />
        </g>
      ))}
      {Array.from({ length: 441 }, (_, i) => {
        const x = i % 21,
          y = Math.floor(i / 21);
        return eye(x, y) || eye(x - 14, y) || eye(x, y - 14) || Math.sin(i * i + 55) < 0.1 ? null : (
          <rect key={i} x={x} y={y} width={1} height={1} fill={ink} />
        );
      })}
    </svg>
  );
}
