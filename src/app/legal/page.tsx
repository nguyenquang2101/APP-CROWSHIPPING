import Link from "next/link";
import { AppNavbar } from "@/components/AppNavbar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UNIWAY_LEGAL_PILLARS } from "@/lib/legal-compliance";
import { PARCEL_LIMITS, TRANSIT_SCHEDULE } from "@/lib/hanoi-constants";
import {
  ShieldCheck,
  Scale,
  Lock,
  Train,
  FileCheck2,
  CheckCircle2,
  ArrowLeft,
} from "lucide-react";

export const metadata = {
  title: "Pháp lý, Nội quy Vận chuyển & Bảo vệ Dữ liệu · UniWay Hà Nội",
};

export default function LegalCompliancePage() {
  return (
    <div className="min-h-screen bg-background pb-16">
      <AppNavbar />
      <main className="mx-auto max-w-4xl px-4 sm:px-6 pt-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Về trang chủ UniWay</span>
          </Link>
          <Badge variant="metro2a">
            <ShieldCheck className="h-3.5 w-3.5" />
            Áp dụng cho toàn mạng lưới Hà Nội
          </Badge>
        </div>

        {/* Hero Summary */}
        <Card className="border-t-4 border-t-brand bg-white">
          <CardContent className="p-5 sm:p-7 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="h-11 w-11 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0 border border-emerald-200">
                <Scale className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h1 className="font-display text-xl sm:text-2xl font-bold text-foreground">
                  Khung Pháp lý, Quy chuẩn Hành lý Metro/Buýt &amp; Bảo vệ Quyền lợi 5 Bên
                </h1>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  UniWay vận hành mô hình giao nhận tiện chuyến qua tủ khóa thông minh &amp; điểm ký
                  gửi tại Hà Nội trên nguyên tắc minh bạch hợp đồng dân sự, không thu hộ tiền mặt
                  (0đ COD), tuân thủ Nội quy Hành khách Đường sắt đô thị Hà Nội và bảo vệ dữ liệu cá
                  nhân theo Nghị định 13/2023/NĐ-CP.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
              <div className="rounded-xl border border-border bg-background p-3.5 space-y-1">
                <p className="font-bold text-foreground flex items-center gap-1.5">
                  <Train className="h-4 w-4 text-brand" />
                  Chuẩn ba lô Metro &amp; Buýt
                </p>
                <p className="text-muted-foreground">
                  Tối đa <b>≤ {PARCEL_LIMITS.MAX_WEIGHT_KG} kg</b> · Kích cỡ{" "}
                  <b>
                    ≤ {PARCEL_LIMITS.MAX_LENGTH_CM}×{PARCEL_LIMITS.MAX_WIDTH_CM}×
                    {PARCEL_LIMITS.MAX_HEIGHT_CM} cm
                  </b>{" "}
                  · Khung giờ tàu {TRANSIT_SCHEDULE.operatingHours}.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background p-3.5 space-y-1">
                <p className="font-bold text-foreground flex items-center gap-1.5">
                  <FileCheck2 className="h-4 w-4 text-brand" />
                  Bảo vệ 4 Mốc Ảnh &amp; 0đ COD
                </p>
                <p className="text-muted-foreground">
                  Cửa hàng ký quỹ trước 100%; sinh viên đủ{" "}
                  <b>≥ {PARCEL_LIMITS.MIN_STUDENT_AGE} tuổi</b> không ứng tiền mặt, miễn trừ khi tem
                  VOID nguyên vẹn.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background p-3.5 space-y-1">
                <p className="font-bold text-foreground flex items-center gap-1.5">
                  <Lock className="h-4 w-4 text-brand" />
                  Ẩn SĐT &amp; Tự xóa vết GPS
                </p>
                <p className="text-muted-foreground">
                  Che số điện thoại 2 chiều, mã hóa AES-256 mã mở tủ và tự động xóa tọa độ GPS ngay
                  khi giao xong.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 4 Detailed Legal Pillars */}
        <div className="space-y-4">
          {UNIWAY_LEGAL_PILLARS.map((pillar) => (
            <Card key={pillar.id} id={pillar.id} className="border-border bg-white">
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base sm:text-lg text-foreground">
                    {pillar.title}
                  </CardTitle>
                  <Badge variant="outline" className="text-xs font-semibold text-brand border-emerald-200 bg-brand-soft">
                    {pillar.badge}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">{pillar.legalBasis}</p>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm">
                {pillar.bullets.map((b) => (
                  <div key={b} className="flex items-start gap-2.5 text-slate-700 leading-relaxed">
                    <CheckCircle2 className="h-4 w-4 text-brand shrink-0 mt-1" />
                    <span>{b}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Action Strip */}
        <Card className="border-emerald-200 bg-brand-soft/60">
          <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-foreground">
                Sẵn sàng tham gia giao nhận xanh đúng chuẩn pháp lý tại Hà Nội?
              </p>
              <p className="text-xs text-muted-foreground">
                Mọi đơn hàng trên UniWay đều kèm biên bản điện tử 4 mốc ảnh và tổng đài hỗ trợ điều
                phối 06:00–22:00.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button asChild variant="outline" className="bg-white">
                <Link href="/login">Đăng ký tài khoản</Link>
              </Button>
              <Button asChild>
                <Link href="/student">Mở Cổng Sinh viên</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
