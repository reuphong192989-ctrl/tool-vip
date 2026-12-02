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
};

globalThis.VS_TEXT = {
  captcha: /captcha|unusual traffic|verify (that )?you('| a)re|are you a robot|not a robot|xác minh (rằng )?bạn|lưu lượng bất thường/i,
  limit: /(daily|usage|generation) limit|out of credits|no (more )?credits|reached (your|the) limit|too many requests|rate limit|try again later|hết (lượt|tín dụng|credit)|đạt giới hạn|thử lại sau/i,
  policy: /violat|against (our|the) (policy|policies|guidelines)|content polic|can.?t (generate|create|make)|couldn.?t (generate|create|make)|unable to (generate|create)|không thể tạo|vi phạm|chính sách nội dung/i,
};
