import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { CharacterLibrary } from './characters.ts';
import { CATEGORIES, pickLlm, writePrompts, type WriteRequest } from './llm.ts';
import { composeStory, parseSrt, planStory, type PlanRequest, type RenderRequest } from './story.ts';
import { composeBatch, promptRows, type ComposeRequest } from './compose.ts';
import { matchRefsByKeyword } from './refmatch.ts';
import { maskCredential } from './keypool.ts';
import { hasRealesrgan, probe, REALESRGAN_MODELS } from './providers/local.ts';
import { validateProject, type TimelineProject } from './timeline.ts';
import { composeVoice, type VoiceRequest } from './voice.ts';
import { sliceRanges, type SliceSpec } from './cuts.ts';
import { compileWorkflow } from './workflowRun.ts';
import type { Workflow } from './workflow.ts';
import { ProviderError } from './types.ts';
import { bridge, SITES, type Site } from './bridge.ts';
import { modelsFor } from './providers/registry.ts';
import { JobQueue } from './queue.ts';
import { dirs, extOf, mimeOf, newId, resolveFile, saveSettings } from './store.ts';
import type { Job, MediaKind, ModelInfo, ProviderAdapter, Settings, SlideshowSpec, ToolSpec, UpscaleSpec } from './types.ts';

export interface AppDeps {
  providers: Map<string, ProviderAdapter>;
  settings: Settings;
  queue: JobQueue;
  characters: CharacterLibrary;
  distDir?: string;
}

const isLoopback = (addr?: string) => !!addr && (addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1');
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/** Stable machine-readable error codes; every error answer is `{ "error": "<message>", "code": "<code>" }`. */
export const ERROR_CODES = {
  invalid_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  payload_too_large: 413,
  rate_limited: 429,
  internal: 500,
  upstream_error: 502,
} as const;
export type ErrorCode = keyof typeof ERROR_CODES;

const codeFor = (status: number): ErrorCode =>
  status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 413 ? 'payload_too_large' : status >= 500 ? 'internal' : 'invalid_request';

class HttpError extends Error {
  code: ErrorCode;
  constructor(public status: number, message: string, code?: ErrorCode) {
    super(message);
    this.code = code ?? codeFor(status);
  }
}

const fail = (res: Response, status: number, message: string) => res.status(status).json({ error: message, code: codeFor(status) });

const VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string;
  } catch {
    return '0.0.0';
  }
})();

/** What a model accepts, spelled out for scripts and AI agents (GET /api/v1/models). */
export function modelCapabilities(m: ModelInfo) {
  const maxRefs = m.maxRefs ?? 0;
  const modes =
    m.kind === 'image'
      ? ['text', ...(maxRefs > 0 ? ['refs'] : [])]
      : m.kind === 'video'
        ? ['text', ...(m.supportsFirstFrame ? ['firstFrame'] : []), ...(m.supportsLastFrame ? ['firstLastFrame'] : []), ...(maxRefs > 0 ? ['refs'] : [])]
        : m.kind === 'text'
          ? ['text', ...(maxRefs > 0 ? ['images'] : [])]
          : m.kind === 'audio'
            ? ['text']
            : [];
  return {
    ...m,
    maxRefs,
    // Studio sends reference images in order; @name mentions add a character's images and description.
    referenceBinding: 'position' as const,
    modes,
  };
}

const wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) =>
  Promise.resolve(fn(req, res)).catch(next);

