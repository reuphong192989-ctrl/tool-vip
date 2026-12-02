# Adapter riêng (plugin)

Mỗi tệp `.ts`/`.js` trong thư mục này (hoặc trong thư mục đặt ở biến `STUDIO_PLUGIN_DIR`) có `export default` một `ProviderAdapter` sẽ được nạp khi server khởi động. Tệp bắt đầu bằng `_` sẽ bị bỏ qua, nên `_template.ts` chỉ là mẫu.

Muốn dùng tài khoản Google Flow / Meta AI trên trình duyệt thay vì API: xem tiện ích Chrome ở [`studio/extension`](../../../extension/README.md) (nhà cung cấp `flow-web`, `meta-web`).

Adapter **trùng `id`** với adapter có sẵn (`gemini`, `openai`, `xai`) sẽ thay thế adapter đó.

## Hợp đồng

```ts
generate(req: GenRequest, ctx: GenContext): Promise<GenOutput[]>
```

- `ctx.credential`: một chuỗi lấy từ ô "Thông tin xác thực" của nhà cung cấp trong Cài đặt (mỗi dòng một giá trị). Hàng đợi tự xoay vòng, giới hạn số luồng trên mỗi giá trị và cho giá trị đó nghỉ khi bạn ném lỗi `rate_limit`. Adapter tự hiểu chuỗi này là gì.
- `ctx.signal`: tôn trọng nó để nút Dừng/Hủy có tác dụng.
- `ctx.tmpDir`: nơi được ghi tệp tạm; trả về `{ filePath, mimeType }` thì hàng đợi tự chuyển tệp vào thư mục đầu ra.
- `ctx.progress(0..1)`, `ctx.log(msg)`: hiện trên giao diện.
- Ném `new ProviderError(kind, message)` với `kind`:
  - `rate_limit`: cho credential nghỉ (backoff tăng dần), job chạy lại bằng credential khác.
  - `auth`: tắt credential đến khi bạn sửa Cài đặt.
  - `policy` / `invalid`: báo lỗi ngay, không thử lại.
  - `transient`: thử lại với backoff.

`req.refs`, `req.firstFrame`, `req.lastFrame` đã được đọc sẵn thành `Buffer` kèm `mimeType`. Prompt đã được mở rộng `@nhân_vật` và bỏ các thẻ nội dòng.

## Trợ lý viết prompt (tuỳ chọn)

Muốn adapter của bạn viết được prompt, thêm model `kind: 'text'` vào `models` và hàm:

```ts
complete(req: TextRequest, ctx: TextContext): Promise<string>
```

- `req.system`, `req.prompt`: chỉ dẫn và nội dung (dòng `IDEA:`, `CHARACTERS:`, `COUNT:`); `req.images`: ảnh cho model xem.
- `req.json === true`: trả về JSON `{"prompts": ["..."]}`. Studio vẫn đọc được danh sách đánh số hoặc mỗi dòng một prompt nếu model không theo JSON.
- `ctx.credential`, `ctx.signal`, và các `ProviderError` như ở trên: studio mượn credential từ cùng kho key với hàng đợi.

Sau đó chọn model trong Cài đặt › Trợ lý viết prompt.

## Giọng đọc (tuỳ chọn)

Model `kind: 'audio'` hiện trong Voice Studio và phần lồng tiếng của Story Machine. Khai báo giọng và khả năng của model:

```ts
{ id: 'my-tts', label: 'Giọng của tôi', kind: 'audio', voices: ['An', 'Bình'], speeds: true, supportsStyle: true, maxChars: 3000 }
```

Job giọng đọc vào `generate()` như mọi job khác, với `req.kind === 'audio'`, `req.prompt` là đoạn văn cần đọc (studio đã cắt dưới `maxChars`), `req.params.voice`, `req.params.speed` (chỉ khi `speeds`), `req.params.style` (chỉ khi `supportsStyle`). Trả về `{ data, mimeType: 'audio/mpeg' }` hoặc `audio/wav`.
