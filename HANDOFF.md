# Bàn giao phiên làm việc (02/12/2026, cập nhật 03/12/2026)

## Cảnh báo 05/12/2026: Muse ngắt 2/5 tài khoản

Sau khoảng 140 job Muse (03–05/12), hồ sơ 2 và 4 hiện "Đã ngắt kết nối Muse. Chúng tôi đã ngắt kết nối Muse để bảo vệ thông tin của bạn. Hãy gửi phiếu yêu cầu hỗ trợ để kết nối lại." Lý do không rõ; nhiều khả năng do tự động hoá. Đã dừng chạy thử thật. `content.js` nhận ra màn hình này (`VS_TEXT.locked`), tab đó báo bị chặn và không nhận việc. Người dùng chọn "dùng ít, chậm" với 3 tài khoản còn lại (hồ sơ 1, 3, 5: mở bằng `mo-muse.bat 1,3,5`). Đã thêm giới hạn theo tài khoản cho các nhà cung cấp trình duyệt (`accountGapMs`, `accountDailyMax` trong cài đặt, có ô nhập ở trang Cài đặt): mặc định Muse nghỉ 5 phút/job và tối đa 15 job/24 giờ mỗi tài khoản; đếm theo mã hồ sơ, lưu ở `state/bridge-usage.json`. Test 40/40, build sạch; server đã nạp cài đặt mới (đọc lại qua API), Chạy thật 05/12 11:12 (4 ảnh, 3 tài khoản): giới hạn hoạt động đúng, thẻ `qvvxrepf` nhận job đầu lúc 11:12:47, nghỉ, nhận job sau đúng 11:17:48; bảng báo "Nghỉ giữa các job"; số job lưu ở `bridge-usage.json`. 2/4 ảnh đúng prompt nhưng mỗi ảnh mất khoảng 4 phút (trước đây khoảng 1 phút); 2 ảnh ở thẻ `bjpll945` và `k8y2lbmi` quá 8 phút không có kết quả. Ảnh người dùng chụp cho thấy Muse có tạo ảnh, lỗi ở tiện ích. Sửa lần 1: buộc ảnh lazy sau tin nhắn tải ngay (thẻ nền không tải ảnh lazy) và ghi chi tiết từng ảnh: lô 3 ảnh sau đó 2/3 nhận trong 22–25 giây; thẻ `k8y2lbmi` vẫn lỗi với chẩn đoán "sau tin nhắn: không có thẻ nào" (nghi chọn nhầm mốc). Sửa lần 2: ưu tiên mốc nằm trong khung chat và ghi thông tin mốc vào chẩn đoán. Chạy thật 05/12 14:19 (3 ảnh, 3 tài khoản): 3/3 đúng prompt, xong sau khoảng 6 phút; chẩn đoán ở thẻ `k8y2lbmi` cho thấy câu prompt khớp 34 chỗ trên trang, chỉ 1 chỗ trong khung chat, xác nhận nguyên nhân là chọn nhầm mốc. Còn mở: mọi ảnh Muse lưu từ 03/12 đều 498x332 (có thể là ảnh xem trước), trong khi trang có ảnh blob 1600 px; chưa kiểm tra có lấy được bản lớn không. Thử 05/12 15:26 (3 ảnh): `content.js` tìm bản lớn nhất cùng tỉ lệ (srcset, thẻ ảnh khác sau tin nhắn) và ghi "Kích thước ảnh" vào nhật ký; cả 3 ảnh chỉ có bản 498 px trên trang, nên bản lớn (nếu có) chỉ xuất hiện khi bấm mở/tải ảnh, chưa tìm hiểu. 3/3 ảnh nhận đúng, khoảng 2,5 phút/ảnh. Người dùng chấp nhận 498 px cho bản Muse 1.0. Lô 24 ảnh (05/12 15:31–16:21, 3 tài khoản, có 1 cặp prompt trùng): 15 xong, 9 lỗi (7 "Quá 8 phút chưa thấy kết quả", 2 "Không xác nhận là đã gửi"); tỉ lệ lỗi tăng ở nửa sau lô. Chẩn đoán các job lỗi: tin nhắn có, mốc đúng trong khung chat, nhưng sau tin nhắn chỉ có avatar 40 px hoặc ảnh blob nhỏ 56/128 px (nạp 1600 px), không có ảnh kết quả cỡ thường; chưa rõ Muse không tạo ảnh hay hiện ảnh ở dạng khác. Đây là hướng sửa nhận diện thứ 3 nên dừng sửa, ghi giới hạn vào `docs/huong-dan/muse.md`. Hướng dẫn dùng Muse: `studio/docs/huong-dan/muse.md`. Bộ cài Windows build được (`desktop`: `npm ci` rồi `npm run dist:win`, ra `desktop/release/VIP-Studio-Setup-0.1.0.exe` khoảng 131 MB, chưa ký số); bản `win-unpacked` chạy, server lên sau 5 giây, lô 3 ảnh mock xong. Chưa chạy bộ cài thật, chưa thử adapter API với key thật (settings chưa có key nào). Không tìm cách né phát hiện.

