import { config } from '../config.js';

interface Entry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Process-local TTL cache. Deliberately boring — swap for Redis or SQLite when
 * we run more than one instance. Resolving a post costs one or more outbound
 * requests to a platform that rate-limits us, so caching is not optional.
 */
export class TtlCache<T> {
  private store = new Map<string, Entry<T>>();

  constructor(
    private ttlMs: number = config.cacheTtlMs,
    private maxEntries = 5000,
  ) {}

  get(key: string): T | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh LRU position.
    this.store.delete(key);
    this.store.set(key, hit);
    return hit.value;
  }

  set(key: string, value: T, ttlMs = this.ttlMs): void {
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next();
      if (!oldest.done) this.store.delete(oldest.value);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  /** Resolve through the cache, collapsing nothing — callers dedupe via inflight. */
  async wrap(key: string, fn: () => Promise<T>, ttlMs = this.ttlMs): Promise<T> {
    const hit = this.get(key);
    if (hit !== undefined) return hit;
    const value = await fn();
    this.set(key, value, ttlMs);
    return value;
  }

  get size(): number {
    return this.store.size;
  }
}
