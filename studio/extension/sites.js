/**
 * How each site looks. The extension finds the prompt box, the generate button and new results by itself; when a
 * guess is wrong, "Dạy vị trí" on the page panel lets you click the right elements once (saved per site).
 *
 * The texts below only recognise what the page says so the extension can stop and tell you. It never solves a
 * CAPTCHA or hides that it is a script.
 */
globalThis.VS_SITES = {
  flow: {
    id: 'flow',
    name: 'Google Flow',
    match: /^https:\/\/labs\.google\/fx\//,
    // Material icon ligatures ("arrow_forward") are the visible text of icon buttons.
    button: /^(tạo|generate|create|send|gửi|submit)\b|arrow_forward|arrow_upward/i,
    expect: { image: 90_000, video: 4 * 60_000 },
    timeout: { image: 5 * 60_000, video: 15 * 60_000 },
  },
  meta: {
    id: 'meta',
    name: 'Meta AI',
    match: /^https:\/\/(www\.)?meta\.ai\//,
    button: /^(send|gửi|generate|tạo|imagine|animate|submit)\b|arrow_upward/i,
    expect: { image: 40_000, video: 2 * 60_000 },
    timeout: { image: 4 * 60_000, video: 10 * 60_000 },
  },
  // Muse is a chat agent: the prompt is wrapped so it makes the file here, in this chat, and does not ask back.
  muse: {
    id: 'muse',
    appends: true, // chat page: new results come after the old ones, and old pictures get new blob: addresses on every redraw
    name: 'Muse',
    match: /^https:\/\/(www\.)?muse\.ai\//,
    button: /^(send|gửi|nhắn|submit)|arrow_upward/i,
    expect: { image: 90_000, video: 5 * 60_000 },
    timeout: { image: 8 * 60_000, video: 25 * 60_000 },
    wrap: (prompt, kind) =>
      `Hãy tạo ${kind === 'video' ? 'một video' : 'một ảnh'} theo mô tả dưới đây và gửi file trực tiếp trong cuộc trò chuyện này. Làm ngay, không hỏi lại, không tạo job hay chat riêng, không cần giải thích dài. Mô tả: ${prompt.replace(/\s+/g, ' ')}`,
  },
};

globalThis.VS_TEXT = {
  captcha: /captcha|unusual traffic|verify (that )?you('| a)re|are you a robot|not a robot|xác minh (rằng )?bạn|lưu lượng bất thường/i,
  limit: /(daily|usage|generation) limit|out of credits|no (more )?credits|reached (your|the) limit|too many requests|rate limit|try again later|hết (lượt|tín dụng|credit)|đạt giới hạn|thử lại sau/i,
  // The page says it cannot do this at all for this account (for example video not offered in the account's country).
  unavailable: /không (khả dụng|được hỗ trợ)[^.]{0,40}(quốc gia|khu vực)|(not|isn.t|aren.t) available in your (country|region)|unavailable in your (country|region)/i,
  // The site cut this account off (Muse: "Đã ngắt kết nối Muse … để bảo vệ thông tin của bạn"): no more jobs here.
  locked: /đã ngắt kết nối muse|ngắt kết nối[^.]{0,40}bảo vệ thông tin|(account|access) (has been |was )?(disabled|suspended|locked|deactivated)|we('ve| have) disconnected/i,
  // Muse's note under a message that did not reach its server.
  unsent: /^(không xác nhận là đã gửi|không gửi được|gửi không thành công|(message )?(not sent|failed to send|couldn.t be sent|not confirmed as sent))/i,
  policy: /violat|against (our|the) (policy|policies|guidelines)|content polic|can.?t (generate|create|make)|couldn.?t (generate|create|make)|unable to (generate|create)|không thể tạo|vi phạm|chính sách nội dung/i,
};
