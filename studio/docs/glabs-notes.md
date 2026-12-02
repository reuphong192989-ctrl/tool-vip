# Ghi chú về G-Labs Studio và so sánh với VIP Studio

Cập nhật: 02/12/2026.

## Tình trạng

| Nguồn | Tình trạng |
|---|---|
| Playlist "Hướng Dẫn G-Labs Studio" (36 video, danh sách ở `HANDOFF.md`) | **Chưa xem video nào.** Máy cloud bị YouTube chặn. Phiên 02/12 chưa có máy người dùng gắn qua Remote Control nên chưa mở được Chrome thật. |
| Tài liệu công khai `github.com/duckmartians/G-Labs-Studio` (README.vi, `WORKFLOW_JSON_SPEC.md`, `WEBHOOK_INTEGRATION.vi.md`, ảnh chụp bản v4.0.5) | Đã đọc. Toàn bộ mục "Theo tài liệu" bên dưới lấy từ đây. |

Những tính năng chỉ biết qua tiêu đề video (Story Machine, Scene Builder, Voice Studio, Flow Music) **không có trong README công khai**, nên phần mô tả của chúng chỉ là phỏng đoán cho tới khi xem video.

Không ghi lại cách extension Auth Helper lấy token reCAPTCHA hay cookie. Phần đó nằm ngoài phạm vi dự án.

---

## Theo tài liệu: các trang của G-Labs Studio v4.0.x

Thanh bên trái (ảnh chụp v4.0.5): Flow Ảnh, Flow Video, Google Vids, Google Pics, Nhân Vật · GPT Image, Meta Muse, Meta Vibes, Grok Imagen · Workflow, Webhook API, Nâng Cấp Ảnh, Công Cụ Video · Log Chi Tiết, Cài Đặt, Khoá Học. Góc dưới có huy hiệu gói (BASIC/PLUS/MAX) và số phiên bản.

### Luồng chung của các trang tạo
- Dán danh sách prompt (mỗi dòng một prompt) hoặc nhập `.txt` / **Excel**. Mỗi prompt thành một dòng trong bảng.
- Ảnh tham chiếu theo dòng: kéo cả thư mục vào, ảnh tự khớp theo tên tệp.
- **Thêm trước, chạy sau**: dòng vào hàng đợi; Run / Pause / Stop tách riêng. Trình quản lý hàng đợi cho **sắp xếp lại** dòng.
- Đặt **số luồng** và **độ trễ giữa các dòng** ngay trên trang.
- Kết quả được kiểm tra rồi tự lưu; phiên được khôi phục khi mở lại; dòng lỗi được thử lại.
- Mỗi trang có thư mục đầu ra riêng (`output/<trang>/<lần chạy>`), đổi được ở từng trang.
- Mỗi nền tảng có danh sách tài khoản riêng trong Cài đặt, có nút "Làm mới tất cả" và hiển thị "Đang hoạt động: N tài khoản" trên trang.

