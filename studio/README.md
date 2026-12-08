# VIP Studio

Tạo ảnh và video AI hàng loạt trên máy của bạn: hàng đợi song song, nối cảnh, nhân vật nhất quán, công cụ video và Webhook API. Mỗi nhà cung cấp là một adapter cắm vào được.

**Hướng dẫn sử dụng có hình ảnh: [docs/huong-dan](docs/huong-dan/README.md).** Ký số bộ cài: [docs/huong-dan/ky-so.md](docs/huong-dan/ky-so.md). Dùng Muse qua Chrome: [docs/huong-dan/muse.md](docs/huong-dan/muse.md).

## Chạy

Cần Node.js 22+ và ffmpeg (cho nối cảnh, ghép video, công cụ video).

```bash
cd studio
npm install
npm run build      # build giao diện
npm start          # mở http://127.0.0.1:8787
```

Hoặc `npm run app`: build giao diện, chạy server và tự mở trình duyệt.

### App desktop (Windows, macOS, Linux)

Thư mục `desktop/` bọc studio thành app có cửa sổ riêng (Electron): app tự chạy server trên một cổng trống của máy, mở giao diện trong cửa sổ, tắt app là server dừng theo. Dữ liệu dùng chung thư mục với `npm start` (`~/VIP Studio` hoặc `STUDIO_DATA_DIR`). Vẫn cần ffmpeg trên máy (hoặc đặt `FFMPEG_PATH`).

```bash
cd studio && npm install          # lần đầu
cd desktop && npm install
npm start                         # chạy thử app
npm run dist                      # tạo bộ cài cho hệ điều hành đang dùng vào desktop/release
```

`npm run dist:win`, `dist:mac`, `dist:linux` chọn riêng từng hệ (bộ cài Windows cần Windows hoặc Wine, bản macOS phải tạo trên Mac). Cách dễ nhất: GitHub Actions › **Desktop installers** › **Run workflow** (`.github/workflows/desktop.yml`) tạo cả ba bộ cài trên máy Windows, Mac, Linux thật, tự ký số nếu repo có chứng chỉ trong secrets ([hướng dẫn](docs/huong-dan/ky-so.md)); tag `desktop-v*` thì gắn bộ cài vào Release. Bộ cài chỉ mang thư viện chạy của studio (không có Vite, TypeScript): bản Linux AppImage khoảng 140 MB. Biểu tượng ở `desktop/build/`.

### Giao diện

Cài đặt › Giao diện: tiếng Việt / English, nền sáng / tối / theo hệ thống (nút ◐ ở góc dưới thanh bên đổi nhanh). Bản English hiện mới dịch khung ứng dụng, Hàng đợi và Cài đặt.

