import React from "react";
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  TrainFront,
  Bus,
  Info,
  Package,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

const TONE_STYLES: Record<StatusTone, string> = {
  success: "bg-brand-soft text-brand border-emerald-200/90",
  warning: "bg-[#FEF9E7] text-[#B45309] border-amber-200/90",
  danger: "bg-[#FEF2F2] text-[#B91C1C] border-red-200/90",
  info: "bg-[var(--uw-metro3-bg)] text-metro3 border-blue-200/90",
  neutral: "bg-secondary text-muted-foreground border-border",
};

const DEFAULT_ICONS: Record<StatusTone, LucideIcon> = {
  success: CheckCircle2,
  warning: Clock,
  danger: AlertTriangle,
  info: Info,
  neutral: Package,
};

interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  icon?: LucideIcon;
  className?: string;
}

export function StatusBadge({ tone, label, icon, className }: StatusBadgeProps) {
  const Icon = icon ?? DEFAULT_ICONS[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold leading-none whitespace-nowrap",
        TONE_STYLES[tone],
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
      <span>{label}</span>
    </span>
  );
}

export type TransitLineKey = "METRO_2A" | "METRO_3" | "BUS";

interface TransitLineBadgeProps {
  line: TransitLineKey;
  label?: string;
  className?: string;
}

export function TransitLineBadge({ line, label, className }: TransitLineBadgeProps) {
  const meta =
    line === "METRO_2A"
      ? {
          cls: "bg-brand-soft text-brand border-emerald-200/90",
          dot: "bg-emerald-500",
          defaultLabel: "Metro 2A",
          Icon: TrainFront,
        }
      : line === "METRO_3"
        ? {
            cls: "bg-[var(--uw-metro3-bg)] text-metro3 border-blue-200/90",
            dot: "bg-blue-600",
            defaultLabel: "Metro 3",
            Icon: TrainFront,
          }
        : {
            cls: "bg-[var(--uw-bus-bg)] text-bushub border-orange-200/90",
            dot: "bg-orange-500",
            defaultLabel: "Xe buýt Hà Nội",
            Icon: Bus,
          };

  const Icon = meta.Icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold leading-none whitespace-nowrap",
        meta.cls,
        className,
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", meta.dot)} aria-hidden />
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
      <span>{label ?? meta.defaultLabel}</span>
    </span>
  );
}
