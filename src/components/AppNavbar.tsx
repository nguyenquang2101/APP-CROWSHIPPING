"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "framer-motion";
import {
  MapPin,
  Search,
  Box,
  HelpCircle,
  GraduationCap,
  Store,
  ShieldCheck,
  ChevronDown,
  LogOut,
  LogIn,
  Menu,
  X,
  ArrowRight,
  UserCircle2,
  Leaf,
  Compass,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotificationBell } from "@/components/NotificationBell";
import { HowItWorksDrawer } from "@/components/HowItWorksDrawer";
import { useOnboarding } from "@/components/onboarding/OnboardingProvider";
import { SPRING_SNAPPY, EASE_OUT_EXPO } from "@/components/motion/MotionPrimitives";
import { cn } from "@/lib/utils";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: "STUDENT" | "MERCHANT" | "ADMIN" | "PUDO_PARTNER";
  universityName?: string | null;
  campusArea?: string | null;
  shopName?: string | null;
  walletBalance: number;
  studentIdVerified?: boolean;
}

const ROLE_META: Record<
  "STUDENT" | "MERCHANT" | "ADMIN" | "PUDO_PARTNER",
  {
    label: string;
    shortLabel: string;
    hint: string;
    href: string;
    icon: React.ElementType;
    pill: string;
  }
> = {
  STUDENT: {
    label: "Sinh viên đi học",
    shortLabel: "Sinh viên",
    hint: "Nhận đơn tiện tuyến Metro & xe buýt",
    href: "/student",
    icon: GraduationCap,
    pill: "bg-brand-soft text-brand",
  },
  MERCHANT: {
    label: "Cửa hàng gửi hàng",
    shortLabel: "Cửa hàng",
    hint: "Tạo đơn gửi tủ & theo dõi từng ga",
    href: "/merchant",
    icon: Store,
    pill: "bg-[var(--uw-bus-bg)] text-bushub",
  },
  PUDO_PARTNER: {
    label: "Điểm ký gửi",
    shortLabel: "Quầy ký gửi",
    hint: "Quét QR giữ hộ & nhận hoa hồng 2k/lượt",
    href: "/pudo",
    icon: Box,
    pill: "bg-[#FEF9E7] text-[#B45309]",
  },
  ADMIN: {
    label: "Quản trị vận hành",
    shortLabel: "Quản trị",
    hint: "Quản lý tủ khóa, thẻ sinh viên & bảo vệ",
    href: "/admin",
    icon: ShieldCheck,
    pill: "bg-[var(--uw-metro3-bg)] text-metro3",
  },
};