### Theo từng trang
- **Flow Ảnh**: Nano Banana Pro / 2 / 2 Lite; tỷ lệ; độ phân giải 1K/2K/4K (2K/4K qua bộ nâng cấp của mô hình); `@tên` nhân vật.
- **Flow Video**: ba tab: *Văn bản / Khung hình → Video* (khung đầu/cuối), *Thành phần → Video* (ảnh/video tham chiếu), *Nối cảnh*. Veo 3.1 Fast/Lite/Quality, Omni Flash; nâng cấp 720p/1080p/4K; seed. Có nút **?** giải thích "khung hình" khác "thành phần" thế nào.
- **Google Vids**: văn bản / ảnh mở đầu / tối đa 3 ảnh thành phần → video 3-10 giây, 720p/1080p, thẻ `[4s]` theo dòng; nâng cấp lên 1080p ngay trong bảng; hạn mức tính theo giây video.
- **Google Pics**: văn bản → ảnh, ảnh → ảnh với tối đa 14 tham chiếu; mỗi lượt trả 3-9 ảnh, tuỳ chọn **"Giữ tối đa N ảnh / lượt"**; 10 tỷ lệ.
- **GPT Image 2**: tối đa 5 tham chiếu; 10 tỷ lệ kèm tuỳ chọn "tùy chỉnh" (ghi tỷ lệ trong prompt); chất lượng, chế độ prompt, mức suy luận, tìm kiếm web.
- **Meta Vibes / Meta Muse / Grok / Dreamina**: T2I, I2I, T2V, I2V. Grok I2V có hai chế độ: khung đầu, hoặc tối đa 14 ảnh thành phần.
- **Nhân vật**: một ảnh, một giọng (preset của Flow kèm mô tả cách nói), ghi chú diện mạo/tính cách; gọi bằng `@tên`. Giọng chỉ áp dụng cho video Flow.
- **Workflow**: canvas node. Chuột phải vào socket thì menu **chỉ gợi ý node phù hợp kiểu dữ liệu** và tự nối dây. Thanh công cụ: Lưu Flow / Mở Flow (JSON), Tự sắp xếp, Toàn cảnh, Thư viện, **Khoá kết quả**, Xoá tất cả, Cache, Dừng, Chạy Flow. Bên phải có panel **Thư viện** (ảnh/video đã tạo, có nhãn loại, xem nhanh). Bên dưới là Nhật ký và thư mục lưu.
  - Node: `prompt`, `batch_prompt` (lặp cả nhánh sau cho từng dòng), `prompt_writer` (LLM viết prompt từ ý tưởng và tối đa 10 ảnh), `reference`, `batch_loader` (lặp theo từng ảnh trong thư mục), `frame_extract` (khung cuối), `render` (ghép 2 video, cắt đầu/cuối, chọn chuyển cảnh), các node tạo theo nền tảng.
  - `prompt_writer` có `target` (image/video), **`category`** (ảnh: portrait, product, cinematic, anime, 3D, infographic, logo, kiến trúc, đồ ăn, thời trang, **character_sheet**, thiên nhiên; video: cinematic, documentary, product, dialogue, action, timelapse, MV, animation, UGC/vlog, ASMR, horror) và `lang` (en/same). Nguồn LLM lấy từ Cài đặt › LLM Assistant: Claude CLI, Antigravity CLI, Codex CLI, 9Router, hoặc API key.
- **Công cụ Video**: năm tab.
  - *Tự động ghép video*: timeline 3 track (Video, Phụ đề SRT, Âm thanh), thanh công cụ có **Tự động điều chỉnh**, Xoá / Xoá hết, **Xuất Video**, **Xuất CapCut**, Hoàn tác / Làm lại (Ctrl+Z), thanh zoom; dưới timeline là Kho video, các mục gập "Chất lượng xuất", "Thiết lập âm thanh", "Video overlay", "Thiết lập phụ đề", và khung xem trước có play/stop/âm lượng. Thanh trạng thái hiện số clip và tổng thời lượng.
  - *Tự động tạo slide video*: cùng bố cục, track đầu là Ảnh/Video; mỗi ảnh khớp một dòng SRT; thêm "Chế độ xuất" và "Hiệu ứng chuyển động".
  - *Chia video*: theo số phần, thời lượng cố định, ngẫu nhiên, danh sách mốc, danh sách khoảng A-B; một tệp hoặc cả lô; dùng GPU nếu có.
  - *Xuất khung hình*: theo tổng số ảnh, khoảng thời gian, số khung hoặc **theo chuyển động**; một tệp hoặc cả thư mục.
  - *Xoá logo video*: xoá dấu ✦ trên video Google Vids, xem trước/sau.
- **Nâng Cấp Ảnh**: chạy trên máy, nhiều mô hình (Real-ESRGAN, UltraSharp, Remacri…), 2x-8x, tiến độ từng dòng, so sánh trước/sau.
- **Webhook API** (gói MAX), cổng mặc định 8765:
  - Endpoint theo nền tảng: `/api/image|video|grok|meta|openai|upscale/generate` → `task_id`, rồi hỏi `/api/status/<id>` mỗi 3-5 giây. Không có callback.
  - `GET /api/health` không cần key.
  - `GET /api/models` trả **năng lực từng model trên máy này**: số tham chiếu tối đa, `reference_binding` (`tag` hay `position`), `modes`, tỷ lệ, độ phân giải, thời lượng, `requires` (gói cần có).
  - Tham chiếu dạng `{"path": "..."}` khi cùng máy; `@tên` theo tên tham chiếu; `use_characters: true` để dùng thư viện nhân vật.
  - `/api/preupload`: tải tham chiếu lên nền tảng trước, lần sau dùng lại bản đã tải.
  - Bảng `error_code` đầy đủ; tên nhân vật trùng trả 409.
  - Tài liệu có mục **"Dành cho AI agent"**: kiểm tra health, đọc models, viết body ra file UTF-8, viết script dùng lại, không tạo lại thứ đã có, không thử lại liên tục khi gặp 429.

