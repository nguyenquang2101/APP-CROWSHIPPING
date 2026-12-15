// Vietnam Legal, Postal Safety, PDPD (Decree 13/2023/NĐ-CP) & Hanoi University Helpers
// Pure module — safe for both Client Components and Server Route Handlers.

export const VN_COLLABORATOR_TAX_RULES = {
  SINGLE_PAYOUT_NO_WITHHOLDING_MAX_VND: 1_999_000,
  WITHHOLDING_THRESHOLD_VND: 2_000_000,
  PROVISIONAL_WITHHOLDING_RATE: 0.1, // 10% theo Thông tư 111/2013/TT-BTC khi chi trả >= 2.000.000đ/lần
} as const;

export function normalizeVietnamPhone(raw: string): string {
  const cleaned = raw.replace(/[\s.()-]/g, "").trim();
  if (cleaned.startsWith("+84")) {
    return "0" + cleaned.slice(3);
  }
  if (cleaned.startsWith("84") && cleaned.length >= 11) {
    return "0" + cleaned.slice(2);
  }
  return cleaned;
}

/**
 * Validates real Vietnam mobile (03x, 05x, 07x, 08x, 09x — 10 digits)
 * or Hanoi / Vietnam landline numbers (02x — 10-11 digits).
 */
export function isValidVietnamPhone(raw: string): boolean {
  const norm = normalizeVietnamPhone(raw);
  return /^(0[35789]\d{8}|02\d{8,9})$/.test(norm);
}

export function isStrongSignupPassword(pw: string): boolean {
  return pw.length >= 8 && /[A-Za-z]/.test(pw) && /\d/.test(pw);
}

interface HanoiDomainMapping {
  suffixes: string[];
  universityName: string;
  campusArea: string;
}

const HANOI_EDU_DOMAIN_MAPPINGS: HanoiDomainMapping[] = [
  {
    suffixes: ["utc.edu.vn"],
    universityName: "ĐH Giao thông Vận tải (UTC)",
    campusArea: "Cầu Giấy – Xuân Thủy",
  },
  {
    suffixes: ["vnu.edu.vn"],
    universityName: "ĐH Quốc gia Hà Nội (VNU)",
    campusArea: "Cầu Giấy – Xuân Thủy",
  },
  {
    suffixes: ["hnue.edu.vn"],
    universityName: "ĐH Sư phạm Hà Nội (HNUE)",
    campusArea: "Cầu Giấy – Xuân Thủy",
  },
  {
    suffixes: ["haui.edu.vn"],
    universityName: "ĐH Công nghiệp Hà Nội (HaUI)",
    campusArea: "Cầu Giấy – Xuân Thủy",
  },
  {
    suffixes: ["hus.edu.vn"],
    universityName: "ĐH Khoa học Tự nhiên (HUS)",
    campusArea: "Hà Đông – Nguyễn Trãi",
  },
  {
    suffixes: ["ussh.edu.vn"],
    universityName: "ĐH KHXH&NV (USSH)",
    campusArea: "Hà Đông – Nguyễn Trãi",
  },
  {
    suffixes: ["hanu.edu.vn"],
    universityName: "ĐH Hà Nội (HANU)",
    campusArea: "Hà Đông – Nguyễn Trãi",
  },
  {
    suffixes: ["hau.edu.vn"],
    universityName: "ĐH Kiến trúc Hà Nội (HAU)",
    campusArea: "Hà Đông – Nguyễn Trãi",
  },
  {
    suffixes: ["ptit.edu.vn"],
    universityName: "HV Công nghệ Bưu chính Viễn thông (PTIT)",
    campusArea: "Hà Đông – Nguyễn Trãi",
  },
  {
    suffixes: ["hust.edu.vn"],
    universityName: "ĐH Bách khoa Hà Nội (HUST)",
    campusArea: "Bách – Kinh – Xây",
  },
  {
    suffixes: ["neu.edu.vn"],
    universityName: "ĐH Kinh tế Quốc dân (NEU)",
    campusArea: "Bách – Kinh – Xây",
  },
  {
    suffixes: ["huce.edu.vn", "nuce.edu.vn"],
    universityName: "ĐH Xây dựng Hà Nội (HUCE)",
    campusArea: "Bách – Kinh – Xây",
  },
  {
    suffixes: ["hvnh.edu.vn", "bav.edu.vn"],
    universityName: "Học viện Ngân hàng (BA)",
    campusArea: "Đống Đa – Chùa Bộc – Láng",
  },
  {
    suffixes: ["tlu.edu.vn", "wru.vn"],
    universityName: "ĐH Thủy lợi (TLU)",
    campusArea: "Đống Đa – Chùa Bộc – Láng",
  },
  {
    suffixes: ["ftu.edu.vn"],
    universityName: "ĐH Ngoại thương (FTU)",
    campusArea: "Đống Đa – Chùa Bộc – Láng",
  },
  {
    suffixes: ["dav.edu.vn"],
    universityName: "Học viện Ngoại giao (DAV)",
    campusArea: "Đống Đa – Chùa Bộc – Láng",
  },
];

