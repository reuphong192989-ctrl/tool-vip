import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type Job, type UploadedFile } from '../api.ts';
import { useApp } from '../App.tsx';
import { FileDrop, Media, Seg } from '../components.tsx';
import { StageEditor, defaultStage, toSpec, type Stage } from './Generate.tsx';
import { NODE_DEFS, autoLayout, canConnect, connect, nodeDef, nodesFor, validateWorkflow, type NodeType, type SocketType, type WfNode, type Workflow } from '../../server/workflow.ts';

const KEY = 'workflow.v1';
const W = 232;
const HEAD = 34;
const ROW = 24;

const uid = () => Math.random().toString(36).slice(2, 9);
const isMedia = (p: string) => !/\.srt$/i.test(p);
const EMPTY: Workflow = { version: 1, name: 'Workflow mới', nodes: [], edges: [] };

interface Store {
  wf: Workflow;
  batchId: string;
}

function load(): Store {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s?.wf?.version === 1 && Array.isArray(s.wf.nodes)) return { wf: s.wf, batchId: s.batchId ?? '' };
  } catch {
    /* ignore */
  }
  return { wf: EMPTY, batchId: '' };
}

const socketY = (n: WfNode, i: number) => n.y + HEAD + i * ROW + ROW / 2;
const inPos = (n: WfNode, socket: string) => ({ x: n.x, y: socketY(n, Math.max(0, nodeDef(n.type)!.inputs.findIndex((s) => s.id === socket))) });
const outPos = (n: WfNode, socket: string) => ({ x: n.x + W, y: socketY(n, Math.max(0, nodeDef(n.type)!.outputs.findIndex((s) => s.id === socket))) });
const curve = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  const dx = Math.max(40, Math.abs(b.x - a.x) / 2);
  return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
};

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'node'; id: string; sx: number; sy: number; nx: number; ny: number; moved: boolean }
  | { kind: 'wire'; side: 'out' | 'in'; node: string; socket: string; type: SocketType };

interface Menu {
  /** Where the new node goes (canvas units) and where the menu shows (screen, inside the canvas). */
  x: number;
  y: number;
  sx: number;
  sy: number;
  /** Wire to connect the new node to, if opened from a socket. */
  from?: { side: 'out' | 'in'; node: string; socket: string; type: SocketType };
}

/** Starter workflow: one prompt per line → image → video from that image → join everything. */
function sample(): Workflow {
  const n = (id: string, type: NodeType, data: Record<string, unknown> = {}): WfNode => ({ id, type, x: 0, y: 0, data });
  const e = (a: string, as: string, b: string, bs: string) => ({ id: uid(), from: { node: a, socket: as }, to: { node: b, socket: bs } });
  const wf: Workflow = {
    version: 1,
    name: 'Ảnh → video → ghép',
    nodes: [
      n('p', 'batch_prompt', { text: 'Một chú mèo cam ngồi bên cửa sổ, nắng sớm\nChú mèo nhảy xuống sàn gỗ, đuổi theo cuộn len' }),
      n('img', 'gen_image'),
      n('vid', 'gen_video'),
      n('j', 'join', { transition: 'crossfade', duration: 0.5 }),
    ],
    edges: [e('p', 'text', 'img', 'prompt'), e('p', 'text', 'vid', 'prompt'), e('img', 'image', 'vid', 'first'), e('vid', 'video', 'j', 'videos')],
  };
  const pos = autoLayout(wf);
  return { ...wf, nodes: wf.nodes.map((x) => ({ ...x, ...pos[x.id] })) };
}

