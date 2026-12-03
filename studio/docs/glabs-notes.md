# Ghi chú từ playlist hướng dẫn G-Labs Studio

Nguồn: lời thoại YouTube xem trên Chrome (02/12/2026 trở đi). Ghi tiến độ từng video ở cuối file.
Chỉ ghi tính năng và luồng UX để so với VIP Studio, không sao chép mã hay cách né chống bot.

## Trang sản phẩm (duckspace.net/g-labs-studio)
- App desktop Win/macOS, chạy trên tài khoản của người dùng; 8 nền tảng (Flow, Vids, Pics, GPT Image, Meta Vibes, Meta Muse, Grok, Dreamina), 17 công cụ.
- Gói: Basic 0đ (1 luồng, 5 prompt), Plus 100k/tháng (10 luồng, mọi nền tảng, upscale, workflow, dựng video), Max 200k/tháng (luồng gần không giới hạn, Webhook API). Tặng kèm Voiceover (Plus) và Story Machine (Max).
- Mỗi tài khoản chạy 1 máy/lúc; có gói Team theo ghế.
- Quy trình: đăng nhập, dán danh sách prompt (nhập `.txt`/Excel), chọn model + tỷ lệ, chạy nhiều luồng, tự thử lại dòng lỗi, lưu vào Documents/G-Labs Studio.

## Video #3 [P2] Tạo video hàng loạt, Workflow, Dựng video, Upscale, Webhook (vUbZOvaScZo)

**3 tab tạo video của Flow**
1. Văn bản/khung hình sang video: không ảnh, chỉ ảnh đầu, hoặc ảnh đầu + ảnh cuối ("khung hình" = ảnh hoàn chỉnh cần làm chuyển động).
2. Video từ thành phần (ảnh/video tham chiếu, model Omni Flash): thêm video tham chiếu để sửa hoặc clone video hàng loạt. Video đầu vào tối đa 10 giây, dài hơn phải cắt nhỏ.
3. Nối cảnh: lấy khung hình cuối video trước làm ảnh đầu video sau. Tác giả nhận xét chất lượng thấp, hầu như không dùng.

**Phân bổ hình ảnh** (theo thứ tự tên file): thủ công (kéo thả hoặc gõ `@tên`), chỉ ảnh đầu, 1 đầu N cuối, N đầu 1 cuối (ít dùng), nối tiếp (cuối hàng 1 thành đầu hàng 2, zigzag), cặp đôi (1-2, 3-4, 5-6).

**Thời lượng**: chọn cố định hoặc ngẫu nhiên (không lặp liền kề, hoặc theo công thức/xáo trộn). Veo chỉ chỉnh được thời lượng với tài khoản Ultra; app hiển thị số tài khoản dùng được thay đổi theo lựa chọn. Cú pháp `{4s}` trong prompt đặt thời lượng; không có Ultra thì mặc định 8 giây.

**Tuỳ chọn "Dùng một lời nhắc cho tất cả"**: chỉ lấy prompt hàng đầu, các hàng dưới dùng chung, hàng chỉ hiện khi đã thêm ảnh.

**Vận hành**: độ trễ giữa các luồng (ví dụ 1 giây), Log chi tiết xem tiến độ, "server đông" không phải lỗi mà là hàng chờ phía nhà cung cấp (cao điểm sau 15h và nửa đêm giờ VN).

**Nhân vật**: giống kho ảnh đồng nhất nhân vật nhưng có thêm giọng nói riêng (mô tả giọng, hội thoại mẫu để nghe thử, lưu). Chỉ dùng khi tạo video từ thành phần. Có giới hạn số ảnh tham chiếu và xung đột với `@tên_file` (nên dùng nhân vật hoặc kho ảnh, không cả hai).

**ChatGPT/Meta**: ChatGPT cần gói trả phí; có tự tinh chỉnh prompt (suy luận) và tra cứu web. Meta đăng nhập qua Facebook/Instagram.

**Workflow dạng node**: ô prompt, node tạo ảnh/video, nối vào nhau; "Khóa kết quả" (mặc định bật, tránh chạy lại nhầm; tắt để tạo lại); chạy riêng một node hoặc chạy cả sơ đồ theo thứ tự; tự sắp xếp, xem toàn cảnh; node "tách khung hình" (lấy khung cuối video, có thể nối tiếp node tạo ảnh để làm nét lại trước khi sang video sau). Nút "?" có hướng dẫn từng node; có tài liệu cho AI viết file JSON workflow để nạp vào. Tuỳ chọn xoá logo ngoài cũng áp dụng trong workflow.

**Dựng video**: chuỗi clip, cắt/chia đôi/đổi vị trí, thêm phụ đề (style, vị trí, font tự thêm bằng cách chép vào thư mục font), âm thanh, video overlay (khói lửa). Slide ảnh: tự căn ảnh theo mốc thời gian của file SRT; không có SRT thì làm slide có hiệu ứng lia trái/phải, phóng to/thu nhỏ; xem hiệu ứng khi xuất.

**Chia video**: theo số phần, theo độ dài cố định, ngẫu nhiên trong khoảng (ví dụ 10-45 giây), hoặc danh sách thời gian; dùng để cắt video gốc cho Omni Flash.

**Trích khung hình**: tách N ảnh từ video, tự chia đoạn.

**Nâng cấp ảnh** (miễn phí cả gói Basic): 2x/4x (không phải 4K), chọn mô hình hoặc tự động, thêm cả thư mục chạy tuần tự, tốc độ theo phần cứng. Tác giả hay dùng 2x. Chất lượng khoảng 7-8/10, có thể sai chi tiết.

**Webhook API (Max)**: tài liệu viết cho AI đọc (EN/VI); người dùng đưa link tài liệu + API key + cổng cho Claude/Codex/AntiGravity, rồi ra lệnh (kịch bản, prompt, ảnh, video). Khuyên thảo luận trọn quy trình trước khi chạy. Có kho prompt tham khảo và master prompt.

**So với VIP Studio**
- Đã có: hàng đợi, chế độ chain/imageToVideo, thẻ `[8s]`, nhân vật `@tên`, webhook, workflow, dựng timeline, upscale, cắt/trích khung (theo `HANDOFF.md` và test).
- Nên bổ sung hoặc kiểm tra: `{4s}` đặt thời lượng trong prompt, thời lượng ngẫu nhiên không lặp liền kề, "một lời nhắc cho tất cả hàng", phân bổ ảnh nối tiếp/cặp đôi theo tên file, khoá kết quả node, node tách khung hình rồi vẽ lại cho nét, slide ảnh tự căn theo SRT, giọng riêng cho nhân vật, tài liệu API viết cho AI agent (EN/VI) và file JSON workflow do AI sinh ra.

