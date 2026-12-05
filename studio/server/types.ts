import type { SliceSpec } from './cuts.ts';
import type { TimelineProject } from './timeline.ts';
// Shared types for the studio server.

/** audio: text to speech (Voice Studio). */
export type MediaKind = 'image' | 'video' | 'audio' | 'tool';

export type JobStatus = 'queued' | 'waiting' | 'running' | 'done' | 'failed' | 'canceled';

/** How a job consumes the output of a job it depends on. */
export interface JobDep {
  jobId: string;
  /** firstFrame: parent's output becomes this job's start frame. ref: added as a reference image. input: tool input (concat). */
  use: 'firstFrame' | 'lastFrame' | 'ref' | 'input';
  /** lastFrame: take the final frame of a parent video instead of the file itself. */
  transform?: 'lastFrame';
}

export interface GenParams {
  aspectRatio?: string;
  count?: number;
  durationSeconds?: number;
  resolution?: string;
  imageSize?: string;
  seed?: number;
  negativePrompt?: string;
  quality?: string;
  generateAudio?: boolean;
  /** Text to speech: voice name from the model's `voices`. */
  voice?: string;
  /** Text to speech: 0.25–4, 1 = normal (models with `speeds`). */
  speed?: number;
  /** Text to speech: how to read it ("vui vẻ, nhanh", "thì thầm"…) for models with `supportsStyle`. */
  style?: string;
  /** Free-form provider specific options (plugins can read these). */
  extra?: Record<string, unknown>;
}

export interface SlideshowSpec {
  /** Subtitle file text. Empty: every picture stays `secondsPerItem`. */
  srt?: string;
  secondsPerItem?: number;
  effect?: 'none' | 'zoomIn' | 'zoomOut' | 'panLeft' | 'panRight' | 'mixed';
  /** Fade through black between pictures, seconds (0 = hard cut). */
  fade?: number;
  aspectRatio?: string;
  /** Output height in pixels for landscape (width for portrait): 720 or 1080. */
  size?: number;
  burnSubtitles?: boolean;
  fontSize?: number;
  /** Index in inputs of the audio track (voice-over / music), if any. */
  audioIndex?: number;
}

export interface UpscaleSpec {
  /** realesrgan: the local Real-ESRGAN (ncnn-vulkan) program, AI. ffmpeg: lanczos + light sharpening, no AI. */
  engine: 'realesrgan' | 'ffmpeg';
  scale: 2 | 3 | 4;
  /** Real-ESRGAN model name, e.g. realesrgan-x4plus, realesrgan-x4plus-anime, realesr-animevideov3. */
  model?: string;
}

/**
 * Story Machine final sound mix. Inputs: [music?, finished video, scene clip 1…N, voice clips…]. Voice clip k is
 * read at the start of scene voiceAt[k] (real clip lengths); the scenes' own sound is turned down under it.
 */
export interface StoryMixSpec {
  music: boolean;
  scenes: number;
  voiceAt: number[];
  videoVolume: number;
  voiceVolume: number;
  musicVolume: number;
}

export interface ToolSpec {
  op: 'concat' | 'lastFrame' | 'slice' | 'frames' | 'subtitles' | 'slideshow' | 'timeline' | 'upscale' | 'audioJoin' | 'storyMix';
  storyMix?: StoryMixSpec;
  /** audioJoin: silence between clips, seconds. */
  gap?: number;
  upscale?: UpscaleSpec;
  slideshow?: SlideshowSpec;
  /** timeline: the project; every clip/audio `src` is the index (as text) of its file in the job's inputs. */
  timeline?: TimelineProject;
  /** slice: segment length in seconds. frames: one frame every N seconds. */
  everySeconds?: number;
  /** slice: other ways to cut (parts, random, timestamps, ranges). */
  slice?: SliceSpec;
  /** frames: every N seconds (default), N frames spread evenly, or one at each scene change. */
  frames?: { mode: 'every' | 'count' | 'scene'; count?: number; threshold?: number };
  /** concat: trim every clip's head / tail, transition between clips. */
  join?: { trimStart?: number; trimEnd?: number; transition?: 'none' | 'fade' | 'crossfade'; duration?: number };
  /** subtitles: one line per clip, shown for that clip's real duration. */
  cues?: string[];
  /** subtitles: font size (libass units, ~18 = medium). */
  fontSize?: number;
}

