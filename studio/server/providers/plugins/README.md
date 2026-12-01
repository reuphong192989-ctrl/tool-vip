# Adapter riêng (plugin)

Mỗi tệp `.ts`/`.js` trong thư mục này (hoặc trong thư mục đặt ở biến `STUDIO_PLUGIN_DIR`) có `export default` một `ProviderAdapter` sẽ được nạp khi server khởi động. Tệp bắt đầu bằng `_` sẽ bị bỏ qua, nên `_template.ts` chỉ là mẫu.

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
