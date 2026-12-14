import { calculateRewardAndFee } from "./hanoi-constants";

export const PROHIBITED_KEYWORDS = [
  "xăng",
  "dầu",
  "cháy nổ",
  "pháo",
  "gas",
  "bình ga",
  "hóa chất",
  "axit",
  "tươi sống",
  "thịt sống",
  "cá sống",
  "hải sản",
  "đông lạnh",
  "vũ khí",
  "dao găm",
  "chất cấm",
  "ma túy",
  "thuốc nổ",
  "động vật sống",
];

export interface RelayLockerInfo {
  id: string;
  code: string;
  name: string;
  shortName: string;
  type: string;
  lineCode: string;
  stationOrder?: number | null;
  areaName: string;
  busLines: string;
  lat: number;
  lng: number;
  status: string;
}

export interface RelayLegPreview {
  legNumber: 1 | 2;
  origin: RelayLockerInfo;
  dest: RelayLockerInfo;
  transitMode: "METRO" | "BUS";
  recommendedLine: string;
  stationCount: number;
  rewardVnd: number;
}

export interface RelaySuggestion {
  suggested: boolean;
  reason: string;
  recommendedHub: RelayLockerInfo | null;
  alternateHubs: RelayLockerInfo[];
  leg1?: RelayLegPreview;
  leg2?: RelayLegPreview;
  totalRewardVnd?: number;
  totalMerchantFeeVnd?: number;
  motorbikeCompareVnd?: number;
  co2SavedKg?: number;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function parseLines(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

export function buildLegSummary(
  legNumber: 1 | 2,
  origin: RelayLockerInfo,
  dest: RelayLockerInfo,
  weightKg: number,
  peakLevel: "PEAK" | "OFF_PEAK"
): RelayLegPreview {
  let transitMode: "METRO" | "BUS" = "BUS";
  let recommendedLine = "";
  let stationCount = 4;

  if (
    origin.lineCode === dest.lineCode &&
    (origin.lineCode === "2A" || origin.lineCode === "3")
  ) {
    transitMode = "METRO";
    recommendedLine = `Chặng ${legNumber} · Metro ${origin.lineCode} (${origin.shortName} → ${dest.shortName})`;
    stationCount = Math.max(
      1,
      Math.abs((dest.stationOrder ?? 1) - (origin.stationOrder ?? 1))
    );
  } else {
    transitMode = "BUS";
    const oSet = new Set(parseLines(origin.busLines));
    const shared = parseLines(dest.busLines).filter((b) => oSet.has(b));
    const busHint = shared.length > 0 ? `Buýt ${shared.slice(0, 2).join("/")}` : "Xe buýt trung chuyển";
    recommendedLine = `Chặng ${legNumber} · ${busHint} (${origin.shortName} → ${dest.shortName})`;
    const distKm = haversineKm(origin.lat, origin.lng, dest.lat, dest.lng);
    stationCount = Math.max(2, Math.min(9, Math.round(distKm * 1.2)));
  }

  const legPricing = calculateRewardAndFee({
    transitMode,
    stationCount,
    weightKg,
    peakLevel,
  });

  // Cap relay leg reward cleanly between 18,000 and 21,000 VND so total stays affordable
  const rewardVnd = Math.max(18000, Math.min(21000, legPricing.rewardVnd));

  return {
    legNumber,
    origin,
    dest,
    transitMode,
    recommendedLine,
    stationCount,
    rewardVnd,
  };
}

/**
 * Evaluates whether an origin -> destination pair crosses transit corridors
 * (e.g. Metro 3 <-> Metro 2A, or unconnected Metro/Bus areas) and recommends
 * a 2-hop Relay route via Hanoi Transfer Hubs (Cầu Giấy S8 or Cát Linh C01).
 */
export function evaluateRelaySuggestion(params: {
  pickup: RelayLockerInfo;
  dropoff: RelayLockerInfo;
  allLockers: RelayLockerInfo[];
  weightKg?: number;
  peakLevel?: "PEAK" | "OFF_PEAK";
  preferredHubId?: string | null;
}): RelaySuggestion {
  const { pickup, dropoff, allLockers, weightKg = 1.0, peakLevel = "OFF_PEAK", preferredHubId } =
    params;

  if (pickup.id === dropoff.id) {
    return { suggested: false, reason: "", recommendedHub: null, alternateHubs: [] };
  }

  const activeHubs = allLockers.filter(
    (l) =>
      l.status === "ACTIVE" &&
      (l.code === "S8" || l.code === "C01" || l.code === "BUS_CG") &&
      l.id !== pickup.id &&
      l.id !== dropoff.id
  );

  const hubS8 = activeHubs.find((h) => h.code === "S8") ?? null;
  const hubC01 = activeHubs.find((h) => h.code === "C01") ?? null;
  const hubCG = activeHubs.find((h) => h.code === "BUS_CG") ?? null;

  const isCrossMetro =
    (pickup.lineCode === "3" && dropoff.lineCode === "2A") ||
    (pickup.lineCode === "2A" && dropoff.lineCode === "3");

  const sharedBus = parseLines(pickup.busLines).filter((b) =>
    parseLines(dropoff.busLines).includes(b)
  );

  const isMetroBusCross =
    pickup.lineCode !== dropoff.lineCode &&
    (pickup.lineCode === "2A" ||
      pickup.lineCode === "3" ||
      dropoff.lineCode === "2A" ||
      dropoff.lineCode === "3") &&
    sharedBus.length === 0;

  const isFarBusCross =
    pickup.lineCode === "BUS" &&
    dropoff.lineCode === "BUS" &&
    pickup.areaName !== dropoff.areaName &&
    sharedBus.length === 0 &&
    haversineKm(pickup.lat, pickup.lng, dropoff.lat, dropoff.lng) >= 6.5;

  const suggested = isCrossMetro || isMetroBusCross || isFarBusCross;

  const preferred = preferredHubId
    ? activeHubs.find((h) => h.id === preferredHubId) ?? null
    : null;

  let recommendedHub: RelayLockerInfo | null = preferred;
  if (!recommendedHub) {
    if (pickup.lineCode === "3") {
      recommendedHub = hubS8 ?? hubC01 ?? hubCG;
    } else if (pickup.lineCode === "2A") {
      recommendedHub = hubC01 ?? hubS8 ?? hubCG;
    } else if (dropoff.lineCode === "3") {
      recommendedHub = hubS8 ?? hubC01 ?? hubCG;
    } else if (dropoff.lineCode === "2A") {
      recommendedHub = hubC01 ?? hubS8 ?? hubCG;
    } else {
      recommendedHub = hubC01 ?? hubS8 ?? hubCG;
    }
  }

  if (!recommendedHub) {
    return { suggested: false, reason: "", recommendedHub: null, alternateHubs: [] };
  }

  const leg1 = buildLegSummary(1, pickup, recommendedHub, weightKg, peakLevel);
  const leg2 = buildLegSummary(2, recommendedHub, dropoff, weightKg, peakLevel);
  const totalRewardVnd = leg1.rewardVnd + leg2.rewardVnd;
  const totalMerchantFeeVnd = totalRewardVnd + 7000;
  const motorbikeCompareVnd = Math.round((totalMerchantFeeVnd / 0.68) / 1000) * 1000;
  const co2SavedKg = Number(
    Math.min(1.15, 0.36 + (leg1.stationCount + leg2.stationCount) * 0.035).toFixed(2)
  );

  const reason = isCrossMetro
    ? `Lộ trình liên tuyến Metro ${pickup.lineCode} ↔ Metro ${dropoff.lineCode}: Nên tách Tiếp sức 2 chặng qua Hub ${recommendedHub.shortName} để 2 sinh viên đúng tuyến cùng ghép đơn nhanh hơn.`
    : isMetroBusCross
      ? `Kết hợp Metro và Xe buýt khác hành lang: Gợi ý Tiếp sức 2 chặng qua Hub ${recommendedHub.shortName} không lệch tuyến sinh viên.`
      : suggested
        ? `Quãng đường liên cụm dài chưa có tuyến buýt thẳng: Gợi ý Tiếp sức 2 chặng qua Hub ${recommendedHub.shortName}.`
        : "";

  return {
    suggested,
    reason,
    recommendedHub,
    alternateHubs: activeHubs,
    leg1,
    leg2,
    totalRewardVnd,
    totalMerchantFeeVnd,
    motorbikeCompareVnd,
    co2SavedKg,
  };
}
