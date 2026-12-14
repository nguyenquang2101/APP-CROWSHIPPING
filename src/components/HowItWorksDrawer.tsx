"use client";

import Link from "next/link";
import { Store, TrainFront, KeyRound, ArrowRight, Leaf, ShieldCheck } from "lucide-react";
import { ResponsiveSheet } from "./ResponsiveSheet";
import { Button } from "./ui/button";

const steps = [
  {
    Icon: Store,
    badgeBg: "bg-[var(--uw-bus-bg)] text-bushub",
    title: "Cửa hàng gửi vào tủ gần nhất",
    text: "Chọn tủ đi & tủ đích cùng tuyến Metro hoặc xe buýt, đóng hộp gọn ≤ 2 kg, dán tem và chụp ảnh xác nhận.",
  },
  {
    Icon: TrainFront,
    badgeBg: "bg-brand-soft text-brand",
    title: "Sinh viên mang theo chuyến đi học",
    text: "Chọn đơn trùng tuyến đi học hàng ngày. Quét QR mở tủ lấy & trả hàng — thấy rõ tiền công trước khi nhận và 0đ ứng tiền.",
  },
  {
    Icon: KeyRound,
    badgeBg: "bg-[var(--uw-metro3-bg)] text-metro3",
    title: "Khách ghé lấy bằng mã 24/7",
    text: "Tra cứu hành trình theo từng ga, xác nhận 4 số cuối SĐT để nhận mã mở tủ hoặc ủy quyền người thân lấy hộ.",
  },
];

export function HowItWorksDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <ResponsiveSheet
      open={open}
      onClose={onClose}
      title="Cách UniWay hoạt động"
      subtitle="3 bước gọn nhẹ kết nối tủ khóa thông minh trên tuyến Metro & Xe buýt Hà Nội."
    >
      <div className="space-y-5">
        <div className="relative overflow-hidden rounded-2xl border border-emerald-200/80 bg-brand-soft/60 p-4 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-white shadow-sm">
            <Leaf className="h-5 w-5" strokeWidth={1.9} />
          </div>
          <p className="text-xs sm:text-sm text-foreground leading-relaxed">
            <strong className="text-brand">Giao hàng tiện chuyến xanh:</strong> Tận dụng chính
            hành trình đi học bằng xe buýt &amp; Metro sẵn có để cắt giảm khí thải CO₂ và tăng tỷ lệ
            giao thành công chặng cuối.
          </p>
        </div>

        <ol className="relative space-y-5 pl-1">
          {steps.map(({ Icon, badgeBg, title, text }, i) => (
            <li className="flex gap-4" key={title}>
              <div className="flex flex-col items-center">
                <span className={`role-icon ${badgeBg} shadow-sm`}>
                  <Icon size={22} strokeWidth={1.9} />
                </span>
                {i < steps.length - 1 && (
                  <span className="mt-2 h-full w-px border-l-2 border-dashed border-emerald-200" />
                )}
              </div>
              <div className="pb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-brand">
                  Bước {i + 1}
                </span>
                <h3 className="text-base font-semibold text-foreground">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="rounded-2xl border border-border bg-background p-4 flex items-start gap-3 text-xs sm:text-sm leading-relaxed text-muted-foreground">
          <ShieldCheck className="h-5 w-5 text-brand shrink-0 mt-0.5" strokeWidth={1.9} />
          <span>
            Tủ gửi đồ giữ hàng miễn phí <strong className="text-foreground">48 giờ</strong>. Mọi đơn
            đều chụp ảnh đối chiếu 4 mốc và hỗ trợ bảo vệ quyền lợi trong 24 giờ sau khi nhận.
          </span>
        </div>

        <div className="flex gap-3 pt-1">
          <Button asChild size="lg" className="flex-1" onClick={onClose}>
            <Link href="/login">
              Bắt đầu ngay <ArrowRight size={18} />
            </Link>
          </Button>
          <Button type="button" variant="outline" size="lg" onClick={onClose}>
            Đã hiểu
          </Button>
        </div>
      </div>
    </ResponsiveSheet>
  );
}
