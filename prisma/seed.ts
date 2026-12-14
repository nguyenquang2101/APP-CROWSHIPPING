import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { calculateRewardAndFee } from "../src/lib/hanoi-constants";
import { PROVIDER_METADATA, type LockerProviderCode, type StationIntegrationMode } from "../src/lib/lockers/types";
import { encryptAccessCode } from "../src/lib/lockers/vault";

const prisma = new PrismaClient();

function resolveStationProvider(code: string): {
  provider: LockerProviderCode;
  integrationMode: StationIntegrationMode;
  slotFeeVnd: number;
  providerInstructions: string;
} {
  const pudoCodes = new Set(["BUS_CG", "BUS_HUST", "BUS_NEU", "BUS_HANU"]);
  const vnpostCodes = new Set([
    "S2",
    "S3",
    "S5",
    "S6",
    "S8",
    "BUS_XUANTHUY",
    "BUS_NHON",
    "BUS_FTU",
    "BUS_HVNH",
  ]);
  const santaCodes = new Set([
    "C07",
    "C08",
    "C10",
    "C11",
    "BUS_HUS",
    "BUS_HUCE",
    "BUS_LONGBIEN",
  ]);
  const viettelByolCodes = new Set(["C01", "C03", "C05", "S4", "S7"]);

  if (pudoCodes.has(code)) {
    return {
      provider: "UNIWAY_PUDO",
      integrationMode: "PUDO_COUNTER",
      slotFeeVnd: PROVIDER_METADATA.UNIWAY_PUDO.defaultSlotFeeVnd,
      providerInstructions: PROVIDER_METADATA.UNIWAY_PUDO.defaultInstructions,
    };
  }
  if (vnpostCodes.has(code)) {
    return {
      provider: "VNPOST_POSTSMART",
      integrationMode: "PASSTHROUGH_BYOL",
      slotFeeVnd: PROVIDER_METADATA.VNPOST_POSTSMART.defaultSlotFeeVnd,
      providerInstructions: PROVIDER_METADATA.VNPOST_POSTSMART.defaultInstructions,
    };
  }
  if (santaCodes.has(code)) {
    return {
      provider: "SANTAPOCKET",
      integrationMode: "PASSTHROUGH_BYOL",
      slotFeeVnd: PROVIDER_METADATA.SANTAPOCKET.defaultSlotFeeVnd,
      providerInstructions: PROVIDER_METADATA.SANTAPOCKET.defaultInstructions,
    };
  }
  return {
    provider: "VIETTEL_SMARTBOX",
    integrationMode: viettelByolCodes.has(code) ? "PASSTHROUGH_BYOL" : "PARTNER_API",
    slotFeeVnd: PROVIDER_METADATA.VIETTEL_SMARTBOX.defaultSlotFeeVnd,
    providerInstructions: PROVIDER_METADATA.VIETTEL_SMARTBOX.defaultInstructions,
  };
}

function resolveStationWayfinding(
  item: LockerSeed,
  integrationMode: StationIntegrationMode
): { landmarkPhotoUrl: string; walkingHint: string } {
  const customHints: Record<string, string> = {
    C01: "Cửa ra B tầng 1 Ga Cát Linh (hướng phố Hào Nam), cạnh thang cuốn xuống, cách cổng soát vé 20m.",
    C02: "Sảnh tầng 1 Ga La Thành phía đường Hoàng Cầu, sát cột thang máy lối xuống vỉa hè.",
    C03: "Cửa ra A Ga Thái Hà (ngã tư Hoàng Cầu – Thái Hà), cạnh mái che đón buýt 15m.",
    C04: "Lối ra cầu thang bộ Ga Láng phía đường Láng, cách cổng soát vé 18m bên tay phải.",
    C05: "Sảnh trung chuyển Ga Thượng Đình (cạnh lối đi bộ Royal City), sát trụ cột xanh tầng 1.",
    C06: "Cửa ra hướng Khuất Duy Tiến Ga Vành Đai 3, cạnh khu vực gửi xe sinh viên 20m.",
    C07: "Lối ra hướng ĐH Hà Nội Ga Phùng Khoang, bên phải thang cuốn tầng 1 cách cửa soát vé 25m.",
    C08: "Sảnh tầng 1 Ga Văn Quán phía đường Nguyễn Trãi, ngay cạnh cầu thang bộ xuống phố.",
    C09: "Cửa ra A Ga Hà Đông (đối diện chợ Hà Đông), cách cổng soát vé 20m cạnh ki-ốt bán vé.",
    C12: "Sảnh nối Bến xe Yên Nghĩa Ga C12, ngay bên trái cửa ra hướng bãi đón xe buýt.",
    S1: "Cửa ra phía ĐH Công nghiệp Ga Nhổn (S1), cạnh thang cuốn tầng 1 cách cổng soát vé 20m.",
    S6: "Cửa ra hướng ĐH Quốc gia & ĐH Sư phạm Ga ĐHQGHN (S6), sát thang máy tầng trệt 15m.",
    S8: "Cửa ra B Ga Cầu Giấy (hướng ĐH Giao thông Vận tải), cạnh thang cuốn tầng 1, cách cửa soát vé 20m.",
    BUS_CG: "Quầy ký gửi UniWay PUDO ngay cạnh nhà chờ ĐTC Cầu Giấy, đối diện cổng ĐH GTVT (đi bộ 25m).",
    BUS_HUST: "Quán Photo & Ký gửi Minh Tâm sát Cổng Parabol ĐH Bách khoa (Đại Cồ Việt), cách nhà chờ buýt 30m.",
    BUS_NEU: "Quầy ký gửi đối tác sát cổng Trần Đại Nghĩa ĐH Kinh tế Quốc dân, cách biển dừng buýt 20m.",
    BUS_HANU: "Quầy Photo đối tác UniWay ngay cạnh cổng chính ĐH Hà Nội (Km9 Nguyễn Trãi), đi bộ 25m.",
  };

  if (integrationMode === "PUDO_COUNTER") {
    return {
      landmarkPhotoUrl: "/demo/wayfinding-pudo-counter.svg",
      walkingHint:
        customHints[item.code] ||
        `Quầy ký gửi đối tác UniWay PUDO gần ${item.shortName} (${item.address}), có biển hiệu xanh ngay mặt đường.`,
    };
  }
  if (item.type === "METRO_2A") {
    return {
      landmarkPhotoUrl: "/demo/wayfinding-metro-2a.svg",
      walkingHint:
        customHints[item.code] ||
        `Sảnh tầng 1 ${item.name} (${item.address}), cạnh thang cuốn lối ra và cách cổng soát vé khoảng 20m.`,
    };
  }
  if (item.type === "METRO_3") {
    return {
      landmarkPhotoUrl: "/demo/wayfinding-metro-3.svg",
      walkingHint:
        customHints[item.code] ||
        `Sảnh tầng 1 ${item.name} (${item.address}), sát thang máy cửa ra hướng phố, đi bộ khoảng 15m.`,
    };
  }
  return {
    landmarkPhotoUrl: "/demo/wayfinding-bus-locker.svg",
    walkingHint:
      customHints[item.code] ||
      `Cụm tủ gửi đồ cạnh nhà chờ xe buýt ${item.shortName} (${item.address}), cách biển dừng buýt khoảng 10m.`,
  };
}

// ============================================================================
// 1. REAL HANOI TRANSIT NETWORK (20 COMMERCIAL METRO STATIONS + 4 UPCOMING + 12 BUS HUBS)
// ============================================================================

interface LockerSeed {
  code: string;
  name: string;
  shortName: string;
  type: "METRO_2A" | "METRO_3" | "BUS_HUB";
  lineCode: "2A" | "3" | "BUS";
  stationOrder?: number;
  areaName: string;
  address: string;
  district: string;
  nearbyUniversities: string;
  busLines: string;
  lat: number;
  lng: number;
  totalSlots: number;
  status?: "ACTIVE" | "MAINTENANCE" | "UPCOMING";
}

const AREA_1 = "Cầu Giấy – Xuân Thủy";
const AREA_2 = "Hà Đông – Nguyễn Trãi";
const AREA_3 = "Bách – Kinh – Xây";
const AREA_4 = "Đống Đa – Chùa Bộc – Láng";

const METRO_2A_STATIONS: LockerSeed[] = [
  {
    code: "C01",
    name: "Ga Cát Linh (Tuyến 2A)",
    shortName: "Cát Linh",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 1,
    areaName: AREA_4,
    address: "167 Hào Nam, Ô Chợ Dừa",
    district: "Đống Đa",
    nearbyUniversities: "ĐH Mỹ thuật Công nghiệp, HV Âm nhạc QG, HV Ngân hàng",
    busLines: "09, 22A, 23, 25, 38, 49, BRT01",
    lat: 21.0285,
    lng: 105.8266,
    totalSlots: 20,
  },
  {
    code: "C02",
    name: "Ga La Thành (Tuyến 2A)",
    shortName: "La Thành",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 2,
    areaName: AREA_4,
    address: "Phố Hoàng Cầu – Đê La Thành",
    district: "Đống Đa",
    nearbyUniversities: "ĐH Văn hóa Hà Nội, ĐH Mỹ thuật Công nghiệp",
    busLines: "12, 25, 30, 49",
    lat: 21.0218,
    lng: 105.8235,
    totalSlots: 16,
  },
  {
    code: "C03",
    name: "Ga Thái Hà (Tuyến 2A)",
    shortName: "Thái Hà",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 3,
    areaName: AREA_4,
    address: "Ngã tư Hoàng Cầu – Thái Hà",
    district: "Đống Đa",
    nearbyUniversities: "ĐH Thủy lợi, HV Ngân hàng, ĐH Công đoàn",
    busLines: "09, 12, 18, 21A, 26, 35A",
    lat: 21.0145,
    lng: 105.8199,
    totalSlots: 18,
  },
  {
    code: "C04",
    name: "Ga Láng (Tuyến 2A)",
    shortName: "Láng",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 4,
    areaName: AREA_4,
    address: "Đường Láng – Cầu vượt Ngã Tư Sở",
    district: "Đống Đa",
    nearbyUniversities: "ĐH Thủy lợi, HV Ngân hàng, ĐH Ngoại thương",
    busLines: "09, 16, 24, 27, 29",
    lat: 21.0063,
    lng: 105.8167,
    totalSlots: 20,
  },
  {
    code: "C05",
    name: "Ga Thượng Đình (Tuyến 2A)",
    shortName: "Thượng Đình",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 5,
    areaName: AREA_2,
    address: "235 Nguyễn Trãi, Thượng Đình",
    district: "Thanh Xuân",
    nearbyUniversities: "ĐH Khoa học Tự nhiên (HUS), ĐH KHXH&NV (USSH)",
    busLines: "01, 02, 19, 21A, 27, 29",
    lat: 20.9978,
    lng: 105.8104,
    totalSlots: 20,
  },
  {
    code: "C06",
    name: "Ga Vành Đai 3 (Tuyến 2A)",
    shortName: "Vành Đai 3",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 6,
    areaName: AREA_2,
    address: "Nút giao Nguyễn Trãi – Khuất Duy Tiến",
    district: "Thanh Xuân",
    nearbyUniversities: "ĐH Khoa học Tự nhiên, ĐH Hà Nội",
    busLines: "01, 02, 19, 21A, 22B, 27, 29",
    lat: 20.9911,
    lng: 105.8022,
    totalSlots: 18,
  },
  {
    code: "C07",
    name: "Ga Phùng Khoang (Tuyến 2A)",
    shortName: "Phùng Khoang",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 7,
    areaName: AREA_2,
    address: "Km9 Nguyễn Trãi – Phùng Khoang",
    district: "Nam Từ Liêm",
    nearbyUniversities: "ĐH Hà Nội (HANU), ĐH Kiến trúc HN, HV CNBCVT (PTIT)",
    busLines: "01, 02, 19, 21A, 27, 29",
    lat: 20.9852,
    lng: 105.7927,
    totalSlots: 20,
  },
  {
    code: "C08",
    name: "Ga Văn Quán (Tuyến 2A)",
    shortName: "Văn Quán",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 8,
    areaName: AREA_2,
    address: "Đường Trần Phú – KĐT Văn Quán",
    district: "Hà Đông",
    nearbyUniversities: "HV CNBCVT (PTIT), ĐH Kiến trúc HN, HV An ninh ND",
    busLines: "01, 02, 19, 21A, 27",
    lat: 20.9786,
    lng: 105.7848,
    totalSlots: 18,
  },
  {
    code: "C09",
    name: "Ga Hà Đông (Tuyến 2A)",
    shortName: "Hà Đông",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 9,
    areaName: AREA_2,
    address: "Đường Quang Trung – Cầu Trắng",
    district: "Hà Đông",
    nearbyUniversities: "ĐH Đại Nam, KTX sinh viên Hà Đông",
    busLines: "01, 02, 21A, 27, 37, BRT01",
    lat: 20.9718,
    lng: 105.777,
    totalSlots: 20,
  },
  {
    code: "C10",
    name: "Ga La Khê (Tuyến 2A)",
    shortName: "La Khê",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 10,
    areaName: AREA_2,
    address: "Quang Trung – Ngã tư Lê Trọng Tấn",
    district: "Hà Đông",
    nearbyUniversities: "Khu dân cư & SV La Khê – Văn Phú",
    busLines: "01, 02, 21A, 27, BRT01",
    lat: 20.9648,
    lng: 105.7688,
    totalSlots: 16,
  },
  {
    code: "C11",
    name: "Ga Văn Khê (Tuyến 2A)",
    shortName: "Văn Khê",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 11,
    areaName: AREA_2,
    address: "Quang Trung – Phú La",
    district: "Hà Đông",
    nearbyUniversities: "ĐH Kiểm sát Hà Nội, KĐT Văn Khê",
    busLines: "01, 02, 21A, 27, BRT01",
    lat: 20.9577,
    lng: 105.7595,
    totalSlots: 16,
  },
  {
    code: "C12",
    name: "Ga Yên Nghĩa (Tuyến 2A)",
    shortName: "Yên Nghĩa",
    type: "METRO_2A",
    lineCode: "2A",
    stationOrder: 12,
    areaName: AREA_2,
    address: "QL6 – Bến xe Yên Nghĩa",
    district: "Hà Đông",
    nearbyUniversities: "ĐH Phenikaa, ĐH Đại Nam, Cửa ngõ Tây Nam",
    busLines: "01, 02, 21A, 27, 37, BRT01",
    lat: 20.9498,
    lng: 105.7495,
    totalSlots: 20,
  },
];

