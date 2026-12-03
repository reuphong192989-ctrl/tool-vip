import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { bridge, WEB_PROVIDER_SITE } from './bridge.ts';
import { KeyPool, maskCredential } from './keypool.ts';
import { classifyError, sleep } from './providers/errors.ts';
import { extractLastFrame } from './providers/local.ts';
import { findModel } from './providers/registry.ts';
import { STATE_FILES, debouncedWriter, dirs, extOf, mimeOf, newId, readJson, resolveFile, slug, toVirtual } from './store.ts';
import { ProviderError, type GenOutput, type GenRequest, type Job, type JobInput, type ProviderAdapter, type RefImage, type Settings } from './types.ts';

const TERMINAL = new Set(['done', 'failed', 'canceled']);
const DEP_FAILED = 'Job phụ thuộc bị lỗi hoặc bị hủy';
const MAX_RATE_LIMIT_REQUEUES = 12;

export interface QueueOptions {
  tickMs?: number;
  /** Backoff base for transient errors (tests shorten it). */
  backoffBaseMs?: number;
  persist?: boolean;
}

interface Running {
  controller: AbortController;
  credential: string;
}

/**
 * The job queue is a dependency graph. Each job can wait for others (image → video, last frame → next
 * scene, clips → concat). Scheduling respects, per provider: enabled flag, max concurrency, per-credential
 * concurrency, minimum gap between starts, and credential cooldowns.
 */
export class JobQueue extends EventEmitter {
  jobs = new Map<string, Job>();
  paused: boolean;
  private running = new Map<string, Running>();
  private stopping = new Set<string>();
  private lastStart = new Map<string, number>();
  private pools = new Map<string, KeyPool>();
  private rateLimitHits = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private tickQueued = false;
  private writer = debouncedWriter(STATE_FILES.jobs, () => ({ paused: this.paused, jobs: [...this.jobs.values()] }));
  private backoffBase: number;
  private persist: boolean;

  constructor(
    private providers: Map<string, ProviderAdapter>,
    private getSettings: () => Settings,
    opts: QueueOptions = {},
  ) {
    super();
    this.setMaxListeners(100);
    this.backoffBase = opts.backoffBaseMs ?? 4000;
    this.persist = opts.persist ?? true;
    const saved = this.persist ? readJson<{ paused?: boolean; jobs?: Job[] }>(STATE_FILES.jobs, {}) : {};
    this.paused = saved.paused ?? false;
    for (const j of saved.jobs ?? []) {
      // A crash or restart interrupts running jobs: put them back in line.
      if (j.status === 'running') {
        j.status = 'queued';
        j.progress = 0;
        j.log.push(stamp('Khởi động lại: đưa job về hàng đợi'));
      }
      this.jobs.set(j.id, j);
    }
    this.syncSettings();
    this.timer = setInterval(() => this.tick(), opts.tickMs ?? 300);
    this.timer.unref?.();
  }

  // ---------- public API ----------

  /** Adds jobs. deps[].jobId may refer to ids of other jobs in the same call (temp ids) or existing jobs. */
  addBatch(inputs: (JobInput & { tempId?: string })[]): Job[] {
    const idMap = new Map<string, string>();
    const created: Job[] = inputs.map((inp) => {
      const id = newId(10);
      if (inp.tempId) idMap.set(inp.tempId, id);
      const { tempId: _t, ...rest } = inp;
      return { ...rest, id, status: 'queued', attempts: 0, createdAt: Date.now(), outputs: [], log: [] } as Job;
    });
    for (const j of created) {
      j.deps = j.deps.map((d) => ({ ...d, jobId: idMap.get(d.jobId) ?? d.jobId }));
      for (const d of j.deps) if (!this.jobs.has(d.jobId) && !created.some((c) => c.id === d.jobId)) throw new Error(`Không tìm thấy job phụ thuộc ${d.jobId}`);
      if (j.deps.length) j.status = 'waiting';
      const p = this.providers.get(j.provider);
      if (!p) throw new Error(`Nhà cung cấp không tồn tại: ${j.provider}`);
      if (j.kind !== 'tool' && !findModel(p, this.getSettings(), j.model)) throw new Error(`Model ${j.model} không có trong ${p.id}`);
    }
    for (const j of created) this.jobs.set(j.id, j);
    for (const j of created) this.changed(j);
    this.kick();
    return created;
  }

  get(id: string) {
    return this.jobs.get(id);
  }

  list(filter: { batchId?: string; status?: string } = {}) {
    return [...this.jobs.values()].filter((j) => (!filter.batchId || j.batchId === filter.batchId) && (!filter.status || j.status === filter.status));
  }

