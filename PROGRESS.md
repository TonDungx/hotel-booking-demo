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

## Đã sửa sau kiểm tra độc lập vòng 1

- **V1:** báo hết phòng xong, form giữ nguyên email và số khách, số phòng trống được đọc lại. Form sửa giá của quản lý có cùng lỗi, đã sửa chung.
- **N1, N2:** mã đơn giả dạng UUID, body `null` và địa chỉ có byte NUL không còn gây lỗi 500.
- **N3:** `?week=` ngoài khoảng năm 2000–2099 thì hiện tuần này.
- **N4:** email dở dang vì server dừng giữa chừng sẽ được gửi ở lần webhook sau, vẫn chỉ một email. Email bị Resend từ chối thì ghi "Gửi lỗi", không tự gửi lại. Cách làm đã đổi ở M1.
- **N5–N8:** tách hai nút ở đơn đã hoàn tiền; báo khi phòng không đủ chỗ hoặc ngày trong đường dẫn không dùng được; trang hết giờ vẫn tự cập nhật.

## Đã sửa sau kiểm tra độc lập vòng 2

- **M1:** không còn giữ kết nối hay khoá database trong lúc chờ Resend hoặc chờ Stripe hoàn tiền. Email được ghi "đang gửi" kèm thời điểm trước khi gọi Resend; lần gọi có thời hạn 15 giây. Webhook tới trong lúc đó nhận 503 để Stripe gửi lại sau; dấu quá 2 phút thì lần sau nhận lại, dùng cùng nội dung và cùng khoá chống trùng. Hết giờ, lỗi mạng hoặc Resend lỗi 5xx thì vẫn là "đang gửi", không ghi là bị từ chối.
- **M2:** trang đơn tiếp tục cập nhật cho tới khi có email; trang xem email cập nhật cho tới khi gửi xong.
- **M3:** mất mạng khi giữ phòng hoặc lưu giá thì báo ngay trong form, dữ liệu đã nhập còn nguyên.

## Hạn chế đã biết

- `/en/booking/%E0%A4%A` (địa chỉ mã hoá sai) trả 500 ở bản production thay vì 404. Có thể lỗi nằm ở tầng Next.js, chưa tìm nguyên nhân.
- Email chỉ được gửi lại khi Stripe gửi lại webhook. Stripe ngừng gửi thì email đứng ở "đang gửi", chưa có nút gửi tay.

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