const METRO_3_STATIONS: LockerSeed[] = [
  {
    code: "S1",
    name: "Ga Nhổn (Tuyến số 3)",
    shortName: "Nhổn",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 1,
    areaName: AREA_1,
    address: "QL32 – Minh Khai, Bắc Từ Liêm",
    district: "Bắc Từ Liêm",
    nearbyUniversities: "ĐH Công nghiệp Hà Nội (HaUI), ĐH Thành Đô",
    busLines: "20A, 29, 32, 49",
    lat: 21.0537,
    lng: 105.7351,
    totalSlots: 20,
  },
  {
    code: "S2",
    name: "Ga Minh Khai (Tuyến số 3)",
    shortName: "Minh Khai",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 2,
    areaName: AREA_1,
    address: "QL32 – Phường Minh Khai",
    district: "Bắc Từ Liêm",
    nearbyUniversities: "ĐH Công nghiệp HN (Cơ sở 1 & 2)",
    busLines: "20A, 29, 32, 49",
    lat: 21.051,
    lng: 105.7463,
    totalSlots: 16,
  },
  {
    code: "S3",
    name: "Ga Phú Diễn (Tuyến số 3)",
    shortName: "Phú Diễn",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 3,
    areaName: AREA_1,
    address: "Đường Cầu Diễn – Phú Diễn",
    district: "Bắc Từ Liêm",
    nearbyUniversities: "ĐH Tài nguyên & Môi trường HN",
    busLines: "20A, 29, 32, 49",
    lat: 21.0458,
    lng: 105.7582,
    totalSlots: 16,
  },
  {
    code: "S4",
    name: "Ga Cầu Diễn (Tuyến số 3)",
    shortName: "Cầu Diễn",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 4,
    areaName: AREA_1,
    address: "Đường Hồ Tùng Mậu – Cầu Diễn",
    district: "Nam Từ Liêm",
    nearbyUniversities: "ĐH Đông Á, CĐ FPT Polytechnic, ĐH Thương mại",
    busLines: "20A, 26, 29, 32, 49",
    lat: 21.0414,
    lng: 105.7662,
    totalSlots: 18,
  },
  {
    code: "S5",
    name: "Ga Lê Đức Thọ (Tuyến số 3)",
    shortName: "Lê Đức Thọ",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 5,
    areaName: AREA_1,
    address: "Hồ Tùng Mậu – Ngã tư Lê Đức Thọ",
    district: "Cầu Giấy",
    nearbyUniversities: "ĐH Thương mại (TMU), ĐH Sân khấu Điện ảnh",
    busLines: "20A, 26, 29, 32, 34, 49",
    lat: 21.0378,
    lng: 105.7758,
    totalSlots: 18,
  },
  {
    code: "S6",
    name: "Ga Đại học Quốc gia Hà Nội (Tuyến số 3)",
    shortName: "ĐH Quốc gia HN",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 6,
    areaName: AREA_1,
    address: "144 Xuân Thủy, Dịch Vọng Hậu",
    district: "Cầu Giấy",
    nearbyUniversities: "ĐH Quốc gia HN (VNU), ĐH Sư phạm HN (HNUE), HV Báo chí",
    busLines: "07, 09, 20A, 26, 27, 32, 34, 49",
    lat: 21.0366,
    lng: 105.7834,
    totalSlots: 20,
  },
  {
    code: "S7",
    name: "Ga Chùa Hà (Tuyến số 3)",
    shortName: "Chùa Hà",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 7,
    areaName: AREA_1,
    address: "Đường Cầu Giấy – Chùa Hà",
    district: "Cầu Giấy",
    nearbyUniversities: "HV Báo chí & Tuyên truyền, ĐH Thủ đô Hà Nội",
    busLines: "07, 09, 20A, 24, 26, 27, 28, 32, 34, 49",
    lat: 21.0352,
    lng: 105.7942,
    totalSlots: 18,
  },
  {
    code: "S8",
    name: "Ga Cầu Giấy (Tuyến số 3)",
    shortName: "Cầu Giấy",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 8,
    areaName: AREA_1,
    address: "Số 3 Cầu Giấy, Láng Thượng (Cạnh ĐH Giao thông Vận tải)",
    district: "Cầu Giấy",
    nearbyUniversities: "ĐH Giao thông Vận tải (UTC), ĐH Ngoại thương, HV Ngoại giao",
    busLines: "07, 09, 20A, 24, 26, 27, 28, 32, 34, 49",
    lat: 21.0294,
    lng: 105.8035,
    totalSlots: 20,
  },
  // 4 Underground stations NOT yet in commercial operation — marked UPCOMING
  {
    code: "S9",
    name: "Ga Kim Mã (Ngầm · Sắp mở rộng)",
    shortName: "Kim Mã",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 9,
    areaName: AREA_4,
    address: "Phố Kim Mã, Ba Đình (Đoạn ngầm đang thi công)",
    district: "Ba Đình",
    nearbyUniversities: "ĐH RMIT HN, HV Hành chính QG",
    busLines: "09, 25, 32, 34, 38",
    lat: 21.0308,
    lng: 105.8142,
    totalSlots: 0,
    status: "UPCOMING",
  },
  {
    code: "S10",
    name: "Ga Cát Linh Ngầm (Tuyến 3 · Sắp mở rộng)",
    shortName: "Cát Linh (T3)",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 10,
    areaName: AREA_4,
    address: "Cát Linh – Giảng Võ (Đoạn ngầm đang thi công)",
    district: "Đống Đa",
    nearbyUniversities: "Kết nối trung chuyển Tuyến 2A",
    busLines: "09, 22A, 25, 38, BRT01",
    lat: 21.0281,
    lng: 105.8272,
    totalSlots: 0,
    status: "UPCOMING",
  },
  {
    code: "S11",
    name: "Ga Văn Miếu (Ngầm · Sắp mở rộng)",
    shortName: "Văn Miếu",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 11,
    areaName: AREA_4,
    address: "Quốc Tử Giám – Văn Miếu (Đoạn ngầm đang thi công)",
    district: "Đống Đa",
    nearbyUniversities: "Khu Văn Miếu – Quốc Tử Giám",
    busLines: "02, 23, 38",
    lat: 21.0273,
    lng: 105.8357,
    totalSlots: 0,
    status: "UPCOMING",
  },
  {
    code: "S12",
    name: "Ga Hà Nội (Ngầm · Sắp mở rộng)",
    shortName: "Ga Hà Nội",
    type: "METRO_3",
    lineCode: "3",
    stationOrder: 12,
    areaName: AREA_3,
    address: "120 Lê Duẩn, Hoàn Kiếm (Đoạn ngầm đang thi công)",
    district: "Hoàn Kiếm",
    nearbyUniversities: "ĐH Mỹ thuật VN, ĐH Dược HN",
    busLines: "01, 03A, 11, 32, 34, 40",
    lat: 21.0243,
    lng: 105.8414,
    totalSlots: 0,
    status: "UPCOMING",
  },
];

const BUS_HUB_LOCKERS: LockerSeed[] = [
  // Khu vực Cầu Giấy – Xuân Thủy
  {
    code: "BUS_CG",
    name: "Điểm trung chuyển Cầu Giấy",
    shortName: "ĐTC Cầu Giấy",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_1,
    address: "Số 3 Cầu Giấy, Láng Thượng",
    district: "Cầu Giấy",
    nearbyUniversities: "ĐH Giao thông Vận tải (UTC)",
    busLines: "07, 09, 20A, 24, 26, 27, 28, 32, 34, 49",
    lat: 21.0289,
    lng: 105.8042,
    totalSlots: 20,
  },
  {
    code: "BUS_XUANTHUY",
    name: "Trạm Buýt ĐH Quốc gia / ĐH Sư phạm (Xuân Thủy)",
    shortName: "Buýt Xuân Thủy",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_1,
    address: "136–144 Xuân Thủy, Cầu Giấy",
    district: "Cầu Giấy",
    nearbyUniversities: "ĐH Quốc gia HN (VNU), ĐH Sư phạm HN (HNUE)",
    busLines: "07, 09, 20A, 26, 27, 32, 34, 49",
    lat: 21.0369,
    lng: 105.7824,
    totalSlots: 18,
  },
  {
    code: "BUS_NHON",
    name: "Trạm trung chuyển Nhổn (ĐH Công nghiệp HN)",
    shortName: "ĐTC Nhổn",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_1,
    address: "298 Cầu Diễn – Cổng ĐH Công nghiệp Hà Nội",
    district: "Bắc Từ Liêm",
    nearbyUniversities: "ĐH Công nghiệp Hà Nội (HaUI)",
    busLines: "20A, 29, 32, 49",
    lat: 21.0532,
    lng: 105.7361,
    totalSlots: 18,
  },
  // Khu vực Hà Đông – Nguyễn Trãi
  {
    code: "BUS_KHTN",
    name: "Trạm Buýt ĐH KHTN & ĐH KHXH&NV (Nguyễn Trãi)",
    shortName: "Buýt KHTN–Nhân văn",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_2,
    address: "334–336 Nguyễn Trãi, Thanh Xuân",
    district: "Thanh Xuân",
    nearbyUniversities: "ĐH Khoa học Tự nhiên (HUS), ĐH KHXH&NV (USSH)",
    busLines: "01, 02, 19, 21A, 27, 29",
    lat: 20.9958,
    lng: 105.8082,
    totalSlots: 18,
  },
  {
    code: "BUS_HANU",
    name: "Trạm Buýt ĐH Hà Nội / ĐH Kiến trúc / HV CNBCVT",
    shortName: "Buýt HANU–PTIT",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_2,
    address: "Km9–Km10 Nguyễn Trãi, Thanh Xuân – Hà Đông",
    district: "Hà Đông",
    nearbyUniversities: "ĐH Hà Nội (HANU), ĐH Kiến trúc HN (HAU), HV CNBCVT (PTIT)",
    busLines: "01, 02, 19, 21A, 27, 29, BRT01",
    lat: 20.9885,
    lng: 105.7952,
    totalSlots: 20,
  },
  {
    code: "BUS_YENGHIA",
    name: "Bến xe Yên Nghĩa (Trạm Buýt & BRT01)",
    shortName: "BX Yên Nghĩa",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_2,
    address: "Bến xe khách Yên Nghĩa, QL6, Hà Đông",
    district: "Hà Đông",
    nearbyUniversities: "ĐH Phenikaa, ĐH Đại Nam",
    busLines: "01, 02, 21A, 27, BRT01",
    lat: 20.9502,
    lng: 105.7488,
    totalSlots: 16,
  },
  // Khu vực Bách – Kinh – Xây
  {
    code: "BUS_HUST",
    name: "Điểm dừng ĐH Bách khoa HN (Giải Phóng / Đại Cồ Việt)",
    shortName: "Buýt ĐH Bách khoa",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_3,
    address: "Số 1 Đại Cồ Việt – Cổng Parabol ĐH Bách khoa",
    district: "Hai Bà Trưng",
    nearbyUniversities: "ĐH Bách khoa Hà Nội (HUST)",
    busLines: "03A, 08A, 18, 21A, 25, 26, 28, 31, 32, 35A, 44",
    lat: 21.0046,
    lng: 105.8419,
    totalSlots: 20,
  },
  {
    code: "BUS_NEU",
    name: "Điểm dừng ĐH Kinh tế Quốc dân (Giải Phóng)",
    shortName: "Buýt ĐH KTQD",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_3,
    address: "207 Giải Phóng – Trần Đại Nghĩa, Đồng Tâm",
    district: "Hai Bà Trưng",
    nearbyUniversities: "ĐH Kinh tế Quốc dân (NEU)",
    busLines: "03A, 08A, 21A, 25, 28, 32",
    lat: 20.9999,
    lng: 105.8423,
    totalSlots: 18,
  },
  {
    code: "BUS_HUCE",
    name: "Điểm dừng ĐH Xây dựng Hà Nội (Giải Phóng)",
    shortName: "Buýt ĐH Xây dựng",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_3,
    address: "55 Giải Phóng, Đồng Tâm",
    district: "Hai Bà Trưng",
    nearbyUniversities: "ĐH Xây dựng Hà Nội (HUCE)",
    busLines: "03A, 08A, 18, 21A, 25, 26, 28, 31, 32, 35A, 44",
    lat: 21.003,
    lng: 105.8421,
    totalSlots: 16,
  },
  // Khu vực Đống Đa – Chùa Bộc – Láng
  {
    code: "BUS_HVNH",
    name: "Điểm dừng HV Ngân hàng / ĐH Thủy lợi (Chùa Bộc – Tây Sơn)",
    shortName: "Buýt Chùa Bộc",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_4,
    address: "12 Chùa Bộc – 175 Tây Sơn, Quang Trung",
    district: "Đống Đa",
    nearbyUniversities: "Học viện Ngân hàng (BA), ĐH Thủy lợi (TLU), ĐH Công đoàn",
    busLines: "09, 12, 16, 24, 26, 27, 35A",
    lat: 21.0079,
    lng: 105.8263,
    totalSlots: 20,
  },
  {
    code: "BUS_FTU",
    name: "Điểm dừng ĐH Ngoại thương / HV Ngoại giao (Chùa Láng)",
    shortName: "Buýt Chùa Láng",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_4,
    address: "91 Chùa Láng, Láng Thượng",
    district: "Đống Đa",
    nearbyUniversities: "ĐH Ngoại thương (FTU), Học viện Ngoại giao (DAV)",
    busLines: "09, 24, 26, 27",
    lat: 21.0231,
    lng: 105.8054,
    totalSlots: 18,
  },
  {
    code: "BUS_LONGBIEN",
    name: "Điểm trung chuyển Long Biên",
    shortName: "ĐTC Long Biên",
    type: "BUS_HUB",
    lineCode: "BUS",
    areaName: AREA_4,
    address: "Đường Yên Phụ – Điểm trung chuyển xe buýt Long Biên",
    district: "Ba Đình",
    nearbyUniversities: "Cửa ngõ kết nối khu vực Gia Lâm – Long Biên",
    busLines: "01, 03A, 08A, 14, 17, 22A, 31",
    lat: 21.0405,
    lng: 105.8492,
    totalSlots: 18,
  },
];

// ============================================================================
// 2. MAIN SEED EXECUTION
// ============================================================================

