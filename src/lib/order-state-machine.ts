// Canonical Order & Relay Leg State Machine + Server Idempotency Middleware
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export type OrderStatus =
  | "CREATED"
  | "DEPOSITED_ORIGIN"
  | "MATCHED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "REROUTING_FALLBACK"
  | "DROPPED_OFF_DEST"
  | "COMPLETED"
  | "REJECTED_AT_PICKUP"
  | "INCIDENT"
  | "CANCELLED";

export type OrderLegStatus =
  | "WAITING"
  | "OPEN"
  | "MATCHED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "COMPLETED"
  | "CANCELLED";

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  CREATED: ["DEPOSITED_ORIGIN", "CANCELLED"],
  DEPOSITED_ORIGIN: ["MATCHED", "CANCELLED", "INCIDENT"],
  MATCHED: ["PICKED_UP", "DEPOSITED_ORIGIN", "REJECTED_AT_PICKUP", "INCIDENT", "CANCELLED"],
  // STRICT: PICKED_UP cannot jump directly to DROPPED_OFF_DEST (must verify Mốc 2 -> IN_TRANSIT first)
  PICKED_UP: ["IN_TRANSIT", "REJECTED_AT_PICKUP", "REROUTING_FALLBACK", "INCIDENT"],
  // IN_TRANSIT -> DEPOSITED_ORIGIN is allowed strictly for Relay Leg 1 handoff at transfer hub
  IN_TRANSIT: ["DROPPED_OFF_DEST", "REROUTING_FALLBACK", "INCIDENT", "DEPOSITED_ORIGIN"],
  // Student still holds physical custody while rerouting to a fallback locker/PUDO
  REROUTING_FALLBACK: ["DROPPED_OFF_DEST", "INCIDENT"],
  DROPPED_OFF_DEST: ["COMPLETED", "INCIDENT"],
  COMPLETED: ["INCIDENT"],
  REJECTED_AT_PICKUP: ["CANCELLED", "DEPOSITED_ORIGIN", "INCIDENT"],
  INCIDENT: [
    "DEPOSITED_ORIGIN",
    "MATCHED",
    "IN_TRANSIT",
    "DROPPED_OFF_DEST",
    "COMPLETED",
    "CANCELLED",
  ],
  CANCELLED: [],
};

export const LEG_STATUS_TRANSITIONS: Record<OrderLegStatus, readonly OrderLegStatus[]> = {
  WAITING: ["OPEN", "CANCELLED"],
  OPEN: ["MATCHED", "CANCELLED"],
  MATCHED: ["PICKED_UP", "OPEN", "CANCELLED"],
  PICKED_UP: ["IN_TRANSIT", "OPEN"],
  IN_TRANSIT: ["COMPLETED", "OPEN"],
  COMPLETED: [],
  CANCELLED: [],
};

export class StateTransitionError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 409) {
    super(message);
    this.name = "StateTransitionError";
    this.statusCode = statusCode;
  }
}

export function canTransitionOrder(from: string, to: string): boolean {
  const allowed = ORDER_STATUS_TRANSITIONS[from as OrderStatus];
  if (!allowed) return false;
  return allowed.includes(to as OrderStatus);
}

export function assertOrderTransition(from: string, to: string, context?: string): void {
  if (!canTransitionOrder(from, to)) {
    const detail = context ? ` (${context})` : "";
    throw new StateTransitionError(
      `Không thể chuyển trạng thái đơn hàng từ "${from}" sang "${to}"${detail}.`,
      409,
    );
  }
}

export function canTransitionLeg(from: string, to: string): boolean {
  const allowed = LEG_STATUS_TRANSITIONS[from as OrderLegStatus];
  if (!allowed) return false;
  return allowed.includes(to as OrderLegStatus);
}

export function assertLegTransition(from: string, to: string, context?: string): void {
  if (!canTransitionLeg(from, to)) {
    const detail = context ? ` (${context})` : "";
    throw new StateTransitionError(
      `Không thể chuyển trạng thái chặng tiếp sức từ "${from}" sang "${to}"${detail}.`,
      409,
    );
  }
}

/**
 * Validates uploaded checkpoint/evidence photo URL.
 * Rejects placeholder `/demo/` SVGs in production unless explicitly enabled.
 */
export function isValidEvidencePhotoUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (trimmed.length < 6 || trimmed.length > 512) return false;
  if (trimmed.startsWith("/api/uploads/") || trimmed.startsWith("/uploads/")) return true;
  if (trimmed.startsWith("https://")) return true;
  if (trimmed.startsWith("/demo/")) {
    return process.env.NODE_ENV !== "production" || process.env.ALLOW_DEMO_PHOTOS === "true";
  }
  return false;
}

/**
 * Server-side Idempotency wrapper for money-moving and order-creating endpoints.
 * Activates whenever the caller supplies an `Idempotency-Key` HTTP header (8–128 chars).
 * Protects against both sequential retries and simultaneous double-click races.
 */
export async function withIdempotency(
  request: Request,
  userId: string,
  route: string,
  handler: () => Promise<NextResponse>,
): Promise<NextResponse> {
  const rawKey = request.headers.get("idempotency-key")?.trim();
  if (!rawKey) {
    return handler();
  }
  if (rawKey.length < 8 || rawKey.length > 128) {
    return NextResponse.json(
      { error: "Idempotency-Key không hợp lệ (phải dài từ 8 đến 128 ký tự)." },
      { status: 400 },
    );
  }

  const scopedKey = `idem:${userId}:${route}:${rawKey}`;
  const now = new Date();

  const existing = await prisma.idempotencyRecord.findUnique({ where: { key: scopedKey } });
  if (existing) {
    if (existing.expiresAt > now) {
      if (existing.statusCode === 0) {
        return NextResponse.json(
          { error: "Yêu cầu đang được xử lý, vui lòng không bấm lặp lại." },
          { status: 409 },
        );
      }
      return new NextResponse(existing.responseBody, {
        status: existing.statusCode,
        headers: {
          "Content-Type": "application/json",
          "X-Idempotent-Replay": "true",
        },
      });
    }
    await prisma.idempotencyRecord.deleteMany({
      where: { key: scopedKey, expiresAt: { lte: now } },
    });
  }

  try {
    await prisma.idempotencyRecord.create({
      data: {
        key: scopedKey,
        userId,
        route,
        statusCode: 0,
        responseBody: "",
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "P2002") {
      const raceExisting = await prisma.idempotencyRecord.findUnique({
        where: { key: scopedKey },
      });
      if (raceExisting && raceExisting.statusCode > 0) {
        return new NextResponse(raceExisting.responseBody, {
          status: raceExisting.statusCode,
          headers: {
            "Content-Type": "application/json",
            "X-Idempotent-Replay": "true",
          },
        });
      }
      return NextResponse.json(
        { error: "Yêu cầu trùng lặp đang được xử lý, vui lòng chờ giây lát." },
        { status: 409 },
      );
    }
    throw err;
  }

  try {
    const response = await handler();
    const status = response.status;
    const bodyText = await response.clone().text();

    if (status >= 500) {
      await prisma.idempotencyRecord.delete({ where: { key: scopedKey } }).catch(() => {});
    } else {
      await prisma.idempotencyRecord.update({
        where: { key: scopedKey },
        data: { statusCode: status, responseBody: bodyText },
      });
    }

    return response;
  } catch (err) {
    await prisma.idempotencyRecord.delete({ where: { key: scopedKey } }).catch(() => {});
    throw err;
  }
}