## Video #2 [P1] Tạo ảnh hàng loạt, 4K, đồng nhất nhân vật, xoá logo (ujCN4m_4bDA)

**Tài khoản và kết nối**
- Có 2 loại tài khoản tách biệt: tài khoản đăng nhập công cụ (Google, chỉ để liên kết email/bản quyền) và tài khoản Flow (Gmail có Veo3/Gemini Pro/Ultra, dùng để tạo ảnh/video). Free, Pro, Ultra đều tạo được, khác giới hạn.
- Sau khi thêm tài khoản, app kiểm tra loại tài khoản, credit còn lại và hạn cookie token (làm mới mỗi ngày tự động, có nút Làm mới / Làm mới tất cả).
- Sao lưu và nạp lại danh sách tài khoản giữa các máy.
- Meta/ChatGPT thêm giống Flow; Grok bắt buộc qua extension trình duyệt.
- Cài đặt xác thực chỉ cho Flow: "Tích hợp sẵn" (trình duyệt trong app) hoặc "Extension".
- Proxy riêng cho từng tài khoản: nhập, nút kiểm tra, gán/xoá, áp dụng cả cho trình duyệt tích hợp.
- 11 ngôn ngữ giao diện (trang chủ ghi 15). Nhật ký có cột tiến độ ngắn và "log chi tiết".

**Luồng chạy và cấu hình (Flow Ảnh)**
- Model: Nano Banana 2 Lite (nhanh nhất), 2 (tác giả ưu tiên), Pro (tốt nhất nhưng chậm, hay lỗi).
- Số luồng = số hàng chạy đồng thời; Plus tối đa 10, Max tới 1.000; mỗi tài khoản cộng thêm 10 luồng. Số ảnh mỗi prompt có 4 lựa chọn.
- Độ trễ giữa các luồng mặc định 5-10 giây (có thể đặt 1 giây); chạy dồn dập dễ bị Google giới hạn IP, khi đó tăng độ trễ hoặc dùng VPN.
- Chế độ lưu: không tạo thư mục con, hoặc thư mục theo tác vụ.
- Hàng chờ: "Thêm vào hàng chờ" chốt toàn bộ cấu hình của tác vụ; muốn đổi phải mở "i" trong hàng chờ rồi lưu; "Chạy ngay" bỏ qua hàng chờ.
- 2K cần Flow free/Pro, 4K cần Ultra; khi chọn 4K app chỉ dùng các tài khoản Ultra và hiển thị số tài khoản đang hoạt động. Free chỉ khoảng 30-100 ảnh/ngày.
- Seed: khoá seed để kết quả không đổi.
- Ảnh tham chiếu: "Một cho tất cả" (lấy hàng 1 áp cho mọi hàng) hoặc "Chạy tuần tự" (ảnh ra của hàng trước làm tham chiếu cho hàng sau); tác giả ít dùng hai chế độ này.
- 5 cách thêm ảnh vào bảng: bấm ô, kéo thả, nút thêm ảnh (thủ công), gõ tên file trong thư mục ảnh thành phần, gõ `@Tên` (đồng nhất nhân vật, dùng nhiều nhất). Gõ tên trần thì AI có thể vẽ nhân vật ngẫu nhiên; `@Tên` mới bám ảnh gốc. Nút Kho ảnh xem tên ảnh.
- Upload ảnh tham chiếu tốn khoảng 8 giây/ảnh; app có cache upload theo tài khoản (nút xoá cache). Ảnh thường 30-40 giây, có tham chiếu trên 1 phút.
- Tự động xoá logo Gemini (mặc định tắt); có công cụ xoá logo riêng miễn phí.
- Bảng làm việc: nút ẩn xem hàng chờ, lọc theo tác vụ và theo trạng thái (đang tạo/lỗi/xong/tất cả); "Chạy lỗi" chạy lại hàng lỗi, "Chạy mục chọn" chạy hàng đã tích; "Phiên cũ" tải lại phiên trước, xuất Excel.
- Nhập prompt từ Excel/TXT; "Chọn kiểu" ngắt dòng: mỗi dòng là một prompt, hoặc ngắt bằng "một hàng trống" để prompt nhiều dòng.
- Thanh toán trong app (VietQR, PayPal, USDT thủ công qua Telegram); mua 6 tháng tính 5, 1 năm tính 10. Cảnh báo mua qua trung gian là lừa đảo.

**So với VIP Studio**: nên có "Chạy lỗi / chạy mục chọn", phiên cũ + xuất Excel, cache upload ảnh tham chiếu, chế độ ngắt prompt bằng dòng trống, khoá seed, `@Tên` bám ảnh (đã có), bảng trạng thái lọc, proxy theo tài khoản, chọn tài khoản theo gói (4K chỉ Ultra), độ trễ giữa các luồng cấu hình được.

## Video #30 Story Machine, bản đầy đủ (EZgy1XUfsmM, 16 phút; bản lồng tiếng)

**Kiến trúc**: Story Machine là "đạo diễn", không tự tạo media. Gọi qua webhook 3 app phụ trợ cùng một LLM: G-Labs Studio (ảnh + clip, cổng 8765), Voice Studio (cổng 8766) hoặc Voiceover (cổng 8788) đọc lời, LLM (Claude CLI theo gói đăng ký, hoặc API như DeepSeek trả theo lượt, hiện số dư) viết truyện/phân cảnh/prompt.
- Mỗi app: nút Start Server (chỉ nghe 127.0.0.1), Auto-start, khoá API có Copy/Generate (Generate đổi khoá làm hỏng mọi app đang dùng khoá cũ). Story Machine: Settings, Webhook API keys, ô URL + khoá (ẩn dạng chấm), nút Test, tab Status tóm tắt.
- Màn hình đầu: Storyteller (video tự động) và Editor (timeline riêng). Bên trái là quy trình theo tab từng bước.

**Setup (4 thẻ, lưu giữa các phiên)**
1. Chủ đề/định dạng: 4 chế độ Topic / Subtitles / Script / Storyboard; Run mode High quality (ảnh từng cảnh rồi mới chuyển động) hay Fast (chữ sang video thẳng); nút gợi ý chủ đề; tỷ lệ 16:9 / 9:16; thời lượng tối đa theo phút; ngôn ngữ kịch bản + giọng đọc; chọn tối đa 3 giọng điệu/cảm xúc.
2. Phong cách hình: narrative approach (nhân vật lặp lại hay cảnh minh hoạ không người), thư viện style có ảnh xem trước (Photoreal documentary, Storybook watercolor, Cinematic reenactment, 3D animation…).
3. Bộ công cụ: image model (Nano Banana 2.1, 1K; 2K/4K là phóng to), model thumbnail riêng, voice engine + chọn giọng, video model (Veo 3.1 Lite 720p; Meta Muse, Google Pics cũng dùng được), kiểu clip Independent hoặc Sequential (ảnh cảnh sau làm khung cuối để cắt liền mạch), thư mục đầu ra.
4. Tự động: Prompt-only (chỉ viết prompt), mỗi bước có ô tích tự chạy khi bước trước xong (kể cả ở tab khác), bỏ tích thì dừng và hiện "Run this step", "Tick all"; số việc chạy đồng thời theo từng làn và thời gian nghỉ giữa lượt.

