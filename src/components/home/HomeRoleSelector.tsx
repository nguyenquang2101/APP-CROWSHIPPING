"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  GraduationCap,
  Store,
  ArrowRight,
  Search,
  ShieldCheck,
  Leaf,
  Clock,
} from "lucide-react";
import { ActionButton, LiftCard, StaggerList } from "@/components/motion/MotionPrimitives";

export function HomeRoleSelector() {
  const router = useRouter();
  const [busyRole, setBusyRole] = useState<"STUDENT" | "MERCHANT" | null>(null);
  const [trackCode, setTrackCode] = useState("");

  async function enterRole(role: "STUDENT" | "MERCHANT") {
    setBusyRole(role);
    try {
      const res = await fetch("/api/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (res.ok && data.redirectTo) {
        router.push(data.redirectTo);
        router.refresh();
        return;
      }
      router.push(role === "STUDENT" ? "/student" : "/merchant");
    } catch {
      router.push(role === "STUDENT" ? "/student" : "/merchant");
    } finally {
      setBusyRole(null);
    }
  }

  function handleTrackSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = trackCode.trim();
    if (!cleaned) return;
    router.push(`/track/${encodeURIComponent(cleaned)}`);
  }

  return (
    <StaggerList className="grid gap-4 md:grid-cols-3 md:gap-5">
      {/* 1. Student Primary Role Card */}
      <LiftCard className="relative overflow-hidden flex flex-col gap-4 p-5 lg:p-6 border-t-[3px] border-t-brand">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="role-icon bg-brand-soft text-brand border border-emerald-200/80">
              <GraduationCap size={24} strokeWidth={1.9} />
            </span>
            <div>
              <h3 className="text-lg font-bold text-foreground">Sinh viên đi học</h3>
              <p className="text-xs font-medium text-brand">Kiếm thêm ngay trên tuyến đi học</p>
            </div>
          </div>
        </div>

        <p className="flex-1 text-sm leading-relaxed text-muted-foreground">
          Nhận gói hàng nhỏ ≤ 2 kg đúng chiều Metro hoặc xe buýt hằng ngày. Biết trước tiền công và{" "}
          <strong className="text-foreground">tuyệt đối không ứng tiền</strong>.
        </p>

        <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft text-brand px-2.5 py-1">
            <ShieldCheck className="h-3 w-3" /> 0đ ứng tiền
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-sun-soft text-amber-800 px-2.5 py-1">
            <Leaf className="h-3 w-3" /> Bù vé tháng Metro
          </span>
        </div>

        <ActionButton
          disabled={!!busyRole}
          onClick={() => enterRole("STUDENT")}
          className="w-full"
        >
          {busyRole === "STUDENT" ? "Đang mở…" : "Tìm đơn tiện đường"}
          <ArrowRight size={18} />
        </ActionButton>
      </LiftCard>

      {/* 2. Merchant Role Card */}
      <LiftCard className="relative overflow-hidden flex flex-col gap-4 p-5 lg:p-6 border-t-[3px] border-t-bushub">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="role-icon bg-[var(--uw-bus-bg)] text-bushub border border-orange-200/80">
              <Store size={23} strokeWidth={1.9} />
            </span>
            <div>
              <h3 className="text-lg font-bold text-foreground">Cửa hàng</h3>
              <p className="text-xs font-medium text-bushub">Tiết kiệm cước nội đô 25–35%</p>
            </div>
          </div>
        </div>

        <p className="flex-1 text-sm leading-relaxed text-muted-foreground">
          Nạp kiện hàng nhỏ vào tủ khóa hoặc quầy ký gửi gần cửa hàng. Theo dõi từng ga Metro và
          trạng thái khách mở tủ theo thời gian thực.
        </p>

        <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--uw-bus-bg)] text-bushub px-2.5 py-1">
            ≤ 2 kg · 4 mốc ảnh
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary text-muted-foreground px-2.5 py-1">
            Tạo đơn bằng AI
          </span>
        </div>

        <ActionButton
          disabled={!!busyRole}
          onClick={() => enterRole("MERCHANT")}
          className="w-full border border-brand/40 bg-white text-brand shadow-none hover:bg-brand-soft hover:border-brand hover:shadow-none"
        >
          {busyRole === "MERCHANT" ? "Đang mở…" : "Tạo đơn gửi hàng"}
          <ArrowRight size={18} />
        </ActionButton>
      </LiftCard>

      {/* 3. Receiver Tracking Role Card */}
      <LiftCard className="relative overflow-hidden flex flex-col gap-4 p-5 lg:p-6 border-t-[3px] border-t-metro3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="role-icon bg-[var(--uw-metro3-bg)] text-metro3 border border-blue-200/80">
              <Search size={22} strokeWidth={1.9} />
            </span>
            <div>
              <h3 className="text-lg font-bold text-foreground">Khách nhận hàng</h3>
              <p className="text-xs font-medium text-metro3">Lấy hàng tự động 24/7</p>
            </div>
          </div>
        </div>

        <p className="flex-1 text-sm leading-relaxed text-muted-foreground">
          Nhập mã vận đơn để xem hàng đang đi tới ga nào, vị trí tủ nhận hoặc{" "}
          <button
            type="button"
            className="font-semibold text-brand underline decoration-brand/40 underline-offset-2 hover:decoration-brand"
            onClick={() => setTrackCode("UW-M3-1014")}
          >
            điền mã mẫu UW-M3-1014
          </button>
          .
        </p>

        <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--uw-metro3-bg)] text-metro3 px-2.5 py-1">
            <Clock className="h-3 w-3" /> Giữ tủ miễn phí 48h
          </span>
        </div>

        <form onSubmit={handleTrackSubmit} className="relative">
          <input
            className="uw-field pr-[106px] font-mono text-sm"
            placeholder="VD: UW-M3-1014"
            aria-label="Mã đơn hàng"
            required
            value={trackCode}
            onChange={(e) => setTrackCode(e.target.value)}
          />
          <button
            type="submit"
            className="absolute inset-y-1.5 right-1.5 flex items-center gap-1 rounded-lg bg-brand-soft px-3 text-xs font-bold text-brand hover:bg-brand hover:text-white"
          >
            Tra cứu <ArrowRight size={15} />
          </button>
        </form>
      </LiftCard>
    </StaggerList>
  );
}