export interface JobInput {
  provider: string;
  model: string;
  kind: MediaKind;
  prompt: string;
  params: GenParams;
  /** Files relative to the data dir (uploads/…, output/…, characters/…). */
  refs: string[];
  firstFrame?: string;
  lastFrame?: string;
  /** tool jobs: input files */
  inputs?: string[];
  tool?: ToolSpec;
  deps: JobDep[];
  characters: string[];
  batchId: string;
  index: number;
  label?: string;
  callbackUrl?: string;
  priority?: number;
  /** Free label linking a job to where it came from, e.g. a workflow node: "<nodeId>#<item>". */
  tag?: string;
}

export interface Job extends JobInput {
  id: string;
  status: JobStatus;
  attempts: number;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  /** Not started before this timestamp (retry backoff). */
  notBefore?: number;
  error?: string;
  errorKind?: ProviderErrorKind;
  outputs: string[];
  log: string[];
  progress?: number;
}

/** text: language models used by the prompt assistant (adapter.complete), not by queue jobs. */
export type ModelKind = MediaKind | 'text';

export interface ModelInfo {
  id: string;
  label: string;
  kind: ModelKind;
  aspectRatios?: string[];
  maxRefs?: number;
  durations?: number[];
  resolutions?: string[];
  imageSizes?: string[];
  supportsFirstFrame?: boolean;
  supportsLastFrame?: boolean;
  /** Text to speech models. */
  voices?: string[];
  speeds?: boolean;
  supportsStyle?: boolean;
  /** Longest text one request takes. */
  maxChars?: number;
}

export interface RefImage {
  path: string;
  mimeType: string;
  data: Buffer;
}

export interface GenRequest {
  model: string;
  kind: MediaKind;
  prompt: string;
  params: GenParams;
  refs: RefImage[];
  firstFrame?: RefImage;
  lastFrame?: RefImage;
  /** tool jobs: absolute paths of input files (not loaded into memory) */
  inputFiles?: string[];
  tool?: ToolSpec;
}

export interface GenOutput {
  data?: Buffer;
  /** Adapter already wrote the file here (e.g. streamed download). */
  filePath?: string;
  mimeType: string;
}

export interface GenContext {
  /** One credential from the provider's key pool. Adapters decide what it means. */
  credential: string;
  signal: AbortSignal;
  /** Scratch directory the adapter may write into. */
  tmpDir: string;
  log: (msg: string) => void;
  progress: (fraction: number) => void;
}

export interface TextRequest {
  model: string;
  system: string;
  prompt: string;
  /** Images the model should look at (vision). */
  images: RefImage[];
  temperature?: number;
  /** Ask for a JSON object answer. */
  json?: boolean;
}

export interface TextContext {
  credential: string;
  signal: AbortSignal;
}

export interface ProviderAdapter {
  id: string;
  label: string;
  /** false: adapter runs without any credential (local tools, mock). */
  needsCredential: boolean;
  models: ModelInfo[];
  generate(req: GenRequest, ctx: GenContext): Promise<GenOutput[]>;
  /** Optional: text completion for models of kind 'text' (prompt assistant). */
  complete?(req: TextRequest, ctx: TextContext): Promise<string>;
}

export type ProviderErrorKind = 'rate_limit' | 'auth' | 'policy' | 'invalid' | 'transient' | 'canceled' | 'dependency';

export class ProviderError extends Error {
  constructor(public kind: ProviderErrorKind, message: string, public retryAfterMs?: number) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface ProviderSettings {
  enabled: boolean;
  credentials: string[];
  /** Max jobs running at once for this provider. */
  concurrency: number;
  /** Max jobs running at once on one credential. */
  perCredential: number;
  /** Minimum gap between two job starts, ms. */
  startGapMs: number;
  maxAttempts: number;
  /** Browser providers: minimum pause between two jobs on one account (Chrome profile), ms. 0 = none. */
  accountGapMs?: number;
  /** Browser providers: at most this many jobs per account in any 24 hours. 0 = no limit. */
  accountDailyMax?: number;
  /** Extra model ids the user typed in (new releases), kind:id. */
  extraModels: { id: string; kind: ModelKind }[];
}

export interface LlmSettings {
  provider: string;
  model: string;
}

export interface Settings {
  apiKey: string;
  outputDir: string;
  providers: Record<string, ProviderSettings>;
  /** Default model for the prompt assistant. */
  llm?: LlmSettings;
}
