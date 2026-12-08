import { ProviderError, type ProviderErrorKind } from '../types.ts';

const POLICY = /(safety|policy|blocked|prohibited|moderation|responsible ai|content_filter|violat|not allowed|raiMediaFiltered|filtered)/i;

/** Map any thrown thing (HTTP status, SDK error, network failure) to a ProviderError kind. */
export function classifyError(err: unknown, signal?: AbortSignal): ProviderError {
  if (err instanceof ProviderError) return err;
  if (signal?.aborted || (err as Error)?.name === 'AbortError') return new ProviderError('canceled', 'Đã hủy');
  const e = err as { status?: number; code?: number | string; message?: string; headers?: Headers };
  const status = typeof e?.status === 'number' ? e.status : typeof e?.code === 'number' ? e.code : undefined;
  const msg = (e?.message ?? String(err)).slice(0, 800);
  return new ProviderError(kindFor(status, msg), msg);
}

export function kindFor(status: number | undefined, msg: string): ProviderErrorKind {
  if (status === 429 || /RESOURCE_EXHAUSTED|rate.?limit|quota/i.test(msg)) return 'rate_limit';
  if (status === 401 || status === 403 || /API key not valid|PERMISSION_DENIED|unauthori[sz]ed|invalid api key/i.test(msg)) return 'auth';
  if (POLICY.test(msg)) return 'policy';
  // The SDK refuses some methods for AI Studio keys before sending anything ("only supported by … Vertex AI"); retrying cannot help.
  if (status === 400 || status === 404 || status === 422 || /INVALID_ARGUMENT|only supported by|not found for api version|Model is not found/i.test(msg)) return 'invalid';
  return 'transient';
}

/** fetch() wrapper that turns a non-2xx answer into a classified ProviderError. */
export async function httpJson<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try {
      const j = JSON.parse(text);
      msg = j?.error?.message ?? j?.message ?? text;
    } catch {
      /* plain text */
    }
    const retryAfter = Number(res.headers.get('retry-after'));
    throw new ProviderError(kindFor(res.status, msg), `HTTP ${res.status}: ${msg.slice(0, 500)}`, retryAfter > 0 ? retryAfter * 1000 : undefined);
  }
  return JSON.parse(text) as T;
}

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new ProviderError('canceled', 'Đã hủy'));
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new ProviderError('canceled', 'Đã hủy'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
