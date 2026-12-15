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

    const [lockers, relayLegs] = await Promise.all([
      prisma.smartLocker.findMany({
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
                    where: { studentId: user.id, isRelay: false, status: "MATCHED" },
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
                    isRelay: false,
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
      }),
      isAdmin || isStudent
        ? prisma.orderLeg.findMany({
            where: isAdmin
              ? { status: { in: ["MATCHED", "IN_TRANSIT"] } }
              : { studentId: user.id, status: { in: ["MATCHED", "IN_TRANSIT"] } },
            select: {
              id: true,
              legNumber: true,
              status: true,
              originLockerId: true,
              destLockerId: true,
              pickupSlotCode: true,
              qrPickupCode: true,
              otpPickup: true,
              dropoffSlotCode: true,
              qrDropoffCode: true,
              otpDropoff: true,
              rewardVnd: true,
              order: {
                select: {
                  id: true,
                  trackingCode: true,
                  status: true,
                  fallbackLockerId: true,
                  itemTitle: true,
                  recipientName: true,
                  weightKg: true,
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const relayPickupsByLocker = new Map<
      string,
      Array<{
        id: string;
        trackingCode: string;
        status: string;
        itemTitle: string;
        pickupSlotCode: string | null;
        qrPickupCode: string | null;
        otpPickup: string | null;
        weightKg: number;
        rewardVnd: number;
      }>
    >();
    const relayDropoffsByLocker = new Map<
      string,
      Array<{
        id: string;
        trackingCode: string;
        status: string;
        itemTitle: string;
        dropoffSlotCode: string | null;
        qrDropoffCode: string | null;
        otpDropoff: string | null;
        recipientName: string;
        weightKg: number;
        rewardVnd: number;
      }>
    >();

    for (const leg of relayLegs) {
      if (leg.status === "MATCHED") {
        const list = relayPickupsByLocker.get(leg.originLockerId) ?? [];
        list.push({
          id: leg.order.id,
          trackingCode: `${leg.order.trackingCode} (Chặng ${leg.legNumber})`,
          status: leg.status,
          itemTitle: leg.order.itemTitle,
          pickupSlotCode: leg.pickupSlotCode,
          qrPickupCode: leg.qrPickupCode,
          otpPickup: leg.otpPickup,
          weightKg: leg.order.weightKg,
          rewardVnd: leg.rewardVnd,
        });
        relayPickupsByLocker.set(leg.originLockerId, list);
      } else if (leg.status === "IN_TRANSIT") {
        const effectiveDestId =
          leg.legNumber === 2 &&
          leg.order.status === "REROUTING_FALLBACK" &&
          leg.order.fallbackLockerId
            ? leg.order.fallbackLockerId
            : leg.destLockerId;
        const list = relayDropoffsByLocker.get(effectiveDestId) ?? [];
        list.push({
          id: leg.order.id,
          trackingCode: `${leg.order.trackingCode} (Chặng ${leg.legNumber})`,
          status: leg.status,
          itemTitle: leg.order.itemTitle,
          dropoffSlotCode: leg.dropoffSlotCode,
          qrDropoffCode: leg.qrDropoffCode,
          otpDropoff: leg.otpDropoff,
          recipientName: leg.order.recipientName,
          weightKg: leg.order.weightKg,
          rewardVnd: leg.rewardVnd,
        });
        relayDropoffsByLocker.set(effectiveDestId, list);
      }
    }

    return NextResponse.json({
      lockers: lockers.map((l) => ({
        ...l,
        pickupOrders: [
          ...(Array.isArray(l.pickupOrders) ? l.pickupOrders : []),
          ...(relayPickupsByLocker.get(l.id) ?? []),
        ],
        dropoffOrders: [
          ...(Array.isArray(l.dropoffOrders) ? l.dropoffOrders : []),
          ...(relayDropoffsByLocker.get(l.id) ?? []),
        ],
      })),
    });
  } catch (error) {
    console.error("GET /api/lockers error:", error);
    return NextResponse.json({ error: "Không thể tải danh sách Smart Locker" }, { status: 500 });
  }
}
