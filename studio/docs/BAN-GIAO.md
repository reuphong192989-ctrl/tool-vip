# Bàn giao VIP Studio (cập nhật 2026-12-03)

Tài liệu cho phiên làm việc tiếp theo. Đọc hết trước khi làm.

## Kho và nhánh
- Repo `reuphong192989-ctrl/tool-vip`, code nằm trong `studio/`.
- Làm trên nhánh `claude/jolly-fermat-8625xx` (commit mới nhất lúc bàn giao: `dc09bf2`). Phiên trước đẩy song song lên `ccr-d56a480d-yzuiou`; người dùng có thể đẩy ghi chú lên nhánh đó: kiểm bằng `git fetch origin ccr-d56a480d-yzuiou && git log HEAD..FETCH_HEAD`.
- Trả lời người dùng bằng tiếng Việt.

## Chạy và kiểm tra
- Node 22, Express 5, React 19 + Vite, tsx. Trong `studio/`: `npm install`, `npm start` (cổng 8787), `npm test` (33 bài đạt), `npx tsc --noEmit -p tsconfig.json`.
- App desktop Electron trong `studio/desktop/`; bộ cài Windows/macOS/Linux build trên GitHub Actions (`.github/workflows/desktop.yml`), ký số qua secrets (xem `docs/huong-dan/ky-so.md`).

## Đã có
Tạo ảnh/video hàng loạt có hàng đợi (xoay vòng key, giới hạn luồng, thử lại), nhân vật, Workflow (node editor), Story Machine, Voice Studio, Timeline, công cụ video (ffmpeg), nâng độ phân giải, Webhook API `/api/v1` (cần `X-API-Key`), giao diện sáng/tối, tiếng Anh một phần, app desktop, hướng dẫn bằng hình (`docs/huong-dan/`).
Nhà cung cấp: Gemini, OpenAI Images, xAI, thử nghiệm, công cụ trên máy, và mới nhất **Google Flow / Meta AI qua tiện ích Chrome** (`studio/extension/`, `server/bridge.ts`, `server/providers/web.ts`).

## Tiện ích Chrome (việc vừa làm)
- Tiện ích chạy trong tab Flow/Meta người dùng tự mở và đăng nhập; nhận prompt từ `/api/v1/bridge/poll`, nhập prompt, bấm tạo, chờ ảnh/video mới, gửi về `/bridge/tasks/:id/result`. Gặp CAPTCHA/giới hạn thì dừng chờ người dùng bấm "Tiếp tục"; bị từ chối chính sách thì báo lỗi `policy`. Có chế độ "Dạy vị trí".
- Đã kiểm đầu-cuối trên **trang giả lập** (Playwright + Xvfb, route `labs.google` sang trang giả). **Chưa chạy trên trang Flow/Meta thật.**
- Người dùng nói đã đăng nhập Meta trên Chrome và muốn Claude vào xem. Phiên đám mây không có máy tính nào được kết nối và không có công cụ Claude in Chrome. Đã đề nghị 3 cách: tự dùng tiện ích; mở phiên Claude trên máy họ (Claude Desktop có Claude in Chrome, hoặc `claude remote-control`); hoặc thêm nút "Báo cáo trang" trong tiện ích chụp cấu trúc ô nhập/nút/vùng kết quả (không nội dung cá nhân) để dán lại. Người dùng chưa chọn.

## Nhiều tài khoản trong app desktop (2026-12-03)
- Người dùng có 5 tài khoản Meta (Muse) và muốn đăng nhập ngay trong app. Đã làm: `desktop/accounts.cjs` (mỗi tài khoản một BrowserWindow với partition `persist:account-<id>`, người dùng tự đăng nhập), `desktop/preload-site.cjs` (chạy `extension/content.js` trong isolated world với shim `chrome.*` qua IPC), `desktop/preload-main.cjs` (`window.vsDesktop.accounts`), bảng *Tài khoản* trong Cài đặt.
- Bridge phân biệt từng tab/tài khoản (`client`, `label`); hàng đợi chạy song song bằng số tài khoản đang kết nối. Lỗi giới hạn của một tài khoản báo về là `transient` để không làm nghỉ các tài khoản khác.
- Đã kiểm bằng Playwright `_electron` với trang meta.ai giả (protocol.handle): 2 tài khoản, 4 job, chạy 2 việc cùng lúc. Chưa kiểm với Meta thật. App không đổi user agent hay giả trình duyệt; nếu Meta/Google từ chối đăng nhập trong cửa sổ app thì dùng tiện ích Chrome.

## Nguyên tắc bắt buộc (người dùng đã đồng ý, giữ nguyên)
- Không viết phần lấy token reCAPTCHA, đọc/xuất cookie ra ngoài trình duyệt, hay né chống bot (giả vân tay trình duyệt, ngẫu nhiên hoá để tránh bị phát hiện). Người dùng từng đề nghị "đổi nguyên tắc" để làm như đối thủ: đã từ chối phần lõi này.
- Gặp CAPTCHA thì dừng lại, báo người dùng; không giải hay né CAPTCHA.
- Không dùng ảnh đại diện của người dùng ở đâu (repo công khai).
- Không bảo người dùng dán key vào chat; key nhập trong Cài đặt của app.
- Không đưa tên model vào commit. Commit kết thúc bằng dòng attribution theo hướng dẫn của phiên.

## Việc còn lại
1. Chờ người dùng chọn cách kiểm tiện ích trên Meta/Flow thật (xem trên); nếu chọn "Báo cáo trang" thì thêm nút đó vào `extension/content.js`.
2. Tiện ích chưa đổi model/tỉ lệ/thời lượng trên trang theo thiết lập trong VIP Studio.
3. C (Scene Builder): chờ ghi chú của người dùng về video #16 và #30.
4. Mục "Chưa làm" trong `studio/README.md` (adapter API chưa chạy với key thật, dịch tiếng Anh còn thiếu, desktop chưa tự cập nhật…).
5. Ghi chú so sánh với đối thủ: `studio/docs/glabs-notes.md`.
