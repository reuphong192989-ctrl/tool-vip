# Hướng dẫn dùng Muse với VIP Studio (bản 1.0)

VIP Studio gửi từng prompt vào khung chat [muse.ai](https://muse.ai) của tài khoản bạn đã đăng nhập trong Chrome, chờ Muse gửi ảnh/video, rồi lưu về thư mục kết quả. Muse không có API: mọi việc chạy qua tiện ích Chrome trong `studio/extension`.

> **Rủi ro tài khoản.** Ngày 05/12/2026, sau khoảng 140 job qua 5 tài khoản trong 2 ngày, Muse ngắt kết nối 2 tài khoản ("Đã ngắt kết nối Muse … để bảo vệ thông tin của bạn"). Chỉ dùng tài khoản bạn chấp nhận mất, và giữ giới hạn chạy chậm mặc định.

## Chuẩn bị (một lần)

1. Mỗi tài khoản Muse một **hồ sơ Chrome** riêng, đã đăng nhập muse.ai.
2. Ở mỗi hồ sơ: `chrome://extensions` › bật *Chế độ dành cho nhà phát triển* › *Tải tiện ích đã giải nén* › chọn thư mục `studio/extension`. Bấm biểu tượng tiện ích, dán API key (VIP Studio › Cài đặt › API key), bấm *Kiểm tra kết nối*.
3. Sửa danh sách hồ sơ ở đầu `studio/scripts/mo-muse.ps1` (`$Profiles`) cho khớp máy của bạn. Tên thư mục hồ sơ xem ở `chrome://version`, mục *Đường dẫn hồ sơ*.

## Mỗi lần dùng

1. Chạy `studio/scripts/mo-muse.bat` (vd. `mo-muse.bat 1,3,5` để chỉ mở hồ sơ 1, 3, 5). Script tự bật VIP Studio nếu chưa chạy, đặt số luồng Muse bằng số hồ sơ, rồi mở mỗi hồ sơ một tab chat mới. Cửa sổ đen *VIP Studio server - DUNG DONG* là server: **không đóng**.
2. Mỗi tab Muse có bảng **VIP Studio · Muse · <mã thẻ>** ở góc trái dưới, báo *Đang chờ việc từ VIP Studio…*. Nếu chưa, bấm **Chạy**.
3. Mở `http://127.0.0.1:8787` › *Tạo hàng loạt* › nhà cung cấp *Muse (tài khoản của bạn, qua Chrome)* › model *Muse · ảnh* hoặc *Muse · video* › dán prompt (mỗi dòng một prompt) › tạo lô.
4. Theo dõi ở *Hàng đợi*. Mỗi job ghi thẻ nào đã nhận việc, các bước, và lý do nếu lỗi. Kết quả lưu ở `VIP Studio/output/<ngày>/<lô>/`.

Các tab có thể để chạy nền hoặc ở cửa sổ khác; không cần để tab Muse hiện trên màn hình.

## Giới hạn chạy chậm

Mặc định mỗi tài khoản Muse **nghỉ 5 phút giữa hai job** và **tối đa 15 job trong 24 giờ**. Đây là mức thận trọng tự đặt, không phải ngưỡng Muse công bố. Đổi ở *Cài đặt › muse-web* (*Nghỉ giữa 2 job / tài khoản*, *Tối đa job / tài khoản / 24 giờ*). Số job đã chạy lưu trong `state/bridge-usage.json`, nên khởi động lại không tính lại từ đầu.

Ước lượng thời gian: với 3 tài khoản, khoảng 36 ảnh/giờ là trần lý thuyết theo giới hạn trên; thực tế mỗi ảnh mất thêm 0,5–4 phút chờ Muse. Hết 15 job/tài khoản thì bảng báo *Đã đủ N job trong 24 giờ*, job còn lại chờ trong hàng đợi.

## Bảng tiện ích báo gì

| Thông báo | Nghĩa | Bạn làm gì |
| --- | --- | --- |
| Đang chờ việc từ VIP Studio… | Sẵn sàng | Không |
| Nghỉ giữa các job, còn khoảng X phút | Giới hạn chạy chậm | Không |
| Đang chờ Muse tạo (N giây) | Đã gửi tin, đang chờ ảnh/video | Không |
| Chưa thấy kết quả: … | Chẩn đoán khi chờ lâu (ghi vào nhật ký job) | Thường không; nếu job lỗi, gửi dòng này khi báo lỗi |
| Muse chưa gửi được tin nhắn | Muse hiện "Không xác nhận là đã gửi" | Kiểm tra mạng, F5 tab đó khi nó không có job |
| Muse đã ngắt tài khoản này | Tài khoản bị khoá | Đóng tab đó; tab không nhận việc nữa |
| Tài khoản này không làm được loại việc này | Muse báo không khả dụng ở khu vực (thường với video) | Không; job tự chuyển sang tài khoản khác trong 6 giờ |

## Khi có lỗi

- **Sửa xong tiện ích (cập nhật mã)**: ở mỗi hồ sơ vào `chrome://extensions` bấm nạp lại tiện ích, rồi F5 tab Muse. Tiện ích dạng thư mục chỉ nạp mã mới theo cách này.
- **Không F5 tab Muse khi tab đó đang có job**: job sẽ bị gửi lại, tốn thêm lượt.
- **Không tìm thấy ô nhập prompt**: tab không ở trang chat (đăng nhập hết hạn, trang khác). Mở `https://muse.ai/thread/new` ở tab đó.
- **Quá 8 phút chưa thấy kết quả** (ảnh) / **25 phút** (video): job báo lỗi. Muse có thể đã trả lời bằng chữ hoặc hỏi lại; xem tab đó.
- **Server tắt** (đóng cửa sổ đen, khởi động lại máy): chạy lại `mo-muse.bat`. Nếu các tab Muse còn mở, script không mở thêm.

## Giới hạn đã biết

- **Độ ổn định:** lô thử 24 ảnh (05/12/2026) xong 15 (khoảng 60%). Phần lỗi: Muse không trả ảnh trong 8 phút hoặc không gửi được tin nhắn. Job lỗi không tự chạy lại; tạo lại các job lỗi ở *Hàng đợi* khi cần. Cần sản lượng ổn định thì dùng nhà cung cấp API (Gemini, OpenAI, xAI).
- **Ảnh lưu ở cỡ 498x332** (bản Muse hiện trong chat). Muse có thể có bản lớn hơn khi bấm mở/tải ảnh, nhưng bản 1.0 chưa lấy được.
- Video: có tài khoản Muse không tạo được video ở khu vực của nó; Muse không phải lúc nào cũng báo rõ.
- Mỗi tin nhắn hiện trong lịch sử chat của tài khoản. Dùng tab chat mới (script đã mở sẵn).
- Tốn token Muse cho cả phần agent suy nghĩ.
- Khi Muse đổi giao diện, tiện ích có thể không nhận ra ô nhập, nút gửi hoặc kết quả. Thử **Dạy vị trí** trên bảng, hoặc báo lỗi kèm nhật ký job.