async function main() {
  console.log("🚀 Khởi tạo dữ liệu thương mại thực tế Hà Nội cho nền tảng UniWay...");

  await prisma.transitPulse.deleteMany();
  await prisma.aiAuditLog.deleteMany();
  await prisma.aiApprovalTask.deleteMany();
  await prisma.idempotencyRecord.deleteMany();
  await prisma.merchantWebhookLog.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.paymentOrder.deleteMany();
  await prisma.orderLocationPing.deleteMany();
  await prisma.orderMessage.deleteMany();
  await prisma.orderTrackingEvent.deleteMany();
  await prisma.orderCheckpoint.deleteMany();
  await prisma.orderLeg.deleteMany();
  await prisma.lockerAuditLog.deleteMany();
  await prisma.incidentReport.deleteMany();
  await prisma.walletTransaction.deleteMany();
  await prisma.order.deleteMany();
  await prisma.studentRoute.deleteMany();
  await prisma.lockerSlot.deleteMany();
  await prisma.smartLocker.deleteMany();
  await prisma.user.deleteMany();

  // --------------------------------------------------------------------------
  // A. SEED ALL SMART LOCKERS + INDIVIDUAL PHYSICAL SLOTS
  // --------------------------------------------------------------------------
  const allLockerSeeds: LockerSeed[] = [
    ...METRO_2A_STATIONS,
    ...METRO_3_STATIONS,
    ...BUS_HUB_LOCKERS,
  ];

  const lockerByCode: Record<string, string> = {};
  let totalSlotsCreated = 0;

  for (const item of allLockerSeeds) {
    const status = item.status ?? "ACTIVE";
    const smallCount = Math.floor(item.totalSlots / 2);
    const mediumCount = item.totalSlots - smallCount;
    const providerSpec = resolveStationProvider(item.code);
    const wayfinding = resolveStationWayfinding(item, providerSpec.integrationMode);

    const createdLocker = await prisma.smartLocker.create({
      data: {
        code: item.code,
        name: item.name,
        shortName: item.shortName,
        type: item.type,
        lineCode: item.lineCode,
        stationOrder: item.stationOrder ?? null,
        areaName: item.areaName,
        address: item.address,
        district: item.district,
        nearbyUniversities: item.nearbyUniversities,
        busLines: item.busLines,
        operatingHours: providerSpec.integrationMode === "PUDO_COUNTER" ? "07:00–21:30" : "05:30–22:00",
        peakHeadwayMin: 6,
        offPeakHeadwayMin: 12,
        lat: item.lat,
        lng: item.lng,
        totalSlots: item.totalSlots,
        availableSlots: item.totalSlots,
        smallSlotsAvail: smallCount,
        mediumSlotsAvail: mediumCount,
        provider: providerSpec.provider,
        integrationMode: providerSpec.integrationMode,
        slotFeeVnd: providerSpec.slotFeeVnd,
        providerInstructions: providerSpec.providerInstructions,
        landmarkPhotoUrl: wayfinding.landmarkPhotoUrl,
        walkingHint: wayfinding.walkingHint,
        status,
      },
    });

    lockerByCode[item.code] = createdLocker.id;

    if (status === "ACTIVE" && item.totalSlots > 0) {
      const slotRows = [];
      for (let i = 1; i <= smallCount; i++) {
        slotRows.push({
          lockerId: createdLocker.id,
          slotCode: `S${String(i).padStart(2, "0")}`,
          size: "S",
          status: "AVAILABLE",
        });
      }
      for (let i = 1; i <= mediumCount; i++) {
        slotRows.push({
          lockerId: createdLocker.id,
          slotCode: `M${String(i).padStart(2, "0")}`,
          size: "M",
          status: "AVAILABLE",
        });
      }
      await prisma.lockerSlot.createMany({ data: slotRows });
      totalSlotsCreated += slotRows.length;
    }
  }

  console.log(
    `✅ Đã nạp 12 ga Metro 2A + 8 ga Metro 3 thương mại (+4 ga ngầm sắp mở rộng) + 12 trạm Buýt (${totalSlotsCreated} ngăn tủ vật lý).`
  );

  // --------------------------------------------------------------------------
  // B. SEED COMMERCIAL DEMO ACCOUNTS & CAMPUS USERS
  // --------------------------------------------------------------------------
  const demoPasswordHash = await bcrypt.hash("Demo@1234", 10);

  const studentDemo = await prisma.user.create({
    data: {
      email: "sinhvien.demo@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Nguyễn Minh Quân",
      phoneMasked: "098***4521",
      role: "STUDENT",
      dob: new Date("2004-05-14"),
      universityName: "ĐH Giao thông Vận tải (UTC)",
      campusArea: AREA_1,
      studentCode: "221230456",
      studentCardUrl: "/demo/student-card-utc.svg",
      studentIdVerified: true,
      verificationStatus: "VERIFIED",
      isAvailable: true,
      walletBalance: 104000,
      pendingBalance: 22000,
      trustScore: 96,
      trustTier: "SILVER", // <= 1.000.000đ/đơn
      safeDeliveryStreak: 4, // 4/5 -> 1 more safe order awards +15.000đ streak bonus!
      referralCode: "UNI-QUAN24",
      totalCo2Saved: 2.52,
      completedOrders: 5,
      ratingAvg: 4.95,
      isDemoAccount: true,
    },
  });

  const merchantDemo = await prisma.user.create({
    data: {
      email: "shop.demo@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Trần Thảo Vy",
      phoneMasked: "091***8820",
      role: "MERCHANT",
      dob: new Date("1997-08-22"),
      campusArea: AREA_1,
      shopName: "Nhà sách & Văn phòng phẩm Cầu Giấy",
      shopAddress: "Số 18 Xuân Thủy, Cầu Giấy, Hà Nội",
      merchantApiKey: "uw_live_demo_cg_2026_9f8a7b6c5d4e",
      merchantWebhookSecret: "whsec_uniway_demo_cg_2026",
      walletBalance: 2450000,
      escrowBalance: 312000,
      isDemoAccount: true,
    },
  });

  const adminDemo = await prisma.user.create({
    data: {
      email: "admin@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Lê Hoàng Nam",
      phoneMasked: "090***1999",
      role: "ADMIN",
      dob: new Date("1991-03-10"),
      universityName: "Trung tâm Điều hành Vận hành UniWay Hà Nội",
      campusArea: AREA_1,
      studentIdVerified: true,
      verificationStatus: "VERIFIED",
      isDemoAccount: true,
    },
  });

  // PUDO Partner Counter Demo Account (Campus photocopy / café handover counter)
  const pudoDemo = await prisma.user.create({
    data: {
      email: "pudo@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Chị Minh Tâm",
      phoneMasked: "093***6618",
      role: "PUDO_PARTNER",
      dob: new Date("1989-07-15"),
      campusArea: AREA_3,
      shopName: "Quầy Photo & Ký gửi Minh Tâm (Cổng ĐH Bách khoa)",
      shopAddress: "Số 1 Đại Cồ Việt – Cổng Parabol ĐH Bách khoa, Hai Bà Trưng, Hà Nội",
      walletBalance: 186000,
      studentIdVerified: true,
      verificationStatus: "VERIFIED",
      isDemoAccount: true,
    },
  });

  // Bind campus PUDO partner counter stations to pudoDemo
  await prisma.smartLocker.updateMany({
    where: { integrationMode: "PUDO_COUNTER" },
    data: { partnerManagerId: pudoDemo.id },
  });

  await prisma.walletTransaction.createMany({
    data: [
      {
        userId: pudoDemo.id,
        type: "PUDO_COMMISSION",
        status: "COMPLETED",
        amountVnd: 2000,
        description: "Hoa hồng giữ & bàn giao quầy PUDO (Cổng ĐH Bách khoa · 1 lượt)",
      },
      {
        userId: pudoDemo.id,
        type: "PUDO_COMMISSION",
        status: "COMPLETED",
        amountVnd: 2000,
        description: "Hoa hồng giữ & bàn giao quầy PUDO (ĐTC Cầu Giấy · 1 lượt)",
      },
    ],
  });

  // Additional realistic students across 4 Hanoi areas + 2 pending KYC students
  const studentHaDong = await prisma.user.create({
    data: {
      email: "sv.hadong@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Phạm Thu Hà",
      phoneMasked: "097***3312",
      role: "STUDENT",
      dob: new Date("2005-02-18"),
      universityName: "ĐH Hà Nội (HANU)",
      campusArea: AREA_2,
      studentCode: "230701124",
      studentCardUrl: "/demo/student-card-utc.svg",
      studentIdVerified: true,
      verificationStatus: "VERIFIED",
      isAvailable: true,
      walletBalance: 286000,
      pendingBalance: 0,
      trustScore: 99,
      trustTier: "GOLD", // <= 2.000.000đ + giải ngân tức thì!
      safeDeliveryStreak: 3,
      referralCode: "UNI-HA25",
      totalCo2Saved: 6.45,
      completedOrders: 14,
      ratingAvg: 4.92,
    },
  });

  const studentBachKhoa = await prisma.user.create({
    data: {
      email: "sv.bachkhoa@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Đỗ Đức Anh",
      phoneMasked: "035***7741",
      role: "STUDENT",
      dob: new Date("2003-11-05"),
      universityName: "ĐH Bách khoa Hà Nội (HUST)",
      campusArea: AREA_3,
      studentCode: "20214512",
      studentCardUrl: "/demo/student-card-utc.svg",
      studentIdVerified: true,
      verificationStatus: "VERIFIED",
      isAvailable: true,
      walletBalance: 234000,
      pendingBalance: 21000,
      trustScore: 92,
      trustTier: "SILVER",
      safeDeliveryStreak: 2,
      referralCode: "UNI-ANH25",
      totalCo2Saved: 5.18,
      completedOrders: 11,
      ratingAvg: 4.88,
    },
  });

  const studentDongDa = await prisma.user.create({
    data: {
      email: "sv.dongda@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Vũ Khánh Linh",
      phoneMasked: "086***2209",
      role: "STUDENT",
      dob: new Date("2004-09-29"),
      universityName: "ĐH Ngoại thương (FTU)",
      campusArea: AREA_4,
      studentCode: "221111089",
      studentCardUrl: "/demo/student-card-utc.svg",
      studentIdVerified: true,
      verificationStatus: "VERIFIED",
      isAvailable: true,
      walletBalance: 256000,
      pendingBalance: 0,
      trustScore: 98,
      trustTier: "GOLD",
      safeDeliveryStreak: 4,
      totalCo2Saved: 5.76,
      completedOrders: 12,
      ratingAvg: 4.97,
    },
  });

  // 2 Pending KYC student applicants for Admin Verification Queue
  await prisma.user.create({
    data: {
      email: "sv.pending1@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Hoàng Gia Bảo",
      phoneMasked: "039***6610",
      role: "STUDENT",
      dob: new Date("2006-04-12"),
      universityName: "ĐH Xây dựng Hà Nội (HUCE)",
      campusArea: AREA_3,
      studentCode: "0156468",
      studentCardUrl: "/demo/student-card-huce.svg",
      studentIdVerified: false,
      verificationStatus: "PENDING",
      isAvailable: false,
      walletBalance: 0,
      totalCo2Saved: 0,
      completedOrders: 0,
    },
  });

  await prisma.user.create({
    data: {
      email: "sv.pending2@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Trịnh Mai Anh",
      phoneMasked: "092***8419",
      role: "STUDENT",
      dob: new Date("2005-10-22"),
      universityName: "ĐH Quốc gia Hà Nội (VNU)",
      campusArea: AREA_1,
      studentCode: "23021495",
      studentCardUrl: "/demo/student-card-utc.svg",
      studentIdVerified: false,
      verificationStatus: "PENDING",
      isAvailable: false,
      walletBalance: 0,
      totalCo2Saved: 0,
      completedOrders: 0,
    },
  });

  const merchantHaDong = await prisma.user.create({
    data: {
      email: "shop.hadong@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Nguyễn Quốc Tuấn",
      phoneMasked: "094***5102",
      role: "MERCHANT",
      dob: new Date("1995-01-19"),
      campusArea: AREA_2,
      shopName: "Phụ kiện TechHub Hà Đông",
      shopAddress: "112 Quang Trung, Hà Đông, Hà Nội",
      walletBalance: 1820000,
      escrowBalance: 196000,
    },
  });

  console.log("✅ Đã nạp 3 tài khoản Demo 1 chạm + tài khoản sinh viên/nhà bán hàng & hàng chờ duyệt thẻ SV.");

  // --------------------------------------------------------------------------
  // C. SEED SAVED STUDENT COMMUTE ROUTES
  // --------------------------------------------------------------------------
  await prisma.studentRoute.createMany({
    data: [
      {
        userId: studentDemo.id,
        label: "Sáng T2-T4-T6: Nhổn → Cầu Giấy (Metro 3)",
        mode: "METRO",
        lineCode: "3",
        originLockerId: lockerByCode["S1"],
        destLockerId: lockerByCode["S8"],
        daysOfWeek: "T2,T4,T6",
        scheduleSlot: "06:50–07:30",
        isPeakHour: true,
        isActive: true,
      },
      {
        userId: studentDemo.id,
        label: "Chiều T2-T4-T6: ĐH Bách khoa → ĐTC Cầu Giấy (Buýt 26)",
        mode: "BUS",
        lineCode: "26",
        originLockerId: lockerByCode["BUS_HUST"],
        destLockerId: lockerByCode["BUS_CG"],
        daysOfWeek: "T2,T4,T6",
        scheduleSlot: "16:45–17:40",
        isPeakHour: true,
        isActive: true,
      },
      {
        userId: studentDemo.id,
        label: "T3-T5 Trưa: Ga Yên Nghĩa → Ga Cát Linh (Metro 2A)",
        mode: "METRO",
        lineCode: "2A",
        originLockerId: lockerByCode["C12"],
        destLockerId: lockerByCode["C01"],
        daysOfWeek: "T3,T5",
        scheduleSlot: "12:30–13:15",
        isPeakHour: false,
        isActive: true,
      },
      {
        userId: studentHaDong.id,
        label: "Sáng T2-T6: Ga Phùng Khoang → Ga Cát Linh (Metro 2A)",
        mode: "METRO",
        lineCode: "2A",
        originLockerId: lockerByCode["C07"],
        destLockerId: lockerByCode["C01"],
        daysOfWeek: "T2,T3,T4,T5,T6",
        scheduleSlot: "07:15–07:45",
        isPeakHour: true,
        isActive: true,
      },
      {
        userId: studentBachKhoa.id,
        label: "Chiều T3-T5: ĐH Bách khoa → Chùa Bộc (Buýt 26/35A)",
        mode: "BUS",
        lineCode: "35A",
        originLockerId: lockerByCode["BUS_HUST"],
        destLockerId: lockerByCode["BUS_HVNH"],
        daysOfWeek: "T3,T5",
        scheduleSlot: "14:00–14:35",
        isPeakHour: false,
        isActive: true,
      },
    ],
  });

  // --------------------------------------------------------------------------
  // D. SEED 18 REALISTIC COMMERCIAL HANOI ORDERS
  // --------------------------------------------------------------------------
  interface OrderSeedSpec {
    trackingCode: string;
    merchantId: string;
    studentId?: string;
    pickupCode: string;
    dropoffCode: string;
    transitMode: "METRO" | "BUS";
    recommendedLine: string;
    stationCount: number;
    itemTitle: string;
    itemCategory: "BOOKS_DOCS" | "ELECTRONICS_ACC" | "FASHION" | "COSMETICS" | "GIFT_OTHER";
    weightKg: number;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    declaredValueVnd: number;
    peakLevel: "PEAK" | "OFF_PEAK";
    crowdLevel: number;
    extraTimeMin: number;
    recipientName: string;
    recipientPhoneMasked: string;
    overdueHours?: number; // Simulates parcel sitting > 24h in Smart Locker for Admin Overdue Alert
    status:
      | "CREATED"
      | "DEPOSITED_ORIGIN"
      | "MATCHED"
      | "PICKED_UP"
      | "IN_TRANSIT"
      | "DROPPED_OFF_DEST"
      | "COMPLETED"
      | "INCIDENT";
  }

  const orderSpecs: OrderSeedSpec[] = [
    // --- 10 ACTIVE ORDERS IN STUDENT EN-ROUTE FEED (DEPOSITED_ORIGIN) ---
    {
      trackingCode: "UW-M3-1001",
      merchantId: merchantDemo.id,
      pickupCode: "S1",
      dropoffCode: "S8",
      transitMode: "METRO",
      recommendedLine: "Metro 3 (Nhổn – Cầu Giấy)",
      stationCount: 7,
      itemTitle: "Bộ 03 Giáo trình Kinh tế & Sổ tay kế hoạch bìa cứng",
      itemCategory: "BOOKS_DOCS",
      weightKg: 1.25,
      lengthCm: 28,
      widthCm: 21,
      heightCm: 8,
      declaredValueVnd: 245000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      extraTimeMin: 5,
      recipientName: "Nguyễn Hải Đăng",
      recipientPhoneMasked: "096***1102",
      status: "DEPOSITED_ORIGIN",
    },
    {
      trackingCode: "UW-M3-1002",
      merchantId: merchantDemo.id,
      pickupCode: "S6",
      dropoffCode: "S8",
      transitMode: "METRO",
      recommendedLine: "Metro 3 (ĐH QGHN → Cầu Giấy)",
      stationCount: 2,
      itemTitle: "Tai nghe Bluetooth chụp tai Sony WH-CH520 (Hộp nhỏ)",
      itemCategory: "ELECTRONICS_ACC",
      weightKg: 0.45,
      lengthCm: 22,
      widthCm: 18,
      heightCm: 7,
      declaredValueVnd: 990000,
      peakLevel: "PEAK",
      crowdLevel: 4,
      extraTimeMin: 5,
      recipientName: "Lê Minh Châu",
      recipientPhoneMasked: "093***8814",
      status: "DEPOSITED_ORIGIN",
    },
    {
      trackingCode: "UW-2A-1003",
      merchantId: merchantHaDong.id,
      pickupCode: "C12",
      dropoffCode: "C01",
      transitMode: "METRO",
      recommendedLine: "Metro 2A (Yên Nghĩa → Cát Linh)",
      stationCount: 11,
      itemTitle: "Chuột không dây Logitech M650 & Bàn di chuột vải",
      itemCategory: "ELECTRONICS_ACC",
      weightKg: 0.55,
      lengthCm: 24,
      widthCm: 16,
      heightCm: 8,
      declaredValueVnd: 650000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      extraTimeMin: 6,
      recipientName: "Trần Quang Huy",
      recipientPhoneMasked: "098***5401",
      status: "DEPOSITED_ORIGIN",
    },
    {
      trackingCode: "UW-2A-1004",
      merchantId: merchantHaDong.id,
      pickupCode: "C09",
      dropoffCode: "C04",
      transitMode: "METRO",
      recommendedLine: "Metro 2A (Hà Đông → Láng)",
      stationCount: 5,
      itemTitle: "Cáp sạc nhanh Type-C 65W & Ốp lưng chống sốc",
      itemCategory: "ELECTRONICS_ACC",
      weightKg: 0.35,
      lengthCm: 20,
      widthCm: 14,
      heightCm: 6,
      declaredValueVnd: 320000,
      peakLevel: "PEAK",
      crowdLevel: 4,
      extraTimeMin: 5,
      recipientName: "Phạm Ngọc Ánh",
      recipientPhoneMasked: "091***2034",
      status: "DEPOSITED_ORIGIN",
    },
    {
      trackingCode: "UW-2A-1005",
      merchantId: merchantHaDong.id,
      pickupCode: "C07",
      dropoffCode: "C01",
      transitMode: "METRO",
      recommendedLine: "Metro 2A (Phùng Khoang → Cát Linh)",
      stationCount: 6,
      itemTitle: "Bộ sách luyện thi IELTS Cambridge 18-19 & Bút đánh dấu",
      itemCategory: "BOOKS_DOCS",
      weightKg: 1.4,
      lengthCm: 30,
      widthCm: 22,
      heightCm: 6,
      declaredValueVnd: 280000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      extraTimeMin: 6,
      recipientName: "Đào Thu Trang",
      recipientPhoneMasked: "097***9041",
      status: "DEPOSITED_ORIGIN",
    },
    {
      trackingCode: "UW-BS-1006",
      merchantId: merchantDemo.id,
      pickupCode: "BUS_HUST",
      dropoffCode: "BUS_CG",
      transitMode: "BUS",
      recommendedLine: "Buýt 26 / 32 (ĐH Bách khoa → ĐTC Cầu Giấy)",
      stationCount: 6,
      itemTitle: "Kit thực hành Arduino Uno R3 & Cảm biến siêu âm",
      itemCategory: "ELECTRONICS_ACC",
      weightKg: 0.85,
      lengthCm: 26,
      widthCm: 18,
      heightCm: 9,
      declaredValueVnd: 460000,
      peakLevel: "PEAK",
      crowdLevel: 4,
      extraTimeMin: 6,
      recipientName: "Nguyễn Việt Hoàng",
      recipientPhoneMasked: "036***7182",
      status: "DEPOSITED_ORIGIN",
    },
    {
      trackingCode: "UW-BS-1007",
      merchantId: merchantDemo.id,
      pickupCode: "BUS_XUANTHUY",
      dropoffCode: "BUS_FTU",
      transitMode: "BUS",
      recommendedLine: "Buýt 09 / 26 / 27 (Xuân Thủy → Chùa Láng)",
      stationCount: 4,
      itemTitle: "Áo khoác gió thể thao màu xanh navy (Size L)",
      itemCategory: "FASHION",
      weightKg: 0.72,
      lengthCm: 32,
      widthCm: 23,
      heightCm: 10,
      declaredValueVnd: 390000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      extraTimeMin: 5,
      recipientName: "Bùi Phương Thảo",
      recipientPhoneMasked: "088***4432",
      status: "DEPOSITED_ORIGIN",
    },
    {
      trackingCode: "UW-BS-1008",
      merchantId: merchantHaDong.id,
      pickupCode: "BUS_HANU",
      dropoffCode: "BUS_HVNH",
      transitMode: "BUS",
      recommendedLine: "Buýt 01 / 02 / 21A (HANU → Chùa Bộc)",
      stationCount: 5,
      itemTitle: "Set mỹ phẩm dưỡng ẩm tối giản (Chống sốc 3 lớp)",
      itemCategory: "COSMETICS",
      weightKg: 0.68,
      lengthCm: 24,
      widthCm: 18,
      heightCm: 11,
      declaredValueVnd: 540000,
      peakLevel: "PEAK",
      crowdLevel: 5,
      extraTimeMin: 7,
      recipientName: "Hoàng Mai Phương",
      recipientPhoneMasked: "090***3118",
      status: "DEPOSITED_ORIGIN",
    },
    {
      trackingCode: "UW-BS-1009",
      merchantId: merchantDemo.id,
      pickupCode: "BUS_NEU",
      dropoffCode: "BUS_LONGBIEN",
      transitMode: "BUS",
      recommendedLine: "Buýt 03A / 08A (ĐH KTQD → ĐTC Long Biên)",
      stationCount: 7,
      itemTitle: "Hồ sơ bản vẽ kiến trúc A4 ép plastic & Thước kỹ thuật",
      itemCategory: "BOOKS_DOCS",
      weightKg: 1.1,
      lengthCm: 34,
      widthCm: 24,
      heightCm: 5,
      declaredValueVnd: 220000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 3,
      extraTimeMin: 6,
      recipientName: "Vũ Thành Long",
      recipientPhoneMasked: "094***6629",
      status: "DEPOSITED_ORIGIN",
    },
    {
      trackingCode: "UW-2A-1010",
      merchantId: merchantHaDong.id,
      pickupCode: "C05",
      dropoffCode: "C10",
      transitMode: "METRO",
      recommendedLine: "Metro 2A (Thượng Đình → La Khê)",
      stationCount: 5,
      itemTitle: "Giày sneaker vải canvas hộp chuẩn (Size 41)",
      itemCategory: "FASHION",
      weightKg: 1.55,
      lengthCm: 33,
      widthCm: 23,
      heightCm: 13,
      declaredValueVnd: 750000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      extraTimeMin: 6,
      recipientName: "Ngô Đức Mạnh",
      recipientPhoneMasked: "098***7753",
      overdueHours: 29, // Overdue in origin locker (>24h) for Admin alert
      status: "DEPOSITED_ORIGIN",
    },

    // --- 2 IN-FLIGHT ORDERS ---
    {
      trackingCode: "UW-M3-1011",
      merchantId: merchantDemo.id,
      studentId: studentDemo.id,
      pickupCode: "S4",
      dropoffCode: "S8",
      transitMode: "METRO",
      recommendedLine: "Metro 3 (Cầu Diễn → Cầu Giấy)",
      stationCount: 4,
      itemTitle: "Máy tính khoa học Casio FX-580VN X (Nguyên seal)",
      itemCategory: "ELECTRONICS_ACC",
      weightKg: 0.38,
      lengthCm: 21,
      widthCm: 12,
      heightCm: 5,
      declaredValueVnd: 680000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      extraTimeMin: 5,
      recipientName: "Đặng Minh Hiếu",
      recipientPhoneMasked: "096***9231",
      status: "IN_TRANSIT",
    },
    {
      trackingCode: "UW-2A-1012",
      merchantId: merchantHaDong.id,
      studentId: studentHaDong.id,
      pickupCode: "C08",
      dropoffCode: "C03",
      transitMode: "METRO",
      recommendedLine: "Metro 2A (Văn Quán → Thái Hà)",
      stationCount: 5,
      itemTitle: "Bàn phím cơ mini 65% không dây (Hộp tiêu chuẩn)",
      itemCategory: "ELECTRONICS_ACC",
      weightKg: 1.15,
      lengthCm: 34,
      widthCm: 15,
      heightCm: 6,
      declaredValueVnd: 1150000,
      peakLevel: "PEAK",
      crowdLevel: 3,
      extraTimeMin: 6,
      recipientName: "Trịnh Xuân Trường",
      recipientPhoneMasked: "038***1092",
      status: "IN_TRANSIT",
    },

    // --- 2 ORDERS AT DESTINATION LOCKER (READY FOR CUSTOMER 24/7 PICKUP) ---
    {
      trackingCode: "UW-BS-1013",
      merchantId: merchantDemo.id,
      studentId: studentBachKhoa.id,
      pickupCode: "BUS_HUCE",
      dropoffCode: "BUS_HVNH",
      transitMode: "BUS",
      recommendedLine: "Buýt 26 / 35A (ĐH Xây dựng → Chùa Bộc)",
      stationCount: 4,
      itemTitle: "Bộ mô hình kiến trúc gỗ balsa & Keo dán kỹ thuật",
      itemCategory: "GIFT_OTHER",
      weightKg: 0.9,
      lengthCm: 30,
      widthCm: 22,
      heightCm: 12,
      declaredValueVnd: 410000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      extraTimeMin: 6,
      recipientName: "Nguyễn Phương Anh",
      recipientPhoneMasked: "091***5523",
      overdueHours: 32, // Overdue in destination locker (>24h) for Admin alert
      status: "DROPPED_OFF_DEST",
    },
    {
      trackingCode: "UW-M3-1014",
      merchantId: merchantDemo.id,
      studentId: studentDemo.id,
      pickupCode: "S1",
      dropoffCode: "S6",
      transitMode: "METRO",
      recommendedLine: "Metro 3 (Nhổn → ĐH QGHN)",
      stationCount: 5,
      itemTitle: "Sách Thiết kế Sản phẩm & Quản trị Khởi nghiệp (Bìa mềm)",
      itemCategory: "BOOKS_DOCS",
      weightKg: 0.78,
      lengthCm: 25,
      widthCm: 18,
      heightCm: 4,
      declaredValueVnd: 195000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      extraTimeMin: 5,
      recipientName: "Lê Quỳnh Chi",
      recipientPhoneMasked: "097***8024",
      status: "DROPPED_OFF_DEST",
    },

    // --- 3 COMPLETED ORDERS ---
    {
      trackingCode: "UW-2A-1015",
      merchantId: merchantHaDong.id,
      studentId: studentDemo.id,
      pickupCode: "C12",
      dropoffCode: "C01",
      transitMode: "METRO",
      recommendedLine: "Metro 2A (Yên Nghĩa → Cát Linh)",
      stationCount: 11,
      itemTitle: "Sạc dự phòng Anker 10.000mAh & Bao đựng chống sốc",
      itemCategory: "ELECTRONICS_ACC",
      weightKg: 0.48,
      lengthCm: 19,
      widthCm: 12,
      heightCm: 5,
      declaredValueVnd: 590000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      extraTimeMin: 5,
      recipientName: "Chu Minh Đức",
      recipientPhoneMasked: "098***2198",
      status: "COMPLETED",
    },
    {
      trackingCode: "UW-BS-1016",
      merchantId: merchantDemo.id,
      studentId: studentDemo.id,
      pickupCode: "BUS_HUST",
      dropoffCode: "BUS_CG",
      transitMode: "BUS",
      recommendedLine: "Buýt 26 (ĐH Bách khoa → ĐTC Cầu Giấy)",
      stationCount: 6,
      itemTitle: "Combo 05 vở Campus & Bộ bút kỹ thuật Rotring",
      itemCategory: "BOOKS_DOCS",
      weightKg: 1.05,
      lengthCm: 27,
      widthCm: 20,
      heightCm: 7,
      declaredValueVnd: 260000,
      peakLevel: "PEAK",
      crowdLevel: 4,
      extraTimeMin: 6,
      recipientName: "Vương Thảo Nhi",
      recipientPhoneMasked: "090***6712",
      status: "COMPLETED",
    },
    {
      trackingCode: "UW-2A-1017",
      merchantId: merchantHaDong.id,
      studentId: studentDongDa.id,
      pickupCode: "C07",
      dropoffCode: "C02",
      transitMode: "METRO",
      recommendedLine: "Metro 2A (Phùng Khoang → La Thành)",
      stationCount: 5,
      itemTitle: "Áo sơ mi đồng phục câu lạc bộ sinh viên (2 chiếc)",
      itemCategory: "FASHION",
      weightKg: 0.65,
      lengthCm: 31,
      widthCm: 23,
      heightCm: 6,
      declaredValueVnd: 440000,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      extraTimeMin: 5,
      recipientName: "Phan Thanh Tùng",
      recipientPhoneMasked: "085***1147",
      status: "COMPLETED",
    },

    // --- 1 INCIDENT ORDER ---
    {
      trackingCode: "UW-BS-1018",
      merchantId: merchantDemo.id,
      studentId: studentBachKhoa.id,
      pickupCode: "BUS_KHTN",
      dropoffCode: "BUS_HUST",
      transitMode: "BUS",
      recommendedLine: "Buýt 21A / 19 (ĐH KHTN → ĐH Bách khoa)",
      stationCount: 6,
      itemTitle: "Đèn bàn học LED gấp gọn tích điện (Hộp chống sốc)",
      itemCategory: "ELECTRONICS_ACC",
      weightKg: 0.95,
      lengthCm: 32,
      widthCm: 16,
      heightCm: 9,
      declaredValueVnd: 350000,
      peakLevel: "PEAK",
      crowdLevel: 4,
      extraTimeMin: 7,
      recipientName: "Nguyễn Đức Thịnh",
      recipientPhoneMasked: "093***7701",
      status: "INCIDENT",
    },
  ];

  const createdOrders: Record<string, { id: string; rewardVnd: number; merchantFeeVnd: number }> = {};

  for (let idx = 0; idx < orderSpecs.length; idx++) {
    const spec = orderSpecs[idx];
    const num = String(idx + 1).padStart(4, "0");
    const pricing = calculateRewardAndFee({
      transitMode: spec.transitMode,
      stationCount: spec.stationCount,
      weightKg: spec.weightKg,
      peakLevel: spec.peakLevel,
    });

    const pickupLockerId = lockerByCode[spec.pickupCode];
    const dropoffLockerId = lockerByCode[spec.dropoffCode];
    const slotSizeNeeded = spec.lengthCm > 25 || spec.heightCm > 10 ? "M" : "S";

    let pickupSlotCode: string | null = null;
    let dropoffSlotCode: string | null = null;

    if (spec.status === "DEPOSITED_ORIGIN" || spec.status === "MATCHED") {
      const freeSlot = await prisma.lockerSlot.findFirst({
        where: { lockerId: pickupLockerId, size: slotSizeNeeded, status: "AVAILABLE" },
        orderBy: { slotCode: "asc" },
      });
      if (freeSlot) pickupSlotCode = freeSlot.slotCode;
    }

    if (spec.status === "DROPPED_OFF_DEST") {
      const freeDestSlot = await prisma.lockerSlot.findFirst({
        where: { lockerId: dropoffLockerId, size: slotSizeNeeded, status: "AVAILABLE" },
        orderBy: { slotCode: "asc" },
      });
      if (freeDestSlot) dropoffSlotCode = freeDestSlot.slotCode;
    }

    const now = Date.now();
    const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000);
    const depositHours = spec.overdueHours && spec.status === "DEPOSITED_ORIGIN" ? spec.overdueHours : 6;
    const dropoffHours = spec.overdueHours && spec.status === "DROPPED_OFF_DEST" ? spec.overdueHours : 1.5;

    const order = await prisma.order.create({
      data: {
        trackingCode: spec.trackingCode,
        merchantId: spec.merchantId,
        studentId: spec.studentId ?? null,
        pickupLockerId,
        dropoffLockerId,
        pickupSlotCode,
        dropoffSlotCode,
        transitMode: spec.transitMode,
        recommendedLine: spec.recommendedLine,
        stationCount: spec.stationCount,
        itemTitle: spec.itemTitle,
        itemCategory: spec.itemCategory,
        weightKg: spec.weightKg,
        lengthCm: spec.lengthCm,
        widthCm: spec.widthCm,
        heightCm: spec.heightCm,
        sizeCm: `${spec.lengthCm} × ${spec.widthCm} × ${spec.heightCm} cm`,
        declaredValueVnd: spec.declaredValueVnd,
        merchantFeeVnd: pricing.merchantFeeVnd,
        motorbikeCompareVnd: pricing.motorbikeCompareVnd,
        rewardVnd: pricing.rewardVnd,
        isZeroCod: true,
        isInsured: true,
        insurancePolicyNo: `INS-UW-2026-${num}`,
        prohibitedChecked: true,
        extraTimeMin: spec.extraTimeMin,
        peakLevel: spec.peakLevel,
        crowdLevel: spec.crowdLevel,
        co2SavedKg: pricing.co2SavedKg,
        sealCode: `SEAL-${spec.trackingCode}`,
        sealPhotoUrl:
          spec.status === "IN_TRANSIT" ||
          spec.status === "DROPPED_OFF_DEST" ||
          spec.status === "COMPLETED" ||
          spec.status === "INCIDENT"
            ? "/demo/seal-verified.svg"
            : null,
        sealVerifiedAt:
          spec.status === "IN_TRANSIT" ||
          spec.status === "DROPPED_OFF_DEST" ||
          spec.status === "COMPLETED" ||
          spec.status === "INCIDENT"
            ? hoursAgo(2)
            : null,
        qrPickupCode: `PICK-${spec.trackingCode}`,
        otpPickup: `${210000 + idx * 137}`,
        qrDropoffCode: `DROP-${spec.trackingCode}`,
        otpDropoff: `${640000 + idx * 251}`,
        recipientName: spec.recipientName,
        recipientPhoneMasked: spec.recipientPhoneMasked,
        recipientPhoneLast4: spec.recipientPhoneMasked.replace(/\D/g, "").slice(-4).padStart(4, "0"),
        recipientOtp: `${880000 + idx * 313}`,
        recipientPickupToken: `trk-${spec.trackingCode.toLowerCase()}`,
        status: spec.status,
        depositedAt: hoursAgo(depositHours),
        matchedAt: spec.studentId ? hoursAgo(4) : null,
        pickedUpAt:
          spec.status === "IN_TRANSIT" ||
          spec.status === "DROPPED_OFF_DEST" ||
          spec.status === "COMPLETED" ||
          spec.status === "INCIDENT"
            ? hoursAgo(3)
            : null,
        droppedOffAt:
          spec.status === "DROPPED_OFF_DEST" || spec.status === "COMPLETED"
            ? hoursAgo(dropoffHours)
            : null,
        completedAt: spec.status === "COMPLETED" ? hoursAgo(0.5) : null,
      },
    });

    createdOrders[spec.trackingCode] = {
      id: order.id,
      rewardVnd: pricing.rewardVnd,
      merchantFeeVnd: pricing.merchantFeeVnd,
    };

    if (pickupSlotCode) {
      await prisma.lockerSlot.update({
        where: { lockerId_slotCode: { lockerId: pickupLockerId, slotCode: pickupSlotCode } },
        data: { status: "OCCUPIED", currentOrderId: order.id },
      });
      await prisma.smartLocker.update({
        where: { id: pickupLockerId },
        data: {
          availableSlots: { decrement: 1 },
          ...(slotSizeNeeded === "S"
            ? { smallSlotsAvail: { decrement: 1 } }
            : { mediumSlotsAvail: { decrement: 1 } }),
        },
      });
    }

    if (dropoffSlotCode) {
      await prisma.lockerSlot.update({
        where: { lockerId_slotCode: { lockerId: dropoffLockerId, slotCode: dropoffSlotCode } },
        data: { status: "OCCUPIED", currentOrderId: order.id },
      });
      await prisma.smartLocker.update({
        where: { id: dropoffLockerId },
        data: {
          availableSlots: { decrement: 1 },
          ...(slotSizeNeeded === "S"
            ? { smallSlotsAvail: { decrement: 1 } }
            : { mediumSlotsAvail: { decrement: 1 } }),
        },
      });
    }
  }

  console.log(`✅ Đã nạp ${orderSpecs.length} đơn hàng thương mại chuẩn hóa (gồm 2 đơn quá hạn >24h cảnh báo vận hành).`);

  // --------------------------------------------------------------------------
  // E. SEED WALLET TRANSACTIONS (INCLUDING STUDENT WITHDRAWAL REQUESTS)
  // --------------------------------------------------------------------------
  await prisma.walletTransaction.createMany({
    data: [
      {
        userId: studentDemo.id,
        orderId: createdOrders["UW-2A-1015"].id,
        type: "STUDENT_REWARD",
        status: "COMPLETED",
        amountVnd: createdOrders["UW-2A-1015"].rewardVnd,
        description: "Thù lao hoàn tất đơn UW-2A-1015 (Ga Yên Nghĩa → Ga Cát Linh · Metro 2A)",
      },
      {
        userId: studentDemo.id,
        orderId: createdOrders["UW-BS-1016"].id,
        type: "STUDENT_REWARD",
        status: "COMPLETED",
        amountVnd: createdOrders["UW-BS-1016"].rewardVnd,
        description: "Thù lao hoàn tất đơn UW-BS-1016 (ĐH Bách khoa → ĐTC Cầu Giấy · Buýt 26)",
      },
      {
        userId: studentDemo.id,
        orderId: createdOrders["UW-M3-1014"].id,
        type: "STUDENT_REWARD",
        status: "COMPLETED",
        amountVnd: createdOrders["UW-M3-1014"].rewardVnd,
        description: "Thù lao nạp tủ đích đơn UW-M3-1014 (Ga Nhổn → Ga ĐH QGHN · Metro 3)",
      },
      {
        userId: studentHaDong.id,
        type: "WITHDRAWAL_REQUEST",
        status: "PENDING",
        bankInfo: "MB Bank · 0973312888 · PHAM THU HA",
        amountVnd: -140000,
        description: "Yêu cầu rút tiền mua vé tháng Hanoi Metro HSSV (140.000đ)",
      },
      {
        userId: studentDongDa.id,
        type: "WITHDRAWAL_REQUEST",
        status: "PENDING",
        bankInfo: "Techcombank · 19036882209011 · VU KHANH LINH",
        amountVnd: -150000,
        description: "Yêu cầu rút thu nhập ví UniWay về tài khoản ngân hàng",
      },
      {
        userId: studentBachKhoa.id,
        type: "WITHDRAWAL_REQUEST",
        status: "COMPLETED",
        bankInfo: "Vietcombank · 1018827741 · DO DUC ANH",
        amountVnd: -140000,
        description: "Đã chuyển khoản rút ví Sinh viên (Vé tháng HSSV)",
      },
      {
        userId: merchantDemo.id,
        type: "MERCHANT_TOPUP",
        status: "COMPLETED",
        amountVnd: 3000000,
        description: "Nạp quỹ ký quỹ Zero-COD UniWay Merchant",
      },
      {
        userId: merchantDemo.id,
        orderId: createdOrders["UW-M3-1001"].id,
        type: "MERCHANT_ESCROW",
        status: "COMPLETED",
        amountVnd: -createdOrders["UW-M3-1001"].merchantFeeVnd,
        description: "Ký quỹ cước giao hàng Zero-COD đơn UW-M3-1001 (kèm Bảo hiểm)",
      },
    ],
  });

  // --------------------------------------------------------------------------
  // F. SEED SUPPORT TICKETS / INCIDENTS & LOCKER AUDIT LOGS
  // --------------------------------------------------------------------------
  await prisma.incidentReport.createMany({
    data: [
      {
        orderId: createdOrders["UW-BS-1018"].id,
        reporterId: studentBachKhoa.id,
        type: "LOCKER_FAULT",
        description:
          "Ngăn tủ M03 tại trạm ĐH Bách khoa báo cảm biến kẹt chốt khi nạp hàng. Tem niêm phong QR còn nguyên vẹn 100%, đã chụp ảnh xác nhận tại trạm.",
        sealIntact: true,
        insuranceCovered: true,
        compensationVnd: 0,
        status: "INVESTIGATING",
        resolutionNote:
          "Đã đối chiếu ảnh tem niêm phong nguyên vẹn — Sinh viên được miễn trừ 100% trách nhiệm. Kỹ thuật đang kiểm tra ngăn M03.",
      },
      {
        orderId: createdOrders["UW-2A-1012"].id,
        reporterId: merchantHaDong.id,
        type: "DELAY_TRANSIT",
        description:
          "Khách hỏi tình trạng đơn giờ cao điểm trên Tuyến 2A, nhờ Trung tâm Điều hành kiểm tra cập nhật.",
        sealIntact: true,
        insuranceCovered: true,
        compensationVnd: 0,
        status: "OPEN",
        resolutionNote: "Đang theo dõi chuyến tàu trên tuyến 2A (Văn Quán → Thái Hà).",
      },
    ],
  });

  // Mark slot M03 at BUS_HUST as MAINTENANCE for Admin Locker Management demo
  await prisma.lockerSlot.updateMany({
    where: { lockerId: lockerByCode["BUS_HUST"], slotCode: "M03" },
    data: { status: "MAINTENANCE" },
  });
  await prisma.smartLocker.update({
    where: { id: lockerByCode["BUS_HUST"] },
    data: { availableSlots: { decrement: 1 }, mediumSlotsAvail: { decrement: 1 } },
  });

  await prisma.lockerAuditLog.createMany({
    data: [
      {
        lockerId: lockerByCode["BUS_HUST"],
        slotCode: "M03",
        orderId: createdOrders["UW-BS-1018"].id,
        actorId: adminDemo.id,
        actorRole: "ADMIN",
        action: "MAINTENANCE_LOCK",
        note: "Khóa bảo trì ngăn M03 sau cảnh báo cảm biến chốt từ Ticket UW-BS-1018",
      },
      {
        lockerId: lockerByCode["S6"],
        slotCode: "S01",
        orderId: createdOrders["UW-M3-1014"].id,
        actorId: studentDemo.id,
        actorRole: "STUDENT",
        action: "STUDENT_DROPOFF",
        note: "Sinh viên quét QR nạp hàng vào ngăn đích S01 tại Ga ĐH Quốc gia HN",
      },
      {
        lockerId: lockerByCode["C01"],
        slotCode: "S01",
        orderId: createdOrders["UW-2A-1015"].id,
        actorId: null,
        actorRole: "RECIPIENT",
        action: "RECIPIENT_PICKUP",
        note: "Khách nhận cuối nhập OTP 6 số mở ngăn S01 thành công lúc 24/7",
      },
    ],
  });

  // --------------------------------------------------------------------------
  // G. SEED INITIAL VIETQR PAYMENT ORDER HISTORY & IN-APP NOTIFICATIONS
  // --------------------------------------------------------------------------
  await prisma.paymentOrder.create({
    data: {
      paymentCode: "UW10001",
      userId: merchantDemo.id,
      amountVnd: 3000000,
      status: "PAID",
      externalTxId: "SEPAY-SEED-10001",
      gateway: "MBBank",
      paidAt: new Date(Date.now() - 24 * 3600 * 1000),
      expiresAt: new Date(Date.now() - 23.75 * 3600 * 1000),
    },
  });

  await prisma.notification.createMany({
    data: [
      {
        userId: studentDemo.id,
        orderId: createdOrders["UW-M3-1014"].id,
        type: "WALLET_REWARD",
        title: "Cộng tiền công +22.000đ vào Ví",
        message: "Đơn UW-M3-1014 đã nạp tủ đích Ga ĐH QGHN thành công. Số dư ví hiện tại: 104.000đ.",
        isRead: false,
      },
      {
        userId: merchantDemo.id,
        orderId: createdOrders["UW-M3-1014"].id,
        type: "ORDER_DROPPED_DEST",
        title: "Hàng đã vào Smart Locker đích · S6 ĐH QGHN",
        message: "Đơn UW-M3-1014 sẵn sàng cho khách lấy 24/7. Mã OTP nhận hàng: 884069.",
        isRead: false,
      },
      {
        userId: merchantDemo.id,
        type: "DEPOSIT_PAID",
        title: "Nạp ví VietQR thành công +3.000.000đ",
        message: "Giao dịch mã UW10001 qua MBBank đã được đối soát tự động bởi SePay.",
        isRead: true,
      },
      {
        userId: adminDemo.id,
        type: "INCIDENT_UPDATE",
        title: "2 đơn lưu tủ quá hạn & 2 hồ sơ SV chờ duyệt",
        message: "Có 2 đơn hàng quá 24 giờ trong Smart Locker và 2 yêu cầu rút tiền đang chờ xử lý.",
        isRead: false,
      },
    ],
  });

  // --------------------------------------------------------------------------
  // H. SEED 2-HOP RELAY ORDER, REVERSE RETURN ORDER, CHAT MESSAGES & WEBHOOK LOG
  // --------------------------------------------------------------------------
  const relayOriginId = lockerByCode["S1"];
  const relayHubId = lockerByCode["S8"];
  const relayDestId = lockerByCode["C09"];

  const relayOriginSlot = await prisma.lockerSlot.findFirst({
    where: { lockerId: relayOriginId, status: "AVAILABLE", size: "M" },
    orderBy: { slotCode: "asc" },
  });

  const relayOrder = await prisma.order.create({
    data: {
      trackingCode: "UW-RL-1019",
      merchantId: merchantDemo.id,
      pickupLockerId: relayOriginId,
      transferLockerId: relayHubId,
      dropoffLockerId: relayDestId,
      pickupSlotCode: relayOriginSlot?.slotCode ?? "M05",
      isRelay: true,
      transitMode: "METRO",
      recommendedLine: "Tiếp sức 2 chặng: Metro 3 (Nhổn → Cầu Giấy) → Hub Cầu Giấy → Hà Đông",
      stationCount: 14,
      itemTitle: "Bộ giáo trình Thiết kế Cầu Đường + Máy tính Casio FX-580",
      itemCategory: "BOOKS_DOCS",
      weightKg: 1.1,
      lengthCm: 30,
      widthCm: 22,
      heightCm: 10,
      sizeCm: "30 × 22 × 10 cm",
      declaredValueVnd: 680000,
      merchantFeeVnd: 44000,
      motorbikeCompareVnd: 66000,
      rewardVnd: 37000, // Leg 1: 18.000đ + Leg 2: 19.000đ
      isZeroCod: true,
      isInsured: true,
      insurancePolicyNo: "INS-UW-2026-1019",
      prohibitedChecked: true,
      extraTimeMin: 6,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      co2SavedKg: 0.78,
      sealCode: "SEAL-UW-RL-1019",
      qrPickupCode: "PICK-UW-RL-1019",
      otpPickup: "519201",
      qrDropoffCode: "DROP-UW-RL-1019",
      otpDropoff: "619202",
      recipientName: "Nguyễn Tuấn Kiệt",
      recipientPhoneMasked: "097***8819",
      recipientPhoneLast4: "8819",
      recipientOtp: "719203",
      recipientPickupToken: "trk-uw-rl-1019",
      status: "DEPOSITED_ORIGIN",
      depositedAt: new Date(Date.now() - 3.5 * 3600 * 1000), // > 2h waiting -> visible in Admin SLA alert
      legs: {
        create: [
          {
            legNumber: 1,
            originLockerId: relayOriginId,
            destLockerId: relayHubId,
            transitMode: "METRO",
            recommendedLine: "Chặng 1 · Metro 3 (Nhổn → Hub Cầu Giấy)",
            rewardVnd: 18000,
            status: "OPEN",
            pickupSlotCode: relayOriginSlot?.slotCode ?? "M05",
            qrPickupCode: "LEG1-PICK-UW-RL-1019",
            otpPickup: "519201",
            qrDropoffCode: "LEG1-DROP-UW-RL-1019",
            otpDropoff: "519211",
          },
          {
            legNumber: 2,
            originLockerId: relayHubId,
            destLockerId: relayDestId,
            transitMode: "BUS",
            recommendedLine: "Chặng 2 · Hub Cầu Giấy → Ga Hà Đông (Buýt 27 / Metro 2A)",
            rewardVnd: 19000,
            status: "WAITING",
            qrPickupCode: "LEG2-PICK-UW-RL-1019",
            otpPickup: "619221",
            qrDropoffCode: "LEG2-DROP-UW-RL-1019",
            otpDropoff: "619202",
          },
        ],
      },
    },
  });

  if (relayOriginSlot) {
    await prisma.lockerSlot.update({
      where: { id: relayOriginSlot.id },
      data: { status: "OCCUPIED", currentOrderId: relayOrder.id },
    });
    await prisma.smartLocker.update({
      where: { id: relayOriginId },
      data: { availableSlots: { decrement: 1 }, mediumSlotsAvail: { decrement: 1 } },
    });
  }

  // Sample Reverse Logistics Return Order (isReturn: true) linked to completed order UW-2A-1015
  const returnOriginId = lockerByCode["C01"];
  const returnDestId = lockerByCode["C12"];
  const returnSlot = await prisma.lockerSlot.findFirst({
    where: { lockerId: returnOriginId, status: "AVAILABLE", size: "S" },
    orderBy: { slotCode: "asc" },
  });

  const returnOrder = await prisma.order.create({
    data: {
      trackingCode: "UW-RT-1020",
      merchantId: merchantDemo.id,
      pickupLockerId: returnOriginId,
      dropoffLockerId: returnDestId,
      pickupSlotCode: returnSlot?.slotCode ?? "S05",
      isReturn: true,
      parentOrderId: createdOrders["UW-2A-1015"].id,
      returnReason: "Khách đổi kích cỡ sản phẩm — gửi hoàn trả qua Smart Locker Ga Cát Linh",
      transitMode: "METRO",
      recommendedLine: "Chiều hoàn trả · Metro 2A (Cát Linh → Yên Nghĩa)",
      stationCount: 11,
      itemTitle: "[Hoàn trả] Bộ sách & phụ kiện đổi size (từ đơn UW-2A-1015)",
      itemCategory: "FASHION",
      weightKg: 0.6,
      lengthCm: 26,
      widthCm: 18,
      heightCm: 9,
      sizeCm: "26 × 18 × 9 cm",
      declaredValueVnd: 320000,
      merchantFeeVnd: 26000,
      motorbikeCompareVnd: 40000,
      rewardVnd: 20000,
      isZeroCod: true,
      isInsured: true,
      insurancePolicyNo: "INS-UW-2026-1020",
      prohibitedChecked: true,
      extraTimeMin: 5,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      co2SavedKg: 0.48,
      sealCode: "SEAL-UW-RT-1020",
      qrPickupCode: "PICK-UW-RT-1020",
      otpPickup: "520101",
      qrDropoffCode: "DROP-UW-RT-1020",
      otpDropoff: "620102",
      recipientName: merchantDemo.shopName || merchantDemo.fullName,
      recipientPhoneMasked: merchantDemo.phoneMasked,
      recipientPhoneLast4: merchantDemo.phoneMasked.replace(/\D/g, "").slice(-4).padStart(4, "0"),
      recipientOtp: "720103",
      recipientPickupToken: "trk-uw-rt-1020",
      status: "DEPOSITED_ORIGIN",
      depositedAt: new Date(Date.now() - 45 * 60 * 1000),
    },
  });

  if (returnSlot) {
    await prisma.lockerSlot.update({
      where: { id: returnSlot.id },
      data: { status: "OCCUPIED", currentOrderId: returnOrder.id },
    });
    await prisma.smartLocker.update({
      where: { id: returnOriginId },
      data: { availableSlots: { decrement: 1 }, smallSlotsAvail: { decrement: 1 } },
    });
  }

  await prisma.lockerAuditLog.createMany({
    data: [
      {
        lockerId: relayOriginId,
        slotCode: relayOriginSlot?.slotCode ?? "M05",
        orderId: relayOrder.id,
        actorId: merchantDemo.id,
        actorRole: "MERCHANT",
        action: "DEPOSIT_ORIGIN",
        note: "Shop nạp đơn tiếp sức 2 chặng UW-RL-1019 vào tủ đi Ga Nhổn (Chờ ghép Chặng 1 → Hub Cầu Giấy)",
      },
      {
        lockerId: returnOriginId,
        slotCode: returnSlot?.slotCode ?? "S05",
        orderId: returnOrder.id,
        actorId: null,
        actorRole: "RECIPIENT",
        action: "RETURN_CREATED",
        note: "Khách tạo yêu cầu đổi/trả hàng UW-RT-1020 và nạp kiện vào Smart Locker Ga Cát Linh",
      },
    ],
  });

  // Sample Anonymous OrderMessage chat thread (Shop <-> Student <-> Admin)
  await prisma.orderMessage.createMany({
    data: [
      {
        orderId: createdOrders["UW-M3-1014"].id,
        senderId: merchantDemo.id,
        senderRole: "MERCHANT",
        content: "Shop đã dán kỹ tem niêm phong QR và bọc chống sốc 2 lớp, cảm ơn bạn sinh viên nhận đơn nhé!",
        createdAt: new Date(Date.now() - 95 * 60 * 1000),
      },
      {
        orderId: createdOrders["UW-M3-1014"].id,
        senderId: studentDemo.id,
        senderRole: "STUDENT",
        content: "Mình đã mở tủ lấy hàng tại Ga Nhổn, tem niêm phong nguyên vẹn 100%, chuẩn bị lên tàu Metro 3.",
        createdAt: new Date(Date.now() - 75 * 60 * 1000),
      },
      {
        orderId: createdOrders["UW-M3-1014"].id,
        senderId: studentDemo.id,
        senderRole: "STUDENT",
        content: "Đã nạp kiện an toàn vào ngăn S01 tại Ga ĐH Quốc gia HN rồi ạ!",
        createdAt: new Date(Date.now() - 50 * 60 * 1000),
      },
      {
        orderId: createdOrders["UW-BS-1018"].id,
        senderId: adminDemo.id,
        senderRole: "ADMIN",
        content: "Trung tâm Điều phối đã kiểm tra ảnh tem niêm phong và khóa bảo trì ngăn M03, đối tác sinh viên yên tâm được miễn trừ 100%.",
        createdAt: new Date(Date.now() - 35 * 60 * 1000),
      },
    ],
  });

  // Sample Webhook Center log entry for Merchant Demo
  await prisma.merchantWebhookLog.create({
    data: {
      userId: merchantDemo.id,
      orderId: createdOrders["UW-M3-1014"].id,
      event: "order.dropped_off",
      targetUrl: "https://shop-demo.uniway.vn/webhooks/orders",
      requestPayload: JSON.stringify({
        event: "order.dropped_off",
        trackingCode: "UW-M3-1014",
        status: "DROPPED_OFF_DEST",
        dropoffLocker: "S6",
        recipientOtp: "884069",
      }),
      signature: "demo_hmac_sha256_91c2a7e4b018f22d",
      responseStatus: 200,
      responseBody: '{"received":true}',
      success: true,
      durationMs: 42,
    },
  });

  // --------------------------------------------------------------------------
  // I. SEED 02 4-STAGE DISPUTE ARBITRATION SCENARIOS (MILESTONE 7.6)
  // --------------------------------------------------------------------------
  // Scenario 1 (UW-2A-1021): Outer box & VOID seal INTACT across all 4 checkpoints,
  // but ceramic mug broke inside due to Shop missing shockproof bubble wrap -> MERCHANT_PACKAGING
  const dispute1Order = await prisma.order.create({
    data: {
      trackingCode: "UW-2A-1021",
      merchantId: merchantHaDong.id,
      studentId: studentDemo.id,
      pickupLockerId: lockerByCode["C09"],
      dropoffLockerId: lockerByCode["C01"],
      pickupSlotCode: "S08",
      dropoffSlotCode: "S08",
      transitMode: "METRO",
      recommendedLine: "Metro 2A (Hà Đông → Cát Linh)",
      stationCount: 8,
      itemTitle: "Bộ 2 cốc gốm thủ công Bát Tràng (Hàng dễ vỡ)",
      itemCategory: "GIFT_OTHER",
      weightKg: 0.85,
      lengthCm: 24,
      widthCm: 18,
      heightCm: 12,
      sizeCm: "24 × 18 × 12 cm",
      declaredValueVnd: 420000,
      protectionTier: "BASIC",
      protectionFeeVnd: 0,
      packagingConfirmed: true,
      payoutStatus: "FROZEN",
      claimDeadlineAt: new Date(Date.now() + 18 * 3600 * 1000),
      merchantFeeVnd: 28000,
      motorbikeCompareVnd: 42000,
      rewardVnd: 21000,
      isZeroCod: true,
      isInsured: true,
      insurancePolicyNo: "INS-UW-2026-1021",
      prohibitedChecked: true,
      extraTimeMin: 6,
      peakLevel: "OFF_PEAK",
      crowdLevel: 2,
      co2SavedKg: 0.46,
      sealCode: "VOID-UW-2A-1021",
      sealPhotoUrl: "/demo/checkpoint-intact.svg",
      sealVerifiedAt: new Date(Date.now() - 5 * 3600 * 1000),
      qrPickupCode: "PICK-UW-2A-1021",
      otpPickup: "521101",
      qrDropoffCode: "DROP-UW-2A-1021",
      otpDropoff: "621102",
      recipientName: "Nguyễn Hải Yến",
      recipientPhoneMasked: "094***2211",
      recipientPhoneLast4: "2211",
      recipientOtp: "721103",
      recipientPickupToken: "trk-uw-2a-1021",
      status: "INCIDENT",
      depositedAt: new Date(Date.now() - 6 * 3600 * 1000),
      matchedAt: new Date(Date.now() - 5.5 * 3600 * 1000),
      pickedUpAt: new Date(Date.now() - 5 * 3600 * 1000),
      droppedOffAt: new Date(Date.now() - 4 * 3600 * 1000),
      completedAt: new Date(Date.now() - 2 * 3600 * 1000),
      checkpoints: {
        create: [
          {
            stage: "MERCHANT_DEPOSIT",
            actorId: merchantHaDong.id,
            actorRole: "MERCHANT",
            photoUrl: "/demo/checkpoint-intact.svg",
            conditionStatus: "INTACT",
            note: "Shop nạp hộp carton + dán tem VOID-UW-2A-1021 vào ngăn S08 Ga Hà Đông.",
            capturedAt: new Date(Date.now() - 6 * 3600 * 1000),
          },
          {
            stage: "STUDENT_PICKUP",
            actorId: studentDemo.id,
            actorRole: "STUDENT",
            photoUrl: "/demo/checkpoint-intact.svg",
            conditionStatus: "INTACT",
            note: "Sinh viên kiểm tra vỏ hộp khô ráo, vuông góc, tem VOID nguyên vẹn 100%.",
            capturedAt: new Date(Date.now() - 5 * 3600 * 1000),
          },
          {
            stage: "STUDENT_DROPOFF",
            actorId: studentDemo.id,
            actorRole: "STUDENT",
            photoUrl: "/demo/checkpoint-intact.svg",
            conditionStatus: "INTACT",
            note: "Đã nạp tủ đích Ga Cát Linh ngăn S08 — vỏ ngoài & tem VOID nguyên vẹn như lúc nhận.",
            capturedAt: new Date(Date.now() - 4 * 3600 * 1000),
          },
          {
            stage: "RECEIVER_CLAIM",
            actorId: null,
            actorRole: "RECIPIENT",
            photoUrl: "/demo/checkpoint-inner-break.svg",
            conditionStatus: "INTACT",
            note: "Vỏ ngoài và tem VOID hoàn toàn nguyên vẹn, nhưng mở ra thấy 1 cốc gốm bên trong bị nứt vỡ do hộp rỗng không có xốp nổ.",
            capturedAt: new Date(Date.now() - 1.5 * 3600 * 1000),
          },
        ],
      },
    },
  });

  await prisma.incidentReport.create({
    data: {
      orderId: dispute1Order.id,
      reporterId: null,
      reporterName: "Nguyễn Hải Yến (Khách nhận)",
      type: "INNER_DAMAGE",
      description:
        "Vỏ hộp ngoài và tem niêm phong VOID-UW-2A-1021 hoàn toàn nguyên vẹn ở cả 4 mốc ảnh, nhưng khi mở hộp phát hiện 1 cốc gốm bên trong bị vỡ do Shop chỉ bọc giấy báo mỏng không có xốp chống sốc.",
      sealIntact: true,
      insuranceCovered: false,
      damagePercent: 50,
      status: "OPEN",
      resolutionNote:
        "Chờ Admin đối chiếu 4 Mốc Ảnh: áp dụng nguyên tắc Nguyên đai nguyên kiện để bảo vệ Sinh viên.",
    },
  });

  // Scenario 2 (UW-BS-1022): Mốc 1 & Mốc 2 INTACT, Mốc 3 & Mốc 4 show damp/dented corner (~30%)
  // during heavy Hanoi rainstorm -> PLUS Protection Fund compensates Shop & protects Student!
  const dispute2Order = await prisma.order.create({
    data: {
      trackingCode: "UW-BS-1022",
      merchantId: merchantDemo.id,
      studentId: studentBachKhoa.id,
      pickupLockerId: lockerByCode["BUS_CG"],
      dropoffLockerId: lockerByCode["BUS_HUST"],
      pickupSlotCode: "M07",
      dropoffSlotCode: "M07",
      transitMode: "BUS",
      recommendedLine: "Buýt 26 (ĐTC Cầu Giấy → ĐH Bách khoa)",
      stationCount: 6,
      itemTitle: "Loa Bluetooth Marshall Mini & Sách chuyên ngành (Gói PLUS)",
      itemCategory: "ELECTRONICS_ACC",
      weightKg: 1.2,
      lengthCm: 29,
      widthCm: 21,
      heightCm: 12,
      sizeCm: "29 × 21 × 12 cm",
      declaredValueVnd: 950000,
      protectionTier: "PLUS",
      protectionFeeVnd: 10000,
      invoiceProofUrl: "/demo/invoice-proof-sample.svg",
      packagingConfirmed: true,
      payoutStatus: "FROZEN",
      claimDeadlineAt: new Date(Date.now() + 20 * 3600 * 1000),
      merchantFeeVnd: 38000,
      motorbikeCompareVnd: 54000,
      rewardVnd: 22000,
      isZeroCod: true,
      isInsured: true,
      insurancePolicyNo: "INS-PLUS-2026-1022",
      prohibitedChecked: true,
      extraTimeMin: 6,
      peakLevel: "PEAK",
      crowdLevel: 4,
      co2SavedKg: 0.44,
      sealCode: "VOID-UW-BS-1022",
      sealPhotoUrl: "/demo/checkpoint-intact.svg",
      sealVerifiedAt: new Date(Date.now() - 4 * 3600 * 1000),
      qrPickupCode: "PICK-UW-BS-1022",
      otpPickup: "522101",
      qrDropoffCode: "DROP-UW-BS-1022",
      otpDropoff: "622102",
      recipientName: "Trần Quốc Bảo",
      recipientPhoneMasked: "091***9022",
      recipientPhoneLast4: "9022",
      recipientOtp: "722103",
      recipientPickupToken: "trk-uw-bs-1022",
      status: "INCIDENT",
      depositedAt: new Date(Date.now() - 5 * 3600 * 1000),
      matchedAt: new Date(Date.now() - 4.5 * 3600 * 1000),
      pickedUpAt: new Date(Date.now() - 4 * 3600 * 1000),
      droppedOffAt: new Date(Date.now() - 2.5 * 3600 * 1000),
      completedAt: new Date(Date.now() - 1 * 3600 * 1000),
      checkpoints: {
        create: [
          {
            stage: "MERCHANT_DEPOSIT",
            actorId: merchantDemo.id,
            actorRole: "MERCHANT",
            photoUrl: "/demo/checkpoint-intact.svg",
            conditionStatus: "INTACT",
            note: "Shop nạp hộp cứng có hóa đơn 950.000đ (Gói PLUS) + tem VOID-UW-BS-1022.",
            capturedAt: new Date(Date.now() - 5 * 3600 * 1000),
          },
          {
            stage: "STUDENT_PICKUP",
            actorId: studentBachKhoa.id,
            actorRole: "STUDENT",
            photoUrl: "/demo/checkpoint-intact.svg",
            conditionStatus: "INTACT",
            note: "Sinh viên mở tủ tại ĐTC Cầu Giấy: vỏ hộp đẹp, khô ráo, tem VOID nguyên.",
            capturedAt: new Date(Date.now() - 4 * 3600 * 1000),
          },
          {
            stage: "STUDENT_DROPOFF",
            actorId: studentBachKhoa.id,
            actorRole: "STUDENT",
            photoUrl: "/demo/checkpoint-wet-corner.svg",
            conditionStatus: "WET",
            note: "Gặp mưa giông đột ngột lúc xuống xe buýt 26 tại cổng ĐH Bách khoa — góc hộp hơi ẩm & móp nhẹ, tem VOID vẫn nguyên vẹn.",
            capturedAt: new Date(Date.now() - 2.5 * 3600 * 1000),
          },
          {
            stage: "RECEIVER_CLAIM",
            actorId: null,
            actorRole: "RECIPIENT",
            photoUrl: "/demo/checkpoint-wet-corner.svg",
            conditionStatus: "WET",
            note: "Tem VOID nguyên nhưng góc dưới hộp sách bị ngấm nước mưa và móp khoảng 30% giá trị thẩm mỹ.",
            capturedAt: new Date(Date.now() - 0.8 * 3600 * 1000),
          },
        ],
      },
    },
  });

  await prisma.incidentReport.create({
    data: {
      orderId: dispute2Order.id,
      reporterId: null,
      reporterName: "Trần Quốc Bảo (Khách nhận)",
      type: "WET_BOX",
      description:
        "Mốc 2 hộp còn khô đẹp nhưng Mốc 3 nạp tủ đích và Mốc 4 nhận hàng ghi nhận góc dưới hộp bị ẩm ướt nước mưa & móp nhẹ (~30%). Đề nghị kích hoạt Gói Bảo vệ PLUS bồi thường cho Shop và không bắt sinh viên đền oan.",
      sealIntact: true,
      insuranceCovered: true,
      damagePercent: 30,
      status: "OPEN",
      resolutionNote:
        "Đơn có Gói Bảo vệ PLUS + Hóa đơn 950.000đ. Chờ Admin chốt phân xử bồi thường từ Quỹ Bảo vệ.",
    },
  });

  await prisma.lockerAuditLog.createMany({
    data: [
      {
        lockerId: lockerByCode["C01"],
        slotCode: "S08",
        orderId: dispute1Order.id,
        actorId: studentDemo.id,
        actorRole: "STUDENT",
        action: "STUDENT_DROPOFF",
        note: "Mốc 3: Sinh viên chụp ảnh hộp nguyên đai nguyên kiện và chốt ngăn S08 Ga Cát Linh",
      },
      {
        lockerId: lockerByCode["BUS_HUST"],
        slotCode: "M07",
        orderId: dispute2Order.id,
        actorId: studentBachKhoa.id,
        actorRole: "STUDENT",
        action: "STUDENT_DROPOFF",
        note: "Mốc 3: Sinh viên chụp ảnh báo ẩm góc hộp do mưa giông và chốt ngăn M07 ĐH Bách khoa",
      },
    ],
  });

  // Enrich seeded demo orders UW-M3-1014 & UW-2A-1015 with realistic 24h claim deadline & checkpoints
  await prisma.order.update({
    where: { id: createdOrders["UW-M3-1014"].id },
    data: {
      payoutStatus: "PENDING_HOLD",
      payoutReleaseAt: new Date(Date.now() + 2 * 3600 * 1000),
      protectionTier: "BASIC",
    },
  });
  await prisma.order.update({
    where: { id: createdOrders["UW-2A-1015"].id },
    data: {
      payoutStatus: "RELEASED",
      claimDeadlineAt: new Date(Date.now() + 22 * 3600 * 1000),
      protectionTier: "PLUS",
      protectionFeeVnd: 6000,
      invoiceProofUrl: "/demo/invoice-proof-sample.svg",
    },
  });
  await prisma.orderCheckpoint.createMany({
    data: [
      {
        orderId: createdOrders["UW-M3-1014"].id,
        stage: "MERCHANT_DEPOSIT",
        actorId: merchantDemo.id,
        actorRole: "MERCHANT",
        photoUrl: "/demo/checkpoint-intact.svg",
        conditionStatus: "INTACT",
        note: "Shop chụp Mốc 1 hộp sách nguyên vẹn kèm tem VOID tại Ga Nhổn.",
        capturedAt: new Date(Date.now() - 2 * 3600 * 1000),
      },
      {
        orderId: createdOrders["UW-M3-1014"].id,
        stage: "STUDENT_PICKUP",
        actorId: studentDemo.id,
        actorRole: "STUDENT",
        photoUrl: "/demo/checkpoint-intact.svg",
        conditionStatus: "INTACT",
        note: "Sinh viên chụp Mốc 2 xác nhận vỏ & tem VOID nguyên vẹn.",
        capturedAt: new Date(Date.now() - 90 * 60 * 1000),
      },
      {
        orderId: createdOrders["UW-M3-1014"].id,
        stage: "STUDENT_DROPOFF",
        actorId: studentDemo.id,
        actorRole: "STUDENT",
        photoUrl: "/demo/checkpoint-intact.svg",
        conditionStatus: "INTACT",
        note: "Sinh viên chụp Mốc 3 chốt bàn giao ngăn S01 Ga ĐH Quốc gia HN.",
        capturedAt: new Date(Date.now() - 50 * 60 * 1000),
      },
    ],
  });

  // --------------------------------------------------------------------------
  // J. SEED LIVE SHIPMENT CONTROL TOWER TRACKING EVENTS & DWELL STATES (M7.7)
  // --------------------------------------------------------------------------
  const allLockerRows = await prisma.smartLocker.findMany();
  const lockerInfoByCode = new Map(allLockerRows.map((l) => [l.code, l]));
  const nowMs = Date.now();
  const minsAgo = (m: number) => new Date(nowMs - m * 60 * 1000);
  const hrsAgo = (h: number) => new Date(nowMs - h * 3600 * 1000);
  const hrsAhead = (h: number) => new Date(nowMs + h * 3600 * 1000);

  // Baseline tracking events for all orders created in loop
  const seededOrdersAll = await prisma.order.findMany({
    include: {
      pickupLocker: true,
      dropoffLocker: true,
      merchant: { select: { shopName: true, fullName: true } },
    },
  });

  const baseEvents = [];
  for (const o of seededOrdersAll) {
    if (["UW-M3-1011", "UW-2A-1012", "UW-M3-1014", "UW-BS-1013", "UW-2A-1015", "UW-BS-1016"].includes(o.trackingCode)) {
      continue;
    }
    const shopLabel = o.merchant.shopName || o.merchant.fullName;
    baseEvents.push({
      orderId: o.id,
      eventCode: "ORDER_CREATED",
      title: "Nhà bán hàng tạo vận đơn chuẩn hóa",
      description: `Đã ký quỹ Zero-COD & xuất tem niêm phong ${o.sealCode}.`,
      locationName: o.pickupLocker.name,
      slotNumber: o.pickupSlotCode,
      lat: o.pickupLocker.lat,
      lng: o.pickupLocker.lng,
      actorRole: "MERCHANT",
      actorName: shopLabel,
      createdAt: new Date(o.createdAt.getTime() - 10 * 60 * 1000),
    });
    if (o.depositedAt) {
      baseEvents.push({
        orderId: o.id,
        eventCode: "DEPOSITED_AT_ORIGIN",
        title: `Shop đã nạp kiện vào tủ đi ${o.pickupLocker.shortName}`,
        description: `Kiện hàng đã chốt ngăn ${o.pickupSlotCode || "M01"} kèm ảnh Mốc 1.`,
        locationName: o.pickupLocker.name,
        slotNumber: o.pickupSlotCode,
        lat: o.pickupLocker.lat,
        lng: o.pickupLocker.lng,
        actorRole: "MERCHANT",
        actorName: shopLabel,
        createdAt: o.depositedAt,
      });
    }
    await prisma.order.update({
      where: { id: o.id },
      data: {
        currentLat:
          o.status === "DROPPED_OFF_DEST" || o.status === "COMPLETED"
            ? o.dropoffLocker.lat
            : o.pickupLocker.lat,
        currentLng:
          o.status === "DROPPED_OFF_DEST" || o.status === "COMPLETED"
            ? o.dropoffLocker.lng
            : o.pickupLocker.lng,
        currentLocationLabel:
          o.status === "DROPPED_OFF_DEST" || o.status === "COMPLETED"
            ? o.dropoffLocker.name
            : o.pickupLocker.name,
        ...(o.status === "DROPPED_OFF_DEST"
          ? {
              depositedAtDestAt: o.droppedOffAt ?? hrsAgo(4),
              pickupDeadlineAt: new Date((o.droppedOffAt ?? hrsAgo(4)).getTime() + 48 * 3600 * 1000),
            }
          : {}),
        ...(o.status === "COMPLETED"
          ? {
              depositedAtDestAt: o.droppedOffAt ?? hrsAgo(6),
              customerPickedUpAt: o.completedAt ?? hrsAgo(2),
              pickedUpBy: "RECEIVER",
            }
          : {}),
      },
    });
  }
  if (baseEvents.length > 0) {
    await prisma.orderTrackingEvent.createMany({ data: baseEvents });
  }

  // Scenario (1A): In-transit on Metro 3 (UW-M3-1011: S4 Cầu Diễn -> S8 Cầu Giấy, currently passing S6 ĐH QGHN)
  const s4 = lockerInfoByCode.get("S4")!;
  const s5 = lockerInfoByCode.get("S5")!;
  const s6 = lockerInfoByCode.get("S6")!;
  await prisma.order.update({
    where: { id: createdOrders["UW-M3-1011"].id },
    data: {
      status: "IN_TRANSIT",
      currentLat: s6.lat,
      currentLng: s6.lng,
      currentLocationLabel: "Đang đi qua Ga ĐH Quốc gia Hà Nội (S6) · Tuyến Metro 3",
      estimatedArrivalAt: new Date(nowMs + 4 * 60 * 1000),
    },
  });
  await prisma.orderTrackingEvent.createMany({
    data: [
      {
        orderId: createdOrders["UW-M3-1011"].id,
        eventCode: "ORDER_CREATED",
        title: "Shop tạo đơn Metro 3 (Cầu Diễn → Cầu Giấy)",
        description: "Đã ký quỹ Zero-COD & kích hoạt bảo vệ kiện hàng.",
        locationName: s4.name,
        slotNumber: "S02",
        lat: s4.lat,
        lng: s4.lng,
        actorRole: "MERCHANT",
        actorName: merchantDemo.shopName || merchantDemo.fullName,
        createdAt: minsAgo(48),
      },
      {
        orderId: createdOrders["UW-M3-1011"].id,
        eventCode: "DEPOSITED_AT_ORIGIN",
        title: "Đã nạp kiện vào Smart Locker Ga Cầu Diễn",
        description: "Shop chụp Ảnh Mốc 1 và chốt ngăn S02.",
        locationName: s4.name,
        slotNumber: "S02",
        lat: s4.lat,
        lng: s4.lng,
        actorRole: "MERCHANT",
        actorName: merchantDemo.shopName || merchantDemo.fullName,
        createdAt: minsAgo(40),
      },
      {
        orderId: createdOrders["UW-M3-1011"].id,
        eventCode: "STUDENT_ASSIGNED",
        title: "Sinh viên cùng tuyến Metro 3 đã nhận đơn",
        description: "Khớp 98% tuyến đi học Nhổn → Cầu Giấy.",
        locationName: s4.name,
        lat: s4.lat,
        lng: s4.lng,
        actorRole: "STUDENT",
        actorName: studentDemo.fullName,
        createdAt: minsAgo(25),
      },
      {
        orderId: createdOrders["UW-M3-1011"].id,
        eventCode: "PICKED_UP_ORIGIN",
        title: "Sinh viên đã mở tủ lấy hàng & chụp Mốc 2",
        description: "Hộp cứng & tem VOID nguyên vẹn 100%, chuẩn bị lên tàu Metro 3.",
        locationName: s4.name,
        slotNumber: "S02",
        lat: s4.lat,
        lng: s4.lng,
        actorRole: "STUDENT",
        actorName: studentDemo.fullName,
        createdAt: minsAgo(14),
      },
      {
        orderId: createdOrders["UW-M3-1011"].id,
        eventCode: "IN_TRANSIT_STATION",
        title: "Đoàn tàu Metro 3 đi qua Ga Lê Đức Thọ (S5)",
        description: "Sinh viên check-in vị trí chặng giữa — ETA dự kiến 6 phút.",
        locationName: s5.name,
        lat: s5.lat,
        lng: s5.lng,
        actorRole: "STUDENT",
        actorName: studentDemo.fullName,
        createdAt: minsAgo(8),
      },
      {
        orderId: createdOrders["UW-M3-1011"].id,
        eventCode: "IN_TRANSIT_STATION",
        title: "Đoàn tàu Metro 3 đi qua Ga ĐH Quốc gia Hà Nội (S6)",
        description: "Còn 2 ga (Chùa Hà → Cầu Giấy), dự kiến nạp tủ đích sau 4 phút.",
        locationName: s6.name,
        lat: s6.lat,
        lng: s6.lng,
        actorRole: "STUDENT",
        actorName: studentDemo.fullName,
        createdAt: minsAgo(3),
      },
    ],
  });

  await prisma.orderLocationPing.createMany({
    data: [
      {
        orderId: createdOrders["UW-M3-1011"].id,
        lat: s4.lat,
        lng: s4.lng,
        accuracyM: 14,
        speedKmh: 28,
        recordedAt: minsAgo(15),
      },
      {
        orderId: createdOrders["UW-M3-1011"].id,
        lat: s5.lat,
        lng: s5.lng,
        accuracyM: 12,
        speedKmh: 34,
        recordedAt: minsAgo(8),
      },
      {
        orderId: createdOrders["UW-M3-1011"].id,
        lat: s6.lat,
        lng: s6.lng,
        accuracyM: 11,
        speedKmh: 31,
        recordedAt: minsAgo(3),
      },
    ],
  });
  await prisma.order.update({
    where: { id: createdOrders["UW-M3-1011"].id },
    data: {
      lastGpsAt: minsAgo(3),
      gpsAccuracyM: 11,
      gpsSpeedKmh: 31,
      gpsActive: true,
    },
  });

  // Scenario (1B): In-transit on Metro 2A (UW-2A-1012: C08 Văn Quán -> C03 Thái Hà, currently passing C05 Thượng Đình)
  const c08 = lockerInfoByCode.get("C08")!;
  const c07 = lockerInfoByCode.get("C07")!;
  const c06 = lockerInfoByCode.get("C06")!;
  const c05 = lockerInfoByCode.get("C05")!;
  await prisma.order.update({
    where: { id: createdOrders["UW-2A-1012"].id },
    data: {
      status: "IN_TRANSIT",
      currentLat: c05.lat,
      currentLng: c05.lng,
      currentLocationLabel: "Đang đi qua Ga Thượng Đình (C05) · Tuyến Metro 2A",
      lastGpsAt: minsAgo(4),
      gpsAccuracyM: 15,
      gpsSpeedKmh: 33,
      gpsActive: true,
      estimatedArrivalAt: new Date(nowMs + 4 * 60 * 1000),
    },
  });
  await prisma.orderLocationPing.createMany({
    data: [
      {
        orderId: createdOrders["UW-2A-1012"].id,
        lat: c08.lat,
        lng: c08.lng,
        accuracyM: 18,
        speedKmh: 26,
        recordedAt: minsAgo(22),
      },
      {
        orderId: createdOrders["UW-2A-1012"].id,
        lat: c07.lat,
        lng: c07.lng,
        accuracyM: 14,
        speedKmh: 32,
        recordedAt: minsAgo(16),
      },
      {
        orderId: createdOrders["UW-2A-1012"].id,
        lat: c06.lat,
        lng: c06.lng,
        accuracyM: 13,
        speedKmh: 35,
        recordedAt: minsAgo(11),
      },
      {
        orderId: createdOrders["UW-2A-1012"].id,
        lat: c05.lat,
        lng: c05.lng,
        accuracyM: 15,
        speedKmh: 33,
        recordedAt: minsAgo(4),
      },
    ],
  });
  await prisma.orderTrackingEvent.createMany({
    data: [
      {
        orderId: createdOrders["UW-2A-1012"].id,
        eventCode: "DEPOSITED_AT_ORIGIN",
        title: "Shop nạp kiện vào Smart Locker Ga Văn Quán (C08)",
        description: "Kiện bàn phím cơ bọc chống sốc, tem VOID nguyên vẹn.",
        locationName: c08.name,
        slotNumber: "M02",
        lat: c08.lat,
        lng: c08.lng,
        actorRole: "MERCHANT",
        actorName: merchantHaDong.shopName || merchantHaDong.fullName,
        createdAt: minsAgo(55),
      },
      {
        orderId: createdOrders["UW-2A-1012"].id,
        eventCode: "PICKED_UP_ORIGIN",
        title: "Sinh viên Hạng Vàng lấy hàng tại Ga Văn Quán",
        description: "Đã xác thực ảnh Mốc 2, lên tàu Metro 2A hướng Cát Linh.",
        locationName: c08.name,
        slotNumber: "M02",
        lat: c08.lat,
        lng: c08.lng,
        actorRole: "STUDENT",
        actorName: studentHaDong.fullName,
        createdAt: minsAgo(22),
      },
      {
        orderId: createdOrders["UW-2A-1012"].id,
        eventCode: "IN_TRANSIT_STATION",
        title: "Qua Ga Phùng Khoang (C07) & Ga Vành Đai 3 (C06)",
        description: "Tàu chạy đúng biểu đồ cao điểm 6 phút/chuyến.",
        locationName: c06.name,
        lat: c06.lat,
        lng: c06.lng,
        actorRole: "STUDENT",
        actorName: studentHaDong.fullName,
        createdAt: minsAgo(11),
      },
      {
        orderId: createdOrders["UW-2A-1012"].id,
        eventCode: "IN_TRANSIT_STATION",
        title: "Đang đi qua Ga Thượng Đình (C05)",
        description: "Sắp qua Ga Láng (C04) để nạp tủ đích Ga Thái Hà (C03) sau ~4 phút.",
        locationName: c05.name,
        lat: c05.lat,
        lng: c05.lng,
        actorRole: "STUDENT",
        actorName: studentHaDong.fullName,
        createdAt: minsAgo(4),
      },
    ],
  });

  // Scenario (2): Dropped at dest locker 3 hours ago — Customer NOT YET collected (UW-M3-1014)
  const s1 = lockerInfoByCode.get("S1")!;
  const order1014Row = await prisma.order.findUnique({
    where: { id: createdOrders["UW-M3-1014"].id },
    select: { dropoffSlotCode: true },
  });
  const slot1014 = order1014Row?.dropoffSlotCode || "S02";
  await prisma.order.update({
    where: { id: createdOrders["UW-M3-1014"].id },
    data: {
      currentLat: s6.lat,
      currentLng: s6.lng,
      currentLocationLabel: `Đã vào Tủ gửi đồ Ga ĐH Quốc gia Hà Nội (S6) · Ngăn ${slot1014}`,
      gpsActive: false,
      droppedOffAt: hrsAgo(3),
      depositedAtDestAt: hrsAgo(3),
      pickupDeadlineAt: hrsAhead(45),
      customerPickedUpAt: null,
      pickedUpBy: null,
      reminderCount: 0,
    },
  });
  await prisma.orderTrackingEvent.createMany({
    data: [
      {
        orderId: createdOrders["UW-M3-1014"].id,
        eventCode: "DEPOSITED_AT_ORIGIN",
        title: "Shop nạp kiện vào Smart Locker Ga Nhổn (S1)",
        description: "Đã lưu Ảnh Mốc 1 và chốt khóa ngăn S04.",
        locationName: s1.name,
        slotNumber: "S04",
        lat: s1.lat,
        lng: s1.lng,
        actorRole: "MERCHANT",
        actorName: merchantDemo.shopName || merchantDemo.fullName,
        createdAt: hrsAgo(4.5),
      },
      {
        orderId: createdOrders["UW-M3-1014"].id,
        eventCode: "PICKED_UP_ORIGIN",
        title: "Sinh viên lấy hàng tại Ga Nhổn (S1) — Tuyến Metro 3",
        description: "Chụp Mốc 2 tem VOID nguyên vẹn, lên tàu đi hướng Cầu Giấy.",
        locationName: s1.name,
        slotNumber: "S04",
        lat: s1.lat,
        lng: s1.lng,
        actorRole: "STUDENT",
        actorName: studentDemo.fullName,
        createdAt: hrsAgo(3.5),
      },
      {
        orderId: createdOrders["UW-M3-1014"].id,
        eventCode: "DROPPED_AT_DEST",
        title: "Hàng đã vào Smart Locker đích — Chờ khách tới lấy",
        description: "Sinh viên chụp Ảnh Mốc 3 chốt ngăn S01. Hệ thống đã cấp mã OTP 6 số cho khách Lê Quỳnh Chi (Hạn giữ tủ 48 giờ).",
        locationName: s6.name,
        slotNumber: "S01",
        lat: s6.lat,
        lng: s6.lng,
        actorRole: "STUDENT",
        actorName: studentDemo.fullName,
        createdAt: hrsAgo(3),
      },
    ],
  });

  // Scenario (3): Dropped at dest locker 30 hours ago — Overdue >24h & approaching 48h — Customer NOT YET collected (UW-BS-1013)
  const busHuce = lockerInfoByCode.get("BUS_HUCE")!;
  const busHvnh = lockerInfoByCode.get("BUS_HVNH")!;
  await prisma.order.update({
    where: { id: createdOrders["UW-BS-1013"].id },
    data: {
      currentLat: busHvnh.lat,
      currentLng: busHvnh.lng,
      currentLocationLabel: "Smart Locker HV Ngân hàng / Chùa Bộc · Ngăn M01 (Quá 24h chưa lấy)",
      droppedOffAt: hrsAgo(30),
      depositedAtDestAt: hrsAgo(30),
      pickupDeadlineAt: hrsAhead(18),
      customerPickedUpAt: null,
      pickedUpBy: null,
      reminderCount: 1,
      lastRemindedAt: hrsAgo(5),
    },
  });
  await prisma.orderTrackingEvent.createMany({
    data: [
      {
        orderId: createdOrders["UW-BS-1013"].id,
        eventCode: "DEPOSITED_AT_ORIGIN",
        title: "Shop nạp kiện tại trạm ĐH Xây dựng",
        description: "Kiện mô hình kiến trúc đã nạp ngăn M02.",
        locationName: busHuce.name,
        slotNumber: "M02",
        lat: busHuce.lat,
        lng: busHuce.lng,
        actorRole: "MERCHANT",
        actorName: merchantDemo.shopName || merchantDemo.fullName,
        createdAt: hrsAgo(32),
      },
      {
        orderId: createdOrders["UW-BS-1013"].id,
        eventCode: "DROPPED_AT_DEST",
        title: "Đã nạp kiện vào tủ đích HV Ngân hàng (Chùa Bộc)",
        description: "Chốt ngăn M01 an toàn qua tuyến Buýt 26 / 35A.",
        locationName: busHvnh.name,
        slotNumber: "M01",
        lat: busHvnh.lat,
        lng: busHvnh.lng,
        actorRole: "STUDENT",
        actorName: studentBachKhoa.fullName,
        createdAt: hrsAgo(30),
      },
      {
        orderId: createdOrders["UW-BS-1013"].id,
        eventCode: "OVERDUE_ALERT",
        title: "Cảnh báo quá 24 giờ khách chưa đến tủ lấy hàng",
        description: "Kiện hàng đã nằm tủ hơn 24h (còn 18h trước hạn chót 48h). Đề nghị nhắc khách.",
        locationName: busHvnh.name,
        slotNumber: "M01",
        lat: busHvnh.lat,
        lng: busHvnh.lng,
        actorRole: "SYSTEM",
        actorName: "Hệ thống Giám sát SLA UniWay",
        createdAt: hrsAgo(6),
      },
      {
        orderId: createdOrders["UW-BS-1013"].id,
        eventCode: "CUSTOMER_REMINDED",
        title: "Đã gửi tin nhắc khách lần 1 (Zalo/SMS)",
        description: "Gửi lại mã OTP mở tủ 24/7 và địa chỉ tủ HV Ngân hàng cho khách Nguyễn Phương Anh.",
        locationName: busHvnh.name,
        slotNumber: "M01",
        lat: busHvnh.lat,
        lng: busHvnh.lng,
        actorRole: "MERCHANT",
        actorName: merchantDemo.shopName || merchantDemo.fullName,
        createdAt: hrsAgo(5),
      },
    ],
  });

  // Scenario (4A): Customer collected TODAY — Primary Receiver (UW-2A-1015)
  const c12 = lockerInfoByCode.get("C12")!;
  const c01 = lockerInfoByCode.get("C01")!;
  await prisma.order.update({
    where: { id: createdOrders["UW-2A-1015"].id },
    data: {
      currentLat: c01.lat,
      currentLng: c01.lng,
      currentLocationLabel: "Khách chính chủ đã nhận hoàn tất tại Ga Cát Linh (C01)",
      droppedOffAt: hrsAgo(4.5),
      depositedAtDestAt: hrsAgo(4.5),
      pickupDeadlineAt: hrsAhead(43.5),
      customerPickedUpAt: hrsAgo(1.5),
      completedAt: hrsAgo(1.5),
      pickedUpBy: "RECEIVER",
      buyerConfirmedAt: hrsAgo(1),
    },
  });
  await prisma.orderTrackingEvent.createMany({
    data: [
      {
        orderId: createdOrders["UW-2A-1015"].id,
        eventCode: "DEPOSITED_AT_ORIGIN",
        title: "Shop nạp kiện tại Ga Yên Nghĩa (C12)",
        description: "Đã lưu Ảnh Mốc 1 tại ngăn S03.",
        locationName: c12.name,
        slotNumber: "S03",
        lat: c12.lat,
        lng: c12.lng,
        actorRole: "MERCHANT",
        actorName: merchantHaDong.shopName || merchantHaDong.fullName,
        createdAt: hrsAgo(6),
      },
      {
        orderId: createdOrders["UW-2A-1015"].id,
        eventCode: "DROPPED_AT_DEST",
        title: "Sinh viên nạp tủ đích Ga Cát Linh (C01)",
        description: "Hoàn tất vận chuyển Metro 2A vào ngăn S01.",
        locationName: c01.name,
        slotNumber: "S01",
        lat: c01.lat,
        lng: c01.lng,
        actorRole: "STUDENT",
        actorName: studentDemo.fullName,
        createdAt: hrsAgo(4.5),
      },
      {
        orderId: createdOrders["UW-2A-1015"].id,
        eventCode: "CUSTOMER_COLLECTED",
        title: "Khách chính chủ đã mở tủ lấy hàng thành công",
        description: "Chu Minh Đức nhập mã OTP 6 số mở ngăn S01 (Thời gian lưu tủ: 3 giờ 00 phút).",
        locationName: c01.name,
        slotNumber: "S01",
        lat: c01.lat,
        lng: c01.lng,
        actorRole: "RECEIVER",
        actorName: "Chu Minh Đức (Chính chủ)",
        createdAt: hrsAgo(1.5),
      },
      {
        orderId: createdOrders["UW-2A-1015"].id,
        eventCode: "RECEIVER_CONFIRMED",
        title: "Khách bấm xác nhận hàng nguyên vẹn",
        description: "Đã hoàn tất đối soát & giải ngân thù lao cho sinh viên.",
        locationName: c01.name,
        slotNumber: "S01",
        lat: c01.lat,
        lng: c01.lng,
        actorRole: "RECEIVER",
        actorName: "Chu Minh Đức",
        createdAt: hrsAgo(1),
      },
    ],
  });

  // Scenario (4B): Customer collected TODAY — Authorized PROXY Recipient (UW-BS-1016, merchantDemo)
  const busHust = lockerInfoByCode.get("BUS_HUST")!;
  const busCg = lockerInfoByCode.get("BUS_CG")!;
  await prisma.order.update({
    where: { id: createdOrders["UW-BS-1016"].id },
    data: {
      currentLat: busCg.lat,
      currentLng: busCg.lng,
      currentLocationLabel: "Người thân nhận hộ đã lấy hàng tại ĐTC Cầu Giấy",
      droppedOffAt: hrsAgo(3.5),
      depositedAtDestAt: hrsAgo(3.5),
      pickupDeadlineAt: hrsAhead(44.5),
      customerPickedUpAt: minsAgo(45),
      completedAt: minsAgo(45),
      pickedUpBy: "PROXY",
      proxyRecipientName: "Trần Hải Anh (Em trai)",
      proxyOtp: "482910",
      proxyAuthorizedAt: hrsAgo(2),
      proxyUsedAt: minsAgo(45),
    },
  });
  await prisma.orderTrackingEvent.createMany({
    data: [
      {
        orderId: createdOrders["UW-BS-1016"].id,
        eventCode: "DEPOSITED_AT_ORIGIN",
        title: "Shop nạp kiện tại trạm ĐH Bách khoa",
        description: "Kiện vở Campus & bút kỹ thuật nạp ngăn M02.",
        locationName: busHust.name,
        slotNumber: "M02",
        lat: busHust.lat,
        lng: busHust.lng,
        actorRole: "MERCHANT",
        actorName: merchantDemo.shopName || merchantDemo.fullName,
        createdAt: hrsAgo(5),
      },
      {
        orderId: createdOrders["UW-BS-1016"].id,
        eventCode: "DROPPED_AT_DEST",
        title: "Sinh viên nạp tủ đích ĐTC Cầu Giấy (Buýt 26)",
        description: "Chốt ngăn M01 kèm Ảnh Mốc 3 nguyên vẹn.",
        locationName: busCg.name,
        slotNumber: "M01",
        lat: busCg.lat,
        lng: busCg.lng,
        actorRole: "STUDENT",
        actorName: studentDemo.fullName,
        createdAt: hrsAgo(3.5),
      },
      {
        orderId: createdOrders["UW-BS-1016"].id,
        eventCode: "CUSTOMER_COLLECTED",
        title: "Người nhận hộ (Proxy) đã mở tủ lấy hàng thành công",
        description: "Trần Hải Anh (Em trai) dùng mã proxyOtp 1 lần mở ngăn M01 (Lưu tủ: 2 giờ 45 phút).",
        locationName: busCg.name,
        slotNumber: "M01",
        lat: busCg.lat,
        lng: busCg.lng,
        actorRole: "PROXY",
        actorName: "Trần Hải Anh (Em trai — Nhận hộ)",
        createdAt: minsAgo(45),
      },
    ],
  });

  // Multi-provider Locker & Vietnam Driver Patterns sample metadata on seeded orders
  if (createdOrders["UW-2A-1002"]) {
    await prisma.order.update({
      where: { id: createdOrders["UW-2A-1002"].id },
      data: {
        serviceTier: "DIRECT_EXPRESS",
        rewardVnd: 29000,
        lockerFeeVnd: 4000,
        platformFeeVnd: 5000,
        merchantFeeVnd: 38000,
      },
    });
  }
  if (createdOrders["UW-2A-1003"]) {
    await prisma.order.update({
      where: { id: createdOrders["UW-2A-1003"].id },
      data: {
        serviceTier: "SAVER_BATCH",
        lockerFeeVnd: 4000,
        platformFeeVnd: 3000,
        externalPickupSlot: "VB12",
        externalPickupCode: encryptAccessCode("684219"),
      },
    });
  }
  if (createdOrders["UW-M3-1011"]) {
    await prisma.order.update({
      where: { id: createdOrders["UW-M3-1011"].id },
      data: {
        orderKind: "INTER_STORE_TRANSFER",
        sourceBranchName: "Chi nhánh 1 — Nhà sách Cầu Giấy (Xuân Thủy)",
        destBranchName: "Chi nhánh 2 — Nhà sách Nhổn (ĐH Công nghiệp)",
        serviceTier: "SAVER_BATCH",
        lockerFeeVnd: 4000,
        platformFeeVnd: 3000,
        externalPickupSlot: "VTL-08",
        externalPickupCode: encryptAccessCode("529104"),
      },
    });
  }
  if (createdOrders["UW-2A-1015"]) {
    await prisma.order.update({
      where: { id: createdOrders["UW-2A-1015"].id },
      data: {
        privacyScrubbedAt: minsAgo(25),
      },
    });
  }
  if (createdOrders["UW-BS-1006"]) {
    await prisma.order.update({
      where: { id: createdOrders["UW-BS-1006"].id },
      data: {
        serviceTier: "SAVER_BATCH",
        lockerFeeVnd: 2000,
        platformFeeVnd: 2000,
      },
    });
  }

  // Referred classmate invited via studentDemo's referral code (UNI-QUAN24)
  await prisma.user.create({
    data: {
      email: "sv.banmoi@uniway.vn",
      passwordHash: demoPasswordHash,
      fullName: "Hoàng Gia Huy",
      phoneMasked: "096***8104",
      role: "STUDENT",
      dob: new Date("2005-09-12"),
      universityName: "ĐH Giao thông Vận tải (UTC)",
      campusArea: AREA_1,
      studentCode: "231230881",
      studentCardUrl: "/demo/student-card-utc.svg",
      studentIdVerified: true,
      verificationStatus: "VERIFIED",
      isAvailable: true,
      referralCode: "UNI-HUY25",
      referredById: studentDemo.id,
      referralRewarded: false,
      walletBalance: 0,
      pendingBalance: 0,
      trustScore: 100,
      trustTier: "BRONZE",
      completedOrders: 0,
      totalCo2Saved: 0,
      ratingAvg: 5.0,
    },
  });

  console.log("✅ Đã nạp chuẩn Global Playbook: Ảnh sơ đồ định vị 36 trạm, Mã giới thiệu UNI-QUAN24 (+15k), đơn Chuyển kho 2 chi nhánh & Ẩn dữ liệu liên hệ sau hoàn tất.");

  console.log("✅ Đã nạp mạng lưới 4 đối tác tủ & quầy PUDO (Viettel SmartBox, VNPost Post Smart, SantaPocket, UniWay PUDO + pudo@uniway.vn).");
  console.log("✅ Đã nạp dữ liệu hành trình trực tuyến Control Tower (Metro 2A/3 đang chạy, chờ lấy 3h, quá hạn 30h, đã lấy chính chủ & nhận hộ).");
  console.log("✅ Đã nạp 02 kịch bản Tranh chấp 4 Mốc Ảnh (UW-2A-1021 Lỗi đóng gói Shop & UW-BS-1022 Mưa ướt Gói PLUS).");
  console.log("✅ Đã nạp đơn Tiếp sức 2 chặng (UW-RL-1019), đơn Hoàn trả (UW-RT-1020), Chat ẩn danh & Webhook log.");
  console.log("✅ Đã nạp lịch sử ví, VietQR PaymentOrder, thông báo In-App, ticket bảo hiểm & LockerAuditLog.");
  console.log("🎉 HOÀN TẤT SEED DỮ LIỆU THƯƠNG MẠI UNIWAY HÀ NỘI!");
}

main()
  .catch((e) => {
    console.error("❌ Lỗi khi seed database:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
