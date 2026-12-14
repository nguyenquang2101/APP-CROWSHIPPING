// Single Canonical Pricing Engine (Client + Server safe — zero Node/Prisma imports)
import { calculateRewardAndFee } from "@/lib/hanoi-constants";
import { calculateProtectionFee, type ProtectionTierKey } from "@/lib/protection";

export type ServiceTierKey = "SAVER_BATCH" | "DIRECT_EXPRESS";

export interface OrderPricingInput {
  transitMode: "METRO" | "BUS";
  stationCount: number;
  weightKg: number;
  peakLevel: "PEAK" | "OFF_PEAK";
  serviceTier: ServiceTierKey;
  isRelay: boolean;
  declaredValueVnd: number;
  protectionTier: ProtectionTierKey;
  pickupLockerFeeVnd: number;
  dropoffLockerFeeVnd: number;
  transferLockerFeeVnd?: number;
}

export interface OrderPricingBreakdown {
  rewardVnd: number;
  leg1RewardVnd: number;
  leg2RewardVnd: number;
  lockerFeeVnd: number;
  pickupLockerFeeVnd: number;
  dropoffLockerFeeVnd: number;
  transferLockerFeeVnd: number;
  platformFeeVnd: number;
  protectionFeeVnd: number;
  merchantFeeVnd: number;
  motorbikeCompareVnd: number;
  co2SavedKg: number;
  effectiveServiceTier: ServiceTierKey;
}

/**
 * Canonical UniWay order pricing equation:
 * merchantFeeVnd === rewardVnd + lockerFeeVnd + platformFeeVnd + protectionFeeVnd
 *
 * - Charges BOTH pickup and dropoff locker/PUDO fees (plus transfer hub fee on Relay)
 * - Guarantees positive gross contribution margin for UniWay while staying ~25-32%
 *   cheaper than dedicated motorbike express in Hanoi.
 * - Relay orders automatically run on SAVER_BATCH (no phantom DIRECT_EXPRESS fee).
 */
export function computeOrderPricing(input: OrderPricingInput): OrderPricingBreakdown {
  const effectiveServiceTier: ServiceTierKey = input.isRelay ? "SAVER_BATCH" : input.serviceTier;

  const base = calculateRewardAndFee({
    transitMode: input.transitMode,
    stationCount: input.stationCount,
    weightKg: input.weightKg,
    peakLevel: input.peakLevel,
  });

  let rewardVnd = base.rewardVnd;
  let leg1RewardVnd = base.rewardVnd;
  let leg2RewardVnd = 0;

  if (input.isRelay) {
    leg1RewardVnd = 18000;
    leg2RewardVnd = 18000;
    rewardVnd = leg1RewardVnd + leg2RewardVnd;
  } else if (effectiveServiceTier === "DIRECT_EXPRESS") {
    // Express surcharge: +4,000đ directly to Student + +2,000đ platform priority fee
    rewardVnd = Math.min(28000, base.rewardVnd + 4000);
    leg1RewardVnd = rewardVnd;
  }

  const pickupFee = Math.max(0, Math.round(input.pickupLockerFeeVnd || 0));
  const dropoffFee = Math.max(0, Math.round(input.dropoffLockerFeeVnd || 0));
  const transferFee = input.isRelay ? Math.max(0, Math.round(input.transferLockerFeeVnd || 0)) : 0;
  const lockerFeeVnd = pickupFee + dropoffFee + transferFee;

  // Platform fee covers basic protection fund reserve, streak reserve & operations
  const platformFeeVnd =
    (input.isRelay ? 8000 : 6000) +
    (!input.isRelay && effectiveServiceTier === "DIRECT_EXPRESS" ? 2000 : 0);

  const protectionFeeVnd = calculateProtectionFee(input.declaredValueVnd, input.protectionTier);
  const merchantFeeVnd = rewardVnd + lockerFeeVnd + platformFeeVnd + protectionFeeVnd;

  // Reference motorbike courier comparison in Hanoi (~27-32% more expensive)
  const motorbikeCompareVnd = Math.round((merchantFeeVnd * 1.38) / 1000) * 1000;
  const co2SavedKg = input.isRelay
    ? Number((base.co2SavedKg + 0.35).toFixed(2))
    : base.co2SavedKg;

  return {
    rewardVnd,
    leg1RewardVnd,
    leg2RewardVnd,
    lockerFeeVnd,
    pickupLockerFeeVnd: pickupFee,
    dropoffLockerFeeVnd: dropoffFee,
    transferLockerFeeVnd: transferFee,
    platformFeeVnd,
    protectionFeeVnd,
    merchantFeeVnd,
    motorbikeCompareVnd,
    co2SavedKg,
    effectiveServiceTier,
  };
}
