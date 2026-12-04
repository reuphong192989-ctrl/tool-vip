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
  /** The tab / account window working on it. */
  claimedBy?: string;
  lastBeat?: number;
  state?: 'working' | 'blocked';
  message?: string;
  resolve: (out: GenOutput[]) => void;
  reject: (e: Error) => void;
  ctx: GenContext;
}

export interface ClientState {
  id: string;
  site: Site;
  /** Account name shown in the studio ("Chrome" for the extension unless set). */
  label?: string;
  lastSeen: number;
  version?: string;
  state: 'idle' | 'working' | 'blocked' | 'paused';
  message?: string;
}

/** A tab that stopped sending heartbeats for this long loses its task, which goes back to the waiting list. */
const LEASE_MS = 3 * 60_000;
/** An extension that has not polled for this long counts as disconnected. */
const ONLINE_MS = 20_000;

/** How long an account is remembered as unable to make a kind of media; then it is tried once again. */
const UNSUPPORTED_MS = 6 * 60 * 60_000;
/** The extension's message when the page says this account / region cannot do it (extension/content.js). */
const UNSUPPORTED = /không làm được yêu cầu này với tài khoản\/khu vực này/;

const b64 = (f: { path: string; mimeType: string; data: Buffer }): BridgeFile => ({ name: f.path.split('/').pop() ?? 'image', mimeType: f.mimeType, data: f.data.toString('base64') });

export class Bridge {
  private tasks = new Map<string, Task>();
  /** One entry per tab / account window, keyed by the id it sends with each poll. */
  private clients = new Map<string, ClientState>();
  /** `${client id}|${kind}` → when the page said that account cannot make this kind of media. */
  private unsupported = new Map<string, { at: number; message: string }>();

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

  private cannot(cid: string, kind: Task['kind']) {
    const u = this.unsupported.get(`${cid}|${kind}`);
    return u && Date.now() - u.at < UNSUPPORTED_MS ? u : undefined;
  }

  /** Is there a tab, idle or busy, that may still take this kind? Busy tabs can be silent for a while. */
  private anyCapable(site: Site, kind: Task['kind']) {
    const now = Date.now();
    return [...this.clients.values()].some((c) => c.site === site && now - c.lastSeen < LEASE_MS && !this.cannot(c.id, kind));
  }

  private connected(site: Site) {
    const now = Date.now();
    return [...this.clients.values()].filter((c) => c.site === site && now - c.lastSeen < ONLINE_MS);
  }

  online(site: Site) {
    return this.connected(site).length > 0;
  }

  /** How many jobs of this site can run at once: one per connected tab / account window. */
  capacity(site: Site) {
    return this.connected(site).length;
  }

