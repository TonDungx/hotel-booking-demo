# Tiến độ

Cập nhật: 23/12/2026. Cả 4 giai đoạn đã có code và chạy được ở máy.

## Đã xong

- **Trang khách:** trang chủ, danh sách phòng, chi tiết phòng, tiện ích, liên hệ; tiếng Việt và tiếng Anh; ảnh tối ưu, thẻ meta, sitemap, dữ liệu có cấu trúc `Hotel`.
- **Đặt phòng:** 4 loại phòng, 20 phòng, giữ phòng 35 phút, đồng hồ đếm ngược. Hai khách không thể đặt trùng một phòng.
- **Thanh toán:** Stripe Checkout, webhook, email xác nhận kèm trang xem email, tự hoàn tiền khi phòng đã nhả.
- **Trang nhân viên:** lịch phòng theo tuần, danh sách đơn. Lễ tân gửi lại được email. Quản lý còn hoàn tiền, sửa giá và nội dung phòng.
- **Bản demo:** dữ liệu mẫu tự đặt lại hằng ngày.

Cách hoạt động, lý do chọn, kết quả test và hạn chế đã biết nằm trong [README](README.md).

## Chưa làm, vì cần tài khoản ngoài

- Deploy Vercel và Supabase.
- Trả tiền và hoàn tiền bằng thẻ test của Stripe, nhận webhook từ Stripe.
- Gửi email qua Resend, báo lỗi về Sentry.
- Video giới thiệu 60–90 giây.

## Lệnh chạy lại

```bash
npm install
npm run db:migrate                 # thêm npm run db:reset để xoá và tạo lại
npm run dev                        # http://localhost:3101
npm test                           # cần database hotel_test
npm run build
PW_CHANNEL=chrome npm run test:e2e
```
