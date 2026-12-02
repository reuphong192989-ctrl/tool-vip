import { parsePromptLine } from './prompts.ts';
import type { CharacterLibrary } from './characters.ts';
import type { GenParams, JobDep, JobInput, ModelInfo, UpscaleSpec } from './types.ts';
import { nodeDef, topoSort, validateWorkflow, type WfNode, type Workflow } from './workflow.ts';

/**
 * Turns a canvas workflow into one queue batch. Every node produces a list of items; generation nodes become one
 * job per item, wired with the queue's dependencies (start frame, last frame, reference, tool input).
 */

/** One value flowing on a wire: text, files that already exist, or the result of a job of this batch. */
interface Item {
  text?: string;
  files?: string[];
  job?: string;
  transform?: 'lastFrame';
}

export interface WorkflowDeps {
  batchId: string;
  label: string;
  chars: CharacterLibrary;
  findModel: (provider: string, model: string) => ModelInfo | undefined;
  /** Prompt writer (LLM). Absent in a dry run: then the node yields `count` placeholder prompts. */
  writePrompts?: (req: { idea: string; images: string[]; count: number; category?: string; target: 'image' | 'video'; lang?: string }) => Promise<string[]>;
  callbackUrl?: string;
}

export interface CompiledWorkflow {
  jobs: (JobInput & { tempId: string })[];
  /** Node id → number of items it produced (or will produce). */
  items: Record<string, number>;
}

const MAX_JOBS = 1000;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

