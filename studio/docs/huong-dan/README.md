# Hướng dẫn sử dụng VIP Studio

VIP Studio tạo ảnh, video và giọng đọc hàng loạt bằng API key của chính bạn (Google Gemini, OpenAI, xAI), xếp mọi việc vào một hàng đợi chạy song song, rồi ghép, dựng phụ đề và xuất phim ngay trên máy.

Ảnh trong hướng dẫn chụp bằng nhà cung cấp *Thử nghiệm* (không tốn phí, ảnh và video chỉ là khối màu). Với key thật, bạn sẽ thấy ảnh và video thật ở cùng các vị trí đó.

**Mục lục**

1. [Cài đặt](#1-cài-đặt)
2. [Thêm API key](#2-thêm-api-key)
3. [Tạo hàng loạt](#3-tạo-hàng-loạt)
4. [Hàng đợi](#4-hàng-đợi)
5. [Nhân vật](#5-nhân-vật)
6. [Workflow](#6-workflow)
7. [Story Machine](#7-story-machine)
8. [Voice Studio](#8-voice-studio)
9. [Timeline](#9-timeline)
10. [Công cụ video](#10-công-cụ-video)
11. [Giao diện và ngôn ngữ](#11-giao-diện-và-ngôn-ngữ)
12. [Câu hỏi thường gặp](#12-câu-hỏi-thường-gặp)

---

## 1. Cài đặt

### Cài ffmpeg (bắt buộc cho video)

Ghép video, nối cảnh, phụ đề, timeline đều dùng ffmpeg. Cài một lần:

| Hệ điều hành | Lệnh |
| --- | --- |
| Windows | `winget install Gyan.FFmpeg` (mở PowerShell, chạy, rồi mở lại VIP Studio) |
| macOS | `brew install ffmpeg` |
| Ubuntu / Debian | `sudo apt install ffmpeg` |

### Cài VIP Studio

| Hệ điều hành | Tệp | Cách cài |
| --- | --- | --- |
| Windows 10/11 | `VIP-Studio-Setup-<phiên bản>.exe` | Mở tệp, chọn thư mục cài, bấm *Install*. Biểu tượng VIP Studio có trên Desktop và Start menu. |
| macOS | `VIP-Studio-<phiên bản>-arm64.dmg` (Mac M1 trở lên) hoặc `-x64.dmg` (Mac Intel) | Mở tệp `.dmg`, kéo VIP Studio vào thư mục *Applications*. |
| Linux | `VIP-Studio-<phiên bản>-x86_64.AppImage` | `chmod +x VIP-Studio-*.AppImage` rồi mở tệp. |

**Nếu bộ cài chưa được ký số**, lần đầu mở máy sẽ cảnh báo:

- **Windows** hiện "Windows protected your PC": bấm **More info** → **Run anyway**.
- **macOS** báo "không thể mở vì không xác định được nhà phát triển": nhấp chuột phải vào VIP Studio trong *Applications* → **Open** → **Open**. Hoặc vào *System Settings › Privacy & Security*, kéo xuống và bấm **Open Anyway**.

Bộ cài đã ký số (xem [ký số](./ky-so.md)) sẽ không có các cảnh báo này.

Mở app, cửa sổ hiện "Đang khởi động VIP Studio…" vài giây rồi vào thẳng giao diện. Tắt cửa sổ là studio dừng hẳn. Dữ liệu (cài đặt, hàng đợi, nhân vật) nằm trong thư mục **VIP Studio** ở thư mục người dùng của bạn; ảnh và video tạo ra nằm trong `VIP Studio/output/<ngày>/<lô>/`.

---

## 2. Thêm API key

Vào **Cài đặt & API**.

![Trang Cài đặt & API](img/01-cai-dat.png)

1. Ở thẻ nhà cung cấp (ví dụ **Google Gemini API**), dán key vào ô, **mỗi dòng một key** nếu có nhiều key.
2. Bấm **Thêm**. Mỗi key hiện thành một dòng có chấm xanh, số lượt đã dùng và số job đang chạy.

![Thêm key cho Google Gemini](img/01b-them-key.png)

- Lấy key Gemini tại aistudio.google.com/apikey, OpenAI tại platform.openai.com, xAI tại console.x.ai.
- **Luồng song song**: tổng số job của nhà cung cấp chạy cùng lúc. **Luồng / key**: số job mỗi key chạy cùng lúc. **Giãn cách**: thời gian chờ giữa hai lần bắt đầu job (tránh bị giới hạn tốc độ). **Số lần thử**: lỗi tạm thời được thử lại bấy nhiêu lần.
- Key bị giới hạn tốc độ sẽ tự nghỉ, các key khác tiếp tục chạy. Key bị từ chối hiện chữ *bị từ chối* kèm lý do.
- **Trợ lý viết prompt**: chọn LLM dùng để viết prompt (để *Tự chọn* là được).

---

## 3. Tạo hàng loạt

![Trang Tạo hàng loạt](img/02-tao-hang-loat.png)

1. Chọn chế độ:
   - **Từng prompt**: mỗi dòng một job.
   - **Ảnh → Video**: tạo ảnh rồi làm video từ chính ảnh đó.
   - **Nối cảnh**: cảnh sau bắt đầu từ khung hình cuối của cảnh trước, có thể tự ghép thành một phim.
2. Chọn nhà cung cấp, model, tỷ lệ, số ảnh mỗi prompt (hoặc thời lượng video).
3. Gõ prompt, **mỗi dòng một prompt**. Dòng bắt đầu bằng `#` là ghi chú. Hoặc bấm **Nhập .txt / .csv / .xlsx**.
4. Thẻ trong dòng ghi đè thiết lập chung: `[16:9]` `[8s]` `[x2]` (2 ảnh) `[seed:42]` `[1080p]` `[no: chữ, logo]`.
5. Gõ `@tên` để dùng nhân vật đã lưu (xem mục 5).
6. Bấm **Thêm … job vào hàng đợi**.

Mẹo: **Ảnh tham chiếu** dùng chung cho mọi prompt; ảnh theo dòng thì đặt tên `1.png`, `2.jpg`… rồi kéo cả thư mục vào. Nút **Mở** ở *Trợ lý viết prompt* giúp viết prompt đầy đủ từ ý tưởng ngắn.

---

## 4. Hàng đợi

![Hàng đợi](img/03-hang-doi.png)

- **Tạm dừng / Chạy / Dừng** cả hàng đợi. Các ô màu cho biết số job đang chạy, đang chờ, xong, lỗi.
- Lọc theo **Tất cả / Đang chạy / Chờ / Xong / Lỗi**, hoặc chọn một lô ở ô bên phải.
- Đánh dấu job rồi **Chạy lại**, **Hủy**, **Lên đầu** (chạy trước), **Xuống cuối**, **Xoá khỏi danh sách** (tệp vẫn còn trên máy).
- Dòng có *↳ dùng kết quả của … job trước* là job chờ job khác xong (ví dụ video chờ ảnh, ghép chờ các cảnh).
- Bấm vào một dòng để xem chi tiết: ảnh/video lớn, prompt đã gửi, thông số, nhật ký.

![Chi tiết một job](img/04-chi-tiet-job.png)

---

## 5. Nhân vật

![Nhân vật](img/05-nhan-vat.png)

1. Đặt **tên** (không dấu cách), mô tả **ngoại hình & tính cách**, **giọng nói** (cho video có tiếng).
2. Thêm 1–3 ảnh rõ mặt làm tham chiếu, bấm **Lưu**.
3. Trong prompt gõ `@Luna`: studio tự gắn ảnh và mô tả để nhân vật giống nhau ở mọi cảnh.

---

## 6. Workflow

Workflow là sơ đồ các bước nối với nhau bằng dây. Mỗi bước là một *node*.

![Sơ đồ workflow mẫu](img/06-workflow-so-do.png)

- **Thêm node**: bấm tên node ở **Thư viện node** bên trái, hoặc chuột phải vào nền.
- **Nối dây**: kéo từ chấm bên phải của một node sang chấm bên trái của node khác. Màu chấm là kiểu dữ liệu (xám: văn bản, xanh lá: ảnh, tím: video, cam: âm thanh); chỉ nối được cùng màu.
- **Thả dây ra chỗ trống** (hoặc chuột phải vào chấm): menu chỉ gợi ý node nối được, chọn là tự nối.
- **Nhấp đúp vào dây** để gỡ. Chọn node rồi bấm **Delete** để xoá.
- Bấm vào node để chỉnh ở bảng bên phải (prompt, model, giọng, cách ghép…).
- **Prompt hàng loạt / Ảnh hàng loạt**: mọi node phía sau chạy lại cho từng dòng / từng ảnh.
- Lần đầu dùng: bấm **Mẫu: ảnh → video → ghép** trên thanh công cụ.

Bấm **Chạy**: app báo trước sẽ tạo bao nhiêu job, đồng ý thì cả sơ đồ vào hàng đợi. Mỗi node hiện tiến độ và ảnh/video ngay trên canvas.

![Workflow đã chạy xong](img/07-workflow-ket-qua.png)

- **Khoá kết quả**: giữ ảnh/video đã ưng; lần chạy sau dùng lại, không tạo lại (đỡ tốn phí). Node đã khoá có viền nét đứt và biểu tượng 🔒.
- **Lưu JSON / Mở JSON** để cất và chia sẻ sơ đồ. **Tự sắp xếp** và **Toàn cảnh** để nhìn gọn. Lăn chuột để phóng to/thu nhỏ, kéo nền để di chuyển.

---

## 7. Story Machine

![Story Machine](img/08-story.png)

1. Chọn nguồn: **chủ đề**, **kịch bản** (giữ nguyên lời) hoặc tệp phụ đề **.srt**.
2. Bấm **Lên storyboard**: LLM chia thành cảnh, mỗi cảnh có lời dẫn, prompt ảnh, prompt video, số giây.
3. Sửa, đổi thứ tự, thêm/xoá cảnh tuỳ ý.
4. Chọn cách dựng (ảnh → video, nối cảnh, chỉ video), bật **lồng tiếng** và **nhạc nền** nếu muốn.
5. Bấm **Tạo video**: ra một phim đã ghép, có phụ đề khớp độ dài thật của từng cảnh và tệp `.srt` đi kèm.

---

## 8. Voice Studio

![Voice Studio](img/09-voice.png)

1. Chọn nhà cung cấp, model, **giọng**, **tốc độ**, **cách đọc** (tuỳ model).
2. Dán văn bản, chọn **Mỗi dòng một đoạn** hoặc **Mỗi câu một đoạn**. Mở được `.txt` hoặc `.srt`.
3. Bật **Ghép thành một tệp + phụ đề** để có một mp3 và `.srt` khớp từng đoạn.
4. Bấm **Đọc**. Xong thì nghe thử, **Tải mp3**, **Tải .srt**, hoặc **Đưa vào Timeline**.

---

## 9. Timeline

![Timeline](img/10-timeline.png)

- **Thư viện** bên trái: thêm video, ảnh, nhạc từ máy hoặc từ một lô đã tạo.
- **Track video**: kéo để đổi thứ tự, kéo mép để cắt đầu/cuối, **Tách (S)** tại vị trí đang xem.
- **Track phụ đề** và **âm thanh** (lời đọc, nhạc) đặt ở bất kỳ thời điểm nào.
- **Phụ đề khớp clip** hoặc **Clip khớp phụ đề** chỉ bằng một nút.
- Chọn chuyển cảnh (cắt thẳng, mờ qua đen, hoà cảnh), tỷ lệ, 720p/1080p, rồi **Xuất video**.
- Hoàn tác / làm lại (Ctrl+Z / Ctrl+Y), lưu và mở dự án `.json`.

---

## 10. Công cụ video

![Công cụ video](img/11-cong-cu-video.png)

- **Ghép**: nối nhiều video, cắt bớt đầu/cuối mỗi clip, chuyển cảnh.
- **Chia đoạn**: theo độ dài, số phần, ngẫu nhiên, mốc thời gian, khoảng A–B.
- **Xuất khung hình**: xuất ảnh mỗi N giây, N ảnh rải đều, hoặc mỗi khi đổi cảnh.
- **Khung cuối**: lấy khung hình cuối để làm khung đầu cho cảnh sau.
- **Slideshow theo phụ đề**: ảnh + lời đọc + phụ đề thành video, có hiệu ứng chuyển động.
- **Nâng độ phân giải** ảnh/video 2×–4×:

![Nâng độ phân giải](img/12-nang-do-phan-giai.png)

Real-ESRGAN cho chất lượng tốt nhất (cần cài riêng, xem README), ffmpeg nhanh hơn nhưng không dùng AI.

---

## 11. Giao diện và ngôn ngữ

**Cài đặt & API › Giao diện**: chọn **Tiếng Việt / English** và nền **Theo hệ thống / Sáng / Tối**. Nút ◐ ở góc dưới thanh bên đổi nền nhanh.

![Chọn ngôn ngữ và màu nền](img/13-giao-dien.png)

![Giao diện tối](img/14-nen-toi.png)

---

## 12. Câu hỏi thường gặp

**Job báo lỗi `rate_limit` hoặc 429?** Nhà cung cấp đang giới hạn tốc độ. Studio tự cho key nghỉ rồi thử lại; muốn ít gặp hơn thì giảm *Luồng / key* hoặc tăng *Giãn cách* trong Cài đặt, hoặc thêm key.

**Dùng tài khoản Google Flow / Meta AI thay vì API key?** Cài tiện ích Chrome trong thư mục `studio/extension` theo [hướng dẫn này](../../extension/README.md), mở trang Flow/Meta đã đăng nhập, bấm *Chạy* trên bảng VIP Studio ở góc trang, rồi tạo lô với nhà cung cấp *Google Flow (tài khoản của bạn, qua Chrome)* hoặc *Meta AI (…)*. Gặp CAPTCHA hay báo hết lượt, tiện ích dừng và chờ bạn xử lý.

**Job báo `policy`?** Prompt bị bộ lọc nội dung của nhà cung cấp chặn. Sửa prompt rồi bấm chạy lại.

**Ghép video báo lỗi ffmpeg?** Máy chưa có ffmpeg hoặc app không tìm thấy. Cài theo mục 1 rồi mở lại app.

**Ảnh, video nằm ở đâu?** `VIP Studio/output/<ngày>/<lô>/` trong thư mục người dùng; đổi được ở *Cài đặt › Thư mục đầu ra*.

**Gọi từ n8n, Make, script?** Xem phần *Webhook API* cuối trang Cài đặt và README.
