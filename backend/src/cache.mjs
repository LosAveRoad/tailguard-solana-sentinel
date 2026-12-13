/**
 * In-memory TTL cache with stale-on-error fallback, in-flight request deduplication,
 * and serialized rate-limit pacing to prevent 429 bursts on public endpoints.
 */

export class TtlCache {
  constructor({ maxEntries = 500 } = {}) {
    this.maxEntries = maxEntries;
    this.store = new Map();
    this.inFlight = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() <= entry.expiresAt) {
      return { value: entry.value, stale: false, cachedAt: entry.cachedAt };
    }
    return null;
  }

  getStale(key, maxStaleMs = 15 * 60 * 1000) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() - entry.cachedAt <= maxStaleMs) {
      return { value: entry.value, stale: true, cachedAt: entry.cachedAt };
    }
    return null;
  }

  set(key, value, ttlMs) {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    const now = Date.now();
    this.store.set(key, {
      value,
      cachedAt: now,
      expiresAt: now + ttlMs,
    });
  }

  async getOrFetch(key, ttlMs, fetcher, { maxStaleMs = 15 * 60 * 1000, forceRefresh = false } = {}) {
    if (!forceRefresh) {
      const fresh = this.get(key);
      if (fresh) {
        return { ...fresh.value, _cache: { hit: true, stale: false, cachedAtUtc: new Date(fresh.cachedAt).toISOString() } };
      }
    }

    if (this.inFlight.has(key)) {
      return this.inFlight.get(key);
    }

    const promise = (async () => {
      try {
        const result = await fetcher();
        this.set(key, result, ttlMs);
        return { ...result, _cache: { hit: false, stale: false, cachedAtUtc: new Date().toISOString() } };
      } catch (err) {
        const stale = this.getStale(key, maxStaleMs);
        if (stale) {
          return {
            ...stale.value,
            _cache: {
              hit: true,
              stale: true,
              staleReason: err?.message || 'upstream_error',
              cachedAtUtc: new Date(stale.cachedAt).toISOString(),
            },
          };
        }
        throw err;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }

  clear() {
    this.store.clear();
    this.inFlight.clear();
  }
}

export class RequestPacer {
  constructor({ minIntervalMs = 1000 } = {}) {
    this.minIntervalMs = minIntervalMs;
    this.lastRunAt = 0;
    this.queue = Promise.resolve();
  }

  schedule(fn) {
    const run = async () => {
      const now = Date.now();
      const waitMs = Math.max(0, this.lastRunAt + this.minIntervalMs - now);
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      this.lastRunAt = Date.now();
      return fn();
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }
}

export async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