**4 chế độ**
- Topic: Find Stories (LLM nghiên cứu, đưa ý tưởng kèm lý do), chọn 1, rồi tự chạy: kế hoạch cảnh, prompt ảnh, ảnh (sửa prompt/tạo lại từng ảnh), To Videos (prompt video viết sẵn trong lúc ảnh đang vẽ), lời dẫn + giọng, tab SEO (tiêu đề, mô tả, thẻ, 4 lựa chọn thumbnail), Render.
- Script: tự dán lời dẫn; Character consistency = Components (mỗi nhân vật/bối cảnh/đạo cụ có mô tả cố định + ảnh tham chiếu gắn vào mọi cảnh); tên video; kiểu ngắt câu (theo dấu chấm), "một cảnh mỗi câu", dịch hoặc trau chuốt trước; đọc giọng mọi câu với mốc thời gian chính xác (sửa/đọc lại từng câu); phân tích thành beat hình ảnh có bảng thời gian (độ dài cảnh, đoạn mở nhanh, nhịp, B-roll), mỗi beat có hành động + góc máy + prompt ảnh sửa được; tab Components, "AI images for all"; Approve rồi tạo ảnh.
- Subtitles: nạp SRT (mỗi dòng là một câu, mốc quyết định độ dài) + file lời đọc; Illustrative hoặc có người.
- Storyboard (phim ngắn có thoại): nguồn Image to Video hoặc Components to Video; kịch bản dạng INT/EXT, tên nhân vật viết hoa, thoại ngay dưới; có nút "?" xem quy tắc, văn bản thường thì AI chia cảnh; Components, Shot Plan (mỗi cảnh chia shot có khung hình, chuyển động, thoại), tuỳ chọn Voice-over narration, tạo ảnh từng shot, Build video prompts rồi Make all videos.

**Render Studio**: cài âm thanh (âm lượng giọng/clip/nhạc, ducking, fade, chuẩn âm lượng YouTube), kích thước khung và cách khớp clip theo giọng, phụ đề (kiểu, vị trí), Render Video (clip + giọng + nhạc) hoặc Render Slideshow (chỉ ảnh), Export to CapCut (dựng sẵn project), Restore points trước khi ghi đè, Logs.

**Khác**: menu Project (mới/lưu/mở/Saved sessions, mở lại đúng bước đang dừng), lưu liên tục, Retry failed không làm lại phần đã xong, mẹo làm thử video 1 phút.

**So với VIP Studio** (có queue/compose/webhook nhưng chưa có lớp "đạo diễn"): đây là khoảng trống lớn nhất. Gợi ý phạm vi cho Story Machine bản VIP: pipeline có tab/bước tự chạy theo ô tích; 4 chế độ nguồn; Components (mô tả cố định + ảnh tham chiếu) gắn vào mọi cảnh (VIP đã có `@tên` nhân vật); bảng beat/shot plan có mốc thời gian theo giọng đọc; kiểu clip Independent/Sequential (VIP có `chain`); SEO + thumbnail; Render Studio (ducking, chuẩn âm lượng, slideshow); Retry failed; Saved sessions; LLM cắm được (CLI hoặc API).

## Video #16 Scene Builder, workflow node, đồng bộ nhân vật (iG6wmdfDYX0, 11 phút; lời thoại tự động nhiều lỗi chính tả)
- Công thức prompt video: chủ thể + bối cảnh + hành động + góc máy + thẩm mỹ + ràng buộc + âm thanh. "Bộ ba" phải giữ nguyên giữa các cảnh: chủ thể, bối cảnh, thẩm mỹ (copy nguyên cụm thông số hình ảnh vào mọi prompt).
- Character sheet / bảng bối cảnh: một ảnh toàn thân, tiêu đề ở giữa kèm tên nhân vật, nền tối giản, bố cục nhiều góc (trước, sau, hai bên). Chế độ "component generation" chỉ cho tối đa 3 ảnh tham chiếu; cảnh đông người thì dùng Scene Builder.
- Scene Builder = chuỗi khung hình nối tiếp khoá tính liên tục không gian. Hai cách: Static (một ảnh tham chiếu cố định cho từng cảnh độc lập, nhân vật đẹp nhưng chuyển cảnh giật) và Chained (đầu ra cảnh trước làm mỏ neo cho cảnh sau; khung cuối cảnh A là khung đầu cảnh B; mượt hơn). Nên thử và kết hợp.
- Giao diện Workflow: chuột phải tạo nhóm (ví dụ "input"), thêm node; Batch Prompt Loader (khung văn bản, chạy tuần tự hoặc ngẫu nhiên), Batch Image Loader (chọn thư mục, giới hạn số lượng, sắp A-Z hoặc Z-A); node Add Image Reference + Generate (prompt, model Nano Banana 2/Pro hoặc Imagen 4, tỉ lệ khung, seed tuỳ chọn; model cơ bản chỉ định ảnh cho phong cách/chủ thể/bối cảnh, model Pro chỉ cần một đường dẫn gộp). Mỗi node có nút chạy (xanh), nguồn/bật (vàng), dừng (xám), xoá (đỏ).
- Luật nối dây: cổng đúng màu (vàng chỉ vào vàng), dây truyền văn bản hoặc ảnh; không nối trực tiếp từ Batch Image Loader sang Generate mà phải qua node tham chiếu.
- Dùng Claude/ChatGPT/Gemini thiết kế sơ đồ: mô tả đường ống (nạp prompt, nạp ảnh chủ thể/bối cảnh, tạo ảnh tham chiếu gốc, lấy đầu ra làm mỏ neo cảnh sau, kéo thêm tham chiếu khi cần) để AI sinh workflow.
- Công cụ Pre-production riêng (đang tìm alpha tester): phân tích văn phong, phác kịch bản như đạo diễn kỹ thuật số, viết prompt, tiêu đề, mô tả, ảnh thumbnail tự động.
- So với VIP Studio: đã có chain/imageToVideo; thiếu editor node (wiring theo màu cổng, Batch loaders, nhóm), chế độ Static vs Chained có sẵn cho cảnh, sinh workflow bằng AI, character sheet template (prompt mẫu ảnh nhiều góc).

