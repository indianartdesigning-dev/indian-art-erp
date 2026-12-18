"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import {
  DEFAULT_TABLE_HEADER_BG_COLOR,
  DEFAULT_TABLE_HEADER_TEXT_COLOR,
  DEFAULT_DOCUMENT_TEXT_COLOR,
  contrastingTableHeaderTextColor,
  normalizeDocumentTextColor,
  normalizeOptionalDocumentTextColor,
  normalizeTableHeaderBgColor,
  normalizeTableHeaderTextColor,
  type CompanyProfile,
  type DocumentLetterheadSettings,
} from "@/lib/company-types";

type LetterheadSettings = Omit<Required<Pick<
  CompanyProfile,
  | "letterheadImage"
  | "letterheadTopMarginMm"
  | "continuationTopMarginMm"
  | "letterheadBottomMarginMm"
  | "letterheadLeftPaddingMm"
  | "letterheadRightPaddingMm"
  | "letterheadContentScalePercent"
  | "showSealOnLetterhead"
  | "letterheadSealPosition"
  | "contentScalePercent"
  | "tableHeaderBgColor"
  | "tableHeaderTextColor"
  | "documentTextColor"
  | "partyNameColor"
>>, "partyNameColor"> & Pick<CompanyProfile, "partyNameColor">;

const defaultSettings: LetterheadSettings = {
  letterheadImage: "",
  letterheadTopMarginMm: 0,
  continuationTopMarginMm: 44,
  letterheadBottomMarginMm: 0,
  letterheadLeftPaddingMm: 15,
  letterheadRightPaddingMm: 15,
  letterheadContentScalePercent: 100,
  showSealOnLetterhead: false,
  letterheadSealPosition: "bottom-right",
  contentScalePercent: 100,
  tableHeaderBgColor: DEFAULT_TABLE_HEADER_BG_COLOR,
  tableHeaderTextColor: DEFAULT_TABLE_HEADER_TEXT_COLOR,
  documentTextColor: DEFAULT_DOCUMENT_TEXT_COLOR,
  partyNameColor: undefined,
};

const headerColorSwatches = [
  { name: "Soft Slate Light", background: "#e2e8f0" },
  { name: "Executive Navy", background: "#1e293b" },
  { name: "Indian Art Maroon", background: "#7f1d1d" },
  { name: "Royal Bank Blue", background: "#1d4ed8" },
  { name: "Teal / Emerald", background: "#0f766e" },
  { name: "Rich Gold / Amber", background: "#92400e" },
  { name: "Charcoal Black", background: "#111827" },
  { name: "Warm Cream / Sand", background: "#fef3c7" },
];

const documentTextColorSwatches = [
  { name: "Black", color: "#000000" },
  { name: "Dark Ink", color: "#1f2937" },
  { name: "Charcoal", color: "#334155" },
  { name: "Navy Ink", color: "#1e3a8a" },
];

const controlClass = "w-full accent-amber-500";
const numberClass = "w-20 rounded-md border border-slate-300 px-2 py-1.5 text-sm tabular-nums";

