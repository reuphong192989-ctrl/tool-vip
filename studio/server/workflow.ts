/**
 * Workflow canvas model, shared by the editor and the server (pure: no Node imports).
 *
 * Nodes pass values through typed sockets. A value is a list of "items": a batch node (batch_prompt, batch_loader,
 * video_input, prompt_writer with several prompts) makes several items, and every node after it runs once per
 * item. A node fed by several batches pairs them item by item (a single item is reused for every item). Multi
 * inputs (refs, videos to join) take everything connected to them. `join` collects all items into one video.
 */

export type SocketType = 'text' | 'image' | 'video' | 'audio';

export interface SocketDef {
  id: string;
  type: SocketType;
  label: string;
  /** Several connections allowed (refs, videos to join). */
  multi?: boolean;
  required?: boolean;
}

export interface NodeDef {
  label: string;
  group: 'Nguồn' | 'Tạo' | 'Xử lý';
  hint: string;
  inputs: SocketDef[];
  outputs: SocketDef[];
  /** Has results that can be locked (kept and reused on the next run). */
  lockable?: boolean;
}

export const NODE_DEFS = {
  prompt: { label: 'Prompt', group: 'Nguồn', hint: 'Một đoạn văn bản.', inputs: [], outputs: [{ id: 'text', type: 'text', label: 'Văn bản' }] },
  batch_prompt: {
    label: 'Prompt hàng loạt',
    group: 'Nguồn',
    hint: 'Mỗi dòng một prompt: mọi node phía sau chạy lại cho từng dòng.',
    inputs: [],
    outputs: [{ id: 'text', type: 'text', label: 'Từng dòng' }],
  },
  prompt_writer: {
    label: 'Viết prompt (LLM)',
    group: 'Nguồn',
    hint: 'LLM viết N prompt từ ý tưởng và ảnh mẫu, theo loại prompt. N > 1 thì chạy như prompt hàng loạt.',
    inputs: [
      { id: 'idea', type: 'text', label: 'Ý tưởng' },
      { id: 'images', type: 'image', label: 'Ảnh mẫu', multi: true },
    ],
    outputs: [{ id: 'text', type: 'text', label: 'Prompt' }],
  },
  reference: { label: 'Ảnh tham chiếu', group: 'Nguồn', hint: 'Một hoặc vài ảnh dùng chung cho mọi lần chạy.', inputs: [], outputs: [{ id: 'image', type: 'image', label: 'Ảnh' }] },
  batch_loader: {
    label: 'Ảnh hàng loạt',
    group: 'Nguồn',
    hint: 'Nhiều ảnh: mọi node phía sau chạy lại cho từng ảnh.',
    inputs: [],
    outputs: [{ id: 'image', type: 'image', label: 'Từng ảnh' }],
  },
  video_input: { label: 'Video có sẵn', group: 'Nguồn', hint: 'Một hoặc nhiều video tải lên (nhiều video thì chạy từng cái).', inputs: [], outputs: [{ id: 'video', type: 'video', label: 'Video' }] },
  gen_image: {
    label: 'Tạo ảnh',
    group: 'Tạo',
    hint: 'Prompt (+ ảnh tham chiếu) → ảnh.',
    inputs: [
      { id: 'prompt', type: 'text', label: 'Prompt' },
      { id: 'refs', type: 'image', label: 'Tham chiếu', multi: true },
    ],
    outputs: [{ id: 'image', type: 'image', label: 'Ảnh' }],
    lockable: true,
  },
  gen_video: {
    label: 'Tạo video',
    group: 'Tạo',
    hint: 'Prompt (+ khung đầu / khung cuối / tham chiếu) → video.',
    inputs: [
      { id: 'prompt', type: 'text', label: 'Prompt' },
      { id: 'first', type: 'image', label: 'Khung đầu' },
      { id: 'last', type: 'image', label: 'Khung cuối' },
      { id: 'refs', type: 'image', label: 'Tham chiếu', multi: true },
    ],
    outputs: [{ id: 'video', type: 'video', label: 'Video' }],
    lockable: true,
  },
  tts: {
    label: 'Giọng đọc',
    group: 'Tạo',
    hint: 'Văn bản → giọng đọc.',
    inputs: [{ id: 'text', type: 'text', label: 'Văn bản', required: true }],
    outputs: [{ id: 'audio', type: 'audio', label: 'Âm thanh' }],
    lockable: true,
  },
  frame_extract: {
    label: 'Khung cuối',
    group: 'Xử lý',
    hint: 'Lấy khung hình cuối của video, để nối cảnh sau.',
    inputs: [{ id: 'video', type: 'video', label: 'Video', required: true }],
    outputs: [{ id: 'image', type: 'image', label: 'Khung cuối' }],
  },
  join: {
    label: 'Ghép video',
    group: 'Xử lý',
    hint: 'Ghép mọi video nối vào (theo thứ tự dây, rồi theo từng lần chạy), cắt đầu/cuối, chuyển cảnh.',
    inputs: [{ id: 'videos', type: 'video', label: 'Video', multi: true, required: true }],
    outputs: [{ id: 'video', type: 'video', label: 'Video' }],
  },
  upscale_image: {
    label: 'Nâng độ phân giải ảnh',
    group: 'Xử lý',
    hint: 'Real-ESRGAN hoặc ffmpeg.',
    inputs: [{ id: 'image', type: 'image', label: 'Ảnh', required: true }],
    outputs: [{ id: 'image', type: 'image', label: 'Ảnh' }],
  },
  upscale_video: {
    label: 'Nâng độ phân giải video',
    group: 'Xử lý',
    hint: 'Real-ESRGAN hoặc ffmpeg.',
    inputs: [{ id: 'video', type: 'video', label: 'Video', required: true }],
    outputs: [{ id: 'video', type: 'video', label: 'Video' }],
  },
} satisfies Record<string, NodeDef>;

