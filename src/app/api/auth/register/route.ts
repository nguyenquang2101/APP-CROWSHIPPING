export const runtime = "nodejs";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { setSessionCookie } from "@/lib/auth";
import { calculateAge } from "@/lib/utils";
import { PARCEL_LIMITS, HANOI_CAMPUS_AREAS } from "@/lib/hanoi-constants";
import { generateReferralCode } from "@/lib/global-playbook";
import { checkKioskRateLimit, getClientIp, recordKioskFailure } from "@/lib/rate-limit";
import {
  detectHanoiUniversityByEmail,
  isStrongSignupPassword,
  isValidVietnamPhone,
  normalizeVietnamPhone,
} from "@/lib/legal-compliance";

const registerSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: z
    .string()
    .min(8, "Mật khẩu cần tối thiểu 8 ký tự (bao gồm cả chữ và số)")
    .refine(isStrongSignupPassword, "Mật khẩu cần tối thiểu 8 ký tự, gồm ít nhất 1 chữ cái và 1 chữ số"),
  fullName: z.string().min(2, "Vui lòng nhập họ và tên đầy đủ"),
  phone: z
    .string()
    .refine(
      isValidVietnamPhone,
      "Vui lòng nhập số điện thoại Việt Nam hợp lệ (10 số, bắt đầu bằng 03, 05, 07, 08, 09)"
    ),
  role: z.enum(["STUDENT", "MERCHANT"]),
  dob: z.string().min(8, "Vui lòng nhập ngày sinh"),
  legalConsentAccepted: z.literal(true, {
    message:
      "Vui lòng tích đồng ý Quy chế vận chuyển, Danh mục hàng cấm & Chính sách bảo vệ dữ liệu cá nhân (NĐ 13/2023/NĐ-CP).",
  }),
  universityName: z.string().optional(),
  campusArea: z.string().optional(),
  studentCode: z.string().optional(),
  studentCardUrl: z.string().optional(),
  referralCode: z.string().trim().max(32).optional(),
  shopName: z.string().optional(),
  shopAddress: z.string().optional(),
});

function maskPhone(phone: string): string {
  const digits = normalizeVietnamPhone(phone).replace(/\D/g, "");
  if (digits.length < 7) return "090***0000";
  return `${digits.slice(0, 3)}***${digits.slice(-4)}`;
}

