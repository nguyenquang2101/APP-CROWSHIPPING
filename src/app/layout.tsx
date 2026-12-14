import { MotionProvider } from "@/components/motion/MotionPrimitives";
import { OnboardingProvider } from "@/components/onboarding/OnboardingProvider";
import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin", "vietnamese"],
  weight: ["600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "vietnamese"],
  weight: ["500", "600", "700"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "UniWay — Giao hàng tiện chuyến xanh cùng Metro & Xe buýt Hà Nội",
  description:
    "Nền tảng giao hàng tiện chuyến thân thiện với môi trường kết nối sinh viên đi Metro & xe buýt Hà Nội với cửa hàng qua hệ thống tủ khóa thông minh 24/7.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#057A55",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      className={`${beVietnamPro.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen font-sans bg-background text-foreground text-[15px] sm:text-sm leading-relaxed selection:bg-brand-soft selection:text-brand">
        <MotionProvider>
          <OnboardingProvider>{children}</OnboardingProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
