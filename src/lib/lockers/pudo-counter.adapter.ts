import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import {
  PROVIDER_METADATA,
  type LockerProviderAdapter,
  type NormalizedStation,
  type StationIntegrationMode,
} from "./types";

/**
 * UniWay PUDO Partner Counter Adapter (Campus photocopy shops, cafés & convenience stores)
 * Zero electronic hardware required — counter staff scans QR/OTP on /pudo and earns 2,000đ/handover.
 */
export class PudoCounterAdapter implements LockerProviderAdapter {
  readonly providerCode = "UNIWAY_PUDO" as const;

  async getStations(filter?: { district?: string; lineCode?: string }): Promise<NormalizedStation[]> {
    const rows = await prisma.smartLocker.findMany({
      where: {
        provider: this.providerCode,
        status: "ACTIVE",
        ...(filter?.district ? { district: filter.district } : {}),
        ...(filter?.lineCode ? { lineCode: filter.lineCode } : {}),
      },
      orderBy: [{ code: "asc" }],
    });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      shortName: r.shortName,
      provider: this.providerCode,
      integrationMode: "PUDO_COUNTER",
      slotFeeVnd: r.slotFeeVnd || PROVIDER_METADATA.UNIWAY_PUDO.defaultSlotFeeVnd,
      providerInstructions:
        r.providerInstructions || PROVIDER_METADATA.UNIWAY_PUDO.defaultInstructions,
      availableSlots: r.availableSlots,
      totalSlots: r.totalSlots,
      lat: r.lat,
      lng: r.lng,
      address: r.address,
      district: r.district,
    }));
  }

  async checkAvailability(stationCode: string) {
    const locker = await prisma.smartLocker.findUnique({ where: { code: stationCode } });
    if (!locker || locker.status !== "ACTIVE") {
      return {
        available: false,
        availableCount: 0,
        estimatedFeeVnd: PROVIDER_METADATA.UNIWAY_PUDO.defaultSlotFeeVnd,
        mode: "PUDO_COUNTER" as StationIntegrationMode,
      };
    }
    return {
      available: locker.availableSlots > 0,
      availableCount: locker.availableSlots,
      estimatedFeeVnd: locker.slotFeeVnd || PROVIDER_METADATA.UNIWAY_PUDO.defaultSlotFeeVnd,
      mode: "PUDO_COUNTER" as StationIntegrationMode,
    };
  }

  async reserveSlot(params: {
    stationCode: string;
    orderId: string;
    size: "S" | "M";
    holdMinutes: number;
  }) {
    const expiresAt = new Date(Date.now() + params.holdMinutes * 60 * 1000);
    return {
      reservationId: `PUDO-${params.orderId.slice(-6)}`,
      slotCode: `QUAY-${String(crypto.randomInt(1, 20)).padStart(2, "0")}`,
      expiresAt,
    };
  }

  async issueAccessCode(params: {
    reservationId: string;
    orderId: string;
    purpose: "DEPOSIT" | "STUDENT_PICKUP" | "RECIPIENT_PICKUP" | "PROXY_PICKUP";
  }) {
    const expiresAt = new Date(Date.now() + 48 * 3600 * 1000);
    const otp = String(crypto.randomInt(100000, 1000000));
    return {
      accessCode: otp,
      qrPayload: `PUDO-${params.purpose}-${otp}`,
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
    if (!clean) return { valid: false };

    const stationMatch = {
      OR: [
        { pickupLockerId: locker.id },
        { dropoffLockerId: locker.id },
        { transferLockerId: locker.id },
        { fallbackLockerId: locker.id },
      ],
    };

    // Enforce purpose-specific secret credentials:
    // Buyer pickup MUST present secret recipientOtp or unused proxyOtp — NEVER public trackingCode/sealCode printed on the box.
    let codeMatch: Record<string, unknown>;
    if (params.purpose === "RECIPIENT_PICKUP" || params.purpose === "PROXY_PICKUP") {
      codeMatch = {
        OR: [
          { recipientOtp: clean },
          { AND: [{ proxyOtp: clean }, { proxyUsedAt: null }] },
        ],
      };
    } else if (params.purpose === "STUDENT_PICKUP") {
      codeMatch = {
        OR: [
          { qrPickupCode: upper },
          { otpPickup: clean },
          {
            legs: {
              some: {
                originLockerId: locker.id,
                OR: [{ qrPickupCode: upper }, { otpPickup: clean }],
              },
            },
          },
        ],
      };
    } else {
      // DEPOSIT (Merchant origin deposit OR Student dropoff at Transfer Hub / Dest / Fallback PUDO)
      codeMatch = {
        OR: [
          { trackingCode: upper },
          { sealCode: upper },
          { qrDropoffCode: upper },
          { otpDropoff: clean },
          {
            legs: {
              some: {
                destLockerId: locker.id,
                OR: [{ qrDropoffCode: upper }, { otpDropoff: clean }],
              },
            },
          },
        ],
      };
    }

    const order = await prisma.order.findFirst({
      where: {
        AND: [stationMatch, codeMatch],
      },
      select: {
        id: true,
        trackingCode: true,
        pickupLockerId: true,
        pickupSlotCode: true,
        dropoffSlotCode: true,
      },
    });

    if (!order) return { valid: false };
    return {
      valid: true,
      slotCode:
        order.pickupLockerId === locker.id
          ? order.pickupSlotCode || "QUAY-01"
          : order.dropoffSlotCode || "QUAY-01",
      orderId: order.id,
      trackingCode: order.trackingCode,
    };
  }

  async handleProviderWebhook() {
    // PUDO counters report synchronously via /api/pudo/handover rather than external webhooks
    return {
      verified: true,
      eventType: "SLOT_DEPOSITED" as const,
      externalOrderRef: "",
      occurredAt: new Date(),
    };
  }
}
