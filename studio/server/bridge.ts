import crypto from 'node:crypto';
import type { GenContext, GenOutput, GenRequest } from './types.ts';
import { ProviderError } from './types.ts';

/**
 * Hand-off between the queue and the VIP Studio Chrome extension.
 *
 * Jobs for the "web" providers (Google Flow, Meta AI in the user's own browser) are not run by the server: the
 * adapter parks the job here as a task and waits. The extension, running in a tab the user opened and signed in
 * to, polls for tasks of its site, types the prompt into the page, clicks generate, and sends the media back.
 * The extension never sends cookies or page credentials here, only the generated files.
 *
 * A claimed task stays with its tab while the tab sends heartbeats. When the page shows a CAPTCHA or a limit
 * message the extension stops, reports `blocked` with a message, and waits for the user; the task stays claimed.
 */

export type Site = 'flow' | 'meta' | 'muse';
export const SITES: Site[] = ['flow', 'meta', 'muse'];
export const SITE_NAMES: Record<Site, string> = { flow: 'Google Flow', meta: 'Meta AI', muse: 'Muse' };

export interface BridgeFile {
  name: string;
  mimeType: string;
  /** base64 */
  data: string;
}

export interface BridgeTaskView {
  id: string;
  site: Site;
  kind: GenRequest['kind'];
  model: string;
  prompt: string;
  /** Settings as chosen in the studio; the page's own settings are used, these are for reference. */
  params: GenRequest['params'];
  refs: BridgeFile[];
  firstFrame?: BridgeFile;
}

interface Task extends BridgeTaskView {
  createdAt: number;
  claimedAt?: number;
  lastBeat?: number;
  state?: 'working' | 'blocked';
  message?: string;
  resolve: (out: GenOutput[]) => void;
  reject: (e: Error) => void;
  ctx: GenContext;
}

export interface ClientState {
  lastSeen: number;
  version?: string;
  state: 'idle' | 'working' | 'blocked' | 'paused';
  message?: string;
}

/** A tab that stopped sending heartbeats for this long loses its task, which goes back to the waiting list. */
const LEASE_MS = 3 * 60_000;
/** An extension that has not polled for this long counts as disconnected. */
const ONLINE_MS = 20_000;

const b64 = (f: { path: string; mimeType: string; data: Buffer }): BridgeFile => ({ name: f.path.split('/').pop() ?? 'image', mimeType: f.mimeType, data: f.data.toString('base64') });

export class Bridge {
  private tasks = new Map<string, Task>();
  private clients = new Map<Site, ClientState>();

