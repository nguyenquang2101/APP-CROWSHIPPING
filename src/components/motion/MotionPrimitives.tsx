"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import {
  animate,
  AnimatePresence,
  LayoutGroup,
  motion,
  MotionConfig,
  useReducedMotion,
  type HTMLMotionProps,
} from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
export { EmptyState } from "@/components/ui/EmptyState";

export const SPRING_SNAPPY = { type: "spring", stiffness: 420, damping: 32, mass: 0.8 } as const;
export const SPRING_GENTLE = { type: "spring", stiffness: 280, damping: 28, mass: 0.9 } as const;
export const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;
const reveal = { duration: 0.32, ease: EASE_OUT_EXPO };

export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={SPRING_SNAPPY}>
      {children}
    </MotionConfig>
  );
}

export function FadeIn({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...reveal, delay }}
    >
      {children}
    </motion.div>
  );
}

export function ScrollReveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.38, ease: EASE_OUT_EXPO, delay }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerList({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : "hidden"}
      animate="shown"
      variants={{ shown: { transition: { staggerChildren: 0.055 } } }}
    >
      {children}
    </motion.div>
  );
}

export function LiftCard({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.article
      className={cn("uw-card uw-card-interactive", className)}
      whileHover={reduce ? undefined : { y: -3 }}
      transition={SPRING_GENTLE}
      variants={{ hidden: { opacity: 0, y: 12 }, shown: { opacity: 1, y: 0, transition: reveal } }}
    >
      {children}
    </motion.article>
  );
}

export function ActionButton({ className, ...props }: HTMLMotionProps<"button">) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      data-motion=""
      type="button"
      className={cn(buttonVariants({ size: "lg" }), className)}
      whileHover={reduce || props.disabled ? undefined : { y: -1 }}
      whileTap={reduce || props.disabled ? undefined : { scale: 0.97 }}
      transition={SPRING_SNAPPY}
      {...props}
    />
  );
}

export function PulseBeacon({
  tone = "brand",
  className,
}: {
  tone?: "brand" | "amber" | "blue" | "danger" | "muted";
  className?: string;
}) {
  const colorMap = {
    brand: { dot: "bg-emerald-500", ring: "bg-emerald-400" },
    amber: { dot: "bg-amber-500", ring: "bg-amber-400" },
    blue: { dot: "bg-blue-500", ring: "bg-blue-400" },
    danger: { dot: "bg-red-500", ring: "bg-red-400" },
    muted: { dot: "bg-slate-400", ring: "bg-slate-300" },
  }[tone];

  return (
    <span className={cn("relative inline-flex h-2.5 w-2.5 shrink-0", className)} aria-hidden>
      {tone !== "muted" && (
        <span
          className={cn("uw-beacon-ring absolute inset-0 rounded-full", colorMap.ring)}
        />
      )}
      <span className={cn("relative inline-flex h-2.5 w-2.5 rounded-full", colorMap.dot)} />
    </span>
  );
}

export function SpringProgressBar({
  percent,
  barClassName = "bg-brand",
  trackClassName = "bg-emerald-100/80",
  heightClassName = "h-2.5",
}: {
  percent: number;
  barClassName?: string;
  trackClassName?: string;
  heightClassName?: string;
}) {
  const reduce = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className={cn("w-full overflow-hidden rounded-full", trackClassName, heightClassName)}>
      <motion.div
        className={cn("h-full rounded-full", barClassName)}
        initial={reduce ? false : { width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={reduce ? { duration: 0 } : { duration: 0.65, ease: EASE_OUT_EXPO }}
      />
    </div>
  );
}

const integer = new Intl.NumberFormat("vi-VN");
export function AnimatedNumber({
  value,
  from = value,
  suffix = "đ",
  decimals = 0,
}: {
  value: number;
  from?: number;
  suffix?: string;
  decimals?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const current = useRef(from);
  const reduce = useReducedMotion();

  const fmt = (n: number) =>
    decimals > 0
      ? n.toLocaleString("vi-VN", {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        })
      : integer.format(Math.round(n));

  useEffect(() => {
    const draw = (n: number) => {
      current.current = n;
      if (ref.current) ref.current.textContent = fmt(n) + suffix;
    };
    if (reduce || current.current === value) return draw(value);
    const controls = animate(current.current, value, {
      duration: 0.62,
      ease: EASE_OUT_EXPO,
      onUpdate: draw,
    });
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce, value, suffix, decimals]);

  return (
    <span className="tabular-nums">
      <span aria-hidden ref={ref}>
        {fmt(from)}
        {suffix}
      </span>
      <span className="sr-only">
        {fmt(value)}
        {suffix}
      </span>
    </span>
  );
}

type Tab<K extends string> = {
  key: K;
  label: string;
  icon: LucideIcon;
  count?: number;
  dot?: boolean;
  dataTour?: string;
};

export function SlideTabs<K extends string>({
  items,
  value,
  onChange,
  variant = "rail",
  label,
}: {
  items: Tab<K>[];
  value: K;
  onChange: (key: K) => void;
  label: string;
  variant?: "rail" | "bottom" | "row";
}) {
  const id = useId();
  const reduce = useReducedMotion();
  return (
    <LayoutGroup id={id}>
      <nav
        className={cn(
          "uw-tabs",
          variant === "bottom"
            ? "uw-tabs-bottom"
            : variant === "row"
              ? "uw-tabs-row"
              : "uw-tabs-rail",
        )}
        aria-label={label}
      >
        {items.map(({ key, label, icon: Icon, count, dot, dataTour }) => {
          const active = value === key;
          return (
            <button
              key={key}
              type="button"
              data-tour={dataTour}
              aria-current={active ? "page" : undefined}
              onClick={(e) => {
                onChange(key);
                if (
                  e.currentTarget.parentElement &&
                  e.currentTarget.parentElement.scrollWidth >
                    e.currentTarget.parentElement.clientWidth
                ) {
                  e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                }
              }}
            >
              {active && (
                <motion.span
                  className="uw-indicator"
                  layoutId={reduce ? undefined : "active"}
                  transition={SPRING_SNAPPY}
                />
              )}
              <span className="relative">
                <Icon size={19} strokeWidth={active ? 2.25 : 1.85} />
                {dot && <span className="uw-dot" aria-label="Có cập nhật" />}
              </span>
              {label}
              {!!count && <span className="uw-count">{count}</span>}
            </button>
          );
        })}
      </nav>
    </LayoutGroup>
  );
}

export function StepTransition({ step, children }: { step: string | number; children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence initial={false} mode="wait">
      <motion.div
        key={step}
        initial={{ x: reduce ? 0 : 18, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: reduce ? 0 : -14, opacity: 0, transition: { duration: reduce ? 0 : 0.14 } }}
        transition={reduce ? { duration: 0 } : reveal}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
