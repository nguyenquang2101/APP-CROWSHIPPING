import crypto from "crypto";

// Server-side AES-256-GCM Vault for PASSTHROUGH_BYOL third-party OTP/QR codes.
// Ensures external locker PINs are never stored or exposed in plaintext across public APIs.

const PREFIX = "enc:v1:";

function getVaultKey(): Buffer {
  const configured = (
    process.env.LOCKER_VAULT_SECRET ||
    process.env.SESSION_SECRET ||
    ""
  ).trim();
  if (configured) {
    return crypto.createHash("sha256").update(configured).digest();
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "CRITICAL: LOCKER_VAULT_SECRET (or SESSION_SECRET) environment variable is required in production."
    );
  }
  return crypto.createHash("sha256").update("uniway-hanoi-byol-vault-2026-key").digest();
}

export function encryptAccessCode(plain: string | null | undefined): string | null {
  if (!plain || !plain.trim()) return null;
  const cleaned = plain.trim();
  if (cleaned.startsWith(PREFIX)) return cleaned;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getVaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(cleaned, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptAccessCode(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (!stored.startsWith(PREFIX)) return stored;
  try {
    const rest = stored.slice(PREFIX.length);
    const [ivB64, tagB64, encB64] = rest.split(".");
    if (!ivB64 || !tagB64 || !encB64) return null;
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const encrypted = Buffer.from(encB64, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getVaultKey(), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    return plain;
  } catch {
    return null;
  }
}