function settingsForCompany(
  company: CompanyProfile | null,
  customLetterheadActive: boolean,
  activeLetterheadUrl: string,
  documentHeaderBgColor?: string,
  documentHeaderTextColor?: string,
  documentTextColor?: string,
  partyNameColor?: string,
): LetterheadSettings {
  const tableHeaderBgColor = normalizeTableHeaderBgColor(
    documentHeaderBgColor ?? company?.tableHeaderBgColor ?? DEFAULT_TABLE_HEADER_BG_COLOR,
  );
  const tableHeaderTextColor = normalizeTableHeaderTextColor(
    documentHeaderTextColor ?? company?.tableHeaderTextColor,
    tableHeaderBgColor,
  );
  const resolvedDocumentTextColor = normalizeDocumentTextColor(documentTextColor ?? company?.documentTextColor);
  const resolvedPartyNameColor = normalizeOptionalDocumentTextColor(partyNameColor ?? company?.partyNameColor);
  if (!company) {
    return customLetterheadActive
      ? { ...defaultSettings, tableHeaderBgColor, tableHeaderTextColor, documentTextColor: resolvedDocumentTextColor, partyNameColor: resolvedPartyNameColor, letterheadImage: activeLetterheadUrl, letterheadTopMarginMm: 38, letterheadBottomMarginMm: 15 }
      : { ...defaultSettings, tableHeaderBgColor, tableHeaderTextColor, documentTextColor: resolvedDocumentTextColor, partyNameColor: resolvedPartyNameColor };
  }
  const topMarginMm = customLetterheadActive
    ? company.letterheadTopMarginMm ?? 38
    : company.letterheadTopMarginMm ?? 0;
  const settings = {
    letterheadImage: activeLetterheadUrl,
    letterheadTopMarginMm: topMarginMm,
    continuationTopMarginMm: company.continuationTopMarginMm ?? Math.max(topMarginMm, 44),
    letterheadBottomMarginMm: customLetterheadActive
      ? company.letterheadBottomMarginMm ?? 15
      : company.letterheadBottomMarginMm ?? (activeLetterheadUrl ? 45 : 0),
    letterheadLeftPaddingMm: company.letterheadLeftPaddingMm ?? 15,
    letterheadRightPaddingMm: company.letterheadRightPaddingMm ?? 15,
    letterheadContentScalePercent: 100,
    showSealOnLetterhead: company.showSealOnLetterhead === true,
    letterheadSealPosition: company.letterheadSealPosition === "bottom-left" ? "bottom-left" as const : "bottom-right" as const,
    contentScalePercent: company.contentScalePercent ?? 100,
    tableHeaderBgColor,
    tableHeaderTextColor,
    documentTextColor: resolvedDocumentTextColor,
    partyNameColor: resolvedPartyNameColor,
  };
  return settings;
}

