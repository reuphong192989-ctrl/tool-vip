/**
 * Interface language and colour theme, kept in this browser.
 *
 * Text is written in Vietnamese in the code; `t()` looks it up in the English table when English is on and falls
 * back to the Vietnamese text for anything not translated yet. `{name}` in a text is replaced by `vars.name`.
 * Changing the language reloads the page, so components need no subscription.
 */

export type Lang = 'vi' | 'en';
export type Theme = 'auto' | 'light' | 'dark';

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode */
  }
};

export const lang: Lang = read('ui.lang') === 'en' ? 'en' : 'vi';
export const locale = lang === 'en' ? 'en-US' : 'vi-VN';

export function setLang(l: Lang) {
  if (l === lang) return;
  write('ui.lang', l);
  location.reload();
}

export function getTheme(): Theme {
  const t = read('ui.theme');
  return t === 'light' || t === 'dark' ? t : 'auto';
}

/** Applies the theme to <html>; "auto" follows the system setting. */
export function applyTheme(t: Theme = getTheme()) {
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  document.documentElement.lang = lang;
}

export function setTheme(t: Theme) {
  write('ui.theme', t);
  applyTheme(t);
}

export function t(text: string, vars?: Record<string, string | number>): string {
  let s = (lang === 'en' && EN[text]) || text;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Vietnamese → English. Pages not listed here stay in Vietnamese. */
const EN: Record<string, string> = {
  // Shell
  'Tạo hàng loạt': 'Batch create',
  Workflow: 'Workflow',
  'Story Machine': 'Story Machine',
  'Voice Studio': 'Voice Studio',
  Timeline: 'Timeline',
  'Hàng đợi': 'Queue',
  'Nhân vật': 'Characters',
  'Công cụ video': 'Video tools',
  'Cài đặt & API': 'Settings & API',
  'Đang tạm dừng': 'Paused',
  'Đã kết nối': 'Connected',
  'Mất kết nối server': 'Server disconnected',
  'Không tải được cấu hình: {error}': 'Could not load configuration: {error}',
  'Đang tải…': 'Loading…',
  'Giao diện sáng': 'Light theme',
  'Giao diện tối': 'Dark theme',
  'Giao diện theo hệ thống': 'Theme follows the system',

  // Status
  'Chờ chạy': 'Queued',
  'Chờ job trước': 'Waiting for previous job',
  'Đang chạy': 'Running',
  Xong: 'Done',
  Lỗi: 'Failed',
  'Đã hủy': 'Canceled',

  // Uploads
  'Đang tải lên…': 'Uploading…',
  'Tải lên lỗi: {error}': 'Upload failed: {error}',

  // Queue controls and job table
  '▶ Chạy': '▶ Run',
  '❚❚ Tạm dừng': '❚❚ Pause',
  '■ Dừng': '■ Stop',
  'Dừng và đưa các job đang chạy về hàng đợi': 'Stop and put running jobs back in the queue',
  'Đang chạy {n}': 'Running {n}',
  'Hàng đợi {n}': 'Queued {n}',
  'Xong {n}': 'Done {n}',
  'Lỗi {n}': 'Failed {n}',
  'Tất cả {n}': 'All {n}',
  Chờ: 'Waiting',
  '↻ Chạy lại ({n})': '↻ Retry ({n})',
  Hủy: 'Cancel',
  '⤒ Lên đầu': '⤒ To top',
  '⤓ Xuống cuối': '⤓ To bottom',
  'Chạy các job đã chọn trước mọi job đang chờ': 'Run the selected jobs before every waiting job',
  'Để các job đã chọn chạy sau cùng': 'Run the selected jobs last',
  'Xoá khỏi danh sách': 'Remove from list',
  '↻ Chạy lại mọi lỗi': '↻ Retry all failed',
  'Chưa có job nào.': 'No jobs yet.',
  'Kết quả': 'Result',
  'Trạng thái': 'Status',
  '↳ dùng kết quả của {n} job trước': '↳ uses the result of {n} earlier job(s)',
  ' · lần {n}': ' · attempt {n}',
  Đóng: 'Close',
  '{provider} · {model} · lô {batch} · {n} lần chạy': '{provider} · {model} · batch {batch} · {n} attempt(s)',
  'Prompt đã gửi': 'Prompt sent',
  'Sao chép': 'Copy',
  'Thông số': 'Parameters',
  'Ảnh đầu vào': 'Input images',
  đầu: 'first',
  'Nhật ký': 'Log',

  // Queue page
  'Job chạy song song theo giới hạn của từng nhà cung cấp. Lỗi tạm thời tự thử lại; key bị giới hạn tốc độ được cho nghỉ, các key khác tiếp tục chạy.':
    'Jobs run in parallel within each provider’s limits. Temporary errors are retried; a rate-limited key rests while the other keys keep going.',
  'Mọi lô ({n} job)': 'All batches ({n} jobs)',
  'Dọn job đã xong': 'Clear finished jobs',
  'Đã xoá {n} job đã xong khỏi danh sách (tệp vẫn còn trên máy)': 'Removed {n} finished jobs from the list (files stay on disk)',
  '(bị từ chối)': '(rejected)',
  '(nghỉ {n}s)': '(resting {n}s)',
  '({n} đang chạy)': '({n} running)',

  // Settings
  'Dữ liệu lưu tại': 'Data is stored in',
  'Key được lưu trong máy tại thư mục': 'Keys are stored on this computer in the folder',
  '(chỉ tài khoản của bạn đọc được).': '(readable by your account only).',
  'Giao diện': 'Appearance',
  'Ngôn ngữ': 'Language',
  'Màu nền': 'Theme',
  'Theo hệ thống': 'System',
  Sáng: 'Light',
  Tối: 'Dark',
  'Bản tiếng Anh mới dịch khung ứng dụng, Hàng đợi và Cài đặt; các trang khác vẫn hiện tiếng Việt.':
    'English covers the app frame, Queue and Settings so far; the other pages are still in Vietnamese.',
  'Thư mục đầu ra': 'Output folder',
  Lưu: 'Save',
  'Đã đổi thư mục đầu ra': 'Output folder changed',
  'Đã lưu': 'Saved',
  Bật: 'On',
  'API key Google AI Studio (aistudio.google.com/apikey). Mỗi dòng một key.': 'Google AI Studio API key (aistudio.google.com/apikey). One key per line.',
  'API key OpenAI (platform.openai.com). Mỗi dòng một key.': 'OpenAI API key (platform.openai.com). One key per line.',
  'API key xAI (console.x.ai). Mỗi dòng một key.': 'xAI API key (console.x.ai). One key per line.',
  'Thông tin xác thực cho adapter này, mỗi dòng một giá trị. Hàng đợi tự xoay vòng giữa các giá trị.':
    'Credentials for this adapter, one value per line. The queue rotates between them.',
  'bị từ chối: {error}': 'rejected: {error}',
  'đang nghỉ {n}s': 'resting {n}s',
  '{used} lượt · {active} đang chạy': '{used} uses · {active} running',
  '{n} giá trị đã lưu. Nhập để thêm hoặc thay thế.': '{n} value(s) saved. Type to add or replace.',
  'Dán key, mỗi dòng một key': 'Paste keys, one per line',
  Thêm: 'Add',
  'Thay toàn bộ': 'Replace all',
  'Xoá hết': 'Remove all',
  'Xoá mọi key của nhà cung cấp này?': 'Remove every key of this provider?',
  'Luồng song song': 'Parallel jobs',
  'Luồng / key': 'Jobs per key',
  'Giãn cách (ms)': 'Gap between starts (ms)',
  'Nghỉ giữa 2 job / tài khoản (phút)': 'Pause between jobs per account (min)',
  'Tối đa job / tài khoản / 24 giờ': 'Max jobs per account per 24 h',
  'Tự động hoá trang web có thể khiến tài khoản bị khoá (Muse đã ngắt 2/5 tài khoản khi thử). Dùng ít, chậm; 0 = không giới hạn.': 'Automating a website can get the account locked (Muse cut off 2 of 5 accounts in testing). Go slow; 0 = no limit.',
  'Số lần thử': 'Attempts',
  'Model mới tự thêm': 'Extra models',
  'mỗi dòng': 'one per line',
  'cho giọng đọc hoặc': 'for voice, or',
  'cho trợ lý viết prompt': 'for the prompt assistant',
  'Lưu thiết lập': 'Save settings',
  'Webhook API (n8n, Make, Zapier, script, AI agent)': 'Webhook API (n8n, Make, Zapier, scripts, AI agents)',
  'Gửi lô qua': 'Send a batch with',
  ', xem tiến độ ở': ', follow it at',
  ', hoặc đặt': ', or set',
  'để studio tự gọi lại khi xong (ký': 'so the studio calls back when done (signed with',
  'HMAC-SHA256 bằng API key). Mặc định server chỉ nghe trên 127.0.0.1; muốn máy khác gọi vào thì chạy với':
    'HMAC-SHA256 of the API key). By default the server listens on 127.0.0.1 only; to accept other computers, run with',
  Ẩn: 'Hide',
  Hiện: 'Show',
  'Đã sao chép': 'Copied',
  'Tạo key mới': 'New key',
  'Tạo key mới? Các tích hợp đang dùng key cũ sẽ ngừng hoạt động.': 'Create a new key? Integrations using the old key will stop working.',
  'Trợ lý viết prompt': 'Prompt assistant',
  'LLM dùng để viết prompt từ ý tưởng (trang Tạo hàng loạt và': 'The LLM that writes prompts from ideas (Batch create page and',
  '). Dùng chung key và giới hạn luồng với nhà cung cấp đó.': '). It shares keys and limits with that provider.',
  'Tự chọn (nhà cung cấp đầu tiên đã có key)': 'Automatic (first provider with a key)',
  'Đang dùng: {provider} · {model}': 'In use: {provider} · {model}',
  'Chưa dùng được: thêm API key Gemini hoặc OpenAI bên dưới.': 'Not available yet: add a Gemini or OpenAI API key below.',
};
