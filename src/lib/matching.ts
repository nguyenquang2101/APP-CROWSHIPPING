// UniWay En-route Smart Matching Engine for Hanoi Metro & Bus Commuters
// Enhanced with Weekly Class Schedule (T2 -> CN) & Time-Slot Priority Boosting

export interface LockerSummary {
  id: string;
  code: string;
  name: string;
  shortName: string;
  type: string;
  lineCode: string;
  stationOrder: number | null;
  areaName: string;
  busLines: string;
  lat: number;
  lng: number;
}

export interface RouteWithLockers {
  id: string;
  label: string;
  mode: string; // METRO | BUS
  lineCode: string;
  daysOfWeek?: string;
  scheduleSlot?: string;
  isPeakHour: boolean;
  isActive: boolean;
  originLocker: LockerSummary;
  destLocker: LockerSummary;
}

export interface OrderForMatching {
  id: string;
  transitMode: string;
  recommendedLine: string;
  peakLevel: string;
  pickupLocker: LockerSummary;
  dropoffLocker: LockerSummary;
}

export interface MatchEvaluation {
  matchScore: number; // 0 - 99
  matchReason: string;
  matchedRouteLabel: string | null;
  scheduleMatchLabel: string | null;
  tier: "PERFECT" | "HIGH" | "MEDIUM" | "LOW";
}

const WEEKDAY_TOKENS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

function parseBusLines(raw: string): Set<string> {
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  );
}

function getScheduleBoost(
  route: RouteWithLockers,
  now: Date
): { bonus: number; label: string | null } {
  const daysRaw = (route.daysOfWeek || "").toUpperCase();
  const slotRaw = (route.scheduleSlot || "").trim();
  // Convert to Vietnam time (UTC+7) so Vercel UTC servers match Hanoi schedules accurately
  const vnNow = new Date(now.getTime() + 7 * 3600 * 1000);
  const vnDay = vnNow.getUTCDay();
  const todayToken = WEEKDAY_TOKENS[vnDay];

  const matchesDay =
    daysRaw.includes(todayToken) ||
    daysRaw.includes("HÀNG NGÀY") ||
    daysRaw.includes("T2-CN") ||
    (daysRaw.includes("T2-T6") && vnDay >= 1 && vnDay <= 5);

  if (!matchesDay) {
    return { bonus: 0, label: null };
  }

  // Try parsing schedule window like "07:00–08:30" or "07:00-08:30"
  const match = slotRaw.match(/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/);
  if (match) {
    const startMin = parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
    const endMin = parseInt(match[3], 10) * 60 + parseInt(match[4], 10);
    const nowMin = vnNow.getUTCHours() * 60 + vnNow.getUTCMinutes();

    if (nowMin >= startMin - 60 && nowMin <= endMin + 30) {
      return {
        bonus: 4,
        label: `Khớp khung giờ sắp đi học (${todayToken} · ${slotRaw})`,
      };
    }
  }

  return {
    bonus: 2,
    label: `Khớp lịch học hôm nay (${todayToken}${slotRaw ? ` · ${slotRaw}` : ""})`,
  };
}

