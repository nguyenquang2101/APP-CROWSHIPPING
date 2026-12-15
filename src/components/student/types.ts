import type { MapLocker } from "@/components/map/HanoiTransitMap";
import type { RouteStationStop } from "@/lib/tracking";

export interface StudentUser {
  id: string;
  email: string;
  fullName: string;
  phoneMasked: string;
  role: string;
  dob?: string | null;
  universityName?: string | null;
  campusArea?: string | null;
  studentCode?: string | null;
  studentIdVerified: boolean;
  verificationStatus: string;
  isAvailable: boolean;
  autoSuggestBundling?: boolean;
  manualAcceptMode?: boolean;
  activeShiftLine?: string | null;
  activeShiftStartedAt?: string | null;
  activeShiftEndsAt?: string | null;
  walletBalance: number;
  pendingBalance?: number;
  trustScore?: number;
  trustTier?: string;
  safeDeliveryStreak?: number;
  referralCode?: string | null;
  totalCo2Saved: number;
  completedOrders: number;
  ratingAvg: number;
  isDemoAccount?: boolean;
}

export interface StudentRouteItem {
  id: string;
  label: string;
  mode: string;
  lineCode: string;
  originLockerId: string;
  destLockerId: string;
  daysOfWeek: string;
  scheduleSlot: string;
  isPeakHour: boolean;
  isActive: boolean;
  originLocker: MapLocker;
  destLocker: MapLocker;
}

export interface StudentOrderItem {
  id: string;
  legId?: string;
  legNumber?: number;
  isRelay?: boolean;
  isReturn?: boolean;
  returnReason?: string | null;
  trackingCode: string;
  pickupLockerId: string;
  dropoffLockerId: string;
  pickupSlotCode?: string | null;
  dropoffSlotCode?: string | null;
  transitMode: string;
  recommendedLine: string;
  stationCount: number;
  itemTitle: string;
  itemCategory: string;
  weightKg: number;
  sizeCm: string;
  declaredValueVnd: number;
  protectionTier?: string;
  payoutStatus?: string;
  serviceTier?: string;
  orderKind?: string;
  sourceBranchName?: string | null;
  destBranchName?: string | null;
  privacyScrubbed?: boolean;
  privacyScrubbedAt?: string | null;
  batchGroupId?: string | null;
  externalPickupSlot?: string | null;
  hasExternalPickupCode?: boolean;
  decryptedExternalPickupCode?: string | null;
  merchantFeeVnd?: number;
  lockerFeeVnd?: number;
  platformFeeVnd?: number;
  priorityShiftBadge?: string | null;
  bundleMatchType?: "STATE_A_MATCHED_ORIGIN" | "STATE_B_ENROUTE_CORRIDOR" | null;
  bundleMatchLabel?: string | null;
  multiDropBatchSize?: number;
  rewardVnd: number;
  isZeroCod: boolean;
  isInsured: boolean;
  insurancePolicyNo: string;
  extraTimeMin: number;
  peakLevel: string;
  crowdLevel: number;
  co2SavedKg: number;
  sealCode: string;
  sealPhotoUrl?: string | null;
  sealVerifiedAt?: string | null;
  qrPickupCode: string;
  otpPickup: string;
  qrDropoffCode: string;
  otpDropoff: string;
  recipientName: string;
  recipientPhoneMasked?: string;
  recipientOtp: string;
  status: string;
  currentLocationLabel?: string | null;
  estimatedArrivalAt?: string | null;
  lastGpsAt?: string | null;
  gpsActive?: boolean;
  stationRoute?: RouteStationStop[];
  pickupLocker: MapLocker;
  dropoffLocker: MapLocker;
  fallbackLocker?: MapLocker | null;
  merchant?: { shopName?: string | null; fullName: string };
  matchScore?: number;
  matchReason?: string;
  matchedRouteLabel?: string | null;
  scheduleMatchLabel?: string | null;
  matchTier?: "PERFECT" | "HIGH" | "MEDIUM" | "LOW";
}

export interface WalletTxItem {
  id: string;
  type: string;
  status: string;
  bankInfo?: string | null;
  amountVnd: number;
  description: string;
  createdAt: string;
}

export interface AreaRankItem {
  areaKey: string;
  name: string;
  shortName: string;
  color: string;
  totalCo2Kg: number;
  totalOrders: number;
  studentCount: number;
}

export interface WarmGlowPayload {
  rewardVnd: number;
  co2SavedKg: number;
  passOffsetPercent: number;
  newWalletBalance: number;
  totalCo2Saved: number;
  ordersLeftForFreePass: number;
  payoutMode?: "INSTANT_GOLD" | "PENDING_HOLD";
  streakBonusVnd?: number;
  headline: string;
}

export interface TrustSummary {
  trustTier: "BRONZE" | "SILVER" | "GOLD";
  tierLabel: string;
  trustScore: number;
  maxOrderValueVnd: number;
  instantPayout: boolean;
  safeDeliveryStreak: number;
  streakTarget: number;
  streakBonusVnd: number;
  pendingBalance: number;
  upgradeHint: string;
}

export interface BundledRouteStop {
  sequence: number;
  action: "PICKUP" | "DROPOFF";
  orderId: string;
  trackingCode: string;
  lockerCode: string;
  lockerShortName: string;
  provider: string;
  stationOrder: number;
}

export interface BundlingSummary {
  activeCount: number;
  maxCount: number;
  currentWeightKg: number;
  maxWeightKg: number;
  remainingWeightKg: number;
  canAddMoreCount: number;
  hasDirectExpressActive?: boolean;
  totalActiveRewardVnd?: number;
  bundledRouteStops?: BundledRouteStop[];
  suggestedExtraRewardVnd: number;
}

export interface ReferralSummary {
  referralCode: string;
  bonusPerFriendVnd: number;
  invitedCount: number;
  rewardedCount: number;
  totalBonusEarnedVnd: number;
  invitedFriends: {
    id: string;
    fullName: string;
    universityName?: string | null;
    studentIdVerified: boolean;
    completedOrders: number;
    referralRewarded: boolean;
    createdAt: string;
  }[];
}

export interface StudentDashboardData {
  user: StudentUser;
  routes: StudentRouteItem[];
  maxSavedRoutes?: number;
  feedOrders: StudentOrderItem[];
  activeOrders: StudentOrderItem[];
  completedOrders: StudentOrderItem[];
  transactions: WalletTxItem[];
  areaLeaderboard: AreaRankItem[];
  referralSummary?: ReferralSummary;
  trustSummary?: TrustSummary;
  bundling?: BundlingSummary;
  monthlyPass: {
    targetVnd: number;
    progressPct: number;
    remainingVnd: number;
    ordersLeftForFreePass: number;
  };
}
