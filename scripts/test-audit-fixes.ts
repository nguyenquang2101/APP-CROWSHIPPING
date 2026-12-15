// Run with: bun test scripts/test-audit-fixes.ts
import assert from "node:assert/strict";
import test from "node:test";
import { computeOrderPricing } from "../src/lib/pricing";
import { SERVICE_TIER_METADATA } from "../src/lib/lockers/types";
import { buildLegSummary } from "../src/lib/relay";
import { evaluateOrderMatch, type LockerSummary, type RouteWithLockers } from "../src/lib/matching";
import { buildPickupReminderMessage, deriveLivePickupState } from "../src/lib/tracking";
import { PROTECTION_LIMITS } from "../src/lib/protection";
import { encryptAccessCode, decryptAccessCode } from "../src/lib/lockers/vault";

const lockerS1: LockerSummary = {
  id: "s1",
  code: "S1",
  name: "Ga Nhổn",
  shortName: "Ga Nhổn",
  type: "METRO_3",
  lineCode: "3",
  stationOrder: 1,
  areaName: "Cầu Giấy",
  busLines: "20A, 32",
  lat: 21.053,
  lng: 105.735,
};

const lockerS8: LockerSummary = {
  id: "s8",
  code: "S8",
  name: "Ga Cầu Giấy",
  shortName: "Ga Cầu Giấy",
  type: "METRO_3",
  lineCode: "3",
  stationOrder: 8,
  areaName: "Cầu Giấy",
  busLines: "07, 09, 26",
  lat: 21.028,
  lng: 105.803,
};

test("Pricing equation is exact to the dong and matches DIRECT_EXPRESS UI metadata", () => {
  const saver = computeOrderPricing({
    transitMode: "METRO",
    stationCount: 6,
    weightKg: 1.0,
    peakLevel: "OFF_PEAK",
    serviceTier: "SAVER_BATCH",
    isRelay: false,
    declaredValueVnd: 300_000,
    protectionTier: "BASIC",
    pickupLockerFeeVnd: 4_000,
    dropoffLockerFeeVnd: 4_000,
  });
  const express = computeOrderPricing({
    transitMode: "METRO",
    stationCount: 6,
    weightKg: 1.0,
    peakLevel: "OFF_PEAK",
    serviceTier: "DIRECT_EXPRESS",
    isRelay: false,
    declaredValueVnd: 300_000,
    protectionTier: "BASIC",
    pickupLockerFeeVnd: 4_000,
    dropoffLockerFeeVnd: 4_000,
  });

  // Zero money leaks: merchantFee === reward + lockerFee + platformFee + protectionFee
  for (const p of [saver, express]) {
    assert.equal(
      p.merchantFeeVnd,
      p.rewardVnd + p.lockerFeeVnd + p.platformFeeVnd + p.protectionFeeVnd
    );
  }

  // UI metadata matches canonical pricing surcharge (+6,000đ total, +4,000đ to student)
  assert.equal(SERVICE_TIER_METADATA.DIRECT_EXPRESS.studentBonusVnd, 4_000);
  assert.equal(SERVICE_TIER_METADATA.DIRECT_EXPRESS.merchantSurchargeVnd, 6_000);
  assert.equal(
    express.rewardVnd - saver.rewardVnd,
    SERVICE_TIER_METADATA.DIRECT_EXPRESS.studentBonusVnd
  );
  assert.equal(
    express.merchantFeeVnd - saver.merchantFeeVnd,
    SERVICE_TIER_METADATA.DIRECT_EXPRESS.merchantSurchargeVnd
  );
});

test("Relay leg reward matches canonical pricing engine (18,000 VND per leg)", () => {
  const relayPricing = computeOrderPricing({
    transitMode: "METRO",
    stationCount: 8,
    weightKg: 1.2,
    peakLevel: "PEAK",
    serviceTier: "DIRECT_EXPRESS", // Relay must coerce to SAVER_BATCH
    isRelay: true,
    declaredValueVnd: 500_000,
    protectionTier: "BASIC",
    pickupLockerFeeVnd: 3_500,
    dropoffLockerFeeVnd: 3_500,
    transferLockerFeeVnd: 2_000,
  });
  const leg1 = buildLegSummary(
    1,
    { ...lockerS1, status: "ACTIVE" },
    { ...lockerS8, status: "ACTIVE" },
    1.2,
    "PEAK"
  );
  assert.equal(relayPricing.effectiveServiceTier, "SAVER_BATCH");
  assert.equal(relayPricing.leg1RewardVnd, 18_000);
  assert.equal(relayPricing.leg2RewardVnd, 18_000);
  assert.equal(leg1.rewardVnd, relayPricing.leg1RewardVnd);
  assert.equal(relayPricing.lockerFeeVnd, 9_000);
  assert.equal(
    relayPricing.merchantFeeVnd,
    relayPricing.rewardVnd +
      relayPricing.lockerFeeVnd +
      relayPricing.platformFeeVnd +
      relayPricing.protectionFeeVnd
  );
});

