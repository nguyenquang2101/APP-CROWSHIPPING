import { ownerTag } from "@/lib/storage";
export const runtime = "nodejs";
import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { LOCAL_UPLOAD_ROOT } from "@/lib/storage";

export const dynamic = "force-dynamic";

const ALLOWED_FOLDERS = new Set([
  "seal-photos",
  "student-cards",
  "checkpoints",
  "invoices",
  "disputes",
]);
const EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export async function GET(request: Request, { params }: { params: { segments: string[] } }) {
  try {
    const segments = params.segments || [];
    if (segments.length !== 2) {
      return NextResponse.json({ error: "Đường dẫn ảnh không hợp lệ" }, { status: 400 });
    }

    const [category, filename] = segments;
    if (
      !ALLOWED_FOLDERS.has(category) ||
      !/^[a-zA-Z0-9._-]+$/.test(filename) ||
      filename.includes("..")
    ) {
      return NextResponse.json({ error: "Đường dẫn ảnh không hợp lệ" }, { status: 400 });
    }

    const ext = path.extname(filename).toLowerCase();
    const contentType = EXT_TO_MIME[ext];
    if (!contentType) {
      return NextResponse.json({ error: "Định dạng ảnh không được hỗ trợ" }, { status: 400 });
    }

    const requestedUrl = `/api/uploads/${category}/${filename}`;
    const user = await getCurrentUser();
    const { searchParams } = new URL(request.url);
    const trackToken = searchParams.get("trackToken")?.trim() || "";

    // Enforce strict server-side AuthN + AuthZ on ALL private evidence & KYC files
    let authorized = false;

    if (user?.role === "ADMIN") {
      authorized = true;
    } else if (category === "student-cards") {
      if (!user) {
        return NextResponse.json(
          { error: "Cần đăng nhập để xem ảnh xác thực thẻ sinh viên." },
          { status: 401 },
        );
      }
      authorized = user.studentCardUrl === requestedUrl;
    } else if (category === "invoices") {
      if (!user) {
        return NextResponse.json(
          { error: "Cần đăng nhập để xem hóa đơn khai giá." },
          { status: 401 },
        );
      }
      if (user.role === "MERCHANT") {
        const ownsInvoice = await prisma.order.findFirst({
          where: { merchantId: user.id, invoiceProofUrl: requestedUrl },
          select: { id: true },
        });
        const anyInvoiceRef = ownsInvoice
          ? ownsInvoice
          : await prisma.order.findFirst({
              where: { invoiceProofUrl: requestedUrl },
              select: { id: true },
            });
        // Allow owner, OR freshly uploaded unattached invoice preview by a signed-in MERCHANT
        authorized = Boolean(
          ownsInvoice || (!anyInvoiceRef && filename.startsWith(ownerTag(user.id) + "-")),
        );
      }
    } else {
      // seal-photos | checkpoints | disputes
      if (!user && !trackToken) {
        return NextResponse.json(
          { error: "Cần đăng nhập hoặc liên kết nhận hàng hợp lệ để xem ảnh bằng chứng." },
          { status: 401 },
        );
      }

      const [checkpointRef, sealRef] = await Promise.all([
        prisma.orderCheckpoint.findFirst({
          where: { photoUrl: requestedUrl },
          select: {
            order: {
              select: {
                merchantId: true,
                studentId: true,
                recipientPickupToken: true,
                legs: { select: { studentId: true } },
              },
            },
          },
        }),
        prisma.order.findFirst({
          where: { sealPhotoUrl: requestedUrl },
          select: {
            merchantId: true,
            studentId: true,
            recipientPickupToken: true,
            legs: { select: { studentId: true } },
          },
        }),
      ]);

      const relatedOrder = checkpointRef?.order ?? sealRef ?? null;

      if (relatedOrder) {
        if (trackToken && relatedOrder.recipientPickupToken === trackToken) {
          authorized = true;
        } else if (user) {
          const isLegStudent = relatedOrder.legs.some((l) => l.studentId === user.id);
          authorized =
            relatedOrder.merchantId === user.id ||
            relatedOrder.studentId === user.id ||
            isLegStudent;
        }
      } else if (user) {
        // Freshly uploaded preview before the form record is persisted
        authorized = filename.startsWith(ownerTag(user.id) + "-");
      } else if (trackToken && category === "disputes") {
        const validOrder = await prisma.order.findUnique({
          where: { recipientPickupToken: trackToken },
          select: { id: true },
        });
        authorized = Boolean(validOrder && filename.startsWith(ownerTag(trackToken) + "-"));
      }
    }

    if (!authorized) {
      return NextResponse.json(
        { error: "Bạn không có quyền xem tệp ảnh riêng tư này." },
        { status: 403 },
      );
    }

    const absoluteTarget = path.resolve(LOCAL_UPLOAD_ROOT, category, filename);
    const normalizedRoot = path.resolve(LOCAL_UPLOAD_ROOT) + path.sep;
    if (!absoluteTarget.startsWith(normalizedRoot)) {
      return NextResponse.json({ error: "Truy cập bị từ chối" }, { status: 403 });
    }

    const fileBuffer = await fs.readFile(absoluteTarget);
    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(fileBuffer.byteLength),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Không tìm thấy tệp ảnh" }, { status: 404 });
  }
}
