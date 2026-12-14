// Operational Rules & Real Hanoi Transit Constants — UniWay Commercial Platform

export const PARCEL_LIMITS = {
  MAX_WEIGHT_KG: 2.0,
  MAX_LENGTH_CM: 35,
  MAX_WIDTH_CM: 25,
  MAX_HEIGHT_CM: 15,
  MIN_REWARD_VND: 18000,
  MAX_REWARD_VND: 25000,
  STUDENT_MONTHLY_PASS_VND: 140000, // Vé tháng ưu đãi HSSV Hanoi Metro hiện hành
  MIN_STUDENT_AGE: 18,
  HANDLING_TIME_MIN_LOW: 5,
  HANDLING_TIME_MIN_HIGH: 7,
  OVERDUE_LOCKER_HOURS: 24,
} as const;

export const TRANSIT_SCHEDULE = {
  operatingHours: "05:30 – 22:00",
  peakWindows: ["06:30 – 09:00", "16:30 – 19:30"],
  peakHeadwayMin: 6,
  offPeakHeadwayLabel: "10 – 15 phút",
} as const;

export interface HanoiCampusArea {
  key: string;
  name: string;
  shortName: string;
  universities: string[];
  busLines: string[];
  color: string;
}

export const HANOI_CAMPUS_AREAS: HanoiCampusArea[] = [
  {
    key: "Cầu Giấy – Xuân Thủy",
    name: "Khu vực Cầu Giấy – Xuân Thủy",
    shortName: "Cầu Giấy – Xuân Thủy",
    universities: [
      "ĐH Giao thông Vận tải (UTC)",
      "ĐH Quốc gia Hà Nội (VNU)",
      "ĐH Sư phạm Hà Nội (HNUE)",
      "ĐH Công nghiệp Hà Nội (HaUI)",
    ],
    busLines: ["07", "09", "20A", "24", "26", "27", "28", "32", "34", "49"],
    color: "#2563EB",
  },
  {
    key: "Hà Đông – Nguyễn Trãi",
    name: "Khu vực Hà Đông – Nguyễn Trãi",
    shortName: "Hà Đông – Nguyễn Trãi",
    universities: [
      "ĐH Khoa học Tự nhiên (HUS)",
      "ĐH KHXH&NV (USSH)",
      "ĐH Hà Nội (HANU)",
      "ĐH Kiến trúc Hà Nội (HAU)",
      "HV Công nghệ Bưu chính Viễn thông (PTIT)",
    ],
    busLines: ["01", "02", "19", "21A", "27", "29", "BRT01"],
    color: "#10B981",
  },
  {
    key: "Bách – Kinh – Xây",
    name: "Khu vực Bách – Kinh – Xây",
    shortName: "Bách – Kinh – Xây",
    universities: [
      "ĐH Bách khoa Hà Nội (HUST)",
      "ĐH Kinh tế Quốc dân (NEU)",
      "ĐH Xây dựng Hà Nội (HUCE)",
    ],
    busLines: ["03A", "08A", "18", "21A", "25", "26", "28", "31", "32", "35A", "44"],
    color: "#F59E0B",
  },
  {
    key: "Đống Đa – Chùa Bộc – Láng",
    name: "Khu vực Đống Đa – Chùa Bộc – Láng",
    shortName: "Đống Đa – Chùa Bộc – Láng",
    universities: [
      "Học viện Ngân hàng (BA)",
      "ĐH Thủy lợi (TLU)",
      "ĐH Ngoại thương (FTU)",
      "Học viện Ngoại giao (DAV)",
    ],
    busLines: ["09", "12", "16", "24", "26", "27", "35A"],
    color: "#8B5CF6",
  },
];

export const CAMPUS_AREA_MAP: Record<string, HanoiCampusArea> = Object.fromEntries(
  HANOI_CAMPUS_AREAS.map((a) => [a.key, a])
);

export const ORDER_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  CREATED: { label: "Mới tạo (Chờ nạp tủ)", color: "bg-slate-100 text-slate-700" },
  DEPOSITED_ORIGIN: { label: "Đã nạp tủ đi · Chờ SV nhận", color: "bg-blue-100 text-blue-700" },
  MATCHED: { label: "SV đã nhận · Đang tới tủ đi", color: "bg-indigo-100 text-indigo-700" },
  PICKED_UP: { label: "SV đã lấy hàng & chụp tem", color: "bg-amber-100 text-amber-800" },
  IN_TRANSIT: { label: "Đang vận chuyển xanh", color: "bg-purple-100 text-purple-700" },
  REROUTING_FALLBACK: { label: "Đang chuyển sang tủ dự phòng", color: "bg-orange-100 text-orange-800" },
  DROPPED_OFF_DEST: { label: "Đã nạp tủ đích · Chờ khách lấy", color: "bg-emerald-100 text-emerald-700" },
  COMPLETED: { label: "Hoàn tất giao nhận", color: "bg-green-100 text-green-800" },
  REJECTED_AT_PICKUP: { label: "SV từ chối tại tủ đi (0 phạt)", color: "bg-orange-100 text-orange-800" },
  INCIDENT: { label: "Đang xử lý tranh chấp / Bảo vệ", color: "bg-red-100 text-red-700" },
  CANCELLED: { label: "Đã hủy", color: "bg-zinc-100 text-zinc-600" },
};

export const INCIDENT_TYPE_LABELS: Record<string, string> = {
  LOCKER_FAULT: "Lỗi kỹ thuật tủ Smart Locker",
  DAMAGED_SEAL: "Hư hại / Rách tem niêm phong VOID",
  INNER_DAMAGE: "Vỡ / Hư hại sản phẩm bên trong",
  WET_BOX: "Vỏ hộp móp / Ẩm ướt nước mưa",
  REJECTED_AT_PICKUP: "Phát hiện lỗi vỏ/tem tại tủ đi",
  PARCEL_LOST: "Thất lạc kiện hàng",
  PROHIBITED_SUSPECT: "Cảnh báo danh mục hàng cấm",
  WEATHER_EMERGENCY: "Sự cố thời tiết / Va chạm dọc đường",
  DELAY_TRANSIT: "Chậm chuyến giao hàng",
};

export function calculateRewardAndFee(params: {
  transitMode: "METRO" | "BUS";
  stationCount: number;
  weightKg: number;
  peakLevel: "PEAK" | "OFF_PEAK";
}): {
  rewardVnd: number;
  merchantFeeVnd: number;
  motorbikeCompareVnd: number;
  co2SavedKg: number;
} {
  let reward = 18000;
  reward += Math.min(4, Math.max(0, params.stationCount - 2)) * 1000;
  if (params.peakLevel === "PEAK") reward += 2000;
  if (params.weightKg > 1.2) reward += 1000;
  reward = Math.min(PARCEL_LIMITS.MAX_REWARD_VND, Math.max(PARCEL_LIMITS.MIN_REWARD_VND, reward));

  // Platform + Smart Locker + Insurance fee (+4,000 VNĐ)
  const merchantFeeVnd = reward + 4000;
  // Traditional motorbike courier in Hanoi is ~28-35% more expensive
  const motorbikeCompareVnd = Math.round((merchantFeeVnd * 1.42) / 1000) * 1000;
  // CO2 avoided compared to dedicated motorbike delivery
  const co2SavedKg = Number((0.28 + Math.min(8, params.stationCount) * 0.045).toFixed(2));

  return { rewardVnd: reward, merchantFeeVnd, motorbikeCompareVnd, co2SavedKg };
}
