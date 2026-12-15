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
 * Vietnam Post — Post Smart (ĐHQGHN / Xuân Thủy / Cầu Giấy / Đống Đa) Adapter
 * Supports PASSTHROUGH_BYOL immediately and B2B PARTNER_API upgrade seamlessly.
 */
export class VnPostSmartAdapter implements LockerProviderAdapter {
  readonly providerCode = "VNPOST_POSTSMART" as const;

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
        r.providerInstructions || PROVIDER_METADATA.VNPOST_POSTSMART.defaultInstructions,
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
        estimatedFeeVnd: PROVIDER_METADATA.VNPOST_POSTSMART.defaultSlotFeeVnd,
        mode: "PASSTHROUGH_BYOL" as StationIntegrationMode,
      };
    }
    const count = size === "S" ? locker.smallSlotsAvail : locker.mediumSlotsAvail;
    return {
      available: count > 0 || locker.integrationMode === "PASSTHROUGH_BYOL",
      availableCount: count > 0 ? count : locker.availableSlots,
      estimatedFeeVnd: locker.slotFeeVnd || PROVIDER_METADATA.VNPOST_POSTSMART.defaultSlotFeeVnd,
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
    const slotCode = (params.externalSlotInput || "PS01").trim().toUpperCase();
    return {
      reservationId: `VNP-${params.orderId.slice(-6)}`,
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
      qrPayload: `VNPOST:${code}`,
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
    const expectedKey = process.env.VNPOST_WEBHOOK_APIKEY?.trim() || "";
    const providedKey = params.headers.get("x-vnpost-apikey")?.trim() || "";
    const verified = expectedKey
      ? Boolean(
          providedKey &&
            crypto.timingSafeEqual(
              crypto.createHash("sha256").update(providedKey).digest(),
              crypto.createHash("sha256").update(expectedKey).digest(),
            ),
        )
      : process.env.NODE_ENV !== "production";
    const body = JSON.parse(params.rawBody) as {
      event?: string;
      trackingRef?: string;
      slot?: string;
      at?: string;
    };
    const eventType: "SLOT_DEPOSITED" | "SLOT_COLLECTED" | "DOOR_FAULT" | "EXPIRED" =
      body.event === "SLOT_COLLECTED" ||
      body.event === "DOOR_FAULT" ||
      body.event === "EXPIRED"
        ? body.event
        : "SLOT_DEPOSITED";

    return {
      verified,
      eventType,
      externalOrderRef: body.trackingRef || "",
      slotCode: body.slot,
      occurredAt: body.at ? new Date(body.at) : new Date(),
    };
  }
}