## Cập nhật 07/12/2026: chạy Gemini với key thật

Người dùng đã thêm 1 key Gemini (AI Studio) trong Cài đặt. Kết quả: Nano Banana (`gemini-2.5-flash-image`) 2/2 ảnh (1024x1024, 1344x768); viết prompt chạy với `gemini-flash-latest` (`gemini-2.5-flash` báo 404 "no longer available to new users"); TTS chạy với `gemini-3.8-flash-tts` (wav 24 kHz, 3,25 giây). Đã sửa: SDK `@google/genai` 3.6.1 mặc định gọi `/v1`, nơi không có `speechConfig`, nên TTS lỗi "Unknown name speechConfig": adapter giờ dùng `apiVersion: 'v1beta'`. Imagen 4 báo chỉ hỗ trợ qua Vertex AI nên bỏ khỏi danh sách mặc định. Danh sách model mới lấy từ `models.list` của key này. Trang Cài đặt: nút Lưu chính trước đây bỏ qua key dán trong ô (chỉ nút Thêm lưu), nay Lưu cũng thêm key. Test 40/40, typecheck sạch. 08/12: chạy thử Veo 3.1 Fast (người dùng đồng ý): SDK báo "only supported by … Vertex AI" ngay ở máy (không gửi lên Google), và GET `models/veo-*`, `models/imagen-*` đều trả 404 "Model is not found" với key này, nên Veo và Imagen đã bị gỡ khỏi danh sách mặc định; lỗi kiểu này giờ xếp loại `invalid` (không thử lại 4 lần). Hiện không có nhà cung cấp API nào tạo video được; video chỉ qua Flow/Meta/Muse trên Chrome. Thử Omni (người dùng đồng ý 1 lần): `generateContent` trả 400 "This model only supports Interactions API"; gọi `ai.interactions.create({ model: 'gemini-omni-1.2-flash', input, response_modalities: ['video'], background: true })` rồi `interactions.get` mỗi 10 giây: xong sau 40 giây, video mp4 10 giây 1280x720 24 fps có tiếng (aac), đúng prompt (thuyền giấy trên hồ); usage khoảng 58 nghìn token đầu ra dạng video. Đã thêm `genOmni` vào adapter Gemini và 2 model `gemini-omni-*` (kind video, chưa hỗ trợ khung đầu/cuối, tỉ lệ khung chỉ ghi vào prompt). Typecheck, test 40/40 sạch; Chạy qua hàng đợi VIP Studio (08/12 09:55, người dùng đồng ý): 1 job `gemini-omni-1.2-flash` xong sau khoảng 45 giây, mp4 10 giây 1280x720 có tiếng, đúng prompt (diều đỏ trên ruộng lúa). Cài thật bộ cài (08/12, `VIP-Studio-Setup-0.1.0.exe /S`, 62 giây): cài vào `%LOCALAPPDATA%\Programs\VIP Studio`, có lối tắt Desktop; app mở cửa sổ "VIP Studio", server lên sau 4 giây, dùng chung thư mục dữ liệu `VIP Studio` (thấy key Gemini đã lưu), có model Omni, lô 3 ảnh mock xong. Lưu ý: app và `npm start` cùng dùng cổng 8787, phải tắt một bên. Người dùng thử Ảnh → Video (Meta ảnh + Omni video) trong app: job Meta chờ tab Chrome (đúng thiết kế), và lộ lỗi Omni bỏ qua ảnh khung đầu. Đã sửa (chưa chạy thật, chưa vào bộ cài): Omni gửi ảnh khung đầu kèm prompt qua Interactions API (`supportsFirstFrame: true`); server từ chối Ảnh → Video / Nối cảnh nếu model video không nhận khung đầu. Chưa thử: `gemini-3.1-flash-image`, OpenAI, xAI (chưa có key), bộ cài với mã mới.