---

## Ghi chú theo video

Chưa xem video nào. Khi xem, mỗi video ghi theo mẫu này (thứ tự ưu tiên: 3, 2, 30, 16, 5, 6, 17):

```
### #<số> <tiêu đề> (<ID>, <thời lượng>)
- Tính năng:
- Luồng UX (bước bấm, màn hình, mặc định):
- Chi tiết đáng chú ý (mốc thời gian mm:ss):
- Ảnh chụp: docs/glabs-shots/<ID>_<mm-ss>.png
- Áp dụng cho VIP Studio:
```

---

## So với VIP Studio: còn thiếu hoặc nên cải tiến

VIP Studio đã có: hàng đợi dạng đồ thị phụ thuộc, ba chế độ (từng prompt, ảnh → video, nối cảnh) kèm ghép, thẻ trong dòng, `.txt`/`.csv`, tham chiếu theo dòng, `@nhân vật` (ảnh, mô tả, giọng), kho key có cooldown, công cụ ffmpeg (ghép, chia theo độ dài, khung hình theo chu kỳ, khung cuối), Webhook `/api/v1` có callback ký HMAC.

| # | Hạng mục | G-Labs có (nguồn) | VIP Studio hiện tại | Công sức |
|---|---|---|---|---|
| A | **Trợ lý LLM viết prompt** (ý tưởng + ảnh → prompt, theo `category`, `lang`) | Có (tài liệu, node `prompt_writer`) | Chưa có | Nhỏ-vừa: thêm loại adapter `llm` (Gemini/OpenAI/Claude), dùng chung kho key |
| B | **Story Machine**: chủ đề / kịch bản / SRT / storyboard → danh sách cảnh → ảnh/video → ghép, phụ đề | Có (chỉ biết qua tiêu đề video #30) | Có sẵn phần chạy (chain + concat), thiếu bước kịch bản → cảnh | Vừa, dựa trên A và D |
| C | **Scene Builder**: dựng từng cảnh của phim AI | Có (tiêu đề video #16) | Chưa rõ, cần xem video | Chưa ước được |
| D | **Timeline chỉnh video**: track video, SRT, âm thanh; tự điều chỉnh; xuất MP4 và CapCut; hoàn tác | Có (tài liệu, ảnh chụp) | Chỉ ghép thẳng | Lớn (giao diện) + vừa (render ffmpeg) |
| E | **Slideshow theo SRT**: mỗi ảnh khớp một dòng phụ đề, Ken Burns, overlay, kiểu phụ đề | Có (tài liệu, ảnh chụp) | Chưa có | Vừa; dùng chung bộ render với D |
| F | **Voice Studio**: TTS, hội thoại nhiều giọng, clone giọng, bóc tách văn bản; Flow Music | Có (tiêu đề video #5, #10, #13, #29) | Nhân vật chỉ có mô tả giọng | Vừa: loại adapter `tts`; clone giọng để người dùng tự cắm plugin |
| G | **Nâng cấp ảnh trên máy** (Real-ESRGAN và các mô hình khác, 2-8x, so sánh trước/sau) | Có (tài liệu) | Chưa có | Nhỏ-vừa: gọi binary `realesrgan-ncnn-vulkan` như một provider `local` |
| H | **Canvas workflow** trực quan, lưu/nạp JSON, gợi ý node theo kiểu, Khoá kết quả, panel Thư viện | Có (tài liệu) | Đồ thị chỉ có bên trong hàng đợi, chưa có giao diện | Lớn |
| I | **Công cụ video nâng cao**: chia theo số phần / ngẫu nhiên / mốc / khoảng A-B; khung hình theo số lượng / chuyển động; ghép có cắt đầu/cuối và chuyển cảnh | Có (tài liệu) | Chỉ chia theo độ dài, khung theo chu kỳ, ghép thẳng | Nhỏ |
| J | **Webhook cho AI agent**: `/api/v1/health` không cần key, `/models` trả năng lực (số tham chiếu tối đa, kiểu gắn, modes, tỷ lệ, thời lượng), `error_code` thống nhất, mục hướng dẫn agent, preupload | Có (tài liệu) | `/models` chỉ có danh sách; callback HMAC tốt hơn G-Labs | Nhỏ |
| K | **Tiện dụng hàng đợi**: sắp xếp lại dòng, độ trễ giữa các dòng, "giữ tối đa N ảnh/lượt", thư mục đầu ra theo trang, nhập `.xlsx` | Có (tài liệu) | Thiếu các mục này | Nhỏ |
| L | Giao diện sáng/tối, đa ngôn ngữ, đóng gói desktop | Có | Chưa | Vừa |
| — | Tự xoá logo Gemini ✦ trên ảnh/video | Có | **Không đề xuất làm**: đây là dấu hiệu nội dung AI của nhà cung cấp; gỡ nó có thể vi phạm điều khoản và làm người xem hiểu sai nguồn gốc | — |

## Tiến độ

- **J + K: xong (02/12/2026).** `/api/v1/health`, `/api/v1/models` có năng lực model, mã lỗi `code` thống nhất, `errorKind: dependency`, mục hướng dẫn AI agent trong README, đưa job lên đầu / xuống cuối (UI và `/api/v1/jobs/move`), nhập `.xlsx`. "Độ trễ giữa các dòng" đã có từ trước (Cài đặt › Giãn cách, theo từng nhà cung cấp). Chưa làm preupload vì VIP Studio gửi ảnh thẳng qua API của nhà cung cấp, không có bước tải lên riêng.

- **A. Trợ lý LLM: xong (02/12/2026).** Panel trên trang Tạo hàng loạt, `POST /api/v1/prompts/write`, chọn LLM trong Cài đặt. 13 loại prompt ảnh, 12 loại prompt video (có `character_sheet`, `dialogue_scene`), giữ thẻ trong dòng và `@nhân vật` (tự chèn lại nếu LLM làm rơi), gửi kèm mô tả nhân vật cho LLM, một dòng lỗi không làm hỏng cả lô. Adapter: Gemini, OpenAI, xAI (Chat Completions), mock. **Chưa chạy thử với key thật.**

- **B. Story Machine bản đầu: xong (02/12/2026).** Trang riêng và `POST /api/v1/story/plan|render`. Nguồn: chủ đề, kịch bản (giữ nguyên lời), `.srt` (20 dòng mỗi lần gọi LLM, kèm 3 dòng trước làm ngữ cảnh). Storyboard sửa được; dựng bằng ảnh → video, nối cảnh hoặc chỉ video; ghép; chèn phụ đề theo độ dài thật của clip, xuất kèm `.srt`. Chưa có: nhạc nền, lồng tiếng (chờ Voice Studio), khớp thời lượng clip với lời đọc.

- **E. Slideshow theo SRT: xong (02/12/2026).** Tab trong Công cụ video và `POST /api/v1/slideshow`; ảnh hoặc clip, lời đọc/nhạc, 5 kiểu chuyển động + xen kẽ, mờ dần, 4 tỷ lệ, 720p/1080p, chèn phụ đề và xuất kèm `.srt`. Upload nhận thêm `.mp3 .wav .m4a .aac .ogg`. Chưa có: overlay (logo, khung), chọn font và màu phụ đề.
- **G. Nâng độ phân giải: xong (02/12/2026).** Tab trong Công cụ video, `POST /api/v1/tools` với `op: upscale`. Real-ESRGAN (`realesrgan-ncnn-vulkan`, đặt `REALESRGAN_PATH`) cho ảnh và video (tách khung, nâng, ghép lại, giữ tiếng), 2×/3×/4×, 3 model; dự phòng ffmpeg. Chưa có: UltraSharp/Remacri, so sánh trước/sau, tiến độ theo khung. Chưa chạy với bản Real-ESRGAN thật (đã kiểm bằng chương trình giả lập cùng dòng lệnh).
- **F. Voice Studio: xong (02/12/2026).** Trang Voice Studio và `POST /api/v1/voice`: kiểu model `audio` mới, adapter Gemini TTS (PCM → WAV, 30 giọng, cách đọc) và OpenAI (`/audio/speech`, tốc độ, `instructions`), mock. Mỗi dòng/câu một job trong hàng đợi, ghép mp3 + `.srt` theo độ dài thật, đưa vào Timeline. Story Machine có lồng tiếng theo cảnh và nhạc nền (`storyMix`). Chưa có: nhân bản giọng, nhiều người nói, ElevenLabs (có thể viết adapter plugin). Chưa chạy với key thật.
- **I. Công cụ video nâng cao: xong (02/12/2026).** Chia đoạn theo độ dài / số phần / ngẫu nhiên (có seed) / mốc / khoảng A-B; khung hình mỗi N giây / theo số lượng / khi đổi cảnh; ghép có cắt đầu-cuối và chuyển cảnh (dùng chung bộ dựng của Timeline). Cùng `POST /api/v1/tools`.
- **D. Timeline: xong (02/12/2026).** Trang Timeline và `POST /api/v1/timeline/render`, `GET /api/v1/probe`. Một track video (clip cắt đầu/cuối, ảnh tĩnh, tách, kéo thả, âm lượng), track phụ đề, nhiều đoạn âm thanh; khớp phụ đề ↔ clip hai chiều; xem trước, hoàn tác, lưu/mở `.json`, lấy clip từ một lô đã tạo; xuất cắt thẳng / mờ qua đen / crossfade. Chưa có: nhiều track video chồng, chữ và logo đè hình, xuất dự án CapCut, crossfade trong bản xem trước.
- **H. Canvas workflow: xong (02/12/2026).** Trang Workflow và `POST /api/v1/workflow/run` (có `dryRun`). 13 loại node (nguồn / tạo / xử lý), dây có kiểu, kiểm tra vòng và sai kiểu, thả dây ra chỗ trống hoặc chuột phải vào socket thì chỉ gợi ý node hợp kiểu và tự nối; batch chạy lại các node phía sau theo từng mục; cả sơ đồ là một lô có phụ thuộc trong hàng đợi; tiến độ và ảnh/video trên từng node; Khoá kết quả; Lưu/Mở JSON, Tự sắp xếp, Toàn cảnh, Dừng, mẫu dựng sẵn. Chưa có: Cache riêng (Khoá kết quả thay thế), panel Thư viện ảnh/video đã tạo (chỉ có thư viện node), node Timeline/Slideshow, nhật ký theo node.
- **L. Giao diện và đóng gói: xong phần chính (02/12/2026).** Nền sáng / tối / theo hệ thống; chọn tiếng Việt / English (`client/i18n.ts`, mới dịch khung, Hàng đợi, Cài đặt); `npm run app` tự mở trình duyệt; app desktop Electron trong `desktop/` (server con trên cổng trống, tắt theo cửa sổ kể cả khi app bị tắt ngang, electron-builder cho NSIS / DMG / AppImage). Đã chạy app và bản đóng gói Linux trên màn hình ảo. Chưa có: dịch các trang còn lại, biểu tượng, ký số, tự cập nhật, kèm ffmpeg.

## Đề xuất thứ tự làm

1. **J + K** (nhỏ, sửa nhanh): health, models có năng lực, mã lỗi, sắp xếp lại, độ trễ, `.xlsx`. Agent và n8n dùng ổn ngay.
2. **A. Trợ lý LLM**: nền cho B, C và cho nhân vật kiểu character sheet.
3. **B. Story Machine bản đầu**: kịch bản → cảnh (qua A) → chain → ghép, xuất kèm SRT.
4. **E rồi D**: bộ render ffmpeg chung (phụ đề, nhạc nền, Ken Burns); slideshow trước, timeline sau.
5. **G. Upscaler** (có thể làm xen kẽ vì độc lập).
6. **F. Voice Studio**: interface `tts` và một adapter (Gemini TTS hoặc OpenAI TTS).
7. **I** rồi **H** (canvas workflow), cuối cùng **L**.

C (Scene Builder) xếp lại sau khi xem video #16 và #30.
