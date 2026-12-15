// Real-World Hanoi Student Public-Transit Advisory & Campus Route Presets
// Pure Client + Server module (always evaluates in Asia/Ho_Chi_Minh UTC+7).

import { PARCEL_LIMITS } from "./hanoi-constants";

export type HanoiTransitPhase =
  | "EARLY_MORNING"
  | "MORNING_PEAK"
  | "OFF_PEAK"
  | "EVENING_PEAK"
  | "LAST_TRAIN_WARNING"
  | "OVERNIGHT_CLOSED";

export interface HanoiTransitAdvisory {
  phase: HanoiTransitPhase;
  clockVi: string;
  isOperating: boolean;
  isPeak: boolean;
  isLastTrainWindow: boolean;
  recommendLightParcel: boolean;
  badgeLabel: string;
  tone: "emerald" | "amber" | "rose" | "blue";
  studentHeadline: string;
  studentTip: string;
  merchantTip: string;
}

/**
 * Computes real-time Hanoi Metro (2A, 3) & Hanoi Bus operating status in UTC+7 (`05:30–22:00`).
 */
export function getHanoiTransitAdvisory(now: Date = new Date()): HanoiTransitAdvisory {
  const vnDate = new Date(now.getTime() + 7 * 3600 * 1000);
  const h = vnDate.getUTCHours();
  const m = vnDate.getUTCMinutes();
  const totalMin = h * 60 + m;
  const clockVi = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

  // 22:00 -> 05:29: Overnight closed (trains & buses stopped; 24/7 smart lockers remain open)
  if (totalMin >= 22 * 60 || totalMin < 5 * 60 + 30) {
    return {
      phase: "OVERNIGHT_CLOSED",
      clockVi,
      isOperating: false,
      isPeak: false,
      isLastTrainWindow: false,
      recommendLightParcel: false,
      badgeLabel: `${clockVi} · Tàu nghỉ đêm (mở bến 05:30)`,
      tone: "amber",
      studentHeadline: "Tàu Metro & xe buýt Hà Nội đã nghỉ đêm (hoạt động 05:30 – 22:00)",
      studentTip:
        "Bạn có thể xem trước đơn và lưu lịch đi học sáng mai — tuyệt đối không dùng xe máy đi giao riêng để giữ chuẩn an toàn & giao thông xanh.",
      merchantTip:
        "Ngoài giờ tàu chạy (22:00–05:30): Cửa hàng vẫn nạp hàng vào Tủ khóa 24/7 bình thường; đơn sẽ được đẩy ưu tiên cho ca sinh viên đi học sáng sớm từ 05:30.",
    };
  }

  // 21:30 -> 21:59: Last train warning (30 mins before 22:00 terminal close)
  if (totalMin >= 21 * 60 + 30) {
    return {
      phase: "LAST_TRAIN_WARNING",
      clockVi,
      isOperating: true,
      isPeak: false,
      isLastTrainWindow: true,
      recommendLightParcel: true,
      badgeLabel: `${clockVi} · Sắp đóng bến 22:00`,
      tone: "rose",
      studentHeadline: "Cảnh báo chuyến cuối: Hanoi Metro đóng bến lúc 22:00",
      studentTip:
        "Chỉ nhận đơn ngắn nếu bạn đang đứng sẵn tại ga đi và chắc chắn kịp chuyến tàu cuối trước 22:00.",
      merchantTip:
        "Sắp tới 22:00 đóng bến Metro: Đơn nạp tủ thời điểm này có thể được giao vào ca đi học sáng sớm hôm sau.",
    };
  }

  // 06:30 -> 09:00: Morning rush hour
  if (totalMin >= 6 * 60 + 30 && totalMin <= 9 * 60) {
    return {
      phase: "MORNING_PEAK",
      clockVi,
      isOperating: true,
      isPeak: true,
      isLastTrainWindow: false,
      recommendLightParcel: true,
      badgeLabel: `${clockVi} · Cao điểm sáng (6p/chuyến)`,
      tone: "amber",
      studentHeadline: "Giờ cao điểm đi học sáng (06:30–09:00) · Tàu giãn cách 6 phút",
      studentTip:
        "Khoang tàu & xe buýt đông: ưu tiên lọc kiện gọn nhẹ ≤ 1,2 kg, bỏ hoàn toàn trong ba lô và đeo ba lô phía trước ngực để lên xuống ga nhanh, kịp giờ vào lớp.",
      merchantTip:
        "Đang là giờ cao điểm sinh viên tới trường (06:30–09:00): các kiện gọn nhẹ ≤ 1,2 kg dọc trục Cầu Giấy, Xuân Thủy, Nguyễn Trãi ghép sinh viên nhanh nhất.",
    };
  }

  // 16:30 -> 19:30: Evening rush hour
  if (totalMin >= 16 * 60 + 30 && totalMin <= 19 * 60 + 30) {
    return {
      phase: "EVENING_PEAK",
      clockVi,
      isOperating: true,
      isPeak: true,
      isLastTrainWindow: false,
      recommendLightParcel: true,
      badgeLabel: `${clockVi} · Cao điểm chiều (6p/chuyến)`,
      tone: "amber",
      studentHeadline: "Giờ cao điểm tan học chiều (16:30–19:30) · Tàu giãn cách 6 phút",
      studentTip:
        "Lượng sinh viên tan học đông: nên chọn đơn ≤ 1,2 kg gọn ba lô đeo trước ngực để không vướng cửa soát vé.",
      merchantTip:
        "Đang là khung tan học chiều (16:30–19:30): mật độ sinh viên chiều về từ các cụm Đại học rất cao.",
    };
  }

  // 05:30 -> 06:29: Early morning opening
  if (totalMin < 6 * 60 + 30) {
    return {
      phase: "EARLY_MORNING",
      clockVi,
      isOperating: true,
      isPeak: false,
      isLastTrainWindow: false,
      recommendLightParcel: false,
      badgeLabel: `${clockVi} · Đầu ca sáng thoáng`,
      tone: "emerald",
      studentHeadline: "Tàu Metro & xe buýt vừa mở bến sáng (05:30)",
      studentTip: "Khoang tàu thoáng, rất thuận tiện nhận các đơn nạp tủ đêm qua cho ca học tiết 1.",
      merchantTip: "Tàu điện & xe buýt đã mở bến sáng — sẵn sàng ghép chuyến.",
    };
  }

  // Off-peak daytime / evening (09:01–16:29 & 19:31–21:29)
  return {
    phase: "OFF_PEAK",
    clockVi,
    isOperating: true,
    isPeak: false,
    isLastTrainWindow: false,
    recommendLightParcel: false,
    badgeLabel: `${clockVi} · Giờ thoáng tàu/xe`,
    tone: "emerald",
    studentHeadline: "Khung giờ thoáng tàu/xe (giãn cách 10–15 phút/chuyến)",
    studentTip:
      "Khoang tàu rộng rãi — thời điểm lý tưởng để gộp 2–3 đơn cùng tuyến (tổng ≤ 2,0 kg) nhân đôi thu nhập giữa các ca học.",
    merchantTip:
      "Khung giờ thấp điểm thông thoáng — sinh viên dễ dàng ghép chuỗi 2–3 đơn cùng tuyến với cước tiết kiệm.",
  };
}

