import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { decryptAccessCode, encryptAccessCode } from "./vault";
import {
  PROVIDER_METADATA,
  type LockerProviderAdapter,
  type NormalizedStation,
  type StationIntegrationMode,
} from "./types";

function verifyHmac(rawBody: string, signatureHeader: string | null, secret: string): boolean {
  if (!signatureHeader) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const clean = signatureHeader.replace(/^sha256=/i, "").trim();
  const a = Buffer.from(clean);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Viettel Post SmartBox Adapter
 * Supports both PARTNER_API (Sandbox / B2B API + HMAC Webhook) and PASSTHROUGH_BYOL.
 */
export class ViettelSmartBoxAdapter implements LockerProviderAdapter {
  readonly providerCode = "VIETTEL_SMARTBOX" as const;

  async getStations(filter?: { district?: string; lineCode?: string }): Promise<NormalizedStation[]> {
    const rows = await prisma.smartLocker.findMany({
      where: {
        provider: this.providerCode,
        status: "ACTIVE",
        ...(filter?.district ? { district: filter.district } : {}),
        ...(filter?.lineCode ? { lineCode: filter.lineCode } : {}),
      },
      orderBy: [{ stationOrder: "asc" }, { code: "asc" }],
    });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      shortName: r.shortName,
      provider: this.providerCode,
      integrationMode: r.integrationMode as StationIntegrationMode,
      slotFeeVnd: r.slotFeeVnd,
      providerInstructions:
        r.providerInstructions || PROVIDER_METADATA.VIETTEL_SMARTBOX.defaultInstructions,
      availableSlots: r.availableSlots,
      totalSlots: r.totalSlots,
      lat: r.lat,
      lng: r.lng,
      address: r.address,
      district: r.district,
    }));
  }

  async checkAvailability(stationCode: string, size: "S" | "M") {
    const locker = await prisma.smartLocker.findUnique({ where: { code: stationCode } });
    if (!locker || locker.status !== "ACTIVE") {
      return {
        available: false,
        availableCount: 0,
        estimatedFeeVnd: PROVIDER_METADATA.VIETTEL_SMARTBOX.defaultSlotFeeVnd,
        mode: "PARTNER_API" as StationIntegrationMode,
      };
    }
    const count = size === "S" ? locker.smallSlotsAvail : locker.mediumSlotsAvail;
    const availableCount = count > 0 ? count : locker.availableSlots;
    return {
      available: availableCount > 0 || locker.integrationMode === "PASSTHROUGH_BYOL",
      availableCount,
      estimatedFeeVnd: locker.slotFeeVnd || PROVIDER_METADATA.VIETTEL_SMARTBOX.defaultSlotFeeVnd,
      mode: locker.integrationMode as StationIntegrationMode,
    };
  }

  async reserveSlot(params: {
    stationCode: string;
    orderId: string;
    size: "S" | "M";
    holdMinutes: number;
    externalSlotInput?: string;
  }) {
    const locker = await prisma.smartLocker.findUnique({ where: { code: params.stationCode } });
    if (!locker) throw new Error(`Không tìm thấy tủ Viettel SmartBox ${params.stationCode}`);

    const expiresAt = new Date(Date.now() + params.holdMinutes * 60 * 1000);
    if (locker.integrationMode === "PASSTHROUGH_BYOL") {
      const slotCode = (params.externalSlotInput || "VB01").trim().toUpperCase();
      return {
        reservationId: `VTL-BYOL-${params.orderId.slice(-6)}`,
        slotCode,
        expiresAt,
      };
    }

    const freeSlot =
      (await prisma.lockerSlot.findFirst({
        where: { lockerId: locker.id, size: params.size, status: "AVAILABLE" },
        orderBy: { slotCode: "asc" },
      })) ??
      (await prisma.lockerSlot.findFirst({
        where: { lockerId: locker.id, status: "AVAILABLE" },
        orderBy: { slotCode: "asc" },
      }));

    if (!freeSlot) {
      throw new Error(`Tủ Viettel SmartBox ${locker.shortName} tạm hết ngăn trống.`);
    }

    return {
      reservationId: `VTL-API-${freeSlot.id.slice(-6)}`,
      slotCode: freeSlot.slotCode,
      expiresAt,
    };
  }

  async issueAccessCode(params: {
    reservationId: string;
    orderId: string;
    purpose: "DEPOSIT" | "STUDENT_PICKUP" | "RECIPIENT_PICKUP" | "PROXY_PICKUP";
    externalCodeInput?: string;
  }) {
    const expiresAt = new Date(Date.now() + 48 * 3600 * 1000);
    if (params.externalCodeInput && params.externalCodeInput.trim()) {
      const clean = params.externalCodeInput.trim();
      // Vault encrypted string can be stored safely by callers; return normalized value
      return {
        accessCode: clean,
        qrPayload: `VTL-BYOL:${clean}`,
        expiresAt,
      };
    }
    const otp = String(crypto.randomInt(100000, 1000000));
    return {
      accessCode: otp,
      qrPayload: `VTL-${params.purpose}-${otp}`,
      expiresAt,
    };
  }

  async verifyAccessCode(params: {
    stationCode: string;
    codeInput: string;
    purpose: "DEPOSIT" | "STUDENT_PICKUP" | "RECIPIENT_PICKUP" | "PROXY_PICKUP";
  }) {
    const locker = await prisma.smartLocker.findUnique({ where: { code: params.stationCode } });
    if (!locker) return { valid: false };
    const clean = params.codeInput.trim();
    const upper = clean.toUpperCase();

    const orders = await prisma.order.findMany({
      where: {
        OR: [{ pickupLockerId: locker.id }, { dropoffLockerId: locker.id }],
        status: { notIn: ["CANCELLED", "COMPLETED"] },
      },
      take: 40,
    });

    for (const o of orders) {
      const decPickup = decryptAccessCode(o.externalPickupCode);
      const decDropoff = decryptAccessCode(o.externalDropoffCode);
      if (
        o.otpPickup === clean ||
        o.qrPickupCode === upper ||
        o.otpDropoff === clean ||
        o.qrDropoffCode === upper ||
        o.recipientOtp === clean ||
        o.proxyOtp === clean ||
        (decPickup && decPickup.toUpperCase() === upper) ||
        (decDropoff && decDropoff.toUpperCase() === upper)
      ) {
        return {
          valid: true,
          slotCode:
            o.externalPickupSlot ||
            o.pickupSlotCode ||
            o.externalDropoffSlot ||
            o.dropoffSlotCode ||
            "M01",
          orderId: o.id,
          trackingCode: o.trackingCode,
        };
      }
    }
    return { valid: false };
  }

  async handleProviderWebhook(params: { headers: Headers; rawBody: string }) {
    const secret = process.env.VIETTEL_SMARTBOX_WEBHOOK_SECRET?.trim() || "";
    const sig = params.headers.get("x-viettel-signature");
    // Fail closed in production when webhook secret is not configured
    const verified = secret
      ? verifyHmac(params.rawBody, sig, secret)
      : process.env.NODE_ENV !== "production";
    const body = JSON.parse(params.rawBody) as {
      eventType?: string;
      orderRef?: string;
      slotCode?: string;
      timestamp?: string;
    };
    const eventType: "SLOT_DEPOSITED" | "SLOT_COLLECTED" | "DOOR_FAULT" | "EXPIRED" =
      body.eventType === "SLOT_COLLECTED" ||
      body.eventType === "DOOR_FAULT" ||
      body.eventType === "EXPIRED"
        ? body.eventType
        : "SLOT_DEPOSITED";

    return {
      verified,
      eventType,
      externalOrderRef: body.orderRef || "",
      slotCode: body.slotCode,
      occurredAt: body.timestamp ? new Date(body.timestamp) : new Date(),
    };
  }
}

export { encryptAccessCode, decryptAccessCode };
