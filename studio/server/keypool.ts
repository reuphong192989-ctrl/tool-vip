/**
 * Credential pool for one provider.
 * - picks the least busy healthy credential (spreads load instead of hammering the first one)
 * - a credential that hits a rate limit cools down with exponential backoff, the others keep working
 * - a credential rejected as unauthorized is parked until the settings change
 */
interface CredState {
  value: string;
  active: number;
  cooldownUntil: number;
  strikes: number;
  disabled: boolean;
  lastError?: string;
  used: number;
}

export interface CredentialStatus {
  hint: string;
  active: number;
  coolingDownMs: number;
  disabled: boolean;
  lastError?: string;
  used: number;
}

const ANON = '__none__';

export class KeyPool {
  private creds: CredState[] = [];

  constructor(credentials: string[], private perCredential: number, private needsCredential = true) {
    this.update(credentials, perCredential);
  }

  /** Keeps counters of credentials that survive an edit. */
  update(credentials: string[], perCredential: number) {
    this.perCredential = Math.max(1, perCredential);
    const list = this.needsCredential ? credentials.map((c) => c.trim()).filter(Boolean) : [ANON];
    const old = new Map(this.creds.map((c) => [c.value, c]));
    this.creds = [...new Set(list)].map(
      (value) => old.get(value) ?? { value, active: 0, cooldownUntil: 0, strikes: 0, disabled: false, used: 0 },
    );
    for (const c of this.creds) c.disabled = false;
  }

  /** Changes how many jobs may use one credential at once, keeping everything else. */
  setPerCredential(n: number) {
    this.perCredential = Math.max(1, n);
  }

  get size() {
    return this.creds.length;
  }

  /** Earliest time a credential frees up from cooldown (for scheduling), or 0 if one is usable now. */
  nextAvailableAt(now = Date.now()): number {
    const usable = this.creds.filter((c) => !c.disabled);
    if (usable.some((c) => c.cooldownUntil <= now && c.active < this.perCredential)) return 0;
    const cooling = usable.filter((c) => c.cooldownUntil > now).map((c) => c.cooldownUntil);
    return cooling.length ? Math.min(...cooling) : Infinity;
  }

  acquire(now = Date.now()): string | null {
    let best: CredState | null = null;
    for (const c of this.creds) {
      if (c.disabled || c.cooldownUntil > now || c.active >= this.perCredential) continue;
      if (!best || c.active < best.active || (c.active === best.active && c.used < best.used)) best = c;
    }
    if (!best) return null;
    best.active++;
    best.used++;
    return best.value === ANON ? '' : best.value;
  }

  private find(value: string) {
    return this.creds.find((c) => c.value === (value === '' ? ANON : value));
  }

  release(value: string, outcome: 'ok' | 'rate_limit' | 'auth' | 'other', info?: { retryAfterMs?: number; error?: string }) {
    const c = this.find(value);
    if (!c) return;
    c.active = Math.max(0, c.active - 1);
    if (outcome === 'ok') {
      c.strikes = 0;
      return;
    }
    c.lastError = info?.error;
    if (outcome === 'rate_limit') {
      c.strikes++;
      const backoff = Math.min(15 * 60_000, 20_000 * 2 ** (c.strikes - 1));
      // Trust the server's Retry-After when it gives one; otherwise back off exponentially.
      c.cooldownUntil = Date.now() + (info?.retryAfterMs ?? backoff);
    } else if (outcome === 'auth') {
      c.disabled = true;
    }
  }

  status(now = Date.now()): CredentialStatus[] {
    return this.creds.map((c) => ({
      hint: c.value === ANON ? '(không cần key)' : maskCredential(c.value),
      active: c.active,
      coolingDownMs: Math.max(0, c.cooldownUntil - now),
      disabled: c.disabled,
      lastError: c.lastError,
      used: c.used,
    }));
  }
}

export function maskCredential(v: string) {
  if (v.length <= 8) return '•'.repeat(v.length);
  return `${v.slice(0, 4)}…${v.slice(-4)}`;
}