function evaluateAgainstSingleRoute(
  order: OrderForMatching,
  route: RouteWithLockers
): { score: number; reason: string } {
  const pickup = order.pickupLocker;
  const dropoff = order.dropoffLocker;
  const rOrigin = route.originLocker;
  const rDest = route.destLocker;

  // 1. Exact origin & destination locker match
  if (pickup.id === rOrigin.id && dropoff.id === rDest.id) {
    return {
      score: 96,
      reason: `Khớp 100% tuyến đi học (${rOrigin.shortName} → ${rDest.shortName})`,
    };
  }

  // 2. Metro same line sub-segment matching (same direction of travel)
  if (
    route.mode === "METRO" &&
    order.transitMode === "METRO" &&
    pickup.lineCode === route.lineCode &&
    dropoff.lineCode === route.lineCode &&
    pickup.stationOrder != null &&
    dropoff.stationOrder != null &&
    rOrigin.stationOrder != null &&
    rDest.stationOrder != null
  ) {
    const routeDir = Math.sign(rDest.stationOrder - rOrigin.stationOrder);
    const orderDir = Math.sign(dropoff.stationOrder - pickup.stationOrder);

    if (routeDir !== 0 && routeDir === orderDir) {
      const minR = Math.min(rOrigin.stationOrder, rDest.stationOrder);
      const maxR = Math.max(rOrigin.stationOrder, rDest.stationOrder);
      const minO = Math.min(pickup.stationOrder, dropoff.stationOrder);
      const maxO = Math.max(pickup.stationOrder, dropoff.stationOrder);

      if (minO >= minR && maxO <= maxR) {
        return {
          score: 93,
          reason: `Nằm trọn trên tuyến Metro ${route.lineCode} bạn đang đi (0 phút đi vòng)`,
        };
      }
      if (maxO >= minR && minO <= maxR) {
        return {
          score: 84,
          reason: `Trùng chiều tuyến Metro ${route.lineCode} (chỉ thêm 1–2 ga)`,
        };
      }
    } else if (routeDir !== 0 && routeDir === -orderDir) {
      return {
        score: 79,
        reason: `Phù hợp chiều về trên tuyến Metro ${route.lineCode}`,
      };
    }
  }

  // 3. Bus route line & hub matching
  if (route.mode === "BUS" && order.transitMode === "BUS") {
    const pickupLines = parseBusLines(pickup.busLines);
    const dropoffLines = parseBusLines(dropoff.busLines);
    const routeBus = route.lineCode.trim().toUpperCase();

    if (pickupLines.has(routeBus) && dropoffLines.has(routeBus)) {
      return {
        score: 91,
        reason: `Cùng tuyến Xe buýt ${routeBus} trên hành trình đi học`,
      };
    }

    if (
      (pickup.areaName === rOrigin.areaName && dropoff.areaName === rDest.areaName) ||
      (pickup.areaName === rDest.areaName && dropoff.areaName === rOrigin.areaName)
    ) {
      return {
        score: 83,
        reason: `Kết nối trực tiếp 2 khu vực trên tuyến buýt quen thuộc`,
      };
    }
  }

  // 4. Shared area / transit hub
  if (
    pickup.id === rOrigin.id ||
    dropoff.id === rDest.id ||
    pickup.areaName === rOrigin.areaName ||
    dropoff.areaName === rDest.areaName
  ) {
    return {
      score: 74,
      reason: `Chung khu vực / điểm trung chuyển thuận tiện`,
    };
  }

  return {
    score: 56,
    reason: `Khác hành trình đã lưu (có thể nhận khi tiện đường)`,
  };
}

export function evaluateOrderMatch(
  order: OrderForMatching,
  routes: RouteWithLockers[],
  studentArea?: string | null,
  now: Date = new Date()
): MatchEvaluation {
  const activeRoutes = routes.filter((r) => r.isActive);

  if (activeRoutes.length === 0) {
    const areaBonus =
      studentArea &&
      (order.pickupLocker.areaName === studentArea ||
        order.dropoffLocker.areaName === studentArea);
    const score = areaBonus ? 78 : 62;
    return {
      matchScore: score,
      matchReason: areaBonus
        ? `Gần khu vực trường của bạn (${studentArea})`
        : "Hãy lưu lịch đi học để gợi ý đơn khớp tuyến chính xác hơn",
      matchedRouteLabel: null,
      scheduleMatchLabel: null,
      tier: score >= 75 ? "MEDIUM" : "LOW",
    };
  }

  let bestScore = 0;
  let bestReason = "";
  let bestRouteLabel: string | null = null;
  let bestScheduleLabel: string | null = null;

  for (const route of activeRoutes) {
    const res = evaluateAgainstSingleRoute(order, route);
    const peakBonus =
      (route.isPeakHour && order.peakLevel === "PEAK") ||
      (!route.isPeakHour && order.peakLevel === "OFF_PEAK")
        ? 1
        : 0;
    const sched = getScheduleBoost(route, now);
    const adjusted = Math.min(99, res.score + peakBonus + (res.score >= 74 ? sched.bonus : 0));

    if (adjusted > bestScore) {
      bestScore = adjusted;
      bestReason = res.reason;
      bestRouteLabel = route.label;
      bestScheduleLabel = res.score >= 74 ? sched.label : null;
    }
  }

  const tier: MatchEvaluation["tier"] =
    bestScore >= 90 ? "PERFECT" : bestScore >= 80 ? "HIGH" : bestScore >= 70 ? "MEDIUM" : "LOW";

  return {
    matchScore: bestScore,
    matchReason: bestReason,
    matchedRouteLabel: bestRouteLabel,
    scheduleMatchLabel: bestScheduleLabel,
    tier,
  };
}
