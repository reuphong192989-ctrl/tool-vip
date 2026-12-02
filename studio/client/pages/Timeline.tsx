import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fileUrl, type Job, type UploadedFile } from '../api.ts';
import { useApp } from '../App.tsx';
import { FileDrop, JobTable, Seg } from '../components.tsx';
import { parseSrt, toSrt } from '../../server/srt.ts';
import {
  clipLength,
  fitClipsToSubtitles,
  fitSubtitlesToClips,
  isImagePath,
  layoutClips,
  splitClip,
  validateProject,
  type TimelineAudio,
  type TimelineClip,
  type TimelineCue,
  type TimelineProject,
} from '../../server/timeline.ts';

interface LibItem {
  path: string;
  name: string;
  kind: 'video' | 'image' | 'audio';
  duration: number;
  hasAudio: boolean;
}

type Sel = { kind: 'clip' | 'audio' | 'cue'; id: string } | null;

const EMPTY: TimelineProject = {
  clips: [],
  audio: [],
  subtitles: [],
  transition: { type: 'none', duration: 0.5 },
  aspectRatio: '16:9',
  size: 1080,
  fontSize: 18,
  burnSubtitles: true,
};
const STORE = 'timeline.v1';
const IMAGE_SECONDS = 3;
const uid = () => Math.random().toString(36).slice(2, 9);
const fmt = (s: number) => {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
};
const round = (n: number) => Math.round(n * 100) / 100;
const nameOf = (p: string) => p.split('/').pop() ?? p;

/** How long an audio item plays on the timeline (until its file ends, or its set length). */
const audioLength = (a: TimelineAudio) => {
  const rest = Math.max(0, (a.duration || 0) - (a.in ?? 0));
  return a.length ? Math.min(a.length, rest || a.length) : rest;
};

function load(): { project: TimelineProject; library: LibItem[] } {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) {
      const j = JSON.parse(raw);
      return { project: { ...EMPTY, ...j.project }, library: j.library ?? [] };
    }
  } catch {
    /* private mode or bad data */
  }
  return { project: EMPTY, library: [] };
}