## Video #6 [P3] Video đồng nhất nhân vật với Character Sheet (7TDSxMwTIqM, 8 phút)
- Quy trình: (1) tạo Character Sheet bằng ChatGPT (prompt mẫu System-Prompt_CHARACTER-SHEET-GENERATOR.md trên GitHub của tác giả): mô tả tuổi, ngoại hình, trang phục, phụ kiện, phong cách, yêu cầu các góc trước/bên/sau + bản vẽ xoay trên nền trắng; mỗi nhân vật có mã `@leo`, `@luna`, `@kai`; (2) chọn lọc ảnh, giữ thiết kế muốn dùng; (3) "Kho nhân vật" trong tab video từ thành phần: chọn thư mục ảnh, đổi tên ảnh trùng mã trong kịch bản; (4) kịch bản dùng `@tên` xuyên suốt, không viết chung chung "cậu bé/cô bé" (AI khó ghép ảnh tham chiếu khi nhiều người).
- Kiểm tra khớp tên: hai chế độ khớp (khớp chính xác hoàn toàn hoặc chỉ khớp theo từ khoá); khi nhập prompt, thẻ tên nhân vật hiện xanh nếu khớp, đỏ nếu chưa khớp (đổi tên ảnh rồi thêm lại prompt đến khi xanh hết).
- Tuỳ chọn riêng khi prompt xuống dòng nhiều lần phải đổi chế độ ngắt dòng. Chạy Omni Flash, 5 đến 10 luồng.
- Mỗi cảnh nên có 4 phần: Hành động, Lời thoại (ví dụ `Lời thoại: @leo: "..."`, Veo 3 tạo giọng + khớp khẩu hình), Góc máy, Âm thanh.
- Người dùng hỏi: tối đa bao nhiêu nhân vật mỗi prompt (chưa có trả lời trong video).
- So với VIP Studio: `@tên` đã có; nên thêm báo trạng thái khớp tên (xanh/đỏ), chế độ khớp chính xác/theo từ khoá, mẫu prompt Character Sheet và cấu trúc cảnh 4 phần (hành động/thoại/góc máy/âm thanh).

## Video #1 Tải, cài đặt, cập nhật (rBGjYihLTv4, bản 3.0.0)
- Cài đặt thường: tải từ duckspace.net, chọn Windows / Mac Apple Silicon / Mac Intel; Windows hiện SmartScreen "Run anyway"; Mac kéo vào Applications, lần đầu báo "file bị hỏng" nên phải chạy một lệnh Terminal (gỡ cờ quarantine) từ hướng dẫn GitHub.
- Phiên bản hiển thị ở góc dưới bên trái, bấm để kiểm tra bản mới; cập nhật trong app: "Update to x.y.z", Tự động tải xuống, Cài đặt (đóng app, cài lại), giữ nguyên cài đặt.
- Gợi ý cho VIP Studio nếu đóng gói desktop: cập nhật tự động trong app và giữ cấu hình.

## Video #4 Đồng nhất nhân vật bằng ảnh tham chiếu (1MogumftvJE, 10 phút; lồng tiếng)
Đây là mô tả chi tiết nhất về hệ thống ảnh tham chiếu.

**Flow Image: 5 cách thêm ảnh tham chiếu**
1. Bấm ô có dấu cộng, chọn tệp; ô trống mới hiện kế bên (nhiều ảnh mỗi hàng); rê chuột xem ảnh lớn; bấm ảnh để gỡ.
2. Kéo thả thư mục vào ô.
3. Nút Add trên thanh công cụ: chọn nhiều ảnh, sắp theo thứ tự tự nhiên của tên tệp (1, 2, ... 10, 11, 12 chứ không 1, 10, 11), gán lần lượt cho từng hàng chưa chạy, tự thêm hàng nếu thiếu; ô tích "Add shared images to all prompts" gắn một ảnh vào mọi hàng chưa chạy.
4. Tự khớp theo tên tệp: ô "Components Folder" + công tắc; app quét prompt, mọi tên tệp xuất hiện trong prompt được gắn vào hàng đó; không phân biệt hoa thường; chỉ lấp ô trống (ảnh gắn tay vẫn giữ); quy tắc mỗi từ khoá chỉ trỏ tới một tệp (đừng dùng "red" khi có red car và red bike).
5. Thẻ `@`: gõ `@gir` rời ô thì thành `@giraffe`; thẻ khớp ảnh màu xanh, không khớp màu đỏ; thẻ còn cho model biết ảnh ở đâu trong câu (hươu đang uống nước, waterhole là nơi chốn).
- Reference Mode: Default (ảnh riêng từng hàng), One for all (chép ảnh hàng 1 cho mọi hàng), Sequential (ảnh vừa tạo của hàng trước làm tham chiếu đầu cho hàng sau, kể chuyện từng bước).
- Chạy: Concurrent rows (số hàng chạy cùng lúc), thời gian chờ (Immediately), nút Start Now. Tiêu đề cột Reference bấm mở hướng dẫn có sẵn.

**Flow Video tab 1 (Text or Image to Video, ảnh đầu/ảnh cuối)**: mỗi hàng có ô Start và End; model không hỗ trợ khung cuối (Omni) thì ô End bị tắt, Veo (Lite) dùng cả hai. 4 cách nạp: bấm ô, kéo thả, nút Start/End trên thanh công cụ (End có "Add one image to all prompts"), tự khớp (chỉ khi Distribute images = Manual; Reference Folder; tên tệp thứ nhất vào Start, thứ hai vào End).
- 6 kiểu Distribute images: Manual, Start Image Only (xoá ô End), 1 Start - N End, N Start - 1 End, Pairs (ảnh 1-2 thành hàng 1, 3-4 hàng 2...), Chain (hàng 1 từ ảnh 1 đến 2, hàng 2 từ 2 đến 3; clip trước kết thúc đúng chỗ clip sau bắt đầu). Mẹo: kiểu này nạp vào hàng đã có nên phải dán prompt trước; Chain dán ít prompt hơn số ảnh, Pairs dán một nửa.
**Tab 2 Components to Video**: Omni tới 7 ô thành phần mỗi hàng, Veo 3 ô; năm cách giống Flow Image; tự khớp luôn hoạt động; thẻ `@` đặt thành phần vào cảnh.
- So với VIP Studio: kiểm tra đã có đủ `@` xanh/đỏ, Reference Mode ba kiểu, Components Folder tự khớp (không phân biệt hoa thường, chỉ lấp ô trống, một từ khoá một tệp), sắp xếp thứ tự tự nhiên, "một ảnh dùng chung cho mọi hàng", 6 kiểu phân bổ ảnh đầu/cuối, ô giới hạn theo model (Omni 7, Veo 3, khung cuối tắt theo model).

