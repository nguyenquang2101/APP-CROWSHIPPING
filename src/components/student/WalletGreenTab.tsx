"use client";
import { IncomeCalculator } from "./IncomeCalculator";
import { IncomeReport } from "./IncomeReport";
import { GreenCommunity, Achievement } from "./GreenCommunity";

import { AnimatedNumber, SpringProgressBar } from "@/components/motion/MotionPrimitives";
import { ResponsiveSheet } from "@/components/ResponsiveSheet";
import React, { useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatVnd } from "@/lib/utils";
import { VN_COLLABORATOR_TAX_RULES } from "@/lib/legal-compliance";
import type { StudentDashboardData } from "./types";
import {
  Wallet,
  Leaf,
  Ticket,
  ArrowUpRight,
  ArrowDownLeft,
  Sparkles,
  Landmark,
  Users,
  Copy,
  Check,
  ShieldCheck,
  Lock,
  Download,
  Scale,
} from "lucide-react";

interface WalletGreenTabProps {
  data: StudentDashboardData;
  onWithdrawSuccess: (message: string) => Promise<void>;
}

export function WalletGreenTab({ data, onWithdrawSuccess }: WalletGreenTabProps) {
  const { user, monthlyPass, transactions, referralSummary, completedOrders } = data;
  const [section, setSection] = useState(0);
  const [copiedRef, setCopiedRef] = useState<"code" | "link" | null>(null);

  function copyReferral(mode: "code" | "link") {
    if (!referralSummary) return;
    const text =
      mode === "code"
        ? referralSummary.referralCode
        : `${typeof window !== "undefined" ? window.location.origin : ""}/login?ref=${referralSummary.referralCode}`;
    navigator.clipboard?.writeText(text);
    setCopiedRef(mode);
    setTimeout(() => setCopiedRef(null), 2200);
  }

  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [amountVnd, setAmountVnd] = useState("100000");
  const [bankInfo, setBankInfo] = useState(
    user.isDemoAccount ? "MB Bank · 0984521000 · NGUYEN MINH QUAN" : ""
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleWithdraw(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/student/wallet/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountVnd: parseInt(amountVnd, 10) || 0,
          bankInfo,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Không thể gửi yêu cầu rút tiền");
        return;
      }
      setWithdrawOpen(false);
      await onWithdrawSuccess(json.message);
    } catch {
      setError("Mất kết nối mạng khi gửi yêu cầu rút tiền. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <nav aria-label="Ví và cộng đồng" className="flex gap-1 rounded-xl bg-slate-100 p-1">
        {["Ví của tôi", "Thu nhập", "Cộng đồng Xanh"].map((t, i) => (
          <button
            key={t}
            type="button"
            aria-pressed={section === i}
            onClick={() => setSection(i)}
            className="min-h-11 flex-1 rounded-lg text-sm font-semibold aria-pressed:bg-white aria-pressed:text-brand aria-pressed:shadow-sm"
          >
            {t}
          </button>
        ))}
      </nav>
      {section !== 1 && <Achievement data={data} />}
      {section === 1 ? (
        <IncomeReport pending={data.trustSummary?.pendingBalance ?? user.pendingBalance ?? 0} />
      ) : section === 2 ? (
        <GreenCommunity data={data} />
      ) : (
        <>
          {/* Wallet + Hanoi Metro Student Monthly Pass (140.000đ/tháng) */}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="uw-canopy-card p-5 sm:p-6 space-y-5 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-emerald-100/90 font-medium flex items-center gap-1.5">
                    <Wallet className="h-3.5 w-3.5 text-amber-300" />
                    Ví thu nhập UniWay · Rút 0đ phí về Ngân hàng / MoMo
                  </p>
                  <p className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight mt-1.5 text-white">
                    <AnimatedNumber value={user.walletBalance} from={0} />
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setError(null);
                    setAmountVnd(String(Math.min(user.walletBalance, 100000)));
                    setWithdrawOpen(true);
                  }}
                  disabled={user.walletBalance < 50000}
                  className="bg-white text-brand-deep hover:bg-emerald-50 font-bold text-xs shrink-0 shadow-sm"
                >
                  <Landmark className="h-3.5 w-3.5" />
                  Rút tiền
                </Button>
              </div>

              {/* Hanoi Metro Student Monthly Pass Tracker (140.000đ/tháng) */}
              <div className="rounded-2xl bg-white/[0.12] backdrop-blur-md p-4 space-y-2.5 border border-white/15">
                <div className="flex items-center justify-between text-xs font-semibold gap-2">
                  <span className="flex items-center gap-1.5 text-white">
                    <Ticket className="h-4 w-4 text-amber-300 shrink-0" />
                    Vé tháng HSSV Hanoi Metro ({formatVnd(monthlyPass.targetVnd)}/tháng)
                  </span>
                  <span className="font-mono text-amber-300">{monthlyPass.progressPct}%</span>
                </div>
                <SpringProgressBar
                  percent={monthlyPass.progressPct}
                  heightClassName="h-2.5"
                  barClassName="bg-gradient-to-r from-amber-300 to-emerald-300"
                  trackClassName="bg-black/25"
                />
                <p className="text-xs text-emerald-50/90 leading-relaxed">
                  {monthlyPass.ordersLeftForFreePass === 0
                    ? "Tuyệt vời! Thu nhập ví của bạn đã đủ bù 100% vé tháng ưu đãi HSSV Hanoi Metro (140.000đ/tháng)!"
                    : `Chỉ cần thêm khoảng ${monthlyPass.ordersLeftForFreePass} đơn tiện chuyến nữa (${formatVnd(monthlyPass.remainingVnd)}) để miễn phí hoàn toàn vé tháng Metro!`}
                </p>
              </div>
            </div>

            {/* Green Impact Passport Card with Bespoke Botanical Transit Emblem */}
            <Card className="border-emerald-200/90 bg-white overflow-hidden flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-3.5">
                  <div className="h-16 w-16 shrink-0 rounded-2xl overflow-hidden border border-emerald-200 shadow-sm bg-[#0B3B2E]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/illustrations/green-passport-badge.jpg"
                      alt="Huy hiệu Hộ chiếu Giao hàng Xanh UniWay"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-brand">
                      <Leaf className="h-3 w-3" /> Hộ chiếu Xanh cá nhân
                    </span>
                    <CardTitle className="text-base sm:text-lg text-foreground mt-0.5">
                      Đóng góp giảm phát thải Hà Nội
                    </CardTitle>
                    <CardDescription className="text-xs mt-0.5">
                      Tận dụng chuyến xe buýt &amp; Metro thay cho xe máy giao hàng
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-brand-soft/65 border border-emerald-200/70 p-3.5">
                    <p className="text-xs text-muted-foreground">Tổng CO₂ đã cắt giảm</p>
                    <p className="font-display text-2xl font-extrabold text-brand mt-0.5">
                      <AnimatedNumber value={user.totalCo2Saved} from={0} suffix="" decimals={2} />{" "}
                      <span className="text-sm font-semibold">kg</span>
                    </p>
                  </div>
                  <div className="rounded-xl bg-background border border-border p-3.5">
                    <p className="text-xs text-muted-foreground">Km xe máy giảm phát thải</p>
                    <p className="font-display text-2xl font-extrabold text-foreground mt-0.5">
                      ~
                      <AnimatedNumber
                        value={Math.round(user.totalCo2Saved * 11.5)}
                        from={0}
                        suffix=""
                      />{" "}
                      <span className="text-sm font-semibold text-muted-foreground">km</span>
                    </p>
                  </div>
                </div>
                <div className="rounded-xl bg-brand-soft/80 border border-emerald-200/80 px-3.5 py-2.5 text-xs text-brand-deep flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-brand shrink-0" />
                  <span>
                    Đánh giá đối tác: <b>{user.ratingAvg.toFixed(2)} / 5.0 ★</b> · Đã hoàn thành{" "}
                    <b>{user.completedOrders}</b> chuyến giao xanh.
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Campus Peer Referral Card (Shopopop +15.000đ mutual bonus after 1st completed delivery) */}
          {referralSummary && (
            <Card className="border-emerald-200 bg-white">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base flex items-center gap-2 text-foreground">
                      <Users className="h-5 w-5 text-brand" />
                      Mời bạn cùng trường · Thưởng nóng +
                      {formatVnd(referralSummary.bonusPerFriendVnd)} cho cả hai
                    </CardTitle>
                    <CardDescription className="text-xs mt-0.5">
                      Khi bạn được mời đăng ký, xác thực thẻ SV và hoàn thành đơn đầu tiên, UniWay
                      tự động cộng +15.000đ vào ví cả hai người.
                    </CardDescription>
                  </div>
                  <Badge variant="metro2a">
                    Đã mời {referralSummary.invitedCount} bạn · Đã thưởng{" "}
                    {formatVnd(referralSummary.totalBonusEarnedVnd)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-soft border border-emerald-200 p-3.5">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">
                      Mã giới thiệu của bạn
                    </p>
                    <p className="font-mono text-xl font-extrabold tracking-wider text-brand">
                      {referralSummary.referralCode}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => copyReferral("code")}
                      className="bg-white"
                    >
                      {copiedRef === "code" ? (
                        <Check className="h-3.5 w-3.5 text-brand" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedRef === "code" ? "Đã chép mã" : "Chép mã"}
                    </Button>
                    <Button type="button" size="sm" onClick={() => copyReferral("link")}>
                      {copiedRef === "link" ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedRef === "link" ? "Đã chép link mời" : "Chép link mời bạn"}
                    </Button>
                  </div>
                </div>

                {referralSummary.invitedFriends.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-bold text-foreground">Bạn cùng trường đã mời:</p>
                    {referralSummary.invitedFriends.map((friend) => (
                      <div
                        key={friend.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2"
                      >
                        <div>
                          <p className="font-semibold text-foreground">{friend.fullName}</p>
                          <p className="text-xs text-muted-foreground">
                            {friend.universityName || "Sinh viên Hà Nội"} · {friend.completedOrders}{" "}
                            đơn hoàn tất
                          </p>
                        </div>
                        <Badge variant={friend.referralRewarded ? "metro2a" : "outline"}>
                          {friend.referralRewarded
                            ? "Đã thưởng +15.000đ"
                            : friend.studentIdVerified
                              ? "Đã xác thực · Chờ đơn đầu tiên"
                              : "Chờ duyệt thẻ SV"}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Completed Trips with Renren Kuaidi Post-Completion Auto Privacy Scrubbing Badge */}
          {completedOrders.length > 0 && (
            <Card className="border-border bg-white">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2 text-foreground">
                  <ShieldCheck className="h-5 w-5 text-brand" />
                  Chuyến đã hoàn thành &amp; Bảo vệ quyền riêng tư ({completedOrders.length})
                </CardTitle>
                <CardDescription className="text-xs">
                  Thông tin liên hệ khách nhận và mã mở tủ được tự động ẩn ngay khi đơn hoàn tất
                  &amp; đóng vòng.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {completedOrders.slice(0, 6).map((ord) => (
                  <div
                    key={ord.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3.5 py-2.5"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-foreground">
                          {ord.trackingCode}
                        </span>
                        <span className="text-muted-foreground">
                          {ord.pickupLocker.shortName} → {ord.dropoffLocker.shortName}
                        </span>
                        {ord.privacyScrubbed && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-brand-soft text-brand border border-emerald-200">
                            <Lock className="h-2.5 w-2.5" />
                            Dữ liệu liên hệ đã được bảo vệ &amp; ẩn tự động
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Người nhận · {ord.recipientName}
                      </p>
                    </div>
                    <span className="font-extrabold text-brand">+{formatVnd(ord.rewardVnd)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <IncomeCalculator campus={user.campusArea} />

          {/* Collaborator Tax Transparency & CSV Statement Export */}
          <Card className="border-emerald-200 bg-white">
            <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 text-xs">
              <div className="space-y-1">
                <p className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Scale className="h-4 w-4 text-brand shrink-0" />
                  Minh bạch Thuế TNCN Cộng tác viên &amp; Sao kê Đối soát
                </p>
                <p className="text-muted-foreground leading-relaxed">
                  Theo Thông tư 111/2013/TT-BTC, mỗi lệnh rút dưới{" "}
                  <b className="text-foreground">
                    {formatVnd(VN_COLLABORATOR_TAX_RULES.WITHHOLDING_THRESHOLD_VND)}/lần
                  </b>{" "}
                  được nhận <b className="text-brand">100% thực lĩnh (0đ khấu trừ thuế tại nguồn)</b>.{" "}
                  <Link href="/legal#five-party-escrow-tax" className="font-semibold text-brand underline">
                    Xem quy chế pháp lý
                  </Link>
                </p>
              </div>
              <Button asChild variant="outline" size="sm" className="shrink-0">
                <a href="/api/student/wallet/statement" download>
                  <Download className="h-3.5 w-3.5 text-brand" />
                  Tải Sao kê (.CSV)
                </a>
              </Button>
            </CardContent>
          </Card>

          {/* Wallet Transactions Ledger */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Lịch sử Biến động Ví &amp; Rút tiền</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {transactions.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">
                  Chưa có giao dịch ví.
                </p>
              ) : (
                transactions.map((tx) => {
                  const isPositive = tx.amountVnd >= 0;
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                            isPositive
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-blue-100 text-blue-700"
                          }`}
                        >
                          {isPositive ? (
                            <ArrowUpRight className="h-4 w-4" />
                          ) : (
                            <ArrowDownLeft className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-semibold text-slate-800">{tx.description}</p>
                            {tx.type === "WITHDRAWAL_REQUEST" && (
                              <Badge
                                variant={
                                  tx.status === "COMPLETED"
                                    ? "metro2a"
                                    : tx.status === "REJECTED"
                                      ? "destructive"
                                      : "bus"
                                }
                                className="text-xs"
                              >
                                {tx.status === "COMPLETED"
                                  ? "Đã chuyển khoản"
                                  : tx.status === "REJECTED"
                                    ? "Đã hoàn ví"
                                    : "Chờ duyệt chuyển khoản"}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {new Date(tx.createdAt).toLocaleString("vi-VN")}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`font-extrabold shrink-0 ${
                          isPositive ? "text-emerald-700" : "text-slate-900"
                        }`}
                      >
                        {isPositive ? "+" : ""}
                        {formatVnd(tx.amountVnd)}
                      </span>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <ResponsiveSheet
            open={withdrawOpen}
            onClose={() => setWithdrawOpen(false)}
            title="Rút tiền từ ví"
          >
            {withdrawOpen && (
              <div className="space-y-4">
                <div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Số dư khả dụng:{" "}
                    <b className="text-emerald-700">{formatVnd(user.walletBalance)}</b> · Miễn phí
                    rút từ 50.000đ.
                  </p>
                </div>

                {error && (
                  <p className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">
                    {error}
                  </p>
                )}

                <form onSubmit={handleWithdraw} className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Số tiền muốn rút (VNĐ) *
                    </label>
                    <input
                      type="number"
                      required
                      min={50000}
                      max={user.walletBalance}
                      step={1000}
                      value={amountVnd}
                      onChange={(e) => setAmountVnd(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                    />
                    <p className="text-[11px] text-muted-foreground mt-1">
                      {(parseInt(amountVnd, 10) || 0) >=
                      VN_COLLABORATOR_TAX_RULES.WITHHOLDING_THRESHOLD_VND
                        ? "Lưu ý: Lệnh chi trả ≥ 2.000.000đ/lần thuộc diện tạm khấu trừ 10% thuế TNCN vãng lai theo TT 111/2013/TT-BTC. Bạn có thể chia nhỏ lệnh rút dưới 2.000.000đ nếu chưa đến ngưỡng nộp thuế năm."
                        : "✓ Dưới 2.000.000đ/lần: Giải ngân 100% thực lĩnh, 0đ phí rút và 0đ khấu trừ thuế tại nguồn."}
                    </p>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Thông tin Ngân hàng / Ví MoMo nhận tiền *
                    </label>
                    <input
                      type="text"
                      required
                      value={bankInfo}
                      onChange={(e) => setBankInfo(e.target.value)}
                      placeholder="VD: MB Bank · 0987654321 · NGUYEN VAN A"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="flex gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1"
                      onClick={() => setWithdrawOpen(false)}
                    >
                      Đóng
                    </Button>
                    <Button type="submit" disabled={submitting} className="flex-1">
                      {submitting ? "Đang gửi..." : "Gửi yêu cầu rút tiền"}
                    </Button>
                  </div>
                </form>
              </div>
            )}
          </ResponsiveSheet>
        </>
      )}
    </div>
  );
}
