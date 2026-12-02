import { useEffect, useState } from 'react';
import { api, type Job, type UploadedFile } from '../api.ts';
import { useApp } from '../App.tsx';
import { FileDrop, JobTable, QueueControls, Seg } from '../components.tsx';
import { defaultStage, StageEditor, toSpec, type Stage } from './Generate.tsx';

type Source = 'topic' | 'script' | 'srt';
type RenderMode = 'imageToVideo' | 'chain' | 'video';

interface Scene {
  text: string;
  image: string;
  video: string;
  seconds: number;
}

interface PlanResult {
  title: string;
  scenes: Scene[];
  warnings: string[];
  provider: string;
  model: string;
}

interface Saved {
  source: Source;
  text: Record<Source, string>;
  scenes: number;
  seconds: number;
  category: string;
  style: string;
  narration: string;
  title: string;
  board: Scene[];
  mode: RenderMode;
  image: Stage;
  video: Stage;
  subtitles: boolean;
  fontSize: number;
  voiceOn: boolean;
  voice: VoicePick;
}

interface VoicePick {
  provider: string;
  model: string;
  voice: string;
  speed: number;
  style: string;
  videoVolume: number;
}

const KEY = 'vip-studio.story';

const PLACEHOLDER: Record<Source, string> = {
  topic: 'Một chú robot nhỏ @Bo lạc trong thành phố mưa, tìm đường về nhà trước bình minh',
  script: 'Dán kịch bản hoặc lời dẫn. Mỗi câu sẽ thành phụ đề của một cảnh, giữ nguyên lời của bạn.',
  srt: '1\n00:00:00,000 --> 00:00:04,000\nNgày xưa, ở một làng chài nhỏ...\n\n2\n00:00:04,000 --> 00:00:09,500\nCó một cô bé luôn nhìn ra biển.',
};