## Cập nhật 03/12/2026 (phần dưới là bản cũ, chỗ nào khác thì theo mục này)

Đã commit trên nhánh `claude/jolly-fermat-8625xx` (máy XUKA0301 chưa có `git config user.name` / `user.email`). Test 37/37 sau khi gộp, typecheck và build sạch.

- Playlist: đã đọc 27/36 video, tổng hợp ở cuối `studio/docs/glabs-notes.md`. Còn #5, #17, #26–#29, #31–#36.
- Ảnh tham chiếu: khớp từ khoá (`server/refmatch.ts`), ghép khung đầu/cuối theo thư mục (`server/framepair.ts`), `refMode`.
- Cầu nối Muse (`muse-web`): Muse không có API, tiện ích Chrome nhắn vào chat. Mỗi tài khoản một hồ sơ Chrome; `studio/scripts/mo-muse.bat` mở studio và các hồ sơ (tên thư mục hồ sơ trong script chỉ đúng trên máy XUKA0301).

Đã chạy thật với Muse: 5 ảnh rồi 10 ảnh liền đều đúng ở lần đầu; 4 video song song; video từ ảnh đầu (2/2, nhưng Muse vẽ lại chi tiết và chữ nên không giữ khung đầu chính xác). Video luôn dài 10 giây. Muse4 không tạo được video (khu vực).

Bẫy ở `extension/content.js`: ảnh Muse là `blob:` đổi địa chỉ khi vẽ lại; tin nhắn có bản `sr-only` 1x1 px; khung phải lặp lại prompt và có ảnh đại diện. Vì vậy mốc là bong bóng có câu mở đầu đã gửi. Sửa tiện ích xong phải bấm nạp lại ở từng hồ sơ.

Đóng các hồ sơ Muse rồi mở lại bằng `mo-muse.bat 1,2,3,5`: 4/4 job tự nhận trong 1–3 giây, không cần bấm Chạy. Thử lại khi mọi cửa sổ Chrome đã đóng (Chrome còn chạy nền): 4/4.

Cập nhật 04/12/2026: đã gộp `a87e258` (đăng nhập nhiều tài khoản Meta/Flow trong bản desktop) và push `35abbdb`. Bản gộp chạy thật với Muse: `mo-muse.bat` tự bật server, server thấy 5 tab riêng, 5/5 ảnh đúng prompt ở lần đầu, 5 job chạy đồng thời. Mỗi thẻ giờ có mã riêng; không F5 thẻ Muse khi đang có job vì job sẽ bị gửi lại (tốn thêm lượt). `WEB_PROVIDER_SITE` trong `queue.ts` chưa có `muse-web`, nên số luồng Muse vẫn do `mo-muse` đặt.

