import { useEffect, useMemo, useState } from 'react';
import { api, fileUrl, type Job, type ModelInfo } from '../api.ts';
import { useApp } from '../App.tsx';
import { JobTable, Seg } from '../components.tsx';
import { voiceLines } from '../../server/voice.ts';
import { parseSrt } from '../../server/srt.ts';

const PREF = 'voice.prefs';

interface Prefs {
  provider: string;
  model: string;
  voice: string;
  speed: number;
  style: string;
  split: 'line' | 'sentence';
  join: boolean;
  gap: number;
}

function loadPrefs(): Partial<Prefs> {
  try {
    return JSON.parse(localStorage.getItem(PREF) ?? '{}');
  } catch {
    return {};
  }
}

/**
 * Adds the joined voice-over (and its subtitles, when the timeline has none yet) to the Timeline project kept in
 * this browser. The Timeline page picks it up next time it opens.
 */
async function sendToTimeline(mp3: string, srt?: string) {
  const info = await api.get<{ duration: number }>(`/api/probe?path=${encodeURIComponent(mp3)}`);
  const raw = localStorage.getItem('timeline.v1');
  const store = raw ? JSON.parse(raw) : { project: { clips: [], audio: [], subtitles: [], transition: { type: 'none', duration: 0.5 }, aspectRatio: '16:9', size: 1080, fontSize: 18, burnSubtitles: true }, library: [] };
  const id = () => Math.random().toString(36).slice(2, 9);
  const name = mp3.split('/').pop()!;
  if (!store.library.some((l: { path: string }) => l.path === mp3)) store.library.push({ path: mp3, name, kind: 'audio', duration: info.duration, hasAudio: true });
  store.project.audio.push({ id: id(), src: mp3, start: 0, in: 0, length: 0, volume: 1, duration: info.duration });
  let addedSubs = 0;
  if (srt && !store.project.subtitles.length) {
    const text = await (await fetch(fileUrl(srt))).text();
    store.project.subtitles = parseSrt(text).map((c) => ({ ...c, id: id() }));
    addedSubs = store.project.subtitles.length;
  }
  localStorage.setItem('timeline.v1', JSON.stringify(store));
  return addedSubs;
}

