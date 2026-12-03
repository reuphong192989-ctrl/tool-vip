const $ = (id) => document.getElementById(id);
const out = (text, cls = '') => {
  $('out').textContent = text;
  $('out').className = cls;
};

chrome.storage.local.get(['studioUrl', 'apiKey']).then((s) => {
  $('url').value = s.studioUrl || 'http://127.0.0.1:8787';
  $('key').value = s.apiKey || '';
});

$('save').onclick = async () => {
  await chrome.storage.local.set({ studioUrl: $('url').value.trim() || 'http://127.0.0.1:8787', apiKey: $('key').value.trim() });
  out('Đã lưu.', 'ok');
};

$('test').onclick = async () => {
  await $('save').onclick();
  out('Đang kiểm tra…');
  chrome.runtime.sendMessage({ type: 'status' }, (r) => {
    if (!r?.ok) return out(r?.error || 'Không kết nối được', 'bad');
    const name = { flow: 'Google Flow', meta: 'Meta AI', muse: 'Muse' };
    const lines = Object.entries(r.data).map(([site, s]) => {
      const tab = s.connected ? (s.state === 'blocked' ? `đang dừng chờ bạn${s.message ? `: ${s.message}` : ''}` : 'có tab đang chạy') : 'chưa có tab nào bấm Chạy';
      return `${name[site]}: ${tab}; ${s.waiting} việc chờ, ${s.working} đang làm`;
    });
    out(`Kết nối VIP Studio được.\n${lines.join('\n')}`, 'ok');
  });
};
