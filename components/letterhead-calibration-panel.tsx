"use client";

import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import { calibratedContentScale, type CompanyProfile } from "@/lib/company-types";

type LetterheadSettings = Pick<
  CompanyProfile,
  | "letterheadImage"
  | "letterheadTopMarginMm"
  | "letterheadBottomMarginMm"
  | "letterheadLeftPaddingMm"
  | "letterheadRightPaddingMm"
  | "letterheadContentScalePercent"
>;

const defaultSettings: LetterheadSettings = {
  letterheadImage: "",
  letterheadTopMarginMm: 0,
  letterheadBottomMarginMm: 0,
  letterheadLeftPaddingMm: 15,
  letterheadRightPaddingMm: 15,
  letterheadContentScalePercent: 100,
};

const controlClass = "w-full accent-amber-500";
const numberClass = "w-20 rounded-md border border-slate-300 px-2 py-1.5 text-sm tabular-nums";

function settingsForCompany(company: CompanyProfile | null, customLetterheadActive: boolean): LetterheadSettings {
  if (!company) {
    return customLetterheadActive
      ? { ...defaultSettings, letterheadTopMarginMm: 38, letterheadBottomMarginMm: 15 }
      : defaultSettings;
  }
  const letterheadImage = company.letterheadImage ?? "";
  const settings = {
    letterheadImage,
    letterheadTopMarginMm: company.letterheadTopMarginMm ?? 0,
    letterheadBottomMarginMm: customLetterheadActive
      ? company.letterheadBottomMarginMm ?? 0
      : company.letterheadBottomMarginMm ?? (letterheadImage ? 45 : 0),
    letterheadLeftPaddingMm: company.letterheadLeftPaddingMm ?? 15,
    letterheadRightPaddingMm: company.letterheadRightPaddingMm ?? 15,
    letterheadContentScalePercent: company.letterheadContentScalePercent ?? 100,
  };
  return customLetterheadActive
    ? {
      ...settings,
      letterheadTopMarginMm: settings.letterheadTopMarginMm || 38,
      letterheadBottomMarginMm: settings.letterheadBottomMarginMm || 15,
    }
    : settings;
}

