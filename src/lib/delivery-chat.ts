export const activeChatStatuses = ["MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"];

export const fromRecipient = "DELIVERY_CHAT_IN";
export const fromStudent = "DELIVERY_CHAT_OUT";

export function deliveryMessageError(text: string) {
  if (!text.trim() || text.length > 500) return "Nhập từ 1 đến 500 ký tự.";
  if (
    /(?:\d[.\s()-]*){6,}|@|https?:\/\/|www\.|\b(?:OTP|QR)\s*[:=-]?\s*\d/i.test(
      text.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, ""),
    )
  )
    return "Hãy bỏ mã mở tủ, số điện thoại, email và liên kết trước khi gửi.";
  return null;
}
