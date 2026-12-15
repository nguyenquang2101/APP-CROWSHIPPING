export const runtime = "nodejs";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { setSessionCookie } from "@/lib/auth";
import {
  checkKioskRateLimit,
  getClientIp,
  recordKioskFailure,
  resetKioskFailures,
} from "@/lib/rate-limit";

const loginSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: z.string().min(6, "Mật khẩu tối thiểu 6 ký tự"),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const clientIp = getClientIp(request);
    const rateKey = `login:${email}`;
    const limit = checkKioskRateLimit(rateKey, clientIp);
    if (!limit.allowed) {
      const mins = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
      return NextResponse.json(
        {
          error: `Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${mins} phút.`,
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      recordKioskFailure(rateKey, clientIp);
      return NextResponse.json(
        { error: "Email hoặc mật khẩu không chính xác" },
        { status: 401 }
      );
    }

    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) {
      recordKioskFailure(rateKey, clientIp);
      return NextResponse.json(
        { error: "Email hoặc mật khẩu không chính xác" },
        { status: 401 }
      );
    }

    resetKioskFailures(rateKey, clientIp);
    setSessionCookie(user.id, user.role);

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        universityName: user.universityName,
        campusArea: user.campusArea,
        shopName: user.shopName,
        walletBalance: user.walletBalance,
        studentIdVerified: user.studentIdVerified,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json({ error: "Lỗi máy chủ khi đăng nhập" }, { status: 500 });
  }
}
