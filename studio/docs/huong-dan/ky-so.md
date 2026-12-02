# Ký số bộ cài VIP Studio

Bộ cài chưa ký số vẫn chạy được, nhưng Windows SmartScreen và macOS Gatekeeper cảnh báo khi mở lần đầu. Ký số bằng chứng chỉ của bạn thì cảnh báo không còn (Windows có thể vẫn hiện SmartScreen một thời gian, cho đến khi bộ cài đủ "uy tín" với Microsoft).

Ký số cần **chứng chỉ do tổ chức được công nhận cấp, đứng tên bạn hoặc công ty bạn**. Chứng chỉ tự tạo không làm mất cảnh báo. Việc ký chạy tự động trên GitHub Actions (`.github/workflows/desktop.yml`) khi bạn đặt chứng chỉ vào *secrets* của repo.

## Windows

Chọn một trong các cách:

| Cách | Chi phí (tham khảo) | Ghi chú |
| --- | --- | --- |
| Chứng chỉ OV code signing (Sectigo, SSL.com, DigiCert, GlobalSign…) | khoảng 200–500 USD/năm | Từ 2023 khoá riêng phải nằm trên USB token hoặc dịch vụ ký trên mây, nên thường **không** có tệp `.pfx` để tải về. Hãy chọn gói có ký trên mây (ví dụ SSL.com eSigner) nếu muốn ký trên GitHub Actions. |
| Azure Trusted Signing (Microsoft) | khoảng 10 USD/tháng | Cần xác minh danh tính (công ty hoặc cá nhân, tuỳ quốc gia được hỗ trợ). Cần thêm cấu hình `win.azureSignOptions` trong `studio/desktop/package.json`; báo tôi nếu bạn chọn cách này. |
| Chứng chỉ `.pfx` có sẵn (chứng chỉ cũ, hoặc đơn vị cấp cho tải `.pfx`) | | Dùng ngay theo các bước dưới. |

Với tệp `.pfx`:

1. Đổi tệp sang base64. Trong PowerShell:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\duong-dan\chung-chi.pfx")) | Set-Content chung-chi-base64.txt
   ```

2. Trên GitHub, mở repo › **Settings** › **Secrets and variables** › **Actions** › **New repository secret**, thêm:
   - `WIN_CSC_LINK`: toàn bộ nội dung `chung-chi-base64.txt`
   - `WIN_CSC_KEY_PASSWORD`: mật khẩu của tệp `.pfx`
3. Xoá tệp `chung-chi-base64.txt` trên máy.

## macOS

1. Đăng ký **Apple Developer Program** (99 USD/năm) tại developer.apple.com.
2. Tạo chứng chỉ **Developer ID Application** (Xcode › Settings › Accounts › Manage Certificates, hoặc trên trang developer.apple.com), rồi trong *Keychain Access* xuất chứng chỉ kèm khoá riêng ra tệp `.p12` có mật khẩu.
3. Tạo **app-specific password** tại appleid.apple.com (Sign-In and Security › App-Specific Passwords) để notarize.
4. Đổi `.p12` sang base64: `base64 -i chung-chi.p12 -o chung-chi-base64.txt`
5. Thêm các secret trên GitHub như trên:
   - `MAC_CSC_LINK`: nội dung `chung-chi-base64.txt`
   - `MAC_CSC_KEY_PASSWORD`: mật khẩu tệp `.p12`
   - `APPLE_ID`: email Apple ID
   - `APPLE_APP_SPECIFIC_PASSWORD`: mật khẩu ứng dụng vừa tạo
   - `APPLE_TEAM_ID`: Team ID (10 ký tự, xem ở trang Membership của Apple Developer)

## Tạo bộ cài đã ký

- Vào tab **Actions** của repo › **Desktop installers** › **Run workflow**. Sau khoảng 10–20 phút, bộ cài nằm ở mục **Artifacts** của lần chạy đó (Windows, macOS, Linux).
- Hoặc tạo tag `desktop-v0.1.0` (`git tag desktop-v0.1.0 && git push origin desktop-v0.1.0`): bộ cài được gắn vào một bản phát hành (Release) trên GitHub.

Nhật ký của bước *Build installer* ghi rõ "Ký số bản Windows/macOS bằng chứng chỉ trong secrets" hoặc "Không có chứng chỉ: tạo bộ cài chưa ký số". Secrets không bao giờ hiện trong nhật ký.

**Lưu ý:** repo `tool-vip` đang để công khai, nên ai có tài khoản GitHub cũng tải được bộ cài ở mục Artifacts và Releases. Secrets thì vẫn giữ kín. Muốn giữ riêng bộ cài, hãy chuyển repo sang Private (Settings › General › Danger Zone).

## Kiểm tra chữ ký

- Windows: nhấp chuột phải vào tệp `.exe` › **Properties** › tab **Digital Signatures**.
- macOS: `codesign -dv --verbose=2 "/Applications/VIP Studio.app"` và `spctl -a -vv "/Applications/VIP Studio.app"` (thấy `accepted` và `Notarized Developer ID` là đúng).