export function createApp({ providers, settings, queue, characters, distDir }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '60mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 500 * 1024 * 1024, files: 500 },
  });

  const apiKeyOk = (req: Request) => {
    const given = req.get('x-api-key') ?? req.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const a = Buffer.from(given);
    const b = Buffer.from(settings.apiKey);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  /**
   * UI routes: open to this machine only. Writes need a custom header, which a foreign web page cannot
   * send cross-origin without a CORS preflight we never answer (blocks CSRF / DNS rebinding).
   * Requests from another machine must carry the API key.
   */
  const uiGuard = (req: Request, _res: Response, next: NextFunction) => {
    if (apiKeyOk(req)) return next();
    if (!isLoopback(req.socket.remoteAddress)) return next(new HttpError(401, 'Cần API key'));
    if (!LOCAL_HOST.test(req.get('host') ?? '')) return next(new HttpError(403, 'Host không hợp lệ'));
    if (req.method !== 'GET' && req.get('x-studio-ui') !== '1') return next(new HttpError(403, 'Thiếu header x-studio-ui'));
    next();
  };
  const keyGuard = (req: Request, _res: Response, next: NextFunction) => (apiKeyOk(req) ? next() : next(new HttpError(401, 'API key không hợp lệ')));

  // ---------- helpers ----------

  const meta = () => ({
    dataDir: dirs.data,
    outputDir: settings.outputDir,
    providers: [...providers.values()].map((p) => ({
      id: p.id,
      label: p.label,
      needsCredential: p.needsCredential,
      models: modelsFor(p, settings),
    })),
    llm: {
      current: currentLlm(),
      categories: Object.fromEntries(Object.entries(CATEGORIES).map(([t, cats]) => [t, Object.entries(cats).map(([id, c]) => ({ id, label: c.label }))])),
    },
    tools: { realesrgan: hasRealesrgan(), realesrganModels: REALESRGAN_MODELS },
  });

  const currentLlm = () => {
    try {
      return pickLlm({ providers, settings });
    } catch {
      return null;
    }
  };

  /**
   * Runs an LLM task (prompt assistant, storyboard): checks reference images, aborts when the client goes away,
   * maps provider errors to HTTP answers (429 when keys are busy, 400 for setup problems, 502 upstream).
   */
  async function withLlm(req: Request, res: Response, task: (deps: Parameters<typeof writePrompts>[1]) => Promise<unknown>) {
    const refs = ((req.body ?? {}) as { refs?: string[] }).refs ?? [];
    checkFiles(refs);
    for (const r of refs) if (!mimeOf(r).startsWith('image/')) throw new HttpError(400, `Không phải ảnh: ${r}`);
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    try {
      const out = await task({
        providers,
        settings,
        characters,
        signal: controller.signal,
        loadImage: async (rel) => {
          const abs = resolveFile(rel, settings.outputDir);
          return { path: rel, mimeType: mimeOf(abs), data: await fsp.readFile(abs) };
        },
        withCredential: (provider, fn, signal) => queue.withCredential(provider, fn, signal),
      });
      res.json(out);
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      const status = e.kind === 'rate_limit' ? 429 : e.kind === 'invalid' || e.kind === 'auth' || e.kind === 'policy' ? 400 : 502;
      res.status(status).json({ error: e.message, code: status === 429 ? 'rate_limited' : status === 502 ? 'upstream_error' : 'invalid_request', errorKind: e.kind });
    }
  }

  const publicSettings = () => ({
    outputDir: settings.outputDir,
    llm: settings.llm ?? null,
    apiKey: settings.apiKey,
    providers: Object.fromEntries(
      Object.entries(settings.providers).map(([id, ps]) => [
        id,
        { ...ps, credentials: undefined, credentialCount: ps.credentials.length, credentialHints: ps.credentials.map(maskCredential) },
      ]),
    ),
  });

  const fileUrl = (rel: string, base: string) => `${base}/${rel.split('/').map(encodeURIComponent).join('/')}`;
  const publicJob = (j: Job, base?: string) => ({
    id: j.id,
    batchId: j.batchId,
    index: j.index,
    status: j.status,
    provider: j.provider,
    model: j.model,
    kind: j.kind,
    prompt: j.prompt,
    params: j.params,
    attempts: j.attempts,
    progress: j.progress,
    error: j.error,
    errorKind: j.errorKind,
    outputs: j.outputs,
    ...(base ? { outputUrls: j.outputs.map((o) => fileUrl(o, base)) } : {}),
    deps: j.deps,
    ...(j.tag ? { tag: j.tag } : {}),
    createdAt: j.createdAt,
    startedAt: j.startedAt,
    finishedAt: j.finishedAt,
  });

  async function storeUploads(files: { originalname: string; buffer: Buffer; mimetype: string }[]) {
    return Promise.all(
      files.map(async (f) => {
        const hash = crypto.createHash('sha1').update(f.buffer).digest('hex').slice(0, 16);
        const ext = path.extname(f.originalname).toLowerCase() || extOf(f.mimetype);
        if (!/^\.(png|jpe?g|webp|gif|mp4|webm|mov|mp3|wav|m4a|aac|ogg)$/.test(ext)) throw new HttpError(400, `Định dạng không hỗ trợ: ${f.originalname}`);
        const file = path.join(dirs.uploads, `${hash}${ext}`);
        // Content-addressed: the same picture uploaded twice is stored once.
        if (!fs.existsSync(file)) await fsp.writeFile(file, f.buffer);
        return { name: Buffer.from(f.originalname, 'latin1').toString('utf8'), path: `uploads/${hash}${ext}`, size: f.buffer.length };
      }),
    );
  }

  function checkFiles(paths: (string | undefined)[]) {
    for (const p of paths) {
      if (!p) continue;
      let abs: string;
      try {
        abs = resolveFile(p, settings.outputDir);
      } catch {
        throw new HttpError(400, `Đường dẫn tệp không hợp lệ: ${p}`);
      }
      if (!fs.existsSync(abs)) throw new HttpError(400, `Không thấy tệp: ${p}`);
    }
  }

  function submit(body: ComposeRequest) {
    const frameSet = body.frameSet ? [...(body.frameSet.starts ?? []), ...(body.frameSet.ends ?? [])].map((f) => (typeof f === 'string' ? f : f.path)) : [];
    checkFiles([
      ...(body.refs ?? []),
      ...Object.values(body.rowRefs ?? {}).flat(),
      ...Object.values(body.firstFrames ?? {}),
      ...Object.values(body.lastFrames ?? {}),
      ...(body.refFiles ?? []).map((f) => f.path),
      ...frameSet,
    ]);
    if (body.callbackUrl && !/^https?:\/\//i.test(body.callbackUrl)) throw new HttpError(400, 'callbackUrl phải là http(s)');
    // Image → video and chained scenes hand a picture to the video model as its first frame; a model that cannot take
    // one would quietly ignore it, so refuse before anything is queued (and charged).
    const framed = body.mode === 'imageToVideo' || body.mode === 'chain' || Object.keys(body.firstFrames ?? {}).length > 0 || !!body.frameSet;
    if (framed && body.video) {
      const vp = providers.get(String(body.video.provider ?? ''));
      const vm = vp ? modelsFor(vp, settings).find((m) => m.id === body.video!.model) : undefined;
      if (vm && vm.kind === 'video' && !vm.supportsFirstFrame) throw new HttpError(400, `${vm.label} không nhận ảnh khung đầu, nên không dùng được cho Ảnh → Video / Nối cảnh. Chọn model video khác.`);
    }
    let composed;
    try {
      composed = composeBatch(body, characters);
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
    try {
      const jobs = queue.addBatch(composed.jobs);
      return { batchId: composed.batchId, jobs, warnings: composed.warnings };
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
  }

  function submitTool(body: {
    op: 'concat' | 'lastFrame' | 'slice' | 'frames' | 'upscale';
    inputs: string[];
    everySeconds?: number;
    slice?: SliceSpec;
    frames?: { mode?: string; count?: number; threshold?: number };
    join?: { trimStart?: number; trimEnd?: number; transition?: string; duration?: number };
    engine?: string;
    scale?: number;
    model?: string;
    label?: string;
    callbackUrl?: string;
  }) {
    if (!['concat', 'lastFrame', 'slice', 'frames', 'upscale'].includes(body.op)) throw new HttpError(400, 'op không hợp lệ');
    if (!Array.isArray(body.inputs) || !body.inputs.length) throw new HttpError(400, 'Chưa chọn tệp');
    checkFiles(body.inputs);
    if (body.callbackUrl && !/^https?:\/\//i.test(body.callbackUrl)) throw new HttpError(400, 'callbackUrl phải là http(s)');
    let slice: SliceSpec | undefined;
    if (body.op === 'slice' && body.slice) {
      const modes = ['every', 'parts', 'random', 'timestamps', 'ranges'];
      if (!modes.includes(body.slice.mode)) throw new HttpError(400, `slice.mode phải là một trong: ${modes.join(', ')}`);
      slice = {
        mode: body.slice.mode,
        everySeconds: Number(body.slice.everySeconds) || undefined,
        count: Number(body.slice.count) || undefined,
        minSeconds: Number(body.slice.minSeconds) || undefined,
        maxSeconds: Number(body.slice.maxSeconds) || undefined,
        text: body.slice.text === undefined ? undefined : String(body.slice.text),
        seed: Number(body.slice.seed) || Date.now() % 100000,
      };
      // Syntax of timestamps / ranges is checked now; whether they fit the video, when it runs.
      if (slice.mode === 'timestamps' || slice.mode === 'ranges') {
        try {
          sliceRanges(slice, 1e9);
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
      }
    }
    let frames: { mode: 'every' | 'count' | 'scene'; count?: number; threshold?: number } | undefined;
    if (body.op === 'frames' && body.frames) {
      const mode = body.frames.mode === 'count' || body.frames.mode === 'scene' ? body.frames.mode : 'every';
      frames = { mode, count: Number(body.frames.count) || undefined, threshold: Number(body.frames.threshold) || undefined };
    }
    let join: ToolSpec['join'];
    if (body.op === 'concat' && body.join) {
      const t = body.join.transition;
      join = {
        trimStart: Math.max(0, Number(body.join.trimStart) || 0),
        trimEnd: Math.max(0, Number(body.join.trimEnd) || 0),
        transition: t === 'fade' || t === 'crossfade' ? t : 'none',
        duration: Number(body.join.duration) || 0.5,
      };
    }
    let upscale: UpscaleSpec | undefined;
    if (body.op === 'upscale') {
      for (const f of body.inputs) if (!/^(image|video)\//.test(mimeOf(f))) throw new HttpError(400, `Không phải ảnh/video: ${f}`);
      const engine = body.engine === 'ffmpeg' ? 'ffmpeg' : 'realesrgan';
      if (engine === 'realesrgan' && !hasRealesrgan())
        throw new HttpError(400, 'Chưa cài Real-ESRGAN (realesrgan-ncnn-vulkan). Đặt biến REALESRGAN_PATH tới tệp chạy, hoặc dùng engine "ffmpeg".');
      if (body.model && !REALESRGAN_MODELS.includes(body.model)) throw new HttpError(400, `model phải là một trong: ${REALESRGAN_MODELS.join(', ')}`);
      upscale = { engine, scale: body.scale === 3 ? 3 : body.scale === 4 ? 4 : 2, model: body.model };
    }
    const batchId = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${newId(4)}`;
    const perFile = body.op !== 'concat';
    const groups = perFile ? body.inputs.map((i) => [i]) : [body.inputs];
    const jobs = queue.addBatch(
      groups.map((inputs, index) => ({
        provider: 'local',
        model: body.op,
        kind: 'tool' as MediaKind,
        tool: { op: body.op, everySeconds: body.everySeconds, slice, frames, join, upscale },
        prompt: `${body.op}: ${inputs.map((i) => path.basename(i)).join(', ')}`.slice(0, 200),
        params: {},
        refs: [],
        inputs,
        deps: [],
        characters: [],
        batchId,
        index,
        label: body.label ?? (body.op === 'upscale' ? 'Nâng độ phân giải' : 'Công cụ video'),
        callbackUrl: body.callbackUrl,
      })),
    );
    return { batchId, jobs };
  }

  function submitSlideshow(body: SlideshowSpec & { inputs?: string[]; audio?: string; label?: string; callbackUrl?: string }) {
    const items = Array.isArray(body.inputs) ? body.inputs : [];
    if (!items.length) throw new HttpError(400, 'Chưa chọn ảnh hoặc video');
    if (items.length > 500) throw new HttpError(400, 'Tối đa 500 ảnh');
    checkFiles([...items, body.audio]);
    for (const f of items) if (!/^(image|video)\//.test(mimeOf(f))) throw new HttpError(400, `Không phải ảnh/video: ${f}`);
    if (body.audio && !mimeOf(body.audio).startsWith('audio/')) throw new HttpError(400, `Không phải tệp âm thanh: ${body.audio}`);
    if (body.srt?.trim() && !parseSrt(body.srt).length) throw new HttpError(400, 'Không đọc được file phụ đề (.srt)');
    if (body.callbackUrl && !/^https?:\/\//i.test(body.callbackUrl)) throw new HttpError(400, 'callbackUrl phải là http(s)');
    const effects = ['none', 'zoomIn', 'zoomOut', 'panLeft', 'panRight', 'mixed'];
    const spec: SlideshowSpec = {
      srt: body.srt,
      secondsPerItem: Number(body.secondsPerItem) || 4,
      effect: effects.includes(body.effect as string) ? body.effect : 'zoomIn',
      fade: body.fade === undefined ? 0.3 : Number(body.fade) || 0,
      aspectRatio: /^\d{1,2}:\d{1,2}$/.test(body.aspectRatio ?? '') ? body.aspectRatio : '16:9',
      size: body.size === 720 ? 720 : 1080,
      burnSubtitles: body.burnSubtitles !== false,
      fontSize: body.fontSize,
      audioIndex: body.audio ? items.length : undefined,
    };
    const batchId = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${newId(4)}`;
    const jobs = queue.addBatch([
      {
        provider: 'local',
        model: 'slideshow',
        kind: 'tool' as MediaKind,
        tool: { op: 'slideshow', slideshow: spec },
        prompt: `Slideshow ${items.length} ảnh${spec.srt?.trim() ? ' theo phụ đề' : ''}`,
        params: {},
        refs: [],
        inputs: body.audio ? [...items, body.audio] : items,
        deps: [],
        characters: [],
        batchId,
        index: 0,
        label: body.label ?? 'Slideshow',
        callbackUrl: body.callbackUrl,
      },
    ]);
    return { batchId, jobs };
  }

  /** Checks a timeline project from the editor / an agent and queues its render as one local job. */
  function submitTimeline(body: { project?: TimelineProject; label?: string; callbackUrl?: string }) {
    const p = body.project;
    if (!p || typeof p !== 'object') throw new HttpError(400, 'Thiếu project');
    const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
    const project: TimelineProject = {
      clips: (Array.isArray(p.clips) ? p.clips : []).map((c, i) => ({ id: String(c.id ?? i), src: String(c.src ?? ''), in: num(c.in), out: num(c.out), duration: num(c.duration), volume: num(c.volume, 1) })),
      audio: (Array.isArray(p.audio) ? p.audio : []).map((a, i) => ({ id: String(a.id ?? i), src: String(a.src ?? ''), start: num(a.start), in: num(a.in), length: num(a.length), volume: num(a.volume, 1), duration: num(a.duration) })),
      subtitles: (Array.isArray(p.subtitles) ? p.subtitles : []).map((c, i) => ({ id: String(c.id ?? i), start: num(c.start), end: num(c.end), text: String(c.text ?? '') })),
      transition: { type: ['fade', 'crossfade'].includes(p.transition?.type) ? p.transition.type : 'none', duration: Math.max(0, Math.min(2, num(p.transition?.duration, 0.5))) },
      aspectRatio: /^\d{1,2}:\d{1,2}$/.test(p.aspectRatio ?? '') ? p.aspectRatio : '16:9',
      size: p.size === 720 ? 720 : 1080,
      fontSize: Math.max(8, Math.min(60, num(p.fontSize, 18))),
      burnSubtitles: p.burnSubtitles !== false,
    };
    const problem = validateProject(project);
    if (problem) throw new HttpError(400, problem);
    if (project.audio.length > 50) throw new HttpError(400, 'Tối đa 50 đoạn âm thanh');
    if (project.subtitles.length > 5000) throw new HttpError(400, 'Tối đa 5000 dòng phụ đề');
    checkFiles([...project.clips.map((c) => c.src), ...project.audio.map((a) => a.src)]);
    for (const c of project.clips) if (!/^(image|video)\//.test(mimeOf(c.src))) throw new HttpError(400, `Không phải ảnh/video: ${c.src}`);
    for (const a of project.audio) if (!/^(audio|video)\//.test(mimeOf(a.src))) throw new HttpError(400, `Không phải tệp âm thanh: ${a.src}`);
    if (body.callbackUrl && !/^https?:\/\//i.test(body.callbackUrl)) throw new HttpError(400, 'callbackUrl phải là http(s)');
    // Files go into the job's inputs once each; the project refers to them by index.
    const inputs: string[] = [];
    const idx = (src: string) => {
      let i = inputs.indexOf(src);
      if (i < 0) i = inputs.push(src) - 1;
      return String(i);
    };
    const spec: TimelineProject = { ...project, clips: project.clips.map((c) => ({ ...c, src: idx(c.src) })), audio: project.audio.map((a) => ({ ...a, src: idx(a.src) })) };
    const batchId = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${newId(4)}`;
    const jobs = queue.addBatch([
      {
        provider: 'local',
        model: 'timeline',
        kind: 'tool' as MediaKind,
        tool: { op: 'timeline', timeline: spec },
        prompt: `Timeline ${project.clips.length} clip${project.audio.length ? `, ${project.audio.length} âm thanh` : ''}${project.subtitles.length ? `, ${project.subtitles.length} dòng phụ đề` : ''}`,
        params: {},
        refs: [],
        inputs,
        deps: [],
        characters: [],
        batchId,
        index: 0,
        label: body.label ?? 'Timeline',
        callbackUrl: body.callbackUrl,
      },
    ]);
    return { batchId, jobs };
  }

  /** Length / size of a stored file, for the editor. Images report duration 0. */
  async function probeFile(p: string) {
    checkFiles([p]);
    const mime = mimeOf(p);
    if (mime.startsWith('image/')) return { path: p, kind: 'image', duration: 0, width: 0, height: 0, hasAudio: false };
    if (!/^(audio|video)\//.test(mime)) throw new HttpError(400, 'Không phải ảnh/video/âm thanh');
    try {
      const info = await probe(resolveFile(p, settings.outputDir));
      return { path: p, kind: mime.startsWith('audio/') ? 'audio' : 'video', ...info };
    } catch (e) {
      throw new HttpError(400, `Không đọc được tệp: ${(e as Error).message}`);
    }
  }

  /** Voice Studio: one speech job per line, then (optional) join + .srt. */
  function submitVoice(body: VoiceRequest) {
    const p = providers.get(String(body.provider ?? ''));
    if (!p) throw new HttpError(400, 'provider không tồn tại');
    const model = modelsFor(p, settings).find((m) => m.id === body.model);
    if (!model) throw new HttpError(400, `Model ${body.model} không có trong ${p.id}`);
    if (body.callbackUrl && !/^https?:\/\//i.test(body.callbackUrl)) throw new HttpError(400, 'callbackUrl phải là http(s)');
    let composed;
    try {
      composed = composeVoice(body, model, `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${newId(4)}`);
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
    try {
      return { batchId: composed.batchId, lines: composed.lines.length, jobs: queue.addBatch(composed.jobs) };
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
  }

  /** Workflow canvas: compile the graph (prompt writer nodes call the LLM now) and queue it as one batch. */
  const runWorkflow = (req: Request, res: Response) =>
    withLlm(req, res, async (deps) => {
      const body = (req.body ?? {}) as { workflow?: Workflow; dryRun?: boolean; callbackUrl?: string };
      const wf = body.workflow;
      if (!wf || !Array.isArray(wf.nodes)) throw new HttpError(400, 'Thiếu workflow');
      if (body.callbackUrl && !/^https?:\/\//i.test(body.callbackUrl)) throw new HttpError(400, 'callbackUrl phải là http(s)');
      const files = wf.nodes.flatMap((n) => [...(Array.isArray(n.data?.files) ? (n.data.files as string[]) : []), ...(n.locked ? (n.result ?? []).flat() : [])]);
      checkFiles(files);
      const batchId = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${newId(4)}`;
      let compiled;
      try {
        compiled = await compileWorkflow(wf, {
          batchId,
          label: String(wf.name ?? '').trim().slice(0, 80) || 'Workflow',
          chars: characters,
          callbackUrl: body.callbackUrl,
          findModel: (provider, model) => {
            const p = providers.get(provider);
            return p ? modelsFor(p, settings).find((m) => m.id === model) : undefined;
          },
          writePrompts: body.dryRun
            ? undefined
            : async (r) => (await writePrompts({ ideas: r.idea, mode: 'variants', count: r.count, target: r.target, category: r.category, lang: r.lang === 'same' ? 'same' : 'en', refs: r.images }, deps)).prompts,
        });
      } catch (e) {
        if (e instanceof ProviderError || e instanceof HttpError) throw e;
        throw new HttpError(400, (e as Error).message);
      }
      const kinds: Record<string, number> = {};
      for (const j of compiled.jobs) kinds[j.kind] = (kinds[j.kind] ?? 0) + 1;
      if (body.dryRun) return { jobs: compiled.jobs.length, kinds, items: compiled.items };
      let jobs;
      try {
        jobs = queue.addBatch(compiled.jobs);
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
      return { batchId, statusUrl: `/api/v1/batches/${batchId}`, kinds, items: compiled.items, jobs: jobs.map((j) => publicJob(j)) };
    });

  // ---------- callbacks (webhook push) ----------

  async function postCallback(url: string, payload: unknown) {
    const body = JSON.stringify(payload);
    const sig = crypto.createHmac('sha256', settings.apiKey).update(body).digest('hex');
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Studio-Signature': `sha256=${sig}` },
          body,
          signal: AbortSignal.timeout(15_000),
        });
        if (r.ok) return;
      } catch {
        /* retry */
      }
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
    console.warn(`[callback] không gửi được tới ${url}`);
  }
  queue.on('finished', (j: Job) => {
    if (j.callbackUrl) void postCallback(j.callbackUrl, { event: 'job.finished', job: publicJob(j) });
  });
  queue.on('batchFinished', (batchId: string, jobs: Job[]) => {
    const url = jobs.find((j) => j.callbackUrl)?.callbackUrl;
    if (url) void postCallback(url, { event: 'batch.finished', batchId, jobs: jobs.map((j) => publicJob(j)) });
  });

  // ---------- UI API ----------

  const ui = express.Router();
  ui.use(uiGuard);

  ui.get('/meta', (_req, res) => res.json(meta()));
  ui.get('/state', (_req, res) => res.json(queue.state()));
  ui.get('/jobs', (req, res) => res.json(queue.list({ batchId: req.query.batchId as string, status: req.query.status as string })));
  ui.get('/batches', (_req, res) => res.json(queue.batches()));
  ui.get('/bridge/status', (_req, res) => res.json(bridge.status()));

  ui.get('/events', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    // Coalesce bursts: one message per job per 200 ms.
    const pending = new Map<string, Job>();
    let flushTimer: NodeJS.Timeout | null = null;
    const onJob = (j: Job) => {
      pending.set(j.id, j);
      flushTimer ??= setTimeout(() => {
        flushTimer = null;
        send('jobs', [...pending.values()]);
        pending.clear();
      }, 200);
    };
    const onRemoved = (ids: string[]) => send('removed', ids);
    const onState = () => send('state', queue.state());
    queue.on('job', onJob);
    queue.on('removed', onRemoved);
    queue.on('state', onState);
    const heartbeat = setInterval(onState, 2000);
    onState();
    req.on('close', () => {
      clearInterval(heartbeat);
      if (flushTimer) clearTimeout(flushTimer);
      queue.off('job', onJob);
      queue.off('removed', onRemoved);
      queue.off('state', onState);
    });
  });

  // Which reference files would join which prompt row (the UI shows them and lets the user pick among look-alikes).
  ui.post('/refs/match', wrap((req, res) => {
    const body = req.body as Pick<ComposeRequest, 'prompts' | 'format' | 'refFiles'>;
    if (!body || (typeof body.prompts !== 'string' && !Array.isArray(body.prompts))) throw new HttpError(400, 'Thiếu prompts');
    res.json(matchRefsByKeyword(promptRows(body), body.refFiles ?? []));
  }));
  ui.post('/batches', wrap((req, res) => res.status(201).json(submit(req.body))));
  ui.post('/tools', wrap((req, res) => res.status(201).json(submitTool(req.body))));
  ui.post('/slideshow', wrap((req, res) => res.status(201).json(submitSlideshow(req.body ?? {}))));
  ui.post('/workflow/run', wrap(runWorkflow));
  ui.post('/voice', wrap((req, res) => res.status(201).json(submitVoice(req.body ?? {}))));
  ui.post('/timeline/render', wrap((req, res) => res.status(201).json(submitTimeline(req.body ?? {}))));
  ui.get('/probe', wrap(async (req, res) => res.json(await probeFile(String(req.query.path ?? '')))));
  ui.post('/queue/:action', (req, res) => {
    const a = req.params.action;
    if (a === 'run') queue.run();
    else if (a === 'pause') queue.pause();
    else if (a === 'stop') queue.stop();
    else return fail(res, 404, 'không rõ lệnh');
    res.json(queue.state());
  });
  ui.post('/jobs/cancel', (req, res) => {
    queue.cancel(req.body.ids ?? []);
    res.json({ ok: true });
  });
  ui.post('/jobs/retry', (req, res) => {
    queue.retry(req.body.ids ?? queue.list({ status: 'failed' }).map((j) => j.id));
    res.json({ ok: true });
  });
  ui.post('/jobs/move', (req, res) => res.json({ moved: queue.move(req.body.ids ?? [], req.body.to === 'bottom' ? 'bottom' : 'top') }));
  ui.post('/jobs/remove', (req, res) => res.json({ removed: queue.remove(req.body.ids) }));

  ui.post('/uploads', upload.array('files'), wrap(async (req, res) => res.status(201).json(await storeUploads((req.files as Express.Multer.File[]) ?? []))));

  const writeWithLlm = (req: Request, res: Response) => withLlm(req, res, (deps) => writePrompts((req.body ?? {}) as WriteRequest, deps));
  const planWithLlm = (req: Request, res: Response) => withLlm(req, res, (deps) => planStory((req.body ?? {}) as PlanRequest, deps));
  function renderStory(body: RenderRequest) {
    checkFiles([...(body.refs ?? []), body.music?.path]);
    if (body.music?.path && !mimeOf(body.music.path).startsWith('audio/')) throw new HttpError(400, `Không phải tệp âm thanh: ${body.music.path}`);
    let voiceModel: ModelInfo | undefined;
    if (body.voice) {
      const vp = providers.get(String(body.voice.provider ?? ''));
      voiceModel = vp ? modelsFor(vp, settings).find((m) => m.id === body.voice!.model) : undefined;
      if (!voiceModel) throw new HttpError(400, `Không có model giọng đọc ${body.voice.provider}/${body.voice.model}`);
    }
    if (body.callbackUrl && !/^https?:\/\//i.test(body.callbackUrl)) throw new HttpError(400, 'callbackUrl phải là http(s)');
    try {
      const composed = composeStory(body, characters, (stage) => {
        const p = providers.get(stage.provider);
        return p ? modelsFor(p, settings).find((m) => m.id === stage.model)?.durations : undefined;
      }, voiceModel);
      return { batchId: composed.batchId, jobs: queue.addBatch(composed.jobs) };
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
  }

  ui.post('/prompts/write', wrap(writeWithLlm));
  ui.post('/story/plan', wrap(planWithLlm));
  ui.post('/story/render', wrap((req, res) => res.status(201).json(renderStory(req.body ?? {}))));
  ui.get('/characters', (_req, res) => res.json(characters.list()));
  ui.post(
    '/characters',
    wrap((req, res) => {
      checkFiles(req.body.images ?? []);
      try {
        res.status(201).json(characters.upsert(req.body));
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
    }),
  );
  ui.delete('/characters/:id', (req, res) => {
    characters.remove(req.params.id);
    res.json({ ok: true });
  });

  ui.get('/settings', (_req, res) => res.json(publicSettings()));
  ui.put(
    '/settings',
    wrap(async (req, res) => {
      const body = req.body as {
        outputDir?: string;
        llm?: { provider?: string; model?: string } | null;
        providers?: Record<string, Partial<Settings['providers'][string]> & { credentials?: string[]; addCredentials?: string[] }>;
      };
      if (body.outputDir) {
        const dir = path.resolve(body.outputDir);
        await fsp.mkdir(dir, { recursive: true });
        settings.outputDir = dir;
      }
      if (body.llm === null) settings.llm = undefined;
      else if (body.llm?.provider && body.llm.model) {
        const p = providers.get(body.llm.provider);
        if (!p?.complete) throw new HttpError(400, `${body.llm.provider} không có model viết văn bản`);
        settings.llm = { provider: p.id, model: String(body.llm.model).trim() };
      }
      for (const [id, patch] of Object.entries(body.providers ?? {})) {
        const ps = settings.providers[id];
        if (!ps) continue;
        const clean = (v: string[]) => v.map((s) => String(s).trim()).filter(Boolean);
        if (Array.isArray(patch.credentials)) ps.credentials = clean(patch.credentials);
        if (Array.isArray(patch.addCredentials)) ps.credentials = [...new Set([...ps.credentials, ...clean(patch.addCredentials)])];
        for (const k of ['concurrency', 'perCredential', 'startGapMs', 'maxAttempts'] as const) {
          if (patch[k] !== undefined) ps[k] = Math.max(k === 'startGapMs' ? 0 : 1, Math.min(k === 'startGapMs' ? 600_000 : 64, Number(patch[k]) || 0));
        }
        if (patch.accountGapMs !== undefined) ps.accountGapMs = Math.max(0, Math.min(6 * 3600_000, Number(patch.accountGapMs) || 0));
        if (patch.accountDailyMax !== undefined) ps.accountDailyMax = Math.max(0, Math.min(1000, Math.floor(Number(patch.accountDailyMax) || 0)));
        if (patch.enabled !== undefined) ps.enabled = !!patch.enabled;
        if (Array.isArray(patch.extraModels))
          ps.extraModels = patch.extraModels
            .filter((m) => m?.id && ['image', 'video', 'audio', 'text'].includes(m.kind))
            .map((m) => ({ id: String(m.id).trim(), kind: m.kind }));
      }
      await saveSettings(settings);
      queue.syncSettings();
      res.json(publicSettings());
    }),
  );
  ui.post(
    '/settings/rotate-api-key',
    wrap(async (_req, res) => {
      settings.apiKey = `vs_${crypto.randomBytes(24).toString('hex')}`;
      await saveSettings(settings);
      res.json({ apiKey: settings.apiKey });
    }),
  );


  // ---------- Webhook / automation API (n8n, Make, Zapier, scripts, AI agents) ----------

  const v1 = express.Router();
  // Liveness check for scripts and agents: no key needed, reveals nothing about jobs or settings.
  v1.get('/health', (_req, res) => res.json({ ok: true, app: 'vip-studio', version: VERSION, api: 'v1' }));
  v1.use(keyGuard);

  // ---------- Chrome extension bridge (Google Flow / Meta AI in the user's own tab) ----------
  const siteOf = (v: unknown): Site => {
    if (!SITES.includes(v as Site)) throw new HttpError(400, `site phải là ${SITES.join(' hoặc ')}`);
    return v as Site;
  };
  const onTask = (fn: (id: string, req: Request) => unknown) =>
    wrap(async (req, res) => {
      try {
        res.json((await fn(String(req.params.id), req)) ?? { ok: true });
      } catch (e) {
        if (e instanceof ProviderError) throw new HttpError(404, e.message);
        throw e;
      }
    });
  v1.get('/bridge/poll', (req, res) => {
    const state = ['idle', 'working', 'blocked', 'paused'].includes(String(req.query.state)) ? (String(req.query.state) as 'idle') : 'idle';
    res.json({ task: bridge.poll(siteOf(req.query.site), { id: req.query.client ? String(req.query.client).slice(0, 80) : undefined, label: req.query.label ? String(req.query.label).slice(0, 60) : undefined, account: req.query.account ? String(req.query.account).slice(0, 40) : undefined, version: String(req.query.version ?? ''), state, message: req.query.message ? String(req.query.message).slice(0, 300) : undefined }) });
  });
  v1.post(
    '/bridge/tasks/:id/heartbeat',
    onTask((id, req) => ({ alive: bridge.heartbeat(id, { state: req.body?.state === 'blocked' ? 'blocked' : 'working', message: req.body?.message ? String(req.body.message).slice(0, 300) : undefined, progress: Number(req.body?.progress) || undefined }) })),
  );
  v1.post(
    '/bridge/tasks/:id/result',
    upload.array('files', 20),
    onTask((id, req) => {
      const files = ((req.files as Express.Multer.File[]) ?? []).filter((f) => /^(image|video)\//.test(f.mimetype));
      if (!files.length) throw new HttpError(400, 'Không có tệp ảnh hoặc video');
      bridge.complete(
        id,
        files.map((f) => ({ data: f.buffer, mimeType: f.mimetype })),
      );
    }),
  );
  v1.post('/bridge/tasks/:id/fail', onTask((id, req) => bridge.fail(id, String(req.body?.kind ?? 'transient'), String(req.body?.message ?? '').slice(0, 500))));
  v1.post('/bridge/tasks/:id/release', onTask((id) => bridge.release(id)));
  v1.get('/bridge/status', (_req, res) => res.json(bridge.status()));
  const baseUrl = (req: Request) => `${req.protocol}://${req.get('host')}/api/v1/files`;
  v1.get('/models', (_req, res) =>
    res.json(
      [...providers.values()].map((p) => {
        const ps = settings.providers[p.id];
        const reason = !ps?.enabled ? 'disabled' : p.needsCredential && !ps.credentials.length ? 'no_credentials' : undefined;
        return {
          id: p.id,
          label: p.label,
          available: !reason,
          ...(reason ? { reason } : {}),
          credentialCount: ps?.credentials.length ?? 0,
          concurrency: ps?.concurrency,
          models: modelsFor(p, settings).map((m) => {
            const cap = modelCapabilities(m);
            // Which upscale engines this machine has (Real-ESRGAN is an optional local program).
            if (p.id === 'local' && m.id === 'upscale') return { ...cap, engines: hasRealesrgan() ? ['realesrgan', 'ffmpeg'] : ['ffmpeg'], realesrganModels: REALESRGAN_MODELS };
            return cap;
          }),
        };
      }),
    ),
  );
  v1.post(
    '/batches',
    wrap((req, res) => {
      const r = submit(req.body);
      res.status(201).json({ batchId: r.batchId, statusUrl: `/api/v1/batches/${r.batchId}`, jobs: r.jobs.map((j) => publicJob(j)) });
    }),
  );
  v1.post('/tools', wrap((req, res) => res.status(201).json(submitTool(req.body))));
  v1.post(
    '/slideshow',
    wrap((req, res) => {
      const r = submitSlideshow(req.body ?? {});
      res.status(201).json({ batchId: r.batchId, statusUrl: `/api/v1/batches/${r.batchId}`, jobs: r.jobs.map((j) => publicJob(j)) });
    }),
  );
  v1.post('/workflow/run', wrap(runWorkflow));
  v1.post(
    '/voice',
    wrap((req, res) => {
      const r = submitVoice(req.body ?? {});
      res.status(201).json({ batchId: r.batchId, lines: r.lines, statusUrl: `/api/v1/batches/${r.batchId}`, jobs: r.jobs.map((j) => publicJob(j)) });
    }),
  );
  v1.post(
    '/timeline/render',
    wrap((req, res) => {
      const r = submitTimeline(req.body ?? {});
      res.status(201).json({ batchId: r.batchId, statusUrl: `/api/v1/batches/${r.batchId}`, jobs: r.jobs.map((j) => publicJob(j)) });
    }),
  );
  v1.get('/probe', wrap(async (req, res) => res.json(await probeFile(String(req.query.path ?? '')))));
  v1.get('/batches/:id', (req, res) => {
    const jobs = queue.list({ batchId: req.params.id });
    if (!jobs.length) return fail(res, 404, 'không thấy lô');
    const counts: Record<string, number> = {};
    for (const j of jobs) counts[j.status] = (counts[j.status] ?? 0) + 1;
    const finished = jobs.every((j) => ['done', 'failed', 'canceled'].includes(j.status));
    res.json({ batchId: req.params.id, finished, counts, jobs: jobs.map((j) => publicJob(j, baseUrl(req))) });
  });
  v1.get('/jobs/:id', (req, res) => {
    const j = queue.get(req.params.id);
    if (!j) return fail(res, 404, 'không thấy job');
    res.json(publicJob(j, baseUrl(req)));
  });
  v1.post('/jobs/:id/cancel', (req, res) => {
    queue.cancel([req.params.id]);
    res.json({ ok: true });
  });
  v1.post('/jobs/:id/retry', (req, res) => {
    queue.retry([req.params.id]);
    res.json({ ok: true });
  });
  v1.post('/jobs/move', (req, res) => {
    if (req.body?.to !== 'top' && req.body?.to !== 'bottom') return fail(res, 400, 'to phải là "top" hoặc "bottom"');
    res.json({ moved: queue.move(Array.isArray(req.body.ids) ? req.body.ids : [], req.body.to) });
  });
  v1.post(
    '/uploads',
    upload.array('files'),
    wrap(async (req, res) => {
      const multipart = (req.files as Express.Multer.File[]) ?? [];
      // JSON alternative for clients that cannot send multipart: { files: [{ name, data: base64 }] }
      const json = (Array.isArray(req.body?.files) ? req.body.files : []) as { name: string; data: string }[];
      const files = [
        ...multipart,
        ...json.map((f) => ({ originalname: f.name, buffer: Buffer.from(f.data.replace(/^data:[^,]+,/, ''), 'base64'), mimetype: mimeOf(f.name) })),
      ];
      res.status(201).json(await storeUploads(files));
    }),
  );
  v1.post('/prompts/write', wrap(writeWithLlm));
  v1.post('/story/plan', wrap(planWithLlm));
  v1.post(
    '/story/render',
    wrap((req, res) => {
      const r = renderStory(req.body ?? {});
      res.status(201).json({ batchId: r.batchId, statusUrl: `/api/v1/batches/${r.batchId}`, jobs: r.jobs.map((j) => publicJob(j)) });
    }),
  );
  v1.get('/characters', (_req, res) => res.json(characters.list()));
  v1.post(
    '/characters',
    wrap((req, res) => {
      checkFiles(req.body.images ?? []);
      try {
        res.status(201).json(characters.upsert(req.body));
      } catch (e) {
        throw new HttpError(400, (e as Error).message);
      }
    }),
  );
  v1.post('/queue/:action', (req, res) => {
    const a = req.params.action;
    if (a === 'run') queue.run();
    else if (a === 'pause') queue.pause();
    else if (a === 'stop') queue.stop();
    else return fail(res, 404, 'không rõ lệnh');
    res.json(queue.state());
  });

  const sendFile = (req: Request, res: Response) => {
    const rel = (req.params as { path: string[] }).path.join('/');
    let abs: string;
    try {
      abs = resolveFile(rel, settings.outputDir);
    } catch {
      return res.status(400).end();
    }
    res.sendFile(abs, { dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  };
  v1.get('/files/*path', sendFile);
  app.use('/api/v1', v1);
  app.use('/api', ui);
  app.use('/api', (_req, res) => fail(res, 404, 'Không có endpoint này'));

  // UI file access (thumbnails, downloads).
  app.get('/files/*path', uiGuard, sendFile);

  if (distDir && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*rest}', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
  }

  app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof HttpError ? err.status : err instanceof multer.MulterError ? (err.code === 'LIMIT_FILE_SIZE' ? 413 : 400) : (err.status ?? 500);
    if (status >= 500) console.error(err);
    const code = err instanceof HttpError ? err.code : codeFor(status);
    res.status(status).json({ error: status >= 500 ? 'Lỗi máy chủ' : err.message, code });
  });

  return app;
}
