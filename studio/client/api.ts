import { useEffect, useMemo, useRef, useState } from 'react';
import type { Job, ModelInfo } from '../server/types.ts';
import type { Character } from '../server/characters.ts';

export type { Job, ModelInfo, Character };

export interface ProviderMeta {
  id: string;
  label: string;
  needsCredential: boolean;
  models: ModelInfo[];
}

export interface LlmMeta {
  current: { provider: string; model: string } | null;
  categories: Record<'image' | 'video', { id: string; label: string }[]>;
}

export interface Meta {
  dataDir: string;
  outputDir: string;
  providers: ProviderMeta[];
  llm: LlmMeta;
  tools: { realesrgan: boolean; realesrganModels: string[] };
}

export interface WriteResult {
  prompts: string[];
  warnings: string[];
  provider: string;
  model: string;
}

export interface CredStatus {
  hint: string;
  active: number;
  coolingDownMs: number;
  disabled: boolean;
  lastError?: string;
  used: number;
}

export interface QueueState {
  paused: boolean;
  counts: Record<string, number>;
  credentials: Record<string, CredStatus[]>;
}

export interface BatchInfo {
  batchId: string;
  label?: string;
  createdAt: number;
  total: number;
  counts: Record<string, number>;
}

export interface UploadedFile {
  name: string;
  path: string;
  size: number;
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(url, {
    method,
    headers: { 'x-studio-ui': '1', ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  get: <T>(url: string) => req<T>('GET', url),
  post: <T>(url: string, body?: unknown) => req<T>('POST', url, body ?? {}),
  put: <T>(url: string, body: unknown) => req<T>('PUT', url, body),
  del: <T>(url: string) => req<T>('DELETE', url),
  async upload(files: File[] | FileList): Promise<UploadedFile[]> {
    const list = [...files];
    const out: UploadedFile[] = [];
    // Send in chunks so a 300-file folder does not become one giant request.
    for (let i = 0; i < list.length; i += 40) {
      const fd = new FormData();
      for (const f of list.slice(i, i + 40)) fd.append('files', f, f.name);
      out.push(...(await req<UploadedFile[]>('POST', '/api/uploads', fd)));
    }
    return out;
  },
};

export const fileUrl = (p: string) => `/files/${p.split('/').map(encodeURIComponent).join('/')}`;
export const isVideo = (p: string) => /\.(mp4|webm|mov)$/i.test(p);

/** Live queue: initial fetch + server-sent events. */
export function useQueue() {
  const [jobs, setJobs] = useState<Map<string, Job>>(new Map());
  const [state, setState] = useState<QueueState>({ paused: false, counts: {}, credentials: {} });
  const [connected, setConnected] = useState(false);
  const reload = useRef<() => void>(() => {});

  useEffect(() => {
    let es: EventSource | null = null;
    let closed = false;
    const load = async () => {
      const list = await api.get<Job[]>('/api/jobs');
      setJobs(new Map(list.map((j) => [j.id, j])));
    };
    reload.current = () => void load();
    const connect = () => {
      es = new EventSource('/api/events');
      es.onopen = () => {
        setConnected(true);
        void load();
      };
      es.addEventListener('jobs', (e) => {
        const updates = JSON.parse((e as MessageEvent).data) as Job[];
        setJobs((prev) => {
          const next = new Map(prev);
          for (const j of updates) next.set(j.id, j);
          return next;
        });
      });
      es.addEventListener('removed', (e) => {
        const ids = JSON.parse((e as MessageEvent).data) as string[];
        setJobs((prev) => {
          const next = new Map(prev);
          for (const id of ids) next.delete(id);
          return next;
        });
      });
      es.addEventListener('state', (e) => setState(JSON.parse((e as MessageEvent).data)));
      es.onerror = () => {
        setConnected(false);
        es?.close();
        if (!closed) setTimeout(connect, 2000);
      };
    };
    connect();
    return () => {
      closed = true;
      es?.close();
    };
  }, []);

  const list = useMemo(() => [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt || a.index - b.index), [jobs]);
  return { jobs: list, byId: jobs, state, connected, reload: () => reload.current() };
}

export function useMeta() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState('');
  const refresh = () =>
    api
      .get<Meta>('/api/meta')
      .then(setMeta)
      .catch((e) => setError(String(e.message ?? e)));
  useEffect(() => {
    void refresh();
  }, []);
  return { meta, error, refresh };
}

/** Same rule as the server: 3.png, 03_b.jpg, row3.png, scene-3.webp → row 3. */
export function rowOfFile(name: string): number | null {
  const base = name.replace(/\.[^.]+$/, '');
  const m = base.match(/^(?:row|dong|scene|canh)?[\s_-]*0*(\d+)(?:$|[\s_.-])/i);
  return m ? Number(m[1]) : null;
}

export function countPrompts(text: string, csv: boolean) {
  if (csv) return Math.max(0, text.split(/\r?\n/).filter((l) => l.trim()).length - (/^\s*"?prompt"?\s*[,\t]/i.test(text) ? 1 : 0));
  return text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#') && !l.trim().startsWith('//')).length;
}

export interface BridgeClient {
  id: string;
  label?: string;
  connected: boolean;
  version?: string;
  state: string;
  message?: string;
  working: boolean;
}
export interface BridgeSite {
  clients: BridgeClient[];
  connected: boolean;
  lastSeen: number;
  version?: string;
  state: string;
  message?: string;
  waiting: number;
  working: number;
}
export type BridgeStatus = Record<'flow' | 'meta' | 'muse', BridgeSite>;
export const BRIDGE_SITES = { flow: { name: 'Google Flow', provider: 'flow-web', url: 'https://labs.google/fx/tools/flow' }, meta: { name: 'Meta AI', provider: 'meta-web', url: 'https://www.meta.ai/' }, muse: { name: 'Muse', provider: 'muse-web', url: 'https://muse.ai/' } } as const;

/** Status of the Chrome extension tabs for Google Flow / Meta AI (refreshed every few seconds). */
export function useBridge(): BridgeStatus | null {
  const [s, setS] = useState<BridgeStatus | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () =>
      api
        .get<BridgeStatus>('/api/bridge/status')
        .then((v) => alive && setS(v))
        .catch(() => {});
    tick();
    const h = setInterval(tick, 4000);
    return () => {
      alive = false;
      clearInterval(h);
    };
  }, []);
  return s;
}

/** Accounts inside the desktop app (Settings › Tài khoản); undefined in a normal browser. */
export interface DesktopAccount {
  id: string;
  site: 'meta' | 'flow';
  name: string;
  open: boolean;
  /** Its id in the bridge status. */
  client: string;
}
interface DesktopApi {
  accounts: {
    list(): Promise<DesktopAccount[]>;
    add(site: 'meta' | 'flow', name: string): Promise<DesktopAccount[]>;
    open(id: string): Promise<DesktopAccount[]>;
    close(id: string): Promise<DesktopAccount[]>;
    rename(id: string, name: string): Promise<DesktopAccount[]>;
    remove(id: string): Promise<DesktopAccount[]>;
  };
}
export const desktop = (globalThis as { vsDesktop?: DesktopApi }).vsDesktop;
