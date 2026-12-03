import type { CharacterLibrary } from './characters.ts';
import { newId } from './store.ts';
import { csvToPromptLines, parsePromptLine, splitPrompts } from './prompts.ts';
import { pairFrames, type FrameSet } from './framepair.ts';
import { matchRefsByKeyword, resolveKeywordRefs, type RefFile } from './refmatch.ts';
import type { GenParams, JobInput } from './types.ts';

export interface StageSpec {
  provider: string;
  model: string;
  params?: GenParams;
}

/**
 * One request describes a whole batch; the server wires the dependency graph.
 *  - single:        one job per prompt (image or video, from `target`)
 *  - imageToVideo:  per prompt, an image job, then a video job that starts from that image
 *  - chain:         video scenes that continue each other: scene N starts from the last frame of scene N-1
 * concat: true adds a final job that joins every video of the batch in order.
 */
export interface ComposeRequest {
  prompts: string | string[];
  format?: 'lines' | 'csv';
  mode?: 'single' | 'imageToVideo' | 'chain';
  target?: 'image' | 'video';
  image?: StageSpec;
  video?: StageSpec;
  /** In imageToVideo: optional separate prompt per row for the video step, "image prompt || video prompt". */
  refs?: string[];
  /** Row index (0-based) → reference files for that row. */
  rowRefs?: Record<string, string[]>;
  /** Row index → start frame for that row's video. */
  firstFrames?: Record<string, string>;
  /** Row index → end frame for that row's video (Từng prompt → Video, model must accept end frames). */
  lastFrames?: Record<string, string>;
  /** Start/end pictures laid out as a folder: pairs, one shared start, one shared end, or a cascade. Explicit firstFrames/lastFrames win. */
  frameSet?: FrameSet;
  /** Reference library matched by keyword: a file `man.jpg` joins every row that mentions "man" or "@man". */
  refFiles?: RefFile[];
  /** `${row}:${keyword}` → the file picked when several files share a keyword (default: the first by name). */
  refChoices?: Record<string, string>;
  /**
   * How images feed each other (image jobs only):
   *  default: each row uses only its own references;
   *  first: the picture made for row 1 becomes a reference for every other row (one look for the whole series);
   *  sequential: each row also takes the picture made for the row before it.
   */
  refMode?: 'default' | 'first' | 'sequential';
  concat?: boolean;
  label?: string;
  callbackUrl?: string;
  priority?: number;
}

type Draft = JobInput & { tempId: string };

/** The prompt rows of a request, exactly as composeBatch reads them. */
export function promptRows(req: Pick<ComposeRequest, 'prompts' | 'format'>): string[] {
  return Array.isArray(req.prompts) ? req.prompts.map((s) => s.trim()).filter(Boolean) : req.format === 'csv' ? csvToPromptLines(req.prompts) : splitPrompts(req.prompts);
}

