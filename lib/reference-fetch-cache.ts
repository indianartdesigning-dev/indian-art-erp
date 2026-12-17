type ReferenceEntry = {
  value: unknown;
  expiresAt: number;
};

const referenceCache = new Map<string, ReferenceEntry>();
const inflight = new Map<string, Promise<unknown>>();
const generations = new Map<string, number>();

export function cachedReferenceFetch<T>(key: string, url: string, ttlMs = 30_000): Promise<T> {
  const now = Date.now();
  const cached = referenceCache.get(key);
  if (cached && cached.expiresAt > now) return Promise.resolve(cached.value as T);

  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const generation = generations.get(key) ?? 0;
  const request = fetch(url, { cache: "no-cache" })
    .then(async (response) => {
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data
          && typeof data.error === "string"
          ? data.error
          : "Reference data could not be loaded.";
        throw new Error(message);
      }
      if ((generations.get(key) ?? 0) === generation) {
        referenceCache.set(key, { value: data, expiresAt: Date.now() + ttlMs });
      }
      return data as T;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, request);
  return request;
}

export function invalidateReferenceFetch(...keys: string[]): void {
  for (const key of keys) {
    referenceCache.delete(key);
    inflight.delete(key);
    generations.set(key, (generations.get(key) ?? 0) + 1);
  }
}

export function clearReferenceFetchCache(): void {
  referenceCache.clear();
  inflight.clear();
}
