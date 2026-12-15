// Pure Live Shipment Control Tower utilities (Client + Server safe)

export type TrackingEventCode =
  | "ORDER_CREATED"
  | "DEPOSITED_AT_ORIGIN"
  | "STUDENT_ASSIGNED"
  | "PICKED_UP_ORIGIN"
  | "IN_TRANSIT_STATION"
  | "ARRIVED_TRANSFER_HUB"
  | "DROPPED_AT_DEST"
  | "CUSTOMER_REMINDED"
  | "CUSTOMER_COLLECTED"
  | "RECEIVER_CONFIRMED"
  | "OVERDUE_ALERT";

export type LivePickupState =
  | "IN_TRANSIT"
  | "WAITING_PICKUP"
  | "OVERDUE_PICKUP"
  | "COLLECTED"
  | "OTHER";

export interface StationNode {
  id: string;
  code: string;
  name: string;
  shortName: string;
  type: string;
  lineCode: string;
  stationOrder?: number | null;
  lat: number;
  lng: number;
  status: string;
}

export interface RouteStationStop {
  id: string;
  code: string;
  shortName: string;
  name: string;
  lat: number;
  lng: number;
  state: "PASSED" | "CURRENT" | "UPCOMING";
}

export const PICKUP_DEADLINE_HOURS = 48;
export const OVERDUE_PICKUP_HOURS = 24;

export function calculateEtaMinutes(params: {
  transitMode: string;
  remainingStops: number;
}): number {
  const stops = Math.max(1, params.remainingStops);
  // Real Hanoi operational speeds: Metro 2A & 3 ~2 min/station; Bus ~5 min/stop
  const perStop = params.transitMode === "METRO" ? 2 : 5;
  return stops * perStop;
}

export function deriveLivePickupState(
  order: {
    status: string;
    depositedAtDestAt?: Date | string | null;
    droppedOffAt?: Date | string | null;
    customerPickedUpAt?: Date | string | null;
    completedAt?: Date | string | null;
  },
  nowMs = Date.now()
): LivePickupState {
  if (order.customerPickedUpAt || order.status === "COMPLETED") {
    return "COLLECTED";
  }
  if (order.status === "DROPPED_OFF_DEST") {
    const destTime = order.depositedAtDestAt ?? order.droppedOffAt;
    if (destTime) {
      const dwellHours = (nowMs - new Date(destTime).getTime()) / (3600 * 1000);
      if (dwellHours >= OVERDUE_PICKUP_HOURS) {
        return "OVERDUE_PICKUP";
      }
    }
    return "WAITING_PICKUP";
  }
  if (["MATCHED", "PICKED_UP", "IN_TRANSIT", "REROUTING_FALLBACK"].includes(order.status)) {
    return "IN_TRANSIT";
  }
  return "OTHER";
}

export function deriveLineBucket(order: {
  transitMode: string;
  pickupLocker: { lineCode: string };
  dropoffLocker: { lineCode: string };
}): "METRO_2A" | "METRO_3" | "BUS" {
  if (order.pickupLocker.lineCode === "2A" || order.dropoffLocker.lineCode === "2A") {
    if (order.transitMode === "METRO") return "METRO_2A";
  }
  if (order.pickupLocker.lineCode === "3" || order.dropoffLocker.lineCode === "3") {
    if (order.transitMode === "METRO") return "METRO_3";
  }
  return "BUS";
}

