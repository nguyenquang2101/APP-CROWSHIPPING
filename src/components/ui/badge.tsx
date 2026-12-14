import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
  {
    variants: {
      variant: {
        default: "bg-brand-soft text-brand border border-emerald-200/90",
        metro2a: "bg-brand-soft text-brand border border-emerald-200/90",
        metro3: "bg-[var(--uw-metro3-bg)] text-metro3 border border-blue-200/90",
        bus: "bg-[var(--uw-bus-bg)] text-bushub border border-orange-200/90",
        success: "bg-brand-soft text-brand border border-emerald-200/90",
        warning: "bg-[#FEF9E7] text-[#B45309] border border-amber-200/90",
        destructive: "bg-[#FEF2F2] text-[#B91C1C] border border-red-200/90",
        outline: "border border-border text-muted-foreground bg-white",
        secondary: "bg-secondary text-muted-foreground border border-border/60",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