export function composeBatch(req: ComposeRequest, chars: CharacterLibrary): { batchId: string; jobs: Draft[]; warnings: string[] } {
  const lines = promptRows(req);
  if (!lines.length) throw new Error('Chưa có prompt nào');
  if (lines.length > 2000) throw new Error('Tối đa 2000 prompt mỗi lô');
  const mode = req.mode ?? 'single';
  const target = req.target ?? (req.video && !req.image ? 'video' : 'image');
  const needImage = mode === 'imageToVideo' || (mode === 'single' && target === 'image');
  const needVideo = mode !== 'single' || target === 'video';
  if (needImage && !req.image) throw new Error('Thiếu cấu hình bước tạo ảnh (image)');
  if (needVideo && !req.video) throw new Error('Thiếu cấu hình bước tạo video (video)');

  const warnings: string[] = [];
  const rowRefs: Record<string, string[]> = { ...req.rowRefs };
  if (req.refFiles?.length) {
    const found = resolveKeywordRefs(matchRefsByKeyword(lines, req.refFiles), req.refChoices);
    for (const [row, list] of Object.entries(found)) rowRefs[row] = [...new Set([...(rowRefs[row] ?? []), ...list])];
  }
  let firstFrames = req.firstFrames ?? {};
  let lastFrames = req.lastFrames ?? {};
  if (req.frameSet) {
    if (!(mode === 'single' && target === 'video')) throw new Error('Ảnh đầu/cuối theo thư mục chỉ dùng ở chế độ Từng prompt → Video');
    const plan = pairFrames(req.frameSet, lines.length);
    firstFrames = { ...plan.firstFrames, ...firstFrames };
    lastFrames = { ...plan.lastFrames, ...lastFrames };
    warnings.push(...plan.warnings);
  }
  if (req.refMode && req.refMode !== 'default' && !needImage) warnings.push('Chế độ tham chiếu "một cho tất cả / tuần tự" chỉ áp dụng cho bước tạo ảnh, đã bỏ qua.');
  const imageIds: string[] = [];

  const batchId = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${newId(4)}`;
  const jobs: Draft[] = [];
  const videoIds: string[] = [];
  const base = { batchId, label: req.label, callbackUrl: req.callbackUrl, priority: req.priority };

  const make = (stage: StageSpec, kind: 'image' | 'video', row: number, rawPrompt: string, extra: Partial<JobInput> = {}): Draft => {
    const parsed = parsePromptLine(rawPrompt);
    const expanded = chars.expand(parsed.prompt, parsed.mentions, { withVoice: kind === 'video' });
    const params: GenParams = { ...stage.params, ...parsed.params };
    if (kind === 'image') delete params.durationSeconds;
    return {
      ...base,
      tempId: `t${jobs.length}`,
      provider: stage.provider,
      model: stage.model,
      kind,
      prompt: expanded.prompt,
      params,
      refs: [...new Set([...(req.refs ?? []), ...(rowRefs[row] ?? []), ...expanded.refs])],
      deps: [],
      characters: expanded.ids,
      index: row,
      ...extra,
    };
  };

  // Image rows that feed on each other: the dependency makes them run one after another.
  const linkImage = (job: Draft, row: number) => {
    if (needImage && req.refMode === 'first' && row > 0) job.deps.push({ jobId: imageIds[0], use: 'ref' });
    else if (needImage && req.refMode === 'sequential' && row > 0) job.deps.push({ jobId: imageIds[row - 1], use: 'ref' });
    imageIds[row] = job.tempId;
  };

  lines.forEach((line, row) => {
    const [imgPrompt, vidPrompt] = line.includes('||') ? line.split('||').map((s) => s.trim()) : [line, line];
    if (mode === 'single') {
      const stage = target === 'image' ? req.image! : req.video!;
      const frames: Partial<JobInput> = {};
      if (target === 'video' && firstFrames[row]) frames.firstFrame = firstFrames[row];
      if (target === 'video' && lastFrames[row]) frames.lastFrame = lastFrames[row];
      const first = make(stage, target, row, line, frames);
      if (target === 'image') linkImage(first, row);
      if (target === 'video') {
        // Video models return one clip per call: [x3] becomes three jobs.
        const n = Math.max(1, first.params.count ?? 1);
        delete first.params.count;
        jobs.push(first);
        videoIds.push(first.tempId);
        for (let k = 1; k < n; k++) {
          const copy = { ...first, tempId: `t${jobs.length}`, params: { ...first.params, seed: first.params.seed !== undefined ? first.params.seed + k : undefined } };
          jobs.push(copy);
          videoIds.push(copy.tempId);
        }
      } else jobs.push(first);
    } else if (mode === 'imageToVideo') {
      const img = make(req.image!, 'image', row, imgPrompt);
      img.params.count = 1;
      linkImage(img, row);
      jobs.push(img);
      const vid = make(req.video!, 'video', row, vidPrompt, { refs: [] });
      vid.deps = [{ jobId: img.tempId, use: 'firstFrame' }];
      delete vid.params.count;
      jobs.push(vid);
      videoIds.push(vid.tempId);
    } else {
      const prev = videoIds[videoIds.length - 1];
      const vid = make(req.video!, 'video', row, line, row === 0 && firstFrames[0] ? { firstFrame: firstFrames[0] } : {});
      delete vid.params.count;
      if (prev) {
        vid.deps = [{ jobId: prev, use: 'firstFrame', transform: 'lastFrame' }];
        vid.refs = []; // the start frame carries the look; Veo does not accept refs together with a start frame
      }
      jobs.push(vid);
      videoIds.push(vid.tempId);
    }
  });

  if (req.concat && videoIds.length > 1) {
    jobs.push({
      ...base,
      tempId: `t${jobs.length}`,
      provider: 'local',
      model: 'concat',
      kind: 'tool',
      tool: { op: 'concat' },
      prompt: `Ghép ${videoIds.length} video`,
      params: {},
      refs: [],
      deps: videoIds.map((id) => ({ jobId: id, use: 'input' as const, transform: undefined })),
      characters: [],
      index: lines.length,
    });
  }
  return { batchId, jobs, warnings };
}