  batches() {
    const map = new Map<string, { batchId: string; label?: string; createdAt: number; total: number; counts: Record<string, number> }>();
    for (const j of this.jobs.values()) {
      let b = map.get(j.batchId);
      if (!b) map.set(j.batchId, (b = { batchId: j.batchId, label: j.label, createdAt: j.createdAt, total: 0, counts: {} }));
      b.total++;
      b.counts[j.status] = (b.counts[j.status] ?? 0) + 1;
      b.createdAt = Math.min(b.createdAt, j.createdAt);
    }
    return [...map.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  counts() {
    const c: Record<string, number> = { queued: 0, waiting: 0, running: 0, done: 0, failed: 0, canceled: 0 };
    for (const j of this.jobs.values()) c[j.status]++;
    return c;
  }

  run() {
    this.paused = false;
    this.emit('state', this.state());
    this.writer.schedule();
    this.kick();
  }

  /** Pause: running jobs finish, nothing new starts. */
  pause() {
    this.paused = true;
    this.emit('state', this.state());
    this.writer.schedule();
  }

  /** Stop: pause and interrupt running jobs; they go back to the queue without using up an attempt. */
  stop() {
    this.pause();
    for (const [id, r] of this.running) {
      this.stopping.add(id);
      r.controller.abort();
    }
  }

  cancel(ids: string[]) {
    for (const id of ids) {
      const j = this.jobs.get(id);
      if (!j || TERMINAL.has(j.status)) continue;
      const r = this.running.get(id);
      j.status = 'canceled';
      j.finishedAt = Date.now();
      j.log.push(stamp('Đã hủy'));
      r?.controller.abort();
      this.changed(j);
    }
    this.kick();
  }

  /** Re-queue failed/canceled jobs, and the dependents that failed because of them. */
  retry(ids: string[]) {
    const again = (j: Job) => {
      j.status = j.deps.length ? 'waiting' : 'queued';
      j.attempts = 0;
      j.error = undefined;
      j.errorKind = undefined;
      j.notBefore = undefined;
      j.finishedAt = undefined;
      j.progress = 0;
      j.log.push(stamp('Chạy lại'));
      this.rateLimitHits.delete(j.id);
      this.changed(j);
      for (const d of this.jobs.values()) if (d.status === 'failed' && d.error === DEP_FAILED && d.deps.some((x) => x.jobId === j.id)) again(d);
    };
    for (const id of ids) {
      const j = this.jobs.get(id);
      if (j && (j.status === 'failed' || j.status === 'canceled')) again(j);
    }
    this.kick();
  }

  /** Remove finished jobs (or the given ones). Running jobs are never removed. */
  remove(ids?: string[]) {
    const targets = ids ? ids.map((id) => this.jobs.get(id)).filter(Boolean) as Job[] : [...this.jobs.values()].filter((j) => TERMINAL.has(j.status));
    const removed: string[] = [];
    for (const j of targets) {
      if (j.status === 'running') continue;
      const needed = [...this.jobs.values()].some((o) => !TERMINAL.has(o.status) && o.deps.some((d) => d.jobId === j.id));
      if (needed) continue;
      this.jobs.delete(j.id);
      removed.push(j.id);
    }
    if (removed.length) {
      this.emit('removed', removed);
      this.writer.schedule();
    }
    return removed;
  }

  /**
   * Reorder queued/waiting jobs: 'top' runs them before everything else still in line, 'bottom' after.
   * Order inside the given ids is kept. Running and finished jobs are not touched.
   */
  move(ids: string[], to: 'top' | 'bottom') {
    const movable = ids.map((id) => this.jobs.get(id)).filter((j): j is Job => !!j && (j.status === 'queued' || j.status === 'waiting'));
    if (!movable.length) return [];
    const others = [...this.jobs.values()].filter((j) => !TERMINAL.has(j.status) && !movable.includes(j)).map((j) => j.priority ?? 0);
    const edge = to === 'top' ? Math.max(0, ...others) + movable.length : Math.min(0, ...others) - 1;
    movable.forEach((j, i) => {
      j.priority = edge - i;
      this.changed(j);
    });
    this.kick();
    return movable.map((j) => j.id);
  }

  /**
   * Borrow one credential of a provider for a request outside the job queue (prompt assistant).
   * Respects per-credential limits and cooldowns, waits up to waitMs for a free one, and reports
   * rate limits / rejected keys back to the pool like a job would.
   */
  async withCredential<T>(providerId: string, fn: (credential: string) => Promise<T>, signal?: AbortSignal, waitMs = 30_000): Promise<T> {
    const pool = this.pools.get(providerId);
    const ps = this.getSettings().providers[providerId];
    if (!pool || !ps) throw new ProviderError('invalid', `Nhà cung cấp không tồn tại: ${providerId}`);
    if (!ps.enabled) throw new ProviderError('invalid', `Nhà cung cấp ${providerId} đang tắt (Cài đặt)`);
    if (pool.size === 0) throw new ProviderError('auth', `Chưa có thông tin xác thực cho ${providerId} (Cài đặt)`);
    const until = Date.now() + waitMs;
    let cred = pool.acquire();
    while (cred === null) {
      if (Date.now() > until) throw new ProviderError('rate_limit', `Mọi key của ${providerId} đang bận hoặc đang nghỉ`);
      await sleep(250, signal);
      cred = pool.acquire();
    }
    try {
      const out = await fn(cred);
      pool.release(cred, 'ok');
      return out;
    } catch (err) {
      const e = classifyError(err, signal);
      pool.release(cred, e.kind === 'rate_limit' ? 'rate_limit' : e.kind === 'auth' ? 'auth' : e.kind === 'canceled' ? 'ok' : 'other', { retryAfterMs: e.retryAfterMs, error: e.message });
      this.emit('state', this.state());
      throw e;
    }
  }

  state() {
    return { paused: this.paused, counts: this.counts(), credentials: this.credentialStatus() };
  }

  credentialStatus() {
    return Object.fromEntries([...this.pools].map(([id, pool]) => [id, pool.status()]));
  }

  /** Call after settings change: rebuilds credential pools, keeps counters. */
  syncSettings() {
    const s = this.getSettings();
    for (const [id, p] of this.providers) {
      const ps = s.providers[id];
      if (!ps) continue;
      const pool = this.pools.get(id);
      if (pool) pool.update(ps.credentials, ps.perCredential);
      else this.pools.set(id, new KeyPool(ps.credentials, ps.perCredential, p.needsCredential));
    }
    this.kick();
  }

  async close() {
    if (this.timer) clearInterval(this.timer);
    for (const r of this.running.values()) r.controller.abort();
    if (this.persist) await this.writer.flushNow();
  }

  // ---------- scheduling ----------

  private kick() {
    if (this.tickQueued) return;
    this.tickQueued = true;
    setImmediate(() => {
      this.tickQueued = false;
      this.tick();
    });
  }

  private tick() {
    const now = Date.now();
    // Resolve dependencies first (also while paused, so the UI shows the real state).
    for (const j of this.jobs.values()) {
      if (j.status !== 'waiting') continue;
      const parents = j.deps.map((d) => this.jobs.get(d.jobId));
      if (parents.some((p) => !p || p.status === 'failed' || p.status === 'canceled')) {
        j.errorKind = 'dependency';
        this.finish(j, 'failed', DEP_FAILED);
      } else if (parents.every((p) => p!.status === 'done')) {
        j.status = 'queued';
        this.changed(j);
      }
    }
    if (this.paused) return;
    const settings = this.getSettings();
    const queued = [...this.jobs.values()]
      .filter((j) => j.status === 'queued' && (!j.notBefore || j.notBefore <= now))
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.createdAt - b.createdAt || a.index - b.index);
    const activeBy = new Map<string, number>();
    for (const id of this.running.keys()) {
      const p = this.jobs.get(id)?.provider;
      if (p) activeBy.set(p, (activeBy.get(p) ?? 0) + 1);
    }
    for (const j of queued) {
      const adapter = this.providers.get(j.provider);
      const ps = settings.providers[j.provider];
      if (!adapter || !ps) {
        this.finish(j, 'failed', `Nhà cung cấp không tồn tại: ${j.provider}`);
        continue;
      }
      if (!ps.enabled) continue;
      // Browser providers: as many at once as there are signed-in tabs / account windows connected.
      const site = WEB_PROVIDER_SITE[j.provider];
      const limit = site ? Math.max(1, ps.concurrency, bridge.capacity(site)) : Math.max(1, ps.concurrency);
      if ((activeBy.get(j.provider) ?? 0) >= limit) continue;
      if (now - (this.lastStart.get(j.provider) ?? 0) < ps.startGapMs) continue;
      const pool = this.pools.get(j.provider)!;
      if (pool.size === 0) {
        const msg = 'Chưa có thông tin xác thực cho nhà cung cấp này (Cài đặt)';
        if (j.error !== msg) {
          j.error = msg;
          this.changed(j);
        }
        continue;
      }
      // Browser providers have no credentials: the one placeholder may run as many jobs as there are accounts.
      if (site) pool.setPerCredential(limit);
      const cred = pool.acquire(now);
      if (cred === null) continue;
      this.lastStart.set(j.provider, now);
      activeBy.set(j.provider, (activeBy.get(j.provider) ?? 0) + 1);
      void this.execute(j, adapter, cred);
    }
  }

  private async execute(job: Job, adapter: ProviderAdapter, credential: string) {
    const controller = new AbortController();
    this.running.set(job.id, { controller, credential });
    const settings = this.getSettings();
    const ps = settings.providers[job.provider];
    const pool = this.pools.get(job.provider)!;
    job.status = 'running';
    job.attempts++;
    job.startedAt = Date.now();
    job.error = undefined;
    job.progress = 0;
    job.log.push(stamp(`Bắt đầu lần ${job.attempts}${credential ? ` (key ${maskCredential(credential)})` : ''}`));
    this.changed(job);
    const tmpDir = path.join(dirs.tmp, job.id);
    try {
      await fs.mkdir(tmpDir, { recursive: true });
      const req = await this.buildRequest(job, adapter, settings, controller.signal);
      let lastProgressEmit = 0;
      const outputs = await adapter.generate(req, {
        credential,
        signal: controller.signal,
        tmpDir,
        log: (m) => {
          job.log.push(stamp(m));
          this.changed(job);
        },
        progress: (f) => {
          job.progress = Math.max(0, Math.min(1, f));
          if (Date.now() - lastProgressEmit > 1000) {
            lastProgressEmit = Date.now();
            this.changed(job);
          }
        },
      });
      if (controller.signal.aborted) throw new Error('aborted');
      if (!outputs.length) throw new Error('Không có kết quả');
      const saved = await this.saveOutputs(job, outputs, settings.outputDir);
      pool.release(credential, 'ok');
      job.outputs = saved;
      job.progress = 1;
      this.finish(job, 'done');
    } catch (err) {
      const e = classifyError(err, controller.signal);
      pool.release(credential, e.kind === 'rate_limit' ? 'rate_limit' : e.kind === 'auth' ? 'auth' : e.kind === 'canceled' ? 'ok' : 'other', {
        retryAfterMs: e.retryAfterMs,
        error: e.message,
      });
      if ((job.status as Job['status']) === 'canceled') {
        /* cancel() already set the final state */
      } else if (this.stopping.has(job.id) || (e.kind === 'canceled' && this.paused)) {
        job.status = 'queued';
        job.attempts = Math.max(0, job.attempts - 1);
        job.log.push(stamp('Đã dừng: job trở lại hàng đợi'));
        this.changed(job);
      } else {
        this.handleFailure(job, e.kind, e.message, ps.maxAttempts, pool.size);
      }
    } finally {
      this.stopping.delete(job.id);
      this.running.delete(job.id);
      fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      this.kick();
    }
  }

  private handleFailure(job: Job, kind: Job['errorKind'], message: string, maxAttempts: number, poolSize: number) {
    job.errorKind = kind;
    job.log.push(stamp(`Lỗi [${kind}]: ${message}`));
    if (kind === 'rate_limit') {
      // Not the job's fault: do not burn an attempt, the pool cools the credential down.
      const hits = (this.rateLimitHits.get(job.id) ?? 0) + 1;
      this.rateLimitHits.set(job.id, hits);
      if (hits <= MAX_RATE_LIMIT_REQUEUES) {
        job.attempts = Math.max(0, job.attempts - 1);
        return this.requeue(job, message, 1000);
      }
    }
    const retryable = kind === 'transient' || (kind === 'auth' && poolSize > 1) || kind === 'rate_limit';
    if (retryable && job.attempts < Math.max(1, maxAttempts)) {
      const delay = this.backoffBase * 2 ** (job.attempts - 1) * (0.75 + Math.random() * 0.5);
      return this.requeue(job, message, Math.min(delay, 5 * 60_000));
    }
    this.finish(job, 'failed', message);
  }

  private requeue(job: Job, message: string, delayMs: number) {
    job.status = 'queued';
    job.error = message;
    job.notBefore = Date.now() + delayMs;
    job.log.push(stamp(`Thử lại sau ${Math.round(delayMs / 1000)}s`));
    this.changed(job);
  }

  private finish(job: Job, status: 'done' | 'failed', error?: string) {
    job.status = status;
    job.finishedAt = Date.now();
    job.error = error;
    job.notBefore = undefined;
    if (status === 'failed') job.log.push(stamp(`Thất bại: ${error}`));
    else job.log.push(stamp(`Xong: ${job.outputs.length} tệp`));
    this.changed(job);
    this.emit('finished', job);
    const batch = this.list({ batchId: job.batchId });
    if (batch.every((j) => TERMINAL.has(j.status))) this.emit('batchFinished', job.batchId, batch);
  }

  private changed(job: Job) {
    if (job.log.length > 40) job.log.splice(0, job.log.length - 40);
    this.emit('job', job);
    if (this.persist) this.writer.schedule();
  }

  // ---------- inputs / outputs ----------

  private async loadRef(rel: string, outputDir: string): Promise<RefImage> {
    const abs = resolveFile(rel, outputDir);
    return { path: rel, mimeType: mimeOf(abs), data: await fs.readFile(abs) };
  }

  /** Turns a parent output into the file this job needs (last frame of a video is cached next to it in tmp/frames). */
  private async depFile(rel: string, transform: 'lastFrame' | undefined, outputDir: string, signal: AbortSignal) {
    if (!transform) return rel;
    const abs = resolveFile(rel, outputDir);
    if (!mimeOf(abs).startsWith('video/')) return rel;
    const key = crypto.createHash('sha1').update(abs).digest('hex').slice(0, 16);
    const out = path.join(dirs.tmp, 'frames', `${key}.jpg`);
    await fs.mkdir(path.dirname(out), { recursive: true });
    try {
      await fs.access(out);
    } catch {
      await extractLastFrame(abs, out, signal);
    }
    return toVirtual(out, outputDir);
  }

  private async buildRequest(job: Job, adapter: ProviderAdapter, settings: Settings, signal: AbortSignal): Promise<GenRequest> {
    const out = settings.outputDir;
    let firstFrame = job.firstFrame;
    let lastFrame = job.lastFrame;
    const refs = [...job.refs];
    const inputs = [...(job.inputs ?? [])];
    for (const d of job.deps) {
      const parent = this.jobs.get(d.jobId);
      if (!parent?.outputs.length) throw new Error(`Job phụ thuộc ${d.jobId} không có kết quả`);
      if (d.use === 'input') {
        inputs.push(...(await Promise.all(parent.outputs.slice(0, d.transform ? 1 : undefined).map((o) => this.depFile(o, d.transform, out, signal)))));
        continue;
      }
      const file = await this.depFile(parent.outputs[0], d.transform, out, signal);
      if (d.use === 'firstFrame') firstFrame = file;
      else if (d.use === 'lastFrame') lastFrame = file;
      else refs.push(file);
    }
    const model = job.kind === 'tool' ? undefined : findModel(adapter, settings, job.model);
    const limit = model?.maxRefs;
    const uniqueRefs = [...new Set(refs)];
    if (limit !== undefined && uniqueRefs.length > limit) job.log.push(stamp(`Model nhận tối đa ${limit} ảnh tham chiếu: dùng ${limit} ảnh đầu`));
    const used = limit !== undefined ? uniqueRefs.slice(0, limit) : uniqueRefs;
    return {
      model: job.model,
      kind: job.kind,
      prompt: job.prompt,
      params: job.params,
      refs: await Promise.all(used.map((r) => this.loadRef(r, out))),
      firstFrame: firstFrame ? await this.loadRef(firstFrame, out) : undefined,
      lastFrame: lastFrame ? await this.loadRef(lastFrame, out) : undefined,
      inputFiles: inputs.length ? inputs.map((i) => resolveFile(i, out)) : undefined,
      tool: job.tool,
    };
  }

  private async saveOutputs(job: Job, outputs: GenOutput[], outputDir: string) {
    const day = new Date(job.createdAt).toISOString().slice(0, 10);
    const dir = path.join(outputDir, day, job.batchId);
    await fs.mkdir(dir, { recursive: true });
    const base = `${String(job.index + 1).padStart(3, '0')}_${slug(job.kind === 'tool' ? job.model : job.prompt)}_${job.id.slice(0, 4)}`;
    const saved: string[] = [];
    for (const [i, o] of outputs.entries()) {
      const ext = o.filePath ? path.extname(o.filePath) || extOf(o.mimeType) : extOf(o.mimeType);
      const file = path.join(dir, outputs.length > 1 ? `${base}_${i + 1}${ext}` : `${base}${ext}`);
      if (o.data) await fs.writeFile(file, o.data);
      else if (o.filePath) await fs.rename(o.filePath, file).catch(() => fs.copyFile(o.filePath!, file));
      saved.push(toVirtual(file, outputDir));
    }
    return saved;
  }
}

const stamp = (msg: string) => `${new Date().toLocaleTimeString('vi-VN', { hour12: false })} ${msg}`;
