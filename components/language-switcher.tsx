"use client";

import { useEffect, useRef, useState } from "react";
import { erpUiLanguages } from "@/lib/erp-ui-translations";
import { useErpUiLanguage } from "@/components/erp-ui-translator";

export default function LanguageSwitcher() {
  const { language, setLanguage } = useErpUiLanguage();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selectedLanguage = erpUiLanguages.find((entry) => entry.code === language) ?? erpUiLanguages[0];

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} data-no-translate className="relative z-[220] shrink-0">
      <button
        type="button"
        aria-label={`Language: ${selectedLanguage.label}. Change language`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 sm:min-w-[76px] sm:px-3"
      >
        <span aria-hidden="true">🌐</span>
        <span className="hidden sm:inline">{selectedLanguage.shortLabel}</span>
        <span aria-hidden="true" className="hidden text-[10px] sm:inline">▾</span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Choose interface language"
          className="absolute right-0 top-[calc(100%+0.5rem)] z-[230] max-h-[min(70vh,28rem)] w-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          {erpUiLanguages.map((entry) => (
            <button
              key={entry.code}
              type="button"
              role="menuitemradio"
              aria-checked={entry.code === language}
              onClick={() => {
                setLanguage(entry.code);
                setOpen(false);
              }}
              className={`flex min-h-[42px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                entry.code === language ? "bg-indigo-50 font-semibold text-indigo-800" : "text-slate-700"
              }`}
            >
              <span>{entry.label}</span>
              {entry.code === language && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
