export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { setSessionCookie } from "@/lib/auth";

const demoSwitchSchema = z.object({
  role: z.enum(["STUDENT", "MERCHANT", "ADMIN", "PUDO_PARTNER"]),
});

const DEMO_EMAILS: Record<"STUDENT" | "MERCHANT" | "ADMIN" | "PUDO_PARTNER", string> = {
  STUDENT: "sinhvien.demo@uniway.vn",
  MERCHANT: "shop.demo@uniway.vn",
  ADMIN: "admin@uniway.vn",
  PUDO_PARTNER: "pudo@uniway.vn",
};

export async function POST(request: Request) {
  try {
    if (
      process.env.NODE_ENV === "production" &&
      process.env.ENABLE_DEMO_SWITCH !== "true"
    ) {
      return NextResponse.json(
        {
          error:
            "Chức năng chuyển vai dùng thử đã bị khóa trên môi trường vận hành. Vui lòng đăng nhập bằng email và mật khẩu.",
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = demoSwitchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Vai trò dùng thử không hợp lệ" }, { status: 400 });
    }

    const targetEmail = DEMO_EMAILS[parsed.data.role];
    const user = await prisma.user.findUnique({ where: { email: targetEmail } });
    if (!user || !user.isDemoAccount) {
      return NextResponse.json(
        { error: "Chưa tìm thấy tài khoản dùng thử hợp lệ. Vui lòng chạy seed CSDL." },
        { status: 404 }
      );
    }

    setSessionCookie(user.id, user.role);

    const redirectTo =
      user.role === "STUDENT"
        ? "/student"
        : user.role === "MERCHANT"
          ? "/merchant"
          : user.role === "PUDO_PARTNER"
            ? "/pudo"
            : "/admin";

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
      },
      redirectTo,
    });
  } catch (error) {
    console.error("Demo switch error:", error);
    return NextResponse.json({ error: "Lỗi chuyển nhanh vai trò" }, { status: 500 });
  }
}
