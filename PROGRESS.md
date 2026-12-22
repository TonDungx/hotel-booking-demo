# Tiến độ

Cập nhật: 22/12/2026. Cả 4 giai đoạn trong `docs/SPEC.md` đã có code và chạy được ở máy.

## Đã xong

- **Giai đoạn 1:** trang chủ, danh sách phòng, chi tiết phòng, tiện ích, liên hệ; tiếng Việt và tiếng Anh; ảnh tối ưu, thẻ meta, sitemap, dữ liệu có cấu trúc `Hotel`.
- **Giai đoạn 2:** SQL ở mục 4, 4 loại phòng, 20 phòng, giữ phòng 35 phút, đồng hồ đếm ngược.
- **Giai đoạn 3:** Stripe Checkout, webhook, hoàn tiền tự động khi phòng đã nhả, email xác nhận kèm trang xem email.
- **Giai đoạn 4:** đăng nhập nhân viên, lịch phòng theo tuần, danh sách đơn, sửa giá và nội dung, hoàn tiền (chỉ quản lý), đặt lại dữ liệu hằng ngày.

## Khác với tài liệu

- `create_hold()` có thêm một khoá để các lượt giữ chờ nhau. Bản gốc trong tài liệu chỉ có 1 người đặt được, nhưng có lượt mất 17–19 giây và 19 người còn lại nhận lỗi deadlock thay vì "hết phòng".
- Webhook gửi lặp vẫn làm nốt việc còn thiếu (hoàn tiền, gửi email) nếu lần trước bị ngắt giữa chừng.
- Checkout hết hạn sau 30 phút 30 giây, vì Stripe từ chối thời hạn dưới 30 phút tính từ lúc nhận request.
- Lễ tân chỉ xem. Sửa giá, sửa nội dung và hoàn tiền là của quản lý.

## Chưa làm, vì cần tài khoản ngoài

- Deploy Vercel và Supabase.
- Trả tiền bằng thẻ test của Stripe thật, nhận webhook từ Stripe thật.
- Gửi email thật qua Resend, báo lỗi thật về Sentry.
- Video 60–90 giây.

## Lệnh chạy lại

```bash
npm install
npm run db:migrate                 # thêm npm run db:reset để xoá và tạo lại
npm run dev                        # http://localhost:3101
npm test                           # cần database hotel_test
npm run build
PW_CHANNEL=chrome npm run test:e2e
```