export type NodeType = keyof typeof NODE_DEFS;
export const nodeDef = (t: string): NodeDef | undefined => (NODE_DEFS as Record<string, NodeDef>)[t];

export interface WfNode {
  id: string;
  type: NodeType;
  x: number;
  y: number;
  /** Node settings (text, files, provider/model/params…), see the editor. */
  data: Record<string, unknown>;
  /** Locked: reuse `result` instead of generating again. */
  locked?: boolean;
  /** Files from the last run, one list per item. */
  result?: string[][];
}

export interface WfEdge {
  id: string;
  from: { node: string; socket: string };
  to: { node: string; socket: string };
}

export interface Workflow {
  version: 1;
  name?: string;
  nodes: WfNode[];
  edges: WfEdge[];
}

export const MAX_NODES = 200;

/** Can an output of `from` connect to an input of `to`? */
export function canConnect(wf: Workflow, from: { node: string; socket: string }, to: { node: string; socket: string }): string | null {
  if (from.node === to.node) return 'Không nối node vào chính nó';
  const a = wf.nodes.find((n) => n.id === from.node);
  const b = wf.nodes.find((n) => n.id === to.node);
  const out = a && nodeDef(a.type)?.outputs.find((s) => s.id === from.socket);
  const inp = b && nodeDef(b.type)?.inputs.find((s) => s.id === to.socket);
  if (!out || !inp) return 'Socket không tồn tại';
  if (out.type !== inp.type) return `Không nối ${out.type} vào ${inp.type}`;
  if (wf.edges.some((e) => e.from.node === from.node && e.from.socket === from.socket && e.to.node === to.node && e.to.socket === to.socket)) return 'Đã nối rồi';
  // A connection that would make a loop.
  const seen = new Set<string>();
  const stack = [to.node];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === from.node) return 'Không được nối thành vòng';
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of wf.edges) if (e.from.node === id) stack.push(e.to.node);
  }
  return null;
}

/** Adds an edge; a single input drops its previous connection. */
export function connect(wf: Workflow, from: WfEdge['from'], to: WfEdge['to'], id: string): Workflow {
  const b = wf.nodes.find((n) => n.id === to.node)!;
  const multi = nodeDef(b.type)?.inputs.find((s) => s.id === to.socket)?.multi;
  const edges = multi ? wf.edges : wf.edges.filter((e) => !(e.to.node === to.node && e.to.socket === to.socket));
  return { ...wf, edges: [...edges, { id, from, to }] };
}

