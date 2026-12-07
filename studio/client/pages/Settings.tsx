import { useEffect, useState } from 'react';
import { api, BRIDGE_SITES, desktop, useBridge, type DesktopAccount } from '../api.ts';
import { useApp } from '../App.tsx';
import { Seg } from '../components.tsx';
import { getTheme, lang, setLang, setTheme, t, type Theme } from '../i18n.ts';

interface ProviderSettingsView {
  enabled: boolean;
  credentialCount: number;
  credentialHints: string[];
  concurrency: number;
  perCredential: number;
  startGapMs: number;
  maxAttempts: number;
  accountGapMs?: number;
  accountDailyMax?: number;
  extraModels: { id: string; kind: 'image' | 'video' | 'audio' | 'text' }[];
}

interface SettingsView {
  outputDir: string;
  llm: { provider: string; model: string } | null;
  apiKey: string;
  providers: Record<string, ProviderSettingsView>;
}

const HELP: Record<string, string> = {
  gemini: t('API key Google AI Studio (aistudio.google.com/apikey). Mỗi dòng một key.'),
  openai: t('API key OpenAI (platform.openai.com). Mỗi dòng một key.'),
  xai: t('API key xAI (console.x.ai). Mỗi dòng một key.'),
};

/** Meta AI / Google Flow accounts signed in inside the desktop app, one window (and saved sign-in) each. */
function AccountsPanel() {
  const { toast } = useApp();
  const bridge = useBridge();
  const [list, setList] = useState<DesktopAccount[]>([]);
  const [site, setSite] = useState<'meta' | 'flow'>('meta');
  const [name, setName] = useState('');
  useEffect(() => {
    if (!desktop) return;
    const load = () => desktop!.accounts.list().then(setList).catch(() => {});
    load();
    const h = setInterval(load, 4000);
    return () => clearInterval(h);
  }, []);
  const act = (p: Promise<DesktopAccount[]>) => p.then(setList).catch((e: Error) => toast(e.message, true));

  return (
    <div className="panel stack">
      <h2 style={{ margin: 0 }}>{t('Tài khoản Meta AI / Google Flow trong app')}</h2>
      {!desktop ? (
        <div className="hint">
          {t('Chỉ có trong app desktop VIP Studio. Trên trình duyệt, dùng tiện ích Chrome (thư mục studio/extension); muốn nhiều tài khoản thì mở mỗi tài khoản trong một hồ sơ Chrome riêng, mỗi hồ sơ cài tiện ích.')}
        </div>
      ) : (
        <>
          <div className="hint">
            {t('Mỗi tài khoản mở trong một cửa sổ riêng với phiên đăng nhập riêng. Bạn tự đăng nhập trong cửa sổ đó (app không lưu mật khẩu). Hàng đợi chia việc cho mọi tài khoản đang mở: 5 tài khoản thì chạy 5 việc cùng lúc. Gặp CAPTCHA hay báo hết lượt, cửa sổ đó dừng, hiện lên và chờ bạn.')}
          </div>
          {list.map((a) => {
            const c = bridge?.[a.site]?.clients.find((x) => x.id === a.client);
            const st = !a.open ? t('Đã đóng') : !c?.connected ? t('Đang mở trang / chờ đăng nhập') : c.state === 'blocked' ? t('Dừng chờ bạn: {message}', { message: c.message ?? '' }) : c.working ? t('Đang tạo') : t('Sẵn sàng');
            return (
              <div className="row" key={a.id} style={{ gap: 8 }}>
                <span className={`dot ${a.open && c?.connected && c.state !== 'blocked' ? 'on' : ''}`} />
                <b style={{ minWidth: 140 }}>{a.name}</b>
                <span className="hint" style={{ minWidth: 90 }}>{BRIDGE_SITES[a.site].name}</span>
                <span className="hint" style={{ flex: 1 }}>{st}</span>
                <button className="btn sm" onClick={() => act(desktop!.accounts.open(a.id))}>{a.open ? t('Hiện cửa sổ') : t('Mở')}</button>
                {a.open && <button className="btn sm" onClick={() => act(desktop!.accounts.close(a.id))}>{t('Đóng')}</button>}
                <button
                  className="btn sm"
                  onClick={() => {
                    const n = prompt(t('Tên mới'), a.name);
                    if (n) act(desktop!.accounts.rename(a.id, n));
                  }}
                >
                  {t('Đổi tên')}
                </button>
                <button className="btn sm danger" onClick={() => confirm(t('Xóa tài khoản "{name}" khỏi app? Thông tin đăng nhập lưu trong cửa sổ đó cũng bị xóa.', { name: a.name })) && act(desktop!.accounts.remove(a.id))}>
                  {t('Xóa')}
                </button>
              </div>
            );
          })}
          <div className="row">
            <select value={site} onChange={(e) => setSite(e.target.value as 'meta' | 'flow')} style={{ width: 'auto', flex: '0 0 auto' }}>
              <option value="meta">Meta AI</option>
              <option value="flow">Google Flow</option>
            </select>
            <input type="text" placeholder={t('Tên gợi nhớ, vd. Muse 1')} value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
            <button
              className="btn primary"
              onClick={() => {
                act(desktop!.accounts.add(site, name));
                setName('');
              }}
            >
              {t('Thêm tài khoản')}
            </button>
          </div>
          <div className="hint">{t('Lưu ý: tự động hoá trang web có thể trái điều khoản của Meta/Google và tài khoản có thể bị giới hạn. Google có thể từ chối đăng nhập trong cửa sổ của app; khi đó dùng tiện ích Chrome cho Flow.')}</div>
        </>
      )}
    </div>
  );
}

