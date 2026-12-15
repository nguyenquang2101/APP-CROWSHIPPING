import { IncomeCalculator } from "@/components/student/IncomeCalculator";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { AppNavbar } from "@/components/AppNavbar";
import { HomeRoleSelector } from "@/components/home/HomeRoleSelector";
import { TransitFlow } from "@/components/home/TransitFlow";
import { TransitLineBadge } from "@/components/ui/StatusBadge";
import { FadeIn, ScrollReveal } from "@/components/motion/MotionPrimitives";
import {
  ArrowUpRight,
  MapPin,
  Leaf,
  ShieldCheck,
  Clock,
  Box,
  CheckCircle2,
  Sparkles,
} from "lucide-react";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [activeLockers, studentCo2Agg] = await Promise.all([
    prisma.smartLocker.findMany({
      where: { status: "ACTIVE" },
      select: { availableSlots: true, totalSlots: true },
    }),
    prisma.user.aggregate({
      where: { role: "STUDENT" },
      _sum: { totalCo2Saved: true, completedOrders: true },
    }),
  ]);

  const available = activeLockers.reduce((sum, l) => sum + l.availableSlots, 0);
  const totalCo2Kg = Number((studentCo2Agg._sum.totalCo2Saved ?? 18.4).toFixed(1));

  return (
    <>
      <AppNavbar />
      <main className="uw-wrap pb-12">
        {/* Hero Section */}
        <section className="grid items-center gap-8 py-7 md:grid-cols-[0.94fr_1.06fr] md:gap-10 md:py-12">
          <FadeIn className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <TransitLineBadge line="METRO_2A" />
              <TransitLineBadge line="METRO_3" />
              <TransitLineBadge line="BUS" label="Xe buýt Hà Nội" />
            </div>

            <h1 className="font-display text-[clamp(2.2rem,4.3vw,3.65rem)] font-extrabold leading-[1.13] tracking-[-0.04em] text-foreground">
              Gửi hàng xanh theo{" "}
              <span className="relative inline-block text-brand">
                chuyến đi học.
                <svg
                  viewBox="0 0 260 12"
                  className="absolute -bottom-1 left-0 w-full h-3 text-emerald-300/80 -z-10"
                  aria-hidden
                >
                  <path
                    d="M3 8.5Q65 2 130 6.5T257 5.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="6"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h1>

            <p className="max-w-lg text-[15px] leading-relaxed text-muted-foreground sm:text-[17px]">
              Sinh viên đi tàu điện &amp; xe buýt Hà Nội nhận gửi gọn gói hàng ≤ 2 kg qua mạng lưới
              tủ khóa thông minh. Không đi vòng xe máy, giảm phát thải carbon, khách lấy hàng 24/7.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/student"
                className="uw-action inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand px-5 text-[15px] font-semibold text-white shadow-sm hover:bg-brand-hover hover:shadow-glow"
              >
                <Sparkles className="h-4 w-4 text-amber-200" strokeWidth={2} />
                <span>Thử vai Sinh viên ngay</span>
                <ArrowUpRight className="h-4 w-4" />
              </Link>
              <Link
                href="/map"
                className="uw-action inline-flex min-h-12 items-center gap-2 rounded-xl border border-border bg-white px-4 text-sm font-semibold text-foreground hover:border-brand/40 hover:bg-brand-soft/50 hover:text-brand"
              >
                <MapPin className="h-4 w-4 text-brand" strokeWidth={2} />
                <span>
                  {activeLockers.length} điểm gửi nhận · {available} ngăn trống
                </span>
              </Link>
            </div>
            <IncomeCalculator />
          </FadeIn>

          <FadeIn delay={0.08}>
            <TransitFlow />
          </FadeIn>
        </section>

        {/* Live Green Impact Strip (real DB stats) */}
        <ScrollReveal className="mb-9">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              {
                icon: Box,
                iconCls: "bg-brand-soft text-brand",
                value: `${activeLockers.length} trạm · ${available} ngăn`,
                label: "Tủ khóa & quầy ký gửi sẵn sàng",
              },
              {
                icon: Leaf,
                iconCls: "bg-emerald-100/90 text-emerald-800",
                value: `${totalCo2Kg.toLocaleString("vi-VN")} kg CO₂`,
                label: "Khí thải giảm nhờ giao tiện chuyến",
              },
              {
                icon: ShieldCheck,
                iconCls: "bg-sun-soft text-amber-800",
                value: "0đ ứng tiền",
                label: "Bảo vệ 4 mốc ảnh · Không thu hộ",
              },
              {
                icon: Clock,
                iconCls: "bg-[var(--uw-metro3-bg)] text-metro3",
                value: "Nhận tủ 24/7",
                label: "Giữ hàng miễn phí 48 giờ tại ga",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="uw-card px-4 py-3.5 flex items-center gap-3 bg-white/95"
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${item.iconCls}`}
                  >
                    <Icon className="h-5 w-5" strokeWidth={1.9} />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-sm sm:text-base font-bold text-foreground truncate">
                      {item.value}
                    </p>
                    <p className="text-[11px] sm:text-xs text-muted-foreground leading-snug line-clamp-1">
                      {item.label}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </ScrollReveal>

        {/* Role Selection Grid */}
        <section aria-labelledby="pick-role" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-brand">
                Trải nghiệm ngay trong 1 chạm
              </p>
              <h2
                id="pick-role"
                className="mt-0.5 font-display text-xl font-bold tracking-tight text-foreground md:text-2xl"
              >
                Bạn muốn làm gì hôm nay?
              </h2>
            </div>
            <Link
              href="/kiosk"
              className="text-xs sm:text-sm font-semibold text-brand hover:underline inline-flex items-center gap-1"
            >
              Trải nghiệm mở tủ thông minh 3D <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
          <HomeRoleSelector />
        </section>

        {/* Editorial Story Card featuring Bespoke Hanoi Student Transit Artwork */}
        <ScrollReveal className="mt-10">
          <section className="uw-card overflow-hidden grid md:grid-cols-[1.05fr_0.95fr] items-center bg-white">
            <div className="p-6 sm:p-8 space-y-4">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft border border-emerald-200/80 px-3 py-1 text-xs font-semibold text-brand">
                <Leaf className="h-3.5 w-3.5" /> Vì sao sinh viên &amp; cửa hàng chọn UniWay?
              </span>
              <h2 className="font-display text-xl sm:text-2xl font-bold leading-snug tracking-tight text-foreground">
                Một chuyến đi học quen thuộc — hai giá trị xanh cho Hà Nội
              </h2>
              <ul className="space-y-3 text-sm text-muted-foreground">
                {[
                  {
                    title: "Thu nhập phụ đều đặn, đủ bù vé tháng Metro 140.000đ",
                    desc: "Chỉ nhận đơn trùng tuyến Metro 2A, Metro 3 hoặc xe buýt đi học — gọn nhẹ trong ba lô ≤ 2 kg.",
                  },
                  {
                    title: "Tăng tỷ lệ giao thành công chặng cuối lên gần tuyệt đối",
                    desc: "Không gọi điện hẹn giờ rườm rà; hàng nằm an toàn trong Smart Locker & quầy ký gửi 48 giờ.",
                  },
                  {
                    title: "Minh bạch quyền lợi 4 bên bằng chuỗi ảnh 4 mốc",
                    desc: "Sinh viên có quyền từ chối miễn phí nếu vỏ hộp móp/ướt ngay tại tủ đi.",
                  },
                ].map((point) => (
                  <li key={point.title} className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-5 w-5 text-brand shrink-0 mt-0.5" strokeWidth={2} />
                    <span>
                      <strong className="text-foreground block">{point.title}</strong>
                      <span className="text-xs sm:text-sm">{point.desc}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative h-full min-h-[240px] sm:min-h-[300px] bg-[#E7F7F0] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/illustrations/hanoi-student-transit.jpg"
                alt="Sinh viên Hà Nội đi tàu điện trên cao giao gói hàng nhỏ qua tủ khóa thông minh UniWay"
                width={800}
                height={533}
                className="h-full w-full object-cover"
              />
              <div className="absolute bottom-3 left-3 right-3 rounded-xl bg-white/[0.92] backdrop-blur-md border border-emerald-200/80 px-3.5 py-2.5 flex items-center justify-between gap-2 shadow-sm">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground truncate">
                    Mạng lưới Metro 2A · Metro 3 · Xe buýt
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    20 ga trên cao + 12 cụm trung chuyển đại học
                  </p>
                </div>
                <span className="rounded-lg bg-brand px-2.5 py-1 text-[11px] font-bold text-white shrink-0">
                  Xanh 100%
                </span>
              </div>
            </div>
          </section>
        </ScrollReveal>

        {/* Minimalist Footer */}
        <footer className="mt-10 flex flex-wrap items-center gap-x-6 border-t border-border py-4 text-xs font-medium text-muted-foreground">
          <span className="mr-auto flex items-center gap-1.5">
            <Leaf className="h-3.5 w-3.5 text-brand" />
            UniWay · Giao hàng tiện chuyến xanh tại Hà Nội
          </span>
          <Link className="py-2 hover:text-brand" href="/kiosk">
            Thử mở tủ
          </Link>
          <Link className="py-2 hover:text-brand" href="/pudo">
            Điểm ký gửi
          </Link>
          <Link className="py-2 hover:text-brand" href="/legal">
            Pháp lý &amp; Bảo mật
          </Link>
          <Link className="py-2 hover:text-brand" href="/admin">
            Quản trị
          </Link>
        </footer>
      </main>
    </>
  );
}
