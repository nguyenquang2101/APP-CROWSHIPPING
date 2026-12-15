// Asset-Light Carrier-Agnostic Locker & PUDO Aggregator Contract (Client + Server safe types/meta)

export type LockerProviderCode =
  | "VIETTEL_SMARTBOX"
  | "VNPOST_POSTSMART"
  | "SANTAPOCKET"
  | "UNIWAY_PUDO";

export type StationIntegrationMode =
  | "PARTNER_API"
  | "PASSTHROUGH_BYOL"
  | "PUDO_COUNTER";

export type DeliveryServiceTier = "SAVER_BATCH" | "DIRECT_EXPRESS";

export interface NormalizedStation {
  id: string;
  code: string;
  name: string;
  shortName: string;
  provider: LockerProviderCode;
  integrationMode: StationIntegrationMode;
  slotFeeVnd: number;
  providerInstructions: string;
  availableSlots: number;
  totalSlots: number;
  lat: number;
  lng: number;
  address: string;
  district: string;
}

export interface LockerProviderAdapter {
  readonly providerCode: LockerProviderCode;

  getStations(filter?: {
    district?: string;
    lineCode?: string;
  }): Promise<NormalizedStation[]>;

  checkAvailability(
    stationCode: string,
    size: "S" | "M"
  ): Promise<{
    available: boolean;
    availableCount: number;
    estimatedFeeVnd: number;
    mode: StationIntegrationMode;
  }>;

  reserveSlot(params: {
    stationCode: string;
    orderId: string;
    size: "S" | "M";
    holdMinutes: number;
    externalSlotInput?: string;
  }): Promise<{ reservationId: string; slotCode: string; expiresAt: Date }>;

  issueAccessCode(params: {
    reservationId: string;
    orderId: string;
    purpose: "DEPOSIT" | "STUDENT_PICKUP" | "RECIPIENT_PICKUP" | "PROXY_PICKUP";
    externalCodeInput?: string;
  }): Promise<{ accessCode: string; qrPayload: string; expiresAt: Date }>;

  verifyAccessCode(params: {
    stationCode: string;
    codeInput: string;
    purpose: "DEPOSIT" | "STUDENT_PICKUP" | "RECIPIENT_PICKUP" | "PROXY_PICKUP";
  }): Promise<{
    valid: boolean;
    slotCode?: string;
    orderId?: string;
    trackingCode?: string;
  }>;

  handleProviderWebhook(params: {
    headers: Headers;
    rawBody: string;
  }): Promise<{
    verified: boolean;
    eventType: "SLOT_DEPOSITED" | "SLOT_COLLECTED" | "DOOR_FAULT" | "EXPIRED";
    externalOrderRef: string;
    slotCode?: string;
    occurredAt: Date;
  }>;
}

export interface ProviderUiMeta {
  code: LockerProviderCode;
  name: string;
  shortBadge: string;
  badgeClass: string;
  defaultSlotFeeVnd: number;
  defaultInstructions: string;
}

export const PROVIDER_METADATA: Record<LockerProviderCode, ProviderUiMeta> = {
  VIETTEL_SMARTBOX: {
    code: "VIETTEL_SMARTBOX",
    name: "Viettel Post SmartBox",
    shortBadge: "Viettel SmartBox",
    badgeClass: "bg-[#FEF2F2] text-[#B91C1C] border border-red-200",
    defaultSlotFeeVnd: 4000,
    defaultInstructions:
      "1. Chạm mục 'Nhận/Gửi hàng' trên màn hình tủ Viettel SmartBox.\n2. Nhập mã OTP 6 số (hoặc quét QR) để ngăn tủ bật mở rồi đóng kín cửa.",
  },
  VNPOST_POSTSMART: {
    code: "VNPOST_POSTSMART",
    name: "VNPost Post Smart",
    shortBadge: "VNPost Post Smart",
    badgeClass: "bg-[#FFFBEB] text-[#B45309] border border-amber-200",
    defaultSlotFeeVnd: 3500,
    defaultInstructions:
      "1. Chọn 'Lấy bưu gửi' trên màn hình cảm ứng tủ Post Smart (VNPost).\n2. Quét mã QR hoặc nhập mã PIN 6 số để mở ngăn sáng đèn.",
  },
  SANTAPOCKET: {
    code: "SANTAPOCKET",
    name: "SantaPocket",
    shortBadge: "SantaPocket",
    badgeClass: "bg-[#EFF6FF] text-[#1D4ED8] border border-blue-200",
    defaultSlotFeeVnd: 3800,
    defaultInstructions:
      "1. Đứng trước tủ SantaPocket, nhập mã mở ngăn / mã ủy quyền trên màn hình.\n2. Lấy kiện hàng khi ngăn bật mở và nhấn chặt chốt cửa tủ.",
  },
  UNIWAY_PUDO: {
    code: "UNIWAY_PUDO",
    name: "Điểm ký gửi UniWay PUDO",
    shortBadge: "Quầy PUDO",
    badgeClass: "bg-[#ECFDF5] text-[#047857] border border-emerald-200",
    defaultSlotFeeVnd: 2000,
    defaultInstructions:
      "1. Tới quầy Điểm ký gửi đối tác UniWay (quán photo / tạp hóa cổng trường).\n2. Đưa mã QR hoặc đọc mã OTP 6 số cho chủ quầy quét xác nhận bàn giao.",
  },
};