export function formatDurationShort(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}p`;
  if (m === 0) return `${h}g`;
  return `${h}g ${m}p`;
}

/**
 * Builds the exact ordered station sequence from Origin -> Intermediate Stations -> Destination
 * along Hanoi Metro 2A (C01..C12), Metro 3 (S1..S8), Relay Hubs, or Bus stops.
 */
export function buildStationRoute(params: {
  pickupLocker: StationNode;
  dropoffLocker: StationNode;
  transferLocker?: StationNode | null;
  allLockers: StationNode[];
  currentLat?: number | null;
  currentLng?: number | null;
  currentLocationLabel?: string | null;
  status: string;
}): RouteStationStop[] {
  const {
    pickupLocker,
    dropoffLocker,
    transferLocker,
    allLockers,
    currentLat,
    currentLng,
    currentLocationLabel,
    status,
  } = params;

  const buildSegment = (from: StationNode, to: StationNode): StationNode[] => {
    if (
      from.lineCode === to.lineCode &&
      (from.lineCode === "2A" || from.lineCode === "3") &&
      from.stationOrder != null &&
      to.stationOrder != null
    ) {
      const sameLine = allLockers
        .filter(
          (l) =>
            l.lineCode === from.lineCode &&
            l.status === "ACTIVE" &&
            l.stationOrder != null
        )
        .sort((a, b) => (a.stationOrder ?? 0) - (b.stationOrder ?? 0));

      const startOrd = from.stationOrder;
      const endOrd = to.stationOrder;
      if (startOrd <= endOrd) {
        return sameLine.filter(
          (l) => (l.stationOrder ?? 0) >= startOrd && (l.stationOrder ?? 0) <= endOrd
        );
      }
      return sameLine
        .filter((l) => (l.stationOrder ?? 0) >= endOrd && (l.stationOrder ?? 0) <= startOrd)
        .reverse();
    }

    // Bus corridor: origin -> optional intermediate hub if far -> dest
    const mids = allLockers.filter(
      (l) =>
        l.status === "ACTIVE" &&
        l.id !== from.id &&
        l.id !== to.id &&
        (l.code === "BUS_CG" || l.code === "C01" || l.code === "BUS_HVNH") &&
        ((l.lat > Math.min(from.lat, to.lat) && l.lat < Math.max(from.lat, to.lat)) ||
          (l.lng > Math.min(from.lng, to.lng) && l.lng < Math.max(from.lng, to.lng)))
    );
    return mids.length > 0 ? [from, mids[0], to] : [from, to];
  };

  let rawNodes: StationNode[];
  if (transferLocker && transferLocker.id !== pickupLocker.id && transferLocker.id !== dropoffLocker.id) {
    const seg1 = buildSegment(pickupLocker, transferLocker);
    const seg2 = buildSegment(transferLocker, dropoffLocker);
    rawNodes = [...seg1, ...seg2.slice(1)];
  } else {
    rawNodes = buildSegment(pickupLocker, dropoffLocker);
  }

  // Deduplicate defensively
  const uniqueNodes: StationNode[] = [];
  const seen = new Set<string>();
  for (const n of rawNodes) {
    if (!seen.has(n.id)) {
      seen.add(n.id);
      uniqueNodes.push(n);
    }
  }

  // Determine current index
  let currentIndex = 0;
  if (status === "COMPLETED" || status === "DROPPED_OFF_DEST") {
    currentIndex = uniqueNodes.length - 1;
  } else if (["CREATED", "DEPOSITED_ORIGIN", "MATCHED"].includes(status)) {
    currentIndex = 0;
  } else {
    // Match by label code/shortName or nearest GPS coordinate
    const lbl = (currentLocationLabel || "").toUpperCase();
    const byLabel = uniqueNodes.findIndex(
      (n) =>
        lbl.includes(`(${n.code.toUpperCase()})`) ||
        lbl.includes(n.shortName.toUpperCase())
    );
    if (byLabel >= 0) {
      currentIndex = byLabel;
    } else if (currentLat != null && currentLng != null) {
      let bestIdx = 0;
      let bestDist = Infinity;
      uniqueNodes.forEach((n, idx) => {
        const d = (n.lat - currentLat) ** 2 + (n.lng - currentLng) ** 2;
        if (d < bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      });
      currentIndex = bestIdx;
    }
  }

  return uniqueNodes.map((n, idx) => ({
    id: n.id,
    code: n.code,
    shortName: n.shortName,
    name: n.name,
    lat: n.lat,
    lng: n.lng,
    state:
      status === "COMPLETED"
        ? "PASSED"
        : idx < currentIndex
          ? "PASSED"
          : idx === currentIndex
            ? "CURRENT"
            : "UPCOMING",
  }));
}

export function buildPickupReminderMessage(params: {
  trackingCode: string;
  itemTitle: string;
  recipientName: string;
  lockerName: string;
  lockerAddress: string;
  slotCode?: string | null;
  recipientOtp: string;
  pickupDeadlineAt?: Date | string | null;
  trackUrl: string;
  integrationMode?: string | null;
  operatingHours?: string | null;
}): string {
  const deadlineText = params.pickupDeadlineAt
    ? new Date(params.pickupDeadlineAt).toLocaleString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
      })
    : "trong 48 giờ";

  const isPudo = params.integrationMode === "PUDO_COUNTER";
  const hoursNote = isPudo
    ? `trong khung giờ ${params.operatingHours || "06:30–21:30"}`
    : "24/7";

  return [
    `[UniWay] Chào ${params.recipientName}, kiện hàng "${params.itemTitle}" (Mã ${params.trackingCode}) đang chờ bạn nhận ${hoursNote} tại:`,
    `📍 ${params.lockerName} — ${params.lockerAddress}${params.slotCode ? ` (${isPudo ? "Kệ" : "Ngăn"} ${params.slotCode})` : ""}`,
    `🔑 Mã OTP 6 số ${isPudo ? "đọc cho nhân viên quầy" : "mở tủ"}: ${params.recipientOtp}`,
    `⏰ Hạn chót giữ đồ miễn phí: ${deadlineText} (giờ VN)`,
    `🔗 Xem bản đồ & lấy hàng / ủy quyền nhận hộ: ${params.trackUrl}`,
  ].join("\n");
}
