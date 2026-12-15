import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { decryptAccessCode } from "./vault";
import {
  PROVIDER_METADATA,
  type LockerProviderAdapter,
  type NormalizedStation,
  type StationIntegrationMode,
} from "./types";

/**
 * SantaPocket Smart Locker Adapter (Residential & Metro 2A / Bách-Kinh-Xây hubs)
 */
export class SantaPocketAdapter implements LockerProviderAdapter {
  readonly providerCode = "SANTAPOCKET" as const;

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
        r.providerInstructions || PROVIDER_METADATA.SANTAPOCKET.defaultInstructions,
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
        estimatedFeeVnd: PROVIDER_METADATA.SANTAPOCKET.defaultSlotFeeVnd,
        mode: "PASSTHROUGH_BYOL" as StationIntegrationMode,
      };
    }
    const count = size === "S" ? locker.smallSlotsAvail : locker.mediumSlotsAvail;
    return {
      available: count > 0 || locker.integrationMode === "PASSTHROUGH_BYOL",
      availableCount: count > 0 ? count : locker.availableSlots,
      estimatedFeeVnd: locker.slotFeeVnd || PROVIDER_METADATA.SANTAPOCKET.defaultSlotFeeVnd,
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
    const expiresAt = new Date(Date.now() + params.holdMinutes * 60 * 1000);
    const slotCode = (params.externalSlotInput || "SP01").trim().toUpperCase();
    return {
      reservationId: `SANTA-${params.orderId.slice(-6)}`,
      slotCode,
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
    const code = params.externalCodeInput?.trim() || String(crypto.randomInt(100000, 1000000));
    return {
      accessCode: code,
      qrPayload: `SANTAPOCKET:${code}`,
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
        o.recipientOtp === clean ||
        (decPickup && decPickup.toUpperCase() === upper) ||
        (decDropoff && decDropoff.toUpperCase() === upper)
      ) {
        return {
          valid: true,
          slotCode: o.externalPickupSlot || o.pickupSlotCode || o.dropoffSlotCode || "S01",
          orderId: o.id,
          trackingCode: o.trackingCode,
        };
      }
    }
    return { valid: false };
  }

  async handleProviderWebhook(params: { headers: Headers; rawBody: string }) {
    const secret = process.env.SANTAPOCKET_WEBHOOK_SECRET?.trim() || "";
    const provided = params.headers.get("x-santapocket-secret")?.trim() || "";
    const verified = secret
      ? Boolean(
          provided &&
            crypto.timingSafeEqual(
              crypto.createHash("sha256").update(provided).digest(),
              crypto.createHash("sha256").update(secret).digest(),
            ),
        )
      : process.env.NODE_ENV !== "production";
    const body = JSON.parse(params.rawBody) as {
      type?: string;
      referenceId?: string;
      pocketNumber?: string;
      occurredAt?: string;
    };
    const eventType: "SLOT_DEPOSITED" | "SLOT_COLLECTED" | "DOOR_FAULT" | "EXPIRED" =
      body.type === "SLOT_COLLECTED" ||
      body.type === "DOOR_FAULT" ||
      body.type === "EXPIRED"
        ? body.type
        : "SLOT_DEPOSITED";

    return {
      verified,
      eventType,
      externalOrderRef: body.referenceId || "",
      slotCode: body.pocketNumber,
      occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date(),
    };
  }
}