export interface IntegrationModeMeta {
  code: StationIntegrationMode;
  label: string;
  shortLabel: string;
  badgeClass: string;
  description: string;
}

export const INTEGRATION_MODE_METADATA: Record<
  StationIntegrationMode,
  IntegrationModeMeta
> = {
  PARTNER_API: {
    code: "PARTNER_API",
    label: "API Sandbox Connected",
    shortLabel: "Kết nối API tủ",
    badgeClass: "bg-[#ECFDF5] text-[#047857] border border-emerald-200",
    description: "Đồng bộ ngăn trống, cấp mã OTP và nhận thông báo mở tủ tự động qua API.",
  },
  PASSTHROUGH_BYOL: {
    code: "PASSTHROUGH_BYOL",
    label: "Chế độ Thuê chuyển tiếp BYOL",
    shortLabel: "Thuê tủ chuyển tiếp",
    badgeClass: "bg-[#FFFBEB] text-[#B45309] border border-amber-200",
    description:
      "Shop thuê ngăn trên app hãng tủ rồi nhập số ngăn + mã OTP vào UniWay để chuyển tiếp an toàn.",
  },
  PUDO_COUNTER: {
    code: "PUDO_COUNTER",
    label: "Quầy PUDO hoạt động",
    shortLabel: "Quầy ký gửi đối tác",
    badgeClass: "bg-[#EFF6FF] text-[#1D4ED8] border border-blue-200",
    description:
      "Điểm ký gửi có nhân viên quét QR xác nhận nhận giữ & bàn giao, hưởng hoa hồng 2.000đ/lượt.",
  },
};

export function getProviderMeta(provider?: string | null): ProviderUiMeta {
  if (provider && provider in PROVIDER_METADATA) {
    return PROVIDER_METADATA[provider as LockerProviderCode];
  }
  return PROVIDER_METADATA.VIETTEL_SMARTBOX;
}

export function getIntegrationModeMeta(mode?: string | null): IntegrationModeMeta {
  if (mode && mode in INTEGRATION_MODE_METADATA) {
    return INTEGRATION_MODE_METADATA[mode as StationIntegrationMode];
  }
  return INTEGRATION_MODE_METADATA.PARTNER_API;
}

export const SERVICE_TIER_METADATA: Record<
  DeliveryServiceTier,
  {
    code: DeliveryServiceTier;
    label: string;
    shortLabel: string;
    studentBonusVnd: number;
    merchantSurchargeVnd: number;
    description: string;
  }
> = {
  SAVER_BATCH: {
    code: "SAVER_BATCH",
    label: "Tiết kiệm (Ghép tuyến)",
    shortLabel: "Tiết kiệm",
    studentBonusVnd: 0,
    merchantSurchargeVnd: 0,
    description: "Cho phép sinh viên ghép tối đa 3 kiện ≤ 2 kg cùng tuyến để tối ưu cước.",
  },
  DIRECT_EXPRESS: {
    code: "DIRECT_EXPRESS",
    label: "Giao thẳng Không Ghép Đơn",
    shortLabel: "Giao thẳng 1-1",
    studentBonusVnd: 4000,
    merchantSurchargeVnd: 6000,
    description:
      "1 sinh viên chỉ mang duy nhất 1 đơn đi thẳng từ tủ gửi tới tủ nhận, không ghép thêm đơn khác.",
  },
};