  /** Called by the web provider adapters: resolves with the files the extension sends back. */
  run(site: Site, req: GenRequest, ctx: GenContext): Promise<GenOutput[]> {
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const task: Task = {
        id,
        site,
        kind: req.kind,
        model: req.model,
        prompt: req.prompt,
        params: req.params,
        refs: req.refs.map(b64),
        firstFrame: req.firstFrame ? b64(req.firstFrame) : undefined,
        createdAt: Date.now(),
        resolve,
        reject,
        ctx,
      };
      this.tasks.set(id, task);
      ctx.log(this.online(site) ? 'Đang chờ tiện ích Chrome nhận việc' : `Chưa thấy tiện ích Chrome cho ${SITE_NAMES[site]}: mở trang đó trong Chrome và bấm Chạy trên tiện ích`);
      ctx.signal.addEventListener(
        'abort',
        () => {
          if (this.tasks.delete(id)) reject(new ProviderError('canceled', 'Đã hủy'));
        },
        { once: true },
      );
    });
  }

  online(site: Site) {
    const c = this.clients.get(site);
    return !!c && Date.now() - c.lastSeen < ONLINE_MS;
  }

  /** The extension asks for the next task of its site. */
  poll(site: Site, client: { version?: string; state?: ClientState['state']; message?: string }): BridgeTaskView | null {
    const now = Date.now();
    this.clients.set(site, { lastSeen: now, version: client.version, state: client.state ?? 'idle', message: client.message });
    if (client.state === 'paused') return null;
    for (const t of this.tasks.values()) {
      if (t.site !== site) continue;
      const stale = t.claimedAt && now - (t.lastBeat ?? t.claimedAt) > LEASE_MS;
      if (t.claimedAt && !stale) continue;
      if (stale) t.ctx.log('Tab trước không còn phản hồi: giao lại việc');
      t.claimedAt = now;
      t.lastBeat = now;
      t.state = 'working';
      t.ctx.log('Tiện ích đã nhận việc');
      t.ctx.progress(0.05);
      const { id, kind, model, prompt, params, refs, firstFrame } = t;
      return { id, site, kind, model, prompt, params, refs, firstFrame };
    }
    return null;
  }

  private get(id: string) {
    const t = this.tasks.get(id);
    if (!t) throw new ProviderError('invalid', 'Việc không còn (đã hủy hoặc đã xong)');
    return t;
  }

  /** Progress and state from the tab. Returns false when the job was canceled meanwhile. */
  heartbeat(id: string, beat: { state?: 'working' | 'blocked'; message?: string; progress?: number }): boolean {
    const t = this.tasks.get(id);
    if (!t) return false;
    t.lastBeat = Date.now();
    if (beat.message && (beat.message !== t.message || beat.state !== t.state)) t.ctx.log(beat.state === 'blocked' ? `Tiện ích dừng chờ bạn: ${beat.message}` : beat.message);
    t.state = beat.state ?? t.state;
    t.message = beat.message ?? t.message;
    if (typeof beat.progress === 'number') t.ctx.progress(0.05 + Math.max(0, Math.min(1, beat.progress)) * 0.9);
    const c = this.clients.get(t.site);
    if (c) Object.assign(c, { lastSeen: Date.now(), state: beat.state === 'blocked' ? 'blocked' : 'working', message: beat.message });
    return true;
  }

  complete(id: string, files: { data: Buffer; mimeType: string }[]) {
    const t = this.get(id);
    if (!files.length) throw new ProviderError('invalid', 'Không có tệp kết quả');
    this.tasks.delete(id);
    t.ctx.log(`Nhận ${files.length} tệp từ tiện ích`);
    t.resolve(files.map((f) => ({ data: f.data, mimeType: f.mimeType })));
  }

  fail(id: string, kind: string, message: string) {
    const t = this.get(id);
    this.tasks.delete(id);
    const k = (['policy', 'invalid', 'rate_limit', 'transient'] as const).find((x) => x === kind) ?? 'transient';
    t.reject(new ProviderError(k, message || 'Tiện ích báo lỗi'));
  }

  /** The tab gives the task back untouched (user stopped the extension before it typed anything). */
  release(id: string) {
    const t = this.get(id);
    t.claimedAt = undefined;
    t.state = undefined;
    t.ctx.log('Tiện ích trả lại việc');
  }

  status() {
    const now = Date.now();
    return Object.fromEntries(
      SITES.map((site) => {
        const c = this.clients.get(site);
        const list = [...this.tasks.values()].filter((t) => t.site === site);
        const blocked = list.find((t) => t.state === 'blocked');
        return [
          site,
          {
            connected: !!c && now - c.lastSeen < ONLINE_MS,
            lastSeen: c?.lastSeen ?? 0,
            version: c?.version,
            state: blocked ? 'blocked' : (c?.state ?? 'idle'),
            message: blocked?.message ?? c?.message,
            waiting: list.filter((t) => !t.claimedAt).length,
            working: list.filter((t) => t.claimedAt).length,
          },
        ];
      }),
    ) as Record<Site, { connected: boolean; lastSeen: number; version?: string; state: string; message?: string; waiting: number; working: number }>;
  }
}

export const bridge = new Bridge();