Video trên bản gộp: 4/5 xong ở lần đầu (10 giây, 1280x720, có tiếng); job còn lại báo lỗi khu vực sau khoảng 80 giây, giống Muse4 trước đây.

Cập nhật 04/12/2026 (2): `bridge.ts` ghi nhớ (6 giờ, trong bộ nhớ) tài khoản báo lỗi khu vực theo loại việc và chuyển job sang tài khoản khác; có test. Chạy thật: 3/5 video xong, 2 job treo quá 9 phút (đã huỷ), nên việc chuyển job chưa được kiểm chứng trên trang thật. Job ở Muse4: Muse báo "Không xác nhận là đã gửi"; `content.js` giờ báo lỗi sau khoảng 20 giây (chưa thử trên trang thật). Job kia: Muse có video nhưng tiện ích không nhận, chưa rõ nguyên nhân; `content.js` giờ ghi chẩn đoán "Chưa thấy kết quả" vào nhật ký sau 2,5 phút. Cần nạp lại tiện ích ở cả 5 hồ sơ.

Lần thử sau khi nạp lại (5 video, prompt mới): 2 xong (đúng prompt, 10 giây, 1280x720); 2 job báo "Không tìm thấy ô nhập prompt" chưa rõ ở hồ sơ nào; 1 job Muse đánh dấu "Không xác nhận là đã gửi" sau khoảng 5 phút, tiện ích báo lỗi đúng cách. Cả hai lần Muse4 không gửi được đều là yêu cầu video, trong khi gửi tay yêu cầu ảnh thì bình thường (phỏng đoán, chưa xác nhận). Mã thẻ giờ hiện trên bảng tiện ích và trong nhật ký job ("thẻ xxxx").

Lần thử 04/12 chiều (server bật lại, 5 video): 5/5 đúng prompt (10 giây, 1280x720, có tiếng). Đã kiểm chứng trên trang thật: thẻ `owxma8lt` (Muse4) báo lỗi khu vực, job tự chuyển sang thẻ `yroei0io` và xong. Mã thẻ đổi khi mở thẻ mới. Điểm cần xem: ở 4 thẻ, từ "Đã nhập prompt" đến "Đã bấm tạo" mất khoảng 2 phút 15 giây (thẻ được nhận việc tiếp theo chỉ mất 0 giây); nguyên nhân: Chrome hãm bộ đếm giờ của thẻ chạy nền, trong khi tiện ích chờ nút gửi bật lên (20 lần x 0,5 giây) rồi mới bấm Enter. Đã sửa: thẻ chạy nền chờ qua service worker (`sleep` trong `background.js`); nhật ký ghi gửi bằng "nút gửi" hay "Enter". Chạy thật 5 video: 5/5 đúng prompt, nhập đến gửi còn 0–12 giây; ở 3/4 thẻ nền nút gửi không bật nên gửi bằng Enter sau khoảng 10 giây. Muse4 (`owxma8lt`) không nhận video nào vì server còn nhớ lỗi khu vực.

`mo-muse.bat`: lỗi "không bật được server" không tái hiện được (tắt server rồi chạy: server lên sau 6 giây). Đã sửa lỗi khác: nếu server đã thấy đủ tab Muse đang kết nối (chờ tối đa 15 giây), script không mở thêm tab, tránh 2 tab cùng một tài khoản cùng nhận việc. Cửa sổ server có tiêu đề "VIP Studio server - DUNG DONG". Đã chạy thật cả lúc server đang chạy và lúc server tắt: không mở tab trùng. Server khởi động lại thì quên tài khoản bị chặn video (lưu trong bộ nhớ), Muse4 sẽ thử lại một video rồi mới bị bỏ qua.

