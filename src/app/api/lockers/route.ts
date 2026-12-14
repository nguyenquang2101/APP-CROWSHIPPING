export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const includeSlots = searchParams.get("slots") === "true";
    const includeOrders = searchParams.get("orders") === "true";
    const activeOnly = searchParams.get("activeOnly") === "true";

    // Strict RBAC scoping: unauthenticated callers NEVER receive OTPs or QR codes
    const user = includeOrders ? await getCurrentUser() : null;

    if (!includeOrders || !user) {
      const lockers = await prisma.smartLocker.findMany({
        where: activeOnly ? { status: "ACTIVE" } : undefined,
        include: {
          slots: includeSlots ? { orderBy: { slotCode: "asc" } } : false,
        },
        orderBy: [{ type: "asc" }, { stationOrder: "asc" }, { code: "asc" }],
      });

      return NextResponse.json({
        lockers: lockers.map((l) => ({
          ...l,
          pickupOrders: [],
          dropoffOrders: [],
        })),
      });
    }

    // Admin sees full actionable kiosk references; other roles ONLY see their own orders
    // and NEVER see other users' OTPs or end-customer recipientOtp.
    const isAdmin = user.role === "ADMIN";
    const isMerchant = user.role === "MERCHANT";
    const isStudent = user.role === "STUDENT";
    const isPudo = user.role === "PUDO_PARTNER";

    const lockers = await prisma.smartLocker.findMany({
      where: activeOnly ? { status: "ACTIVE" } : undefined,
      include: {
        slots: includeSlots ? { orderBy: { slotCode: "asc" } } : false,
        pickupOrders: isAdmin
          ? {
              where: { status: { in: ["CREATED", "DEPOSITED_ORIGIN", "MATCHED"] } },
              select: {
                id: true,
                trackingCode: true,
                status: true,
                itemTitle: true,
                pickupSlotCode: true,
                qrPickupCode: true,
                otpPickup: true,
                weightKg: true,
                rewardVnd: true,
              },
            }
          : isMerchant
            ? {
                where: { merchantId: user.id, status: "CREATED" },
                select: {
                  id: true,
                  trackingCode: true,
                  status: true,
                  itemTitle: true,
                  pickupSlotCode: true,
                  qrPickupCode: true,
                  otpPickup: true,
                  weightKg: true,
                  rewardVnd: true,
                },
              }
            : isStudent
              ? {
                  where: { studentId: user.id, status: "MATCHED" },
                  select: {
                    id: true,
                    trackingCode: true,
                    status: true,
                    itemTitle: true,
                    pickupSlotCode: true,
                    qrPickupCode: true,
                    otpPickup: true,
                    weightKg: true,
                    rewardVnd: true,
                  },
                }
              : isPudo
                ? {
                    where: {
                      pickupLocker: { partnerManagerId: user.id },
                      status: { in: ["CREATED", "DEPOSITED_ORIGIN", "MATCHED"] },
                    },
                    select: {
                      id: true,
                      trackingCode: true,
                      status: true,
                      itemTitle: true,
                      pickupSlotCode: true,
                      weightKg: true,
                      rewardVnd: true,
                    },
                  }
                : false,
        dropoffOrders: isAdmin
          ? {
              where: { status: { in: ["IN_TRANSIT", "REROUTING_FALLBACK", "DROPPED_OFF_DEST"] } },
              select: {
                id: true,
                trackingCode: true,
                status: true,
                itemTitle: true,
                dropoffSlotCode: true,
                qrDropoffCode: true,
                otpDropoff: true,
                recipientOtp: true,
                recipientName: true,
                weightKg: true,
                rewardVnd: true,
              },
            }
          : isStudent
            ? {
                where: {
                  studentId: user.id,
                  status: { in: ["IN_TRANSIT", "REROUTING_FALLBACK"] },
                },
                select: {
                  id: true,
                  trackingCode: true,
                  status: true,
                  itemTitle: true,
                  dropoffSlotCode: true,
                  qrDropoffCode: true,
                  otpDropoff: true,
                  recipientName: true,
                  weightKg: true,
                  rewardVnd: true,
                },
              }
            : false,
      },
      orderBy: [{ type: "asc" }, { stationOrder: "asc" }, { code: "asc" }],
    });

    return NextResponse.json({
      lockers: lockers.map((l) => ({
        ...l,
        pickupOrders: Array.isArray(l.pickupOrders) ? l.pickupOrders : [],
        dropoffOrders: Array.isArray(l.dropoffOrders) ? l.dropoffOrders : [],
      })),
    });
  } catch (error) {
    console.error("GET /api/lockers error:", error);
    return NextResponse.json({ error: "Không thể tải danh sách Smart Locker" }, { status: 500 });
  }
}
