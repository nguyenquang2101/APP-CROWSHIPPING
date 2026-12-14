# UniWay — Giao hàng tiện chuyến xanh cùng xe buýt & Metro Hà Nội

**UniWay** là nền tảng giao hàng tiện chuyến (Crowdshipping) kết nối **Nhà bán hàng**, **Sinh viên di chuyển bằng Xe buýt & Đường sắt đô thị (Metro)** và **Khách mua hàng** thông qua mạng lưới **Tủ khóa thông minh (Smart Locker 24/7)** tại Hà Nội.

## 1. Mạng lưới Hà Nội tích hợp sẵn (`prisma/seed.ts`)
- **20 Nhà ga Metro vận hành thương mại** (05:30–22:00; cao điểm 06:30–09:00 & 16:30–19:30 giãn cách 6 phút; thấp điểm 10–15 phút):
  - **Tuyến 2A (Cát Linh – Hà Đông, 12 ga):** `C01 Cát Linh → C12 Yên Nghĩa`
  - **Tuyến số 3 (Nhổn – Cầu Giấy, 8 ga trên cao):** `S1 Nhổn → S8 Cầu Giấy` *(+ 4 ga ngầm `S9 Kim Mã – S12 Ga Hà Nội` đánh dấu "Sắp mở rộng")*
- **12 Điểm trung chuyển Xe buýt tại 04 khu vực trọng điểm** (`16–20 ngăn/trạm`, tổng 588 ngăn tủ vật lý `S/M` có tọa độ GPS thực tế):
  - Cầu Giấy – Xuân Thủy, Hà Đông – Nguyễn Trãi, Bách – Kinh – Xây, Đống Đa – Chùa Bộc – Láng.
- **Quy chuẩn kiện hàng & bảo vệ:** `≤ 2,0 kg`, `≤ 35 × 25 × 15 cm`, thù lao minh bạch `18.000–25.000 VNĐ/đơn`, **Zero-COD**, bảo hiểm tem niêm phong QR, quy đổi theo mức vé tháng ưu đãi HSSV Hanoi Metro (`140.000đ/tháng`).

## 2. Tài khoản trải nghiệm nhanh 1 chạm (Mật khẩu chung: `Demo@1234`)
| Vai trò | Email | Mô tả |
|---|---|---|
| **Sinh viên** | `sinhvien.demo@uniway.vn` | Nguyễn Minh Quân · Khu vực Cầu Giấy · Đã xác thực ≥ 18 tuổi & lưu 3 tuyến đi học |
| **Nhà bán hàng** | `shop.demo@uniway.vn` | Trần Thảo Vy · Nhà sách & VPP Cầu Giấy · Quỹ Zero-COD 2,45 triệu |
| **Quản trị Admin** | `admin@uniway.vn` | Lê Hoàng Nam · Trung tâm Điều hành Vận hành UniWay Hà Nội |

## 3. Các phân hệ chính
- `/` — Trang chủ tổng quan + Bản đồ Metro & Smart Locker trực tuyến
- `/login` — Đăng nhập / Đăng ký (kiểm tra ≥ 18 tuổi BLDS 2015, tải thẻ SV) + Chuyển nhanh 3 vai trò
- `/student` — Ứng dụng Mobile-First cho Sinh viên (Lưu lộ trình đi học, Bảng tin ghép đơn, Giao hàng 4 bước, Ví thu nhập, Rút tiền & Quy đổi vé tháng HSSV Hanoi Metro 140.000đ)
- `/merchant` — Cổng Nhà bán hàng (Tạo đơn chuẩn hóa chặn > 2 kg & hàng cấm, bản đồ chọn tủ, tính cước rẻ hơn 25–35% + ký quỹ Zero-COD, in Phiếu tem QR, theo dõi đơn & bảo hiểm)
- `/track` & `/track/[code]` — Trang tra cứu & nhận hàng 24/7 công khai cho Khách mua cuối (timeline trực tuyến, bản đồ tủ đích, QR + OTP 6 số)
- `/kiosk` — Mô phỏng Kiosk Smart Locker vật lý (Quét QR / Bàn phím OTP 6 số, ma trận ngăn tủ `S/M`, đồng bộ trực tiếp `LockerAuditLog`)
- `/map` — Bản đồ OpenStreetMap/Leaflet toàn màn hình 2 tuyến Metro & 32 trạm Smart Locker Hà Nội
- `/admin` — Cổng Quản trị Vận hành (4 KPI kinh doanh + biểu đồ tuyến Metro 2A/3/Buýt & CO₂, Giám sát & Mở khóa từ xa / Khóa bảo trì ngăn tủ ghi `LockerAuditLog`, Cảnh báo đơn quá hạn >24h, Duyệt thẻ SV & Rút tiền ví, Trung tâm Sự cố & Bảo hiểm)

## 4. Chạy Local
### Dùng Bun
```bash
bun install
bun --bun run db:generate
bun --bun run db:push
bun run db:seed
bun --bun run dev
```

### Dùng Node.js / npm
```bash
npm install
npx prisma generate
npx prisma db push
npx tsx prisma/seed.ts
npm run dev
```

## 5. Bảo mật, Chống trùng đơn & Lưu trữ ảnh (Production Hardening)
- **Chống trùng đơn & trùng ngăn tủ (Optimistic Concurrency Control):** Toàn bộ thao tác nhận đơn, đặt giữ ngăn tủ, mở/nạp Kiosk, ký quỹ Shop, rút tiền Ví SV và chi trả bảo hiểm đều chạy trong `prisma.$transaction` với `updateMany` có điều kiện, tự động rollback và trả `409 Conflict` khi xảy ra xung đột đồng thời (đảm bảo số dư ví không bao giờ âm).
- **Phân quyền Server-side RBAC & Chống dò mã OTP Kiosk:** Toàn bộ API `/api/admin/*`, `/api/merchant/*`, `/api/student/*` kiểm tra session & role qua `requireRole()` (`401`/`403`); `/api/kiosk/action` giới hạn tối đa **5 lần nhập sai OTP liên tiếp trong 10 phút** theo từng trạm & IP (`429 Too Many Requests`).
- **Tầng lưu trữ ảnh chuẩn hóa (`src/lib/storage.ts`):** Kiểm tra dung lượng `≤ 5 MB`, định dạng `JPEG/PNG/WebP` kèm chữ ký magic bytes; lưu local qua `/api/uploads` và sẵn sàng đổi 1 provider sang S3/R2/Supabase Storage khi deploy.

## 6. Chuyển sang PostgreSQL / Supabase khi Deploy Production
1. Mở `prisma/schema.prisma`, đổi `provider = "sqlite"` thành `provider = "postgresql"`.
2. Cập nhật `DATABASE_URL` trong `.env` sang chuỗi kết nối PostgreSQL.
3. Chạy `prisma db push` và `db:seed`.