Lô 20 ảnh Muse (04/12, 15:55–16:07, 5 tab): 20/20 đúng prompt ở lần đầu, khoảng 11 phút (trung bình 34 giây/ảnh). Có 2 cặp prompt trùng trong lô: mỗi cặp ra 2 ảnh khác nhau, đúng prompt; nhưng hai prompt trùng rơi vào 2 tab khác nhau, nên trường hợp prompt trùng trong cùng một đoạn chat vẫn chưa thử. Hai lần server tắt trong ngày: máy khởi động lại lúc 14:18, và cửa sổ server bị đóng; không phải lỗi code.

05/12: tiện ích gửi thêm mã hồ sơ Chrome (`account`, lưu trong `chrome.storage.local`, giữ qua mọi lần mở); server ghi nhớ tài khoản bị chặn video theo mã đó và lưu vào `state/bridge-unsupported.json` (giữ 6 giờ). Có test (39/39), chưa chạy thật. Lần chạy 05/12 sáng (mở bằng `mo-muse.bat` khi Chrome đã chạy sẵn): các hồ sơ vẫn chạy mã tiện ích cũ (server không thấy `account`), vì tiện ích dạng thư mục chỉ nạp mã mới khi bấm nạp lại hoặc khởi động lại Chrome. 3/5 video xong; 2 job rơi vào thẻ `w4ukdoly` báo "Không tìm thấy ô nhập prompt" (chưa rõ nguyên nhân); sau khi khởi động lại server chỉ 3 thẻ kết nối lại. `content.js` giờ ghi đường dẫn, tiêu đề và đoạn chữ của trang vào lỗi này; trạng thái server hiện `account` của từng thẻ. Sau khi nạp lại: 4 hồ sơ gửi `account`, thẻ `w4ukdoly` vẫn mã cũ và lại báo không thấy ô nhập. 3/5 video xong; 1 job (theo loại trừ là thẻ `67p36gjr`, có thể là Muse4) gửi được tin nhưng 9 phút không có kết quả, không có câu báo lỗi khu vực, đã huỷ. Muse4 trả lời yêu cầu video theo 3 kiểu khác nhau qua các lần (báo lỗi khu vực, "Không xác nhận là đã gửi", im lặng).

Chưa kiểm chứng: prompt trùng trong cùng một đoạn chat; lô lớn hơn (vài chục video); tính năng tài khoản của bản desktop trên trang thật; sau khi khởi động lại máy; lô vài chục prompt; prompt trùng nhau; hết lượt giữa chừng; `refs` và khung cuối qua Muse; Flow/Meta sau khi sửa `content.js`; Gemini/OpenAI/xAI với key thật. Giọng đọc và viết prompt qua Muse: chưa làm.

## Bối cảnh