test("Schedule matching uses Hanoi UTC+7 time regardless of UTC server clock", () => {
  const route: RouteWithLockers = {
    id: "r1",
    label: "Sáng Thứ 2 Metro 3",
    mode: "METRO",
    lineCode: "3",
    daysOfWeek: "T2",
    scheduleSlot: "07:00–08:30",
    isPeakHour: true,
    isActive: true,
    originLocker: lockerS1,
    destLocker: lockerS8,
  };
  const order = {
    id: "o1",
    transitMode: "METRO",
    recommendedLine: "Metro 3",
    peakLevel: "PEAK",
    pickupLocker: lockerS1,
    dropoffLocker: lockerS8,
  };

  // Monday 07:30 Hanoi time === Monday 00:30 UTC (2026-12-14 is Monday)
  const monMorningHanoi = new Date("2026-12-14T00:30:00.000Z");
  const matched = evaluateOrderMatch(order, [route], "Cầu Giấy", monMorningHanoi);
  assert.ok(matched.scheduleMatchLabel?.includes("Khớp khung giờ sắp đi học (T2"));

  // Sunday 22:00 UTC === Monday 05:00 Hanoi (T2, NOT CN!)
  const earlyMonHanoi = new Date("2026-12-13T22:00:00.000Z");
  const earlyMatched = evaluateOrderMatch(order, [route], "Cầu Giấy", earlyMonHanoi);
  assert.ok(earlyMatched.scheduleMatchLabel?.includes("T2"));
});

test("Tracking live state classifies REROUTING_FALLBACK as IN_TRANSIT", () => {
  assert.equal(deriveLivePickupState({ status: "REROUTING_FALLBACK" }), "IN_TRANSIT");
  assert.equal(
    deriveLivePickupState({ status: "DROPPED_OFF_DEST", depositedAtDestAt: new Date() }),
    "WAITING_PICKUP"
  );
  assert.equal(
    deriveLivePickupState({
      status: "DROPPED_OFF_DEST",
      depositedAtDestAt: new Date(Date.now() - 26 * 3600 * 1000),
    }),
    "OVERDUE_PICKUP"
  );
  assert.equal(deriveLivePickupState({ status: "COMPLETED" }), "COLLECTED");
});

test("Pickup reminder respects PUDO counter hours and formats deadline in Vietnam timezone", () => {
  const pudoMsg = buildPickupReminderMessage({
    trackingCode: "UW-PUDO-01",
    itemTitle: "Giáo trình",
    recipientName: "Lan Anh",
    lockerName: "Điểm ký gửi Cổng ĐH GTVT",
    lockerAddress: "3 Cầu Giấy",
    slotCode: "K01",
    recipientOtp: "654321",
    pickupDeadlineAt: "2026-12-20T10:00:00.000Z", // 17:00 giờ VN
    trackUrl: "https://uniway-hanoi.vercel.app/track/tok",
    integrationMode: "PUDO_COUNTER",
    operatingHours: "07:00–21:00",
  });
  assert.ok(pudoMsg.includes("07:00–21:00"));
  assert.ok(!pudoMsg.includes("24/7"));
  assert.ok(pudoMsg.includes("17:00"));
  assert.ok(pudoMsg.includes("đọc cho nhân viên quầy"));

  const lockerMsg = buildPickupReminderMessage({
    trackingCode: "UW-LK-01",
    itemTitle: "Áo khoác",
    recipientName: "Minh",
    lockerName: "Ga Cát Linh",
    lockerAddress: "167 Hào Nam",
    slotCode: "S02",
    recipientOtp: "123456",
    pickupDeadlineAt: "2026-12-20T10:00:00.000Z",
    trackUrl: "https://uniway-hanoi.vercel.app/track/tok2",
    integrationMode: "PARTNER_API",
  });
  assert.ok(lockerMsg.includes("24/7"));
  assert.ok(lockerMsg.includes("mở tủ"));
});

test("Safe delivery streak constants and BYOL secret encryption round-trip cleanly", () => {
  assert.equal(PROTECTION_LIMITS.SAFE_STREAK_TARGET, 10);
  assert.equal(PROTECTION_LIMITS.SAFE_STREAK_BONUS_VND, 10_000);

  const enc = encryptAccessCode("849201");
  assert.ok(enc && enc !== "849201");
  assert.equal(decryptAccessCode(enc), "849201");
});