export function TimelinePage() {
  const { toast, queue } = useApp();
  const initial = useMemo(load, []);
  const [project, setProject] = useState<TimelineProject>(initial.project);
  const [library, setLibrary] = useState<LibItem[]>(initial.library);
  const [past, setPast] = useState<TimelineProject[]>([]);
  const [future, setFuture] = useState<TimelineProject[]>([]);
  const lastKey = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const [sel, setSel] = useState<Sel>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(40);
  const [batchId, setBatchId] = useState('');
  const [importBatch, setImportBatch] = useState('');
  const [uploads, setUploads] = useState<UploadedFile[]>([]);

  const { starts, total, overlap } = useMemo(() => layoutClips(project), [project]);
  const names = useMemo(() => new Map(library.map((l) => [l.path, l.name])), [library]);
  const label = useCallback((p: string) => names.get(p) ?? nameOf(p), [names]);

  // ---------- history ----------

  /** Every change goes through here. Changes with the same key less than 1.5 s apart (typing) are one undo step. */
  const update = useCallback(
    (fn: (p: TimelineProject) => TimelineProject, key = '') => {
      setProject((cur) => {
        const next = fn(cur);
        if (next === cur) return cur;
        const now = Date.now();
        const merge = key && lastKey.current.key === key && now - lastKey.current.at < 1500;
        lastKey.current = { key, at: now };
        if (!merge) {
          setPast((p) => [...p.slice(-99), cur]);
          setFuture([]);
        }
        return next;
      });
    },
    [],
  );
  const undo = useCallback(() => {
    setPast((p) => {
      if (!p.length) return p;
      setProject((cur) => {
        setFuture((f) => [cur, ...f]);
        return p[p.length - 1];
      });
      lastKey.current = { key: '', at: 0 };
      return p.slice(0, -1);
    });
  }, []);
  const redo = useCallback(() => {
    setFuture((f) => {
      if (!f.length) return f;
      setProject((cur) => {
        setPast((p) => [...p, cur]);
        return f[0];
      });
      lastKey.current = { key: '', at: 0 };
      return f.slice(1);
    });
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify({ project, library }));
      } catch {
        /* quota / private mode */
      }
    }, 400);
    return () => clearTimeout(id);
  }, [project, library]);

  // ---------- library ----------

  const addToLibrary = async (files: UploadedFile[]) => {
    const fresh = files.filter((f) => !library.some((l) => l.path === f.path));
    const items: LibItem[] = [];
    for (const f of fresh) {
      try {
        const info = await api.get<{ kind: LibItem['kind']; duration: number; hasAudio: boolean }>(`/api/probe?path=${encodeURIComponent(f.path)}`);
        items.push({ path: f.path, name: f.name, kind: info.kind, duration: info.duration, hasAudio: info.hasAudio });
      } catch (e) {
        toast(`${f.name}: ${(e as Error).message}`, true);
      }
    }
    setLibrary((l) => [...l, ...items]);
    return items;
  };

  const clipFrom = (it: LibItem): TimelineClip => ({
    id: uid(),
    src: it.path,
    in: 0,
    out: it.kind === 'image' ? IMAGE_SECONDS : round(it.duration),
    duration: it.kind === 'image' ? 0 : it.duration,
    volume: 1,
  });

  const place = (it: LibItem) => {
    if (it.kind === 'audio') {
      const a: TimelineAudio = { id: uid(), src: it.path, start: round(t), in: 0, length: 0, volume: 1, duration: it.duration };
      update((p) => ({ ...p, audio: [...p.audio, a] }));
      setSel({ kind: 'audio', id: a.id });
    } else {
      const c = clipFrom(it);
      update((p) => ({ ...p, clips: [...p.clips, c] }));
      setSel({ kind: 'clip', id: c.id });
    }
  };

  const batches = useMemo(() => {
    const m = new Map<string, { label: string; outputs: string[]; at: number }>();
    for (const j of [...queue.jobs].sort((a, b) => a.index - b.index)) {
      if (j.status !== 'done' || !j.outputs?.length) continue;
      const media = j.outputs.filter((o) => /\.(mp4|webm|mov|png|jpe?g|webp)$/i.test(o));
      if (!media.length) continue;
      const b = m.get(j.batchId) ?? { label: j.label ?? j.batchId, outputs: [], at: j.createdAt };
      // A finished video job keeps only its videos (its start frame is an input, not a result to show).
      b.outputs.push(...(media.some((o) => /\.(mp4|webm|mov)$/i.test(o)) ? media.filter((o) => /\.(mp4|webm|mov)$/i.test(o)) : media));
      m.set(j.batchId, b);
    }
    return [...m.entries()].sort((a, b) => b[1].at - a[1].at);
  }, [queue.jobs]);

  const importFromBatch = async () => {
    const b = batches.find(([id]) => id === importBatch);
    if (!b) return;
    const items = await addToLibrary(b[1].outputs.map((o) => ({ path: o, name: nameOf(o), size: 0 })));
    const known = [...library, ...items];
    const clips = b[1].outputs.map((o) => known.find((l) => l.path === o)).filter((x): x is LibItem => !!x && x.kind !== 'audio').map(clipFrom);
    update((p) => ({ ...p, clips: [...p.clips, ...clips] }));
    toast(`Đã thêm ${clips.length} clip từ lô ${b[1].label}`);
  };

  const importSrt = async (f: File) => {
    const cues = parseSrt(await f.text());
    if (!cues.length) return toast('Không đọc được file phụ đề', true);
    update((p) => ({ ...p, subtitles: cues.map((c) => ({ ...c, id: uid() })) }));
    toast(`Đã nạp ${cues.length} dòng phụ đề`);
  };

  // ---------- selection helpers ----------

  const clipIdx = sel?.kind === 'clip' ? project.clips.findIndex((c) => c.id === sel.id) : -1;
  const clip = clipIdx >= 0 ? project.clips[clipIdx] : null;
  const audio = sel?.kind === 'audio' ? project.audio.find((a) => a.id === sel.id) ?? null : null;
  const cue = sel?.kind === 'cue' ? project.subtitles.find((c) => c.id === sel.id) ?? null : null;

  const setClip = (id: string, patch: Partial<TimelineClip>, key?: string) => update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), key);
  const setAudio = (id: string, patch: Partial<TimelineAudio>, key?: string) => update((p) => ({ ...p, audio: p.audio.map((a) => (a.id === id ? { ...a, ...patch } : a)) }), key);
  const setCue = (id: string, patch: Partial<TimelineCue>, key?: string) => update((p) => ({ ...p, subtitles: p.subtitles.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), key);

  const moveClip = (from: number, to: number) =>
    update((p) => {
      if (to < 0 || to >= p.clips.length || from === to) return p;
      const clips = [...p.clips];
      const [c] = clips.splice(from, 1);
      clips.splice(to, 0, c);
      return { ...p, clips };
    });

  const removeSel = useCallback(() => {
    if (!sel) return;
    update((p) => ({
      ...p,
      clips: sel.kind === 'clip' ? p.clips.filter((c) => c.id !== sel.id) : p.clips,
      audio: sel.kind === 'audio' ? p.audio.filter((a) => a.id !== sel.id) : p.audio,
      subtitles: sel.kind === 'cue' ? p.subtitles.filter((c) => c.id !== sel.id) : p.subtitles,
    }));
    setSel(null);
  }, [sel, update]);

  const splitAtPlayhead = useCallback(() => {
    const i = starts.findIndex((s, k) => t > s && t < s + clipLength(project.clips[k]));
    if (i < 0) return toast('Đầu phát không nằm trong clip nào', true);
    const id = uid();
    const clips = splitClip(project, project.clips[i].id, t, id);
    if (clips === project.clips) return toast('Quá sát mép clip', true);
    update((p) => ({ ...p, clips }));
    setSel({ kind: 'clip', id });
  }, [project, starts, t, toast, update]);

  // ---------- keyboard ----------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (typing) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (typing) return;
        e.preventDefault();
        redo();
      } else if (!typing && e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (!typing && (e.key === 'Delete' || e.key === 'Backspace')) {
        removeSel();
      } else if (!typing && e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        splitAtPlayhead();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, removeSel, splitAtPlayhead]);

  // ---------- render ----------

  const render = async () => {
    const problem = validateProject(project);
    if (problem) return toast(problem, true);
    try {
      const r = await api.post<{ batchId: string; jobs: Job[] }>('/api/timeline/render', { project });
      setBatchId(r.batchId);
      toast('Đã thêm job xuất video vào hàng đợi');
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const saveJson = () => {
    const blob = new Blob([JSON.stringify({ project, library }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `timeline-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const openJson = async (f: File) => {
    try {
      const j = JSON.parse(await f.text());
      if (!Array.isArray(j.project?.clips)) throw new Error('Không phải tệp dự án timeline');
      update(() => ({ ...EMPTY, ...j.project }));
      setLibrary(j.library ?? []);
      setSel(null);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const batchJobs = batchId ? queue.jobs.filter((j) => j.batchId === batchId) : [];

  return (
    <>
      <h1>Timeline</h1>
      <p className="sub">
        Ghép clip, ảnh, nhạc và phụ đề rồi xuất một video bằng ffmpeg. Phím tắt: Space phát/dừng · S tách clip tại đầu phát · Delete xoá mục đang chọn · Ctrl+Z / Ctrl+Y
        hoàn tác / làm lại.
      </p>
      <div className="tl-top">
        <div className="panel stack">
          <h3 style={{ margin: 0 }}>Thư viện</h3>
          <FileDrop
            label="Thêm video, ảnh, nhạc, lời đọc"
            accept="video/*,image/*,audio/*,.mp4,.mov,.webm,.png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,.aac,.ogg"
            files={uploads}
            onChange={async (f) => {
              setUploads([]);
              await addToLibrary(f);
            }}
          />
          <div className="row">
            <select value={importBatch} onChange={(e) => setImportBatch(e.target.value)} style={{ flex: 1, minWidth: 0 }}>
              <option value="">Lấy kết quả từ một lô đã tạo…</option>
              {batches.map(([id, b]) => (
                <option key={id} value={id}>
                  {b.label} · {b.outputs.length} tệp
                </option>
              ))}
            </select>
            <button className="btn sm" disabled={!importBatch} onClick={importFromBatch}>
              Thêm
            </button>
          </div>
          <label className="btn sm" style={{ alignSelf: 'flex-start' }}>
            Nạp phụ đề .srt
            <input type="file" hidden accept=".srt,text/plain" onChange={(e) => e.target.files?.[0] && importSrt(e.target.files[0])} />
          </label>
          <div className="tl-lib">
            {library.length === 0 && <div className="hint">Chưa có tệp nào.</div>}
            {library.map((it) => (
              <div className="tl-lib-item" key={it.path}>
                <span className="tl-kind">{it.kind === 'audio' ? '♪' : it.kind === 'image' ? '▣' : '▶'}</span>
                <span className="tl-name" title={it.name}>
                  {it.name}
                </span>
                <span className="hint">{it.kind === 'image' ? 'ảnh' : fmt(it.duration)}</span>
                <button className="btn sm" onClick={() => place(it)} title={it.kind === 'audio' ? 'Đặt tại đầu phát' : 'Thêm vào cuối track video'}>
                  +
                </button>
                <button className="btn sm" title="Bỏ khỏi thư viện" onClick={() => setLibrary((l) => l.filter((x) => x.path !== it.path))}>
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>

        <Preview project={project} starts={starts} total={total} t={t} setT={setT} playing={playing} setPlaying={setPlaying} />

        <div className="panel stack">
          <h3 style={{ margin: 0 }}>{clip ? `Clip ${clipIdx + 1}` : audio ? 'Âm thanh' : cue ? 'Dòng phụ đề' : 'Thuộc tính'}</h3>
          {!sel && <div className="hint">Bấm vào một mục trên timeline để chỉnh.</div>}
          {clip && (
            <>
              <div className="hint" title={clip.src}>
                {label(clip.src)}
              </div>
              {isImagePath(clip.src) ? (
                <Num label="Thời lượng (giây)" value={clip.out} min={0.2} onChange={(v) => setClip(clip.id, { in: 0, out: v }, `clip-out-${clip.id}`)} />
              ) : (
                <>
                  <Num label="Điểm đầu (giây)" value={clip.in} min={0} max={clip.out - 0.1} onChange={(v) => setClip(clip.id, { in: v }, `clip-in-${clip.id}`)} />
                  <Num label="Điểm cuối (giây)" value={clip.out} min={clip.in + 0.1} max={clip.duration || undefined} onChange={(v) => setClip(clip.id, { out: v }, `clip-out-${clip.id}`)} />
                  <div className="row">
                    <button
                      className="btn sm"
                      onClick={() => {
                        const v = clip.in + (t - starts[clipIdx]);
                        if (v > clip.in && v < clip.out - 0.1) setClip(clip.id, { in: round(v) });
                      }}
                    >
                      Cắt đầu tới đầu phát
                    </button>
                    <button
                      className="btn sm"
                      onClick={() => {
                        const v = clip.in + (t - starts[clipIdx]);
                        if (v > clip.in + 0.1 && v < clip.out) setClip(clip.id, { out: round(v) });
                      }}
                    >
                      Cắt cuối tới đầu phát
                    </button>
                  </div>
                  <Num label="Âm lượng (0–2)" value={clip.volume ?? 1} min={0} max={2} step={0.1} onChange={(v) => setClip(clip.id, { volume: v }, `clip-vol-${clip.id}`)} />
                </>
              )}
              <div className="row">
                <button className="btn sm" disabled={clipIdx === 0} onClick={() => moveClip(clipIdx, clipIdx - 1)}>
                  ← Lên trước
                </button>
                <button className="btn sm" disabled={clipIdx === project.clips.length - 1} onClick={() => moveClip(clipIdx, clipIdx + 1)}>
                  Ra sau →
                </button>
                <button className="btn sm" onClick={splitAtPlayhead}>
                  Tách (S)
                </button>
                <button
                  className="btn sm"
                  onClick={() => update((p) => ({ ...p, clips: [...p.clips.slice(0, clipIdx + 1), { ...clip, id: uid() }, ...p.clips.slice(clipIdx + 1)] }))}
                >
                  Nhân đôi
                </button>
              </div>
            </>
          )}
          {audio && (
            <>
              <div className="hint" title={audio.src}>
                {label(audio.src)} · dài {fmt(audio.duration)}
              </div>
              <Num label="Bắt đầu tại (giây)" value={audio.start} min={0} onChange={(v) => setAudio(audio.id, { start: v }, `a-start-${audio.id}`)} />
              <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAudio(audio.id, { start: round(t) })}>
                Đặt tại đầu phát
              </button>
              <Num label="Bỏ qua đầu tệp (giây)" value={audio.in ?? 0} min={0} max={audio.duration || undefined} onChange={(v) => setAudio(audio.id, { in: v }, `a-in-${audio.id}`)} />
              <Num label="Phát tối đa (giây, 0 = hết tệp)" value={audio.length ?? 0} min={0} onChange={(v) => setAudio(audio.id, { length: v }, `a-len-${audio.id}`)} />
              <Num label="Âm lượng (0–2)" value={audio.volume} min={0} max={2} step={0.1} onChange={(v) => setAudio(audio.id, { volume: v }, `a-vol-${audio.id}`)} />
            </>
          )}
          {cue && (
            <>
              <textarea rows={3} value={cue.text} onChange={(e) => setCue(cue.id, { text: e.target.value }, `cue-text-${cue.id}`)} />
              <Num label="Bắt đầu (giây)" value={cue.start} min={0} max={cue.end - 0.05} onChange={(v) => setCue(cue.id, { start: v }, `cue-s-${cue.id}`)} />
              <Num label="Kết thúc (giây)" value={cue.end} min={cue.start + 0.05} onChange={(v) => setCue(cue.id, { end: v }, `cue-e-${cue.id}`)} />
            </>
          )}
          {sel && (
            <button className="btn sm danger" style={{ alignSelf: 'flex-start' }} onClick={removeSel}>
              Xoá (Delete)
            </button>
          )}
        </div>
      </div>

      <div className="panel stack" style={{ marginTop: 12 }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button className="btn sm" onClick={() => setPlaying((p) => !p)} disabled={!project.clips.length}>
            {playing ? '❚❚ Dừng' : '▶ Phát'}
          </button>
          <span className="hint" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {fmt(t)} / {fmt(total)}
          </span>
          <button className="btn sm" onClick={undo} disabled={!past.length} title="Ctrl+Z">
            ↶ Hoàn tác
          </button>
          <button className="btn sm" onClick={redo} disabled={!future.length} title="Ctrl+Y">
            ↷ Làm lại
          </button>
          <button
            className="btn sm"
            onClick={() => {
              const c: TimelineCue = { id: uid(), start: round(t), end: round(t + 2), text: 'Phụ đề mới' };
              update((p) => ({ ...p, subtitles: [...p.subtitles, c].sort((a, b) => a.start - b.start) }));
              setSel({ kind: 'cue', id: c.id });
            }}
          >
            + Phụ đề tại đầu phát
          </button>
          <button
            className="btn sm"
            disabled={!project.subtitles.length || !project.clips.length}
            title="Dòng phụ đề thứ N kéo dài đúng bằng clip thứ N"
            onClick={() => update((p) => ({ ...p, subtitles: fitSubtitlesToClips(p) }))}
          >
            Phụ đề khớp clip
          </button>
          <button
            className="btn sm"
            disabled={!project.subtitles.length || !project.clips.length}
            title="Clip thứ N được cắt cho vừa dòng phụ đề thứ N (ảnh thì kéo dài tuỳ ý)"
            onClick={() => update((p) => ({ ...p, clips: fitClipsToSubtitles(p) }))}
          >
            Clip khớp phụ đề
          </button>
          <span className="row" style={{ marginLeft: 'auto', gap: 6 }}>
            <span className="hint">Thu phóng</span>
            <input type="range" min={8} max={160} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
          </span>
        </div>
        <Tracks
          project={project}
          starts={starts}
          total={total}
          overlap={overlap}
          zoom={zoom}
          t={t}
          setT={(v) => {
            setPlaying(false);
            setT(Math.max(0, Math.min(total, v)));
          }}
          sel={sel}
          setSel={setSel}
          moveClip={moveClip}
          setAudio={setAudio}
          setCue={setCue}
          label={label}
        />
      </div>

      <div className="grid-2" style={{ marginTop: 12 }}>
        <div className="panel stack">
          <h3 style={{ margin: 0 }}>Xuất video</h3>
          <Seg
            value={project.aspectRatio}
            onChange={(v) => update((p) => ({ ...p, aspectRatio: v }))}
            options={[
              ['16:9', '16:9'],
              ['9:16', '9:16'],
              ['1:1', '1:1'],
              ['4:5', '4:5'],
            ]}
          />
          <Seg value={String(project.size)} onChange={(v) => update((p) => ({ ...p, size: v === '720' ? 720 : 1080 }))} options={[['720', '720p'], ['1080', '1080p']]} />
          <div className="row" style={{ gap: 8 }}>
            <Seg
              value={project.transition.type}
              onChange={(v) => update((p) => ({ ...p, transition: { ...p.transition, type: v } }))}
              options={[
                ['none', 'Cắt thẳng'],
                ['fade', 'Mờ qua đen'],
                ['crossfade', 'Hoà vào nhau'],
              ]}
            />
            {project.transition.type !== 'none' && (
              <Num label="giây" value={project.transition.duration} min={0.1} max={2} step={0.1} onChange={(v) => update((p) => ({ ...p, transition: { ...p.transition, duration: v } }), 'tr-d')} />
            )}
          </div>
          <div className="row" style={{ gap: 12 }}>
            <label className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked={project.burnSubtitles} onChange={(e) => update((p) => ({ ...p, burnSubtitles: e.target.checked }))} />
              In phụ đề lên video
            </label>
            <Num label="Cỡ chữ" value={project.fontSize} min={8} max={60} step={1} onChange={(v) => update((p) => ({ ...p, fontSize: v }), 'font')} />
          </div>
          <div className="hint">
            {project.clips.length} clip · {project.audio.length} âm thanh · {project.subtitles.length} dòng phụ đề · dài {fmt(total)}
            {overlap > 0 && ` · mỗi chỗ chuyển cảnh chồng ${overlap.toFixed(2)} giây`}
          </div>
          <div className="row">
            <button className="btn primary" disabled={!project.clips.length} onClick={render}>
              Xuất video
            </button>
            <button className="btn sm" onClick={saveJson}>
              Lưu dự án (.json)
            </button>
            <label className="btn sm">
              Mở dự án
              <input type="file" hidden accept=".json,application/json" onChange={(e) => e.target.files?.[0] && openJson(e.target.files[0])} />
            </label>
            {project.subtitles.length > 0 && (
              <button
                className="btn sm"
                onClick={() => {
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(new Blob([toSrt(project.subtitles)], { type: 'application/x-subrip' }));
                  a.download = 'timeline.srt';
                  a.click();
                }}
              >
                Tải .srt
              </button>
            )}
            <button
              className="btn sm danger"
              onClick={() => {
                update(() => EMPTY);
                setSel(null);
                setT(0);
              }}
            >
              Xoá hết
            </button>
          </div>
        </div>
        <div className="panel">{batchJobs.length ? <JobTable jobs={batchJobs} compact /> : <div className="hint">Kết quả xuất video hiện ở đây và trong Hàng đợi.</div>}</div>
      </div>
    </>
  );
}

function Num({ label, value, onChange, min, max, step = 0.1 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  const [text, setText] = useState(String(round(value)));
  useEffect(() => setText(String(round(value))), [value]);
  return (
    <label className="row" style={{ gap: 6, justifyContent: 'space-between' }}>
      <span className="hint">{label}</span>
      <input
        type="number"
        style={{ width: 90 }}
        value={text}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(v)) onChange(round(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, v))));
        }}
      />
    </label>
  );
}

// ---------- preview ----------

function Preview({
  project,
  starts,
  total,
  t,
  setT,
  playing,
  setPlaying,
}: {
  project: TimelineProject;
  starts: number[];
  total: number;
  t: number;
  setT: (v: number) => void;
  playing: boolean;
  setPlaying: (v: boolean) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const audios = useRef(new Map<string, HTMLAudioElement>());
  const tRef = useRef(t);
  tRef.current = t;

  // Last clip that has started wins (with crossfades the next clip takes over at its start).
  let i = -1;
  for (let k = 0; k < starts.length; k++) if (t >= starts[k]) i = k;
  const clip = i >= 0 && t < total ? project.clips[i] : project.clips[project.clips.length - 1];
  const ci = clip ? project.clips.indexOf(clip) : -1;
  const local = clip ? clip.in + Math.max(0, Math.min(clipLength(clip), t - starts[ci])) : 0;
  const text = project.subtitles.find((c) => t >= c.start && t < c.end)?.text;
  const [a, b] = project.aspectRatio.split(':').map(Number);

  // Clock: advances while playing.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = tRef.current + (now - last) / 1000;
      last = now;
      if (next >= total) {
        setT(total);
        setPlaying(false);
        return;
      }
      setT(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, total, setT, setPlaying]);

  // Keep the video element on the right frame.
  useEffect(() => {
    const v = video.current;
    if (!v || !clip || isImagePath(clip.src)) return;
    v.volume = Math.min(1, clip.volume ?? 1);
    if (Math.abs(v.currentTime - local) > (playing ? 0.3 : 0.03)) v.currentTime = local;
    if (playing && v.paused) void v.play().catch(() => {});
    if (!playing && !v.paused) v.pause();
  });

  // Music / voice-over.
  useEffect(() => {
    for (const au of project.audio) {
      const el = audios.current.get(au.id);
      if (!el) continue;
      const pos = (au.in ?? 0) + (t - au.start);
      const on = playing && t >= au.start && t - au.start < audioLength(au);
      el.volume = Math.min(1, au.volume);
      if (on) {
        if (Math.abs(el.currentTime - pos) > 0.3) el.currentTime = pos;
        if (el.paused) void el.play().catch(() => {});
      } else if (!el.paused) el.pause();
    }
  });

  return (
    <div className="panel stack" style={{ alignItems: 'center' }}>
      <div className="tl-screen" style={{ aspectRatio: `${a} / ${b}` }}>
        {!clip ? (
          <div className="hint">Chưa có clip</div>
        ) : isImagePath(clip.src) ? (
          <img src={fileUrl(clip.src)} alt="" />
        ) : (
          <video ref={video} key={clip.src} src={fileUrl(clip.src)} preload="auto" playsInline />
        )}
        {text && project.burnSubtitles && (
          <div className="tl-sub" style={{ fontSize: `${(project.fontSize / 18) * 15}px` }}>
            {text}
          </div>
        )}
      </div>
      {project.audio.map((au) => (
        <audio
          key={au.id}
          src={fileUrl(au.src)}
          preload="auto"
          ref={(el) => {
            if (el) audios.current.set(au.id, el);
            else audios.current.delete(au.id);
          }}
        />
      ))}
      <input type="range" min={0} max={Math.max(0.1, total)} step={0.04} value={t} style={{ width: '100%' }} onChange={(e) => setT(Number(e.target.value))} />
      <div className="hint">Xem trước dùng cắt thẳng; chuyển cảnh và âm lượng trên 1 chỉ có trong video xuất ra.</div>
    </div>
  );
}

// ---------- tracks ----------

function Tracks({
  project,
  starts,
  total,
  overlap,
  zoom,
  t,
  setT,
  sel,
  setSel,
  moveClip,
  setAudio,
  setCue,
  label,
}: {
  project: TimelineProject;
  starts: number[];
  total: number;
  overlap: number;
  zoom: number;
  t: number;
  setT: (v: number) => void;
  sel: Sel;
  setSel: (s: Sel) => void;
  moveClip: (from: number, to: number) => void;
  setAudio: (id: string, patch: Partial<TimelineAudio>, key?: string) => void;
  setCue: (id: string, patch: Partial<TimelineCue>, key?: string) => void;
  label: (p: string) => string;
}) {
  const end = Math.max(
    total,
    ...project.audio.map((a) => a.start + audioLength(a)),
    ...project.subtitles.map((c) => c.end),
    10,
  );
  const width = end * zoom + 80;
  const [dragClip, setDragClip] = useState<number | null>(null);
  const drag = useRef<{ kind: 'audio' | 'cue'; id: string; x: number; start: number; end: number } | null>(null);

  const ticks = useMemo(() => {
    const step = zoom >= 60 ? 1 : zoom >= 25 ? 2 : zoom >= 12 ? 5 : 10;
    return Array.from({ length: Math.floor(end / step) + 1 }, (_, k) => k * step);
  }, [end, zoom]);

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setT((e.clientX - r.left) / zoom);
  };

  /** Drag an audio item or a subtitle line sideways to move it in time. */
  const startDrag = (kind: 'audio' | 'cue', id: string, start: number, endAt: number) => (e: React.PointerEvent) => {
    e.stopPropagation();
    setSel({ kind, id });
    drag.current = { kind, id, x: e.clientX, start, end: endAt };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dt = (e.clientX - d.x) / zoom;
    const start = round(Math.max(0, d.start + dt));
    if (d.kind === 'audio') setAudio(d.id, { start }, `drag-${d.id}`);
    else setCue(d.id, { start, end: round(start + (d.end - d.start)) }, `drag-${d.id}`);
  };
  const endDrag = () => (drag.current = null);

  return (
    <div className="tl-scroll">
      <div style={{ width, position: 'relative' }} onPointerMove={onDrag} onPointerUp={endDrag}>
        <div className="tl-ruler" onClick={seek}>
          {ticks.map((s) => (
            <span key={s} style={{ left: s * zoom }}>
              {fmt(s).replace(/\.0$/, '')}
            </span>
          ))}
        </div>
        <div className="tl-track" onClick={seek}>
          <span className="tl-label">Video</span>
          {project.clips.map((c, i) => (
            <div
              key={c.id}
              className={`tl-item clip ${sel?.kind === 'clip' && sel.id === c.id ? 'sel' : ''} ${dragClip === i ? 'dragging' : ''}`}
              style={{
                left: starts[i] * zoom,
                width: Math.max(4, clipLength(c) * zoom - 2),
                backgroundImage: isImagePath(c.src) ? `url("${fileUrl(c.src)}")` : undefined,
                zIndex: i,
              }}
              title={`${i + 1}. ${label(c.src)} · ${clipLength(c).toFixed(2)} giây`}
              draggable
              onDragStart={() => setDragClip(i)}
              onDragEnd={() => setDragClip(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragClip !== null) moveClip(dragClip, i);
                setDragClip(null);
              }}
              onClick={(e) => {
                e.stopPropagation();
                setSel({ kind: 'clip', id: c.id });
              }}
            >
              <span>
                {i + 1}. {label(c.src)}
              </span>
            </div>
          ))}
          {overlap > 0 &&
            starts.slice(1).map((s, k) => <div key={k} className="tl-overlap" style={{ left: s * zoom, width: overlap * zoom }} />)}
        </div>
        <div className="tl-track" onClick={seek}>
          <span className="tl-label">Phụ đề</span>
          {project.subtitles.map((c) => (
            <div
              key={c.id}
              className={`tl-item cue ${sel?.kind === 'cue' && sel.id === c.id ? 'sel' : ''}`}
              style={{ left: c.start * zoom, width: Math.max(4, (c.end - c.start) * zoom - 1) }}
              title={c.text}
              onPointerDown={startDrag('cue', c.id, c.start, c.end)}
              onClick={(e) => e.stopPropagation()}
            >
              <span>{c.text}</span>
            </div>
          ))}
        </div>
        <div className="tl-track audio" onClick={seek}>
          <span className="tl-label">Âm thanh</span>
          {project.audio.map((a, k) => (
            <div
              key={a.id}
              className={`tl-item aud ${sel?.kind === 'audio' && sel.id === a.id ? 'sel' : ''}`}
              style={{ left: a.start * zoom, width: Math.max(4, audioLength(a) * zoom - 1), top: 16 + (k % 2) * 21, height: 19, padding: '0 5px' }}
              title={label(a.src)}
              onPointerDown={startDrag('audio', a.id, a.start, a.start + audioLength(a))}
              onClick={(e) => e.stopPropagation()}
            >
              <span>♪ {label(a.src)}</span>
            </div>
          ))}
        </div>
        <div className="tl-playhead" style={{ left: t * zoom }} />
      </div>
    </div>
  );
}
