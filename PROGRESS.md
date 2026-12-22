# Tiến độ

Cập nhật: 23/12/2026. Cả 4 giai đoạn đã có code và chạy được ở máy.

## Đã xong

- **Giai đoạn 1:** trang chủ, danh sách phòng, chi tiết phòng, tiện ích, liên hệ; tiếng Việt và tiếng Anh; ảnh tối ưu, thẻ meta, sitemap, dữ liệu có cấu trúc `Hotel`.
- **Giai đoạn 2:** SQL đặt phòng, 4 loại phòng, 20 phòng, giữ phòng 35 phút, đồng hồ đếm ngược.
- **Giai đoạn 3:** Stripe Checkout, webhook, hoàn tiền tự động khi phòng đã nhả, email xác nhận kèm trang xem email.
- **Giai đoạn 4:** đăng nhập nhân viên, lịch phòng theo tuần, danh sách đơn, sửa giá và nội dung, hoàn tiền (chỉ quản lý), đặt lại dữ liệu hằng ngày.

## Khác với thiết kế ban đầu

- `create_hold()` có thêm một khoá để các lượt giữ chờ nhau. Bản đầu chỉ có 1 người đặt được, nhưng có lượt mất 17–19 giây và 19 người còn lại nhận lỗi deadlock thay vì "hết phòng".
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

## Đã sửa sau kiểm tra độc lập vòng 3

- **Email kẹt "Đang gửi" sau khi hoàn tiền:** hoàn tiền sẽ huỷ email chưa gửi, trạng thái "Không gửi". Đơn không còn xác nhận thì không gửi email.
- **Mất mạng sau khi phòng đã được giữ:** bấm lại cùng form thì về đúng lượt giữ cũ. Lời báo nói rõ là chưa chắc phòng đã được giữ hay chưa.
- **Tiền đã hoàn mà đơn còn "Đã xác nhận":** đọc danh sách hoàn tiền thật từ Stripe trước mỗi lần hoàn, và đọc lại khi câu trả lời không rõ. Stripe trả lại câu trả lời 500 cũ thì lần bấm sau dùng khoá mới; Stripe không cho hoàn quá số tiền còn lại nên không hoàn hai lần.
- **Nhiều người cùng bấm hoàn:** một người hoàn được, người khác thấy "đang được hoàn" hoặc "đã được hoàn".
- **`/en/booking/%E0%A4%A`:** Next.js 16.5.3 trả 500 khi không giải mã được địa chỉ, kể cả với route không có code của dự án. `proxy.ts` chặn trước: địa chỉ của trang được chuyển tới trang 404, địa chỉ khác trả 400.
- **Thêm:** nút "Gửi lại" cho nhân viên khi email lỗi hoặc kẹt; mỗi địa chỉ mạng giữ tối đa 5 phòng chưa trả tiền.

## Hạn chế đã biết

- Gửi lại một email chưa rõ kết quả sau hơn 24 giờ có thể thành email thứ hai, vì Resend chỉ nhớ khoá chống trùng 24 giờ.
- Nhiều người dùng chung một địa chỉ mạng thì dùng chung giới hạn 5 phòng chưa trả tiền. Người có nhiều địa chỉ vẫn vượt được giới hạn.
- Khoản hoàn làm thẳng trên trang quản trị Stripe chỉ được cập nhật vào đơn khi quản lý bấm "Hoàn tiền".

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