## Video #7, #8, #9: mẹo giới hạn và xử lý lỗi Flow (U7MCP3-qHrc, YhHvAgCQq3I, Mf-MZgQ1RoY chỉ xem #7, #8)
- #7: mỗi tài khoản Google có hạn mức tạo ảnh riêng; app xoay vòng nhiều tài khoản và cộng dồn hạn mức. Mẹo của tác giả dùng nhóm Google Family (1 quản lý + 5 thành viên = 6 email dùng chung gói AI Pro). Đây là cách vận hành của người dùng, không phải tính năng app; điểm cần có ở VIP Studio là chia tải xoay vòng theo tài khoản (đã có keypool theo cooldown).
- #8: lỗi 403 "Oops, something went wrong" / "Unusual activity" / "quá nhanh" hiển thị trong app là mã 403, do phía Google chứ không do app. Khuyến nghị của tác giả: thêm nhiều tài khoản để giãn tải, chạy extension xác thực trong trình duyệt riêng (hồ sơ riêng), khi gặp 403 thì dừng và chờ vài phút (không bấm tạo lại liên tục vì dễ thành spam), đổi mạng/IP để loại trừ nguyên nhân. Tuỳ chọn xác thực có 2 chế độ: tích hợp sẵn hoặc extension.
- Quyết định cho VIP Studio: không làm phần lấy token, né phát hiện hay trình duyệt chống nhận diện (xem `HANDOFF.md`). Chỉ nên có: phân loại lỗi 403/quá tải rồi cooldown theo tài khoản (đã có), cảnh báo "đừng thử lại dồn dập", và log lỗi rõ ràng.
- #9 (Proton VPN, 2 phút): cùng chủ đề đổi IP khi bị 403, bỏ qua.

