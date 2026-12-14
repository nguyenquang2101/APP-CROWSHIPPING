"use client";

import dynamic from "next/dynamic";
import type { LiveMapLockerNode, LiveMapOrderSnapshot } from "./LiveShipmentMapInner";

const LiveShipmentMapInner = dynamic(() => import("./LiveShipmentMapInner"), {
  ssr: false,
  loading: () => (
    <div className="h-[310px] w-full rounded-2xl border border-slate-200 bg-slate-100 animate-pulse flex flex-col items-center justify-center text-muted-foreground text-xs gap-2">
      <div className="h-7 w-7 rounded-full border-2 border-emerald-600 border-t-transparent animate-spin" />
      <span>Đang tải bản đồ hành trình trực tuyến Hà Nội...</span>
    </div>
  ),
});

export type { LiveMapLockerNode, LiveMapOrderSnapshot };
export { LiveShipmentMapInner as LiveShipmentMap };