Người dùng muốn làm một công cụ giống **G-Labs Studio** của Duckspace (https://duckspace.net/g-labs-studio/, docs công khai ở https://github.com/duckmartians/G-Labs-Studio) nhưng tối ưu hơn. Phần đăng nhập tài khoản các nền tảng AI người dùng sẽ tự lo bằng adapter riêng.

Tóm tắt phân tích G-Labs Studio:
- App desktop (Windows/macOS) bán theo gói BASIC/PLUS/MAX. Nó không chạy mô hình AI: nó tự động hoá tài khoản Google Flow (Veo 3.1, Omni Flash, Nano Banana), Google Vids/Pics, ChatGPT, Meta Vibes, Grok của người dùng.
- Extension "Auth Helper" lấy token reCAPTCHA Enterprise trên `flow.google.com` (có đoạn né phát hiện `extension_hijack_detected`) và cookie `sso` của grok.com, gửi về app qua `http://127.0.0.1:18923`. Tên biến bị làm rối có chủ đích.
- **Không** viết lại phần lấy token, cookie hay né chống bot; người dùng tự cắm adapter.

## Đã làm: `studio/` (VIP Studio)

Đã commit trên nhánh `ccr-d56a480d-yzuiou`. Đọc `studio/README.md` trước.

- Server Node/Express + giao diện React/Vite. Chạy: `cd studio && npm install && npm run build && npm start`, mở http://127.0.0.1:8787.
- Hàng đợi dạng đồ thị phụ thuộc (`studio/server/queue.ts`): ảnh → video → khung cuối → cảnh sau → ghép. Có giới hạn luồng theo nhà cung cấp, kho key có cooldown (`keypool.ts`), thử lại theo loại lỗi.
- Ghép lô (`compose.ts`): các chế độ `single`, `imageToVideo`, `chain`, tuỳ chọn `concat`. Thẻ trong dòng như `[8s] [9:16] [x3]` (`prompts.ts`), nhân vật `@tên` (`characters.ts`).
- Adapter: Gemini (Nano Banana/Imagen/Veo), OpenAI, xAI, mock offline, ffmpeg local. Plugin riêng đặt ở `studio/server/providers/plugins/` (mẫu `_template.ts`).
- Webhook API `/api/v1/*` có API key và callback ký HMAC.
- Test: `cd studio && npm test` (10/10 qua). **Adapter Gemini/OpenAI/xAI chưa chạy thử với key thật.**
- Chưa làm: upscaler Real-ESRGAN, timeline chỉnh video, slideshow theo phụ đề, nhập `.xlsx`, đóng gói Electron/Tauri.

## Việc dở: xem playlist hướng dẫn G-Labs Studio

Playlist: https://youtube.com/playlist?list=PLGHIReR0l_N2TbhPADNwn0aRbJfLf5YSj ("Hướng Dẫn G-Labs Studio", 36 video, khoảng 6,5 giờ).

Mục tiêu: xem hết các clip, rút ra tính năng, luồng UX và chi tiết để bổ sung hoặc cải tiến VIP Studio.

Trở ngại ở phiên trước (máy cloud):
- YouTube đưa IP máy cloud vào trang CAPTCHA `google.com/sorry` sau một loạt request song song. Đừng mở song song; không giải hay né CAPTCHA.
- vidIQ chỉ còn 15 credit (lấy lời thoại 5 credit/video, xem cả hình 25 credit/video).
- Lệnh cài `yt-dlp` bị hệ thống phân quyền từ chối.
- **Nên làm tiếp trên máy của người dùng bằng Chrome thật**: mở từng video, bật "Hiện bản chép lời", đọc lời thoại và chụp màn hình các đoạn thao tác.

| # | ID | Thời lượng | Tiêu đề |
|---|---|---|---|
| 1 | rBGjYihLTv4 | 8:01 | Hướng Dẫn Tải, Cài Đặt & Cập Nhật G-Labs Studio Trên Windows & macOS |
| 2 | ujCN4m_4bDA | 32:36 | [P1] Tạo Ảnh AI Hàng Loạt, Ảnh 4K, Đồng Nhất Nhân Vật, Xóa Logo |
| 3 | vUbZOvaScZo | 54:37 | [P2] Tạo Video AI Hàng Loạt, Workflow, Dựng Video, Nâng Cấp Ảnh, Webhook API |
| 4 | 1MogumftvJE | 10:23 | Đồng Nhất Nhân Vật AI Bằng Ảnh Tham Chiếu |
| 5 | P7PDYflN3FA | 9:44 | Kết Nối AI Agent Với Webhook G-Labs Studio, Voice Studio và Flow Music |
| 6 | 7TDSxMwTIqM | 7:50 | [P3] Video AI Đồng Nhất Nhân Vật Với Character Sheet |
| 7 | U7MCP3-qHrc | 3:27 | [P4] Google Flow: Tăng Giới Hạn Tạo Ảnh Gấp 6 Lần Với Google AI Family |
| 8 | YhHvAgCQq3I | 7:28 | [P5] Khắc Phục Lỗi Google Flow: Oops, Something Went Wrong & Unusual Activity |
| 9 | Mf-MZgQ1RoY | 2:07 | Khắc phục lỗi Google Flow với Proton VPN |
| 10 | ULqkG6b1Dc4 | 12:47 | G-Labs Voice Studio A-Z: Clone Giọng, TTS, Hội Thoại AI, Bóc Tách Văn Bản |
| 11 | TSbwkP82NII | 12:57 | Cài Đặt G-Labs Automation v4.0 Cho Người Mới |
| 12 | RGKU_HFz-NM | 5:59 | G-Labs Automation Thêm Tạo Ảnh & Video Bằng Grok Hàng Loạt |
| 13 | xwq8eMdyZHQ | 5:16 | Sử Dụng G-Labs Voice Studio |
| 14 | Opoc__tGX1s | 11:17 | Bí Quyết X10 Năng Suất Làm YouTube, Tập 1 |
| 15 | vmqOoHtobu0 | 17:35 | Video AI Điện Ảnh Công Thức 7 Bước, Tập 2 |
| 16 | iG6wmdfDYX0 | 11:44 | Studio Làm Phim AI Tự Động, Scene Builder, Tập 3 |
| 17 | sKr-cbLeZHE | 20:30 | Tự Động Hóa Kênh YouTube Faceless, Tập 4 |
| 18 | rAVWzPF2EkQ | 4:41 | Cài Đặt G-Labs Automation Trên Windows Và macOS |
| 19 | -11961sEisA | 1:39 | Biến clip AI thành video hoàn chỉnh (Video Studio) |
| 20 | 09udNkFTSIw | 1:30 | Thư viện nhân vật |
| 21 | 5hyhufP32ik | 2:04 | Meta Vibes hàng loạt, tự xoá logo |
| 22 | DyTaS5vMHDQ | 2:36 | Tạo 100 ảnh AI tự động (Flow Image) |
| 23 | E-CphFYzFh8 | 2:27 | Video Veo & Omni tự động (Flow Video) |
| 24 | EymDb-Iya00 | 1:28 | Webhook API |
| 25 | RjsgWuwnVO4 | 1:46 | Xoá logo video, cắt video, trích khung, upscale |
| 26 | lBW_yqNS9g4 | 1:53 | Sửa ảnh bằng lời nhắc (Google Pics) |
| 27 | pRBqgUVfdFU | 1:55 | Tự động nối ảnh AI thành video (Workflow) |
| 28 | tAMs1_y-hhc | 2:09 | Google Vids: clip 1080p 3-10 giây |
| 29 | 3J8GdUEfFlI | 8:57 | Voice Studio: sao chép giọng, đọc văn bản, lồng tiếng |
| 30 | EZgy1XUfsmM | 16:12 | Story Machine: chủ đề/kịch bản/phụ đề/storyboard thành video AI |
| 31 | bypemVBVOHo | 6:04 | Extension Auto Flow |
| 32 | qTh2PDmVbgg | 3:52 | Extension Auto Vibes |
| 33 | ojcgtSNgRhU | 4:16 | Extension ChatGPT Image Auto |
| 34 | cUsaCd654KE | 5:09 | Omni Flash 1.2 + Nano Banana 2.1 (G-Labs Studio 4.0.9) |
| 35 | a9RmQQar8Lg | 7:18 | Extension Auto Pics |
| 36 | tr64rz2Dz9Y | 9:44 | Extension Auto Vids |

Ưu tiên xem: 3 ([P2]), 2 ([P1]), 30 (Story Machine), 16 (Scene Builder), 5 (AI Agent + Webhook), 6 (Character Sheet), 17 (faceless).

## Bước tiếp theo đề xuất

1. Xem playlist theo thứ tự ưu tiên trên; ghi lại tính năng và luồng UX vào `studio/docs/glabs-notes.md`.
2. So với `studio/README.md`, lập danh sách tính năng còn thiếu (Story Machine, Voice Studio, Scene Builder, upscaler…), chọn làm tiếp theo yêu cầu của người dùng.
3. Chạy thử adapter Gemini với key thật một lô nhỏ.
