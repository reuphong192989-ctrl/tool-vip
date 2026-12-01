# VIP Studio

Tạo ảnh và video AI hàng loạt trên máy của bạn: hàng đợi song song, nối cảnh, nhân vật nhất quán, công cụ video và Webhook API. Mỗi nhà cung cấp là một adapter cắm vào được.

## Chạy

Cần Node.js 22+ và ffmpeg (cho nối cảnh, ghép video, công cụ video).

```bash
cd studio
npm install
npm run build      # build giao diện
npm start          # mở http://127.0.0.1:8787
```

Khi phát triển: `npm run dev` (server tự nạp lại, giao diện ở http://127.0.0.1:5173). Chạy test: `npm test`.

| Biến môi trường | Mặc định | Ý nghĩa |
|---|---|---|
| `STUDIO_DATA_DIR` | `~/VIP Studio` | Cài đặt, hàng đợi, nhân vật, tệp tải lên |
| `STUDIO_PORT` | `8787` | Cổng |
| `STUDIO_HOST` | `127.0.0.1` | Đặt `0.0.0.0` để máy khác gọi API (bắt buộc có API key) |
| `STUDIO_PLUGIN_DIR` | | Thư mục chứa adapter riêng |
| `FFMPEG_PATH`, `FFPROBE_PATH` | `ffmpeg`, `ffprobe` | Đường dẫn ffmpeg |

Đầu ra mặc định: `<data>/output/<ngày>/<lô>/001_ten-prompt_xxxx.png` (đổi trong Cài đặt).

## Tính năng

- **Ba chế độ tạo**
  - *Từng prompt*: mỗi prompt là một job độc lập.
  - *Ảnh → Video*: tạo ảnh rồi dựng video từ chính ảnh đó. Viết `prompt ảnh || prompt video` nếu muốn tách hai prompt.
  - *Nối cảnh*: cảnh N bắt đầu từ khung hình cuối của cảnh N-1.
  - Tuỳ chọn tự ghép tất cả video thành một file.
- **Thẻ trong dòng** ghi đè thiết lập chung: `[8s]` `[9:16]` `[x3]` `[seed:42]` `[1080p]` `[no: chữ, logo]`.
- **Nhập** `.txt` (mỗi dòng một prompt, `#` là ghi chú) hoặc `.csv` (cột `prompt`, tuỳ chọn `aspect`, `duration`, `seed`, `count`).
- **Ảnh tham chiếu theo dòng**: đặt tên `1.png`, `02_b.jpg`, `scene-3.webp`… rồi kéo cả thư mục vào. Ảnh trùng nội dung chỉ lưu một lần.
- **Nhân vật**: gõ `@tên` trong prompt, studio gắn ảnh tham chiếu và bản mô tả cố định (thêm giọng nói cho video).
- **Hàng đợi**: Chạy / Tạm dừng / Dừng, chạy lại, hủy, xem nhật ký từng job, cập nhật trực tiếp qua SSE. Khởi động lại không mất việc.
- **Công cụ video (ffmpeg)**: ghép (tự căn kích thước, chèn tiếng im lặng), chia đoạn, xuất khung hình, lấy khung cuối.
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
- **Gemini API**: Nano Banana / Pro, Imagen 4, Veo 3 / 3.1.
- **OpenAI Images API**: GPT Image.
- **xAI**: Grok image.
- **Thử nghiệm** (offline, không tốn phí).
- **Công cụ trên máy** (ffmpeg).

Để thêm nguồn riêng, xem [`server/providers/plugins/README.md`](server/providers/plugins/README.md). Sao chép `_template.ts`, thực thi hàm `generate()`, khởi động lại là có trong giao diện, hàng đợi và API. Adapter trùng `id` với adapter có sẵn sẽ thay thế nó. Hàng đợi lo phần xoay vòng thông tin xác thực, giới hạn luồng, thử lại và lưu tệp.

## Webhook API

Mọi request gửi header `X-API-Key: <key>` (hoặc `Authorization: Bearer <key>`); key xem ở trang Cài đặt.

| Method | Đường dẫn | |
|---|---|---|
| `POST` | `/api/v1/batches` | Gửi một lô (cùng định dạng với giao diện, xem bên dưới) |
| `GET` | `/api/v1/batches/:id` | `finished`, `counts`, các job kèm `outputUrls` |
| `GET` | `/api/v1/jobs/:id` | Một job |
| `POST` | `/api/v1/jobs/:id/cancel`, `/retry` | |
| `POST` | `/api/v1/uploads` | multipart `files`, hoặc JSON `{ "files": [{ "name", "data": "<base64>" }] }`, trả về `path` để dùng làm ảnh tham chiếu |
| `POST` | `/api/v1/tools` | `{ "op": "concat|slice|frames|lastFrame", "inputs": [...], "everySeconds" }` |
| `GET/POST` | `/api/v1/characters` | |
| `POST` | `/api/v1/queue/run|pause|stop` | |
| `GET` | `/api/v1/models` | Nhà cung cấp và model |
| `GET` | `/api/v1/files/<path>` | Tải tệp kết quả |

```json
{
  "prompts": ["@Luna bước ra khỏi tàu [8s]", "@Luna nhìn lên bầu trời"],
  "mode": "chain",
  "concat": true,
  "video": { "provider": "gemini", "model": "veo-3.1-fast-generate-preview", "params": { "aspectRatio": "16:9", "resolution": "720p" } },
  "refs": ["uploads/ab12cd34.png"],
  "rowRefs": { "1": ["uploads/ef56.png"] },
  "callbackUrl": "https://n8n.example.com/webhook/studio"
}
```

Callback gửi `{"event":"job.finished","job":{…}}` cho từng job và `{"event":"batch.finished","batchId","jobs":[…]}` khi cả lô xong. Header `X-Studio-Signature: sha256=<HMAC-SHA256(body, apiKey)>`.

## Chưa làm

- Nâng cấp ảnh bằng Real-ESRGAN.
- Timeline chỉnh sửa video, slideshow theo phụ đề.
- Nhập Excel `.xlsx` (hiện dùng `.csv`).
- Đóng gói thành app desktop (Electron/Tauri): cấu trúc server + giao diện web đã sẵn để bọc.
- Các adapter Gemini/OpenAI/xAI viết theo SDK và tài liệu chính thức nhưng **chưa chạy thử với key thật**; luồng đầu-cuối đã kiểm bằng provider thử nghiệm.
