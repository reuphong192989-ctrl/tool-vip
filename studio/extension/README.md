# Tiện ích Chrome: VIP Studio cho Google Flow và Meta AI

Tiện ích này cho VIP Studio dùng **tài khoản Google Flow / Meta AI của chính bạn**, trong tab Chrome bạn tự mở và tự đăng nhập. Bạn xếp prompt trong VIP Studio (chọn nhà cung cấp *Google Flow (tài khoản của bạn, qua Chrome)* hoặc *Meta AI (…)*), tiện ích lần lượt nhập từng prompt vào trang, bấm nút tạo, chờ ảnh/video mới rồi gửi về hàng đợi. Kết quả được lưu và đặt tên như mọi job khác.

## Cài đặt

1. Mở VIP Studio (app desktop hoặc `npm start`). Mặc định chạy ở `http://127.0.0.1:8787`.
2. Trong Chrome mở `chrome://extensions`, bật **Chế độ dành cho nhà phát triển**, bấm **Tải tiện ích đã giải nén** và chọn thư mục `studio/extension`.
3. Bấm biểu tượng tiện ích, dán **API key** (VIP Studio › Cài đặt › API key), bấm **Kiểm tra kết nối**.
4. Mở `https://labs.google/fx/tools/flow` hoặc `https://www.meta.ai/`, đăng nhập. Góc trái dưới có bảng **VIP Studio**: bấm **Chạy**.
5. Trong VIP Studio, tạo lô với nhà cung cấp *Google Flow* hoặc *Meta AI*. Tab đang chạy sẽ nhận từng prompt.

Chọn trước trên trang những gì muốn dùng chung cho cả lô (model, tỉ lệ khung, số ảnh, thời lượng video): tiện ích chỉ nhập prompt và ảnh tham chiếu/khung đầu, không đổi các thiết lập đó.

## Nhiều tài khoản

- **Trong app desktop** (khuyên dùng): Cài đặt › *Tài khoản Meta AI / Google Flow trong app* › chọn trang, đặt tên (vd. *Muse 1*) › **Thêm tài khoản**. Một cửa sổ riêng mở ra; bạn đăng nhập một lần, app giữ phiên đăng nhập trong bộ nhớ riêng của cửa sổ đó (không lưu mật khẩu). Thêm đủ 5 tài khoản thì hàng đợi chạy 5 việc cùng lúc, mỗi tài khoản một việc. Cửa sổ có thể thu nhỏ; đóng app rồi mở lại, các cửa sổ đang mở tự mở lại. *Xóa* một tài khoản là xóa luôn phiên đăng nhập của nó.
- **Trên Chrome**: mỗi tài khoản một hồ sơ Chrome (Profile) riêng, mỗi hồ sơ cài tiện ích và đặt *Tên hiển thị* khác nhau trong cửa sổ tiện ích. Mỗi tab đang bấm Chạy nhận một việc.

Một tài khoản báo hết lượt thì chỉ cửa sổ/tab đó dừng chờ bạn; các tài khoản khác vẫn chạy. Hết lượt hẳn thì đóng cửa sổ tài khoản đó.

## Khi trang thay đổi giao diện

Tiện ích tự đoán ô nhập prompt, nút tạo và ảnh/video mới. Nếu đoán sai, bấm **Dạy vị trí** trên bảng rồi lần lượt bấm vào ô prompt, nút tạo, và (không bắt buộc, Esc để bỏ qua) vùng hiện kết quả. Vị trí được lưu riêng cho từng trang.

## Tiện ích dừng khi nào

- Trang hiện **CAPTCHA** hoặc yêu cầu xác minh: tiện ích **dừng**, báo trên bảng và trong VIP Studio. Bạn tự xử lý trên trang rồi bấm **Tiếp tục**. Tiện ích không giải, không né CAPTCHA.
- Trang báo **hết lượt / giới hạn**: dừng chờ bạn như trên, sau đó job được trả về hàng đợi để chạy lại sau.
- Trang **từ chối prompt** (vi phạm chính sách): job báo lỗi, không thử lại.
- Quá lâu không thấy kết quả mới (ảnh 4–5 phút, video 10–15 phút): job báo lỗi tạm thời, hàng đợi thử lại.

## Lưu ý

- Mỗi trang chạy **một job một lúc**, cách nhau theo *Giãn cách* trong Cài đặt của nhà cung cấp (mặc định 5 giây). Đừng giảm quá thấp.
- Tự động hoá giao diện có thể trái điều khoản của Google/Meta; tài khoản có thể bị giới hạn. Bạn tự cân nhắc khi dùng.
- Tiện ích chỉ lưu địa chỉ VIP Studio và API key. Nó không đọc cookie, không gửi thông tin đăng nhập của trang về VIP Studio, chỉ gửi tệp kết quả.
- Phải để tab đó mở (có thể để ở cửa sổ riêng). Đóng tab giữa chừng: sau 3 phút job tự được giao lại.