export function StoryPage() {
  const { meta, toast, queue } = useApp();
  const saved: Partial<Saved> = (() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}');
    } catch {
      return {};
    }
  })();
  const [source, setSource] = useState<Source>(saved.source ?? 'topic');
  const [text, setText] = useState<Record<Source, string>>(saved.text ?? { topic: '', script: '', srt: '' });
  const [scenes, setScenes] = useState(saved.scenes ?? 6);
  const [seconds, setSeconds] = useState(saved.seconds ?? 8);
  const [category, setCategory] = useState(saved.category ?? 'cinematic_narrative');
  const [style, setStyle] = useState(saved.style ?? '');
  const [narration, setNarration] = useState(saved.narration ?? 'same');
  const [refs, setRefs] = useState<UploadedFile[]>([]);
  const [title, setTitle] = useState(saved.title ?? '');
  const [board, setBoard] = useState<Scene[]>(saved.board ?? []);
  const [mode, setMode] = useState<RenderMode>(saved.mode ?? 'imageToVideo');
  const [image, setImage] = useState<Stage>(saved.image ?? defaultStage(meta!.providers, 'image'));
  const [video, setVideo] = useState<Stage>(saved.video ?? defaultStage(meta!.providers, 'video'));
  const [subtitles, setSubtitles] = useState(saved.subtitles ?? true);
  const [fontSize, setFontSize] = useState(saved.fontSize ?? 18);
  const ttsProviders = meta!.providers.filter((p) => p.models.some((m) => m.kind === 'audio'));
  const [voiceOn, setVoiceOn] = useState(saved.voiceOn ?? false);
  const [voice, setVoice] = useState<VoicePick>(() => {
    const p = ttsProviders.find((x) => x.id !== 'mock') ?? ttsProviders[0];
    const m = p?.models.find((x) => x.kind === 'audio');
    return saved.voice ?? { provider: p?.id ?? '', model: m?.id ?? '', voice: m?.voices?.[0] ?? '', speed: 1, style: '', videoVolume: 0.3 };
  });
  const [music, setMusic] = useState<UploadedFile[]>([]);
  const [musicVolume, setMusicVolume] = useState(0.25);
  const [planning, setPlanning] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [batchId, setBatchId] = useState('');

  useEffect(() => {
    try {
      const s: Saved = { source, text, scenes, seconds, category, style, narration, title, board, mode, image, video, subtitles, fontSize, voiceOn, voice };
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* ignore */
    }
  }, [source, text, scenes, seconds, category, style, narration, title, board, mode, image, video, subtitles, fontSize, voiceOn, voice]);

  const llm = meta?.llm.current;
  const setScene = (i: number, patch: Partial<Scene>) => setBoard((b) => b.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const moveScene = (i: number, d: -1 | 1) =>
    setBoard((b) => {
      const j = i + d;
      if (j < 0 || j >= b.length) return b;
      const n = [...b];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  const plan = async () => {
    if (board.length && !confirm('Thay storyboard hiện tại bằng bản mới?')) return;
    setPlanning(true);
    try {
      const r = await api.post<PlanResult>('/api/story/plan', {
        source,
        text: text[source],
        scenes: source === 'srt' ? undefined : scenes,
        seconds,
        category,
        style,
        narration,
        aspectRatio: video.aspectRatio || undefined,
        refs: refs.map((f) => f.path),
      });
      setBoard(r.scenes);
      setTitle(r.title);
      toast(`Storyboard ${r.scenes.length} cảnh · ${r.provider} · ${r.model}${r.warnings.length ? ` · ${r.warnings.join(' · ')}` : ''}`, r.warnings.length > 0);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setPlanning(false);
    }
  };

  const render = async () => {
    setRendering(true);
    try {
      const r = await api.post<{ batchId: string; jobs: Job[] }>('/api/story/render', {
        title,
        scenes: board,
        mode,
        image: mode === 'imageToVideo' ? toSpec(image, 'image') : undefined,
        video: toSpec(video, 'video'),
        subtitles: { enabled: subtitles, fontSize },
        voice: voiceOn ? { provider: voice.provider, model: voice.model, voice: voice.voice || undefined, speed: voice.speed, style: voice.style, videoVolume: voice.videoVolume } : undefined,
        music: music[0] ? { path: music[0].path, volume: musicVolume } : undefined,
        refs: mode === 'imageToVideo' ? refs.map((f) => f.path) : undefined,
      });
      setBatchId(r.batchId);
      toast(`Đã thêm ${r.jobs.length} job vào hàng đợi${queue.state.paused ? ' (hàng đợi đang tạm dừng, bấm Chạy)' : ''}`);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setRendering(false);
    }
  };

  const importSrt = async (f: File) => setText({ ...text, srt: await f.text() });
  const total = board.reduce((a, s) => a + (Number(s.seconds) || 0), 0);
  const spoken = board.filter((s) => s.text.trim()).length;
  const jobCount =
    board.length * (mode === 'imageToVideo' ? 2 : 1) +
    (board.length > 1 ? 1 : 0) +
    (subtitles && spoken ? 1 : 0) +
    (voiceOn ? spoken : 0) +
    ((voiceOn && spoken) || music.length ? 1 : 0);
  const vProvider = ttsProviders.find((p) => p.id === voice.provider);
  const vModels = vProvider?.models.filter((m) => m.kind === 'audio') ?? [];
  const vModel = vModels.find((m) => m.id === voice.model) ?? vModels[0];
  const batchJobs = queue.jobs.filter((j) => j.batchId === batchId).sort((a, b) => a.index - b.index || a.createdAt - b.createdAt);

  return (
    <>
      <h1>Story Machine</h1>
      <p className="sub">Chủ đề, kịch bản hoặc file phụ đề → storyboard từng cảnh (lời dẫn, prompt ảnh, prompt video) → ảnh → video → ghép và chèn phụ đề, trong một lô.</p>
      <div className="grid-2">
        <div className="stack">
          <div className="panel stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>1. Nguồn</h2>
              <span className="chip">{llm ? `${llm.provider} · ${llm.model}` : 'Chưa có LLM (Cài đặt)'}</span>
            </div>
            <Seg
              value={source}
              onChange={setSource}
              options={[
                ['topic', 'Chủ đề'],
                ['script', 'Kịch bản'],
                ['srt', 'Phụ đề .srt'],
              ]}
            />
            <textarea rows={source === 'topic' ? 3 : 8} value={text[source]} onChange={(e) => setText({ ...text, [source]: e.target.value })} placeholder={PLACEHOLDER[source]} />
            {source === 'srt' && (
              <label className="btn sm" style={{ alignSelf: 'flex-start' }}>
                Mở file .srt
                <input type="file" hidden accept=".srt,text/plain" onChange={(e) => e.target.files?.[0] && importSrt(e.target.files[0])} />
              </label>
            )}
            <div className="fields">
              {source !== 'srt' && (
                <label className="field">
                  {source === 'topic' ? 'Số cảnh' : 'Tối đa số cảnh (0 = tự chia)'}
                  <input type="number" min={source === 'topic' ? 1 : 0} max={60} value={scenes} onChange={(e) => setScenes(Number(e.target.value))} />
                </label>
              )}
              <label className="field">
                {source === 'srt' ? 'Giây/cảnh (độ dài lời dẫn)' : 'Giây mỗi cảnh'}
                <input type="number" min={2} max={20} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} />
              </label>
              <label className="field">
                Thể loại
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {(meta?.llm.categories.video ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Lời dẫn
                <select value={narration} onChange={(e) => setNarration(e.target.value)}>
                  <option value="same">Cùng ngôn ngữ nguồn</option>
                  <option value="Vietnamese">Tiếng Việt</option>
                  <option value="English">Tiếng Anh</option>
                </select>
              </label>
            </div>
            <label className="field">
              Phong cách hình ảnh (lặp lại ở mọi cảnh)
              <input type="text" value={style} onChange={(e) => setStyle(e.target.value)} placeholder="hoạt hình 3D kiểu Pixar, tông ấm, ánh sáng hoàng hôn" />
            </label>
            <FileDrop label="Ảnh tham chiếu phong cách / nhân vật (LLM xem khi lên storyboard, gắn vào mọi ảnh khi tạo)" files={refs} onChange={setRefs} />
            <button className="btn primary" disabled={planning || !text[source].trim() || !llm} onClick={plan}>
              {planning ? 'Đang lên storyboard…' : 'Lên storyboard'}
            </button>
          </div>

          <div className="panel stack">
            <h2 style={{ margin: 0 }}>3. Dựng video</h2>
            <Seg
              value={mode}
              onChange={setMode}
              options={[
                ['imageToVideo', 'Ảnh → Video'],
                ['chain', 'Nối cảnh'],
                ['video', 'Chỉ video'],
              ]}
            />
            <div className="hint">
              {mode === 'imageToVideo' && 'Mỗi cảnh: tạo ảnh khung đầu bằng prompt ảnh, rồi dựng video từ ảnh đó. Hình ảnh đồng nhất nhất.'}
              {mode === 'chain' && 'Cảnh sau bắt đầu từ khung hình cuối của cảnh trước. Liền mạch nhưng chạy tuần tự, lâu hơn.'}
              {mode === 'video' && 'Mỗi cảnh tạo video thẳng từ văn bản. Nhanh nhất, kém đồng nhất nhất.'}
            </div>
          </div>
          {mode === 'imageToVideo' && (
            <div className="panel">
              <StageEditor title="Ảnh" kind="image" stage={image} onChange={setImage} />
            </div>
          )}
          <div className="panel stack">
            <StageEditor title="Video" kind="video" stage={video} onChange={setVideo} />
            <div className="row">
              <label className="check">
                <input type="checkbox" checked={subtitles} onChange={(e) => setSubtitles(e.target.checked)} /> Chèn phụ đề lời dẫn (kèm file .srt)
              </label>
              {subtitles && (
                <select value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} style={{ width: 130 }}>
                  <option value={14}>Chữ nhỏ</option>
                  <option value={18}>Chữ vừa</option>
                  <option value={24}>Chữ lớn</option>
                </select>
              )}
            </div>
          </div>
          <div className="panel stack">
            <h3 style={{ margin: 0 }}>Âm thanh</h3>
            <label className="check">
              <input type="checkbox" checked={voiceOn} disabled={!ttsProviders.length} onChange={(e) => setVoiceOn(e.target.checked)} /> Lồng tiếng lời dẫn (đọc ở đầu mỗi cảnh)
            </label>
            {voiceOn && vProvider && (
              <>
                <div className="fields">
                  <label className="field">
                    Nhà cung cấp
                    <select
                      value={voice.provider}
                      onChange={(e) => {
                        const m = ttsProviders.find((p) => p.id === e.target.value)?.models.find((x) => x.kind === 'audio');
                        setVoice({ ...voice, provider: e.target.value, model: m?.id ?? '', voice: m?.voices?.[0] ?? '' });
                      }}
                    >
                      {ttsProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Model
                    <select value={vModel?.id} onChange={(e) => setVoice({ ...voice, model: e.target.value, voice: vModels.find((m) => m.id === e.target.value)?.voices?.[0] ?? '' })}>
                      {vModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!!vModel?.voices?.length && (
                    <label className="field">
                      Giọng
                      <select value={vModel.voices.includes(voice.voice) ? voice.voice : vModel.voices[0]} onChange={(e) => setVoice({ ...voice, voice: e.target.value })}>
                        {vModel.voices.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {vModel?.speeds && (
                    <label className="field">
                      Tốc độ ({voice.speed.toFixed(2)}×)
                      <input type="range" min={0.5} max={2} step={0.05} value={voice.speed} onChange={(e) => setVoice({ ...voice, speed: Number(e.target.value) })} />
                    </label>
                  )}
                  <label className="field">
                    Tiếng gốc của cảnh ({Math.round(voice.videoVolume * 100)}%)
                    <input type="range" min={0} max={1} step={0.05} value={voice.videoVolume} onChange={(e) => setVoice({ ...voice, videoVolume: Number(e.target.value) })} />
                  </label>
                </div>
                {vModel?.supportsStyle && (
                  <input type="text" value={voice.style} onChange={(e) => setVoice({ ...voice, style: e.target.value })} placeholder="Cách đọc, ví dụ: giọng kể chuyện trầm ấm" />
                )}
                <div className="hint">Lời dài hơn cảnh sẽ đọc tràn sang cảnh sau: đặt số giây mỗi cảnh đủ cho câu dẫn (khoảng 2,5 từ mỗi giây).</div>
              </>
            )}
            <FileDrop label="Nhạc nền (tuỳ chọn, tự lặp và nhỏ dần ở cuối)" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg" multiple={false} files={music} onChange={setMusic} />
            {music.length > 0 && (
              <label className="field">
                Âm lượng nhạc ({Math.round(musicVolume * 100)}%)
                <input type="range" min={0} max={1} step={0.05} value={musicVolume} onChange={(e) => setMusicVolume(Number(e.target.value))} />
              </label>
            )}
          </div>
        </div>

        <div className="stack">
          <div className="panel stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>2. Storyboard</h2>
              <span className="hint">
                {board.length} cảnh · ~{Math.round(total)} giây
              </span>
            </div>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tên phim (dùng làm tên lô)" />
            {board.length === 0 ? (
              <div className="empty">Bấm "Lên storyboard" để LLM chia cảnh, hoặc thêm cảnh bằng tay.</div>
            ) : (
              <div className="stack scenes">
                {board.map((s, i) => (
                  <div key={i} className="scene">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong>Cảnh {i + 1}</strong>
                      <div className="row" style={{ gap: 4 }}>
                        <input type="number" min={1} max={20} step={0.5} value={s.seconds} onChange={(e) => setScene(i, { seconds: Number(e.target.value) })} style={{ width: 70 }} title="Giây" />
                        <span className="hint">giây</span>
                        <button className="btn sm" disabled={i === 0} onClick={() => moveScene(i, -1)} title="Lên">
                          ↑
                        </button>
                        <button className="btn sm" disabled={i === board.length - 1} onClick={() => moveScene(i, 1)} title="Xuống">
                          ↓
                        </button>
                        <button className="btn sm danger" onClick={() => setBoard((b) => b.filter((_, k) => k !== i))} title="Xoá cảnh">
                          ×
                        </button>
                      </div>
                    </div>
                    <label className="field">
                      Lời dẫn / phụ đề
                      <input type="text" value={s.text} onChange={(e) => setScene(i, { text: e.target.value })} />
                    </label>
                    {mode === 'imageToVideo' && (
                      <label className="field">
                        Prompt ảnh (khung đầu)
                        <textarea rows={3} value={s.image} onChange={(e) => setScene(i, { image: e.target.value })} />
                      </label>
                    )}
                    <label className="field">
                      Prompt video
                      <textarea rows={3} value={s.video} onChange={(e) => setScene(i, { video: e.target.value })} />
                    </label>
                  </div>
                ))}
              </div>
            )}
            <div className="row">
              <button className="btn sm" onClick={() => setBoard((b) => [...b, { text: '', image: '', video: '', seconds }])}>
                + Thêm cảnh
              </button>
              <button className="btn primary" disabled={rendering || !board.length} onClick={render} style={{ marginLeft: 'auto' }}>
                {rendering ? 'Đang thêm…' : `Tạo video (${jobCount} job)`}
              </button>
            </div>
          </div>
          <div className="panel stack">
            <QueueControls />
            {batchId ? <JobTable jobs={batchJobs} compact /> : <div className="empty">Lô vừa tạo sẽ hiện ở đây. Video cuối là job "Chèn phụ đề" (hoặc "Ghép").</div>}
          </div>
        </div>
      </div>
    </>
  );
}