export async function compileWorkflow(wf: Workflow, deps: WorkflowDeps): Promise<CompiledWorkflow> {
  const problems = validateWorkflow(wf);
  if (problems.length) throw new Error(problems.join(' · '));
  const out = new Map<string, Item[]>();
  const jobs: CompiledWorkflow['jobs'] = [];
  const items: Record<string, number> = {};
  let index = 0;

  const name = (n: WfNode) => `${nodeDef(n.type)!.label}${str(n.data.title) ? ` "${str(n.data.title)}"` : ''}`;
  /** Items arriving on one input socket, one list per connected wire (in wire order). */
  const incoming = (n: WfNode, socket: string) => wf.edges.filter((e) => e.to.node === n.id && e.to.socket === socket).map((e) => out.get(e.from.node) ?? []);
  /** How many times a node runs: lists of length 1 are reused, the others must agree. */
  const runs = (n: WfNode, lists: Item[][]) => {
    const long = [...new Set(lists.map((l) => l.length).filter((x) => x !== 1))];
    if (lists.some((l) => !l.length)) throw new Error(`${name(n)}: một đầu vào không có dữ liệu`);
    if (long.length > 1) throw new Error(`${name(n)}: các nhánh hàng loạt nối vào có số mục khác nhau (${long.join(' và ')})`);
    return long[0] ?? 1;
  };
  const at = (list: Item[] | undefined, k: number) => (list ? list[list.length === 1 ? 0 : k] : undefined);
  const push = (n: WfNode, k: number, job: Omit<JobInput, 'batchId' | 'index' | 'label' | 'tag'>) => {
    if (jobs.length >= MAX_JOBS) throw new Error(`Workflow tạo quá ${MAX_JOBS} job`);
    const tempId = `w${jobs.length}`;
    jobs.push({ ...job, tempId, batchId: deps.batchId, index: index++, label: deps.label, tag: `${n.id}#${k}`, callbackUrl: deps.callbackUrl });
    return tempId;
  };
  /** Adds an image item to a job as a fixed file or as a dependency. */
  const attach = (item: Item | undefined, use: JobDep['use'], job: { refs: string[]; deps: JobDep[]; firstFrame?: string; lastFrame?: string; inputs?: string[] }) => {
    if (!item) return;
    if (item.job) job.deps.push({ jobId: item.job, use, ...(item.transform ? { transform: item.transform } : {}) });
    else if (item.files?.length) {
      if (use === 'ref') job.refs.push(...item.files);
      else if (use === 'firstFrame') job.firstFrame = item.files[0];
      else if (use === 'lastFrame') job.lastFrame = item.files[0];
      else job.inputs!.push(...item.files);
    }
  };
  const stageOf = (n: WfNode, kind: 'image' | 'video' | 'audio') => {
    const provider = str(n.data.provider);
    const model = str(n.data.model);
    const m = deps.findModel(provider, model);
    if (!m) throw new Error(`${name(n)}: chưa chọn model hoặc model không có (${provider}/${model})`);
    if (m.kind !== kind) throw new Error(`${name(n)}: ${m.label} không phải model ${kind}`);
    return { provider, model, m, params: { ...((n.data.params as GenParams) ?? {}) } };
  };

  for (const n of topoSort(wf)) {
    const def = nodeDef(n.type)!;
    if (n.locked && def.lockable && n.result?.length) {
      out.set(n.id, n.result.map((files) => ({ files })));
      items[n.id] = n.result.length;
      continue;
    }
    let list: Item[] = [];
    switch (n.type) {
      case 'prompt': {
        const t = str(n.data.text).trim();
        if (!t) throw new Error(`${name(n)}: chưa có nội dung`);
        list = [{ text: t }];
        break;
      }
      case 'batch_prompt': {
        list = str(n.data.text)
          .replace(/\r/g, '')
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .map((text) => ({ text }));
        if (!list.length) throw new Error(`${name(n)}: chưa có dòng nào`);
        break;
      }
      case 'prompt_writer': {
        const ideas = incoming(n, 'idea').flat().map((i) => i.text ?? '');
        if (!ideas.length) ideas.push(str(n.data.idea));
        if (!ideas.some((i) => i.trim())) throw new Error(`${name(n)}: chưa có ý tưởng`);
        const images = incoming(n, 'images').flat();
        if (images.some((i) => i.job)) throw new Error(`${name(n)}: ảnh mẫu phải là ảnh có sẵn (Ảnh tham chiếu / Ảnh hàng loạt), không phải ảnh sẽ tạo`);
        const count = Math.max(1, Math.min(20, Number(n.data.count) || 1));
        const target = n.data.target === 'video' ? 'video' : 'image';
        for (const idea of ideas.filter((i) => i.trim())) {
          const prompts = deps.writePrompts
            ? await deps.writePrompts({ idea, images: images.flatMap((i) => i.files ?? []), count, category: str(n.data.category) || undefined, target, lang: str(n.data.lang) || undefined })
            : Array.from({ length: count }, (_, i) => `${idea} (${i + 1})`);
          list.push(...prompts.map((text) => ({ text })));
        }
        break;
      }
      case 'reference': {
        const files = strs(n.data.files);
        if (!files.length) throw new Error(`${name(n)}: chưa có ảnh`);
        list = [{ files }];
        break;
      }
      case 'batch_loader':
      case 'video_input': {
        list = strs(n.data.files).map((f) => ({ files: [f] }));
        if (!list.length) throw new Error(`${name(n)}: chưa có tệp`);
        break;
      }
      case 'gen_image':
      case 'gen_video': {
        const kind = n.type === 'gen_image' ? 'image' : 'video';
        const st = stageOf(n, kind);
        const prompt = incoming(n, 'prompt');
        const refs = incoming(n, 'refs');
        const first = incoming(n, 'first');
        const last = incoming(n, 'last');
        const N = runs(n, [...prompt, ...refs, ...first, ...last]);
        for (let k = 0; k < N; k++) {
          const raw = [at(prompt[0], k)?.text, str(n.data.prompt)].filter((s) => s?.trim()).join(' ');
          if (!raw.trim()) throw new Error(`${name(n)}: chưa có prompt (nối node Prompt hoặc gõ prompt trong node)`);
          const parsed = parsePromptLine(raw);
          const expanded = deps.chars.expand(parsed.prompt, parsed.mentions, { withVoice: kind === 'video' });
          const params: GenParams = { ...st.params, ...parsed.params };
          if (kind === 'image') delete params.durationSeconds;
          else delete params.count;
          const job = { refs: [...expanded.refs], deps: [] as JobDep[], firstFrame: undefined as string | undefined, lastFrame: undefined as string | undefined };
          for (const r of refs) attach(at(r, k), 'ref', job);
          attach(at(first[0], k), 'firstFrame', job);
          attach(at(last[0], k), 'lastFrame', job);
          if (job.lastFrame || job.deps.some((d) => d.use === 'lastFrame')) {
            if (!st.m.supportsLastFrame) throw new Error(`${name(n)}: ${st.m.label} không nhận khung cuối`);
          }
          if ((job.firstFrame || job.deps.some((d) => d.use === 'firstFrame')) && kind === 'video' && !st.m.supportsFirstFrame) throw new Error(`${name(n)}: ${st.m.label} không nhận khung đầu`);
          const id = push(n, k, {
            provider: st.provider,
            model: st.model,
            kind,
            prompt: expanded.prompt,
            params,
            refs: [...new Set(job.refs)],
            firstFrame: job.firstFrame,
            lastFrame: job.lastFrame,
            deps: job.deps,
            characters: expanded.ids,
          });
          list.push({ job: id });
        }
        break;
      }
      case 'tts': {
        const st = stageOf(n, 'audio');
        const text = incoming(n, 'text');
        const N = runs(n, text);
        const voice = str(n.data.voice) || st.m.voices?.[0];
        if (voice && st.m.voices?.length && !st.m.voices.includes(voice)) throw new Error(`${name(n)}: giọng "${voice}" không có`);
        const params: GenParams = {
          voice,
          ...(st.m.speeds && Number(n.data.speed) && Number(n.data.speed) !== 1 ? { speed: Math.max(0.25, Math.min(4, Number(n.data.speed))) } : {}),
          ...(st.m.supportsStyle && str(n.data.style).trim() ? { style: str(n.data.style).trim() } : {}),
        };
        for (let k = 0; k < N; k++) {
          const t = at(text[0], k)?.text?.trim();
          if (!t) throw new Error(`${name(n)}: văn bản trống`);
          list.push({ job: push(n, k, { provider: st.provider, model: st.model, kind: 'audio', prompt: t.slice(0, st.m.maxChars ?? 4000), params, refs: [], deps: [], characters: [] }) });
        }
        break;
      }
      case 'frame_extract': {
        const src = incoming(n, 'video');
        const N = runs(n, src);
        for (let k = 0; k < N; k++) {
          const it = at(src[0], k)!;
          if (it.job) list.push({ job: it.job, transform: 'lastFrame' });
          else {
            const id = push(n, k, { provider: 'local', model: 'lastFrame', kind: 'tool', tool: { op: 'lastFrame' }, prompt: 'Khung cuối', params: {}, refs: [], inputs: it.files ?? [], deps: [], characters: [] });
            list.push({ job: id });
          }
        }
        break;
      }
      case 'join': {
        const all = incoming(n, 'videos').flat();
        if (all.length < 2) throw new Error(`${name(n)}: cần ít nhất 2 video (đang có ${all.length})`);
        const job = { refs: [] as string[], deps: [] as JobDep[], inputs: [] as string[] };
        for (const it of all) attach(it, 'input', job);
        const t = str(n.data.transition);
        const id = push(n, 0, {
          provider: 'local',
          model: 'concat',
          kind: 'tool',
          tool: {
            op: 'concat',
            join: {
              trimStart: Math.max(0, Number(n.data.trimStart) || 0),
              trimEnd: Math.max(0, Number(n.data.trimEnd) || 0),
              transition: t === 'fade' || t === 'crossfade' ? t : 'none',
              duration: Number(n.data.duration) || 0.5,
            },
          },
          prompt: `Ghép ${all.length} video`,
          params: {},
          refs: [],
          inputs: job.inputs,
          deps: job.deps,
          characters: [],
        });
        list = [{ job: id }];
        break;
      }
      case 'upscale_image':
      case 'upscale_video': {
        const src = incoming(n, n.type === 'upscale_image' ? 'image' : 'video');
        const N = runs(n, src);
        const spec: UpscaleSpec = {
          engine: n.data.engine === 'realesrgan' ? 'realesrgan' : 'ffmpeg',
          scale: n.data.scale === 3 || n.data.scale === 4 ? n.data.scale : 2,
          model: str(n.data.model) || undefined,
        };
        for (let k = 0; k < N; k++) {
          const job = { refs: [] as string[], deps: [] as JobDep[], inputs: [] as string[] };
          attach(at(src[0], k), 'input', job);
          list.push({ job: push(n, k, { provider: 'local', model: 'upscale', kind: 'tool', tool: { op: 'upscale', upscale: spec }, prompt: 'Nâng độ phân giải', params: {}, refs: [], inputs: job.inputs, deps: job.deps, characters: [] }) });
        }
        break;
      }
    }
    out.set(n.id, list);
    items[n.id] = list.length;
  }
  if (!jobs.length) throw new Error('Workflow không có bước tạo nào (nối thêm node Tạo ảnh / Tạo video / Giọng đọc / Ghép…)');
  return { jobs, items };
}
