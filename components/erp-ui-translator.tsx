"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  erpUiLanguages,
  getErpUiTranslationCache,
  normalizeErpUiPhrase,
  type ErpUiLanguage,
} from "@/lib/erp-ui-translations";

const languageStorageKey = "erp-ui-language";
const translationCachePrefix = "erp-ui-trans-cache-";
const protectedContentSelector = [
  "[data-no-translate]",
  ".notranslate",
  "[data-document-preview]",
  "[data-document-density-root]",
  "[data-doc-density-root]",
  "[data-print-document]",
  ".a4-preview",
  ".document-preview",
  "input",
  "textarea",
  "select",
  "option",
  "[role='option']",
  "script",
  "style",
  "code",
  "pre",
  "svg",
  "[contenteditable='true']",
].join(",");
const translatableRecordStatuses = new Set([
  "draft",
  "sent",
  "accepted",
  "paid",
  "unpaid",
  "partially paid",
  "overdue",
  "cancelled",
]);
let sessionLanguageOverride: ErpUiLanguage | null = null;

type TranslationContextValue = {
  language: ErpUiLanguage;
  setLanguage: (language: ErpUiLanguage) => void;
};

type TranslationRecord = {
  original: string;
  displayed: string;
  language: ErpUiLanguage;
};

const TranslationContext = createContext<TranslationContextValue | null>(null);

function isErpUiLanguage(value: string | null): value is ErpUiLanguage {
  return erpUiLanguages.some((language) => language.code === value);
}

function readSavedLanguage() {
  try {
    const savedLanguage = window.localStorage.getItem(languageStorageKey);
    return isErpUiLanguage(savedLanguage) ? savedLanguage : null;
  } catch {
    return null;
  }
}

function subscribeToLanguageChanges(callback: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== languageStorageKey && event.key !== null) return;
    sessionLanguageOverride = null;
    callback();
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener("erp-ui-language-change", callback);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener("erp-ui-language-change", callback);
  };
}

function getLanguageSnapshot(): ErpUiLanguage {
  return sessionLanguageOverride ?? readSavedLanguage() ?? "en";
}

function getServerLanguageSnapshot(): ErpUiLanguage {
  return "en";
}

function isLikelyRecordValue(value: string) {
  return value.length > 240
    || /(?:\b[A-Z]{2,6}[-/]\d{2,4}[-/]\d{2,8}\b|\b[A-Z]{1,6}\/\d{4}\/\d+\b)/i.test(value)
    || /\b\d{2}[A-Z]{5}\d{4}[A-Z]\d[A-Z\d]Z\d\b/i.test(value)
    || /\b\d{10,12}\b/.test(value)
    || /\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2}(?:T\d{1,2}:\d{2}(?::\d{2})?Z?)?|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{2,4})\b/i.test(value)
    || /^\s*[\d.,/:-]+\s*$/.test(value)
    || /^\s*\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?\s*$/i.test(value)
    || /\b\d{4}\s+\d{4}\s+\d{4}\b/.test(value)
    || /\b[6-9]\d{4}[-\s]\d{5}\b/.test(value)
    || /\b[\w.-]+\.(?:jpe?g|png|webp|pdf|docx?)\b/i.test(value)
    || /(?:₹|INR\s*|Rs\.?\s*)\s*[\d,]+(?:\.\d+)?/i.test(value)
    || /\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/i.test(value);
}

function isUiTextNode(node: Text, value: string) {
  const element = node.parentElement;
  if (!element || !value.trim() || isLikelyRecordValue(value)) return false;
  if (element.closest(protectedContentSelector)) return false;

  const tableCell = element.closest("td");
  if (tableCell && !element.closest("button")) return false;

  return Boolean(element.closest(
    "label,button,a,th,h1,h2,h3,h4,h5,h6,legend,summary,p,small,figcaption," +
      "span,[role='tab'],[role='button'],[role='status']",
  ));
}

function isProtectedTextNode(node: Text, value: string) {
  if (!isUiTextNode(node, value)) return true;
  const element = node.parentElement;
  if (!element) return true;
  const tableCell = element.closest("td");
  if (!tableCell) return false;
  const normalizedValue = normalizeErpUiPhrase(value);
  const statusBadge = element.closest("span");
  const isStatusBadge = statusBadge
    && statusBadge.className.toString().split(/\s+/).includes("rounded-full")
    && translatableRecordStatuses.has(normalizedValue);
  return !element.closest("button") && !isStatusBadge;
}

