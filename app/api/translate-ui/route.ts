import { NextResponse } from "next/server";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import {
  erpUiLanguages,
  normalizeErpUiPhrase,
  translateErpUiPhrase,
  type ErpUiLanguage,
} from "@/lib/erp-ui-translations";

const maximumBatchSize = 40;
const maximumTextLength = 240;
const maximumBatchCharacters = 8000;
const translationCache = new Map<string, string>();
const maximumCacheSize = 5000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mayContainRecordData(value: string) {
  return value.length > maximumTextLength
    || /(?:\b[A-Z]{2,6}[-/]\d{2,4}[-/]\d{2,8}\b|\b[A-Z]{1,6}\/\d{4}\/\d+\b)/i.test(value)
    || /\b\d{2}[A-Z]{5}\d{4}[A-Z]\d[A-Z\d]Z\d\b/i.test(value)
    || /\b\d{10,12}\b|\b\d{4}\s+\d{4}\s+\d{4}\b/.test(value)
    || /\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{2,4})\b/i.test(value)
    || /^\s*[\d.,/:-]+\s*$/.test(value)
    || /^\s*\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?\s*$/i.test(value)
    || /\b[6-9]\d{4}[-\s]\d{5}\b/.test(value)
    || /\b[\w.-]+\.(?:jpe?g|png|webp|pdf|docx?)\b/i.test(value)
    || /(?:₹|INR\s*|Rs\.?\s*)\s*[\d,]+(?:\.\d+)?/i.test(value)
    || /\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/i.test(value);
}

function fallbackTranslation(text: string, language: Exclude<ErpUiLanguage, "en">) {
  const leading = text.match(/^\s*/)?.[0] ?? "";
  const trailing = text.match(/\s*$/)?.[0] ?? "";
  const core = text.slice(leading.length, text.length - trailing.length);
  const suffixMatch = core.match(/(\s*[*:]+)$/);
  const suffix = suffixMatch?.[0] ?? "";
  const phrase = suffix ? core.slice(0, -suffix.length).trimEnd() : core;
  const translated = translateErpUiPhrase(phrase, language);
  return translated ? `${leading}${translated}${suffix}${trailing}` : text;
}

function extractGoogleTranslation(value: unknown) {
  if (!Array.isArray(value) || !Array.isArray(value[0])) return null;
  const translated = value[0]
    .filter((segment): segment is unknown[] => Array.isArray(segment))
    .map((segment) => typeof segment[0] === "string" ? segment[0] : "")
    .join("");
  return translated.trim() || null;
}

function preserveTrailingMarkers(source: string, translated: string) {
  const leading = source.match(/^\s*/)?.[0] ?? "";
  const trailing = source.match(/\s*$/)?.[0] ?? "";
  const core = source.slice(leading.length, source.length - trailing.length);
  const markerMatch = core.match(/(\s*[*:]+)$/);
  const marker = markerMatch?.[0] ?? "";
  return `${leading}${translated.trim()}${marker}${trailing}`;
}

function cacheTranslation(key: string, value: string) {
  if (translationCache.size >= maximumCacheSize) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey) translationCache.delete(oldestKey);
  }
  translationCache.set(key, value);
}

async function translateWithGoogle(text: string, language: Exclude<ErpUiLanguage, "en">) {
  const leading = text.match(/^\s*/)?.[0] ?? "";
  const trailing = text.match(/\s*$/)?.[0] ?? "";
  const core = text.slice(leading.length, text.length - trailing.length);
  const markerMatch = core.match(/(\s*[*:]+)$/);
  const marker = markerMatch?.[0] ?? "";
  const source = marker ? core.slice(0, -marker.length).trimEnd() : core;
  if (!source) return null;

  const url = new URL("https://translate.googleapis.com/translate_a/single");
  url.searchParams.set("client", "gtx");
  url.searchParams.set("sl", "en");
  url.searchParams.set("tl", language);
  url.searchParams.set("dt", "t");
  url.searchParams.set("q", source);

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const translated = extractGoogleTranslation(await response.json());
    if (!translated) return null;
    return preserveTrailingMarkers(text, translated);
  } catch {
    return null;
  }
}

async function translateConcurrent(texts: string[], language: Exclude<ErpUiLanguage, "en">) {
  const results = new Array<string | null>(texts.length).fill(null);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(8, texts.length) }, async () => {
    while (nextIndex < texts.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await translateWithGoogle(texts[index], language);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Translation requests must come from this ERP." }, { status: 403 });
  }
  if (!sessionFromRequest(request)) {
    return NextResponse.json({ error: "Sign in to translate the ERP interface." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON translation request is required." }, { status: 400 });
  }
  if (!isRecord(body) || typeof body.targetLang !== "string"
    || !erpUiLanguages.some((language) => language.code === body.targetLang && language.code !== "en")
    || !Array.isArray(body.texts) || body.texts.length === 0 || body.texts.length > maximumBatchSize
    || !body.texts.every((text) => typeof text === "string" && text.trim().length > 0
      && text.length <= maximumTextLength)
    || body.texts.reduce((total, text) => total + (typeof text === "string" ? text.length : 0), 0)
      > maximumBatchCharacters) {
    return NextResponse.json({ error: "The translation batch is invalid or too large." }, { status: 400 });
  }

  const targetLang = body.targetLang as Exclude<ErpUiLanguage, "en">;
  const texts = body.texts as string[];
  const translations = Object.create(null) as Record<string, string>;
  const uncachedTexts = new Map<string, { source: string; originals: Set<string> }>();

  for (const text of texts) {
    const cacheKey = `${targetLang}:${normalizeErpUiPhrase(text)}`;
    if (translationCache.has(cacheKey)) {
      translations[text] = translationCache.get(cacheKey)!;
    } else if (mayContainRecordData(text)) {
      translations[text] = fallbackTranslation(text, targetLang);
    } else {
      const pending = uncachedTexts.get(cacheKey);
      if (pending) pending.originals.add(text);
      else uncachedTexts.set(cacheKey, { source: text, originals: new Set([text]) });
    }
  }

  const entries = [...uncachedTexts.entries()];
  const translatedTexts = await translateConcurrent(
    entries.map(([, entry]) => entry.source),
    targetLang,
  );
  entries.forEach(([cacheKey, entry], index) => {
    const source = entry.source;
    const googleTranslation = translatedTexts[index];
    const translated = googleTranslation ?? fallbackTranslation(source, targetLang);
    for (const original of entry.originals) translations[original] = translated;
    if (googleTranslation !== null || translated !== source) cacheTranslation(cacheKey, translated);
  });

  return NextResponse.json(
    { translations },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