  /** The extension asks for the next task of its site. */
  poll(site: Site, client: { id?: string; label?: string; version?: string; state?: ClientState['state']; message?: string }): BridgeTaskView | null {
    const now = Date.now();
    const cid = `${site}:${client.id || 'default'}`;
    this.clients.set(cid, { id: cid, site, label: client.label, lastSeen: now, version: client.version, state: client.state ?? 'idle', message: client.message });
    if (client.state === 'paused' || client.state === 'blocked') return null;
    // A tab asking for work is not working on anything else: give back what it held (page reloaded mid-job).
    for (const t of this.tasks.values())
      if (t.claimedBy === cid) {
        t.claimedAt = undefined;
        t.claimedBy = undefined;
        t.state = undefined;
        t.ctx.log('Tab trước đó đã tải lại: giao lại việc');
      }
    for (const t of this.tasks.values()) {
      if (t.site !== site) continue;
      const stale = t.claimedAt && now - (t.lastBeat ?? t.claimedAt) > LEASE_MS;
      if (t.claimedAt && !stale) continue;
      const refused = this.cannot(cid, t.kind);
      if (refused) {
        // Leave it for another account; with none around, say why instead of waiting forever.
        if (!this.anyCapable(site, t.kind)) {
          this.tasks.delete(t.id);
          t.reject(new ProviderError('invalid', refused.message));
        }
        continue;
      }
      if (stale) t.ctx.log('Tab trước không còn phản hồi: giao lại việc');
      t.claimedAt = now;
      t.claimedBy = cid;
      t.lastBeat = now;
      t.state = 'working';
      // The tab's code is also shown on its panel, so a failed job can be traced to its window.
      const tab = cid.split(':')[1];
      t.ctx.log(client.label ? `Tài khoản "${client.label}" (thẻ ${tab}) đã nhận việc` : `Tiện ích (thẻ ${tab}) đã nhận việc`);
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
    const c = t.claimedBy ? this.clients.get(t.claimedBy) : undefined;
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
    if (t.claimedBy && UNSUPPORTED.test(message)) {
      this.unsupported.set(`${t.claimedBy}|${t.kind}`, { at: Date.now(), message });
      if (this.anyCapable(t.site, t.kind)) {
        t.claimedAt = undefined;
        t.claimedBy = undefined;
        t.state = undefined;
        t.message = undefined;
        t.ctx.log('Tài khoản này không làm được loại việc này: chuyển cho tài khoản khác');
        return;
      }
    }
    this.tasks.delete(id);
    // A limit on one account must not pause the others (they all share the queue's one placeholder credential):
    // report it as a plain retry; that account's window already stopped and waits for you.
    const k = (['policy', 'invalid', 'transient'] as const).find((x) => x === kind) ?? 'transient';
    t.reject(new ProviderError(k, message || 'Tiện ích báo lỗi'));
  }

  /** The tab gives the task back untouched (user stopped the extension before it typed anything). */
  release(id: string) {
    const t = this.get(id);
    t.claimedAt = undefined;
    t.claimedBy = undefined;
    t.state = undefined;
    t.ctx.log('Tiện ích trả lại việc');
  }

  status(): Record<Site, BridgeSiteStatus> {
    const now = Date.now();
    return Object.fromEntries(
      SITES.map((site) => {
        const list = [...this.tasks.values()].filter((t) => t.site === site);
        const clients = [...this.clients.values()]
          .filter((c) => c.site === site && now - c.lastSeen < 10 * 60_000)
          .map((c) => {
            const task = list.find((t) => t.claimedBy === c.id);
            return {
              id: c.id,
              label: c.label,
              connected: now - c.lastSeen < ONLINE_MS,
              version: c.version,
              state: task?.state === 'blocked' ? 'blocked' : c.state,
              message: task?.state === 'blocked' ? task.message : c.message,
              working: !!task,
            };
          });
        const live = clients.filter((c) => c.connected);
        const blocked = clients.find((c) => c.connected && c.state === 'blocked');
        const last = [...this.clients.values()].filter((c) => c.site === site).sort((a, b) => b.lastSeen - a.lastSeen)[0];
        return [
          site,
          {
            connected: live.length > 0,
            lastSeen: last?.lastSeen ?? 0,
            version: last?.version,
            state: blocked ? 'blocked' : live.some((c) => c.working) ? 'working' : (last?.state ?? 'idle'),
            message: blocked?.message ?? last?.message,
            waiting: list.filter((t) => !t.claimedAt).length,
            working: list.filter((t) => t.claimedAt).length,
            clients,
          },
        ];
      }),
    ) as Record<Site, BridgeSiteStatus>;
  }
}

export interface BridgeSiteStatus {
  connected: boolean;
  lastSeen: number;
  version?: string;
  state: string;
  message?: string;
  waiting: number;
  working: number;
  clients: { id: string; label?: string; connected: boolean; version?: string; state: string; message?: string; working: boolean }[];
}

/** Provider id → site, for the queue's concurrency rule. */
export const WEB_PROVIDER_SITE: Record<string, Site> = { 'flow-web': 'flow', 'meta-web': 'meta' };

export const bridge = new Bridge();
