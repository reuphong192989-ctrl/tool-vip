/**
 * Runs inside the Google Flow / Meta AI tab you opened and signed in to. When you press "Chạy" on the panel it
 * takes prompts from VIP Studio one at a time: types the prompt (and attaches the reference image), clicks the
 * page's generate button, waits for the new image/video, and sends it back to the studio.
 *
 * It works in the visible tab only, at the pace set in the studio (Cài đặt › Giãn cách). When the page shows a
 * CAPTCHA or a usage-limit message it stops and asks you to deal with it, then waits for "Tiếp tục".
 */
(() => {
  const site = Object.values(globalThis.VS_SITES).find((s) => s.match.test(location.href));
  if (!site || window.__vsLoaded) return;
  window.__vsLoaded = true;
  const TEXT = globalThis.VS_TEXT;
  const KEY = `teach.${site.id}`;
  const RUN = `run.${site.id}`;

  let running = false;
  let busy = false;
  let blocked = null; // { message, resolve }
  let taught = {};
  let statusText = 'Đang chờ';
  // One id per tab, so several tabs / accounts can work side by side; kept across reloads of the same tab.
  let clientId = '';
  try {
    clientId = sessionStorage.getItem('vipStudioClient') || '';
    if (!clientId) sessionStorage.setItem('vipStudioClient', (clientId = Math.random().toString(36).slice(2, 10)));
  } catch {
    clientId = Math.random().toString(36).slice(2, 10);
  }

  const timer = (ms) => new Promise((r) => setTimeout(r, ms));
  // Chrome slows the timers of a background tab (up to one wake-up a minute after a few minutes hidden), which made
  // a 10-second wait for the send button take over two minutes. The extension's service worker is not slowed, so a
  // hidden tab waits there.
  const sleep = (ms) => (document.hidden ? bg('sleep', { ms }).catch(() => timer(ms)) : timer(ms));
  const bg = (type, data = {}) =>
    new Promise((resolve, reject) =>
      chrome.runtime.sendMessage({ type, ...data }, (r) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!r?.ok) return reject(new Error(r?.error || 'Lỗi tiện ích'));
        resolve(r.data);
      }),
    );

  class Stop extends Error {}
  class Fail extends Error {
    constructor(kind, message) {
      super(message);
      this.kind = kind;
    }
  }

  // ---------------- page panel (shadow DOM so the site's styles do not leak in) ----------------
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      .p{font:13px system-ui,sans-serif;background:#17171f;color:#ececf2;border-radius:12px;padding:10px 12px;box-shadow:0 6px 24px rgba(0,0,0,.35);width:290px}
      .h{display:flex;align-items:center;gap:8px;font-weight:600}
      .h img{width:18px;height:18px}.h .sp{flex:1}
      .s{margin:8px 0;color:#c8c8d4;line-height:1.4;word-break:break-word}
      .s.warn{color:#ffd27a}
      .r{display:flex;gap:6px;flex-wrap:wrap}
      button{font:inherit;border:1px solid #3a3a48;background:#23232e;color:#ececf2;border-radius:7px;padding:5px 10px;cursor:pointer}
      button.pri{background:#6d5efc;border-color:#6d5efc}
      button.x{border:0;background:none;padding:0 4px;color:#9a9aab}
      .min .s,.min .r{display:none}
    </style>
    <div class="p">
      <div class="h"><img src="${chrome.runtime.getURL('icons/32.png')}" alt=""><span class="sp">VIP Studio · ${site.name} · ${clientId}</span><button class="x" id="min" title="Thu gọn">–</button></div>
      <div class="s" id="st"></div>
      <div class="r"><button class="pri" id="run">Chạy</button><button id="cont" hidden>Tiếp tục</button><button id="teach">Dạy vị trí</button></div>
    </div>`;
  document.documentElement.appendChild(host);
  const $ = (id) => root.getElementById(id);
  const status = (text, warn = false) => {
    statusText = text;
    $('st').textContent = text;
    $('st').className = warn ? 's warn' : 's';
  };
  const paint = () => {
    $('run').textContent = running ? 'Dừng' : 'Chạy';
    $('run').className = running ? '' : 'pri';
    $('cont').hidden = !blocked;
  };
  $('min').onclick = () => root.querySelector('.p').classList.toggle('min');
  $('run').onclick = () => {
    running = !running;
    chrome.storage.local.set({ [RUN]: running });
    status(running ? 'Đang nhận việc từ VIP Studio…' : busy ? 'Sẽ dừng sau việc đang làm' : 'Đã dừng');
    paint();
    if (running) void loop();
  };
  $('cont').onclick = () => {
    const b = blocked;
    blocked = null;
    paint();
    b?.resolve();
  };
  $('teach').onclick = () => void teach();

  // ---------------- finding things on the page ----------------
  const visible = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 4 && r.height > 4 && st.visibility !== 'hidden' && st.display !== 'none';
  };
  const ours = (el) => host.contains(el) || el === host;
  const pick = (sel) => {
    try {
      const el = sel && document.querySelector(sel);
      return el && visible(el) ? el : null;
    } catch {
      return null;
    }
  };

  function promptBox() {
    const t = pick(taught.input);
    if (t) return t;
    const list = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"], input[type="text"]')].filter((el) => visible(el) && !ours(el) && !el.disabled && !el.readOnly);
    const area = (el) => el.getBoundingClientRect().width * Math.max(24, el.getBoundingClientRect().height);
    return list.sort((a, b) => area(b) - area(a))[0] || null;
  }

  const labelOf = (b) => `${b.getAttribute('aria-label') || ''} ${b.title || ''} ${b.innerText || ''}`.trim();
  function generateButton(input) {
    const t = pick(taught.button);
    if (t) return t;
    const ir = input.getBoundingClientRect();
    const dist = (b) => {
      const r = b.getBoundingClientRect();
      return Math.hypot(r.left + r.width / 2 - (ir.right - 20), r.top + r.height / 2 - (ir.top + ir.height / 2));
    };
    const buttons = [...document.querySelectorAll('button, [role="button"], input[type="submit"]')].filter((b) => visible(b) && !ours(b));
    const named = buttons.filter((b) => site.button.test(labelOf(b)) || site.button.test(labelOf(b).split(/\s+/)[0]));
    const form = input.closest('form');
    const submit = form && [...form.querySelectorAll('button[type="submit"], input[type="submit"]')].find(visible);
    return named.sort((a, b) => dist(a) - dist(b))[0] || submit || null;
  }

  const urlOf = (el) => (el.tagName === 'VIDEO' ? el.currentSrc || el.src || el.querySelector('source')?.src || '' : el.currentSrc || el.src || '');
  function results(kind) {
    // Chat sites find their pictures by the message just sent (see anchorEl), so a taught results area could only get in the way.
    const scope = (!site.appends && pick(taught.results)) || document;
    const tag = kind === 'video' ? 'video' : 'img';
    return [...scope.querySelectorAll(tag)].filter((el) => {
      if (ours(el) || !visible(el) || !urlOf(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 120) return false;
      return kind === 'video' ? true : el.complete && el.naturalWidth >= 256;
    });
  }

  /**
   * A background tab never loads lazy pictures (the page cannot see them scrolled into view), so a new picture in the
   * chat could stay unloaded for minutes. Ask the browser to load the ones that came after our message now.
   */
  function loadLazy(anchor) {
    for (const el of document.querySelectorAll('img')) {
      if (ours(el) || (el.complete && el.naturalWidth)) continue;
      if (!(anchor.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      if (el.loading === 'lazy') el.loading = 'eager';
      if (!el.getAttribute('src') && el.dataset.src) el.src = el.dataset.src;
    }
  }

  // ---------------- watching what the page says ----------------
  let said = [];
  const observer = new MutationObserver((muts) => {
    for (const m of muts)
      for (const n of m.addedNodes) {
        if (ours(n)) continue;
        const t = (n.nodeType === 3 ? n.textContent : n.innerText || '')?.trim();
        if (t && t.length < 400) said.push(t);
      }
    if (said.length > 200) said = said.slice(-200);
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: false });

  function captchaOnPage() {
    const frame = [...document.querySelectorAll('iframe')].find((f) => visible(f) && /recaptcha|hcaptcha|challenges\.cloudflare|captcha/i.test(`${f.src} ${f.title}`));
    if (frame) return 'Trang đang hiện CAPTCHA';
    const line = said.find((t) => TEXT.captcha.test(t));
    return line ? `Trang yêu cầu xác minh: "${line.slice(0, 120)}"` : null;
  }

  /** Stops, tells you what the page shows, and waits until you press "Tiếp tục". Keeps the task alive meanwhile. */
  async function waitForUser(task, message) {
    status(`Đã dừng: ${message}. Hãy tự xử lý trên trang rồi bấm Tiếp tục.`, true);
    const done = new Promise((resolve) => (blocked = { message, resolve }));
    paint();
    let over = false;
    void done.then(() => (over = true));
    while (!over) {
      if (task) await beat(task, message, undefined, 'blocked');
      await Promise.race([done, sleep(30_000)]);
    }
    said = [];
    status('Tiếp tục…');
  }

  async function beat(task, message, progress, state = 'working') {
    let r;
    try {
      r = await bg('heartbeat', { id: task.id, state, message, progress });
    } catch {
      return; // studio briefly unreachable: keep going
    }
    if (r && r.alive === false) throw new Stop('Việc đã bị hủy trong VIP Studio');
  }

  // ---------------- one task ----------------
  function b64ToFile(f) {
    const bin = atob(f.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], f.name || 'anh.png', { type: f.mimeType });
  }

  async function attach(files) {
    const input = pick(taught.file) || [...document.querySelectorAll('input[type="file"]')].find((i) => !ours(i) && (!i.accept || /image/.test(i.accept)));
    if (!input) throw new Fail('invalid', `Không thấy chỗ tải ảnh trên ${site.name}. Bỏ ảnh tham chiếu/khung đầu, hoặc mở sẵn khung tải ảnh của trang rồi chạy lại.`);
    const dt = new DataTransfer();
    for (const f of input.multiple ? files : files.slice(0, 1)) dt.items.add(b64ToFile(f));
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(4000);
  }

  async function type(el, text) {
    el.focus();
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      document.execCommand('selectAll', false);
      document.execCommand('insertText', false, text);
      if (!(el.innerText || '').includes(text.slice(0, 20))) {
        el.textContent = text;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
      }
    }
    await sleep(600);
  }

  async function press(input) {
    for (let i = 0; i < 20; i++) {
      const b = generateButton(input);
      if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') {
        b.click();
        return 'nút gửi';
      }
      await sleep(500);
    }
    // No usable button: send Enter in the prompt box, as a person would.
    input.focus();
    for (const t of ['keydown', 'keypress', 'keyup']) input.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    return 'Enter';
  }

  /**
   * The picture shown in a chat is often a small preview; the same picture at full size may sit in a srcset, behind a
   * link, or in another (sometimes tiny or hidden) img after our message. Return the largest copy with the same shape.
   */
  function largest(el, others) {
    const w0 = el.naturalWidth || 0;
    const ratio = w0 && el.naturalHeight ? w0 / el.naturalHeight : 0;
    let best = { url: urlOf(el), w: w0, how: 'ảnh hiện trên trang' };
    const srcset = (el.getAttribute('srcset') || '')
      .split(',')
      .map((s) => s.trim().split(/\s+/))
      .filter(([u, d]) => u && /^\d+w$/.test(d || ''))
      .map(([u, d]) => ({ url: new URL(u, location.href).href, w: parseInt(d, 10), how: 'srcset' }));
    for (const c of srcset) if (c.w > best.w) best = c;
    for (const o of others) {
      if (o === el || !o.complete || !o.naturalWidth || !o.naturalHeight || !urlOf(o)) continue;
      if (ratio && Math.abs(o.naturalWidth / o.naturalHeight - ratio) > ratio * 0.03) continue;
      if (o.naturalWidth > best.w) best = { url: urlOf(o), w: o.naturalWidth, how: 'bản lớn trong thẻ khác' };
    }
    const link = el.closest('a[href]')?.href || '';
    const linkNote = link && /\.(png|jpe?g|webp)(\?|$)|^blob:/i.test(link) && link !== best.url ? `; có link ${link.split(':')[0]}` : '';
    return { url: best.url, note: `${best.w || '?'} px, ${best.how}${linkNote}` };
  }

  async function collect(el, kind, url = urlOf(el)) {
    const mimeType = kind === 'video' ? 'video/mp4' : 'image/png';
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(String(r.status));
      const blob = await r.blob();
      const data = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result).split(',')[1]);
        fr.onerror = rej;
        fr.readAsDataURL(blob);
      });
      return { data, mimeType: blob.type || mimeType, kind };
    } catch {
      if (/^(blob|data):/.test(url)) throw new Fail('transient', 'Không đọc được tệp kết quả trên trang');
      return { url, mimeType, kind }; // the extension's background downloads it
    }
  }

  async function runTask(task) {
    const kind = task.kind === 'video' ? 'video' : 'image';
    const label = task.prompt.length > 60 ? `${task.prompt.slice(0, 60)}…` : task.prompt;
    status(`Đang làm: ${label}`);
    const locked = lockedNote();
    if (locked) throw new Fail('invalid', `${site.name} đã ngắt tài khoản này: "${locked}"`);
    said = [];
    const cap = captchaOnPage();
    if (cap) await waitForUser(task, cap);

    let input = promptBox();
    for (let i = 0; !input && i < 15; i++) {
      await sleep(1000);
      input = promptBox();
    }
    if (!input) {
      // Say what the page shows instead (sign-in page, another screen, a dialog), so the cause is in the job log.
      const seen = (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      throw new Fail('invalid', `Không tìm thấy ô nhập prompt trên ${site.name} (trang ${location.pathname}, "${document.title}": ${seen}). Mở lại trang chat mới; nếu vẫn lỗi, bấm "Dạy vị trí".`);
    }
    const files = [...(task.firstFrame ? [task.firstFrame] : []), ...(task.refs || [])];
    if (files.length) {
      status(`Đang tải ${files.length} ảnh lên trang…`);
      await attach(files);
    }
    await type(input, site.wrap ? site.wrap(task.prompt, kind) : task.prompt);
    await beat(task, 'Đã nhập prompt', 0.05);
    const before = new Set(results(kind).map(urlOf));
    // Chat pages re-create old pictures under new blob: addresses, so the address alone cannot tell old from new (see anchorEl).
    const beforeEls = new WeakSet(results(kind));
    // Chat sites: our own message is on the page after sending; only pictures that come after it are ours.
    const flat = (t) => (t || '').replace(/\s+/g, ' ').trim();
    const needle = flat(task.prompt).slice(0, 60);
    // Our message starts with the wrapper text; side panels that only repeat the prompt (task lists) do not.
    const head = site.wrap ? flat(site.wrap(task.prompt, kind)).slice(0, 40) : '';
    const FEED = '[class*="chat-feed"], [role="log"]';
    let anchorInfo = '';
    const anchorEl = () => {
      const hits = [...document.querySelectorAll('div, p, span')].filter((el) => {
        if (ours(el) || el.isContentEditable || el.closest('textarea, [contenteditable="true"]')) return false;
        const t = flat(el.textContent);
        return t.includes(needle) && (!head || t.includes(head));
      });
      const inner = hits.filter((el) => !hits.some((o) => o !== el && el.contains(o)));
      // Muse also keeps a 1x1 px screen-reader copy of a message (span.sr-only); prefer the visible bubble.
      const wide = inner.filter((el) => el.getBoundingClientRect().width >= 50);
      const pool = wide.length ? wide : inner;
      // Copies of the prompt outside the chat (thread title, task list) must not win over the message in the chat.
      const inFeed = pool.filter((el) => el.closest(FEED));
      const pickEl = (inFeed.length ? inFeed : pool).slice(-1)[0] || null;
      if (pickEl) {
        const r = pickEl.getBoundingClientRect();
        anchorInfo = `${hits.length} chỗ khớp, ${inFeed.length} trong khung chat; mốc ${pickEl.tagName.toLowerCase()}.${String(pickEl.className).split(' ')[0].slice(0, 30)} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}${pickEl.closest(FEED) ? '' : ' ngoài khung chat'}`;
      }
      return pickEl;
    };
    const freshOf = () => {
      if (site.appends) {
        const anchor = anchorEl();
        if (!anchor) return [];
        if (kind === 'image') loadLazy(anchor);
        // The assistant's pictures sit in the chat column, under our message; the Muse avatar in the side panel is
        // redrawn while a job runs and must not be mistaken for a result, so skip pictures to the right of the message.
        const ar = anchor.getBoundingClientRect();
        const feed = anchor.closest(FEED);
        const fr = feed && feed.getBoundingClientRect();
        const column = ar.width >= 50 ? ar.right + 40 : fr && fr.width > 300 ? fr.right + 10 : Infinity;
        const inColumn = (el) => {
          const r = el.getBoundingClientRect();
          return r.left + r.width / 2 <= column;
        };
        return results(kind).filter((el) => anchor.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !beforeEls.has(el) && inColumn(el));
      }
      return results(kind).filter((el) => !beforeEls.has(el) && !before.has(urlOf(el)));
    };
    // "Not confirmed as sent" under our own message (notes under older messages come before the anchor).
    const unsentNote = () => {
      if (!site.appends) return '';
      const anchor = anchorEl();
      if (!anchor) return '';
      const el = [...document.querySelectorAll('div, p, span, button')].find(
        (n) => !n.firstElementChild && !ours(n) && visible(n) && TEXT.unsent.test(flat(n.textContent)) && anchor.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      return el ? flat(el.textContent).slice(0, 80) : '';
    };
    // Why no result is recognised yet, for the job log.
    const why = () => {
      const anchor = anchorEl();
      const all = [...document.querySelectorAll(kind === 'video' ? 'video' : 'img')].filter((el) => !ours(el));
      const ok = results(kind);
      const after = anchor ? ok.filter((el) => anchor.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) : [];
      // Every picture after our message, valid or not: size on the page, loaded size, lazy, address type.
      const raw = anchor ? all.filter((el) => anchor.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) : [];
      const detail = raw
        .slice(-3)
        .map((el) => {
          const r = el.getBoundingClientRect();
          const src = urlOf(el) || el.getAttribute('src') || '';
          return `${Math.round(r.width)}x${Math.round(r.height)} ${el.tagName === 'IMG' ? `nạp ${el.complete ? el.naturalWidth : 'chưa'}${el.loading === 'lazy' ? ' lazy' : ''}` : ''} ${src.split(':')[0] || 'không src'}`;
        })
        .join('; ');
      return `tin nhắn ${anchor ? 'có' : 'không thấy'}, ${all.length} thẻ ${kind}, ${ok.length} hợp lệ, ${after.length} sau tin nhắn, ${after.filter((el) => beforeEls.has(el)).length} có từ trước, ${document.hidden ? 'thẻ đang ẩn' : 'thẻ đang hiện'}; sau tin nhắn: ${raw.length ? detail : 'không có thẻ nào'}; ${anchorInfo}`;
    };
    said = [];
    const how = await press(input);
    await beat(task, `Đã bấm tạo (${how}${document.hidden ? ', thẻ chạy nền' : ''}), đang chờ kết quả`, 0.1);

    const start = Date.now();
    let seen = [];
    let stableSince = 0;
    let lastBeat = 0;
    let unsentSince = 0;
    let explained = 0;
    while (true) {
      await sleep(2000);
      const cap2 = captchaOnPage();
      if (cap2) await waitForUser(task, cap2);
      const limit = said.find((t) => TEXT.limit.test(t));
      if (limit) {
        await waitForUser(task, `Trang báo giới hạn: "${limit.slice(0, 120)}"`);
        throw new Fail('rate_limit', `${site.name} báo giới hạn lượt tạo`);
      }
      const unavailable = said.find((t) => TEXT.unavailable.test(t));
      if (unavailable) throw new Fail('invalid', `${site.name} không làm được yêu cầu này với tài khoản/khu vực này: "${unavailable.slice(0, 160)}"`);
      const refused = said.find((t) => TEXT.policy.test(t));
      const fresh = freshOf();
      if (refused && !fresh.length) throw new Fail('policy', `${site.name} từ chối prompt: "${refused.slice(0, 160)}"`);
      const urls = [...new Set(fresh.map(urlOf))];
      if (urls.join('|') !== seen.join('|')) {
        seen = urls;
        stableSince = Date.now();
      }
      const waited = Date.now() - start;
      const unsent = fresh.length ? '' : unsentNote();
      if (!unsent) unsentSince = 0;
      else if (!unsentSince) unsentSince = Date.now();
      else if (Date.now() - unsentSince > 20_000) throw new Fail('transient', `${site.name} chưa gửi được tin nhắn ("${unsent}"). Hãy kiểm tra mạng hoặc tải lại trang này.`);
      if (site.appends && !seen.length && waited > (kind === 'video' ? 150_000 : 75_000) && Date.now() - explained > 90_000) {
        explained = Date.now();
        await beat(task, `Chưa thấy kết quả: ${why()}`);
      }
      if (Date.now() - lastBeat > 10_000) {
        lastBeat = Date.now();
        await beat(task, seen.length ? `Đã thấy ${seen.length} kết quả, chờ trang tạo xong` : `Đang chờ ${site.name} tạo (${Math.round(waited / 1000)} giây)`, Math.min(0.9, 0.1 + (0.8 * waited) / site.expect[kind]));
      }
      if (seen.length && Date.now() - stableSince > (kind === 'video' ? 12_000 : 6_000)) break;
      if (waited > site.timeout[kind]) throw new Fail('transient', `Quá ${Math.round(site.timeout[kind] / 60_000)} phút chưa thấy kết quả mới trên trang`);
      if (!running && !seen.length && waited > 5000) status('Sẽ dừng sau việc đang làm');
    }
    status(`Đang gửi ${seen.length} kết quả về VIP Studio…`);
    const els = freshOf().filter((el) => seen.includes(urlOf(el)));
    const unique = [...new Map(els.map((el) => [urlOf(el), el])).values()];
    const items = [];
    if (kind === 'image' && site.appends) {
      // Every loaded picture after our message that is new, wherever and however small it is drawn.
      const anchor = anchorEl();
      const others = anchor
        ? [...document.querySelectorAll('img')].filter((o) => !ours(o) && !beforeEls.has(o) && anchor.compareDocumentPosition(o) & Node.DOCUMENT_POSITION_FOLLOWING)
        : [];
      const notes = [];
      for (const el of unique) {
        const big = largest(el, others);
        notes.push(big.note);
        items.push(await collect(el, kind, big.url));
      }
      await beat(task, `Kích thước ảnh: ${notes.join('; ')}`);
    } else for (const el of unique) items.push(await collect(el, kind));
    await bg('result', { id: task.id, items });
    status(`Xong: ${label}`);
  }

  /** The page says the site cut this account off; such a tab must not take jobs. */
  function lockedNote() {
    const text = (document.body.innerText || '').slice(0, 3000);
    if (!TEXT.locked.test(text)) return '';
    return (text.split(/\n/).find((l) => TEXT.locked.test(l)) || 'Tài khoản bị ngắt').trim().slice(0, 160);
  }

  async function loop() {
    while (running) {
      if (busy) return;
      let task = null;
      const locked = lockedNote();
      try {
        const r = await bg('poll', locked ? { site: site.id, client: clientId, state: 'blocked', message: `${site.name} đã ngắt tài khoản này: "${locked}"` } : { site: site.id, client: clientId, state: blocked ? 'blocked' : 'idle' });
        if (locked) {
          status(`${site.name} đã ngắt tài khoản này ("${locked}"). Tab này không nhận việc nữa; hãy liên hệ ${site.name}.`, true);
          await sleep(15_000);
          continue;
        }
        task = r.task;
        if (!task && !/^Xong|^Đã dừng/.test(statusText)) status('Đang chờ việc từ VIP Studio…');
      } catch (e) {
        status(e.message, true);
        await sleep(8000);
        continue;
      }
      if (!task) {
        await sleep(3000);
        continue;
      }
      busy = true;
      try {
        await runTask(task);
      } catch (e) {
        if (e instanceof Stop) status(e.message, true);
        else {
          const kind = e instanceof Fail ? e.kind : 'transient';
          status(`Lỗi: ${e.message}`, true);
          await bg('fail', { id: task.id, kind, message: e.message }).catch(() => {});
        }
      } finally {
        busy = false;
      }
      await sleep(1500);
    }
    if (!busy) status('Đã dừng');
    paint();
  }

  // ---------------- teaching: click the elements once ----------------
  function selectorFor(el) {
    const esc = (v) => CSS.escape(v);
    const unique = (s) => {
      try {
        return document.querySelectorAll(s).length === 1;
      } catch {
        return false;
      }
    };
    if (el.id && !/\d{3,}|:/.test(el.id) && unique(`#${esc(el.id)}`)) return `#${esc(el.id)}`;
    for (const a of ['data-testid', 'aria-label', 'placeholder', 'name', 'data-placeholder']) {
      const v = el.getAttribute(a);
      if (v) {
        const s = `${el.tagName.toLowerCase()}[${a}="${v.replace(/"/g, '\\"')}"]`;
        if (unique(s)) return s;
      }
    }
    const parts = [];
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const same = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [];
      parts.unshift(same.length > 1 ? `${n.tagName.toLowerCase()}:nth-of-type(${same.indexOf(n) + 1})` : n.tagName.toLowerCase());
    }
    return `body > ${parts.join(' > ')}`;
  }

  function clickOnce(message, optional) {
    return new Promise((resolve) => {
      status(`${message}${optional ? ' (Esc để bỏ qua)' : ''}`, true);
      const mark = document.createElement('div');
      mark.style.cssText = 'position:fixed;pointer-events:none;border:2px solid #6d5efc;background:rgba(109,94,252,.12);border-radius:6px;z-index:2147483646;';
      document.documentElement.appendChild(mark);
      const over = (e) => {
        if (ours(e.target)) return;
        const r = e.target.getBoundingClientRect();
        Object.assign(mark.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      };
      const done = (value) => {
        document.removeEventListener('mouseover', over, true);
        document.removeEventListener('click', click, true);
        document.removeEventListener('keydown', key, true);
        mark.remove();
        resolve(value);
      };
      const click = (e) => {
        if (ours(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        const el = e.target.closest('button, [role="button"], textarea, [contenteditable="true"], [role="textbox"], input') || e.target;
        done(selectorFor(el));
      };
      const key = (e) => {
        if (e.key === 'Escape') done(optional ? '' : null);
      };
      document.addEventListener('mouseover', over, true);
      document.addEventListener('click', click, true);
      document.addEventListener('keydown', key, true);
    });
  }

  async function teach() {
    if (busy) return status('Đang làm một việc, dừng xong rồi dạy lại', true);
    const input = await clickOnce('Bấm vào ô nhập prompt', false);
    if (input === null) return status('Đã huỷ dạy vị trí');
    const button = await clickOnce('Bấm vào nút tạo / gửi', false);
    if (button === null) return status('Đã huỷ dạy vị trí');
    const results = await clickOnce('Bấm vào vùng hiện ảnh/video kết quả', true);
    taught = { input, button, results: results || undefined };
    await chrome.storage.local.set({ [KEY]: taught });
    status('Đã lưu vị trí. Bấm Chạy để bắt đầu.');
  }

  chrome.storage.local.get([KEY, RUN]).then((s) => {
    taught = s[KEY] || {};
    status(Object.keys(taught).length ? 'Sẵn sàng (dùng vị trí đã dạy)' : 'Sẵn sàng. Bấm Chạy để nhận prompt từ VIP Studio.');
    if (s[RUN]) {
      running = true;
      paint();
      void loop();
    }
  });
  paint();
})();
