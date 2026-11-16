"use client";

import { useState, type ChangeEvent } from "react";
import type { DocumentLetterheadSettings } from "@/lib/company-types";

const numberClass = "w-20 rounded-md border border-slate-300 px-2 py-1.5 text-sm tabular-nums";

export default function DocumentLetterheadTemplateControls({
  settings,
  onChange,
}: {
  settings: DocumentLetterheadSettings;
  onChange: (settings: DocumentLetterheadSettings) => void;
}) {
  const [error, setError] = useState("");

  const uploadLetterhead = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type)) {
      setError("Choose a PNG or JPEG letterhead image.");
      event.target.value = "";
      return;
    }
    if (file.size > 2_800_000) {
      setError("Letterhead image must be smaller than 2.8 MB.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        setError("Letterhead image could not be read.");
        return;
      }
      onChange({
        ...settings,
        letterheadImage: reader.result,
        letterheadTopMarginMm: Math.max(50, settings.letterheadTopMarginMm || 55),
      });
      setError("");
    };
    reader.onerror = () => setError("Letterhead image could not be read.");
    reader.readAsDataURL(file);
    event.target.value = "";
  };

  const updateMargin = (key: "letterheadTopMarginMm" | "letterheadBottomMarginMm", value: number) => {
    onChange({ ...settings, [key]: value });
  };
  const previewStyle = {
    backgroundImage: settings.letterheadImage ? `url("${settings.letterheadImage}")` : undefined,
    backgroundSize: "100% 100%",
  };

  return (
    <section className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/50 p-4" aria-label="Custom letterhead calibration">
      <label className="block">
        <span className="mb-1.5 block text-xs font-semibold text-slate-700">Upload Letterhead Background Image</span>
        <input type="file" accept="image/png,image/jpeg" onChange={uploadLetterhead} className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-white file:px-3 file:py-2 file:text-xs file:font-semibold" />
      </label>
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
      {settings.letterheadImage && (
        <button type="button" onClick={() => onChange({ ...settings, letterheadImage: "" })} className="mt-2 text-xs font-semibold text-red-700 hover:underline">
          Remove uploaded letterhead
        </button>
      )}
      {!settings.letterheadImage && <p className="mt-2 text-xs text-amber-800">Upload a PNG or JPEG image before saving this template.</p>}

      <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_112px]">
        <div className="space-y-3">
          <MarginControl label="Top Margin (minimum 50 mm)" value={settings.letterheadTopMarginMm} min={50} onChange={(value) => updateMargin("letterheadTopMarginMm", value)} />
          <MarginControl label="Bottom Margin" value={settings.letterheadBottomMarginMm} onChange={(value) => updateMargin("letterheadBottomMarginMm", value)} />
          <p className="text-[11px] leading-4 text-slate-500">Margins keep transaction text clear of the physical letterhead header and footer.</p>
        </div>
        <div className="mx-auto w-24">
          <p className="mb-1 text-center text-[9px] font-semibold uppercase tracking-wide text-slate-500">A4 safe zone</p>
          <div className="relative aspect-[210/297] overflow-hidden border border-slate-300 bg-white" style={previewStyle}>
            <div className="absolute inset-0 bg-white/10" />
            <div className="absolute left-1 right-1 border-t border-dashed border-amber-600" style={{ top: `${(settings.letterheadTopMarginMm / 297) * 100}%` }} />
            <div className="absolute left-1 right-1 border-t border-dashed border-red-500" style={{ bottom: `${(settings.letterheadBottomMarginMm / 297) * 100}%` }} />
            <div className="absolute left-2 right-2 bg-white/80" style={{ top: `${(settings.letterheadTopMarginMm / 297) * 100 + 2}%`, bottom: `${(settings.letterheadBottomMarginMm / 297) * 100 + 2}%` }}>
              <div className="mt-2 h-1 border-b border-slate-300" />
              <div className="mt-1 h-1.5 bg-slate-200" />
              <div className="mt-1 h-8 bg-slate-100" />
              <div className="mt-1 h-2 border-t border-slate-300" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function MarginControl({
  label,
  value,
  min = 0,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center justify-between gap-3 text-xs font-semibold text-slate-700">
        {label}
        <span className="flex items-center gap-1">
          <input
            type="number"
            min={min}
            max={90}
            step={1}
            value={value}
            onChange={(event) => onChange(Math.max(min, Math.min(90, Number(event.target.value) || min)))}
            className={numberClass}
          />
          <span className="text-[10px] font-normal text-slate-500">mm</span>
        </span>
      </span>
      <input type="range" min={min} max={90} step={1} value={value} onChange={(event) => onChange(Number(event.target.value))} className="w-full accent-amber-500" />
    </label>
  );
}