export default function LetterheadCalibrationPanel({
  company,
  onSaved,
  onChange,
  customLetterheadActive,
}: {
  company: CompanyProfile | null;
  onSaved: (company: CompanyProfile) => void;
  onChange: (settings: LetterheadSettings) => void;
  customLetterheadActive: boolean;
}) {
  const [settings, setSettings] = useState<LetterheadSettings>(() => settingsForCompany(company, customLetterheadActive));
  const changeTimer = useRef<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => () => {
    if (changeTimer.current !== null) window.clearTimeout(changeTimer.current);
  }, []);

  const applySettings = (nextSettings: LetterheadSettings) => {
    setSettings(nextSettings);
    if (changeTimer.current !== null) window.clearTimeout(changeTimer.current);
    changeTimer.current = window.setTimeout(() => {
      changeTimer.current = null;
      onChange(nextSettings);
    }, 180);
  };

  const update = <K extends keyof LetterheadSettings>(key: K, value: LetterheadSettings[K]) => {
    applySettings({ ...settings, [key]: value });
    setNotice("");
  };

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
      const image = reader.result;
      applySettings({
        ...settings,
        letterheadImage: image,
        letterheadTopMarginMm: settings.letterheadTopMarginMm || (customLetterheadActive ? 38 : 45),
        letterheadBottomMarginMm: settings.letterheadBottomMarginMm || (customLetterheadActive ? 15 : 45),
      });
      setError("");
    };
    reader.onerror = () => setError("Letterhead image could not be read.");
    reader.readAsDataURL(file);
    event.target.value = "";
  };

  const save = async () => {
    if (!company) {
      setError("Select a company before configuring its letterhead.");
      return;
    }
    if (changeTimer.current !== null) {
      window.clearTimeout(changeTimer.current);
      changeTimer.current = null;
      onChange(settings);
    }
    try {
      setSaving(true);
      setError("");
      setNotice("");
      const response = await fetch("/api/companies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...company, ...settings }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Letterhead settings could not be saved.");
      onSaved(data as CompanyProfile);
      setNotice("Letterhead and print calibration saved for this company.");
    } catch (saveError) {
      console.error(saveError);
      setError(saveError instanceof Error ? saveError.message : "Letterhead settings could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const contentDensity = calibratedContentScale(settings.letterheadContentScalePercent);
  const calibratedContentStyle: CSSProperties & {
    "--doc-density": string;
    "--doc-line-height": string;
  } = {
    left: `${(settings.letterheadLeftPaddingMm / 210) * 100}%`,
    right: `${(settings.letterheadRightPaddingMm / 210) * 100}%`,
    top: `${(settings.letterheadTopMarginMm / 297) * 100}%`,
    bottom: `${(settings.letterheadBottomMarginMm / 297) * 100}%`,
    "--doc-density": String(contentDensity),
    "--doc-line-height": "calc(1.22 + (var(--doc-density) - 1) * 0.35)",
    lineHeight: "var(--doc-line-height)",
    display: "flex",
    flexDirection: "column",
    gap: "calc(4px * var(--doc-density))",
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="letterhead-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="letterhead-title" className="text-sm font-bold text-slate-900">Configure Letterhead &amp; Margins</h3>
          <p className="mt-1 text-xs text-slate-500">Saved to {company?.companyName || "the selected company"} and applied to PDF downloads and prints.</p>
        </div>
        <button type="button" onClick={() => void save()} disabled={!company || saving} className="rounded-lg bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? "Saving..." : "Save Calibration"}
        </button>
      </div>

      {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-3 text-xs font-medium text-emerald-700">{notice}</p>}

      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_190px]">
        <div className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Full-page A4 letterhead background (PNG or JPEG, up to 2.8 MB)</span>
            <input type="file" accept="image/png,image/jpeg" onChange={uploadLetterhead} className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold" />
          </label>
          {settings.letterheadImage && <button type="button" onClick={() => applySettings({ ...settings, letterheadImage: "", letterheadTopMarginMm: 0, letterheadBottomMarginMm: 0 })} className="text-xs font-semibold text-red-700 hover:underline">Remove letterhead image</button>}

          <Control label="Top margin" value={settings.letterheadTopMarginMm} min={0} max={90} suffix="mm" onChange={(value) => update("letterheadTopMarginMm", value)} />
          <Control label="Bottom margin" value={settings.letterheadBottomMarginMm} min={0} max={90} suffix="mm" onChange={(value) => update("letterheadBottomMarginMm", value)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Control label="Left padding" value={settings.letterheadLeftPaddingMm} min={5} max={35} suffix="mm" onChange={(value) => update("letterheadLeftPaddingMm", value)} />
            <Control label="Right padding" value={settings.letterheadRightPaddingMm} min={5} max={35} suffix="mm" onChange={(value) => update("letterheadRightPaddingMm", value)} />
          </div>
          <Control
            label="Content vertical spacing"
            value={settings.letterheadContentScalePercent}
            min={60}
            max={150}
            step={5}
            suffix="%"
            helperText="< 100% fits more matter on 1 page • > 100% spreads short matter across the page"
            onChange={(value) => update("letterheadContentScalePercent", value)}
          />
        </div>

        <div data-no-translate className="mx-auto w-full max-w-[190px]">
          <p className="mb-1 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-500">Live A4 calibration</p>
          <div className="relative aspect-[210/297] overflow-hidden border border-slate-300 bg-slate-50 shadow-sm">
            {settings.letterheadImage && <img src={settings.letterheadImage} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-fill" />}
            <div className="absolute inset-0 bg-white/10" />
            <div className="absolute left-0 right-0 border-t border-dashed border-amber-600" style={{ top: `${(settings.letterheadTopMarginMm / 297) * 100}%` }} />
            <div className="absolute bottom-0 left-0 right-0 border-t border-dashed border-red-500" style={{ bottom: `${(settings.letterheadBottomMarginMm / 297) * 100}%` }} />
            <div className="absolute text-[6px]" style={calibratedContentStyle}>
              <p className="border-b border-slate-300 pb-1 text-right font-bold text-slate-800">INVOICE / QUOTATION</p>
              <div className="grid grid-cols-2 gap-1">
                <div className="h-5 border-b border-slate-300 bg-white/80 p-1 text-slate-600">BILL TO</div>
                <div className="h-5 border-b border-slate-300 bg-white/80 p-1 text-slate-600">SHIP TO</div>
              </div>
              <div className="h-3 bg-slate-800 p-1 text-white">ITEMS &amp; TAX</div>
              <div className="space-y-1 bg-white/80 p-1"><div className="h-1 bg-slate-200" /><div className="h-1 bg-slate-200" /><div className="h-1 bg-slate-200" /></div>
              <div className="ml-auto h-6 w-2/5 border-t border-slate-400 bg-white/80" />
            </div>
          </div>
          <p className="mt-1 text-center text-[10px] text-slate-500">Dashed lines mark the safe content area.</p>
        </div>
      </div>
    </section>
  );
}

function Control({
  label,
  value,
  min,
  max,
  step,
  suffix,
  helperText,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix: string;
  helperText?: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center justify-between gap-3 text-xs font-semibold text-slate-700">
        {label}
        <span className="flex items-center gap-1.5">
          <input type="number" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Math.max(min, Math.min(max, Number(event.target.value) || min)))} className={numberClass} />
          <span className="w-5 text-[10px] font-normal text-slate-500">{suffix}</span>
        </span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className={controlClass} />
      {helperText && <p className="mt-1 text-[10px] text-slate-500">{helperText}</p>}
    </label>
  );
}