function readTranslationCache(language: ErpUiLanguage) {
  try {
    const stored = window.localStorage.getItem(`${translationCachePrefix}${language}`);
    if (!stored) return {};
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};

    return Object.fromEntries(
      Object.entries(parsed).filter(([key, value]) => (
        key.length <= 240 && !isLikelyRecordValue(key)
        && typeof value === "string" && value.length <= 400
      )),
    ) as Record<string, string>;
  } catch (error) {
    console.warn("Could not read the ERP UI translation cache:", error);
    return {};
  }
}

function persistTranslationCache(language: ErpUiLanguage, dictionary: Record<string, string>) {
  try {
    const entries = Object.entries(dictionary).slice(-2000);
    window.localStorage.setItem(
      `${translationCachePrefix}${language}`,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch (error) {
    console.warn("Could not persist the ERP UI translation cache:", error);
  }
}

function translatedValue(value: string, dictionary: Record<string, string>) {
  const leadingWhitespace = value.match(/^\s*/)?.[0] ?? "";
  const trailingWhitespace = value.match(/\s*$/)?.[0] ?? "";
  let phrase = value.slice(leadingWhitespace.length, value.length - trailingWhitespace.length);
  let prefix = "";
  let suffix = "";

  const prefixMatch = phrase.match(/^\+\s*/);
  if (prefixMatch) {
    prefix = prefixMatch[0];
    phrase = phrase.slice(prefix.length);
  }
  const suffixMatch = phrase.match(/(?:\s*[*:!?]+|\.{1,3}|…)$/);
  if (suffixMatch) {
    suffix = suffixMatch[0];
    phrase = phrase.slice(0, -suffix.length).trimEnd();
  }

  const direct = dictionary[normalizeErpUiPhrase(phrase)];
  if (direct) return `${leadingWhitespace}${prefix}${direct}${suffix}${trailingWhitespace}`;

  const countSuffix = phrase.match(/^(.*?)\s*(\(\s*[\d,]+\s*\))$/);
  if (!countSuffix) return null;
  const translatedLabel = dictionary[normalizeErpUiPhrase(countSuffix[1])];
  return translatedLabel
    ? `${leadingWhitespace}${prefix}${translatedLabel} ${countSuffix[2]}${suffix}${trailingWhitespace}`
    : null;
}

function preserveSourceWhitespace(source: string, translated: string) {
  const leadingWhitespace = source.match(/^\s*/)?.[0] ?? "";
  const trailingWhitespace = source.match(/\s*$/)?.[0] ?? "";
  return `${leadingWhitespace}${translated.trim()}${trailingWhitespace}`;
}

export function useErpUiLanguage() {
  const context = useContext(TranslationContext);
  if (!context) throw new Error("useErpUiLanguage must be used inside ErpUiTranslator.");
  return context;
}

export default function ErpUiTranslator({ children }: { children: ReactNode }) {
  const language = useSyncExternalStore(
    subscribeToLanguageChanges,
    getLanguageSnapshot,
    getServerLanguageSnapshot,
  );
  const textRecordsRef = useRef(new WeakMap<Text, TranslationRecord>());

  const setLanguage = useCallback((nextLanguage: ErpUiLanguage) => {
    sessionLanguageOverride = nextLanguage;
    try {
      window.localStorage.setItem(languageStorageKey, nextLanguage);
    } catch (error) {
      console.warn("Could not persist the ERP language preference in this browser:", error);
    }
    window.dispatchEvent(new Event("erp-ui-language-change"));
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;

    const dictionary = language === "en"
      ? {}
      : {
          ...readTranslationCache(language),
          ...getErpUiTranslationCache(language),
        };
    const pendingNodes = new Map<Text, string>();
    const mutationRoots = new Set<Node>();
    const controllers = new Set<AbortController>();
    let mutationTimer: number | undefined;
    let translationTimer: number | undefined;
    let flushingTranslations = false;
    let disposed = false;

    const translateTextNode = (node: Text) => {
      const records = textRecordsRef.current;
      const record = records.get(node);
      const currentValue = node.data;
      const originalValue = record && currentValue === record.displayed
        ? record.original
        : currentValue;

      if (language === "en") {
        if (record && currentValue === record.displayed) node.data = record.original;
        pendingNodes.delete(node);
        records.delete(node);
        return;
      }

      if (isProtectedTextNode(node, originalValue)) {
        if (record && currentValue === record.displayed) node.data = record.original;
        pendingNodes.delete(node);
        records.delete(node);
        return;
      }

      if (record && record.language === language && currentValue === record.displayed) return;

      const nextValue = translatedValue(originalValue, dictionary);
      if (nextValue && nextValue !== originalValue) {
        records.set(node, { original: originalValue, displayed: nextValue, language });
        if (node.data !== nextValue) node.data = nextValue;
        return;
      }

      records.delete(node);
      pendingNodes.set(node, originalValue);
      scheduleTranslationFlush();
    };

    const scanNode = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) {
        translateTextNode(root as Text);
        return;
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        translateTextNode(node as Text);
        node = walker.nextNode();
      }
    };

    const fetchTranslationBatch = async (texts: string[]) => {
      const controller = new AbortController();
      controllers.add(controller);
      try {
        const response = await fetch("/api/translate-ui", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetLang: language, texts }),
          signal: controller.signal,
        });
        if (!response.ok) return null;
        const result: unknown = await response.json();
        if (!result || typeof result !== "object" || !("translations" in result)
          || !result.translations || typeof result.translations !== "object"
          || Array.isArray(result.translations)) {
          return null;
        }
        const translationMap = result.translations as Record<string, unknown>;
        if (!texts.every((text) => typeof translationMap[text] === "string")) return null;
        return Object.fromEntries(texts.map((text) => [text, translationMap[text] as string]));
      } catch {
        return null;
      } finally {
        controllers.delete(controller);
      }
    };

    const flushTranslations = async () => {
      if (disposed || flushingTranslations || !pendingNodes.size) return;
      flushingTranslations = true;
      const nodesByText = new Map<string, Text[]>();
      for (const [node, original] of pendingNodes) {
        if (!node.isConnected || node.data !== original || isProtectedTextNode(node, original)) continue;
        const nodes = nodesByText.get(original) ?? [];
        nodes.push(node);
        nodesByText.set(original, nodes);
      }
      pendingNodes.clear();

      const entries = [...nodesByText.entries()];
      const batches: Array<Array<[string, Text[]]>> = [];
      let batch: Array<[string, Text[]]> = [];
      let batchCharacters = 0;
      for (const entry of entries) {
        if (batch.length >= 40 || batchCharacters + entry[0].length > 7500) {
          batches.push(batch);
          batch = [];
          batchCharacters = 0;
        }
        batch.push(entry);
        batchCharacters += entry[0].length;
      }
      if (batch.length) batches.push(batch);
      let nextBatch = 0;
      const workers = Array.from({ length: Math.min(3, batches.length) }, async () => {
        while (!disposed && nextBatch < batches.length) {
          const batch = batches[nextBatch];
          nextBatch += 1;
          const sources = batch.map(([source]) => source);
          const translations = await fetchTranslationBatch(sources);
          if (!translations || disposed) continue;

          for (let index = 0; index < batch.length; index += 1) {
            const [source, nodes] = batch[index];
            const translated = translations[source];
            if (!translated.trim() || translated === source) continue;
            const translatedCore = translated.trim();
            dictionary[normalizeErpUiPhrase(source)] = translatedCore;
            const displayed = preserveSourceWhitespace(source, translatedCore);
            for (const node of nodes) {
              if (!node.isConnected || node.data !== source || isProtectedTextNode(node, source)) continue;
              textRecordsRef.current.set(node, {
                original: source,
                displayed,
                language,
              });
              node.data = displayed;
            }
          }
          persistTranslationCache(language, dictionary);
        }
      });

      await Promise.all(workers);
      flushingTranslations = false;
      if (pendingNodes.size) scheduleTranslationFlush();
    };

    function scheduleTranslationFlush() {
      if (translationTimer !== undefined || disposed) return;
      translationTimer = window.setTimeout(() => {
        translationTimer = undefined;
        void flushTranslations();
      }, 120);
    }

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "characterData" || mutation.type === "attributes") {
          mutationRoots.add(mutation.target);
        }
        for (const addedNode of mutation.addedNodes) mutationRoots.add(addedNode);
      }
      if (mutationTimer !== undefined) window.clearTimeout(mutationTimer);
      mutationTimer = window.setTimeout(() => {
        mutationTimer = undefined;
        for (const root of mutationRoots) scanNode(root);
        mutationRoots.clear();
      }, 120);
    });

    scanNode(document.body);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-no-translate", "data-document-preview", "data-doc-density-root"],
    });

    return () => {
      disposed = true;
      observer.disconnect();
      if (mutationTimer !== undefined) window.clearTimeout(mutationTimer);
      if (translationTimer !== undefined) window.clearTimeout(translationTimer);
      for (const controller of controllers) controller.abort();
      pendingNodes.clear();
      mutationRoots.clear();
    };
  }, [language]);

  const value = useMemo(() => ({ language, setLanguage }), [language, setLanguage]);
  return <TranslationContext.Provider value={value}>{children}</TranslationContext.Provider>;
}
