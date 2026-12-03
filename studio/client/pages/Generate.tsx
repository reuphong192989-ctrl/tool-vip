import { useEffect, useMemo, useState } from 'react';
import { api, countPrompts, rowOfFile, type Character, type Job, type ModelInfo, type ProviderMeta, type UploadedFile } from '../api.ts';
import { useApp } from '../App.tsx';
import { FileDrop, JobTable, QueueControls, Seg } from '../components.tsx';
import { readXlsx, rowsToCsv } from '../xlsx.ts';
import { PromptAssistant } from './PromptAssistant.tsx';

export interface Stage {
  provider: string;
  model: string;
  aspectRatio: string;
  count: number;
  imageSize: string;
  durationSeconds: number;
  resolution: string;
  generateAudio: boolean;
  quality: string;
  negativePrompt: string;
}

type Mode = 'single' | 'imageToVideo' | 'chain';

const KEY = 'composer.v1';

function loadSaved(): Partial<{ mode: Mode; target: 'image' | 'video'; image: Stage; video: Stage; concat: boolean }> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function defaultStage(providers: ProviderMeta[], kind: 'image' | 'video'): Stage {
  const p = providers.find((x) => x.id !== 'mock' && x.models.some((m) => m.kind === kind)) ?? providers.find((x) => x.models.some((m) => m.kind === kind));
  const m = p?.models.find((x) => x.kind === kind);
  return {
    provider: p?.id ?? '',
    model: m?.id ?? '',
    aspectRatio: kind === 'video' ? '16:9' : '1:1',
    count: 1,
    imageSize: '',
    durationSeconds: m?.durations?.at(-1) ?? 8,
    resolution: m?.resolutions?.[0] ?? '',
    generateAudio: true,
    quality: '',
    negativePrompt: '',
  };
}

