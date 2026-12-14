import type { MapLocker } from "@/components/map/HanoiTransitMap";

export interface AdminLockerSlot {
  id: string;
  lockerId: string;
  slotCode: string;
  size: string;
  status: string;
  currentOrderId: string | null;
  orderTrackingCode: string | null;
  lastOpenedAt: string | null;
}

export interface AdminLocker extends MapLocker {
  slots: AdminLockerSlot[];
}

export interface AdminOverdueOrder {
  id: string;
  trackingCode: string;
  itemTitle: string;
  status: string;
  lockerCode: string;
  lockerName: string;
  slotCode: string | null;
  hoursStored: number;
}

export interface AdminAuditLog {
  id: string;
  slotCode: string;
  actorRole: string;
  action: string;
  note: string;
  createdAt: string;
  locker: { code: string; shortName: string; name: string };
  actor: { fullName: string; role: string } | null;
  order: { trackingCode: string } | null;
}

export interface AdminStudentItem {
  id: string;
  email: string;
  fullName: string;
  phoneMasked: string;
  dob: string | null;
  age: number | null;
  universityName: string | null;
  campusArea: string | null;
  studentCode: string | null;
  studentCardUrl: string | null;
  studentIdVerified: boolean;
  verificationStatus: string;
  isAvailable: boolean;
  walletBalance: number;
  totalCo2Saved: number;
  completedOrders: number;
  ratingAvg: number;
  createdAt: string;
}

export interface AdminWithdrawalItem {
  id: string;
  userId: string;
  status: string;
  bankInfo: string | null;
  amountVnd: number;
  description: string;
  createdAt: string;
  user: {
    id: string;
    fullName: string;
    email: string;
    phoneMasked: string;
    universityName: string | null;
    walletBalance: number;
  };
}

export interface AdminIncidentCheckpoint {
  id: string;
  stage: string;
  actorRole: string;
  photoUrl: string;
  conditionStatus: string;
  note: string | null;
  capturedAt: string;
}

export interface AdminIncidentItem {
  id: string;
  orderId: string;
  type: string;
  description: string;
  sealIntact: boolean;
  insuranceCovered: boolean;
  faultParty?: string | null;
  damagePercent: number;
  compensationVnd: number;
  compensationAmountVnd?: number;
  studentDeductionVnd?: number;
  status: string;
  resolutionNote: string | null;
  resolutionSummary?: string | null;
  resolvedAt?: string | null;
  reporterName?: string | null;
  createdAt: string;
  order: {
    id: string;
    trackingCode: string;
    itemTitle: string;
    declaredValueVnd: number;
    protectionTier?: string;
    protectionFeeVnd?: number;
    invoiceProofUrl?: string | null;
    merchantFeeVnd?: number;
    rewardVnd?: number;
    payoutStatus?: string;
    insurancePolicyNo: string;
    sealCode: string;
    sealPhotoUrl: string | null;
    sealVerifiedAt: string | null;
    status: string;
    pickupLocker: { code: string; shortName: string };
    dropoffLocker: { code: string; shortName: string };
    merchant: { id?: string; shopName: string | null; fullName: string };
    student: {
      id?: string;
      fullName: string;
      universityName: string | null;
      trustScore?: number;
      trustTier?: string;
      walletBalance?: number;
      pendingBalance?: number;
      studentIdVerified?: boolean;
    } | null;
    checkpoints?: AdminIncidentCheckpoint[];
    lockerAuditLogs?: {
      id: string;
      slotCode: string;
      actorRole: string;
      action: string;
      note: string;
      createdAt: string;
      locker: { code: string; shortName: string };
      actor: { fullName: string; role: string } | null;
    }[];
  };
  reporter: { fullName: string; role: string; email: string } | null;
}

export interface AdminLineMetric {
  name: string;
  orders: number;
  revenueVnd: number;
  co2Kg: number;
  color: string;
}

export interface AdminSlaAlert {
  id: string;
  trackingCode: string;
  itemTitle: string;
  pickupLockerCode: string;
  pickupLockerName: string;
  dropoffLockerCode: string;
  dropoffLockerName: string;
  pickupSlotCode: string | null;
  isRelay: boolean;
  isReturn: boolean;
  weightKg: number;
  rewardVnd: number;
  recommendedLine: string;
  waitingMinutes: number;
}

export interface AdminRecentOrder {
  id: string;
  trackingCode: string;
  itemTitle: string;
  status: string;
  isRelay: boolean;
  isReturn: boolean;
  returnReason: string | null;
  backupAssigned: boolean;
  backupCourierName: string | null;
  backupAssignedAt: string | null;
  proxyRecipientName: string | null;
  proxyAuthorizedAt: string | null;
  proxyUsedAt: string | null;
  pickupSlotCode: string | null;
  transferSlotCode: string | null;
  dropoffSlotCode: string | null;
  sealCode: string;
  sealPhotoUrl: string | null;
  sealVerifiedAt: string | null;
  createdAt: string;
  depositedAt: string | null;
  matchedAt: string | null;
  pickedUpAt: string | null;
  droppedOffAt: string | null;
  completedAt: string | null;
  pickupLocker: { code: string; shortName: string; lineCode: string; type: string };
  dropoffLocker: { code: string; shortName: string; lineCode: string; type: string };
  transferLocker: { code: string; shortName: string; lineCode: string; type: string } | null;
  merchant: { shopName: string | null; fullName: string };
  student: { fullName: string; universityName: string | null } | null;
  legs: {
    id: string;
    legNumber: number;
    status: string;
    recommendedLine: string;
    pickupSlotCode: string | null;
    dropoffSlotCode: string | null;
    originLocker: { code: string; shortName: string };
    destLocker: { code: string; shortName: string };
    student: { fullName: string } | null;
  }[];
  lockerAuditLogs: {
    id: string;
    slotCode: string;
    actorRole: string;
    action: string;
    note: string;
    createdAt: string;
    locker: { code: string; shortName: string };
    actor: { fullName: string; role: string } | null;
  }[];
}

export interface AdminProviderStat {
  provider: string;
  stationCount: number;
  apiCount: number;
  byolCount: number;
  pudoCount: number;
  avgSlotFeeVnd: number;
  primaryMode: string;
  sampleCodes: string[];
}

export interface AdminPudoPartner {
  id: string;
  email: string;
  fullName: string;
  shopName: string | null;
  shopAddress: string | null;
  phoneMasked: string;
  walletBalance: number;
  managedLockers: {
    id: string;
    code: string;
    name: string;
    shortName: string;
    address: string;
    slotFeeVnd: number;
    availableSlots: number;
    totalSlots: number;
  }[];
}

export interface AdminOverviewData {
  admin: { id: string; fullName: string; email: string; role: string };
  kpis: {
    totalOrders: number;
    platformRevenueVnd: number;
    totalStudentRewardsVnd: number;
    matchSuccessRatePct: number;
    totalCo2SavedKg: number;
    activeLockers: number;
    overdueCount: number;
    slaAlertCount?: number;
    pendingKycCount: number;
    pendingWithdrawalsCount: number;
    openIncidentsCount: number;
  };
  lineBreakdown: AdminLineMetric[];
  providerStats?: AdminProviderStat[];
  pudoPartners?: AdminPudoPartner[];
  lockers: AdminLocker[];
  overdueOrders: AdminOverdueOrder[];
  slaAlerts?: AdminSlaAlert[];
  recentOrders?: AdminRecentOrder[];
  auditLogs: AdminAuditLog[];
  students: AdminStudentItem[];
  withdrawals: AdminWithdrawalItem[];
  incidents: AdminIncidentItem[];
}
