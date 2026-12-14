import type { MapLocker } from "@/components/map/HanoiTransitMap";

export interface MerchantUser {
  id: string;
  email: string;
  fullName: string;
  phoneMasked: string;
  role: string;
  shopName?: string | null;
  shopAddress?: string | null;
  walletBalance: number;
  escrowBalance: number;
}

export interface MerchantOrderItem {
  id: string;
  trackingCode: string;
  pickupLockerId: string;
  dropoffLockerId: string;
  pickupSlotCode?: string | null;
  dropoffSlotCode?: string | null;
  isRelay?: boolean;
  transferLocker?: MapLocker | null;
  transferSlotCode?: string | null;
  isReturn?: boolean;
  returnReason?: string | null;
  proxyOtp?: string | null;
  proxyRecipientName?: string | null;
  proxyAuthorizedAt?: string | null;
  proxyUsedAt?: string | null;
  backupAssigned?: boolean;
  backupCourierName?: string | null;
  backupAssignedAt?: string | null;
  legs?: {
    id: string;
    legNumber: number;
    status: string;
    rewardVnd: number;
    recommendedLine: string;
    pickupSlotCode?: string | null;
    dropoffSlotCode?: string | null;
    originLocker: { code: string; shortName: string; name?: string };
    destLocker: { code: string; shortName: string; name?: string };
    student?: { fullName: string; universityName?: string | null } | null;
  }[];
  lockerAuditLogs?: {
    id: string;
    slotCode: string;
    actorRole: string;
    action: string;
    note: string;
    createdAt: string;
    locker?: { code: string; shortName: string };
    actor?: { fullName: string; role: string } | null;
  }[];
  transitMode: string;
  recommendedLine: string;
  stationCount: number;
  itemTitle: string;
  itemCategory: string;
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  sizeCm: string;
  declaredValueVnd: number;
  protectionTier?: string;
  protectionFeeVnd?: number;
  invoiceProofUrl?: string | null;
  payoutStatus?: string;
  checkpoints?: {
    id: string;
    stage: string;
    actorRole: string;
    photoUrl: string;
    conditionStatus: string;
    note?: string | null;
    capturedAt: string;
  }[];
  merchantFeeVnd: number;
  motorbikeCompareVnd: number;
  rewardVnd: number;
  lockerFeeVnd?: number;
  platformFeeVnd?: number;
  orderKind?: string;
  sourceBranchName?: string | null;
  destBranchName?: string | null;
  privacyScrubbedAt?: string | null;
  serviceTier?: string;
  batchGroupId?: string | null;
  externalPickupSlot?: string | null;
  externalDropoffSlot?: string | null;
  hasExternalPickupCode?: boolean;
  isZeroCod: boolean;
  isInsured: boolean;
  insurancePolicyNo: string;
  peakLevel: string;
  co2SavedKg: number;
  sealCode: string;
  sealPhotoUrl?: string | null;
  sealVerifiedAt?: string | null;
  qrPickupCode: string;
  otpPickup: string;
  qrDropoffCode: string;
  otpDropoff: string;
  recipientName: string;
  recipientPhoneMasked: string;
  recipientOtp: string;
  recipientPickupToken: string;
  status: string;
  depositedAt?: string | null;
  matchedAt?: string | null;
  pickedUpAt?: string | null;
  droppedOffAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  pickupLocker: MapLocker;
  dropoffLocker: MapLocker;
  student?: {
    id: string;
    fullName: string;
    phoneMasked: string;
    universityName?: string | null;
    ratingAvg: number;
  } | null;
  incidentReports?: {
    id: string;
    type: string;
    status: string;
    sealIntact: boolean;
    description: string;
    resolutionNote?: string | null;
  }[];
}

export interface MerchantIncidentItem {
  id: string;
  orderId: string;
  type: string;
  description: string;
  sealIntact: boolean;
  insuranceCovered: boolean;
  compensationVnd: number;
  compensationAmountVnd?: number;
  faultParty?: string | null;
  damagePercent?: number;
  status: string;
  resolutionNote?: string | null;
  resolutionSummary?: string | null;
  reporterName?: string | null;
  createdAt: string;
  order: {
    id: string;
    trackingCode: string;
    itemTitle: string;
    declaredValueVnd: number;
    insurancePolicyNo: string;
    status: string;
  };
  reporter?: {
    fullName: string;
    role: string;
  } | null;
}

export interface MerchantTxItem {
  id: string;
  type: string;
  status?: string;
  amountVnd: number;
  description: string;
  createdAt: string;
}

export interface MerchantPaymentOrderItem {
  id: string;
  paymentCode: string;
  amountVnd: number;
  status: "PENDING" | "PAID" | "EXPIRED" | string;
  externalTxId?: string | null;
  gateway?: string | null;
  paidAt?: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface MerchantBankConfig {
  bankCode: string;
  bankDisplayName: string;
  accountNo: string;
  accountName: string;
}

export interface MerchantDashboardData {
  user: MerchantUser;
  orders: MerchantOrderItem[];
  transactions: MerchantTxItem[];
  incidents: MerchantIncidentItem[];
  paymentOrders?: MerchantPaymentOrderItem[];
  bankConfig?: MerchantBankConfig;
  sandboxEnabled?: boolean;
  summary: {
    totalOrders: number;
    awaitingDeposit: number;
    inProgress: number;
    readyForRecipient: number;
    completed: number;
    incidentCount: number;
    totalSavedVsMotorbike: number;
    avgSavingsPercent: number;
    totalCo2Saved: number;
  };
}
