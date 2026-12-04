"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { GlobalSearchItem, GlobalSearchResults } from "@/lib/global-search";

const emptyResults: GlobalSearchResults = { pages: [], records: [] };

function isSearchItem(value: unknown): value is GlobalSearchItem {
  return typeof value === "object" && value !== null
    && "id" in value && typeof value.id === "string"
    && "title" in value && typeof value.title === "string"
    && "subtitle" in value && typeof value.subtitle === "string"
    && "href" in value && typeof value.href === "string";
}

function searchError(value: unknown, fallback: string): string {
  return typeof value === "object" && value !== null && "error" in value && typeof value.error === "string"
    ? value.error
    : fallback;
}

export default function GlobalErpSearch() {
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);
  const topInputRef = useRef<HTMLInputElement>(null);
  const modalInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalSearchResults>(emptyResults);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [inlineOpen, setInlineOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const readyToSearch = query.trim().length >= 2;
  const visibleResults = readyToSearch ? results : emptyResults;
  const visibleError = readyToSearch ? error : "";
  const visibleLoading = readyToSearch && loading;
  const allResults = useMemo(() => [...visibleResults.pages, ...visibleResults.records], [visibleResults]);

  const updateQuery = (value: string) => {
    setQuery(value);
    setResults(emptyResults);
    setError("");
    setLoading(false);
    setActiveIndex(0);
  };

  useEffect(() => {
    const searchTerm = query.trim();
    if (searchTerm.length < 2) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        setLoading(true);
        setError("");
        try {
          const response = await fetch(`/api/global-search?q=${encodeURIComponent(searchTerm)}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          const data: unknown = await response.json();
          if (!response.ok) throw new Error(searchError(data, "Search could not be completed."));
          if (typeof data !== "object" || data === null || !("pages" in data) || !Array.isArray(data.pages)
            || !("records" in data) || !Array.isArray(data.records)
            || !data.pages.every(isSearchItem) || !data.records.every(isSearchItem)) {
            throw new Error("Search returned an invalid result.");
          }
          setResults({ pages: data.pages, records: data.records });
          setActiveIndex(0);
        } catch (searchFailure) {
          if (controller.signal.aborted) return;
          setError(searchFailure instanceof Error ? searchFailure.message : "Search could not be completed.");
          setResults(emptyResults);
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      })();
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === "k") {
        event.preventDefault();
        setInlineOpen(false);
        setModalOpen(true);
      } else if (event.key === "Escape" && modalOpen) {
        event.preventDefault();
        setModalOpen(false);
        window.setTimeout(() => topInputRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [modalOpen]);

  useEffect(() => {
    if (modalOpen) window.requestAnimationFrame(() => modalInputRef.current?.focus());
  }, [modalOpen]);

  useEffect(() => {
    if (!inlineOpen || modalOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setInlineOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [inlineOpen, modalOpen]);

  const selectResult = (item: GlobalSearchItem) => {
    setInlineOpen(false);
    setModalOpen(false);
    router.push(item.href);
  };

  const handleResultKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && allResults.length) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % allResults.length);
    } else if (event.key === "ArrowUp" && allResults.length) {
      event.preventDefault();
      setActiveIndex((index) => (index + allResults.length - 1) % allResults.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (allResults.length) selectResult(allResults[activeIndex] ?? allResults[0]);
    } else if (event.key === "Escape") {
      if (modalOpen) setModalOpen(false);
      else setInlineOpen(false);
    }
  };

  const renderResults = (modal: boolean) => {
    const panelClass = modal
      ? "max-h-[58vh] overflow-y-auto"
      : "absolute left-0 right-0 top-full z-[120] mt-2 max-h-[min(70vh,28rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 text-slate-800 shadow-2xl";
    const group = (title: string, items: GlobalSearchItem[], offset: number) => items.length > 0 && (
      <section key={title} aria-label={title}>
        <h3 className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</h3>
        {items.map((item, index) => {
          const itemIndex = offset + index;
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={activeIndex === itemIndex}
              onMouseEnter={() => setActiveIndex(itemIndex)}
              onClick={() => selectResult(item)}
              className={`flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2.5 text-left ${activeIndex === itemIndex ? "bg-indigo-50 text-indigo-950" : "hover:bg-slate-50"}`}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{item.title}</span>
                <span className="mt-0.5 block truncate text-xs text-slate-500">{item.subtitle}</span>
              </span>
              <span aria-hidden="true" className="shrink-0 text-xs text-slate-400">↵</span>
            </button>
          );
        })}
      </section>
    );

    return (
      <div id={modal ? "global-search-modal-results" : "global-search-inline-listbox"} className={panelClass} role="listbox" aria-label="Global search results">
        {visibleLoading && <p className="px-3 py-4 text-sm text-slate-500">Searching live records…</p>}
        {!visibleLoading && visibleError && <p role="alert" className="px-3 py-4 text-sm text-red-700">{visibleError}</p>}
        {!visibleLoading && !visibleError && !allResults.length && (
          <p className="px-3 py-4 text-sm text-slate-500">
            {!readyToSearch ? "Enter at least 2 characters to search." : "No matching pages or records found."}
          </p>
        )}
        {!visibleLoading && !visibleError && (
          <>
            {group("Pages & Modules", visibleResults.pages, 0)}
            {group("Records", visibleResults.records, visibleResults.pages.length)}
          </>
        )}
      </div>
    );
  };

  return (
    <div ref={rootRef} className="relative z-20 min-w-0 flex-1">
      <label htmlFor="global-erp-search" className="sr-only">Find Anywhere</label>
      <button
        type="button"
        onClick={() => { setInlineOpen(false); setModalOpen(true); }}
        aria-label="Find"
        aria-haspopup="dialog"
        className="relative z-20 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:hidden"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        </svg>
      </button>
      <div className="hidden items-center rounded-lg border border-slate-300 bg-white px-3 shadow-sm focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-100 sm:flex">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        </svg>
        <input
          ref={topInputRef}
          id="global-erp-search"
          type="search"
          value={query}
          onChange={(event) => updateQuery(event.target.value)}
          onFocus={() => setInlineOpen(true)}
          onKeyDown={handleResultKeyDown}
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-label="Find Anywhere"
          aria-expanded={inlineOpen && !modalOpen}
          aria-controls="global-search-inline-listbox"
          placeholder="Search modules, clients, invoices, quotations, products... (Ctrl+K / Cmd+K)"
          className="min-w-0 flex-1 bg-transparent px-2 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400"
        />
        <kbd className="hidden shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 sm:inline">Ctrl / ⌘ K</kbd>
      </div>
      {inlineOpen && !modalOpen && (
        <div id="global-search-inline-results">{renderResults(false)}</div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-[210] flex items-start justify-center overflow-y-auto bg-slate-950/60 px-3 py-[12vh] backdrop-blur-sm sm:px-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setModalOpen(false);
          }}
        >
          <section role="dialog" aria-modal="true" aria-label="Find Anywhere" className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center gap-3 border-b border-slate-200 px-4">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-4-4" />
              </svg>
              <input
                ref={modalInputRef}
                type="search"
                value={query}
                onChange={(event) => updateQuery(event.target.value)}
                onKeyDown={handleResultKeyDown}
                role="combobox"
                aria-autocomplete="list"
                aria-haspopup="listbox"
                aria-expanded={modalOpen}
                aria-controls="global-search-modal-results"
                aria-label="Search all ERP pages and records"
                placeholder="Find anywhere…"
                className="min-w-0 flex-1 py-4 text-base text-slate-900 outline-none placeholder:text-slate-400"
              />
              <button type="button" onClick={() => setModalOpen(false)} className="rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-50">Esc</button>
            </div>
            {renderResults(true)}
            <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
              <span>↑↓ navigate</span><span>Enter open</span><span>Esc close</span>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