export default function LetterheadCalibrationPanel({
  company,
  activeLetterheadUrl,
  onSaved,
  saveRequestRef,
  onChange,
  onLetterheadImageChange,
  showSealOnLetterhead,
  letterheadSealPosition,
  pageCount,
  pageCountScalePercent,
  pageCountDensityPercent,
  pageCountMeasurementVersion,
  onFittingChange,
  onLivePreviewChange,
  onRequestPaginationMeasurement,
  isDraggingCalibrationRef,
  customLetterheadActive,
  documentHeaderBgColor,
  documentHeaderTextColor,
  documentTextColor,
  partyNameColor,
}: {
  company: CompanyProfile | null;
  activeLetterheadUrl: string;
  onSaved: (company: CompanyProfile) => void;
  saveRequestRef?: { current: (() => Promise<DocumentLetterheadSettings | null>) | null };
  onChange: (settings: LetterheadSettings) => void;
  onLetterheadImageChange: (letterheadImage: string) => void;
  showSealOnLetterhead: boolean;
  letterheadSealPosition: "bottom-left" | "bottom-right";
  pageCount: number | null;
  pageCountScalePercent: number | null;
  pageCountDensityPercent: number | null;
  pageCountMeasurementVersion: number;
  onFittingChange: (fitting: boolean) => void;
  onLivePreviewChange: (settings: LetterheadSettings) => void;
  onRequestPaginationMeasurement: () => void;
  isDraggingCalibrationRef: { current: boolean };
  customLetterheadActive: boolean;
  documentHeaderBgColor?: string;
  documentHeaderTextColor?: string;
  documentTextColor?: string;
  partyNameColor?: string;
}) {
  const [settings, setSettings] = useState<LetterheadSettings>(() =>
    settingsForCompany(company, customLetterheadActive, activeLetterheadUrl, documentHeaderBgColor, documentHeaderTextColor, documentTextColor, partyNameColor)
  );
  const [headerTextColorMode, setHeaderTextColorMode] = useState<"auto" | "light" | "dark">(() => {
    const textColor = settings.tableHeaderTextColor.toLowerCase();
    if (textColor === contrastingTableHeaderTextColor(settings.tableHeaderBgColor).toLowerCase()) return "auto";
    return textColor === "#ffffff" ? "light" : textColor === "#0f172a" ? "dark" : "auto";
  });
  const [scaleInputDraft, setScaleInputDraft] = useState(String(settings.contentScalePercent));
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const changeTimer = useRef<number | null>(null);
  const fitStartingMeasurementVersion = useRef(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fitting, setFitting] = useState(false);

  useEffect(() => () => {
    if (changeTimer.current !== null) window.clearTimeout(changeTimer.current);
    isDraggingCalibrationRef.current = false;
    onFittingChange(false);
  }, [isDraggingCalibrationRef, onFittingChange]);

  useEffect(() => {
    setSettings((current) => {
      if (current.showSealOnLetterhead === showSealOnLetterhead
        && current.letterheadSealPosition === letterheadSealPosition) return current;
      const next = { ...current, showSealOnLetterhead, letterheadSealPosition };
      settingsRef.current = next;
      return next;
    });
  }, [letterheadSealPosition, showSealOnLetterhead]);

  useEffect(() => {
    setScaleInputDraft(String(settings.contentScalePercent));
  }, [settings.contentScalePercent]);

  const applySettings = useCallback((nextSettings: LetterheadSettings, immediate = false, allowLetterheadChange = false) => {
    const safeSettings = {
      ...nextSettings,
      letterheadImage: allowLetterheadChange ? nextSettings.letterheadImage : settingsRef.current.letterheadImage,
      letterheadContentScalePercent: 100,
    };
    settingsRef.current = safeSettings;
    setSettings(safeSettings);
    onLivePreviewChange(safeSettings);
    if (changeTimer.current !== null) window.clearTimeout(changeTimer.current);
    if (isDraggingCalibrationRef.current) return;
    if (immediate) {
      changeTimer.current = null;
      onChange(safeSettings);
      return;
    }
    changeTimer.current = window.setTimeout(() => {
      changeTimer.current = null;
      onChange(settingsRef.current);
    }, 180);
  }, [isDraggingCalibrationRef, onChange, onLivePreviewChange]);

  const beginCalibrationDrag = () => {
    if (isDraggingCalibrationRef.current) return;
    isDraggingCalibrationRef.current = true;
    if (changeTimer.current !== null) window.clearTimeout(changeTimer.current);
    changeTimer.current = null;
  };

  const finishCalibrationDrag = useCallback(() => {
    if (!isDraggingCalibrationRef.current) return;
    isDraggingCalibrationRef.current = false;
    if (changeTimer.current !== null) window.clearTimeout(changeTimer.current);
    changeTimer.current = null;
    const currentSettings = settingsRef.current;
    onLivePreviewChange(currentSettings);
    onChange(currentSettings);
    onRequestPaginationMeasurement();
  }, [isDraggingCalibrationRef, onChange, onLivePreviewChange, onRequestPaginationMeasurement]);

  useEffect(() => {
    window.addEventListener("pointerup", finishCalibrationDrag);
    window.addEventListener("pointercancel", finishCalibrationDrag);
    window.addEventListener("mouseup", finishCalibrationDrag);
    window.addEventListener("touchend", finishCalibrationDrag);
    return () => {
      window.removeEventListener("pointerup", finishCalibrationDrag);
      window.removeEventListener("pointercancel", finishCalibrationDrag);
      window.removeEventListener("mouseup", finishCalibrationDrag);
      window.removeEventListener("touchend", finishCalibrationDrag);
    };
  }, [finishCalibrationDrag]);

  const update = <K extends keyof LetterheadSettings>(key: K, value: LetterheadSettings[K]) => {
    if (key === "letterheadTopMarginMm") {
      const topMarginMm = Number(value);
      applySettings({
        ...settingsRef.current,
        letterheadTopMarginMm: topMarginMm,
        continuationTopMarginMm: Math.max(settingsRef.current.continuationTopMarginMm, topMarginMm, 44),
      });
    } else {
      applySettings({ ...settingsRef.current, [key]: value });
    }
    setNotice("");
  };

  const updateSealSetting = (updates: Partial<Pick<LetterheadSettings, "showSealOnLetterhead" | "letterheadSealPosition">>) => {
    applySettings({ ...settingsRef.current, ...updates }, true);
    setNotice("");
  };

  const updateHeaderBackground = (backgroundColor: string) => {
    applySettings({
      ...settingsRef.current,
      tableHeaderBgColor: backgroundColor,
      tableHeaderTextColor: contrastingTableHeaderTextColor(backgroundColor),
    }, true);
    setHeaderTextColorMode("auto");
    setNotice("");
  };

  const updateHeaderText = (mode: "auto" | "light" | "dark") => {
    const textColor = mode === "auto"
      ? contrastingTableHeaderTextColor(settingsRef.current.tableHeaderBgColor)
      : mode === "light" ? "#ffffff" : "#0f172a";
    applySettings({ ...settingsRef.current, tableHeaderTextColor: textColor }, true);
    setHeaderTextColorMode(mode);
    setNotice("");
  };

  const updateDocumentTextColor = (color: string) => {
    applySettings({ ...settingsRef.current, documentTextColor: color }, true);
    setNotice("");
  };

  const updatePartyNameColor = (color: string | undefined) => {
    applySettings({ ...settingsRef.current, partyNameColor: color }, true);
    setNotice("");
  };

  const resetHeaderColors = () => {
    applySettings({
      ...settingsRef.current,
      tableHeaderBgColor: DEFAULT_TABLE_HEADER_BG_COLOR,
      tableHeaderTextColor: DEFAULT_TABLE_HEADER_TEXT_COLOR,
    }, true);
    setHeaderTextColorMode("auto");
    setNotice("");
  };

  const commitScaleInputDraft = () => {
    const parsedScale = Number.parseInt(scaleInputDraft, 10);
    const scale = Number.isFinite(parsedScale)
      ? Math.min(115, Math.max(50, parsedScale))
      : settingsRef.current.contentScalePercent;
    const nextSettings = { ...settingsRef.current, contentScalePercent: scale };
    setScaleInputDraft(String(scale));
    if (scale !== settingsRef.current.contentScalePercent) {
      applySettings(nextSettings, true);
    }
    setError("");
    setNotice("");
  };

  useEffect(() => {
    if (!fitting || pageCount === null
      || pageCountMeasurementVersion <= fitStartingMeasurementVersion.current
      || pageCountScalePercent !== settings.contentScalePercent
      || pageCountDensityPercent !== settings.letterheadContentScalePercent) return;
    if (pageCount === 1) {
      setFitting(false);
      onFittingChange(false);
      setNotice(`Fitted on 1 page (${settings.contentScalePercent}%).`);
      return;
    }
    if (settings.contentScalePercent > 50) {
      fitStartingMeasurementVersion.current = pageCountMeasurementVersion;
      applySettings({
        ...settingsRef.current,
        contentScalePercent: Math.max(50, settings.contentScalePercent - 2),
      }, true);
      onRequestPaginationMeasurement();
      return;
    }
    setFitting(false);
    onFittingChange(false);
    setNotice(`Preview: ${pageCount} pages at the minimum 50% scale.`);
  }, [applySettings, fitting, onFittingChange, onRequestPaginationMeasurement, pageCount, pageCountDensityPercent, pageCountMeasurementVersion, pageCountScalePercent, settings]);

  const startFitToOnePage = () => {
    if (changeTimer.current !== null) window.clearTimeout(changeTimer.current);
    changeTimer.current = null;
    const currentSettings = settingsRef.current;
    fitStartingMeasurementVersion.current = pageCountMeasurementVersion;
    setError("");
    setNotice("");
    setFitting(true);
    onFittingChange(true);
    applySettings(currentSettings, true);
    onRequestPaginationMeasurement();
  };

  const resetTableScale = () => {
    applySettings({ ...settingsRef.current, contentScalePercent: 100 });
    setError("");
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
        ...settingsRef.current,
        letterheadImage: image,
        letterheadTopMarginMm: settingsRef.current.letterheadTopMarginMm || (customLetterheadActive ? 38 : 45),
        letterheadBottomMarginMm: settingsRef.current.letterheadBottomMarginMm || (customLetterheadActive ? 15 : 45),
      }, false, true);
      onLetterheadImageChange(image);
      setError("");
    };
    reader.onerror = () => setError("Letterhead image could not be read.");
    reader.readAsDataURL(file);
    event.target.value = "";
  };

  const save = async (): Promise<DocumentLetterheadSettings | null> => {
    if (!company) {
      setError("Select a company before configuring its letterhead.");
      return null;
    }
    if (changeTimer.current !== null) {
      window.clearTimeout(changeTimer.current);
      changeTimer.current = null;
      onChange(settingsRef.current);
    }
    const settingsToSave = { ...settingsRef.current };
    try {
      setSaving(true);
      setError("");
      setNotice("");
      const response = await fetch("/api/companies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...company,
          ...settingsToSave,
          partyNameColor: settingsToSave.partyNameColor ?? null,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Letterhead settings could not be saved.");
      const updatedCompany = data as CompanyProfile;
      onSaved(updatedCompany);
      setNotice("Letterhead and print calibration saved for this company.");
      return settingsToSave;
    } catch (saveError) {
      console.error(saveError);
      setError(saveError instanceof Error ? saveError.message : "Letterhead settings could not be saved.");
      return null;
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!saveRequestRef) return;
    saveRequestRef.current = save;
    return () => {
      if (saveRequestRef.current === save) saveRequestRef.current = null;
    };
  }, [save, saveRequestRef]);

  const calibratedContentStyle: CSSProperties & {
    "--doc-density": string;
    "--doc-line-height": string;
  } = {
    left: `${(settings.letterheadLeftPaddingMm / 210) * 100}%`,
    right: `${(settings.letterheadRightPaddingMm / 210) * 100}%`,
    top: `${(settings.letterheadTopMarginMm / 297) * 100}%`,
    bottom: `${(settings.letterheadBottomMarginMm / 297) * 100}%`,
    "--doc-density": "1",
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
        <button type="button" onClick={() => void save()} disabled={!company || saving || fitting} className="rounded-lg bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? "Saving..." : "Save Calibration"}
        </button>
      </div>

      {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-3 text-xs font-medium text-emerald-700">{notice}</p>}

      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_190px]">
        <div className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Full-page A4 letterhead background (PNG or JPEG, up to 2.8 MB)</span>
            <input type="file" accept="image/png,image/jpeg" onChange={uploadLetterhead} disabled={fitting} className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold" />
          </label>
          {settings.letterheadImage && <button type="button" disabled={fitting} onClick={() => {
            applySettings({ ...settingsRef.current, letterheadImage: "", letterheadTopMarginMm: 0, letterheadBottomMarginMm: 0 }, false, true);
            onLetterheadImageChange("");
          }} className="text-xs font-semibold text-red-700 hover:underline disabled:opacity-50">Remove letterhead image</button>}

          <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
            <legend className="px-1 text-xs font-semibold text-slate-700">Table &amp; Totals Header Color</legend>
            <div className="flex flex-wrap gap-1.5">
              {headerColorSwatches.map((swatch) => (
                <button
                  key={swatch.name}
                  type="button"
                  title={swatch.name}
                  aria-label={swatch.name}
                  aria-pressed={settings.tableHeaderBgColor.toLowerCase() === swatch.background}
                  onClick={() => updateHeaderBackground(swatch.background)}
                  className="h-7 w-7 rounded border border-slate-300 ring-offset-1 focus-visible:ring-2 focus-visible:ring-amber-500"
                  style={{ backgroundColor: swatch.background }}
                />
              ))}
              <label title="Choose a custom header color" className="flex h-7 items-center gap-1 rounded border border-slate-300 px-1.5 text-[10px] font-medium text-slate-600">
                Custom
                <input
                  type="color"
                  aria-label="Custom table header color"
                  value={settings.tableHeaderBgColor}
                  onChange={(event) => updateHeaderBackground(event.target.value)}
                  className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                />
              </label>
              <button type="button" onClick={resetHeaderColors} className="rounded border border-slate-300 px-2 text-[10px] font-semibold text-slate-600 hover:bg-slate-50">Reset</button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[10px] font-medium text-slate-600">Text contrast:</span>
              {([
                ["auto", "Auto"],
                ["light", "White"],
                ["dark", "Dark"],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={headerTextColorMode === mode}
                  onClick={() => updateHeaderText(mode)}
                  className={`rounded border px-2 py-1 text-[10px] font-semibold ${headerTextColorMode === mode ? "border-amber-500 bg-amber-50 text-slate-900" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
            <legend className="px-1 text-xs font-semibold text-slate-700">Document Text Color</legend>
            <p className="text-[10px] text-slate-500">Applies to document body, addresses, descriptions, and table text.</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {documentTextColorSwatches.map((swatch) => (
                <button
                  key={swatch.name}
                  type="button"
                  aria-label={swatch.name}
                  aria-pressed={settings.documentTextColor.toLowerCase() === swatch.color}
                  onClick={() => updateDocumentTextColor(swatch.color)}
                  className="rounded border border-slate-300 px-2 py-1 text-[10px] font-semibold"
                  style={{ color: swatch.color }}
                >
                  {swatch.name}
                </button>
              ))}
              <label title="Choose a custom document text color" className="flex h-7 items-center gap-1 rounded border border-slate-300 px-1.5 text-[10px] font-medium text-slate-600">
                Custom
                <input
                  type="color"
                  aria-label="Custom document text color"
                  value={settings.documentTextColor}
                  onChange={(event) => updateDocumentTextColor(event.target.value)}
                  className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                />
              </label>
              <button type="button" onClick={() => updateDocumentTextColor(DEFAULT_DOCUMENT_TEXT_COLOR)} className="rounded border border-slate-300 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50">Reset</button>
            </div>
          </fieldset>

          <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
            <legend className="px-1 text-xs font-semibold text-slate-700">Party Name Color</legend>
            <p className="text-[10px] text-slate-500">Applies only to party names in Bill To and Ship To.</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={!settings.partyNameColor}
                onClick={() => updatePartyNameColor(undefined)}
                className={`rounded border px-2 py-1 text-[10px] font-semibold ${!settings.partyNameColor ? "border-amber-500 bg-amber-50" : "border-slate-300"}`}
              >
                Use document text color
              </button>
              {documentTextColorSwatches.map((swatch) => (
                <button
                  key={swatch.name}
                  type="button"
                  aria-label={`Party name ${swatch.name}`}
                  aria-pressed={settings.partyNameColor?.toLowerCase() === swatch.color}
                  onClick={() => updatePartyNameColor(swatch.color)}
                  className="rounded border border-slate-300 px-2 py-1 text-[10px] font-semibold"
                  style={{ color: swatch.color }}
                >
                  {swatch.name}
                </button>
              ))}
              <label title="Choose a custom party name color" className="flex h-7 items-center gap-1 rounded border border-slate-300 px-1.5 text-[10px] font-medium text-slate-600">
                Custom
                <input
                  type="color"
                  aria-label="Custom party name color"
                  value={settings.partyNameColor ?? settings.documentTextColor}
                  onChange={(event) => updatePartyNameColor(event.target.value)}
                  className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                />
              </label>
            </div>
          </fieldset>

          <Control label="Top margin" value={settings.letterheadTopMarginMm} min={0} max={90} suffix="mm" disabled={fitting} onDragStart={beginCalibrationDrag} onChange={(value) => update("letterheadTopMarginMm", value)} />
          <Control label="Page 2+ Top margin" value={settings.continuationTopMarginMm} min={44} max={90} suffix="mm" disabled={fitting} onDragStart={beginCalibrationDrag} onChange={(value) => update("continuationTopMarginMm", value)} />
          <Control label="Bottom margin" value={settings.letterheadBottomMarginMm} min={0} max={90} suffix="mm" disabled={fitting} onDragStart={beginCalibrationDrag} onChange={(value) => update("letterheadBottomMarginMm", value)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Control label="Left padding" value={settings.letterheadLeftPaddingMm} min={5} max={35} suffix="mm" disabled={fitting} onDragStart={beginCalibrationDrag} onChange={(value) => update("letterheadLeftPaddingMm", value)} />
            <Control label="Right padding" value={settings.letterheadRightPaddingMm} min={5} max={35} suffix="mm" disabled={fitting} onDragStart={beginCalibrationDrag} onChange={(value) => update("letterheadRightPaddingMm", value)} />
          </div>
          {customLetterheadActive && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={settings.showSealOnLetterhead}
                  disabled={fitting}
                  onChange={(event) => updateSealSetting({ showSealOnLetterhead: event.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
                Company Seal in Print / PDF
                <span className="font-normal text-slate-500">{settings.showSealOnLetterhead ? "Yes" : "No"}</span>
              </label>
              {settings.showSealOnLetterhead && (
                <div role="group" aria-label="Company seal position" className="flex gap-1">
                  {(["bottom-left", "bottom-right"] as const).map((position) => (
                    <button
                      key={position}
                      type="button"
                      aria-pressed={settings.letterheadSealPosition === position}
                      onClick={() => updateSealSetting({ letterheadSealPosition: position })}
                      className={`rounded-md border px-2 py-1 text-[10px] font-semibold ${settings.letterheadSealPosition === position ? "border-amber-500 bg-amber-50 text-slate-900" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                    >
                      {position === "bottom-left" ? "Bottom Left" : "Bottom Right"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="space-y-1.5">
            <label className="block">
              <span className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                Table &amp; Font Scale
                <span className="flex items-center gap-1.5">
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label="Table and font scale percentage"
                    value={scaleInputDraft}
                    disabled={fitting}
                    onChange={(event) => setScaleInputDraft(event.target.value)}
                    onBlur={commitScaleInputDraft}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        event.currentTarget.blur();
                      }
                    }}
                    className={numberClass}
                  />
                  <span className="text-[10px] font-normal text-slate-500">%</span>
                  <button type="button" onClick={startFitToOnePage} disabled={fitting} className="whitespace-nowrap rounded-md bg-amber-400 px-2.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50">
                    {fitting ? "Fitting..." : "Fit to 1 Page"}
                  </button>
                </span>
              </span>
              <input
                type="range"
                min={50}
                max={115}
                step={1}
                value={settings.contentScalePercent}
                disabled={fitting}
                onPointerDown={beginCalibrationDrag}
                onTouchStart={beginCalibrationDrag}
                onChange={(event) => update("contentScalePercent", Number(event.target.value))}
                className={controlClass}
              />
            </label>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] text-slate-500">
                {pageCount !== null
                  && pageCountScalePercent === settings.contentScalePercent
                  && pageCountDensityPercent === settings.letterheadContentScalePercent
                  ? fitting ? `Fitting: preview currently spans ${pageCount} page${pageCount === 1 ? "" : "s"}` : `Preview: ${pageCount} page${pageCount === 1 ? "" : "s"}`
                  : "Scales table and text without narrowing the page"}
              </span>
              <button type="button" onClick={resetTableScale} disabled={fitting || settings.contentScalePercent === 100} className="text-xs font-semibold text-slate-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50">Reset 100%</button>
            </div>
            {notice && <p role="status" className="text-[10px] font-medium text-emerald-700">{notice}</p>}
          </div>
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
              <div className="h-3 p-1" style={{ backgroundColor: settings.tableHeaderBgColor, color: settings.tableHeaderTextColor }}>ITEMS &amp; TAX</div>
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
  disabled = false,
  onDragStart,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix: string;
  helperText?: string;
  disabled?: boolean;
  onDragStart: () => void;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center justify-between gap-3 text-xs font-semibold text-slate-700">
        {label}
        <span className="flex items-center gap-1.5">
          <input type="number" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(event) => onChange(Math.max(min, Math.min(max, Number(event.target.value) || min)))} className={numberClass} />
          <span className="w-5 text-[10px] font-normal text-slate-500">{suffix}</span>
        </span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onPointerDown={onDragStart} onTouchStart={onDragStart} onChange={(event) => onChange(Number(event.target.value))} className={controlClass} />
      {helperText && <p className="mt-1 text-[10px] text-slate-500">{helperText}</p>}
    </label>
  );
}
