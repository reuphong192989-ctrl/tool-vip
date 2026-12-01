import type { CharacterLibrary } from './characters.ts';
import { newId } from './store.ts';
import { csvToPromptLines, parsePromptLine, splitPrompts } from './prompts.ts';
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
  concat?: boolean;
  label?: string;
  callbackUrl?: string;
  priority?: number;
}

type Draft = JobInput & { tempId: string };

export function composeBatch(req: ComposeRequest, chars: CharacterLibrary): { batchId: string; jobs: Draft[] } {
  const lines = Array.isArray(req.prompts) ? req.prompts.map((s) => s.trim()).filter(Boolean) : req.format === 'csv' ? csvToPromptLines(req.prompts) : splitPrompts(req.prompts);
  if (!lines.length) throw new Error('Chưa có prompt nào');
  if (lines.length > 2000) throw new Error('Tối đa 2000 prompt mỗi lô');
  const mode = req.mode ?? 'single';
  const target = req.target ?? (req.video && !req.image ? 'video' : 'image');
  const needImage = mode === 'imageToVideo' || (mode === 'single' && target === 'image');
  const needVideo = mode !== 'single' || target === 'video';
  if (needImage && !req.image) throw new Error('Thiếu cấu hình bước tạo ảnh (image)');
  if (needVideo && !req.video) throw new Error('Thiếu cấu hình bước tạo video (video)');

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
      refs: [...new Set([...(req.refs ?? []), ...(req.rowRefs?.[row] ?? []), ...expanded.refs])],
      deps: [],
      characters: expanded.ids,
      index: row,
      ...extra,
    };
  };

  lines.forEach((line, row) => {
    const [imgPrompt, vidPrompt] = line.includes('||') ? line.split('||').map((s) => s.trim()) : [line, line];
    if (mode === 'single') {
      const stage = target === 'image' ? req.image! : req.video!;
      const first = make(stage, target, row, line, target === 'video' && req.firstFrames?.[row] ? { firstFrame: req.firstFrames[row] } : {});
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
      jobs.push(img);
      const vid = make(req.video!, 'video', row, vidPrompt, { refs: [] });
      vid.deps = [{ jobId: img.tempId, use: 'firstFrame' }];
      delete vid.params.count;
      jobs.push(vid);
      videoIds.push(vid.tempId);
    } else {
      const prev = videoIds[videoIds.length - 1];
      const vid = make(req.video!, 'video', row, line, row === 0 && req.firstFrames?.[0] ? { firstFrame: req.firstFrames[0] } : {});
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
  return { batchId, jobs };
}