## Video #10 Voice Studio A-Z (ULqkG6b1Dc4, 13 phút)
App riêng, 4 tab, chạy cục bộ (có webhook cổng 8766, xem #30).
- **Clone Voice**: nạp file giọng mẫu sạch (nguyên tắc "rác vào thì rác ra"; 10 giây sạch hơn 30 giây lẫn tạp âm; cắt đoạn sạch bằng công cụ cắt âm thanh) + văn bản đúng của mẫu (có nút "AI đề xuất" nhận dạng phụ đề, phải chọn đúng ngôn ngữ, nếu sai tự gõ hoặc dùng công cụ ngoài). Mỗi lần Clone, app hỏi xác nhận văn bản mẫu. Tham số: số bước (khuyên 64) và trọng số bám sát giọng gốc (0-4, khuyên 2-3). Nghe thử với đoạn văn bản bất kỳ, rồi "Lưu vào kho giọng".
- **Text to Speech**: chọn giọng ("Giọng của tôi" hoặc giọng khác trong kho), soạn văn bản, chỉnh tốc độ/ngữ điệu/cao độ, số luồng (số câu đọc đồng thời; máy yếu chạy 1), thêm hàng chờ, nút Chuyển đổi, tải file về.
- **Hội thoại nhiều nhân vật**: dán kịch bản dạng "Tên: lời", nút "Phân tích nhân vật", gán giọng từng nhân vật, "Tạo hội thoại" ghép thành một đoạn liền.
- **Speech to Text**: nạp âm thanh hoặc video, chọn model từ thấp (nhanh, vừa chính xác) đến cao (chậm, chính xác hơn, xử lý được nói nhanh hoặc tạp âm).
- Hỗ trợ đa ngôn ngữ (tags ghi 647 ngôn ngữ). Voiceover là app khác (đọc giọng có sẵn, tặng kèm gói Plus).
- Lưu ý đạo đức/pháp lý khi làm clone giọng: chỉ clone giọng của chính người dùng hoặc giọng được cấp phép; ví dụ trong video lấy mẫu từ kho giọng công khai.
- So với VIP Studio: chưa có module giọng nói. Nếu cần cho Story Machine: TTS có thể cắm qua adapter (OpenAI/Gemini TTS), hội thoại nhiều giọng theo "Tên: lời", STT (Whisper cục bộ), kho giọng; clone giọng nên làm sau cùng và có xác nhận quyền sử dụng.

## Video #15 — Công thức 7 bước video điện ảnh (Tập 2, 17:34)

Phần lớn là lý thuyết viết prompt, phần cuối là demo công cụ.

**Công thức prompt**
- Ảnh = 6 thành phần: chủ thể, bối cảnh, hành động, góc máy, thẩm mỹ, ràng buộc kỹ thuật (tỉ lệ, độ phân giải, phần loại trừ).
- Video = 7 thành phần: 6 cái trên + **âm thanh** (lời thoại, tiếng môi trường, hiệu ứng). Veo 3.1 tạo âm thanh theo mô tả.
- Mẹo: mô tả nhân vật chi tiết như character sheet để giữ nhất quán, không cần khoá học.

**3 chế độ vận hành của G-Labs Automation**
1. Text/Image → Video: không có ảnh thì tạo từ đầu; thả ảnh tham chiếu thì clip bắt đầu từ chính ảnh đó (start frame).
2. Components (reference): ảnh chỉ làm "cảm hứng thẩm mỹ", clip không nhất thiết bắt đầu bằng khung đó. Gọi theo tên file trong prompt hoặc kéo nhiều file vào vùng upload (tự xếp thứ tự), có nút chọn file cạnh mỗi dòng prompt.
3. Scene Builder: nối chuỗi cảnh liền mạch; chỉ cho ảnh làm điểm tựa cho cảnh đầu.

**Cấu hình chung**: model (miễn phí / nhanh 10 credit / chất lượng 100 credit), độ phân giải (HD→4K, 4K tốn 50 credit, nên bỏ tích độ phân giải thấp để khỏi sinh bản sao thừa), tỉ lệ khung, thư mục lưu, số luồng đồng thời (ví dụ 6), **delay buffer 20–30 giây** giữa các request để tránh timeout (có VPN thì hạ xuống), batch size (số biến thể mỗi prompt), Lock seed + Global seed (mọi cảnh dùng seed của prompt đầu).

**4 logic định tuyến khung đầu/cuối (Start-to-End)**
1. Cặp tuỳ chọn: chọn tay từng ô, hoặc trỏ thư mục A (khung đầu) + thư mục B (khung cuối), tự ghép theo thứ tự.
2. Một khung đầu chung + nhiều khung cuối (thư mục).
3. Một khung cuối chung + nhiều khung đầu.
4. **Nối tiếp (cascade)**: ảnh n là khung cuối của cảnh n−1 và khung đầu của cảnh n. N ảnh chỉ ra N−1 cặp, nên mẹo là thêm 1 ảnh dự phòng vào thư mục; giao diện báo thiếu.

**So với VIP Studio**
- Có: chain, imageToVideo, concat, seed, giới hạn luồng, cooldown theo kho key.
- Thiếu: ghép khung đầu/cuối theo **thư mục** (A/B, 1-nhiều, nhiều-1), cảnh báo thiếu ảnh khi nối tiếp, khoá seed toàn cục, delay buffer có thể cấu hình, ước tính credit theo model/độ phân giải trước khi chạy.

## Video #14 — X10 năng suất YouTube, Tập 1 (11:17)

Giới thiệu G-Lab Automation bản tạo ảnh. Các điểm UX đáng chú ý (bỏ phần proxy/VPN/né 403, không xây):
- Tạo ảnh: chọn model (Nano Banana Pro/2…), chất lượng 1K/2K/4K (chọn 2K thì ô 1K không tự tắt, phải bỏ tích thủ công, nếu không xuất cả hai), tỉ lệ, số ảnh mỗi prompt, số luồng.
- **3 chế độ tham chiếu**: Mặc định (input sao chạy vậy); **Một cho tất cả** (ảnh của prompt đầu làm tham chiếu cho cả chuỗi); **Tuần tự** (output lượt trước làm tham chiếu lượt sau). Cộng thêm **Khoá seed** theo tên nhân vật.
- Nạp prompt từ `.txt` hoặc Excel; tuỳ chọn tách input: một đoạn = một lượt hoặc mỗi dòng một lượt.
- **Thư mục ảnh tham chiếu**: nếu prompt nhắc đúng tên file thì hệ thống tự bắt và đính kèm.
- 3 kiểu lưu: tất cả chung một thư mục / chia thư mục theo task / mỗi prompt một thư mục con. Chọn thư mục đầu ra.
- Hàng đợi: nút thêm vào hàng chờ; nút chèn nhanh "chủ thể 1/2/3" và "bối cảnh" áp dụng cho toàn bộ lượt; xoá/dọn; **chạy lại lỗi**; chạy lại từng dòng; tab Sessions lưu lịch sử các phiên; tab lọc: đang chờ, đang tạo, hoàn thành, lỗi; tab Logs.
- Demo: đổi tên file hàng loạt để làm ảnh tham chiếu cho Scene Builder; so khoá seed vs không khoá.
- Quy trình kịch bản bên ngoài: nhờ AI viết văn → phác thảo → phân cảnh chi tiết → voiceover → thumbnail/mô tả/tiêu đề; tác giả nói đang làm công cụ kịch bản tự động (chính là Story Machine).

**So với VIP Studio**: có phần lớn (thẻ prompt, `@name`, hàng đợi, thử lại). Thiếu: chế độ "một cho tất cả" / "tuần tự" dạng nút chọn rõ ràng, tự bắt tên file tham chiếu trong prompt theo thư mục, 3 kiểu cấu trúc thư mục lưu, chạy lại chỉ dòng lỗi/dòng chọn, lịch sử phiên.

## Video #11 — Cài đặt G-Labs Automation v4.0 (12:57)

- Cài đặt: tạo thư mục riêng, thêm vào Windows Security Exclusion, tải ZIP, giải nén, chạy exe (SmartScreen: More info → Run anyway vì không có chứng chỉ thương mại), chọn ngôn ngữ, cài extension Chrome (xác thực Google Flow), đăng nhập tài khoản G-Labs (OAuth Google trong trình duyệt), chọn gói Basic (free) / Plus / Max, thanh toán ngay trong app.
- **Menu chính (cấu trúc điều hướng cần tham khảo)**: Tạo ảnh (Imagen 4, Nano Banana 2, Pro) · Veo Video (5 model, 2 model 0 credit cho Gemini Ultra; text, ảnh tham chiếu, 3 components) · Grok Video (text/image to video) · Video Editor (chỉnh video + **slideshow ảnh đồng bộ transcript/phụ đề có timestamp**) · Video Cutter (cắt video dài thành clip, xuất khung hình, chọn file hoặc cả thư mục) · Workflow (nối dây dạng node) · Webhook (n8n, Make) · **Prompt Hub** (thư viện prompt + master prompt dùng với ChatGPT/Gemini để sinh prompt theo kênh) · Cài đặt (thêm nhiều tài khoản, proxy tuỳ chọn) · Logs.
- Hiệu năng demo: 200 prompt, 30 luồng, delay cố định 5 giây, 6 tài khoản → 200 ảnh / 17 phút; ảnh tham chiếu cộng thêm 3–5 giây/ảnh upload. Giới hạn luồng theo gói: Plus 10, Max không giới hạn.
- Extension Chrome phải mở suốt lúc chạy (chỉ lo xác thực), app rất nhẹ RAM.

**So với VIP Studio**: VIP Studio dùng API key nên không cần extension, bù lại không dùng được quota Flow. Thiếu: **Prompt Hub / master prompt** (thư viện prompt + mẫu cho ChatGPT/Gemini), Video Cutter (cắt + trích khung hàng loạt theo thư mục), delay cố định giữa các luồng, bảng so sánh gói/credit.

## Video #12 — Grok ảnh + video hàng loạt, v4.0.8 (5:59)

Chỉ ghi ở mức tính năng; phần xác thực Grok (extension qua anti-bot) không xây.
- Cần tài khoản Grok gói Super. Có chế độ lưu: mọi prompt vào một thư mục, hoặc mỗi lần bấm Start tạo thư mục mới.
- Grok kiểm duyệt nội dung thoáng hơn Veo (lợi thế được nhấn mạnh).
- Image-to-video: **tự gắn ảnh tham chiếu vào bảng theo từ khoá trong prompt** (file `man.jpg` + chữ "man" → ảnh tự gắn vào dòng).
- **Thẻ `@tên-file`** (mới ở v4.0.8): gõ `@man ... @adam ...`; nếu nhiều file trùng từ khoá thì bấm vào thẻ để chọn đúng ảnh. Tác giả coi đây là tính năng hứa hẹn nhất.

**So với VIP Studio**: VIP Studio có `@name` cho nhân vật đã khai báo. Thiếu: tự khớp từ khoá với **tên file** trong thư mục tham chiếu, và popup chọn ảnh khi trùng nhiều file. Adapter xAI hiện có nên thêm xAI video (đã có adapter xAI).

## Video #13 — Voice Studio cơ bản (5:16)

Trùng với #10, bổ sung chi tiết UX:
- Voice Clone: tải file mẫu → nút **AI Suggest** tự phân tích/nhận dạng lời trong mẫu → để mặc định → nhập văn bản → **Add to Table** → Start Generating. Có hộp xác nhận "lời mẫu có khớp file âm thanh không". Chọn một dòng → **Voice Library** để lưu giọng dùng lại.
- Text to Speech: thử giọng ngẫu nhiên của hệ thống, lưu giọng thích vào Voice Library. 600+ ngôn ngữ/giọng.
- Speech to Text: chọn file audio/video → Start Generating → xuất SRT hoặc TXT; có **mẫu đặt tên file khi xuất từng file**.
- Phản hồi người dùng (bình luận): chạy local tốn gần hết 6GB VRAM; TTS không tự nhảy sang dòng kế (phải bấm từng dòng); hỏi xuất kèm SRT khi tạo voice. → đây là điểm VIP Studio nên làm tốt hơn: chạy cả bảng tự động, xuất SRT kèm giọng.

## Video #18–#20 (ngắn)

- **#18 Cài đặt Windows/macOS (v5.0)**: macOS có bản Intel và Apple Silicon, cần dán 1 lệnh Terminal để gỡ cờ quarantine; Windows nên đặt vào thư mục riêng + Exclusion, cập nhật chỉ cần thả bản mới vào cùng thư mục (dữ liệu app tách riêng nên xoá bản cũ vẫn an toàn). 9 ngôn ngữ UI. **Hai chế độ xác thực**: Built-in (app tự mở một Chrome riêng, nặng hơn) và Extension (dùng Chrome đang có, nhẹ, khuyên dùng; chỉ cần cài ở một trình duyệt dù nhiều tài khoản). Không xây phần này.
- **#19 Video Studio (tập 8)**: timeline thả clip AI, xem trước, export 1080p; track phụ đề + nhạc; **Image Slideshow** (thả ảnh, đặt tỉ lệ, thời lượng, hiệu ứng chuyển động); **Auto Adjust** tự khớp clip với lời đọc; nhập SRT để in phụ đề có định dạng; **Overlay logo** chèn mọi khung; cùng bộ cắt video, trích khung, xoá logo.
- **#20 Thư viện nhân vật (tập 5)**: trang Characters → thêm ảnh tham chiếu, đặt tên (vd Rusty), mô tả ngoại hình, bật "use character library" → gắn thẻ `@Rusty` trong prompt, tự đính vào mọi dòng. Dùng được cho Flow Image, Flow Video, Pics. Hai nhân vật cùng cảnh: gắn hai thẻ, dùng ảnh chính diện rõ. VIP Studio đã có tương đương (`@name`).

**So với VIP Studio**: thiếu timeline Video Studio (ghép clip + nhạc + phụ đề + overlay logo), Auto Adjust theo lời đọc, slideshow ảnh có hiệu ứng.

## Video #21–#23 (Masterclass ngắn)

- **#21 Meta Vibes (tập 6)**: ảnh/video Meta AI hàng loạt; chọn tỉ lệ, tối đa 4 ảnh/prompt, công tắc **xoá logo** (tắt = ra ảnh sạch); text→ảnh, ảnh→ảnh (đổi phong cách), ảnh→video, **extend** clip lên 10 giây; video chạy nền lâu hơn. Demo 8 ảnh ≈ 1 phút, đã xoá logo Meta.
- **#22 Flow Image (tập 1)**: thanh trên cùng hiện số liệu trực tiếp + số tài khoản sẵn sàng; chọn model, tỉ lệ, số tác vụ đồng thời, thời gian chờ, thư mục lưu, giữ/bỏ logo. Dán prompt, mỗi dòng một hàng; **prompt nhiều dòng dùng chế độ tách bằng dòng trống**. Mục Advanced: tối đa 4 ảnh/prompt, **upscale ngay trong lượt chạy** (2K), khoá seed. Mỗi hàng hiện tiến độ trực tiếp, ảnh hiện ở cột Result, cột **Reference** gắn ảnh tham chiếu theo hàng, **Task Manager** theo dõi mọi tác vụ. 12 prompt × 2 ảnh = 24 ảnh ≈ 2 phút.
- **#23 Flow Video (tập 2)**: 3 cách: Text/Frames to Video, Ingredients (giữ nhân vật), Scene Chain. Chọn model (fast), ngang/dọc, 6 hàng song song, tắt logo; Advanced: **upscale 1080p**; đặt thời lượng và số bản tạo mỗi prompt. **Xoá logo bằng cách chỉ cắt/làm sạch góc chứa logo trên từng khung rồi ghép lại** (làm trước khi xuất video). Thả ảnh vào hàng làm khung bắt đầu → hàng tự thành image-to-video.

**So với VIP Studio**: thiếu thanh số liệu trực tiếp (tài khoản/key sẵn sàng, đang chạy, hoàn thành), tách prompt bằng dòng trống, upscale tích hợp trong lượt chạy, cột Reference theo hàng, xoá logo bằng cách inpaint góc (ffmpeg `delogo` có thể làm bản đơn giản, adapter local có sẵn ffmpeg).

## Video #24–#25 (ngắn)

- **#24 Webhook API (tập 10)**: bật server (host/port), có **API key riêng**, tài liệu endpoint + ví dụ body ngay trong app, **nhật ký request trực tiếp**, script poll trạng thái vài giây một lần (demo xong 36 giây), **autostart** cùng app, request tự xếp hàng, endpoint **stop** để huỷ việc không cần. Dùng với n8n/Make/Python/Story Machine. VIP Studio đã có `/api/v1/*` + API key + callback HMAC; thiếu nhật ký request trực tiếp trong UI và endpoint huỷ nếu chưa có (cần kiểm tra).
- **#25 Bộ công cụ**: xoá logo video, cắt video, trích khung, upscale ảnh bằng model AI (lời thoại auto-caption quá ngắn, ít chi tiết).

## Tiến độ xem playlist
- [x] #21 #22 #23 #24 #25
- [ ] #5, #17, #26-#29, #31-#36 chưa đọc (Chrome treo khi mở bản chép lời); đã có phần TỔNG HỢP ở cuối file
- [x] #13 xwq8eMdyZHQ
- [x] #12 RGKU_HFz-NM
- [x] #11 TSbwkP82NII
- [x] #14 Opoc__tGX1s
- [x] #15 vmqOoHtobu0 (phần demo cuối chưa đọc, ít giá trị thêm)
- [x] #3 vUbZOvaScZo
- [x] #2 ujCN4m_4bDA
- [x] #30 EZgy1XUfsmM
- [x] #16 iG6wmdfDYX0
- [x] #6 7TDSxMwTIqM
- [ ] #5 P7PDYflN3FA và #17 sKr-cbLeZHE: tab Chrome bị treo khi mở bản chép lời (đã thử 2 lần mỗi video); thử lại sau khi khởi động lại Chrome
- [x] #1 rBGjYihLTv4
- [x] #4 1MogumftvJE
- [x] #7, #8 (đã xem); #9 bỏ qua (VPN, cùng chủ đề)
- [x] #10 ULqkG6b1Dc4
- [ ] Còn lại: #11-#15, #18-#29, #31-#36
- [ ] Còn lại (ưu tiên: #2, #30, #16, #5, #6, #17)

---

## TỔNG HỢP: VIP Studio còn thiếu gì so với G-Labs Studio

Đối chiếu với `README.md` hiện tại và mã nguồn (`server/`, `client/`). **Đính chính**: các mục "Thiếu" ghi rải rác ở trên viết trước khi đối chiếu README. VIP Studio **đã có** Story Machine, Voice Studio (TTS), Workflow node, Timeline, Slideshow theo phụ đề, cắt/chia/xuất khung hình, nâng độ phân giải (Real-ESRGAN/ffmpeg), tách prompt bằng dòng trống, nhập xlsx/csv, tiện ích Chrome cho Flow/Meta. Danh sách dưới đây là bản đúng.

Phạm vi: đã đọc 27/36 video (chưa đọc #5, #17, #26–#29, #31–#36: phần lớn là demo ngắn và extension). Mục nào ghi "chưa kiểm" là chưa soi kỹ trong mã.

### A. Nên làm (giá trị cao, công sức vừa)
1. **Khớp ảnh tham chiếu theo từ khoá tên file**: prompt có chữ `man` thì tự gắn `man.jpg` trong thư mục tham chiếu; nhiều file trùng thì popup chọn. Hiện README chỉ khớp theo số thứ tự (`1.png`, `scene-3.webp`) và `@nhân vật`.
2. **Ghép khung đầu/cuối theo thư mục**: thư mục A (đầu) + B (cuối), một đầu nhiều cuối, nhiều đầu một cuối, nối tiếp (N ảnh ra N−1 cặp, cảnh báo thiếu ảnh). Chế độ chain hiện nối bằng khung cuối video, chưa nhận danh sách ảnh làm mốc.
3. **Chế độ tham chiếu rõ ràng trên giao diện**: Mặc định / Một cho tất cả (ảnh dòng đầu làm tham chiếu chung) / Tuần tự. Kiểm xem `Generate.tsx` đã có chưa (chưa kiểm).
4. ~~Thanh số liệu trực tiếp~~ **Đã có** (kiểm lại sau): `QueueControls` hiện Đang chạy / Hàng đợi / Xong / Lỗi và trang Hàng đợi hiện trạng thái từng key. Chỉ thiếu số "key sẵn sàng" tổng hợp (nhỏ).
5. ~~Chạy lại có chọn lọc, lịch sử phiên~~ **Đã có** (kiểm lại sau): `JobTable` có "Chạy lại ({n})" cho job đã chọn, "Chạy lại mọi lỗi", bộ lọc trạng thái; trang Hàng đợi có chọn theo lô và khôi phục hàng đợi sau khi khởi động lại. Chỉ khác: "Dọn job đã xong" xoá lô khỏi danh sách nên không còn lịch sử lâu dài.
6. **Ước tính chi phí/credit trước khi chạy** theo model và độ phân giải (hiển thị số ảnh/video, thời lượng, cảnh báo 4K tốn hơn).
7. **Tiến độ Voice Studio**: chạy cả bảng tự động (người dùng G-Labs than TTS không tự sang dòng kế) và luôn xuất SRT kèm giọng. README nói đã có SRT; cần kiểm luồng tự chạy.

### B. Tuỳ chọn (làm sau nếu cần)
- **Prompt Hub**: thư viện prompt mẫu + master prompt theo thể loại kênh. Trợ lý viết prompt đã có loại prompt; Hub là kho mẫu có thể lưu/chia sẻ.
- **Xoá logo video**: G-Labs cắt/làm sạch góc chứa logo từng khung. Bản đơn giản dùng ffmpeg `delogo` (chọn vùng hình chữ nhật). Chưa có trong mã.
- **Khoá seed toàn cục** (mọi dòng dùng seed của dòng đầu): hiện chỉ có `[seed:42]` theo dòng.
- **Delay cố định giữa các luồng** (cấu hình giãn cách request): hiện có backoff khi lỗi, chưa có giãn cách chủ động (chưa kiểm).
- **Quy tắc đặt tên/thư mục lưu**: 3 kiểu (chung một thư mục / theo task / mỗi prompt một thư mục); mẫu đặt tên file khi xuất.
- **Thời lượng ngẫu nhiên trong khoảng** và cú pháp `{4s}` (chỉ nếu người dùng cần).
- **Voice**: nhân bản giọng (clone), hội thoại nhiều người nói, Speech-to-Text xuất SRT/TXT (README đã ghi "chưa làm" clone và nhiều người nói; STT chưa thấy).
- **Nhật ký request Webhook trong giao diện** và autostart server cùng app; endpoint huỷ lô (chưa kiểm xem đã có `stop`).
- **Mở rộng Workflow**: node Timeline/Slideshow/Story, rẽ nhánh/vòng lặp (README đã ghi chưa làm).

### C. Cố ý không làm
Lấy token reCAPTCHA, né phát hiện chống bot, xoay IP/VPN/proxy để né 403, mua/chia sẻ tài khoản Family, anti-detect. Người dùng tự cắm adapter riêng nếu muốn.

### D. Việc nền chưa xong (từ README và HANDOFF)
- Adapter Gemini/OpenAI/xAI **chưa chạy thử với key thật** (làm trước khi thêm tính năng mới).
- Real-ESRGAN thật chưa chạy; tiện ích Chrome chưa chạy trên Flow/Meta thật.
- Chưa commit các thay đổi hiện tại (ffmpeg 9: `-fps_mode`, `-/filter_complex`; bỏ qua test upscale trên Windows) vì máy chưa có git identity.

### Thứ tự đề xuất
1. Smoke test adapter Gemini với key thật (rủi ro lớn nhất).
2. A1 + A2 + A3 (cùng một cụm "ảnh tham chiếu": khớp tên file, thư mục A/B, chế độ tham chiếu), đúng thứ G-Labs được khen nhiều nhất.
3. (A4, A5 đã có sẵn; bỏ.) Làm A6 (ước tính credit) rồi chọn trong nhóm B.
4. A6, rồi chọn trong nhóm B theo nhu cầu.