export function WorkflowPage() {
  const { meta, queue, toast } = useApp();
  const initial = useMemo(load, []);
  const [wf, setWfRaw] = useState<Workflow>(initial.wf);
  const [batchId, setBatchId] = useState(initial.batchId);
  const [sel, setSel] = useState('');
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  const [mouse, setMouse] = useState({ x: 0, y: 0 });
  const [menu, setMenu] = useState<Menu | null>(null);
  const [showLib, setShowLib] = useState(true);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [wire, setWire] = useState<Extract<Drag, { kind: 'wire' }> | null>(null);

  const setWf = (f: (w: Workflow) => Workflow) => setWfRaw((w) => f(w));
  const patchNode = (id: string, p: Partial<WfNode>) => setWf((w) => ({ ...w, nodes: w.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)) }));
  const patchData = (id: string, d: Record<string, unknown>) => setWf((w) => ({ ...w, nodes: w.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...d } } : n)) }));

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ wf, batchId }));
    } catch {
      /* private mode / full */
    }
  }, [wf, batchId]);

  // Jobs of the last run, per node.
  const jobs = batchId ? queue.jobs.filter((j) => j.batchId === batchId) : [];
  const byNode = useMemo(() => {
    const m = new Map<string, Job[]>();
    for (const j of jobs) {
      if (!j.tag) continue;
      const [id, k] = j.tag.split('#');
      const list = m.get(id) ?? [];
      list[Number(k)] = j;
      m.set(id, list);
    }
    return m;
  }, [jobs]);
  const running = jobs.some((j) => j.status === 'queued' || j.status === 'running');

  const toWorld = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z, sx: cx - r.left, sy: cy - r.top };
  };

  const addNode = (type: NodeType, at?: { x: number; y: number }, from?: Menu['from']) => {
    const id = uid();
    const data: Record<string, unknown> = {};
    if (type === 'gen_image' || type === 'gen_video') {
      const st = defaultStage(meta!.providers, type === 'gen_image' ? 'image' : 'video');
      Object.assign(data, { stage: st, ...toSpec(st, type === 'gen_image' ? 'image' : 'video') });
    }
    if (type === 'tts') {
      const p = meta!.providers.find((x) => x.id !== 'mock' && x.models.some((m) => m.kind === 'audio')) ?? meta!.providers.find((x) => x.models.some((m) => m.kind === 'audio'));
      const m = p?.models.find((x) => x.kind === 'audio');
      Object.assign(data, { provider: p?.id ?? '', model: m?.id ?? '', voice: m?.voices?.[0] ?? '', speed: 1 });
    }
    if (type === 'upscale_image' || type === 'upscale_video') Object.assign(data, { engine: meta!.tools.realesrgan ? 'realesrgan' : 'ffmpeg', scale: 2 });
    if (type === 'prompt_writer') Object.assign(data, { count: 3, target: 'image' });
    const r = box.current?.getBoundingClientRect();
    const pos = at ?? { x: ((r?.width ?? 800) / 2 - view.x) / view.z - W / 2 + (wf.nodes.length % 5) * 20, y: ((r?.height ?? 500) / 3 - view.y) / view.z + (wf.nodes.length % 5) * 20 };
    const node: WfNode = { id, type, x: Math.round(pos.x), y: Math.round(pos.y), data };
    setWf((w) => {
      let next = { ...w, nodes: [...w.nodes, node] };
      if (from) {
        const def = NODE_DEFS[type];
        if (from.side === 'out') {
          const s = def.inputs.find((x) => x.type === from.type);
          if (s && !canConnect(next, { node: from.node, socket: from.socket }, { node: id, socket: s.id })) next = connect(next, { node: from.node, socket: from.socket }, { node: id, socket: s.id }, uid());
        } else {
          const s = def.outputs.find((x) => x.type === from.type);
          if (s && !canConnect(next, { node: id, socket: s.id }, { node: from.node, socket: from.socket })) next = connect(next, { node: id, socket: s.id }, { node: from.node, socket: from.socket }, uid());
        }
      }
      return next;
    });
    setSel(id);
    setMenu(null);
  };

  const removeNode = (id: string) => {
    setWf((w) => ({ ...w, nodes: w.nodes.filter((n) => n.id !== id), edges: w.edges.filter((e) => e.from.node !== id && e.to.node !== id) }));
    if (sel === id) setSel('');
  };

  const tryConnect = (a: { node: string; socket: string }, b: { node: string; socket: string }) => {
    const why = canConnect(wf, a, b);
    if (why) {
      if (why !== 'Đã nối rồi') toast(why, true);
      return;
    }
    setWf((w) => connect(w, a, b, uid()));
  };

  // Window-level pointer handling for pan / move / wire.
  useEffect(() => {
    const move = (e: MouseEvent) => {
      const d = drag.current;
      if (!d || !box.current) return;
      if (d.kind === 'pan') setView((v) => ({ ...v, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy }));
      else if (d.kind === 'node') {
        const dx = (e.clientX - d.sx) / view.z;
        const dy = (e.clientY - d.sy) / view.z;
        if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true;
        patchNode(d.id, { x: Math.round(d.nx + dx), y: Math.round(d.ny + dy) });
      } else {
        const p = toWorld(e.clientX, e.clientY);
        setMouse({ x: p.x, y: p.y });
      }
    };
    const up = (e: MouseEvent) => {
      const d = drag.current;
      drag.current = null;
      if (d?.kind === 'wire') {
        setWire(null);
        const el = (e.target as HTMLElement).closest?.('[data-socket]') as HTMLElement | null;
        if (el) {
          const [node, socket, side] = el.dataset.socket!.split('|');
          if (side !== d.side) {
            if (d.side === 'out') tryConnect({ node: d.node, socket: d.socket }, { node, socket });
            else tryConnect({ node, socket }, { node: d.node, socket: d.socket });
          }
        } else if (box.current?.contains(e.target as Node)) {
          const p = toWorld(e.clientX, e.clientY);
          setMenu({ x: p.x - (d.side === 'out' ? 0 : W), y: p.y - HEAD, sx: p.sx, sy: p.sy, from: d });
        }
      }
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !/input|textarea|select/i.test((e.target as HTMLElement).tagName)) removeNode(sel);
      if (e.key === 'Escape') setMenu(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const wfRef = useRef(wf);
  wfRef.current = wf;
  /** Zooms to show every node. Reads the latest workflow, so it can run right after a change (setTimeout). */
  const fit = () => {
    const wf = wfRef.current;
    if (!wf.nodes.length || !box.current) return setView({ x: 0, y: 0, z: 1 });
    const r = box.current.getBoundingClientRect();
    const x0 = Math.min(...wf.nodes.map((n) => n.x));
    const y0 = Math.min(...wf.nodes.map((n) => n.y));
    const x1 = Math.max(...wf.nodes.map((n) => n.x + W));
    const y1 = Math.max(...wf.nodes.map((n) => n.y + 200));
    const z = Math.max(0.3, Math.min(1.2, Math.min((r.width - 60) / (x1 - x0), (r.height - 60) / (y1 - y0))));
    setView({ z, x: (r.width - (x1 - x0) * z) / 2 - x0 * z, y: (r.height - (y1 - y0) * z) / 2 - y0 * z });
  };

  const results = (id: string) => {
    const list = byNode.get(id);
    if (!list?.length || list.some((j) => !j || j.status !== 'done')) return null;
    return list.map((j) => j.outputs.filter(isMedia));
  };

  const lockAll = () => {
    let n = 0;
    setWf((w) => ({
      ...w,
      nodes: w.nodes.map((x) => {
        const r = nodeDef(x.type)?.lockable ? results(x.id) : null;
        if (!r) return x;
        n++;
        return { ...x, locked: true, result: r };
      }),
    }));
    toast(n ? `Đã khoá kết quả của ${n} node: lần chạy sau dùng lại, không tạo lại` : 'Chưa có node nào chạy xong để khoá', !n);
  };

  const run = async () => {
    const problems = validateWorkflow(wf);
    if (problems.length) return toast(problems[0], true);
    setBusy(true);
    try {
      const dry = await api.post<{ jobs: number; kinds: Record<string, number> }>('/api/workflow/run', { workflow: wf, dryRun: true });
      const kinds = Object.entries(dry.kinds)
        .map(([k, v]) => `${v} ${({ image: 'ảnh', video: 'video', audio: 'giọng đọc', tool: 'xử lý' } as Record<string, string>)[k] ?? k}`)
        .join(', ');
      if (!window.confirm(`Chạy workflow: ${dry.jobs} job (${kinds})?`)) return;
      const r = await api.post<{ batchId: string; jobs: Job[] }>('/api/workflow/run', { workflow: wf });
      setBatchId(r.batchId);
      toast(`Đã thêm ${r.jobs.length} job vào hàng đợi`);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    const ids = jobs.filter((j) => j.status === 'queued' || j.status === 'running').map((j) => j.id);
    if (!ids.length) return;
    try {
      await api.post('/api/jobs/cancel', { ids });
      toast(`Đã dừng ${ids.length} job`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const save = () => {
    const blob = new Blob([JSON.stringify(wf, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(wf.name || 'workflow').replace(/[^\p{L}\p{N}_-]+/gu, '-')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const open = async (f: File) => {
    try {
      const w = JSON.parse(await f.text()) as Workflow;
      if (w?.version !== 1 || !Array.isArray(w.nodes) || !Array.isArray(w.edges)) throw new Error('Tệp không phải workflow');
      const bad = w.nodes.find((n) => !nodeDef(n.type));
      if (bad) throw new Error(`Loại node không có: ${bad.type}`);
      setWfRaw(w);
      setBatchId('');
      setSel('');
      setTimeout(fit, 0);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const selected = wf.nodes.find((n) => n.id === sel);
  const groups = ['Nguồn', 'Tạo', 'Xử lý'] as const;
  const types = Object.keys(NODE_DEFS) as NodeType[];

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h1 style={{ marginBottom: 2 }}>Workflow</h1>
          <p className="sub" style={{ margin: 0 }}>
            Nối các bước thành một sơ đồ: kéo từ chấm bên phải sang chấm bên trái để nối dây, thả dây ra chỗ trống (hoặc chuột phải vào chấm) để thêm node hợp kiểu. Batch chạy lại mọi node phía sau cho từng mục.
          </p>
        </div>
        <input type="text" className="wf-name" value={wf.name ?? ''} onChange={(e) => setWf((w) => ({ ...w, name: e.target.value }))} placeholder="Tên workflow" />
      </div>
      <div className="wf-toolbar">
        <button className="btn sm" onClick={() => setShowLib((s) => !s)}>
          {showLib ? 'Ẩn thư viện' : 'Thư viện node'}
        </button>
        <button className="btn sm" onClick={save}>
          Lưu JSON
        </button>
        <label className="btn sm">
          Mở JSON
          <input
            type="file"
            hidden
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void open(f);
              e.target.value = '';
            }}
          />
        </label>
        <button
          className="btn sm"
          onClick={() => {
            const pos = autoLayout(wf);
            setWf((w) => ({ ...w, nodes: w.nodes.map((n) => ({ ...n, ...(pos[n.id] ?? {}) })) }));
            setTimeout(fit, 0);
          }}
        >
          Tự sắp xếp
        </button>
        <button className="btn sm" onClick={fit}>
          Toàn cảnh
        </button>
        <button className="btn sm" onClick={lockAll} disabled={!jobs.length}>
          Khoá kết quả
        </button>
        <button
          className="btn sm"
          onClick={() => {
            if (wf.nodes.length && !window.confirm('Xoá toàn bộ sơ đồ?')) return;
            setWfRaw(EMPTY);
            setBatchId('');
            setSel('');
          }}
        >
          Xoá tất cả
        </button>
        {!wf.nodes.length && (
          <button
            className="btn sm"
            onClick={() => {
              const s = sample();
              setWfRaw({ ...s, nodes: s.nodes.map((n) => (n.type === 'gen_image' || n.type === 'gen_video' ? { ...n, data: (() => { const k = n.type === 'gen_image' ? 'image' : 'video'; const st = defaultStage(meta!.providers, k); return { ...n.data, stage: st, ...toSpec(st, k) }; })() } : n)) });
              setTimeout(fit, 0);
            }}
          >
            Mẫu: ảnh → video → ghép
          </button>
        )}
        <span style={{ flex: 1 }} />
        {running && (
          <button className="btn sm" onClick={stop}>
            Dừng
          </button>
        )}
        <button className="btn primary sm" onClick={run} disabled={busy || !wf.nodes.length}>
          {busy ? 'Đang kiểm tra…' : 'Chạy'}
        </button>
      </div>

      <div className="wf-wrap">
        {showLib && (
          <div className="wf-lib">
            {groups.map((g) => (
              <div key={g}>
                <div className="wf-lib-h">{g}</div>
                {types
                  .filter((t) => NODE_DEFS[t].group === g)
                  .map((t) => (
                    <button key={t} className="wf-lib-item" title={NODE_DEFS[t].hint} onClick={() => addNode(t)}>
                      {NODE_DEFS[t].label}
                    </button>
                  ))}
              </div>
            ))}
          </div>
        )}
        <div
          ref={box}
          className="wf-canvas"
          onMouseDown={(e) => {
            if (e.button !== 0 || e.target !== e.currentTarget) return;
            drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
            setSel('');
            setMenu(null);
          }}
          onContextMenu={(e) => {
            if (e.target !== e.currentTarget) return;
            e.preventDefault();
            const p = toWorld(e.clientX, e.clientY);
            setMenu({ x: p.x, y: p.y, sx: p.sx, sy: p.sy });
          }}
          onWheel={(e) => {
            const r = box.current!.getBoundingClientRect();
            const cx = e.clientX - r.left;
            const cy = e.clientY - r.top;
            setView((v) => {
              const z = Math.max(0.25, Math.min(2, v.z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
              return { z, x: cx - ((cx - v.x) / v.z) * z, y: cy - ((cy - v.y) / v.z) * z };
            });
          }}
          style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${20 * view.z}px ${20 * view.z}px` }}
        >
          {!wf.nodes.length && <div className="wf-empty">Chọn một node trong thư viện bên trái, chuột phải vào nền, hoặc mở mẫu ở thanh trên.</div>}
          <div className="wf-layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
            <svg className="wf-edges">
              {wf.edges.map((e) => {
                const a = wf.nodes.find((n) => n.id === e.from.node);
                const b = wf.nodes.find((n) => n.id === e.to.node);
                if (!a || !b) return null;
                const type = nodeDef(a.type)!.outputs.find((s) => s.id === e.from.socket)?.type ?? 'text';
                const d = curve(outPos(a, e.from.socket), inPos(b, e.to.socket));
                return (
                  <g key={e.id} className={`wf-edge t-${type}`} onDoubleClick={() => setWf((w) => ({ ...w, edges: w.edges.filter((x) => x.id !== e.id) }))}>
                    <path d={d} className="hit" />
                    <path d={d} />
                    <title>Nhấp đúp để gỡ dây</title>
                  </g>
                );
              })}
              {wire &&
                (() => {
                  const n = wf.nodes.find((x) => x.id === wire.node);
                  if (!n) return null;
                  const p = wire.side === 'out' ? outPos(n, wire.socket) : inPos(n, wire.socket);
                  return <path className={`wf-edge pending t-${wire.type}`} d={wire.side === 'out' ? curve(p, mouse) : curve(mouse, p)} />;
                })()}
            </svg>
            {wf.nodes.map((n) => {
              const def = nodeDef(n.type)!;
              const list = byNode.get(n.id) ?? [];
              const done = list.filter((j) => j?.status === 'done').length;
              const failed = list.find((j) => j?.status === 'failed');
              const active = list.some((j) => j?.status === 'running' || j?.status === 'queued');
              const state = n.locked ? 'locked' : failed ? 'failed' : active ? 'running' : list.length && done === list.length ? 'done' : '';
              const thumbs = (n.locked ? (n.result ?? []) : list.filter((j) => j?.status === 'done').map((j) => j.outputs.filter(isMedia))).flat().slice(0, 4);
              const rows = Math.max(def.inputs.length, def.outputs.length);
              return (
                <div key={n.id} className={`wf-node ${sel === n.id ? 'sel' : ''} ${state}`} style={{ left: n.x, top: n.y, width: W }} onMouseDown={() => setSel(n.id)}>
                  <div
                    className="wf-head"
                    onMouseDown={(e) => {
                      if (e.button !== 0) return;
                      drag.current = { kind: 'node', id: n.id, sx: e.clientX, sy: e.clientY, nx: n.x, ny: n.y, moved: false };
                    }}
                  >
                    <span className={`wf-group g-${def.group === 'Nguồn' ? 'src' : def.group === 'Tạo' ? 'gen' : 'proc'}`} />
                    <span className="wf-title">{(n.data.title as string) || def.label}</span>
                    {n.locked && <span title="Đã khoá kết quả">🔒</span>}
                    <button className="wf-x" title="Xoá node" onMouseDown={(e) => e.stopPropagation()} onClick={() => removeNode(n.id)}>
                      ×
                    </button>
                  </div>
                  <div className="wf-body" style={{ height: rows * ROW }}>
                    {def.inputs.map((s, i) => (
                      <div key={s.id} className="wf-sock in" style={{ top: i * ROW }}>
                        <span
                          className={`dot t-${s.type}`}
                          data-socket={`${n.id}|${s.id}|in`}
                          title={`${s.label} (${s.type}${s.multi ? ', nhiều dây' : ''})`}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            if (e.button !== 0) return;
                            drag.current = { kind: 'wire', side: 'in', node: n.id, socket: s.id, type: s.type };
                            setWire(drag.current);
                            setMouse(inPos(n, s.id));
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const p = toWorld(e.clientX, e.clientY);
                            setMenu({ x: n.x - W - 80, y: n.y, sx: p.sx, sy: p.sy, from: { side: 'in', node: n.id, socket: s.id, type: s.type } });
                          }}
                        />
                        {s.label}
                        {s.required ? ' *' : ''}
                      </div>
                    ))}
                    {def.outputs.map((s, i) => (
                      <div key={s.id} className="wf-sock out" style={{ top: i * ROW }}>
                        {s.label}
                        <span
                          className={`dot t-${s.type}`}
                          data-socket={`${n.id}|${s.id}|out`}
                          title={`${s.label} (${s.type})`}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            if (e.button !== 0) return;
                            drag.current = { kind: 'wire', side: 'out', node: n.id, socket: s.id, type: s.type };
                            setWire(drag.current);
                            setMouse(outPos(n, s.id));
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const p = toWorld(e.clientX, e.clientY);
                            setMenu({ x: n.x + W + 80, y: n.y, sx: p.sx, sy: p.sy, from: { side: 'out', node: n.id, socket: s.id, type: s.type } });
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="wf-sum">{summary(n)}</div>
                  {(list.length > 0 || n.locked) && (
                    <div className="wf-status">
                      {n.locked ? `Khoá ${n.result?.length ?? 0} kết quả` : failed ? `Lỗi: ${failed.error ?? ''}`.slice(0, 80) : `${done}/${list.length} xong`}
                    </div>
                  )}
                  {thumbs.length > 0 && (
                    <div className="wf-thumbs">
                      {thumbs.map((p) => (
                        <Media key={p} path={p} className="wf-thumb" />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {menu && (
            <div className="wf-menu" style={{ left: menu.sx, top: menu.sy }} onMouseDown={(e) => e.stopPropagation()}>
              <div className="wf-lib-h">{menu.from ? `Nối ${menu.from.type} vào…` : 'Thêm node'}</div>
              {(menu.from ? nodesFor(menu.from.type, menu.from.side === 'out' ? 'input' : 'output') : types).map((t) => (
                <button key={t} className="wf-lib-item" onClick={() => addNode(t, { x: menu.x, y: menu.y }, menu.from)}>
                  {NODE_DEFS[t].label}
                </button>
              ))}
            </div>
          )}
          <div className="wf-zoom">{Math.round(view.z * 100)}%</div>
        </div>
        {selected && (
          <div className="wf-inspector">
            <Inspector
              key={selected.id}
              node={selected}
              results={results(selected.id)}
              onData={(d) => patchData(selected.id, d)}
              onNode={(p) => patchNode(selected.id, p)}
              onRemove={() => removeNode(selected.id)}
            />
          </div>
        )}
      </div>
    </>
  );
}

function summary(n: WfNode): string {
  const d = n.data;
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  switch (n.type) {
    case 'prompt':
      return s(d.text).slice(0, 70) || 'Chưa có nội dung';
    case 'batch_prompt': {
      const lines = s(d.text).split('\n').filter((l) => l.trim()).length;
      return lines ? `${lines} dòng` : 'Chưa có dòng nào';
    }
    case 'prompt_writer':
      return `${d.count ?? 1} prompt ${d.target === 'video' ? 'video' : 'ảnh'}${s(d.idea) ? ` · ${s(d.idea).slice(0, 40)}` : ''}`;
    case 'reference':
    case 'batch_loader':
    case 'video_input': {
      const k = Array.isArray(d.files) ? d.files.length : 0;
      return k ? `${k} tệp` : 'Chưa có tệp';
    }
    case 'gen_image':
    case 'gen_video':
    case 'tts':
      return [s(d.model), s(d.voice), s(d.prompt).slice(0, 30)].filter(Boolean).join(' · ') || 'Chưa chọn model';
    case 'join':
      return d.transition && d.transition !== 'none' ? `Chuyển cảnh ${d.transition}` : 'Nối liền';
    case 'upscale_image':
    case 'upscale_video':
      return `${d.engine === 'realesrgan' ? 'Real-ESRGAN' : 'ffmpeg'} ×${d.scale ?? 2}`;
    default:
      return '';
  }
}

function Inspector({
  node,
  results,
  onData,
  onNode,
  onRemove,
}: {
  node: WfNode;
  results: string[][] | null;
  onData: (d: Record<string, unknown>) => void;
  onNode: (p: Partial<WfNode>) => void;
  onRemove: () => void;
}) {
  const { meta } = useApp();
  const def = nodeDef(node.type)!;
  const d = node.data;
  const s = (k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
  const num = (k: string, f: number) => (typeof d[k] === 'number' ? (d[k] as number) : f);
  const uploads = (Array.isArray(d.uploads) ? d.uploads : (Array.isArray(d.files) ? (d.files as string[]).map((p) => ({ path: p, name: p.split('/').pop()! })) : [])) as UploadedFile[];
  const setFiles = (f: UploadedFile[]) => onData({ uploads: f, files: f.map((x) => x.path) });

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{def.label}</strong>
        <button className="btn sm" onClick={onRemove}>
          Xoá node
        </button>
      </div>
      <div className="hint">{def.hint}</div>
      <label className="field">
        Tên hiển thị (tuỳ chọn)
        <input type="text" value={s('title')} onChange={(e) => onData({ title: e.target.value })} placeholder={def.label} />
      </label>

      {(node.type === 'prompt' || node.type === 'batch_prompt') && (
        <label className="field">
          {node.type === 'prompt' ? 'Nội dung' : 'Mỗi dòng một prompt'}
          <textarea rows={node.type === 'prompt' ? 5 : 10} value={s('text')} onChange={(e) => onData({ text: e.target.value })} placeholder={node.type === 'prompt' ? 'Phong cách điện ảnh, ánh sáng vàng…' : 'Dòng 1\nDòng 2\n…'} />
        </label>
      )}

      {node.type === 'prompt_writer' && (
        <>
          <label className="field">
            Ý tưởng (dùng khi không nối dây vào "Ý tưởng")
            <textarea rows={4} value={s('idea')} onChange={(e) => onData({ idea: e.target.value })} placeholder="Quảng cáo nước ép cam cho mùa hè" />
          </label>
          <div className="fields">
            <label className="field">
              Viết cho
              <select value={s('target') || 'image'} onChange={(e) => onData({ target: e.target.value, category: '' })}>
                <option value="image">Ảnh</option>
                <option value="video">Video</option>
              </select>
            </label>
            <label className="field">
              Số prompt
              <input type="number" min={1} max={20} value={num('count', 3)} onChange={(e) => onData({ count: Number(e.target.value) })} />
            </label>
            <label className="field">
              Loại prompt
              <select value={s('category')} onChange={(e) => onData({ category: e.target.value })}>
                <option value="">Tự do</option>
                {(meta?.llm.categories[s('target') === 'video' ? 'video' : 'image'] ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Ngôn ngữ
              <select value={s('lang') || 'en'} onChange={(e) => onData({ lang: e.target.value })}>
                <option value="en">Tiếng Anh</option>
                <option value="same">Như ý tưởng</option>
              </select>
            </label>
          </div>
          {!meta?.llm.current && <div className="hint" style={{ color: 'var(--warn)' }}>Chưa cài LLM trong Cài đặt & API: node này sẽ báo lỗi khi chạy.</div>}
        </>
      )}

      {(node.type === 'reference' || node.type === 'batch_loader') && <FileDrop label="Thả ảnh vào đây hoặc bấm để chọn" files={uploads} onChange={setFiles} />}
      {node.type === 'video_input' && <FileDrop label="Thả video vào đây hoặc bấm để chọn" accept="video/*" files={uploads} onChange={setFiles} />}

      {(node.type === 'gen_image' || node.type === 'gen_video') &&
        (() => {
          const kind = node.type === 'gen_image' ? 'image' : 'video';
          const stage = (d.stage as Stage) ?? defaultStage(meta!.providers, kind);
          return (
            <>
              <label className="field">
                Prompt thêm (ghép sau prompt nối vào; dùng @nhân_vật, --ar 9:16… như trang Tạo)
                <textarea rows={3} value={s('prompt')} onChange={(e) => onData({ prompt: e.target.value })} />
              </label>
              <StageEditor title="Model" kind={kind} stage={kind === 'video' ? stage : stage} onChange={(st) => onData({ stage: st, ...toSpec(st, kind) })} />
              {kind === 'video' && <div className="hint">Mỗi lần chạy tạo một video (số lượng của model bị bỏ qua để nối cảnh đúng thứ tự).</div>}
            </>
          );
        })()}

      {node.type === 'tts' &&
        (() => {
          const providers = meta!.providers.filter((p) => p.models.some((m) => m.kind === 'audio'));
          const models = providers.find((p) => p.id === s('provider'))?.models.filter((m) => m.kind === 'audio') ?? [];
          const m = models.find((x) => x.id === s('model'));
          return (
            <div className="fields">
              <label className="field">
                Nhà cung cấp
                <select
                  value={s('provider')}
                  onChange={(e) => {
                    const mm = providers.find((p) => p.id === e.target.value)?.models.find((x) => x.kind === 'audio');
                    onData({ provider: e.target.value, model: mm?.id ?? '', voice: mm?.voices?.[0] ?? '' });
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
                <select value={s('model')} onChange={(e) => onData({ model: e.target.value, voice: models.find((x) => x.id === e.target.value)?.voices?.[0] ?? '' })}>
                  {models.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </label>
              {!!m?.voices?.length && (
                <label className="field">
                  Giọng
                  <select value={s('voice')} onChange={(e) => onData({ voice: e.target.value })}>
                    {m.voices.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {m?.speeds && (
                <label className="field">
                  Tốc độ ({num('speed', 1).toFixed(2)}×)
                  <input type="range" min={0.5} max={2} step={0.05} value={num('speed', 1)} onChange={(e) => onData({ speed: Number(e.target.value) })} />
                </label>
              )}
              {m?.supportsStyle && (
                <label className="field">
                  Cách đọc
                  <input type="text" value={s('style')} onChange={(e) => onData({ style: e.target.value })} placeholder="Ấm áp, chậm rãi" />
                </label>
              )}
            </div>
          );
        })()}

      {node.type === 'join' && (
        <>
          <Seg
            value={(s('transition') || 'none') as 'none' | 'fade' | 'crossfade'}
            onChange={(v) => onData({ transition: v })}
            options={[
              ['none', 'Nối liền'],
              ['fade', 'Mờ qua đen'],
              ['crossfade', 'Hoà cảnh'],
            ]}
          />
          <div className="fields">
            {s('transition') && s('transition') !== 'none' && (
              <label className="field">
                Thời lượng chuyển (giây)
                <input type="number" min={0.1} max={3} step={0.1} value={num('duration', 0.5)} onChange={(e) => onData({ duration: Number(e.target.value) })} />
              </label>
            )}
            <label className="field">
              Cắt đầu mỗi clip (giây)
              <input type="number" min={0} max={10} step={0.1} value={num('trimStart', 0)} onChange={(e) => onData({ trimStart: Number(e.target.value) })} />
            </label>
            <label className="field">
              Cắt cuối mỗi clip (giây)
              <input type="number" min={0} max={10} step={0.1} value={num('trimEnd', 0)} onChange={(e) => onData({ trimEnd: Number(e.target.value) })} />
            </label>
          </div>
          <div className="hint">Thứ tự ghép: theo thứ tự dây nối vào, mỗi dây lần lượt từng mục của batch.</div>
        </>
      )}

      {(node.type === 'upscale_image' || node.type === 'upscale_video') && (
        <>
          <Seg
            value={(s('engine') || 'ffmpeg') as 'realesrgan' | 'ffmpeg'}
            onChange={(v) => onData({ engine: v })}
            options={[
              ['realesrgan', 'Real-ESRGAN (AI)'],
              ['ffmpeg', 'ffmpeg (nhanh)'],
            ]}
          />
          {s('engine') === 'realesrgan' && !meta?.tools.realesrgan && <div className="hint" style={{ color: 'var(--warn)' }}>Máy chủ chưa có Real-ESRGAN (đặt REALESRGAN_PATH): node này sẽ lỗi khi chạy.</div>}
          <div className="fields">
            <label className="field">
              Phóng to
              <select value={num('scale', 2)} onChange={(e) => onData({ scale: Number(e.target.value) })}>
                <option value={2}>×2</option>
                <option value={3}>×3</option>
                <option value={4}>×4</option>
              </select>
            </label>
            {s('engine') === 'realesrgan' && (
              <label className="field">
                Model
                <select value={s('model')} onChange={(e) => onData({ model: e.target.value })}>
                  <option value="">Mặc định</option>
                  {(meta?.tools.realesrganModels ?? []).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </>
      )}

      {def.lockable && (
        <div className="stack" style={{ gap: 6, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          {node.locked ? (
            <>
              <div className="hint">Đã khoá {node.result?.length ?? 0} kết quả: lần chạy sau dùng lại, không tạo lại.</div>
              <button className="btn sm" onClick={() => onNode({ locked: false })}>
                Mở khoá (tạo lại lần sau)
              </button>
            </>
          ) : (
            <button className="btn sm" disabled={!results} onClick={() => results && onNode({ locked: true, result: results })} title={results ? '' : 'Chạy xong node này trước'}>
              Khoá kết quả này
            </button>
          )}
        </div>
      )}
      {(node.result?.length ?? 0) > 0 && node.locked && (
        <div className="wf-thumbs big">
          {node.result!.flat().map((p) => (
            <Media key={p} path={p} className="wf-thumb" controls />
          ))}
        </div>
      )}
    </div>
  );
}
