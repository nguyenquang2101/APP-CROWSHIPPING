"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FadeIn, SPRING_SNAPPY, StepTransition } from "@/components/motion/MotionPrimitives";
import { HANOI_CAMPUS_AREAS } from "@/lib/hanoi-constants";
import {
  detectHanoiUniversityByEmail,
  isStrongSignupPassword,
  isValidVietnamPhone,
} from "@/lib/legal-compliance";
import {
  GraduationCap,
  Store,
  ShieldCheck,
  Lock,
  Mail,
  UserCheck,
  AlertCircle,
  CheckCircle2,
  Upload,
  ArrowRight,
  Leaf,
  Box,
} from "lucide-react";

export default function AccountForm() {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [tab, setTab] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(false);
  const [quickLoading, setQuickLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  const [regRole, setRegRole] = useState<"STUDENT" | "MERCHANT">("STUDENT");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [dob, setDob] = useState("2004-06-15");
  const [campusArea, setCampusArea] = useState<string>(HANOI_CAMPUS_AREAS[0].key);
  const [universityName, setUniversityName] = useState(HANOI_CAMPUS_AREAS[0].universities[0]);
  const [studentCode, setStudentCode] = useState("");
  const [studentCardPreview, setStudentCardPreview] = useState<string>("");
  const [referralCode, setReferralCode] = useState("");
  const [legalConsentAccepted, setLegalConsentAccepted] = useState(false);
  const [uploadingCard, setUploadingCard] = useState(false);

  const eduDetection = detectHanoiUniversityByEmail(email);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref && ref.trim()) {
      setReferralCode(ref.trim().toUpperCase());
      setTab("register");
      setRegRole("STUDENT");
    }
  }, []);
  const [shopName, setShopName] = useState("");
  const [shopAddress, setShopAddress] = useState("");

  async function handleQuickTry(role: "STUDENT" | "MERCHANT" | "ADMIN" | "PUDO_PARTNER") {
    setError(null);
    setQuickLoading(role);
    try {
      const res = await fetch("/api/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Không thể chuyển nhanh vai trò");
        return;
      }
      router.push(data.redirectTo);
      router.refresh();
    } catch {
      setError("Lỗi kết nối máy chủ");
    } finally {
      setQuickLoading(null);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Đăng nhập thất bại");
        return;
      }
      const target =
        data.user.role === "STUDENT"
          ? "/student"
          : data.user.role === "MERCHANT"
            ? "/merchant"
            : data.user.role === "PUDO_PARTNER"
              ? "/pudo"
              : "/admin";
      router.push(target);
      router.refresh();
    } catch {
      setError("Lỗi kết nối khi đăng nhập");
    } finally {
      setLoading(false);
    }
  }

  async function handleStudentCardFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("Ảnh thẻ sinh viên vui lòng nhỏ hơn 5 MB (JPEG, PNG hoặc WebP).");
      return;
    }
    setError(null);
    setUploadingCard(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("category", "student-cards");
      const res = await fetch("/api/uploads", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Không thể tải ảnh thẻ sinh viên");
        return;
      }
      setStudentCardPreview(data.url);
    } catch {
      setError("Lỗi kết nối khi tải ảnh thẻ sinh viên");
    } finally {
      setUploadingCard(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!isValidVietnamPhone(phone)) {
      setError("Vui lòng nhập số điện thoại di động Việt Nam hợp lệ (10 số, bắt đầu 03/05/07/08/09).");
      return;
    }
    if (!isStrongSignupPassword(password)) {
      setError("Mật khẩu cần tối thiểu 8 ký tự, bao gồm cả chữ cái và chữ số.");
      return;
    }
    if (!legalConsentAccepted) {
      setError("Vui lòng tích đồng ý Quy chế pháp lý & Chính sách bảo vệ dữ liệu cá nhân UniWay.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: regRole,
          fullName,
          email,
          password,
          phone,
          dob,
          legalConsentAccepted,
          campusArea,
          universityName: regRole === "STUDENT" ? universityName : undefined,
          studentCode: regRole === "STUDENT" ? studentCode : undefined,
          studentCardUrl:
            regRole === "STUDENT" && studentCardPreview ? studentCardPreview : undefined,
          referralCode:
            regRole === "STUDENT" && referralCode.trim() ? referralCode.trim() : undefined,
          shopName: regRole === "MERCHANT" ? shopName : undefined,
          shopAddress: regRole === "MERCHANT" ? shopAddress : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Đăng ký không thành công");
        return;
      }
      setSuccessMsg(data.message);
      setTimeout(() => {
        router.push(regRole === "STUDENT" ? "/student" : "/merchant");
        router.refresh();
      }, 900);
    } catch {
      setError("Lỗi kết nối máy chủ khi đăng ký");
    } finally {
      setLoading(false);
    }
  }

  const activeAreaObj =
    HANOI_CAMPUS_AREAS.find((a) => a.key === campusArea) ?? HANOI_CAMPUS_AREAS[0];

  const inputCls = "uw-field h-12 text-sm";

  return (
    <div className="min-h-screen bg-background pb-16">
      <main className="mx-auto grid max-w-[1060px] items-start gap-7 px-4 py-7 md:grid-cols-[1.12fr_0.88fr] md:gap-9 md:px-8 md:py-12">
        {/* Left: Login / Register Form Card */}
        <FadeIn>
          <Card className="min-w-0 border-t-[3px] border-t-brand">
            <CardHeader className="pb-4 space-y-4">
              <div className="relative grid grid-cols-2 rounded-xl bg-background border border-border p-1">
                {(["login", "register"] as const).map((t) => {
                  const active = tab === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setTab(t);
                        setError(null);
                      }}
                      className={`relative isolate py-2.5 rounded-lg text-sm font-semibold ${
                        active ? "text-brand-hover" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId={reduce ? undefined : "auth-tab-pill"}
                          transition={SPRING_SNAPPY}
                          className="absolute inset-0 -z-10 rounded-lg bg-white border border-border shadow-sm"
                        />
                      )}
                      {t === "login" ? "Đăng nhập" : "Đăng ký mới"}
                    </button>
                  );
                })}
              </div>

              <div>
                <h1 className="uw-title">
                  {tab === "login" ? "Chào mừng trở lại UniWay" : "Tham gia cộng đồng UniWay"}
                </h1>
                <CardDescription className="mt-1">
                  {tab === "login"
                    ? "Đăng nhập bằng email để bắt đầu hành trình giao nhận xanh."
                    : "Dành cho sinh viên Hà Nội đủ 18 tuổi và cửa hàng nội đô."}
                </CardDescription>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {error && (
                <div className="rounded-xl border border-red-200 bg-[#FEF2F2] px-4 py-3 text-sm font-medium text-[#B91C1C] flex items-start gap-2.5">
                  <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" strokeWidth={1.85} />
                  <span>{error}</span>
                </div>
              )}

              {successMsg && (
                <div className="rounded-xl border border-emerald-200 bg-brand-soft px-4 py-3 text-sm font-medium text-brand flex items-start gap-2.5">
                  <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" strokeWidth={1.85} />
                  <span>{successMsg}</span>
                </div>
              )}

              <StepTransition step={tab}>
                {tab === "login" ? (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <label
                        htmlFor="login-email"
                        className="block text-sm font-medium text-foreground mb-1.5"
                      >
                        Email tài khoản
                      </label>
                      <div className="relative">
                        <Mail
                          className="h-5 w-5 text-muted-foreground absolute left-3.5 top-3.5"
                          strokeWidth={1.85}
                        />
                        <input
                          type="email"
                          id="login-email"
                          autoComplete="email"
                          required
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          className={`${inputCls} pl-11`}
                          placeholder="sinhvien.demo@uniway.vn"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="login-password"
                        className="block text-sm font-medium text-foreground mb-1.5"
                      >
                        Mật khẩu
                      </label>
                      <div className="relative">
                        <Lock
                          className="h-5 w-5 text-muted-foreground absolute left-3.5 top-3.5"
                          strokeWidth={1.85}
                        />
                        <input
                          type="password"
                          id="login-password"
                          autoComplete="current-password"
                          required
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          className={`${inputCls} pl-11`}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>Muốn xem thử nhanh không cần gõ?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setLoginEmail("sinhvien.demo@uniway.vn");
                          setLoginPassword("Demo@1234");
                        }}
                        className="font-semibold text-brand hover:underline"
                      >
                        Điền nhanh tài khoản SV mẫu
                      </button>
                    </div>

                    <Button type="submit" size="lg" disabled={loading} className="w-full">
                      {loading ? "Đang xác thực..." : "Đăng nhập ngay"}
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </form>
                ) : (
                  <form onSubmit={handleRegister} className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setRegRole("STUDENT")}
                        className={`p-3.5 rounded-xl border text-left ${
                          regRole === "STUDENT"
                            ? "border-brand bg-brand-soft text-brand shadow-sm"
                            : "border-border bg-white text-muted-foreground hover:border-brand/40"
                        }`}
                      >
                        <GraduationCap className="h-5 w-5 mb-1.5" strokeWidth={1.9} />
                        <p className="text-sm font-semibold text-foreground">Sinh viên</p>
                        <p className="text-xs text-muted-foreground">Nhận đơn tiện đường đi học</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRegRole("MERCHANT")}
                        className={`p-3.5 rounded-xl border text-left ${
                          regRole === "MERCHANT"
                            ? "border-brand bg-brand-soft text-brand shadow-sm"
                            : "border-border bg-white text-muted-foreground hover:border-brand/40"
                        }`}
                      >
                        <Store className="h-5 w-5 mb-1.5" strokeWidth={1.9} />
                        <p className="text-sm font-semibold text-foreground">Cửa hàng</p>
                        <p className="text-xs text-muted-foreground">Gửi hàng qua tủ tự động</p>
                      </button>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-1">
                          Họ và tên *
                        </label>
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Nguyễn Văn A"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-1">
                          Ngày sinh (đủ 18 tuổi) *
                        </label>
                        <input
                          type="date"
                          required
                          value={dob}
                          onChange={(e) => setDob(e.target.value)}
                          className={inputCls}
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-1">
                          Email {regRole === "STUDENT" ? "(ưu tiên .edu.vn)" : "*"}
                        </label>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => {
                            const nextEmail = e.target.value;
                            setEmail(nextEmail);
                            if (regRole === "STUDENT") {
                              const detected = detectHanoiUniversityByEmail(nextEmail);
                              if (detected.campusArea) setCampusArea(detected.campusArea);
                              if (detected.universityName) setUniversityName(detected.universityName);
                            }
                          }}
                          placeholder={regRole === "STUDENT" ? "mssv@st.utc.edu.vn hoặc Gmail" : "shop@email.vn"}
                          className={inputCls}
                        />
                        {regRole === "STUDENT" && eduDetection.isEduEmail && (
                          <p className="mt-1 text-xs font-semibold text-brand">
                            ✓ Nhận diện email sinh viên chính quy{" "}
                            {eduDetection.universityName ? `(${eduDetection.universityName})` : "(.edu.vn)"}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-1">
                          Số điện thoại (ẩn 2 chiều) *
                        </label>
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="0987654321"
                          className={inputCls}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        Mật khẩu (tối thiểu 8 ký tự, gồm chữ và số) *
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Ít nhất 8 ký tự chữ + số"
                        className={inputCls}
                      />
                    </div>

                    {regRole === "STUDENT" ? (
                      <div className="space-y-3 rounded-2xl bg-background p-4 border border-border">
                        <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                          <UserCheck className="h-5 w-5 text-brand" strokeWidth={1.9} />
                          Xác thực thẻ sinh viên Hà Nội
                        </p>
                        <div className="grid sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-muted-foreground mb-1">
                              Khu vực trường học
                            </label>
                            <select
                              value={campusArea}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCampusArea(val);
                                const found = HANOI_CAMPUS_AREAS.find((a) => a.key === val);
                                if (found) setUniversityName(found.universities[0]);
                              }}
                              className={inputCls}
                            >
                              {HANOI_CAMPUS_AREAS.map((a) => (
                                <option key={a.key} value={a.key}>
                                  {a.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-muted-foreground mb-1">
                              Trường Đại học
                            </label>
                            <select
                              value={universityName}
                              onChange={(e) => setUniversityName(e.target.value)}
                              className={inputCls}
                            >
                              {activeAreaObj.universities.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid sm:grid-cols-2 gap-3 items-end">
                          <div>
                            <label className="block text-xs font-medium text-muted-foreground mb-1">
                              Mã số sinh viên *
                            </label>
                            <input
                              type="text"
                              required
                              value={studentCode}
                              onChange={(e) => setStudentCode(e.target.value)}
                              placeholder="VD: 221230999"
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-muted-foreground mb-1">
                              Ảnh thẻ sinh viên (≤ 5 MB)
                            </label>
                            <label className="flex items-center justify-center gap-2 h-12 w-full rounded-xl border border-dashed border-brand bg-white px-3 text-sm font-medium text-brand cursor-pointer hover:bg-brand-soft">
                              <Upload className="h-4 w-4" strokeWidth={1.9} />
                              <span>{uploadingCard ? "Đang tải..." : "Chọn ảnh thẻ"}</span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                disabled={uploadingCard}
                                onChange={handleStudentCardFile}
                                className="hidden"
                              />
                            </label>
                            {studentCardPreview.startsWith("/api/uploads/") ? (
                              <p className="text-xs text-brand font-medium mt-1">
                                ✓ Đã tải ảnh thẻ sinh viên lên kho lưu trữ riêng tư
                              </p>
                            ) : (
                              <p className="text-[11px] text-muted-foreground mt-1">
                                Bắt buộc tải ảnh chụp mặt trước thẻ SV để xác thực độ tuổi ≥ 18.
                              </p>
                            )}
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-muted-foreground mb-1">
                            Mã giới thiệu bạn cùng trường (Thưởng +15.000đ cho cả hai sau đơn đầu
                            tiên)
                          </label>
                          <input
                            type="text"
                            value={referralCode}
                            onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                            placeholder="VD: UNI-QUAN24"
                            className={`${inputCls} font-mono uppercase`}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-2xl bg-background p-4 border border-border">
                        <div>
                          <label className="block text-sm font-medium text-foreground mb-1">
                            Tên cửa hàng *
                          </label>
                          <input
                            type="text"
                            required
                            value={shopName}
                            onChange={(e) => setShopName(e.target.value)}
                            placeholder="VD: Hiệu sách Sinh viên Xuân Thủy"
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-foreground mb-1">
                            Địa chỉ cửa hàng tại Hà Nội
                          </label>
                          <input
                            type="text"
                            value={shopAddress}
                            onChange={(e) => setShopAddress(e.target.value)}
                            placeholder="Quận Cầu Giấy, Hà Nội"
                            className={inputCls}
                          />
                        </div>
                      </div>
                    )}

                    {/* Mandatory Vietnam Legal & PDPD Consent Checkbox */}
                    <label className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-brand-soft/60 p-3.5 text-xs text-slate-700 cursor-pointer leading-relaxed">
                      <input
                        type="checkbox"
                        required
                        checked={legalConsentAccepted}
                        onChange={(e) => setLegalConsentAccepted(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded accent-[#047857] shrink-0"
                      />
                      <span>
                        {regRole === "STUDENT" ? (
                          <>
                            Tôi cam kết đủ <b>≥ 18 tuổi</b>, tham gia với tư cách{" "}
                            <b>cộng tác viên giao nhận độc lập</b> (không ứng tiền mặt, tuân thủ Nội
                            quy hành khách Hanoi Metro &amp; Xe buýt) và đồng ý xử lý dữ liệu thẻ SV /
                            định vị GPS trong chuyến theo{" "}
                            <Link
                              href="/legal"
                              target="_blank"
                              className="font-bold text-brand underline"
                            >
                              Quy chế Pháp lý &amp; Nghị định 13/2023/NĐ-CP
                            </Link>
                            .
                          </>
                        ) : (
                          <>
                            Cửa hàng cam kết <b>không gửi hàng cấm</b> theo Luật Bưu chính 2010, chịu
                            trách nhiệm pháp lý về nội dung kiện hàng đã dán tem VOID, đóng gói gọn ≤
                            2,0 kg và đồng ý{" "}
                            <Link
                              href="/legal"
                              target="_blank"
                              className="font-bold text-brand underline"
                            >
                              Quy chế Ký quỹ 0đ COD &amp; Bảo vệ Dữ liệu UniWay
                            </Link>
                            .
                          </>
                        )}
                      </span>
                    </label>

                    <Button type="submit" size="lg" disabled={loading} className="w-full">
                      {loading ? "Đang khởi tạo tài khoản..." : "Hoàn tất đăng ký"}
                    </Button>
                  </form>
                )}
              </StepTransition>
            </CardContent>
          </Card>
        </FadeIn>

        {/* Right: Editorial Transit Showcase + Quick 1-Tap Role Switch */}
        <FadeIn delay={0.08} className="min-w-0 space-y-5">
          {/* Editorial Showcase Card */}
          <div className="uw-card overflow-hidden bg-white">
            <div className="relative h-44 sm:h-48 overflow-hidden bg-[#E7F7F0]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/illustrations/hanoi-student-transit.jpg"
                alt="Sinh viên Hà Nội giao hàng tiện chuyến cùng Metro"
                className="h-full w-full object-cover object-center"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0B3B2E]/85 via-[#0B3B2E]/40 to-transparent p-4 pt-10 text-white">
                <span className="inline-flex items-center gap-1 rounded-full bg-white/20 backdrop-blur-sm px-2.5 py-0.5 text-[11px] font-semibold">
                  <Leaf className="h-3 w-3 text-emerald-300" />
                  Giao thông xanh Hà Nội
                </span>
                <p className="mt-1 font-display text-base font-bold leading-snug">
                  Tiện đường đi học · 0đ ứng tiền · Mở tủ 24/7
                </p>
              </div>
            </div>
          </div>

          {/* 1-Tap Quick Demo Roles */}
          <div className="space-y-3">
            <div>
              <h2 className="font-display text-lg font-bold text-foreground">
                Dùng thử nhanh 1 chạm
              </h2>
              <p className="text-xs text-muted-foreground">
                Khám phá ngay trải nghiệm thực tế của từng vai trò (mật khẩu mẫu{" "}
                <strong className="font-mono text-foreground">Demo@1234</strong>).
              </p>
            </div>

            <div className="uw-card divide-y divide-border overflow-hidden">
              {(
                [
                  [
                    "STUDENT",
                    GraduationCap,
                    "Sinh viên",
                    "Tìm đơn theo tuyến đi học",
                    "bg-brand-soft text-brand",
                  ],
                  [
                    "MERCHANT",
                    Store,
                    "Cửa hàng",
                    "Tạo đơn và theo dõi giao hàng",
                    "bg-[var(--uw-bus-bg)] text-bushub",
                  ],
                  [
                    "PUDO_PARTNER",
                    Box,
                    "Điểm ký gửi",
                    "Quét QR nhận giữ & bàn giao hàng",
                    "bg-[#FEF9E7] text-[#B45309]",
                  ],
                  [
                    "ADMIN",
                    ShieldCheck,
                    "Quản trị",
                    "Quản lý tủ khóa, duyệt AI & bảo vệ",
                    "bg-[var(--uw-metro3-bg)] text-metro3",
                  ],
                ] as const
              ).map(([role, Icon, label, detail, iconCls]) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => handleQuickTry(role)}
                  disabled={quickLoading !== null}
                  className="group flex w-full items-center gap-3.5 p-3.5 text-left hover:bg-brand-soft/45"
                >
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconCls}`}>
                    <Icon size={20} strokeWidth={1.9} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <strong className="block text-sm font-semibold text-foreground">
                      {quickLoading === role ? "Đang mở…" : label}
                    </strong>
                    <span className="block text-xs text-muted-foreground truncate">{detail}</span>
                  </span>
                  <ArrowRight
                    size={16}
                    className="text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-brand"
                  />
                </button>
              ))}
            </div>
          </div>
        </FadeIn>
      </main>
    </div>
  );
}
