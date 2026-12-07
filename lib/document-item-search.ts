const itemSearchKeys = ["productName", "title", "name", "heading", "productDescription", "description"] as const;

function stripHtml(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;|&#xA0;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function documentItemSearchText(items: unknown): string {
  if (!Array.isArray(items)) return "";
  const searchableValues: string[] = [];

  for (const rawItem of items) {
    if (typeof rawItem !== "object" || rawItem === null || Array.isArray(rawItem)) continue;
    const item = rawItem as Record<string, unknown>;
    for (const key of itemSearchKeys) {
      const value = item[key];
      if (typeof value !== "string" || value.length > 5000) continue;
      const cleaned = stripHtml(value);
      if (cleaned) searchableValues.push(cleaned.slice(0, 1500));
    }
  }

  return searchableValues.join(" ");
}