function BridgeInfo({ site }: { site: 'flow' | 'meta' | 'muse' }) {
  const b = useBridge()?.[site];
  const info = BRIDGE_SITES[site];
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="hint">
        {t('Chạy bằng tài khoản {name} của bạn trong Chrome, qua tiện ích VIP Studio (thư mục studio/extension). Mở {url}, đăng nhập, bấm Chạy trên bảng VIP Studio ở góc trang. Gặp CAPTCHA hoặc báo giới hạn, tiện ích dừng và chờ bạn.', { name: info.name, url: info.url })}
      </div>
      <div className="cred">
        <span className={`dot ${b?.connected && b.state !== 'blocked' ? 'on' : ''}`} />
        {!b ? t('Đang kiểm tra…') : !b.connected ? t('Chưa có tab Chrome hay tài khoản trong app nào đang chạy') : b.state === 'blocked' ? t('Đang dừng chờ bạn: {message}', { message: b.message ?? '' }) : t('{n} tab/tài khoản đang chạy', { n: b.clients.filter((c) => c.connected).length })}
        {b && (b.waiting > 0 || b.working > 0) && <span className="hint">{t('{waiting} chờ · {working} đang làm', { waiting: b.waiting, working: b.working })}</span>}
      </div>
    </div>
  );
}

