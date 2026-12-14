export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkUploadRateLimit, getClientIp } from "@/lib/rate-limit";
import { uploadImage, StorageValidationError, type UploadCategory } from "@/lib/storage";

const ALLOWED_CATEGORIES: UploadCategory[] = [
  "seal-photos",
  "student-cards",
  "checkpoints",
  "invoices",
  "disputes",
];

export async function POST(request: Request) {
  try {
    const clientIp = getClientIp(request);
    const formData = await request.formData();
    const rawCategory = String(formData.get("category") || "checkpoints");
    const category: UploadCategory = ALLOWED_CATEGORIES.includes(rawCategory as UploadCategory)
      ? (rawCategory as UploadCategory)
      : "checkpoints";

    const user = await getCurrentUser();

    if (category === "invoices") {
      if (!user) {
        return NextResponse.json({ error: "Vui lòng đăng nhập để tải hóa đơn" }, { status: 401 });
      }
      if (user.role !== "MERCHANT" && user.role !== "ADMIN") {
        return NextResponse.json(
          { error: "Chỉ Nhà bán hàng mới có quyền tải hóa đơn" },
          { status: 403 },
        );
      }
    } else if (category === "seal-photos" || category === "checkpoints") {
      if (!user) {
        return NextResponse.json(
          { error: "Vui lòng đăng nhập để tải ảnh bằng chứng" },
          { status: 401 },
        );
      }
    } else if (category === "disputes") {
      // Public buyer claim MUST present a valid secret recipientPickupToken (never anonymous open upload)
      if (!user) {
        const trackToken = String(formData.get("trackToken") || "").trim();
        if (!trackToken) {
          return NextResponse.json(
            { error: "Thiếu mã phiên nhận hàng hợp lệ để tải ảnh khiếu nại." },
            { status: 401 },
          );
        }
        const matchedOrder = await prisma.order.findUnique({
          where: { recipientPickupToken: trackToken },
          select: { id: true },
        });
        if (!matchedOrder) {
          return NextResponse.json(
            { error: "Liên kết nhận hàng không hợp lệ để tải ảnh khiếu nại." },
            { status: 403 },
          );
        }
        const rl = checkUploadRateLimit("disputes", clientIp, 10);
        if (!rl.allowed) {
          return NextResponse.json(
            { error: "Bạn đã tải quá nhiều ảnh trong thời gian ngắn. Vui lòng thử lại sau." },
            { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
          );
        }
      }
    } else if (category === "student-cards") {
      // Unauthenticated signup upload is strictly rate-limited per IP
      if (!user) {
        const rl = checkUploadRateLimit("student-cards", clientIp, 5);
        if (!rl.allowed) {
          return NextResponse.json(
            {
              error:
                "Bạn đã tải ảnh thẻ sinh viên quá số lần cho phép. Vui lòng thử lại sau ít phút.",
            },
            { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
          );
        }
      } else if (user.role !== "STUDENT" && user.role !== "ADMIN") {
        return NextResponse.json(
          { error: "Chỉ tài khoản Sinh viên hoặc Quản trị viên mới được tải ảnh thẻ sinh viên." },
          { status: 403 },
        );
      }
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Vui lòng đính kèm tệp ảnh hợp lệ" }, { status: 400 });
    }

    const uploaded = await uploadImage(
      file,
      category,
      user?.id || String(formData.get("trackToken") || "").trim(),
    );
    return NextResponse.json(uploaded, { status: 201 });
  } catch (error) {
    if (error instanceof StorageValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    console.error("POST /api/uploads error:", error);
    return NextResponse.json({ error: "Lỗi lưu trữ ảnh tải lên" }, { status: 500 });
  }
}