export function VoicePage() {
  const { meta, queue, toast, go } = useApp();
  const providers = useMemo(() => meta!.providers.filter((p) => p.models.some((m) => m.kind === 'audio')), [meta]);
  const saved = useMemo(loadPrefs, []);
  const firstReal = providers.find((p) => p.id !== 'mock') ?? providers[0];
  const [provider, setProvider] = useState(providers.some((p) => p.id === saved.provider) ? saved.provider! : (firstReal?.id ?? ''));
  const models = providers.find((p) => p.id === provider)?.models.filter((m) => m.kind === 'audio') ?? [];
  const [modelId, setModelId] = useState(saved.model ?? '');
  const model: ModelInfo | undefined = models.find((m) => m.id === modelId) ?? models[0];
  const [voice, setVoice] = useState(saved.voice ?? '');
  const [speed, setSpeed] = useState(saved.speed ?? 1);
  const [style, setStyle] = useState(saved.style ?? '');
  const [split, setSplit] = useState<'line' | 'sentence'>(saved.split ?? 'line');
  const [join, setJoin] = useState(saved.join ?? true);
  const [gap, setGap] = useState(saved.gap ?? 0.3);
  const [text, setText] = useState('');
  const [batchId, setBatchId] = useState('');

  const voices = model?.voices ?? [];
  const pickedVoice = voices.includes(voice) ? voice : (voices[0] ?? '');
  const lines = useMemo(() => voiceLines({ provider, model: model?.id ?? '', text, split }, model?.maxChars ?? 4000), [text, split, model, provider]);

  useEffect(() => {
    try {
      localStorage.setItem(PREF, JSON.stringify({ provider, model: model?.id, voice: pickedVoice, speed, style, split, join, gap }));
    } catch {
      /* private mode */
    }
  }, [provider, model, pickedVoice, speed, style, split, join, gap]);

  const cred = queue.state.credentials[provider];
  const noKey = providers.find((p) => p.id === provider)?.needsCredential && !cred?.length;

  const run = async () => {
    try {
      const r = await api.post<{ batchId: string; lines: number; jobs: Job[] }>('/api/voice', {
        provider,
        model: model?.id,
        text,
        split,
        voice: pickedVoice || undefined,
        speed: model?.speeds ? speed : undefined,
        style: model?.supportsStyle ? style : undefined,
        join,
        gap,
      });
      setBatchId(r.batchId);
      toast(`Đã thêm ${r.lines} đoạn đọc${r.jobs.length > r.lines ? ' và 1 job ghép' : ''}`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const jobs = batchId ? queue.jobs.filter((j) => j.batchId === batchId).sort((a, b) => a.index - b.index) : [];
  const joined = jobs.find((j) => j.kind === 'tool' && j.status === 'done');
  const mp3 = joined?.outputs.find((o) => /\.mp3$/i.test(o));
  const srt = joined?.outputs.find((o) => /\.srt$/i.test(o));

  return (
    <>
      <h1>Voice Studio</h1>
      <p className="sub">Chuyển văn bản thành giọng đọc, mỗi dòng một đoạn, chạy trong hàng đợi với key của bạn. Ghép lại thành một tệp mp3 kèm phụ đề .srt khớp độ dài thật.</p>
      <div className="grid-2">
        <div className="panel stack">
          {!providers.length ? (
            <div className="hint">Chưa có nhà cung cấp nào có model giọng đọc.</div>
          ) : (
            <>
              <div className="fields">
                <label className="field">
                  Nhà cung cấp
                  <select value={provider} onChange={(e) => setProvider(e.target.value)}>
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Model
                  <select value={model?.id ?? ''} onChange={(e) => setModelId(e.target.value)}>
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
                {voices.length > 0 && (
                  <label className="field">
                    Giọng
                    <select value={pickedVoice} onChange={(e) => setVoice(e.target.value)}>
                      {voices.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {model?.speeds && (
                  <label className="field">
                    Tốc độ ({speed.toFixed(2)}×)
                    <input type="range" min={0.5} max={2} step={0.05} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
                  </label>
                )}
              </div>
              {noKey && <div className="hint" style={{ color: 'var(--warn)' }}>Chưa có key cho nhà cung cấp này: thêm trong Cài đặt & API.</div>}
              {model?.supportsStyle && (
                <label className="field">
                  Cách đọc (tuỳ chọn)
                  <input type="text" value={style} onChange={(e) => setStyle(e.target.value)} placeholder="Giọng kể chuyện ấm áp, chậm rãi" />
                </label>
              )}
              <label className="field">
                Nội dung
                <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Ngày xửa ngày xưa, ở một ngôi làng nhỏ ven sông…\nMỗi dòng là một đoạn đọc riêng.'} />
              </label>
              <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
                <Seg
                  value={split}
                  onChange={setSplit}
                  options={[
                    ['line', 'Mỗi dòng một đoạn'],
                    ['sentence', 'Mỗi câu một đoạn'],
                  ]}
                />
                <label className="btn sm">
                  Mở .txt / .srt
                  <input
                    type="file"
                    hidden
                    accept=".txt,.srt,text/plain"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const raw = await f.text();
                      // From a subtitle file, read its lines (one clip per subtitle line).
                      setText(/-->/.test(raw) ? parseSrt(raw).map((c) => c.text).join('\n') : raw);
                      e.target.value = '';
                    }}
                  />
                </label>
                <span className="hint">
                  {lines.length} đoạn · {text.length.toLocaleString()} ký tự
                </span>
              </div>
              <div className="row" style={{ gap: 12 }}>
                <label className="check">
                  <input type="checkbox" checked={join} onChange={(e) => setJoin(e.target.checked)} /> Ghép thành một tệp + phụ đề
                </label>
                {join && (
                  <label className="row" style={{ gap: 6 }}>
                    <span className="hint">nghỉ giữa đoạn (giây)</span>
                    <input type="number" min={0} max={5} step={0.1} value={gap} style={{ width: 70 }} onChange={(e) => setGap(Number(e.target.value))} />
                  </label>
                )}
              </div>
              <button className="btn primary" disabled={!lines.length || !model} onClick={run}>
                Đọc {lines.length > 0 ? `${lines.length} đoạn` : ''}
              </button>
            </>
          )}
        </div>
        <div className="panel stack">
          {!batchId ? (
            <div className="empty">Kết quả sẽ hiện ở đây.</div>
          ) : (
            <>
              {mp3 && (
                <div className="stack" style={{ gap: 8 }}>
                  <strong>Bản ghép</strong>
                  <audio src={fileUrl(mp3)} controls style={{ width: '100%' }} />
                  <div className="row">
                    <a className="btn sm" href={fileUrl(mp3)} download>
                      Tải mp3
                    </a>
                    {srt && (
                      <a className="btn sm" href={fileUrl(srt)} download>
                        Tải .srt
                      </a>
                    )}
                    <button
                      className="btn sm"
                      onClick={async () => {
                        try {
                          const subs = await sendToTimeline(mp3, srt);
                          toast(`Đã thêm vào Timeline${subs ? ` cùng ${subs} dòng phụ đề` : ''}`);
                          go('timeline');
                        } catch (e) {
                          toast((e as Error).message, true);
                        }
                      }}
                    >
                      Đưa vào Timeline
                    </button>
                  </div>
                </div>
              )}
              <JobTable jobs={jobs} compact />
            </>
          )}
        </div>
      </div>
    </>
  );
}