/** Node types that have an input (or output) of this type: what the socket menu offers. */
export function nodesFor(type: SocketType, side: 'input' | 'output'): NodeType[] {
  return (Object.keys(NODE_DEFS) as NodeType[]).filter((t) => (side === 'input' ? NODE_DEFS[t].inputs : NODE_DEFS[t].outputs).some((s: SocketDef) => s.type === type));
}

/** Nodes in run order; throws on loops. */
export function topoSort(wf: Workflow): WfNode[] {
  const indeg = new Map(wf.nodes.map((n) => [n.id, 0]));
  for (const e of wf.edges) indeg.set(e.to.node, (indeg.get(e.to.node) ?? 0) + 1);
  const queue = wf.nodes.filter((n) => !indeg.get(n.id));
  const out: WfNode[] = [];
  while (queue.length) {
    const n = queue.shift()!;
    out.push(n);
    for (const e of wf.edges.filter((x) => x.from.node === n.id)) {
      indeg.set(e.to.node, indeg.get(e.to.node)! - 1);
      if (indeg.get(e.to.node) === 0) queue.push(wf.nodes.find((x) => x.id === e.to.node)!);
    }
  }
  if (out.length !== wf.nodes.length) throw new Error('Workflow có vòng lặp');
  return out;
}

/** Problems that stop a run, in plain words (empty = fine). */
export function validateWorkflow(wf: Workflow): string[] {
  const errs: string[] = [];
  if (!Array.isArray(wf?.nodes) || !wf.nodes.length) return ['Workflow chưa có node nào'];
  if (wf.nodes.length > MAX_NODES) errs.push(`Tối đa ${MAX_NODES} node`);
  const ids = new Set<string>();
  for (const n of wf.nodes) {
    if (ids.has(n.id)) errs.push(`Trùng id node ${n.id}`);
    ids.add(n.id);
    if (!nodeDef(n.type)) errs.push(`Loại node không có: ${n.type}`);
  }
  for (const e of wf.edges ?? []) {
    const a = wf.nodes.find((n) => n.id === e.from.node);
    const b = wf.nodes.find((n) => n.id === e.to.node);
    const out = a && nodeDef(a.type)?.outputs.find((s) => s.id === e.from.socket);
    const inp = b && nodeDef(b.type)?.inputs.find((s) => s.id === e.to.socket);
    if (!out || !inp) errs.push(`Dây ${e.id} nối tới socket không tồn tại`);
    else if (out.type !== inp.type) errs.push(`Dây ${e.id}: ${out.type} không nối được vào ${inp.type}`);
  }
  for (const n of wf.nodes) {
    const def = nodeDef(n.type);
    if (!def) continue;
    for (const s of def.inputs) {
      const count = wf.edges.filter((e) => e.to.node === n.id && e.to.socket === s.id).length;
      if (s.required && !count) errs.push(`${def.label}: chưa nối "${s.label}"`);
      if (!s.multi && count > 1) errs.push(`${def.label}: "${s.label}" chỉ nhận một dây`);
    }
  }
  try {
    topoSort(wf);
  } catch (e) {
    errs.push((e as Error).message);
  }
  return errs;
}

/**
 * Lays the nodes out left to right by depth (longest path from a source), stacked in each column.
 * Returns new positions; the editor uses it for "Tự sắp xếp".
 */
export function autoLayout(wf: Workflow, colWidth = 300, rowHeight = 190): Record<string, { x: number; y: number }> {
  const depth = new Map<string, number>();
  let order: WfNode[];
  try {
    order = topoSort(wf);
  } catch {
    order = wf.nodes;
  }
  for (const n of order) {
    const parents = wf.edges.filter((e) => e.to.node === n.id).map((e) => depth.get(e.from.node) ?? 0);
    depth.set(n.id, parents.length ? Math.max(...parents) + 1 : 0);
  }
  const cols = new Map<number, string[]>();
  for (const n of order) cols.set(depth.get(n.id)!, [...(cols.get(depth.get(n.id)!) ?? []), n.id]);
  const pos: Record<string, { x: number; y: number }> = {};
  for (const [d, list] of cols) list.forEach((id, i) => (pos[id] = { x: 40 + d * colWidth, y: 40 + i * rowHeight }));
  return pos;
}
