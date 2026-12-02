import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { useApp } from '../App.tsx';

interface ProviderSettingsView {
  enabled: boolean;
  credentialCount: number;
  credentialHints: string[];
  concurrency: number;
  perCredential: number;
  startGapMs: number;
  maxAttempts: number;
  extraModels: { id: string; kind: 'image' | 'video' | 'audio' | 'text' }[];
}

interface SettingsView {
  outputDir: string;
  llm: { provider: string; model: string } | null;
  apiKey: string;
  providers: Record<string, ProviderSettingsView>;
}

const HELP: Record<string, string> = {
  gemini: 'API key Google AI Studio (aistudio.google.com/apikey). Mỗi dòng một key.',
  openai: 'API key OpenAI (platform.openai.com). Mỗi dòng một key.',
  xai: 'API key xAI (console.x.ai). Mỗi dòng một key.',
};

function ProviderCard({ id, label, needsCredential, s, onSaved }: { id: string; label: string; needsCredential: boolean; s: ProviderSettingsView; onSaved: (v: SettingsView) => void }) {
  const { toast, queue, refreshMeta } = useApp();
  const [draft, setDraft] = useState(s);
  const [creds, setCreds] = useState('');
  const [extra, setExtra] = useState(s.extraModels.map((m) => `${m.kind}:${m.id}`).join('\n'));
  useEffect(() => setDraft(s), [s]);
  const live = queue.state.credentials[id] ?? [];

  const save = async (credMode?: 'replace' | 'add' | 'clear') => {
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
            extraModels,
            ...(credMode === 'replace' ? { credentials: lines } : credMode === 'add' ? { addCredentials: lines } : credMode === 'clear' ? { credentials: [] } : {}),
          },
        },
      });
      setCreds('');
      onSaved(v);
      refreshMeta();
      toast('Đã lưu');
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const num = (k: keyof ProviderSettingsView, label: string, min = 1, step = 1) => (
    <label className="field">
      {label}
      <input type="number" min={min} step={step} value={draft[k] as number} onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value) })} />
    </label>
  );

  return (
    <div className="panel stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>{label}</h2>
        <label className="check">
          <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /> Bật
        </label>
      </div>
      {needsCredential && (
        <>
          <div className="hint">{HELP[id] ?? 'Thông tin xác thực cho adapter này, mỗi dòng một giá trị. Hàng đợi tự xoay vòng giữa các giá trị.'}</div>
          {s.credentialCount > 0 && (
            <div className="stack" style={{ gap: 4 }}>
              {s.credentialHints.map((h, i) => {
                const st = live[i];
                return (
                  <div className="cred" key={h + i}>
                    <span className={`dot ${st && !st.disabled && !st.coolingDownMs ? 'on' : ''}`} />
                    {h}
                    <span className="hint">
                      {st?.disabled ? `bị từ chối: ${st.lastError ?? ''}` : st?.coolingDownMs ? `đang nghỉ ${Math.ceil(st.coolingDownMs / 1000)}s` : st ? `${st.used} lượt · ${st.active} đang chạy` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <textarea value={creds} onChange={(e) => setCreds(e.target.value)} placeholder={s.credentialCount ? `${s.credentialCount} giá trị đã lưu. Nhập để thêm hoặc thay thế.` : 'Dán key, mỗi dòng một key'} style={{ minHeight: 70 }} />
          <div className="row">
            <button className="btn sm" disabled={!creds.trim()} onClick={() => save('add')}>
              Thêm
            </button>
            <button className="btn sm" disabled={!creds.trim()} onClick={() => save('replace')}>
              Thay toàn bộ
            </button>
            {s.credentialCount > 0 && (
              <button className="btn sm danger" onClick={() => confirm('Xoá mọi key của nhà cung cấp này?') && save('clear')}>
                Xoá hết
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
      {id !== 'local' && id !== 'mock' && (
        <label className="field">
          <span>
            Model mới tự thêm (mỗi dòng <code>image:model-id</code>, <code>video:model-id</code>, <code>audio:model-id</code> cho giọng đọc hoặc <code>text:model-id</code> cho trợ lý viết prompt)
          </span>
          <textarea value={extra} onChange={(e) => setExtra(e.target.value)} style={{ minHeight: 50 }} placeholder="video:veo-4.0-generate-preview" />
        </label>
      )}
      <div>
        <button className="btn primary sm" onClick={() => save()}>
          Lưu thiết lập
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

  if (!s || !meta) return <div className="empty">Đang tải…</div>;
  const origin = location.port === '5173' ? `${location.protocol}//${location.hostname}:8787` : location.origin;
  const curl = `curl -X POST ${origin}/api/v1/batches \\
  -H "X-API-Key: ${show ? s.apiKey : '<API_KEY>'}" -H "Content-Type: application/json" \\
  -d '{"prompts":["@Luna trên sân thượng lúc hoàng hôn [8s]","@Luna quay lại nhìn máy quay"],
       "mode":"chain","concat":true,
       "video":{"provider":"gemini","model":"veo-3.1-fast-generate-preview","params":{"aspectRatio":"16:9"}},
       "callbackUrl":"https://n8n.example.com/webhook/studio"}'`;

  return (
    <>
      <h1>Cài đặt & API</h1>
      <p className="sub">Dữ liệu lưu tại <code>{meta.dataDir}</code>. Key được lưu trong máy tại thư mục <code>state</code> (chỉ tài khoản của bạn đọc được).</p>
      <div className="stack">
        <div className="panel stack">
          <h2 style={{ margin: 0 }}>Thư mục đầu ra</h2>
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
                    toast('Đã đổi thư mục đầu ra');
                  })
                  .catch((e) => toast(e.message, true))
              }
            >
              Lưu
            </button>
          </div>
        </div>
        <LlmPanel s={s} onSaved={setS} />
        <div className="cards" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))' }}>
          {meta.providers.map((p) =>
            s.providers[p.id] ? <ProviderCard key={p.id} id={p.id} label={p.label} needsCredential={p.needsCredential} s={s.providers[p.id]} onSaved={setS} /> : null,
          )}
        </div>
        <div className="panel stack">
          <h2 style={{ margin: 0 }}>Webhook API (n8n, Make, Zapier, script, AI agent)</h2>
          <div className="hint">
            Gửi lô qua <code>POST /api/v1/batches</code>, xem tiến độ ở <code>GET /api/v1/batches/:id</code>, hoặc đặt <code>callbackUrl</code> để studio tự gọi lại khi xong (ký <code>X-Studio-Signature</code> HMAC-SHA256 bằng API key). Mặc định server chỉ nghe trên 127.0.0.1; muốn máy khác gọi vào thì chạy với <code>STUDIO_HOST=0.0.0.0</code>.
          </div>
          <div className="row">
            <input type="text" readOnly value={show ? s.apiKey : '•'.repeat(32)} style={{ flex: 1, fontFamily: 'monospace' }} />
            <button className="btn sm" onClick={() => setShow(!show)}>
              {show ? 'Ẩn' : 'Hiện'}
            </button>
            <button className="btn sm" onClick={() => navigator.clipboard?.writeText(s.apiKey).then(() => toast('Đã sao chép'))}>
              Sao chép
            </button>
            <button
              className="btn sm danger"
              onClick={() =>
                confirm('Tạo key mới? Các tích hợp đang dùng key cũ sẽ ngừng hoạt động.') &&
                api.post<{ apiKey: string }>('/api/settings/rotate-api-key').then((r) => setS({ ...s, apiKey: r.apiKey }))
              }
            >
              Tạo key mới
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
        toast('Đã lưu');
      })
      .catch((e) => toast(e.message, true));
  };
  return (
    <div className="panel stack">
      <h2 style={{ margin: 0 }}>Trợ lý viết prompt</h2>
      <div className="hint">LLM dùng để viết prompt từ ý tưởng (trang Tạo hàng loạt và <code>POST /api/v1/prompts/write</code>). Dùng chung key và giới hạn luồng với nhà cung cấp đó.</div>
      <div className="row">
        <select value={value} onChange={(e) => save(e.target.value)} style={{ flex: 1 }}>
          <option value="">Tự chọn (nhà cung cấp đầu tiên đã có key)</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      <div className="hint">{cur ? `Đang dùng: ${cur.provider} · ${cur.model}` : 'Chưa dùng được: thêm API key Gemini hoặc OpenAI bên dưới.'}</div>
    </div>
  );
}
