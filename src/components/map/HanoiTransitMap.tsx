"use client";

import dynamic from "next/dynamic";
import type { MapLocker } from "./HanoiTransitMapInner";

const HanoiTransitMapInner = dynamic(() => import("./HanoiTransitMapInner"), {
  ssr: false,
  loading: () => (
    <div className="h-[520px] w-full rounded-2xl border border-slate-200 bg-slate-100 animate-pulse flex flex-col items-center justify-center text-muted-foreground text-sm gap-2">
      <div className="h-8 w-8 rounded-full border-2 border-emerald-600 border-t-transparent animate-spin" />
      <span>Đang tải bản đồ…</span>
    </div>
  ),
});

export type { MapLocker };
export { HanoiTransitMapInner as HanoiTransitMap };
