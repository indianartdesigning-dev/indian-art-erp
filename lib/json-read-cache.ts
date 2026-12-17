type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

const cache = new Map<string, CacheEntry<unknown>>();

export function getJsonReadCache<T>(key: string, ttlMs: number, read: () => T): T {
  const now = Date.now();
  const existing = cache.get(key) as CacheEntry<T> | undefined;
  if (existing && existing.expiresAt > now) return existing.value;
  const value = read();
  cache.set(key, { value, expiresAt: now + ttlMs });
  return value;
}

export function invalidateJsonReadCache(...keys: string[]): void {
  for (const key of keys) {
    cache.delete(key);
  }
}
