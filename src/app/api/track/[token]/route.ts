export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { fromStudent } from "@/lib/delivery-chat";
import { deliveryMailbox } from "@/lib/delivery-mailbox";
import {
  checkKioskRateLimit,
  getClientIp,
  recordKioskFailure,
  resetKioskFailures,
} from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/auth";
import { buildStationRoute, PICKUP_DEADLINE_HOURS } from "@/lib/tracking";
import { decryptAccessCode } from "@/lib/lockers/vault";
import { isOrderPrivacyScrubbed, scrubContactForStudent } from "@/lib/global-playbook";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { token: string } }) {
  try {
    const raw = params.token.trim();
    const { searchParams } = new URL(request.url);
    const last4Param = (searchParams.get("last4") || "").replace(/\D/g, "").slice(-4);

    // Match secret recipientPickupToken (exact or lowercase legacy) OR public trackingCode in parallel with auth & lockers
    const [order, currentUser, allActiveLockers] = await Promise.all([
      prisma.order.findFirst({
        where: {
          OR: [
            { recipientPickupToken: raw },
            { recipientPickupToken: raw.toLowerCase() },
            { trackingCode: raw.toUpperCase() },
          ],
        },
        include: {
          pickupLocker: true,
          dropoffLocker: true,
          transferLocker: true,
          merchant: {
            select: { shopName: true, fullName: true },
          },
          student: {
            select: { fullName: true, universityName: true, ratingAvg: true },
          },
          legs: {
            include: {
              originLocker: { select: { code: true, shortName: true, name: true } },
              destLocker: { select: { code: true, shortName: true, name: true } },
              student: { select: { fullName: true, universityName: true } },
            },
            orderBy: { legNumber: "asc" },
          },
          returnOrders: {
            select: {
              id: true,
              trackingCode: true,
              recipientPickupToken: true,
              status: true,
              createdAt: true,
            },
          },
          parentOrder: {
            select: {
              trackingCode: true,
              recipientPickupToken: true,
            },
          },
          lockerAuditLogs: {
            include: {
              locker: { select: { code: true, shortName: true } },
              actor: { select: { fullName: true, role: true } },
            },
            orderBy: { createdAt: "asc" },
          },
          checkpoints: {
            orderBy: { capturedAt: "asc" },
          },
          trackingEvents: {
            orderBy: { createdAt: "asc" },
          },
          locationPings: {
            orderBy: { recordedAt: "asc" },
            take: 200,
          },
          incidentReports: {
            select: {
              id: true,
              type: true,
              status: true,
              faultParty: true,
              damagePercent: true,
              compensationAmountVnd: true,
              resolutionSummary: true,
              resolvedAt: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          },
        },
      }),
      getCurrentUser(),
      prisma.smartLocker.findMany({
        where: { status: "ACTIVE" },
        orderBy: [{ type: "asc" }, { stationOrder: "asc" }],
      }),
    ]);

    if (!order) {
      return NextResponse.json(
        { error: "Không tìm thấy vận đơn. Vui lòng kiểm tra lại mã vận đơn (VD: UW-M3-1014)." },
        { status: 404 },
      );
    }

    const matchedBySecretToken =
      order.recipientPickupToken === raw ||
      order.recipientPickupToken.toLowerCase() === raw.toLowerCase();
    const verifiedByPhoneLast4 =
      last4Param.length === 4 &&
      order.recipientPhoneLast4.length === 4 &&
      last4Param === order.recipientPhoneLast4;
    const isOwnerOrAdmin =
      currentUser?.role === "ADMIN" ||
      (currentUser?.role === "MERCHANT" && currentUser.id === order.merchantId);

    if (last4Param.length === 4 && !matchedBySecretToken && !isOwnerOrAdmin) {
      const key = "track:" + order.id;
      const ip = getClientIp(request);
      const limit = checkKioskRateLimit(key, ip);
      if (!limit.allowed) {
        return NextResponse.json(
          {
            error:
              "Bạn nhập sai nhiều lần. Hãy thử lại sau " +
              Math.ceil(limit.retryAfterSeconds / 60) +
              " phút.",
          },
          { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
        );
      }
      if (verifiedByPhoneLast4) resetKioskFailures(key, ip);
      else recordKioskFailure(key, ip);
    }
    const isVerifiedRecipient = matchedBySecretToken || verifiedByPhoneLast4 || isOwnerOrAdmin;
    const phoneVerificationFailed = last4Param.length === 4 && !verifiedByPhoneLast4;

    const fallbackLocker = order.fallbackLockerId
      ? (allActiveLockers.find((l) => l.id === order.fallbackLockerId) ?? null)
      : null;

    const showPosition =
      isVerifiedRecipient &&
      ["PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"].includes(order.status) &&
      !order.completedAt &&
      !order.droppedOffAt;
    const stationRoute = buildStationRoute({
      pickupLocker: order.pickupLocker,
      dropoffLocker: order.dropoffLocker,
      transferLocker: order.transferLocker,
      allLockers: allActiveLockers,
      currentLat: showPosition ? order.currentLat : null,
      currentLng: showPosition ? order.currentLng : null,
      currentLocationLabel: order.currentLocationLabel,
      status: order.status,
    });

    const destTime = order.depositedAtDestAt ?? order.droppedOffAt;
    const effectivePickupDeadline =
      order.pickupDeadlineAt ??
      (destTime
        ? new Date(new Date(destTime).getTime() + PICKUP_DEADLINE_HOURS * 3600 * 1000)
        : null);

    const hideRawStudentGps = !showPosition;
    const privacyScrubbed = isOrderPrivacyScrubbed(order);
    const mailbox = matchedBySecretToken || verifiedByPhoneLast4 ? deliveryMailbox(order) : null;
    const unreadChatCount = mailbox
      ? await prisma.notification.count({
          where: { ...mailbox.scope, type: fromStudent, isRead: false },
        })
      : 0;

    // Strip any accidental OTP digits from audit log notes before exposing publicly
    const safeAuditLogs = order.lockerAuditLogs.map((log) => ({
      ...log,
      note: log.note.replace(/\(Mã OTP 1 lần:\s*\d{6}\)/gi, "(Đã cấp mã OTP 1 lần bảo mật)"),
    }));

    return NextResponse.json({
      isVerifiedRecipient,
      requiresPhoneVerification: !isVerifiedRecipient,
      phoneVerificationFailed,
      lockers: allActiveLockers.map((l) => ({
        id: l.id,
        code: l.code,
        name: l.name,
        shortName: l.shortName,
        type: l.type,
        lineCode: l.lineCode,
        stationOrder: l.stationOrder,
        lat: l.lat,
        lng: l.lng,
        status: l.status,
      })),
      order: {
        id: order.id,
        trackingCode: order.trackingCode,
        // NEVER leak the secret mutation token to an unverified caller opening via public trackingCode!
        recipientPickupToken: isVerifiedRecipient ? order.recipientPickupToken : null,
        canChatWithCourier: Boolean(mailbox),
        unreadChatCount,
        itemTitle: order.itemTitle,
        weightKg: order.weightKg,
        sizeCm: order.sizeCm,
        transitMode: order.transitMode,
        recommendedLine: order.recommendedLine,
        status: order.status,
        isRelay: order.isRelay,
        transferLocker: order.transferLocker,
        transferSlotCode: order.transferSlotCode,
        legs: order.legs.map(
          ({
            id,
            legNumber,
            status,
            transitMode,
            recommendedLine,
            originLocker,
            destLocker,
            student,
            pickedUpAt,
            droppedOffAt,
          }) => ({
            id,
            legNumber,
            status,
            transitMode,
            recommendedLine,
            originLocker,
            destLocker,
            student: isVerifiedRecipient ? student : null,
            pickedUpAt,
            droppedOffAt,
          }),
        ),
        isReturn: order.isReturn,
        returnReason: order.returnReason,
        parentOrder: order.parentOrder
          ? {
              trackingCode: order.parentOrder.trackingCode,
              recipientPickupToken: isVerifiedRecipient
                ? order.parentOrder.recipientPickupToken
                : null,
            }
          : null,
        returnOrders: order.returnOrders.map((ro) => ({
          ...ro,
          recipientPickupToken: isVerifiedRecipient ? ro.recipientPickupToken : null,
        })),
        proxyOtp: isVerifiedRecipient ? order.proxyOtp : null,
        proxyRecipientName: isVerifiedRecipient ? order.proxyRecipientName : null,
        proxyAuthorizedAt: order.proxyAuthorizedAt,
        proxyUsedAt: order.proxyUsedAt,
        backupAssigned: order.backupAssigned,
        backupCourierName: order.backupCourierName,
        backupAssignedAt: order.backupAssignedAt,
        isZeroCod: order.isZeroCod,
        isInsured: order.isInsured,
        insurancePolicyNo: order.insurancePolicyNo,
        declaredValueVnd: order.declaredValueVnd,
        protectionTier: order.protectionTier,
        payoutStatus: order.payoutStatus,
        claimDeadlineAt: order.claimDeadlineAt,
        buyerConfirmedAt: order.buyerConfirmedAt,
        co2SavedKg: order.co2SavedKg,
        sealCode: order.sealCode,
        sealPhotoUrl: isVerifiedRecipient ? order.sealPhotoUrl : null,
        sealVerifiedAt: order.sealVerifiedAt,
        pickupSlotCode: order.pickupSlotCode,
        dropoffSlotCode: order.dropoffSlotCode,
        recipientName: isVerifiedRecipient ? order.recipientName : "Khách nhận",
        recipientPhoneMasked: !isVerifiedRecipient
          ? "*******"
          : scrubContactForStudent(order.recipientPhoneMasked, privacyScrubbed),
        recipientOtp: !isVerifiedRecipient ? null : privacyScrubbed ? "******" : order.recipientOtp,
        privacyScrubbed,
        privacyScrubbedAt: order.privacyScrubbedAt,
        orderKind: order.orderKind,
        sourceBranchName: order.sourceBranchName,
        destBranchName: order.destBranchName,
        externalDropoffSlot: order.externalDropoffSlot,
        decryptedExternalDropoffCode:
          isVerifiedRecipient && order.status === "DROPPED_OFF_DEST" && order.externalDropoffCode
            ? decryptAccessCode(order.externalDropoffCode)
            : null,
        depositedAt: order.depositedAt,
        matchedAt: order.matchedAt,
        pickedUpAt: order.pickedUpAt,
        droppedOffAt: order.droppedOffAt,
        completedAt: order.completedAt,
        createdAt: order.createdAt,
        currentLat: hideRawStudentGps
          ? order.droppedOffAt || order.completedAt
            ? order.dropoffLocker.lat
            : order.pickupLocker.lat
          : (order.currentLat ?? order.pickupLocker.lat),
        currentLng: hideRawStudentGps
          ? order.droppedOffAt || order.completedAt
            ? order.dropoffLocker.lng
            : order.pickupLocker.lng
          : (order.currentLng ?? order.pickupLocker.lng),
        currentLocationLabel: order.currentLocationLabel,
        lastGpsAt: hideRawStudentGps ? null : order.lastGpsAt,
        gpsAccuracyM: hideRawStudentGps ? null : order.gpsAccuracyM,
        gpsSpeedKmh: hideRawStudentGps ? null : order.gpsSpeedKmh,
        gpsActive: hideRawStudentGps ? false : order.gpsActive,
        locationPings: hideRawStudentGps
          ? []
          : order.locationPings.map((p) => ({
              lat: p.lat,
              lng: p.lng,
              recordedAt: p.recordedAt,
            })),
        estimatedArrivalAt: hideRawStudentGps ? null : order.estimatedArrivalAt,
        depositedAtDestAt: destTime,
        pickupDeadlineAt: effectivePickupDeadline,
        customerPickedUpAt:
          order.customerPickedUpAt ?? (order.status === "COMPLETED" ? order.completedAt : null),
        pickedUpBy:
          order.pickedUpBy ??
          (order.proxyUsedAt ? "PROXY" : order.status === "COMPLETED" ? "RECEIVER" : null),
        reminderCount: order.reminderCount,
        stationRoute,
        trackingEvents: order.trackingEvents.map((e) => ({
          ...e,
          title: isVerifiedRecipient ? e.title : e.title.replace(/\b\d{6}\b/g, "******"),
          description: isVerifiedRecipient
            ? e.description
            : e.description.replace(/\b\d{6}\b/g, "******"),
          lat: hideRawStudentGps ? null : e.lat,
          lng: hideRawStudentGps ? null : e.lng,
          actorName: e.actorRole === "STUDENT" && !isVerifiedRecipient ? "Sinh viên" : e.actorName,
        })),
        pickupLocker: order.pickupLocker,
        dropoffLocker: order.dropoffLocker,
        fallbackLocker,
        merchant: order.merchant,
        student: isVerifiedRecipient ? order.student : null,
        lockerAuditLogs: isVerifiedRecipient ? safeAuditLogs : [],
        checkpoints: isVerifiedRecipient ? order.checkpoints : [],
        incidentReports: isVerifiedRecipient ? order.incidentReports : [],
      },
    });
  } catch (error) {
    console.error("GET /api/track/[token] error:", error);
    return NextResponse.json({ error: "Lỗi tải hành trình vận đơn" }, { status: 500 });
  }
}
