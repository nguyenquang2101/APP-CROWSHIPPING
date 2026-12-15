// Keep the active student's own handoff credentials only for the current leg.
export function studentOrder<T extends object>(order: T, active = false) {
  const hidden = new Set([
    "recipientOtp",
    "recipientPickupToken",
    // The masked phone still contains the digits used for recipient verification.
    "recipientPhone",
    "recipientPhoneMasked",
    "recipientPhoneLast4",
    "proxyOtp",
    "externalPickupCode",
    "externalDropoffCode",
    "invoiceProofUrl",
    "proxyRecipientName",
    "legs",
  ]);
  if (!active)
    for (const key of ["otpPickup", "qrPickupCode", "otpDropoff", "qrDropoffCode"]) hidden.add(key);
  return Object.fromEntries(Object.entries(order).filter(([key]) => !hidden.has(key)));
}
