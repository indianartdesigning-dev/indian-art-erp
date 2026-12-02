type GeminiPart = {
  text?: unknown;
  thought?: boolean;
};

type GeminiResponse = {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
};

export const supportedGeminiModels = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
] as const;

function normalizeModelId(value: string) {
  return value.trim().replace(/^models\//i, "");
}

export function orderedGeminiModels(
  primaryModel: string,
  fallbackModel: string | undefined,
) {
  const requested = [primaryModel, fallbackModel, ...supportedGeminiModels]
    .filter((model): model is string => typeof model === "string" && Boolean(model.trim()))
    .map(normalizeModelId);
  const unique = new Map<string, string>();
  for (const model of requested) {
    const key = model.toLowerCase();
    if (!unique.has(key)) unique.set(key, model);
  }
  return [...unique.values()];
}

export function extractGeminiText(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const response = value as GeminiResponse;
  for (const candidate of response.candidates ?? []) {
    const text = (candidate.content?.parts ?? [])
      .filter((part) => typeof part.text === "string" && part.thought !== true)
      .map((part) => part.text as string)
      .join("")
      .trim();
    if (text) return text;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function extractJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === "\"") inString = false;
      continue;
    }
    if (character === "\"") inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return null;
}

function parseJsonCandidate(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function parseGeminiResponse(text: string): Record<string, unknown> {
  const clean = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const jsonObject = extractJsonObject(clean);
  const parsed = parseJsonCandidate(clean) ?? (jsonObject ? parseJsonCandidate(jsonObject) : null);

  if (isRecord(parsed) && parsed.kind === "proposal") {
    if (isRecord(parsed.proposal)) return { ...parsed.proposal, kind: "proposal" };
    if (isRecord(parsed.action)) return { ...parsed.action, kind: "proposal" };
    return parsed;
  }
  if (typeof parsed === "string") {
    return { kind: "answer", answer: parsed, sources: [] };
  }
  if (isRecord(parsed)) {
    const answer = typeof parsed.answer === "string"
      ? parsed.answer
      : typeof parsed.text === "string"
        ? parsed.text
        : "JARVIS response ko samajh nahi saka. Kripya request dobara bhejein.";
    const sources = Array.isArray(parsed.sources)
      ? parsed.sources.filter((source): source is string => typeof source === "string")
      : [];
    return { kind: "answer", answer, sources };
  }
  if (clean) return { kind: "answer", answer: clean, sources: [] };
  throw new Error("Gemini returned an empty response.");
}
