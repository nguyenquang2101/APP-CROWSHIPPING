"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { FadeIn, LiftCard, StaggerList } from "@/components/motion/MotionPrimitives";
import { Search, Package, ArrowRight, ShieldCheck, Leaf } from "lucide-react";

const SAMPLE_CODES: { code: string; title: string; stateLabel: string; tone: StatusTone }[] = [
  {
    code: "UW-M3-1014",
    title: "Ga ĐH Quốc gia Hà Nội (Metro 3)",
    stateLabel: "Chờ khách ra lấy",
    tone: "warning",
  },
  {
    code: "UW-BS-1013",
    title: "Trạm Buýt Chùa Bộc (Ngăn M01)",
    stateLabel: "Chờ hơn 24 giờ",
    tone: "danger",
  },
  {
    code: "UW-M3-1011",
    title: "Đang trên tàu Metro 3 · Qua Ga ĐHQG",
    stateLabel: "Đang vận chuyển",
    tone: "info",
  },
  {
    code: "UW-2A-1015",
    title: "Ga Cát Linh (Metro 2A)",
    stateLabel: "Đã nhận hàng",
    tone: "success",
  },
];

export default function TrackLookup() {
  const router = useRouter();
  const [code, setCode] = useState("");

  function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = code.trim();
    if (!cleaned) return;
    router.push(`/track/${encodeURIComponent(cleaned)}`);
  }

  return (
    <div className="min-h-screen bg-background pb-16">
      <main className="mx-auto max-w-3xl px-4 sm:px-6 pt-10 space-y-6">
        <FadeIn className="space-y-2.5 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft border border-emerald-200/80 px-3 py-1 text-xs font-semibold text-brand">
            <Leaf className="h-3.5 w-3.5" /> Hành trình trực tuyến theo từng ga Hà Nội
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
            Tra cứu đơn hàng
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground max-w-xl mx-auto">
            Xem gói hàng đang đi tới ga Metro/trạm buýt nào, vị trí tủ nhận và lấy mã mở tủ 24/7.
          </p>
        </FadeIn>

        {/* Single-Focus Lookup Card */}
        <FadeIn delay={0.05}>
          <Card className="border-t-[3px] border-t-brand">
            <CardContent className="p-5 sm:p-6">
              <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search
                    className="h-5 w-5 text-brand absolute left-3.5 top-3.5"
                    strokeWidth={1.9}
                  />
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    aria-label="Mã đơn hàng"
                    placeholder="Nhập mã đơn, ví dụ UW-M3-1014"
                    className="uw-field pl-11 pr-3 font-mono font-semibold"
                  />
                </div>
                <Button type="submit" size="lg" className="px-6">
                  <span>Tra cứu ngay</span>
                  <ArrowRight className="h-5 w-5" strokeWidth={1.9} />
                </Button>
              </form>
            </CardContent>
          </Card>
        </FadeIn>

        {/* Clickable Live Sample Orders */}
        <FadeIn delay={0.1}>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2">
                <Package className="h-5 w-5 text-brand" strokeWidth={1.9} />
                <span>Đơn mẫu đang hoạt động</span>
              </CardTitle>
              <CardDescription>
                Chọn một mã bên dưới để xem trực tiếp bản đồ, lịch sử ga và mã mở tủ.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <StaggerList className="grid md:grid-cols-2 gap-3">
                {SAMPLE_CODES.map((s) => (
                  <LiftCard key={s.code} className="overflow-hidden">
                    <Link
                      href={`/track/${s.code}`}
                      className="group flex flex-col justify-between gap-3 p-4 h-full bg-white hover:bg-brand-soft/30"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-base text-foreground group-hover:text-brand">
                          {s.code}
                        </span>
                        <StatusBadge tone={s.tone} label={s.stateLabel} />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                        <span className="truncate">{s.title}</span>
                        <ArrowRight
                          className="h-4 w-4 text-brand shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
                          strokeWidth={1.9}
                        />
                      </div>
                    </Link>
                  </LiftCard>
                ))}
              </StaggerList>
            </CardContent>
          </Card>
        </FadeIn>

        <p className="flex items-center justify-center gap-2 text-center text-sm text-muted-foreground">
          <ShieldCheck className="shrink-0 text-brand" size={18} />
          Xác nhận 4 số cuối điện thoại người nhận để mở khóa mã QR &amp; OTP lấy hàng.
        </p>
      </main>
    </div>
  );
}