Khi phát triển: `npm run dev` (server tự nạp lại, giao diện ở http://127.0.0.1:5173). Chạy test: `npm test`.

| Biến môi trường | Mặc định | Ý nghĩa |
|---|---|---|
| `STUDIO_DATA_DIR` | `~/VIP Studio` | Cài đặt, hàng đợi, nhân vật, tệp tải lên |
| `STUDIO_PORT` | `8787` | Cổng |
| `STUDIO_HOST` | `127.0.0.1` | Đặt `0.0.0.0` để máy khác gọi API (bắt buộc có API key) |
| `STUDIO_PLUGIN_DIR` | | Thư mục chứa adapter riêng |
| `FFMPEG_PATH`, `FFPROBE_PATH` | `ffmpeg`, `ffprobe` | Đường dẫn ffmpeg |
| `REALESRGAN_PATH` | `realesrgan-ncnn-vulkan` | Tệp chạy Real-ESRGAN (bản ncnn-vulkan, để thư mục `models` cạnh nó). Không bắt buộc: thiếu thì chỉ nâng độ phân giải bằng ffmpeg được |

Đầu ra mặc định: `<data>/output/<ngày>/<lô>/001_ten-prompt_xxxx.png` (đổi trong Cài đặt).

## Tính năng

- **Ba chế độ tạo**
  - *Từng prompt*: mỗi prompt là một job độc lập.
  - *Ảnh → Video*: tạo ảnh rồi dựng video từ chính ảnh đó. Viết `prompt ảnh || prompt video` nếu muốn tách hai prompt.
  - *Nối cảnh*: cảnh N bắt đầu từ khung hình cuối của cảnh N-1.
  - Tuỳ chọn tự ghép tất cả video thành một file.
- **Story Machine**: chủ đề, kịch bản hoặc file phụ đề `.srt` → LLM lên storyboard (mỗi cảnh: lời dẫn, prompt ảnh khung đầu, prompt video, số giây) → bạn sửa, đổi thứ tự, thêm/xoá cảnh → một lô: ảnh → video từng cảnh (hoặc nối cảnh, hoặc chỉ video) → ghép → chèn phụ đề. Phụ đề khớp **độ dài thật** của từng clip (model trả 8 giây dù bạn muốn 7 thì phụ đề vẫn đúng), kèm file `.srt`. Số giây mỗi cảnh tự làm tròn về thời lượng model nhận. Tuỳ chọn **lồng tiếng** (mỗi lời dẫn đọc bằng model giọng đọc, đặt ở đầu cảnh của nó, tiếng gốc của cảnh nhỏ lại) và **nhạc nền** (tự lặp, nhỏ dần ở cuối).
- **Workflow (canvas node)**: kéo thả các bước thành sơ đồ: Prompt, Prompt hàng loạt, Viết prompt (LLM), Ảnh tham chiếu, Ảnh hàng loạt, Video có sẵn → Tạo ảnh, Tạo video, Giọng đọc → Khung cuối, Ghép video, Nâng độ phân giải. Dây có kiểu (văn bản / ảnh / video / âm thanh), chỉ nối được đúng kiểu; thả dây ra chỗ trống hoặc chuột phải vào chấm thì menu chỉ gợi ý node hợp kiểu và tự nối. Node hàng loạt làm mọi node phía sau chạy lại cho từng mục. Cả sơ đồ thành **một lô** trong hàng đợi (phụ thuộc thật, chạy song song tối đa); node hiện tiến độ và ảnh/video ngay trên canvas. **Khoá kết quả** để lần chạy sau dùng lại ảnh/video đã ưng, không tạo lại. Lưu/mở `.json`, tự sắp xếp, toàn cảnh, có mẫu dựng sẵn.
- **Voice Studio**: văn bản → giọng đọc, mỗi dòng (hoặc mỗi câu) một đoạn, chạy trong hàng đợi với key và giới hạn của nhà cung cấp. Chọn giọng, tốc độ, cách đọc (tuỳ model). Ghép thành một mp3 với khoảng nghỉ tuỳ chọn, kèm `.srt` khớp độ dài thật của từng đoạn; đưa thẳng vào Timeline. Mở được `.txt` hoặc `.srt`. Model: Gemini 2.5 Flash/Pro TTS (30 giọng, đọc tiếng Việt), OpenAI gpt-4o-mini-tts, tts-1, tts-1-hd.
- **Trợ lý viết prompt**: viết ý tưởng ngắn (mỗi dòng một ý, hoặc một ý ra nhiều biến thể), kèm ảnh cho LLM xem nếu muốn; chọn loại prompt (chân dung, sản phẩm, điện ảnh, character sheet, cảnh hội thoại, MV, UGC…) và ngôn ngữ. Thẻ `[8s]`, `[9:16]` và `@nhân vật` được giữ nguyên. LLM chọn trong Cài đặt (Gemini, OpenAI, xAI hoặc adapter riêng có hàm `complete()`), dùng chung key và giới hạn với nhà cung cấp đó.
- **Thẻ trong dòng** ghi đè thiết lập chung: `[8s]` `[9:16]` `[x3]` `[seed:42]` `[1080p]` `[no: chữ, logo]`.
- **Nhập** `.txt` (mỗi dòng một prompt, `#` là ghi chú) `.csv` hoặc Excel `.xlsx` (trang tính đầu tiên; cột `prompt`, tuỳ chọn `aspect`, `duration`, `seed`, `count`).
- **Ảnh tham chiếu theo dòng**: đặt tên `1.png`, `02_b.jpg`, `scene-3.webp`… rồi kéo cả thư mục vào. Ảnh trùng nội dung chỉ lưu một lần.
- **Ảnh tham chiếu theo từ khoá**: thả một thư mục ảnh vào *Thư viện ảnh khớp theo từ khoá*; `man.jpg` tự gắn vào mọi dòng có chữ `man` hoặc `@man` (cả từ, không phân biệt hoa thường và dấu). Nhiều file cùng từ khoá (`man.jpg`, `man_2.jpg`) thì giao diện cho chọn file cho từng dòng, `@man_2` chọn thẳng đúng file. Tên chỉ là số (`1.png`, `scene-3.webp`) vẫn theo số dòng như trên. API: `refFiles`, `refChoices`.
- **Chế độ tham chiếu của ảnh**: *mặc định*; *một cho tất cả* (ảnh tạo ở dòng đầu thành tham chiếu cho mọi dòng sau); *tuần tự* (mỗi dòng nhận thêm ảnh vừa tạo ở dòng trước, chạy lần lượt). API: `refMode`: `default`, `first`, `sequential`.
- **Ảnh đầu/cuối theo thư mục** (Từng prompt → Video, model nhận khung cuối như Veo 3.1): *từng cặp* (đầu N + cuối N), *một đầu* nhiều cuối, *một cuối* nhiều đầu, *nối tiếp* (ảnh N là khung đầu dòng N và khung cuối dòng N-1; N dòng cần N+1 ảnh, thiếu thì báo). Xếp theo tên file. API: `frameSet` `{ "mode": "pairs|sharedStart|sharedEnd|cascade", "starts": [...], "ends": [...] }`, hoặc `firstFrames`/`lastFrames` theo số dòng. Cảnh báo trả trong `warnings`.
- **Nhân vật**: gõ `@tên` trong prompt, studio gắn ảnh tham chiếu và bản mô tả cố định (thêm giọng nói cho video).
- **Hàng đợi**: Chạy / Tạm dừng / Dừng, chạy lại, hủy, đưa job đã chọn **lên đầu / xuống cuối** (bộ lọc *Chờ* hiện đúng thứ tự sẽ chạy), xem nhật ký từng job, cập nhật trực tiếp qua SSE. Khởi động lại không mất việc.
- **Công cụ video (ffmpeg)**: ghép (tự căn kích thước, chèn tiếng im lặng; cắt bỏ vài giây đầu/cuối mỗi video, chuyển cảnh mờ qua đen hoặc hoà vào nhau), chia đoạn (theo độ dài, số phần, ngẫu nhiên, mốc thời gian, khoảng A-B), xuất khung hình (mỗi N giây, N khung rải đều, khi đổi cảnh), lấy khung cuối.
- **Nâng độ phân giải** ảnh và video 2×/3×/4×: Real-ESRGAN trên máy (model ảnh thật, anime, video anime; video xử lý từng khung, giữ tiếng) hoặc ffmpeg (lanczos + làm nét nhẹ, không AI).
- **Slideshow theo phụ đề**: ảnh (hoặc clip ngắn) + file `.srt` + lời đọc/nhạc tuỳ chọn → video. Ảnh thứ N hiện trong lúc dòng phụ đề thứ N chạy (khoảng lặng giữa hai dòng giữ ảnh trước); ít ảnh hơn số dòng thì mỗi ảnh trải đều trên nhiều dòng. Hiệu ứng zoom/lia (Ken Burns) hoặc xen kẽ, mờ dần giữa ảnh, 16:9 / 9:16 / 1:1 / 4:5, 720p hoặc 1080p, chèn phụ đề. Không có phụ đề thì mỗi ảnh hiện N giây.
- **Timeline**: thư viện (video, ảnh, nhạc, lời đọc, hoặc lấy kết quả từ một lô đã tạo), 3 track: video (cắt đầu/cuối, tách tại đầu phát, kéo thả đổi thứ tự, âm lượng), phụ đề (nạp `.srt`, sửa chữ và thời gian, kéo để dời), âm thanh (vị trí, bỏ qua đầu tệp, độ dài, âm lượng). Hai nút khớp tự động: phụ đề theo clip, hoặc clip theo phụ đề. Xem trước có phụ đề và nhạc, hoàn tác / làm lại, tự lưu trong trình duyệt, lưu/mở dự án `.json`. Xuất: cắt thẳng, mờ qua đen hoặc hoà vào nhau (crossfade), 4 tỷ lệ, 720p/1080p, trộn nhạc, in phụ đề, kèm `.srt`.
- **Webhook API** cho n8n, Make, Zapier, script, AI agent, có callback chủ động.

## Khác gì so với G-Labs Studio

| | G-Labs Studio | VIP Studio |
|---|---|---|
| Lịch trình | Hàng đợi phẳng, "workflow" là màn hình riêng | Mọi thứ là **một đồ thị phụ thuộc** trong cùng hàng đợi: ảnh → video → khung cuối → cảnh sau → ghép chạy song song tối đa, không đợi cả lô |
| Lỗi | Thử lại chung chung | Phân loại lỗi: `rate_limit` cho key nghỉ (theo Retry-After hoặc backoff tăng dần) và **không tính là một lần thử**, `transient` thử lại có jitter, `policy`/`invalid` dừng ngay, không tốn lượt |
| Nhiều key | Xoay vòng tài khoản | Chọn key ít tải nhất, giới hạn luồng trên mỗi key, key bị từ chối được tạm tắt; trạng thái từng key hiện trực tiếp |
| Lỗi dây chuyền | | Job cha lỗi thì job con báo lỗi ngay; bấm *Chạy lại* job cha thì cả chuỗi chạy lại |
| Webhook | Phải hỏi trạng thái liên tục | Thêm `callbackUrl` có chữ ký HMAC, gửi được cả pipeline (nối cảnh + ghép) trong một request |
| Model mới | Chờ bản cập nhật | Thêm model id ngay trong Cài đặt |
| Nhà cung cấp | Cố định | Adapter cắm vào (`server/providers/plugins/`) |
| Bảo mật cục bộ | | API chỉ mở trên 127.0.0.1, chống CSRF/DNS-rebinding, so sánh key an toàn thời gian, chặn path traversal |

## Nhà cung cấp

Có sẵn:
- **Gemini API**: Nano Banana / Pro, Gemini 3.1 Flash Image, viết prompt (Gemini Flash/Pro mới nhất), giọng đọc TTS. Từ 12/2026 key AI Studio không còn Veo và Imagen (Google trả "Model is not found"); key nào còn thì thêm id `veo-…`/`imagen-…` ở Cài đặt › gemini › model thêm. Video qua API: Gemini Omni (`gemini-omni-1.2-flash`, gọi qua Interactions API), clip 10 giây 1280x720 có tiếng, khoảng 40 giây/clip; chưa hỗ trợ khung đầu/cuối hay ảnh tham chiếu.
- **OpenAI Images API**: GPT Image.
- **xAI**: Grok image.
- **Thử nghiệm** (offline, không tốn phí).
- **Công cụ trên máy** (ffmpeg).
- **Google Flow** và **Meta AI** bằng tài khoản của bạn, qua tiện ích Chrome trong [`extension/`](extension/README.md): tiện ích nhập prompt vào tab bạn đã đăng nhập, bấm tạo và gửi kết quả về hàng đợi; gặp CAPTCHA hay báo giới hạn thì dừng chờ bạn.
  Trong app desktop có thể đăng nhập nhiều tài khoản (Cài đặt › Tài khoản), mỗi tài khoản một cửa sổ riêng; hàng đợi chạy mỗi tài khoản một việc cùng lúc.

Để thêm nguồn riêng, xem [`server/providers/plugins/README.md`](server/providers/plugins/README.md). Sao chép `_template.ts`, thực thi hàm `generate()`, khởi động lại là có trong giao diện, hàng đợi và API. Adapter trùng `id` với adapter có sẵn sẽ thay thế nó. Hàng đợi lo phần xoay vòng thông tin xác thực, giới hạn luồng, thử lại và lưu tệp.

## Webhook API

Mọi request gửi header `X-API-Key: <key>` (hoặc `Authorization: Bearer <key>`); key xem ở trang Cài đặt. Riêng `/api/v1/health` không cần key.

| Method | Đường dẫn | |
|---|---|---|
| `GET` | `/api/v1/health` | `{ "ok": true, "app": "vip-studio", "version", "api": "v1" }`. Không cần key |
| `POST` | `/api/v1/batches` | Gửi một lô (cùng định dạng với giao diện, xem bên dưới) |
| `GET` | `/api/v1/batches/:id` | `finished`, `counts`, các job kèm `outputUrls` |
| `GET` | `/api/v1/jobs/:id` | Một job |
| `POST` | `/api/v1/jobs/:id/cancel`, `/retry` | |
| `POST` | `/api/v1/uploads` | multipart `files`, hoặc JSON `{ "files": [{ "name", "data": "<base64>" }] }`, trả về `path` để dùng làm ảnh tham chiếu |
| `POST` | `/api/v1/slideshow` | `{ "inputs": [ảnh…], "audio", "srt", "effect": "mixed\|zoomIn\|zoomOut\|panLeft\|panRight\|none", "fade": 0.3, "aspectRatio": "9:16", "size": 1080, "burnSubtitles": true, "fontSize": 18, "secondsPerItem": 4 }` |
| `POST` | `/api/v1/timeline/render` | `{ "project": { "clips": [{ "src", "in", "out", "duration", "volume" }], "audio": [{ "src", "start", "in", "length", "volume" }], "subtitles": [{ "start", "end", "text" }], "transition": { "type": "none\|fade\|crossfade", "duration": 0.5 }, "aspectRatio": "16:9", "size": 1080, "fontSize": 18, "burnSubtitles": true } }`. Ảnh: `in` 0, `out` = số giây hiện. Phụ đề tính theo giờ tuyệt đối trên timeline. |
| `GET` | `/api/v1/probe?path=` | Độ dài, kích thước, có tiếng hay không của một tệp đã tải lên. |
| `POST` | `/api/v1/tools` | `{ "op": "concat|slice|frames|lastFrame|upscale", "inputs": [...], "everySeconds" }`. Với `upscale`: `"engine": "realesrgan|ffmpeg", "scale": 2|3|4, "model": "realesrgan-x4plus|realesrgan-x4plus-anime|realesr-animevideov3"`; mỗi tệp một job. Model `upscale` của provider `local` trong `/api/v1/models` có `engines`: thiếu `realesrgan` nghĩa là máy chưa cài Real-ESRGAN. Chia đoạn: `"slice": { "mode": "every|parts|random|timestamps|ranges", "everySeconds", "count", "minSeconds", "maxSeconds", "text": "0:03-0:08, 1:00-1:10", "seed" }`. Khung hình: `"frames": { "mode": "every|count|scene", "count", "threshold": 0.3 }`. Ghép: `"join": { "trimStart", "trimEnd", "transition": "none|fade|crossfade", "duration" }`. |
| `GET/POST` | `/api/v1/characters` | |
| `POST` | `/api/v1/prompts/write` | Trợ lý viết prompt, xem bên dưới |
| `POST` | `/api/v1/story/plan` | Story Machine: lên storyboard, xem bên dưới |
| `POST` | `/api/v1/story/render` | Story Machine: storyboard → một lô (cảnh, ghép, phụ đề). Thêm `"voice": { "provider", "model", "voice", "speed", "style", "videoVolume": 0.3 }` để lồng tiếng, `"music": { "path": "uploads/…mp3", "volume": 0.25 }` cho nhạc nền |
| `POST` | `/api/v1/workflow/run` | `{ "workflow": { "version": 1, "nodes": [{ "id", "type", "x", "y", "data" }], "edges": [{ "id", "from": { "node", "socket" }, "to": { "node", "socket" } }] }, "dryRun": false, "callbackUrl" }` → `{ batchId, statusUrl, kinds, items, jobs }` (mỗi job có `tag` = `nodeId#mục`). `dryRun: true` chỉ đếm job, không tạo gì. Lưu một sơ đồ từ trang Workflow (nút Lưu JSON) để xem đủ các loại node và `data` |
| `POST` | `/api/v1/voice` | `{ "provider": "gemini", "model": "gemini-2.5-flash-preview-tts", "text": "…" (hoặc "lines": […]), "split": "line\|sentence", "voice": "Kore", "speed", "style", "join": true, "gap": 0.3 }` → một job đọc mỗi đoạn + một job ghép (mp3 + `.srt`). Giọng có sẵn: `voices` của model trong `/api/v1/models` |
| `POST` | `/api/v1/queue/run|pause|stop` | |
| `GET` | `/api/v1/models` | Nhà cung cấp và năng lực từng model, xem bên dưới |
| `POST` | `/api/v1/jobs/move` | `{ "ids": [...], "to": "top" \| "bottom" }`: job đang chờ chạy trước / sau mọi job khác, giữ thứ tự trong `ids` |
| `GET` | `/api/v1/files/<path>` | Tải tệp kết quả |

```json
{
  "prompts": ["@Luna bước ra khỏi tàu [8s]", "@Luna nhìn lên bầu trời"],
  "mode": "chain",
  "concat": true,
  "video": { "provider": "flow-web", "model": "flow-video" },
  "refs": ["uploads/ab12cd34.png"],
  "rowRefs": { "1": ["uploads/ef56.png"] },
  "callbackUrl": "https://n8n.example.com/webhook/studio"
}
```

### Năng lực model (`GET /api/v1/models`)

Mỗi nhà cung cấp: `id`, `label`, `available` (kèm `reason`: `disabled` hoặc `no_credentials` khi không chạy được), `credentialCount`, `concurrency`, `models`. Mỗi model:

| Trường | Ý nghĩa |
|---|---|
| `kind` | `image` hoặc `video` |
| `modes` | Ảnh: `text`, `refs`. Video: `text`, `firstFrame`, `firstLastFrame`, `refs` |
| `maxRefs` | Số ảnh tham chiếu tối đa (`0` = không nhận). Thừa thì studio dùng các ảnh đầu và ghi vào nhật ký job |
| `referenceBinding` | `position`: ảnh gửi theo thứ tự. `@tên` nhân vật thêm ảnh và mô tả của nhân vật vào prompt |
| `aspectRatios`, `durations`, `resolutions`, `imageSizes` | Giá trị nhận được (thiếu = để nhà cung cấp tự quyết) |

### Trợ lý viết prompt (`POST /api/v1/prompts/write`)

```json
{ "ideas": "@Luna mở cửa tàu, gió cát thổi vào [8s]\nhai người cãi nhau trong bếp", "target": "video", "category": "cinematic_narrative", "lang": "en" }
```

| Trường | |
|---|---|
| `ideas` | Chuỗi (mỗi dòng một ý, `#` là ghi chú) hoặc mảng |
| `mode` | `each` (mặc định, mỗi ý một prompt) hoặc `variants` (`count` biến thể từ một ý, tối đa 20) |
| `target` | `image` (mặc định) hoặc `video` |
| `category` | Xem `GET /api/meta` → `llm.categories`; ví dụ `character_sheet`, `product_commercial`, `dialogue_scene` |
| `lang` | `en` (mặc định; lời thoại và chữ trong ảnh giữ ngôn ngữ gốc) hoặc `same` |
| `refs` | Ảnh cho LLM xem (đường dẫn từ `/uploads`) |
| `provider`, `model` | Tuỳ chọn; mặc định theo Cài đặt |

Trả `{ "prompts": [...], "warnings": [...], "provider", "model" }`; đưa thẳng `prompts` vào `POST /api/v1/batches`. Một dòng bị từ chối chỉ thành cảnh báo; thiếu key là `400`, mọi key đang nghỉ là `429 rate_limited`.

### Story Machine

`POST /api/v1/story/plan`:

```json
{ "source": "topic", "text": "Một chú robot lạc trong thành phố mưa", "scenes": 6, "seconds": 8, "category": "cinematic_narrative", "style": "hoạt hình 3D, tông ấm", "narration": "same", "aspectRatio": "16:9" }
```

`source`: `topic` (viết `scenes` cảnh), `script` (chia kịch bản thành cảnh, giữ nguyên lời; `scenes` là giới hạn trên) hoặc `srt` (mỗi dòng phụ đề một cảnh, số giây lấy từ mốc thời gian). `narration`: `same` hoặc tên ngôn ngữ (`Vietnamese`, `English`…). Có thể thêm `refs`, `provider`, `model`. Trả `{ "title", "scenes": [{ "text", "image", "video", "seconds" }], "warnings", "provider", "model" }`.

`POST /api/v1/story/render`: gửi lại `title`, `scenes` (đã sửa hay chưa) cùng:

| Trường | |
|---|---|
| `mode` | `imageToVideo` (mặc định), `chain`, `video` |
| `image`, `video` | Như `/batches` (`image` bắt buộc với `imageToVideo`) |
| `subtitles` | `{ "enabled": true, "fontSize": 18 }` (mặc định bật khi có lời dẫn) |
| `refs`, `label`, `callbackUrl` | Như `/batches` |

Trả như `/batches`. Video cuối là job `subtitles` (2 tệp: `.mp4` và `.srt`), hoặc job `concat` nếu tắt phụ đề.

### Mã lỗi

Mọi lỗi HTTP trả `{ "error": "<thông báo>", "code": "<mã>" }`:

| `code` | HTTP | Khi nào |
|---|---|---|
| `invalid_request` | 400 | Body sai, model không có, tệp tham chiếu không thấy |
| `unauthorized` | 401 | Thiếu hoặc sai API key |
| `forbidden` | 403 | Host lạ, thiếu header giao diện |
| `not_found` | 404 | Không có lô, job hoặc endpoint |
| `payload_too_large` | 413 | Tệp tải lên quá 500 MB |
| `rate_limited` | 429 | Trợ lý viết prompt: mọi key đang bận hoặc đang nghỉ |
| `internal` | 500 | Lỗi máy chủ (chi tiết chỉ ghi ở log) |
| `upstream_error` | 502 | Trợ lý viết prompt: nhà cung cấp LLM lỗi |

Job lỗi có `errorKind`: `rate_limit` (key bị giới hạn, đã tự thử lại hết lượt), `auth`, `policy` (nội dung bị từ chối, không thử lại), `invalid`, `transient`, `canceled`, `dependency` (job cha lỗi; chạy lại job cha là đủ).

### Dành cho AI agent

1. `GET /api/v1/health`. Không kết nối được thì nhờ người dùng mở VIP Studio.
2. `GET /api/v1/models`, chỉ chọn model có `available: true` và tôn trọng `modes`, `maxRefs`, `aspectRatios`, `durations`. Đừng đoán giới hạn.
3. Gửi **một** `POST /api/v1/batches` cho cả kịch bản (nối cảnh, ghép trong cùng lô) kèm `callbackUrl`, hoặc hỏi `GET /api/v1/batches/:id` mỗi 5 giây tới khi `finished`.
4. Job `failed`: đọc `errorKind`. `policy` thì sửa prompt; `rate_limit` hoặc `auth` thì báo người dùng, đừng gửi lại liên tục; còn lại `POST /api/v1/jobs/:id/retry`. Không tạo lại job đã `done`.
5. Viết body JSON ra tệp UTF-8 rồi gửi (`curl --data-binary @body.json`) để tiếng Việt và dấu nháy không bị hỏng.
6. Mỗi lần tạo tốn hạn mức tài khoản của người dùng: chỉ tạo khi được yêu cầu.

Callback gửi `{"event":"job.finished","job":{…}}` cho từng job và `{"event":"batch.finished","batchId","jobs":[…]}` khi cả lô xong. Header `X-Studio-Signature: sha256=<HMAC-SHA256(body, apiKey)>`.

## Chưa làm

- Nâng độ phân giải: chưa có các model ngoài Real-ESRGAN (UltraSharp, Remacri…) và chưa có khung so sánh trước/sau; phần Real-ESRGAN đã kiểm bằng chương trình giả lập cùng dòng lệnh, **chưa chạy với bản Real-ESRGAN thật**.
- Voice Studio: chưa có nhân bản giọng, chưa có nhiều người nói trong một đoạn; các model giọng đọc **chưa chạy với key thật**. Timeline chưa có nhiều track video chồng nhau, chữ/logo đè hình, xuất sang CapCut.
- Workflow: chưa có node Timeline/Slideshow/Story, chưa có điều kiện rẽ nhánh hay vòng lặp, chưa xem nhật ký theo node (xem ở Hàng đợi).
- App desktop: chưa tự cập nhật, chưa kèm ffmpeg trong bộ cài; ký số cần chứng chỉ của bạn (đã có sẵn đường ký trên GitHub Actions).
- Tiếng Anh: mới dịch khung ứng dụng, Hàng đợi, Cài đặt; các trang khác và thông báo lỗi từ server vẫn là tiếng Việt.
- Tiện ích Chrome cho Google Flow / Meta AI: đã kiểm đầu-cuối trên một trang giả lập (nhập prompt, nhận ảnh, dừng khi gặp CAPTCHA, báo lỗi khi bị từ chối) nhưng **chưa chạy trên trang Flow/Meta thật** (đăng nhập nhiều tài khoản trong app desktop cũng mới kiểm trên trang giả lập: 2 tài khoản chạy song song); nếu tiện ích không tìm đúng ô/nút, dùng "Dạy vị trí". Chưa hỗ trợ chọn model/tỉ lệ từ VIP Studio (dùng thiết lập đang chọn trên trang).
- Các adapter Gemini/OpenAI/xAI viết theo SDK và tài liệu chính thức nhưng **chưa chạy thử với key thật**; luồng đầu-cuối đã kiểm bằng provider thử nghiệm.
