# UniWay · Thiết kế cho người đang di chuyển

Dùng Be Vietnam Pro cho toàn bộ giao diện. Căn theo nhịp 8 px, chia nửa nhịp cho khoảng cách nhỏ. Ưu tiên câu ngắn, động từ rõ và một hành động chính tại mỗi bước.

| Vai trò | Token trong globals.css | Giá trị |
| --- | --- | --- |
| Nền và thẻ · 60% | --uw-bg, --uw-surface, --uw-border | #F7F9F8, #FFFFFF, #E2E8F0 |
| Chữ · 30% | --uw-text-primary, --uw-text-secondary | #0F172A, #475569 |
| Hành động · 10% | --uw-cta, --uw-cta-hover, --uw-dot | #047857, #065F46, #10B981 (chỉ chấm và viền) |
| Metro 2A | --uw-metro2a-bg, --uw-metro2a-fg | #ECFDF5, #047857 |
| Metro 3 | --uw-metro3-bg, --uw-metro3-fg | #EFF6FF, #1D4ED8 |
| Xe buýt | --uw-bus-bg, --uw-bus-fg | #FFF7ED, #C2410C |

- Tiêu đề trang chủ 36–64 px, trang con 24–32 px, tiêu đề thẻ 16–20 px, nội dung 14–16 px, chú thích 12–13 px. Chữ đậm 600–700. Dùng số có độ rộng cố định cho giá, giờ, mã và cân nặng.
- Lề điện thoại 16 px. Thẻ trắng bo 16 px, viền 1 px, bóng --uw-shadow. Nút bo 12 px, vùng chạm 44 px và nút chính cao tối thiểu 48 px. Giữ viền focus khi dùng bàn phím và gắn nhãn chữ cho trạng thái.
- Đơn sinh viên có bốn phần gồm tuyến và tiền công, hai điểm nối dọc, thông tin gói hàng, nút xem đơn. Đưa điều kiện ghép và phí vào chi tiết trước khi nhận.
- Bảng làm việc có tối đa sáu cột. Chi tiết mở từ phải, dưới 768 px mở từ đáy. Escape đóng ngăn, trả focus về nút đã mở.
- Dùng MotionPrimitives cho trạng thái động. SPRING_SNAPPY (420, 32, 0.8) áp dụng cho nút, tab và ngăn kéo. EASE_OUT_EXPO (0.16, 1, 0.3, 1) trong 220–320 ms dành cho thẻ và bước giao. Chỉ đổi transform và opacity. Khi giảm chuyển động, hiện ngay trạng thái cuối. Phản hồi của máy chủ quyết định bước giao, số dư và ngăn được mở.