export function AppNavbar() {
  const pathname = usePathname();
  const router = useRouter();
  const reduce = useReducedMotion();
  const { currentPageTourId, startTour } = useOnboarding();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [switchingRole, setSwitchingRole] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setUser(d.user ?? null))
      .catch(() => {});
  }, [pathname]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setAccountMenuOpen(false);
        setMobileMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);

  async function handleQuickRoleSwitch(role: "STUDENT" | "MERCHANT" | "ADMIN" | "PUDO_PARTNER") {
    setSwitchingRole(role);
    try {
      const res = await fetch("/api/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (res.ok) {
        setUser(data.user);
        setAccountMenuOpen(false);
        setMobileMenuOpen(false);
        router.push(data.redirectTo);
        router.refresh();
      } else {
        router.push("/login");
      }
    } finally {
      setSwitchingRole(null);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
    router.push("/login");
    router.refresh();
  }

  const navLinks = [
    { href: "/map", label: "Bản đồ tủ", icon: MapPin },
    { href: "/track", label: "Tra cứu đơn", icon: Search },
    { href: "/kiosk", label: "Thử mở tủ", icon: Box },
  ];

  const userRoleMeta = user ? ROLE_META[user.role] : null;

  return (
    <>
      <header className="sticky top-0 z-[1050] border-b border-border/80 bg-white/95 backdrop-blur-xl">
        <div className="uw-wrap">
          <div className="flex h-16 items-center justify-between gap-4">
            {/* Signature Brand Mark */}
            <Link href="/" className="group flex items-center gap-2.5 shrink-0">
              <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-brand shadow-sm transition-transform duration-200 group-hover:scale-[1.04]">
                <svg viewBox="0 0 40 40" width="36" height="36" aria-hidden>
                  <rect width="40" height="40" rx="12" fill="var(--uw-cta)" />
                  <path
                    d="M11 12v10a9 9 0 0 0 18 0V12m-4.5 4.5L29 12l4.5 4.5"
                    stroke="white"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                  <circle cx="11" cy="12" r="3.1" fill="#FDE68A" />
                </svg>
              </div>
              <div className="leading-none">
                <span className="font-display text-[21px] font-extrabold tracking-[-0.04em] text-foreground">
                  Uni<span className="text-brand">Way</span>
                </span>
                <span className="hidden sm:flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground mt-0.5">
                  <Leaf className="h-2.5 w-2.5 text-brand" strokeWidth={2.3} />
                  Hà Nội Xanh
                </span>
              </div>
            </Link>

            {/* Streamlined Primary Links with shared-element sliding highlight */}
            <LayoutGroup id="navbar-links">
              <nav className="hidden lg:flex items-center gap-1" aria-label="Điều hướng chính">
                {navLinks.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href || pathname.startsWith(item.href + "/");
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        "relative isolate inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-colors",
                        active
                          ? "text-brand-hover font-semibold"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId={reduce ? undefined : "nav-pill"}
                          transition={SPRING_SNAPPY}
                          className="absolute inset-0 -z-10 rounded-xl bg-brand-soft border border-emerald-200/80"
                        />
                      )}
                      <Icon className="h-4 w-4 shrink-0" strokeWidth={active ? 2.1 : 1.85} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </LayoutGroup>

            {/* Right Controls */}
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-tour="navbar-tutorial-btn"
                onClick={() => {
                  if (currentPageTourId && startTour(currentPageTourId)) {
                    return;
                  }
                  setHowItWorksOpen(true);
                }}
                className="hidden xl:inline-flex h-10 px-3 text-sm font-medium text-muted-foreground hover:text-brand"
              >
                {currentPageTourId ? (
                  <>
                    <Compass className="h-4 w-4 text-brand" strokeWidth={1.9} />
                    <span>Hướng dẫn tân thủ</span>
                  </>
                ) : (
                  <>
                    <HelpCircle className="h-4 w-4 text-brand" strokeWidth={1.9} />
                    <span>Cách hoạt động</span>
                  </>
                )}
              </Button>

              {user && user.role !== "PUDO_PARTNER" && (
                <NotificationBell userKey={`${user.id}-${pathname}`} />
              )}

              {/* Unified Account / Quick-Try Dropdown */}
              <div className="relative hidden lg:block" ref={dropdownRef}>
                {user && userRoleMeta ? (
                  <button
                    type="button"
                    onClick={() => setAccountMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-2.5 h-10 pl-3 pr-2.5 rounded-xl border border-border bg-white hover:bg-brand-soft/40 hover:border-brand/30"
                    aria-expanded={accountMenuOpen}
                  >
                    <UserCircle2 className="h-5 w-5 text-brand shrink-0" strokeWidth={1.85} />
                    <span className="text-sm font-semibold text-foreground max-w-[130px] truncate">
                      {user.fullName}
                    </span>
                    <span
                      className={cn(
                        "text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap",
                        userRoleMeta.pill,
                      )}
                    >
                      {userRoleMeta.shortLabel}
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 text-muted-foreground transition-transform duration-200",
                        accountMenuOpen && "rotate-180",
                      )}
                      strokeWidth={1.85}
                    />
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setAccountMenuOpen((v) => !v)}
                      aria-expanded={accountMenuOpen}
                    >
                      <span>Dùng thử</span>
                      <ChevronDown
                        className={cn(
                          "h-4 w-4 text-muted-foreground transition-transform duration-200",
                          accountMenuOpen && "rotate-180",
                        )}
                        strokeWidth={1.85}
                      />
                    </Button>
                    <Button asChild>
                      <Link href="/login">
                        <LogIn className="h-4 w-4" strokeWidth={1.85} />
                        <span>Đăng nhập</span>
                      </Link>
                    </Button>
                  </div>
                )}

                <AnimatePresence>
                  {accountMenuOpen && (
                    <motion.div
                      initial={reduce ? false : { opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={reduce ? undefined : { opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                      className="absolute right-0 mt-2 w-80 rounded-2xl border border-border bg-white shadow-lift p-2 z-50 space-y-1.5"
                    >
                      {user && userRoleMeta && (
                        <div className="px-3 py-2.5 rounded-xl bg-background border border-border/80 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-foreground truncate">
                                {user.fullName}
                              </p>
                              <p className="text-xs text-muted-foreground truncate">{user.email}</p>
                            </div>
                            <span
                              className={cn(
                                "text-xs font-semibold px-2 py-0.5 rounded-full shrink-0",
                                userRoleMeta.pill,
                              )}
                            >
                              {userRoleMeta.shortLabel}
                            </span>
                          </div>
                          <Link
                            href={userRoleMeta.href}
                            onClick={() => setAccountMenuOpen(false)}
                            className="w-full inline-flex items-center justify-between rounded-xl bg-brand hover:bg-brand-hover text-white px-3 py-2 text-xs font-semibold"
                          >
                            <span>Mở trang {userRoleMeta.label}</span>
                            <ArrowRight className="h-4 w-4" strokeWidth={1.85} />
                          </Link>
                        </div>
                      )}

                      <div className="px-2 pt-1.5 pb-1">
                        <p className="text-xs font-semibold text-muted-foreground px-1 mb-1.5">
                          {user ? "Chuyển vai trò dùng thử nhanh" : "Chọn vai trò dùng thử"}
                        </p>
                        <div className="space-y-1">
                          {(["STUDENT", "MERCHANT", "PUDO_PARTNER", "ADMIN"] as const).map((r) => {
                            const meta = ROLE_META[r];
                            const Icon = meta.icon;
                            const isActive = user?.role === r;
                            return (
                              <button
                                key={r}
                                type="button"
                                disabled={switchingRole !== null}
                                onClick={() => handleQuickRoleSwitch(r)}
                                className={cn(
                                  "w-full flex items-center gap-3 rounded-xl px-2.5 py-2 text-left",
                                  isActive
                                    ? "bg-brand-soft text-brand"
                                    : "hover:bg-background text-foreground",
                                )}
                              >
                                <div
                                  className={cn(
                                    "h-8 w-8 rounded-lg flex items-center justify-center shrink-0",
                                    meta.pill,
                                  )}
                                >
                                  <Icon className="h-4 w-4" strokeWidth={1.85} />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-semibold leading-tight">
                                    {switchingRole === r ? "Đang chuyển..." : meta.label}
                                  </p>
                                  <p className="text-xs text-muted-foreground truncate">
                                    {meta.hint}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="border-t border-border pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            if (currentPageTourId && startTour(currentPageTourId)) {
                              return;
                            }
                            setHowItWorksOpen(true);
                          }}
                          className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-brand hover:bg-brand-soft"
                        >
                          <Compass className="h-4 w-4" strokeWidth={1.9} />
                          <span>
                            {currentPageTourId
                              ? "Chạy lại hướng dẫn tân thủ"
                              : "Xem cách UniWay hoạt động"}
                          </span>
                        </button>
                      </div>

                      {user ? (
                        <div className="border-t border-border pt-1">
                          <button
                            type="button"
                            onClick={handleLogout}
                            className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                          >
                            <LogOut className="h-4 w-4" strokeWidth={1.85} />
                            <span>Đăng xuất</span>
                          </button>
                        </div>
                      ) : (
                        <div className="border-t border-border pt-1">
                          <Link
                            href="/login"
                            onClick={() => setAccountMenuOpen(false)}
                            className="w-full flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-brand hover:bg-brand-soft"
                          >
                            <LogIn className="h-4 w-4" strokeWidth={1.85} />
                            <span>Đăng nhập / Đăng ký tài khoản riêng</span>
                          </Link>
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Mobile Quick Guide / Interactive Tour Trigger + Menu Button */}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="xl:hidden"
                data-tour="navbar-tutorial-btn-mobile"
                onClick={() => {
                  if (currentPageTourId && startTour(currentPageTourId)) {
                    return;
                  }
                  setHowItWorksOpen(true);
                }}
                aria-label={currentPageTourId ? "Hướng dẫn tân thủ" : "Cách hoạt động"}
              >
                {currentPageTourId ? (
                  <Compass className="h-5 w-5 text-brand" strokeWidth={1.9} />
                ) : (
                  <HelpCircle className="h-5 w-5 text-brand" strokeWidth={1.9} />
                )}
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="lg:hidden"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Mở menu điều hướng"
              >
                {mobileMenuOpen ? (
                  <X className="h-6 w-6 text-foreground" strokeWidth={1.85} />
                ) : (
                  <Menu className="h-6 w-6 text-foreground" strokeWidth={1.85} />
                )}
              </Button>
            </div>
          </div>

          {/* Mobile Menu Panel */}
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={reduce ? false : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={reduce ? undefined : { opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                className="lg:hidden overflow-hidden border-t border-border"
              >
                <div className="max-h-[calc(100dvh-64px)] overflow-y-auto pb-4 pt-3 space-y-4">
                  <div className="space-y-1">
                    {navLinks.map((item) => {
                      const Icon = item.icon;
                      const active = pathname === item.href || pathname.startsWith(item.href + "/");
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium",
                            active
                              ? "bg-brand-soft text-brand font-semibold"
                              : "text-foreground hover:bg-background",
                          )}
                        >
                          <Icon className="h-5 w-5 shrink-0" strokeWidth={1.85} />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        if (currentPageTourId && startTour(currentPageTourId)) {
                          return;
                        }
                        setHowItWorksOpen(true);
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold text-brand hover:bg-brand-soft"
                    >
                      <Compass className="h-5 w-5 shrink-0" strokeWidth={1.9} />
                      <span>
                        {currentPageTourId
                          ? "Hướng dẫn tân thủ (chạy lại từ bước 1)"
                          : "Cách UniWay hoạt động"}
                      </span>
                    </button>
                  </div>

                  <div className="rounded-2xl bg-background border border-border p-3 space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground">
                      Chọn vai trò dùng thử
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {(["STUDENT", "MERCHANT", "PUDO_PARTNER", "ADMIN"] as const).map((r) => {
                        const meta = ROLE_META[r];
                        const Icon = meta.icon;
                        return (
                          <button
                            key={r}
                            type="button"
                            disabled={switchingRole !== null}
                            onClick={() => handleQuickRoleSwitch(r)}
                            className={cn(
                              "flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-sm font-semibold",
                              user?.role === r
                                ? "bg-brand text-white border-brand"
                                : "bg-white text-foreground border-border",
                            )}
                          >
                            <span className="flex items-center gap-2">
                              <Icon className="h-4 w-4" strokeWidth={1.85} />
                              {switchingRole === r ? "Đang vào..." : meta.label}
                            </span>
                            <ArrowRight className="h-4 w-4" strokeWidth={1.85} />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {user ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleLogout}
                      className="w-full h-12 text-[#B91C1C] border-red-200 hover:bg-[#FEF2F2]"
                    >
                      <LogOut className="h-5 w-5" strokeWidth={1.85} />
                      <span>Đăng xuất ({user.fullName})</span>
                    </Button>
                  ) : (
                    <Button asChild size="lg" className="w-full">
                      <Link href="/login" onClick={() => setMobileMenuOpen(false)}>
                        <LogIn className="h-5 w-5" strokeWidth={1.85} />
                        <span>Đăng nhập / Đăng ký</span>
                      </Link>
                    </Button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      <HowItWorksDrawer open={howItWorksOpen} onClose={() => setHowItWorksOpen(false)} />
    </>
  );
}