function ProviderCard({ id, label, needsCredential, s, onSaved }: { id: string; label: string; needsCredential: boolean; s: ProviderSettingsView; onSaved: (v: SettingsView) => void }) {
  const { toast, queue, refreshMeta } = useApp();
  const [draft, setDraft] = useState(s);
  const [creds, setCreds] = useState('');
  const [extra, setExtra] = useState(s.extraModels.map((m) => `${m.kind}:${m.id}`).join('\n'));
  useEffect(() => setDraft(s), [s]);
  const live = queue.state.credentials[id] ?? [];

  const save = async (mode?: 'replace' | 'add' | 'clear') => {
    // Keys pasted in the box are added by the main Save button too; skipping them silently lost the key.
    const credMode = mode ?? (creds.trim() ? 'add' : undefined);
    const lines = creds.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const extraModels = extra
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [kind, ...rest] = l.split(':');
        return rest.length ? { kind: kind.trim(), id: rest.join(':').trim() } : { kind: 'image', id: l };
      });
    try {
      const v = await api.put<SettingsView>('/api/settings', {
        providers: {
          [id]: {
            enabled: draft.enabled,
            concurrency: draft.concurrency,
            perCredential: draft.perCredential,
            startGapMs: draft.startGapMs,
            maxAttempts: draft.maxAttempts,
            ...(id.endsWith('-web') ? { accountGapMs: draft.accountGapMs ?? 0, accountDailyMax: draft.accountDailyMax ?? 0 } : {}),
            extraModels,
            ...(credMode === 'replace' ? { credentials: lines } : credMode === 'add' ? { addCredentials: lines } : credMode === 'clear' ? { credentials: [] } : {}),
          },
        },
      });
      setCreds('');
      onSaved(v);
      refreshMeta();
      toast(t('Đã lưu'));
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const num = (k: keyof ProviderSettingsView, label: string, min = 1, step = 1) => (
    <label className="field">
      {t(label)}
      <input type="number" min={min} step={step} value={draft[k] as number} onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value) })} />
    </label>
  );

  return (
    <div className="panel stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>{label}</h2>
        <label className="check">
          <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /> {t('Bật')}
        </label>
      </div>
      {(id === 'flow-web' || id === 'meta-web' || id === 'muse-web') && <BridgeInfo site={id === 'flow-web' ? 'flow' : id === 'meta-web' ? 'meta' : 'muse'} />}
      {needsCredential && (
        <>
          <div className="hint">{HELP[id] ?? t('Thông tin xác thực cho adapter này, mỗi dòng một giá trị. Hàng đợi tự xoay vòng giữa các giá trị.')}</div>
          {s.credentialCount > 0 && (
            <div className="stack" style={{ gap: 4 }}>
              {s.credentialHints.map((h, i) => {
                const st = live[i];
                return (
                  <div className="cred" key={h + i}>
                    <span className={`dot ${st && !st.disabled && !st.coolingDownMs ? 'on' : ''}`} />
                    {h}
                    <span className="hint">
                      {st?.disabled ? t('bị từ chối: {error}', { error: st.lastError ?? '' }) : st?.coolingDownMs ? t('đang nghỉ {n}s', { n: Math.ceil(st.coolingDownMs / 1000) }) : st ? t('{used} lượt · {active} đang chạy', { used: st.used, active: st.active }) : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <textarea value={creds} onChange={(e) => setCreds(e.target.value)} placeholder={s.credentialCount ? t('{n} giá trị đã lưu. Nhập để thêm hoặc thay thế.', { n: s.credentialCount }) : t('Dán key, mỗi dòng một key')} style={{ minHeight: 70 }} />
          <div className="row">
            <button className="btn sm" disabled={!creds.trim()} onClick={() => save('add')}>
              {t('Thêm')}
            </button>
            <button className="btn sm" disabled={!creds.trim()} onClick={() => save('replace')}>
              {t('Thay toàn bộ')}
            </button>
            {s.credentialCount > 0 && (
              <button className="btn sm danger" onClick={() => confirm(t('Xoá mọi key của nhà cung cấp này?')) && save('clear')}>
                {t('Xoá hết')}
              </button>
            )}
          </div>
        </>
      )}
      <div className="fields">
        {num('concurrency', 'Luồng song song')}
        {num('perCredential', 'Luồng / key')}
        {num('startGapMs', 'Giãn cách (ms)', 0, 100)}
        {num('maxAttempts', 'Số lần thử')}
      </div>
      {id.endsWith('-web') && (
        <>
          <div className="fields">
            <label className="field">
              {t('Nghỉ giữa 2 job / tài khoản (phút)')}
              <input type="number" min={0} step={1} value={Math.round((draft.accountGapMs ?? 0) / 60_000)} onChange={(e) => setDraft({ ...draft, accountGapMs: Math.max(0, Number(e.target.value)) * 60_000 })} />
            </label>
            <label className="field">
              {t('Tối đa job / tài khoản / 24 giờ')}
              <input type="number" min={0} step={1} value={draft.accountDailyMax ?? 0} onChange={(e) => setDraft({ ...draft, accountDailyMax: Math.max(0, Number(e.target.value)) })} />
            </label>
          </div>
          <p className="hint">{t('Tự động hoá trang web có thể khiến tài khoản bị khoá (Muse đã ngắt 2/5 tài khoản khi thử). Dùng ít, chậm; 0 = không giới hạn.')}</p>
        </>
      )}
      {id !== 'local' && id !== 'mock' && (
        <label className="field">
          <span>
            {t('Model mới tự thêm')} ({t('mỗi dòng')} <code>image:model-id</code>, <code>video:model-id</code>, <code>audio:model-id</code> {t('cho giọng đọc hoặc')} <code>text:model-id</code> {t('cho trợ lý viết prompt')})
          </span>
          <textarea value={extra} onChange={(e) => setExtra(e.target.value)} style={{ minHeight: 50 }} placeholder="video:veo-4.0-generate-preview" />
        </label>
      )}
      <div>
        <button className="btn primary sm" onClick={() => save()}>
          {t('Lưu thiết lập')}
        </button>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const { meta, toast, refreshMeta } = useApp();
  const [s, setS] = useState<SettingsView | null>(null);
  const [out, setOut] = useState('');
  const [show, setShow] = useState(false);

  useEffect(() => {
    void api.get<SettingsView>('/api/settings').then((v) => {
      setS(v);
      setOut(v.outputDir);
    });
  }, []);

  if (!s || !meta) return <div className="empty">{t('Đang tải…')}</div>;
  const origin = location.port === '5173' ? `${location.protocol}//${location.hostname}:8787` : location.origin;
  const curl = `curl -X POST ${origin}/api/v1/batches \\
  -H "X-API-Key: ${show ? s.apiKey : '<API_KEY>'}" -H "Content-Type: application/json" \\
  -d '{"prompts":["@Luna trên sân thượng lúc hoàng hôn [8s]","@Luna quay lại nhìn máy quay"],
       "mode":"chain","concat":true,
       "video":{"provider":"gemini","model":"veo-3.1-fast-generate-preview","params":{"aspectRatio":"16:9"}},
       "callbackUrl":"https://n8n.example.com/webhook/studio"}'`;

  return (
    <>
      <h1>{t('Cài đặt & API')}</h1>
      <p className="sub">
        {t('Dữ liệu lưu tại')} <code>{meta.dataDir}</code>. {t('Key được lưu trong máy tại thư mục')} <code>state</code> {t('(chỉ tài khoản của bạn đọc được).')}
      </p>
      <div className="stack">
        <AppearancePanel />
        <div className="panel stack">
          <h2 style={{ margin: 0 }}>{t('Thư mục đầu ra')}</h2>
          <div className="row">
            <input type="text" value={out} onChange={(e) => setOut(e.target.value)} style={{ flex: 1 }} />
            <button
              className="btn"
              onClick={() =>
                api
                  .put<SettingsView>('/api/settings', { outputDir: out })
                  .then((v) => {
                    setS(v);
                    refreshMeta();
                    toast(t('Đã đổi thư mục đầu ra'));
                  })
                  .catch((e) => toast(e.message, true))
              }
            >
              {t('Lưu')}
            </button>
          </div>
        </div>
        <LlmPanel s={s} onSaved={setS} />
        <AccountsPanel />
        <div className="cards" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))' }}>
          {meta.providers.map((p) =>
            s.providers[p.id] ? <ProviderCard key={p.id} id={p.id} label={p.label} needsCredential={p.needsCredential} s={s.providers[p.id]} onSaved={setS} /> : null,
          )}
        </div>
        <div className="panel stack">
          <h2 style={{ margin: 0 }}>{t('Webhook API (n8n, Make, Zapier, script, AI agent)')}</h2>
          <div className="hint">
            {t('Gửi lô qua')} <code>POST /api/v1/batches</code>{t(', xem tiến độ ở')} <code>GET /api/v1/batches/:id</code>{t(', hoặc đặt')} <code>callbackUrl</code> {t('để studio tự gọi lại khi xong (ký')} <code>X-Studio-Signature</code>{' '}
            {t('HMAC-SHA256 bằng API key). Mặc định server chỉ nghe trên 127.0.0.1; muốn máy khác gọi vào thì chạy với')} <code>STUDIO_HOST=0.0.0.0</code>.
          </div>
          <div className="row">
            <input type="text" readOnly value={show ? s.apiKey : '•'.repeat(32)} style={{ flex: 1, fontFamily: 'monospace' }} />
            <button className="btn sm" onClick={() => setShow(!show)}>
              {show ? t('Ẩn') : t('Hiện')}
            </button>
            <button className="btn sm" onClick={() => navigator.clipboard?.writeText(s.apiKey).then(() => toast(t('Đã sao chép')))}>
              {t('Sao chép')}
            </button>
            <button
              className="btn sm danger"
              onClick={() =>
                confirm(t('Tạo key mới? Các tích hợp đang dùng key cũ sẽ ngừng hoạt động.')) &&
                api.post<{ apiKey: string }>('/api/settings/rotate-api-key').then((r) => setS({ ...s, apiKey: r.apiKey }))
              }
            >
              {t('Tạo key mới')}
            </button>
          </div>
          <pre className="code">{curl}</pre>
        </div>
      </div>
    </>
  );
}

/** Which language model the prompt assistant uses. "Tự chọn" = first provider with a key. */
function LlmPanel({ s, onSaved }: { s: SettingsView; onSaved: (v: SettingsView) => void }) {
  const { meta, toast, refreshMeta } = useApp();
  const options = meta!.providers.flatMap((p) => p.models.filter((m) => m.kind === 'text').map((m) => ({ value: `${p.id}|${m.id}`, label: `${p.label.split(' (')[0]} · ${m.label}` })));
  const value = s.llm ? `${s.llm.provider}|${s.llm.model}` : '';
  const cur = meta!.llm.current;
  const save = (v: string) => {
    const [provider, ...rest] = v.split('|');
    api
      .put<SettingsView>('/api/settings', { llm: v ? { provider, model: rest.join('|') } : null })
      .then((r) => {
        onSaved(r);
        refreshMeta();
        toast(t('Đã lưu'));
      })
      .catch((e) => toast(e.message, true));
  };
  return (
    <div className="panel stack">
      <h2 style={{ margin: 0 }}>{t('Trợ lý viết prompt')}</h2>
      <div className="hint">
        {t('LLM dùng để viết prompt từ ý tưởng (trang Tạo hàng loạt và')} <code>POST /api/v1/prompts/write</code>
        {t('). Dùng chung key và giới hạn luồng với nhà cung cấp đó.')}
      </div>
      <div className="row">
        <select value={value} onChange={(e) => save(e.target.value)} style={{ flex: 1 }}>
          <option value="">{t('Tự chọn (nhà cung cấp đầu tiên đã có key)')}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      <div className="hint">{cur ? t('Đang dùng: {provider} · {model}', { provider: cur.provider, model: cur.model }) : t('Chưa dùng được: thêm API key Gemini hoặc OpenAI bên dưới.')}</div>
    </div>
  );
}

/** Language and theme, kept in this browser. */
function AppearancePanel() {
  const [theme, setThemeState] = useState<Theme>(getTheme);
  return (
    <div className="panel stack">
      <h2 style={{ margin: 0 }}>{t('Giao diện')}</h2>
      <div className="row" style={{ flexWrap: 'wrap', gap: 18 }}>
        <div className="stack" style={{ gap: 4 }}>
          <span className="hint">{t('Ngôn ngữ')}</span>
          <Seg
            value={lang}
            onChange={setLang}
            options={[
              ['vi', 'Tiếng Việt'],
              ['en', 'English'],
            ]}
          />
        </div>
        <div className="stack" style={{ gap: 4 }}>
          <span className="hint">{t('Màu nền')}</span>
          <Seg
            value={theme}
            onChange={(v) => {
              setTheme(v);
              setThemeState(v);
            }}
            options={[
              ['auto', t('Theo hệ thống')],
              ['light', t('Sáng')],
              ['dark', t('Tối')],
            ]}
          />
        </div>
      </div>
      {lang === 'en' && <div className="hint">{t('Bản tiếng Anh mới dịch khung ứng dụng, Hàng đợi và Cài đặt; các trang khác vẫn hiện tiếng Việt.')}</div>}
    </div>
  );
}