export function StageEditor({ title, kind, stage, onChange }: { title: string; kind: 'image' | 'video'; stage: Stage; onChange: (s: Stage) => void }) {
  const { meta } = useApp();
  const providers = meta!.providers.filter((p) => p.models.some((m) => m.kind === kind));
  const provider = providers.find((p) => p.id === stage.provider) ?? providers[0];
  const models = provider?.models.filter((m) => m.kind === kind) ?? [];
  const model: ModelInfo | undefined = models.find((m) => m.id === stage.model) ?? models[0];

  useEffect(() => {
    if (provider && model && (provider.id !== stage.provider || model.id !== stage.model)) onChange({ ...stage, provider: provider.id, model: model.id });
  }, [provider?.id, model?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof Stage>(k: K, v: Stage[K]) => onChange({ ...stage, [k]: v });
  const aspects = model?.aspectRatios ?? ['1:1', '16:9', '9:16', '4:3', '3:4'];

  return (
    <div className="stack">
      <h2 style={{ margin: 0 }}>{title}</h2>
      <div className="fields">
        <label className="field">
          Nhà cung cấp
          <select
            value={provider?.id}
            onChange={(e) => {
              const p = providers.find((x) => x.id === e.target.value)!;
              const m = p.models.find((x) => x.kind === kind)!;
              onChange({ ...stage, provider: p.id, model: m.id });
            }}
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Model
          <select value={model?.id} onChange={(e) => set('model', e.target.value)}>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Tỷ lệ
          <select value={stage.aspectRatio} onChange={(e) => set('aspectRatio', e.target.value)}>
            {aspects.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        {kind === 'image' ? (
          <>
            <label className="field">
              Số ảnh / prompt
              <input type="number" min={1} max={10} value={stage.count} onChange={(e) => set('count', Math.max(1, Number(e.target.value)))} />
            </label>
            {model?.imageSizes && (
              <label className="field">
                Độ phân giải
                <select value={stage.imageSize} onChange={(e) => set('imageSize', e.target.value)}>
                  <option value="">Mặc định</option>
                  {model.imageSizes.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            )}
            {provider?.id === 'openai' && (
              <label className="field">
                Chất lượng
                <select value={stage.quality} onChange={(e) => set('quality', e.target.value)}>
                  <option value="">Tự động</option>
                  <option value="low">Thấp</option>
                  <option value="medium">Vừa</option>
                  <option value="high">Cao</option>
                </select>
              </label>
            )}
          </>
        ) : (
          <>
            <label className="field">
              Thời lượng (giây)
              {model?.durations ? (
                <select value={stage.durationSeconds} onChange={(e) => set('durationSeconds', Number(e.target.value))}>
                  {model.durations.map((d) => (
                    <option key={d} value={d}>
                      {d}s
                    </option>
                  ))}
                </select>
              ) : (
                <input type="number" min={1} max={60} value={stage.durationSeconds} onChange={(e) => set('durationSeconds', Number(e.target.value))} />
              )}
            </label>
            {model?.resolutions && (
              <label className="field">
                Độ phân giải
                <select value={stage.resolution} onChange={(e) => set('resolution', e.target.value)}>
                  {model.resolutions.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="check" style={{ alignSelf: 'end', paddingBottom: 8 }}>
              <input type="checkbox" checked={stage.generateAudio} onChange={(e) => set('generateAudio', e.target.checked)} /> Có âm thanh
            </label>
          </>
        )}
      </div>
      <label className="field">
        Không muốn thấy (negative prompt, tuỳ chọn)
        <input type="text" value={stage.negativePrompt} onChange={(e) => set('negativePrompt', e.target.value)} placeholder="chữ, logo, mờ…" />
      </label>
    </div>
  );
}

export const toSpec = (s: Stage, kind: 'image' | 'video') => ({
  provider: s.provider,
  model: s.model,
  params: {
    aspectRatio: s.aspectRatio || undefined,
    negativePrompt: s.negativePrompt || undefined,
    ...(kind === 'image'
      ? { count: s.count, imageSize: s.imageSize || undefined, quality: s.quality || undefined }
      : { durationSeconds: s.durationSeconds, resolution: s.resolution || undefined, generateAudio: s.generateAudio }),
  },
});

interface KeywordMatch {
  row: number;
  keyword: string;
  candidates: { name: string; path: string }[];
  explicit: boolean;
}

export function GeneratePage() {
  const { meta, queue, toast } = useApp();
  const saved = useMemo(loadSaved, []);
  const [mode, setMode] = useState<Mode>(saved.mode ?? 'single');
  const [target, setTarget] = useState<'image' | 'video'>(saved.target ?? 'image');
  const [image, setImage] = useState<Stage>(saved.image ?? defaultStage(meta!.providers, 'image'));
  const [video, setVideo] = useState<Stage>(saved.video ?? defaultStage(meta!.providers, 'video'));
  const [concat, setConcat] = useState(saved.concat ?? false);
  const [text, setText] = useState('');
  const [csv, setCsv] = useState(false);
  const [label, setLabel] = useState('');
  const [globalRefs, setGlobalRefs] = useState<UploadedFile[]>([]);
  const [rowRefs, setRowRefs] = useState<UploadedFile[]>([]);
  const [firstFrame, setFirstFrame] = useState<UploadedFile[]>([]);
  const [refMode, setRefMode] = useState<'default' | 'first' | 'sequential'>('default');
  const [keywordFiles, setKeywordFiles] = useState<UploadedFile[]>([]);
  const [keywordMatches, setKeywordMatches] = useState<KeywordMatch[]>([]);
  const [refChoices, setRefChoices] = useState<Record<string, string>>({});
  const [frameMode, setFrameMode] = useState<'off' | 'pairs' | 'sharedStart' | 'sharedEnd' | 'cascade'>('off');
  const [startFrames, setStartFrames] = useState<UploadedFile[]>([]);
  const [endFrames, setEndFrames] = useState<UploadedFile[]>([]);
  const [chars, setChars] = useState<Character[]>([]);
  const [busy, setBusy] = useState(false);
  const [batchId, setBatchId] = useState('');

  useEffect(() => {
    void api.get<Character[]>('/api/characters').then(setChars).catch(() => {});
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ mode, target, image, video, concat }));
    } catch {
      /* ignore */
    }
  }, [mode, target, image, video, concat]);

  // Which library pictures join which row (shown below the drop zone so look-alikes can be told apart).
  useEffect(() => {
    if (!keywordFiles.length || !text.trim()) {
      setKeywordMatches([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .post<KeywordMatch[]>('/api/refs/match', { prompts: text, format: csv ? 'csv' : 'lines', refFiles: keywordFiles.map((f) => ({ name: f.name, path: f.path })) })
        .then(setKeywordMatches)
        .catch(() => setKeywordMatches([]));
    }, 400);
    return () => clearTimeout(timer);
  }, [text, csv, keywordFiles]);

  const n = countPrompts(text, csv);
  const usesImage = mode === 'imageToVideo' || (mode === 'single' && target === 'image');
  const usesVideo = mode !== 'single' || target === 'video';
  const framesOn = mode === 'single' && target === 'video' && frameMode !== 'off';
  const jobCount = mode === 'imageToVideo' ? n * 2 : n;
  const unknownMentions = useMemo(() => {
    const names = new Set(chars.map((c) => c.name.toLowerCase()));
    return [...new Set([...text.matchAll(/(^|[\s(,])@([\p{L}\p{N}_-]+)/gu)].map((m) => m[2]))].filter((m) => !names.has(m.toLowerCase()));
  }, [text, chars]);

  const importFile = async (f: File) => {
    try {
      if (/\.xlsx$/i.test(f.name)) {
        const rows = await readXlsx(await f.arrayBuffer());
        if (!rows.length) throw new Error('Trang tính đầu tiên không có dữ liệu');
        setCsv(true);
        setText(rowsToCsv(rows));
        const header = rows[0].some((c) => c.trim().toLowerCase() === 'prompt');
        toast(`Đã nhập ${rows.length - (header ? 1 : 0)} dòng từ ${f.name}`);
        return;
      }
      setCsv(/\.(csv|tsv)$/i.test(f.name));
      setText(await f.text());
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const submit = async () => {
    setBusy(true);
    try {
      const byRow: Record<string, string[]> = {};
      for (const f of rowRefs) {
        const r = rowOfFile(f.name);
        if (r) (byRow[r - 1] ??= []).push(f.path);
      }
      const res = await api.post<{ batchId: string; jobs: Job[]; warnings?: string[] }>('/api/batches', {
        prompts: text,
        format: csv ? 'csv' : 'lines',
        mode,
        target,
        image: usesImage ? toSpec(image, 'image') : undefined,
        video: usesVideo ? toSpec(video, 'video') : undefined,
        refs: globalRefs.map((f) => f.path),
        rowRefs: byRow,
        firstFrames: firstFrame[0] ? { 0: firstFrame[0].path } : undefined,
        refFiles: keywordFiles.length ? keywordFiles.map((f) => ({ name: f.name, path: f.path })) : undefined,
        refChoices: keywordFiles.length ? refChoices : undefined,
        refMode: usesImage && refMode !== 'default' ? refMode : undefined,
        frameSet: framesOn ? { mode: frameMode, starts: startFrames.map((f) => ({ name: f.name, path: f.path })), ends: endFrames.map((f) => ({ name: f.name, path: f.path })) } : undefined,
        concat: usesVideo && concat,
        label: label || undefined,
      });
      setBatchId(res.batchId);
      for (const w of res.warnings ?? []) toast(w, true);
      toast(`Đã thêm ${res.jobs.length} job vào hàng đợi${queue.state.paused ? ' (hàng đợi đang tạm dừng, bấm Chạy)' : ''}`);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const batchJobs = queue.jobs.filter((j) => j.batchId === batchId).sort((a, b) => a.index - b.index || a.createdAt - b.createdAt);

  return (
    <>
      <h1>Tạo hàng loạt</h1>
      <p className="sub">Mỗi dòng một prompt. Thẻ trong dòng ghi đè thiết lập chung: <code>[8s]</code> <code>[9:16]</code> <code>[x3]</code> <code>[seed:42]</code> <code>[1080p]</code> <code>[no: chữ]</code>, gọi nhân vật bằng <code>@tên</code>.</p>
      <div className="grid-2">
        <div className="stack">
          <div className="panel stack">
            <Seg
              value={mode}
              onChange={setMode}
              options={[
                ['single', 'Từng prompt'],
                ['imageToVideo', 'Ảnh → Video'],
                ['chain', 'Nối cảnh'],
              ]}
            />
            <div className="hint">
              {mode === 'single' && 'Mỗi prompt tạo một job độc lập.'}
              {mode === 'imageToVideo' && 'Mỗi prompt: tạo ảnh trước, rồi dựng video từ chính ảnh đó. Viết "prompt ảnh || prompt video" để tách hai prompt.'}
              {mode === 'chain' && 'Các cảnh nối liền nhau: cảnh sau bắt đầu từ khung hình cuối của cảnh trước, nhân vật và bối cảnh liền mạch.'}
            </div>
            {mode === 'single' && (
              <Seg
                value={target}
                onChange={setTarget}
                options={[
                  ['image', 'Ảnh'],
                  ['video', 'Video'],
                ]}
              />
            )}
          </div>
          {usesImage && (
            <div className="panel">
              <StageEditor title={mode === 'imageToVideo' ? 'Bước 1: Ảnh' : 'Ảnh'} kind="image" stage={image} onChange={setImage} />
            </div>
          )}
          {usesVideo && (
            <div className="panel stack">
              <StageEditor title={mode === 'imageToVideo' ? 'Bước 2: Video' : 'Video'} kind="video" stage={video} onChange={setVideo} />
              <label className="check">
                <input type="checkbox" checked={concat} onChange={(e) => setConcat(e.target.checked)} /> Ghép tất cả video thành một file khi xong
              </label>
            </div>
          )}
          <div className="panel stack">
            <h2 style={{ margin: 0 }}>Ảnh tham chiếu</h2>
            <FileDrop label="Ảnh dùng cho mọi prompt (kéo thả hoặc bấm)" files={globalRefs} onChange={setGlobalRefs} />
            <FileDrop
              label="Ảnh theo dòng: đặt tên 1.png, 02.jpg, scene-3.webp… (chọn được cả thư mục)"
              folder
              files={rowRefs}
              onChange={setRowRefs}
              tagOf={(f) => {
                const r = rowOfFile(f.name);
                return r ? `#${r}` : '?';
              }}
            />
            {usesVideo && mode !== 'imageToVideo' && <FileDrop label="Khung hình mở đầu cho video đầu tiên (tuỳ chọn)" multiple={false} files={firstFrame} onChange={setFirstFrame} />}
            <FileDrop label="Thư viện ảnh khớp theo từ khoá: man.jpg gắn vào mọi dòng có chữ man hoặc @man (@man_2 chọn đúng file)" folder files={keywordFiles} onChange={setKeywordFiles} />
            {keywordMatches.length > 0 && (
              <div className="hint stack" style={{ gap: 4 }}>
                {keywordMatches.map((m) => {
                  const key = `${m.row}:${m.keyword}`;
                  return (
                    <div key={key} className="row" style={{ gap: 6 }}>
                      <span>Dòng {m.row + 1}: «{m.keyword}»</span>
                      {m.candidates.length > 1 ? (
                        <select value={refChoices[key] ?? m.candidates[0].path} onChange={(e) => setRefChoices((c) => ({ ...c, [key]: e.target.value }))}>
                          {m.candidates.map((c) => (
                            <option key={c.path} value={c.path}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <b>{m.candidates[0].name}</b>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {usesImage && (
              <>
                <Seg
                  value={refMode}
                  onChange={setRefMode}
                  options={[
                    ['default', 'Tham chiếu: mặc định'],
                    ['first', 'Một cho tất cả'],
                    ['sequential', 'Tuần tự'],
                  ]}
                />
                <div className="hint">
                  {refMode === 'default' && 'Mỗi dòng chỉ dùng ảnh tham chiếu của riêng nó.'}
                  {refMode === 'first' && 'Ảnh tạo ra ở dòng đầu thành ảnh tham chiếu cho mọi dòng sau (cùng một diện mạo cho cả loạt). Các dòng sau chờ dòng đầu xong.'}
                  {refMode === 'sequential' && 'Mỗi dòng nhận thêm ảnh vừa tạo ở dòng trước. Các dòng chạy lần lượt, không song song.'}
                </div>
              </>
            )}
            {mode === 'single' && target === 'video' && (
              <>
                <Seg
                  value={frameMode}
                  onChange={setFrameMode}
                  options={[
                    ['off', 'Ảnh đầu/cuối: tắt'],
                    ['pairs', 'Từng cặp'],
                    ['sharedStart', 'Một đầu'],
                    ['sharedEnd', 'Một cuối'],
                    ['cascade', 'Nối tiếp'],
                  ]}
                />
                {frameMode !== 'off' && (
                  <>
                    <div className="hint">
                      {frameMode === 'pairs' && 'Dòng N: ảnh đầu N + ảnh cuối N (xếp theo tên file).'}
                      {frameMode === 'sharedStart' && 'Một ảnh đầu chung cho mọi dòng, mỗi dòng một ảnh cuối.'}
                      {frameMode === 'sharedEnd' && 'Một ảnh cuối chung cho mọi dòng, mỗi dòng một ảnh đầu.'}
                      {frameMode === 'cascade' && `Ảnh N là khung đầu của dòng N và khung cuối của dòng N-1: ${n} dòng cần ${n + 1} ảnh (ảnh dự phòng cho cảnh cuối).`}
                    </div>
                    {frameMode !== 'sharedEnd' && <FileDrop label={frameMode === 'cascade' ? 'Dãy ảnh nối tiếp (chọn cả thư mục)' : 'Ảnh đầu (chọn cả thư mục)'} folder files={startFrames} onChange={setStartFrames} />}
                    {frameMode !== 'cascade' && frameMode !== 'sharedStart' && <FileDrop label="Ảnh cuối (chọn cả thư mục)" folder files={endFrames} onChange={setEndFrames} />}
                    {frameMode === 'sharedStart' && <FileDrop label="Ảnh cuối (chọn cả thư mục)" folder files={endFrames} onChange={setEndFrames} />}
                    {frameMode === 'sharedEnd' && <FileDrop label="Ảnh cuối dùng chung" files={endFrames} onChange={setEndFrames} />}
                  </>
                )}
              </>
            )}
            {chars.length > 0 && (
              <div className="hint">
                Nhân vật:{' '}
                {chars.map((c) => (
                  <button key={c.id} className="btn sm" style={{ marginRight: 4 }} onClick={() => setText((t) => `${t}${t && !t.endsWith(' ') && !t.endsWith('\n') ? ' ' : ''}@${c.name} `)}>
                    @{c.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="stack">
          <PromptAssistant
            target={usesVideo && !usesImage ? 'video' : 'image'}
            currentPrompts={csv ? '' : text}
            onUse={(lines, replace) => {
              // CSV text cannot take plain lines appended: switch back to one prompt per line.
              if (replace || csv) {
                setCsv(false);
                setText(lines.join('\n'));
              } else setText((t) => (t.trim() ? t.replace(/\s*$/, '\n') : '') + lines.join('\n'));
            }}
          />
          <div className="panel stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>Prompt</h2>
              <div className="row">
                <label className="btn sm">
                  Nhập .txt / .csv / .xlsx
                  <input type="file" hidden accept=".txt,.csv,.tsv,.xlsx" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
                </label>
                {csv && (
                  <span className="chip" title="Cột prompt bắt buộc; cột aspect, duration, seed, count tuỳ chọn">
                    CSV <button className="btn sm" style={{ padding: '0 4px', border: 0 }} onClick={() => setCsv(false)}>×</button>
                  </span>
                )}
              </div>
            </div>
            <textarea
              className="prompts"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                mode === 'chain'
                  ? '@Luna bước ra khỏi tàu vũ trụ trên sa mạc đỏ [8s]\n@Luna nhìn lên bầu trời có hai mặt trăng\n@Luna chạy về phía một cột sáng xanh'
                  : 'Một chú mèo phi hành gia trên mặt trăng, ánh sáng điện ảnh [16:9]\nPhố Hội An về đêm, đèn lồng, mưa nhẹ [x2]\n# dòng bắt đầu bằng # là ghi chú'
              }
            />
            {unknownMentions.length > 0 && <div className="hint" style={{ color: 'var(--warn)' }}>Chưa có nhân vật: {unknownMentions.map((m) => `@${m}`).join(', ')} (tạo ở trang Nhân vật)</div>}
            <div className="row">
              <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Tên lô (tuỳ chọn)" style={{ flex: 1, minWidth: 160 }} />
              <button className="btn primary" disabled={busy || n === 0} onClick={submit}>
                {busy ? 'Đang thêm…' : `Thêm ${jobCount + (usesVideo && concat && n > 1 ? 1 : 0)} job vào hàng đợi`}
              </button>
            </div>
          </div>

          <div className="panel stack">
            <QueueControls />
            {batchId ? <JobTable jobs={batchJobs} compact /> : <div className="empty">Lô vừa thêm sẽ hiện ở đây. Xem mọi lô ở trang Hàng đợi.</div>}
          </div>
        </div>
      </div>
    </>
  );
}