export function estimateStudentCommuteImpact(params: {
  transitMode: string;
  stationCount?: number;
  extraTimeMin: number;
  rewardVnd: number;
}) {
  const stops = Math.max(1, params.stationCount ?? 4);
  const inVehicleMin = Math.round(stops * (params.transitMode === "METRO" ? 2.5 : 4.5));
  const lockerHandlingMin = Math.max(4, params.extraTimeMin || 5);
  const totalEstimatedMin = inVehicleMin + lockerHandlingMin;
  const metroPassSharePct = Math.min(
    100,
    Math.round((params.rewardVnd / PARCEL_LIMITS.STUDENT_MONTHLY_PASS_VND) * 100)
  );

  return {
    inVehicleMin,
    lockerHandlingMin,
    totalEstimatedMin,
    metroPassSharePct,
  };
}

export interface HanoiStudentRoutePreset {
  id: string;
  shortTitle: string;
  campusNote: string;
  mode: "METRO" | "BUS";
  lineCode: string;
  originCode: string;
  destCode: string;
  daysOfWeek: string[];
  scheduleSlot: string;
  isPeakHour: boolean;
}

export const HANOI_STUDENT_ROUTE_PRESETS: HanoiStudentRoutePreset[] = [
  {
    id: "nhon-vnu",
    shortTitle: "Nhổn (HaUI) → ĐHQGHN / Sư phạm",
    campusNote: "Metro 3 · S1 → S6",
    mode: "METRO",
    lineCode: "3",
    originCode: "S1",
    destCode: "S6",
    daysOfWeek: ["T2", "T3", "T4", "T5", "T6"],
    scheduleSlot: "06:45–08:15",
    isPeakHour: true,
  },
  {
    id: "nhon-utc",
    shortTitle: "Nhổn → ĐH GTVT / Cầu Giấy",
    campusNote: "Metro 3 · S1 → S8",
    mode: "METRO",
    lineCode: "3",
    originCode: "S1",
    destCode: "S8",
    daysOfWeek: ["T2", "T4", "T6"],
    scheduleSlot: "06:45–08:15",
    isPeakHour: true,
  },
  {
    id: "catlinh-hus",
    shortTitle: "Cát Linh → ĐH KHTN & Nhân văn",
    campusNote: "Metro 2A · C01 → C05",
    mode: "METRO",
    lineCode: "2A",
    originCode: "C01",
    destCode: "C05",
    daysOfWeek: ["T2", "T3", "T4", "T5", "T6"],
    scheduleSlot: "06:45–08:15",
    isPeakHour: true,
  },
  {
    id: "hanu-catlinh",
    shortTitle: "ĐH Hà Nội / PTIT → Cát Linh",
    campusNote: "Metro 2A chiều về · C07 → C01",
    mode: "METRO",
    lineCode: "2A",
    originCode: "C07",
    destCode: "C01",
    daysOfWeek: ["T2", "T4", "T6"],
    scheduleSlot: "16:45–18:30",
    isPeakHour: true,
  },
  {
    id: "yennghia-catlinh",
    shortTitle: "Bến xe Yên Nghĩa → Cát Linh",
    campusNote: "Metro 2A toàn tuyến · C12 → C01",
    mode: "METRO",
    lineCode: "2A",
    originCode: "C12",
    destCode: "C01",
    daysOfWeek: ["T2", "T3", "T5"],
    scheduleSlot: "06:45–08:15",
    isPeakHour: true,
  },
  {
    id: "utc-hust-bus",
    shortTitle: "Cầu Giấy (ĐH GTVT) → Bách – Kinh – Xây",
    campusNote: "Xe buýt 26 / 32 · Liên cụm trường",
    mode: "BUS",
    lineCode: "26",
    originCode: "BUS_CG",
    destCode: "BUS_HUST",
    daysOfWeek: ["T3", "T5", "T7"],
    scheduleSlot: "12:15–13:45",
    isPeakHour: false,
  },
];
