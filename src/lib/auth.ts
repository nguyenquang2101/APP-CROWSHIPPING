import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export type AppRole = "STUDENT" | "MERCHANT" | "ADMIN" | "PUDO_PARTNER";

const SESSION_COOKIE = "uniway_session";

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("CRITICAL: SESSION_SECRET environment variable is required in production.");
  }
  return "uniway-hanoi-startup-2026-secret";
}

interface SessionPayload {
  userId: string;
  role: string;
  exp: number;
}

function sign(data: string): string {
  return crypto.createHmac("sha256", getSessionSecret()).update(data).digest("base64url");
}

export function createSessionToken(userId: string, role: string): string {
  const payload: SessionPayload = {
    userId,
    role,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = sign(encoded);
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  const expected = sign(encoded);
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.userId || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setSessionCookie(userId: string, role: string) {
  const token = createSessionToken(userId, role);
  cookies().set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  });
}

export function clearSessionCookie() {
  cookies().set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

// Choose the initial sign-in view without sending a private dashboard request for guests.
// API handlers still validate the current user and record ownership independently.
export function sessionMatches(roles: AppRole[]) {
  const session = verifySessionToken(cookies().get(SESSION_COOKIE)?.value);
  return !!session && roles.some((role) => role === session.role);
}

export async function getCurrentUser() {
  const token = cookies().get(SESSION_COOKIE)?.value;
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      phoneMasked: true,
      role: true,
      dob: true,
      universityName: true,
      campusArea: true,
      studentCode: true,
      studentCardUrl: true,
      studentIdVerified: true,
      verificationStatus: true,
      isAvailable: true,
      shopName: true,
      shopAddress: true,
      walletBalance: true,
      escrowBalance: true,
      totalCo2Saved: true,
      completedOrders: true,
      ratingAvg: true,
      isDemoAccount: true,
    },
  });

  if (!user) return null;
  // Cross-verify signed token role matches current DB role
  if (user.role !== payload.role) return null;

  return user;
}

export type AuthenticatedUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/**
 * Server-side RBAC guard for all protected API endpoints.
 * Returns 401 when unauthenticated, 403 when role is not permitted.
 */
export async function requireRole(
  allowedRoles: AppRole[],
): Promise<{ user: AuthenticatedUser; error: null } | { user: null; error: NextResponse }> {
  const user = await getCurrentUser().catch(() => undefined);
  if (user === undefined)
    return {
      user: null,
      error: NextResponse.json(
        { error: "Tạm thời không thể kiểm tra phiên. Hãy thử lại." },
        { status: 503 },
      ),
    };
  if (!user) {
    return {
      user: null,
      error: NextResponse.json(
        { error: "Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn" },
        { status: 401 },
      ),
    };
  }

  if (!allowedRoles.includes(user.role as AppRole)) {
    return {
      user: null,
      error: NextResponse.json(
        {
          error: `Tài khoản vai trò ${user.role} không có quyền truy cập chức năng này.`,
        },
        { status: 403 },
      ),
    };
  }

  return { user, error: null };
}
