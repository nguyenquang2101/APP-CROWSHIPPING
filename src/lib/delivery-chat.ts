export const activeChatStatuses = ["MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"];

export const fromRecipient = "DELIVERY_CHAT_IN";
export const fromStudent = "DELIVERY_CHAT_OUT";

export function deliveryMessageError(text: string) {
  if (!text.trim() || text.length > 500) return "Nhập từ 1 đến 500 ký tự.";
  const normalized = text.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "");
  if (/(?:\d[.\s()-]*){6,}|@|https?:\/\/|www\.|\b(?:OTP|QR)\s*[:=-]?\s*\d/i.test(normalized))
    return "Hãy bỏ mã mở tủ, số điện thoại, email và liên kết trước khi gửi.";
  return null;
}

/**
 * Validates internal order chat messages (Merchant <-> Student <-> Admin).
 * Blocks contact leakage, OTP sharing, and off-platform COD / cash-advance solicitation
 * between Merchant and Student while allowing Admin coordinators to post operational support notes.
 */
export function internalOrderMessageError(text: string, senderRole?: string): string | null {
  if (!text.trim() || text.length > 500) return "Nhập từ 1 đến 500 ký tự.";
  if (senderRole === "ADMIN") return null;

  const normalized = text.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "");
  if (/(?:\d[.\s()-]*){6,}|@|https?:\/\/|www\.|\b(?:OTP|QR)\s*[:=-]?\s*\d/i.test(normalized)) {
    return "Vì an toàn & bảo mật dữ liệu cá nhân, không gửi SĐT, mã mở tủ 6 số, email hoặc liên kết ngoài trong hộp thoại.";
  }
  if (
    /\b(?:thu\s*hộ|ứng\s*tiền|ứng\s*trước|tiền\s*mặt|chuyển\s*khoản\s*riêng|giao\s*ngoài\s*app|zalo)\b/i.test(
      normalized
    )
  ) {
    return "UniWay bảo vệ sinh viên 100% không thu hộ (0đ COD) và không giao dịch ngoài ứng dụng.";
  }
  return null;
}
