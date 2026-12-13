// Small tools for keeping one misbehaving client (or script) from hogging a
// server that's open to the internet.

/**
 * A token bucket: allows `burst` actions at once, refilling at `perSecond`.
 * Short flurries (tapping fast in the quickdraw) are fine; a steady flood
 * runs the bucket dry.
 */
export class TokenBucket {
  private readonly perSecond: number;
  private readonly burst: number;
  private readonly now: () => number;
  private tokens: number;
  private last: number;

  constructor(perSecond: number, burst: number, now: () => number = Date.now) {
    this.perSecond = perSecond;
    this.burst = burst;
    this.now = now;
    this.tokens = burst;
    this.last = now();
  }

  /** Spend one token. False when the bucket is empty. */
  take(): boolean {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.last) / 1000) * this.perSecond);
    this.last = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/**
 * Counts failures per key (an IP address) over a sliding window, e.g. wrong
 * room codes. Once a key reaches the limit it's blocked until its oldest
 * failures are older than the window.
 */
export class FailureCounter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }

  record(key: string): void {
    const list = this.recent(key);
    list.push(this.now());
    this.hits.set(key, list);
  }

  blocked(key: string): boolean {
    return this.recent(key).length >= this.limit;
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key); // forget quiet keys so the map can't grow forever
    return list;
  }
}

/**
 * The client's address. Behind a reverse proxy (Tailscale Funnel, Caddy,
 * nginx) every connection seems to come from the proxy, and the real
 * address is in X-Forwarded-For. A client can put anything in that header
 * itself, so only the last entry, the one our own proxy added, is trusted.
 * Only use it when there really is a proxy in front (TRUST_PROXY=1).
 */
export function clientAddress(socketAddress: string | undefined, forwardedFor: string | string[] | undefined, trustProxy: boolean): string {
  if (trustProxy && forwardedFor) {
    const header = Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor;
    const last = header.split(',').at(-1)?.trim();
    if (last) return last;
  }
  return socketAddress ?? 'unknown';
}
