export type ClientFilterOption = {
  key: string;
  name: string;
  count: number;
};

export function normalizeClientFilterName(name: string) {
  return name.trim().replace(/\s+/g, " ").normalize("NFKC");
}

export function clientFilterKey(name: string) {
  const normalizedName = normalizeClientFilterName(name);
  return normalizedName ? `client:${normalizedName.toLocaleLowerCase()}` : "";
}

export function buildClientFilterOptions(names: string[]): ClientFilterOption[] {
  const options = new Map<string, ClientFilterOption>();
  for (const rawName of names) {
    const name = normalizeClientFilterName(rawName);
    const key = clientFilterKey(name);
    if (!key) continue;

    const existing = options.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      options.set(key, { key, name, count: 1 });
    }
  }

  return [...options.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
  );
}
