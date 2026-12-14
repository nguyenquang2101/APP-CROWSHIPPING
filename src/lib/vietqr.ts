export interface VietQrConfig {
  bankCode: string;
  bankDisplayName: string;
  accountNo: string;
  accountName: string;
}

const BANK_DISPLAY_MAP: Record<string, string> = {
  MB: "MB Bank (Ngân hàng Quân đội)",
  MBBANK: "MB Bank (Ngân hàng Quân đội)",
  VCB: "Vietcombank",
  TCB: "Techcombank",
  ACB: "ACB (Á Châu)",
  BIDV: "BIDV",
  VPB: "VPBank",
  TPB: "TPBank",
  ICB: "VietinBank",
  VIB: "VIB",
  MSB: "MSB",
  OCB: "OCB",
  SHB: "SHB",
  SACOMBANK: "Sacombank",
};

export function getVietQrConfig(): VietQrConfig {
  const bankCode = (process.env.VIETQR_BANK_CODE || "MB").trim().toUpperCase();
  const accountNo = (process.env.VIETQR_ACCOUNT_NO || "0369998888").trim();
  const accountName = (
    process.env.VIETQR_ACCOUNT_NAME || "CONG TY TNHH UNIWAY HA NOI"
  ).trim();
  const bankDisplayName = BANK_DISPLAY_MAP[bankCode] || bankCode;

  return {
    bankCode,
    bankDisplayName,
    accountNo,
    accountName,
  };
}

/**
 * Generates a standard dynamic VietQR image URL using vietqr.app format:
 * https://vietqr.app/img?acc={SO_TK}&bank={NGAN_HANG}&amount={TIEN}&des={NOI_DUNG}&template=compact
 */
export function buildVietQrUrl(params: {
  amountVnd: number;
  paymentCode: string;
  config?: VietQrConfig;
}): string {
  const cfg = params.config ?? getVietQrConfig();
  const qs = new URLSearchParams({
    acc: cfg.accountNo,
    bank: cfg.bankCode,
    amount: String(Math.floor(params.amountVnd)),
    des: params.paymentCode,
    template: "compact",
  });
  return `https://vietqr.app/img?${qs.toString()}`;
}

export function getSepayWebhookSecret(): string {
  const configured = process.env.SEPAY_WEBHOOK_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("CRITICAL: SEPAY_WEBHOOK_SECRET environment variable is required in production.");
  }
  return "uniway-sepay-local-dev-secret-2026";
}

/**
 * Server-side SePay local sandbox gate.
 * NEVER trusts client-exposed NEXT_PUBLIC_* env vars in production.
 */
export function isLocalSepaySandboxEnabled(): boolean {
  if (process.env.NODE_ENV !== "production") {
    return true;
  }
  return process.env.ENABLE_LOCAL_SEPAY_SANDBOX === "true";
}