export function detectHanoiUniversityByEmail(email: string): {
  isEduEmail: boolean;
  universityName: string | null;
  campusArea: string | null;
} {
  const trimmed = email.trim().toLowerCase();
  const atIdx = trimmed.lastIndexOf("@");
  if (atIdx < 0) return { isEduEmail: false, universityName: null, campusArea: null };
  const domain = trimmed.slice(atIdx + 1);
  if (!domain) return { isEduEmail: false, universityName: null, campusArea: null };

  for (const m of HANOI_EDU_DOMAIN_MAPPINGS) {
    if (m.suffixes.some((sfx) => domain === sfx || domain.endsWith("." + sfx))) {
      return {
        isEduEmail: true,
        universityName: m.universityName,
        campusArea: m.campusArea,
      };
    }
  }

  if (domain.endsWith(".edu.vn") || domain.endsWith(".ac.vn")) {
    return { isEduEmail: true, universityName: null, campusArea: null };
  }

  return { isEduEmail: false, universityName: null, campusArea: null };
}

export interface LegalPillarSection {
  id: string;
  badge: string;
  title: string;
  legalBasis: string;
  bullets: string[];
}

export const UNIWAY_LEGAL_PILLARS: LegalPillarSection[] = [
  {
    id: "student-collaborator",
    badge: "Bộ luật Dân sự 2015",
    title: "1. Quy chế Cộng tác viên Sinh viên Độc lập & Nguyên đai nguyên kiện",
    legalBasis: "Điều 530–541 Bộ luật Dân sự 2015 về Hợp đồng vận chuyển tài sản",
    bullets: [
      "Sinh viên tham gia với tư cách cộng tác viên dân sự độc lập từ đủ 18 tuổi trở lên; tự do bật/tắt nhận đơn theo lịch học, tuyệt đối không áp chỉ tiêu (KPI) ngày/tuần và không phạt khi bỏ qua hoặc nhường lại đơn chưa lấy.",
      "Nguyên tắc 0đ ứng vốn & 0đ thế chấp: Sinh viên không thu tiền mặt (Zero-COD) và không bao giờ phải đặt cọc giá trị món hàng.",
      "Bảo vệ 'Nguyên đai, nguyên kiện': Khi ảnh chụp Mốc 2 (lấy tủ đi) và Mốc 3 (nạp tủ đích) chứng minh vỏ hộp và tem niêm phong VOID còn nguyên vẹn, sinh viên được miễn trừ 100% trách nhiệm đối với hư hỏng bên trong do lỗi đóng gói của cửa hàng.",
      "Giới hạn trách nhiệm công bằng: Lỗi khách quan (mưa bão, kẹt chốt tủ khóa) sinh viên được bồi hoàn phụ cấp di chuyển +5.000đ và 0đ phạt; trường hợp sơ suất nhẹ không cố ý, mức khấu trừ tối đa không vượt quá 50.000đ–100.000đ, phần vượt do Quỹ Bảo vệ Hàng hóa UniWay chi trả.",
    ],
  },
  {
    id: "postal-metro-safety",
    badge: "Luật Bưu chính & Nội quy Hanoi Metro",
    title: "2. Danh mục Hàng cấm & Quy chuẩn Hành lý Vận tải Công cộng Hà Nội",
    legalBasis: "Điều 12 Luật Bưu chính 2010 & Nội quy Hành khách Hanoi Metro / Xe buýt Hà Nội",
    bullets: [
      "Giới hạn kích thước khắt khe phù hợp tàu điện & xe buýt: Trọng lượng tối đa ≤ 2,0 kg (kể cả khi gộp tối đa 3 đơn cùng tuyến), kích thước mỗi kiện ≤ 35 × 25 × 15 cm (cỡ hộp giày) để xếp gọn hoàn toàn trong ba lô sinh viên, không gây vướng lối đi giờ cao điểm.",
      "Cấm tuyệt đối: Vũ khí, vật liệu nổ, chất dễ cháy, bình khí nén, pin lithium bị phồng/hở, hóa chất ăn mòn, chất ma túy, thực phẩm tươi sống nặng mùi, chất lỏng không niêm phong chống tràn và hàng hóa không rõ nguồn gốc hợp pháp.",
      "Trách nhiệm pháp lý của Cửa hàng (Người gửi): Cửa hàng chịu trách nhiệm hoàn toàn trước pháp luật về tính hợp pháp của vật phẩm bên trong kiện hàng đã niêm phong tem VOID và độ chính xác của giá trị khai báo (tối đa 2.000.000đ/đơn).",
      "Quyền từ chối hợp pháp tại Mốc 2: Sinh viên và chủ quầy Điểm ký gửi (PUDO) có toàn quyền từ chối nhận vận chuyển ngay tại điểm gửi nếu phát hiện kiện hàng rách tem, bốc mùi, rò rỉ chất lỏng hoặc vượt quá 2,0 kg mà không bị trừ điểm uy tín.",
    ],
  },
  {
    id: "privacy-pdpd",
    badge: "Nghị định 13/2023/NĐ-CP",
    title: "3. Bảo vệ Dữ liệu Cá nhân & Quyền Riêng tư Định vị GPS",
    legalBasis: "Nghị định 13/2023/NĐ-CP về Bảo vệ dữ liệu cá nhân tại Việt Nam",
    bullets: [
      "Ẩn danh liên hệ 2 chiều: Số điện thoại thật của Khách nhận, Cửa hàng và Sinh viên đều được che giấu (098***1234). Mọi trao đổi diễn ra qua hộp thoại ẩn danh có bộ lọc chặn lộ SĐT, email, mã OTP và liên kết ngoài.",
      "Định vị GPS giới hạn theo mục đích: Vị trí GPS của sinh viên chỉ được kích hoạt khi sinh viên bấm đồng ý trong chặng đang giữ hàng (PICKED_UP → DROPPED_OFF_DEST) và tự động ngắt ngay khi đóng cửa tủ đích.",
      "Tự động xóa dữ liệu sau hoàn tất (Auto Privacy Scrubbing): Ngay khi đơn hàng chuyển sang trạng thái Hoàn tất & hết thời hạn khiếu nại, hệ thống tự động xóa lịch sử tọa độ GPS thô, hủy hiệu lực mã mở tủ thuê ngoài (BYOL) và đóng vĩnh viễn kênh nhắn tin của đơn đó.",
      "Lưu trữ hồ sơ thẻ sinh viên an toàn: Ảnh thẻ sinh viên chỉ lưu trên kho lưu trữ riêng tư (Private Storage) phục vụ duy nhất mục đích xác thực độ tuổi ≥ 18 và trường đại học cho đội ngũ quản trị viên UniWay.",
    ],
  },
  {
    id: "five-party-escrow-tax",
    badge: "Tài chính & Thuế TNCN",
    title: "4. Phân minh Trách nhiệm 5 Bên, Tiền tạm giữ & Minh bạch Thuế TNCN",
    legalBasis: "Cơ chế Ký quỹ Thương mại 0đ COD & Thông tư 111/2013/TT-BTC",
    bullets: [
      "5 bên tham gia gồm: (1) Cửa hàng gửi hàng, (2) Sinh viên tiện chuyến, (3) Khách nhận / Người nhận hộ được ủy quyền OTP 1 lần, (4) Đối tác Tủ khóa / Quầy ký gửi PUDO, và (5) Nền tảng điều phối & phân xử UniWay.",
      "Công thức dòng tiền minh bạch tuyệt đối: Tổng phí Cửa hàng thanh toán = Tiền công thực nhận của Sinh viên + Phí thuê tủ khóa / Hoa hồng quầy PUDO + Phí nền tảng & Gói bảo vệ hàng hóa (0đ chiết khấu ẩn).",
      "Quy tắc Hủy đơn công bằng: Cửa hàng hủy đơn trước khi có sinh viên nhận được hoàn 100% tiền tạm giữ; nếu hủy sau khi sinh viên đã nhận đơn từ 2 phút trở lên (trước khi lấy hàng), hệ thống tự động trích 5.000đ bù công di chuyển cho sinh viên và hoàn phần còn lại về ví Cửa hàng.",
      "Minh bạch Thuế TNCN cộng tác viên: Theo Thông tư 111/2013/TT-BTC, các lệnh rút thu nhập vãng lai dưới 2.000.000đ/lần chi trả được giải ngân 100% thực lĩnh (không khấu trừ 10% tại nguồn). Sinh viên có thể xuất file Sao kê thu nhập (.CSV) bất cứ lúc nào để tự đối soát.",
    ],
  },
];
