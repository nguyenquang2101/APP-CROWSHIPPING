// In-memory sliding-window Rate Limiter for Smart Locker Kiosk OTP/QR brute-force protection
// Limits max 5 consecutive failed attempts per (lockerCode, clientIP) within 10 minutes.

export const KIOSK_MAX_FAILED_ATTEMPTS = 5;
export const KIOSK_LOCKOUT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

interface FailureBucket {
  failedCount: number;
  windowStartMs: number;
  blockedUntilMs: number | null;
}

const globalForRateLimit = globalThis as unknown as {
  uniwayKioskLimiter?: Map<string, FailureBucket>;
};

const limiterStore =
  globalForRateLimit.uniwayKioskLimiter ?? new Map<string, FailureBucket>();

if (!globalForRateLimit.uniwayKioskLimiter) {
  globalForRateLimit.uniwayKioskLimiter = limiterStore;
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  return "local";
}

function makeKey(lockerCode: string, ip: string): string {
  return `${lockerCode.trim().toUpperCase()}::${ip}`;
}

function pruneIfExpired(key: string, now: number): FailureBucket | undefined {
  const entry = limiterStore.get(key);
  if (!entry) return undefined;
  const expiredBlock = entry.blockedUntilMs !== null && now >= entry.blockedUntilMs;
  const expiredWindow =
    entry.blockedUntilMs === null && now - entry.windowStartMs > KIOSK_LOCKOUT_WINDOW_MS;
  if (expiredBlock || expiredWindow) {
    limiterStore.delete(key);
    return undefined;
  }
  return entry;
}

export function checkKioskRateLimit(lockerCode: string, ip: string): {
  allowed: boolean;
  failedCount: number;
  remainingAttempts: number;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const key = makeKey(lockerCode, ip);
  const entry = pruneIfExpired(key, now);

  if (!entry) {
    return {
      allowed: true,
      failedCount: 0,
      remainingAttempts: KIOSK_MAX_FAILED_ATTEMPTS,
      retryAfterSeconds: 0,
    };
  }

  if (entry.blockedUntilMs !== null && now < entry.blockedUntilMs) {
    return {
      allowed: false,
      failedCount: entry.failedCount,
      remainingAttempts: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.blockedUntilMs - now) / 1000)),
    };
  }

  return {
    allowed: true,
    failedCount: entry.failedCount,
    remainingAttempts: Math.max(0, KIOSK_MAX_FAILED_ATTEMPTS - entry.failedCount),
    retryAfterSeconds: 0,
  };
}

export function recordKioskFailure(lockerCode: string, ip: string): {
  blocked: boolean;
  failedCount: number;
  remainingAttempts: number;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const key = makeKey(lockerCode, ip);
  const existing = pruneIfExpired(key, now);

  const nextCount = (existing?.failedCount ?? 0) + 1;
  const blocked = nextCount >= KIOSK_MAX_FAILED_ATTEMPTS;
  const blockedUntilMs = blocked ? now + KIOSK_LOCKOUT_WINDOW_MS : null;

  limiterStore.set(key, {
    failedCount: nextCount,
    windowStartMs: existing?.windowStartMs ?? now,
    blockedUntilMs,
  });

  return {
    blocked,
    failedCount: nextCount,
    remainingAttempts: Math.max(0, KIOSK_MAX_FAILED_ATTEMPTS - nextCount),
    retryAfterSeconds: blocked ? Math.ceil(KIOSK_LOCKOUT_WINDOW_MS / 1000) : 0,
  };
}

export function resetKioskFailures(lockerCode: string, ip: string): void {
  limiterStore.delete(makeKey(lockerCode, ip));
}

// Generic IP sliding-window rate limiter for unauthenticated uploads & public forms
const UPLOAD_WINDOW_MS = 10 * 60 * 1000;
const globalForUploadLimit = globalThis as unknown as {
  uniwayUploadLimiter?: Map<string, { count: number; windowStartMs: number }>;
};
const uploadLimiterStore =
  globalForUploadLimit.uniwayUploadLimiter ??
  new Map<string, { count: number; windowStartMs: number }>();
if (!globalForUploadLimit.uniwayUploadLimiter) {
  globalForUploadLimit.uniwayUploadLimiter = uploadLimiterStore;
}

export function checkUploadRateLimit(
  bucketKey: string,
  ip: string,
  maxRequests = 8
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const key = `${bucketKey}::${ip}`;
  const entry = uploadLimiterStore.get(key);
  if (!entry || now - entry.windowStartMs > UPLOAD_WINDOW_MS) {
    uploadLimiterStore.set(key, { count: 1, windowStartMs: now });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (entry.count >= maxRequests) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((entry.windowStartMs + UPLOAD_WINDOW_MS - now) / 1000)
    );
    return { allowed: false, retryAfterSeconds };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}