export async function POST(request: Request) {
  try {
    const clientIp = getClientIp(request);
    const rateLimit = checkKioskRateLimit("auth:register", clientIp);
    if (!rateLimit.allowed) {
      const mins = Math.max(1, Math.ceil(rateLimit.retryAfterSeconds / 60));
      return NextResponse.json(
        { error: `Quá nhiều lượt đăng ký từ thiết bị này. Vui lòng thử lại sau ${mins} phút.` },
        { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu đăng ký không hợp lệ" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const dobDate = new Date(data.dob);
    if (Number.isNaN(dobDate.getTime())) {
      return NextResponse.json({ error: "Ngày sinh không hợp lệ" }, { status: 400 });
    }

    const age = calculateAge(dobDate);
    if (age < PARCEL_LIMITS.MIN_STUDENT_AGE) {
      return NextResponse.json(
        {
          error: `Theo Bộ luật Dân sự 2015, đối tác giao hàng cần đủ từ ${PARCEL_LIMITS.MIN_STUDENT_AGE} tuổi trở lên (tuổi hiện tại: ${age}).`,
        },
        { status: 400 }
      );
    }

    const email = data.email.trim().toLowerCase();
    const eduInfo = detectHanoiUniversityByEmail(email);
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: "Email này đã được đăng ký trong hệ thống" },
        { status: 409 }
      );
    }

    if (data.role === "STUDENT" && (!data.universityName || !data.studentCode?.trim())) {
      return NextResponse.json(
        { error: "Sinh viên cần cung cấp Trường đại học và Mã số sinh viên để xác thực." },
        { status: 400 }
      );
    }

    const normalizedStudentCode =
      data.role === "STUDENT" ? data.studentCode!.trim().toUpperCase() : null;
    if (normalizedStudentCode) {
      const dupCode = await prisma.user.findFirst({
        where: { role: "STUDENT", studentCode: normalizedStudentCode },
        select: { id: true },
      });
      if (dupCode) {
        return NextResponse.json(
          { error: `Mã số sinh viên "${normalizedStudentCode}" đã được đăng ký bởi tài khoản khác.` },
          { status: 409 }
        );
      }
    }

    if (data.role === "MERCHANT" && !data.shopName) {
      return NextResponse.json(
        { error: "Nhà bán hàng cần nhập tên cửa hàng." },
        { status: 400 }
      );
    }

    const passwordHash = await bcrypt.hash(data.password, 10);

    // Optional campus peer referral resolution (Shopopop referral bonus +15.000đ after 1st completed order)
    let referredById: string | null = null;
    let referrerName: string | null = null;
    if (data.role === "STUDENT" && data.referralCode && data.referralCode.trim()) {
      const normalizedRef = data.referralCode.trim().toUpperCase();
      const referrer = await prisma.user.findFirst({
        where: { referralCode: normalizedRef, role: "STUDENT" },
        select: { id: true, fullName: true },
      });
      if (!referrer) {
        return NextResponse.json(
          { error: `Không tìm thấy Mã giới thiệu sinh viên "${normalizedRef}". Vui lòng kiểm tra lại hoặc để trống.` },
          { status: 400 }
        );
      }
      referredById = referrer.id;
      referrerName = referrer.fullName;
    }

    let ownReferralCode: string | null = null;
    if (data.role === "STUDENT") {
      for (let attempt = 0; attempt < 8; attempt++) {
        const candidate = generateReferralCode(data.fullName);
        const dup = await prisma.user.findUnique({
          where: { referralCode: candidate },
          select: { id: true },
        });
        if (!dup) {
          ownReferralCode = candidate;
          break;
        }
      }
      if (!ownReferralCode) {
        ownReferralCode = `UNI-SV${Date.now().toString().slice(-6)}`;
      }
    }

    const isProd = process.env.NODE_ENV === "production";
    // Restrict studentCardUrl to internal uploaded paths only (prevents SSRF / external untrusted image URLs)
    const resolvedStudentCardUrl =
      data.role === "STUDENT"
        ? data.studentCardUrl &&
          (data.studentCardUrl.startsWith("/api/uploads/student-cards/") ||
            (!isProd && data.studentCardUrl.startsWith("/demo/")))
          ? data.studentCardUrl
          : isProd
            ? null
            : "/demo/student-card-utc.svg"
        : null;

    if (data.role === "STUDENT" && isProd && !resolvedStudentCardUrl) {
      return NextResponse.json(
        { error: "Vui lòng tải ảnh chụp thẻ sinh viên hợp lệ trực tiếp qua biểu mẫu tải ảnh." },
        { status: 400 }
      );
    }

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: data.fullName.trim(),
        phoneMasked: maskPhone(data.phone),
        role: data.role,
        dob: dobDate,
        universityName: data.role === "STUDENT" ? data.universityName : null,
        campusArea: data.campusArea || HANOI_CAMPUS_AREAS[0].key,
        studentCode: normalizedStudentCode,
        studentCardUrl: resolvedStudentCardUrl,
        studentIdVerified: false,
        verificationStatus: data.role === "STUDENT" ? "PENDING" : "VERIFIED",
        isAvailable: data.role !== "STUDENT",
        referralCode: ownReferralCode,
        referredById,
        shopName: data.role === "MERCHANT" ? data.shopName : null,
        shopAddress: data.role === "MERCHANT" ? data.shopAddress || "Hà Nội" : null,
        // Zero free money on open signup — Merchants top up via VietQR / SePay
        walletBalance: 0,
      },
    });

    recordKioskFailure("auth:register", clientIp);
    setSessionCookie(user.id, user.role);

    return NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          referralCode: user.referralCode,
          verificationStatus: user.verificationStatus,
          walletBalance: user.walletBalance,
        },
        message:
          data.role === "STUDENT"
            ? referrerName
              ? `Đăng ký thành công với Mã giới thiệu của ${referrerName}! Sau khi xác thực thẻ SV và hoàn thành đơn đầu tiên, cả hai sẽ nhận ngay thưởng nóng +15.000đ.`
              : eduInfo.isEduEmail
                ? `Đăng ký thành công! Hệ thống đã ghi nhận email sinh viên chính quy (${email}) và chuyển hồ sơ thẻ SV sang luồng ưu tiên duyệt nhanh.`
                : "Đăng ký thành công! Đã xác nhận đủ ≥ 18 tuổi, hồ sơ thẻ sinh viên đã được gửi tới đội ngũ vận hành UniWay để phê duyệt."
            : "Đăng ký Nhà bán hàng thành công! Hãy nạp tiền vào ví qua mã VietQR để tạo đơn giao hàng.",
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Register error:", error);
    return NextResponse.json({ error: "Lỗi máy chủ khi đăng ký" }, { status: 500 });
  }
}
