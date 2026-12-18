"use client";

import { type CSSProperties, type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import {
  activeDocumentColumnLayout,
  defaultDocumentColumnSettings,
  documentColumnLabel,
  documentColumnValue,
  documentColumnsForTemplate,
  documentColumnTypes,
  isDiscountDocumentColumn,
  type DocumentColumn,
  type DocumentColumnLayout,
  type DocumentColumnSettings,
  type DocumentColumnType,
  type DocumentItemValues,
  type DocumentTaxMode,
  type DocumentType,
} from "@/lib/document-columns";
import { getQuotationTemplate } from "@/lib/quotation-templates";
import { allocateDiscountAmounts, grossItemAmount, roundItemAmount } from "@/lib/item-calculations";
import { ItemDescriptionEditor } from "@/components/item-description-editor";
import { itemDescriptionForDocument, renderProductDescriptionHtml } from "@/lib/product-description";
import {
  customUnitOptionValue,
  documentUnitFromSelection,
  documentUnitOptions,
  documentUnitSelectValue,
  isCustomDocumentUnit,
} from "@/lib/document-units";
import { formatItemSizeValue, itemSizeValues, type ItemSizeField } from "@/lib/item-size";
import {
  documentFontChoices,
  type DocumentFontFamily,
  type DocumentFontSettings,
} from "@/lib/company-types";

type ProductOption = {
  id: number;
  name: string;
  description?: string;
  category: string;
  unit: string;
  salesRate: number;
  gst: number;
  active?: boolean;
};

export type EditableDocumentItem = DocumentItemValues & {
  id: number;
  productId: number | null;
  category?: string;
};

type DocumentColumnSettingsState = {
  settings: DocumentColumnSettings | null;
  layout: DocumentColumnLayout;
  loading: boolean;
  saving: boolean;
  error: string;
  setSettings: Dispatch<SetStateAction<DocumentColumnSettings | null>>;
  save: () => Promise<void>;
};

const inputClass = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";
const buttonClass = "rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
const headingFontSizes = [8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12];
const descriptionFontSizes = Array.from({ length: 16 }, (_, index) => 6.5 + index * 0.5);
const productDescriptionPreviewClass = "pb-[1px] whitespace-pre-line leading-[1.24] text-slate-600 [&_p]:my-[calc(2px*var(--doc-density,1))] [&_p]:leading-[1.24] [&_ul]:leading-[1.24] [&_ol]:leading-[1.24] [&_li]:leading-[1.24] [&_div]:leading-[1.24] [&_span]:leading-[1.24] [&_strong]:font-semibold [&_b]:font-semibold [&_strong]:text-slate-900 [&_b]:text-slate-900 [&_i]:italic [&_em]:italic [&_u]:underline [&_ul]:list-outside [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-outside [&_ol]:list-decimal [&_ol]:pl-4";

function documentDensityCellStyle(basePaddingPx: number): CSSProperties {
  return {
    paddingTop: `calc(${basePaddingPx}px * var(--doc-density, 1))`,
    paddingBottom: `calc(${basePaddingPx}px * var(--doc-density, 1))`,
    lineHeight: "var(--doc-line-height, 1.22)",
  };
}

function documentPreviewCellStyle(): CSSProperties {
  return {
    paddingTop: "var(--doc-cell-padding-top, max(3.5px, calc(6px * var(--doc-density, 1) * var(--doc-scale, 1))))",
    paddingBottom: "var(--doc-cell-padding-bottom, max(4.5px, calc(6.5px * var(--doc-density, 1) * var(--doc-scale, 1))))",
    fontSize: "calc(8.5pt * var(--doc-scale, 1))",
    lineHeight: "calc(1.22 * var(--doc-scale, 1))",
  };
}

function itemHeadingFontStyle(item: DocumentItemValues): CSSProperties & { "--item-heading-pt": string } {
  return {
    "--item-heading-pt": `${item.headingFontSize ?? 9.5}pt`,
    fontSize: "calc(var(--item-heading-pt, 9.5pt) * var(--doc-scale, 1))",
    lineHeight: "1.25",
  };
}

function itemDescriptionFontStyle(item: DocumentItemValues): CSSProperties & { "--item-desc-pt": string } {
  return {
    "--item-desc-pt": `${item.descriptionFontSize ?? 8.5}pt`,
    fontSize: "calc(var(--item-desc-pt, 8.5pt) * var(--doc-scale, 1))",
    lineHeight: "1.24",
  };
}

const documentDensitySectionGap = "calc(1px * var(--doc-density, 1))";
type ItemFontField = "headingFontSize" | "descriptionFontSize";

export function DocumentFontControls({
  value,
  onChange,
}: {
  value: DocumentFontSettings;
  onChange: (next: DocumentFontSettings) => void;
}) {
  const sections: Array<{ key: keyof DocumentFontSettings; label: string }> = [
    { key: "header", label: "Header" },
    { key: "billTo", label: "Bill To" },
    { key: "shipTo", label: "Ship To" },
    { key: "table", label: "Table / Items" },
    { key: "totalsNotes", label: "Totals / Notes" },
  ];
  const applyFont = (key: keyof DocumentFontSettings, font: DocumentFontFamily) => {
    onChange({ ...value, [key]: font });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Document Fonts</span>
      {sections.map(({ key, label }) => (
        <label key={key} className="flex items-center gap-1 text-[10px] font-semibold text-slate-600">
          <span>{label}</span>
          <select
            aria-label={`${label} font`}
            value={value[key]}
            onChange={(event) => applyFont(key, event.target.value as DocumentFontFamily)}
            className="h-7 max-w-32 rounded border border-slate-300 bg-white px-1.5 text-[10px]"
          >
            {documentFontChoices.map((choice) => (
              <option key={choice.value} value={choice.value}>{choice.label}</option>
            ))}
          </select>
        </label>
      ))}
      <button
        type="button"
        onClick={() => onChange({
          header: value.fullDocument,
          billTo: value.fullDocument,
          shipTo: value.fullDocument,
          table: value.fullDocument,
          totalsNotes: value.fullDocument,
          fullDocument: value.fullDocument,
        })}
        className="rounded-md border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
      >
        Apply to All
      </button>
      <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-600">
        <span>Full Document</span>
        <select
          aria-label="Full document font"
          value={value.fullDocument}
          onChange={(event) => onChange({ ...value, fullDocument: event.target.value as DocumentFontFamily })}
          className="h-7 max-w-32 rounded border border-slate-300 bg-white px-1.5 text-[10px]"
        >
          {documentFontChoices.map((choice) => (
            <option key={choice.value} value={choice.value}>{choice.label}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function AllItemsFontControls({
  items,
  onApplyFontSize,
}: {
  items: Array<Pick<DocumentItemValues, ItemFontField>>;
  onApplyFontSize: (field: ItemFontField, value: number) => void;
}) {
  const controls: Array<{ field: ItemFontField; label: string; sizes: number[]; defaultSize: number }> = [
    { field: "headingFontSize", label: "Heading", sizes: headingFontSizes, defaultSize: 9.5 },
    { field: "descriptionFontSize", label: "Desc", sizes: descriptionFontSizes, defaultSize: 8.5 },
  ];

  return (
    <div aria-label="All Items Font" className="flex flex-wrap items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1">
      <span className="text-[10px] font-semibold text-slate-600">All Items Font</span>
      {controls.map(({ field, label, sizes, defaultSize }) => {
        const values = items.map((item) => item[field] ?? defaultSize);
        const currentSize = values[0] ?? defaultSize;
        const isUniform = values.every((size) => size === currentSize);
        const selectedIndex = sizes.indexOf(isUniform ? currentSize : defaultSize);
        const controlIndex = selectedIndex >= 0 ? selectedIndex : sizes.findIndex((size) => size >= (isUniform ? currentSize : defaultSize));
        const safeIndex = controlIndex >= 0 ? controlIndex : sizes.length - 1;
        return (
          <label key={field} className="flex items-center gap-1">
            <span className="text-[10px] font-medium text-slate-600">{label}:</span>
            <button type="button" aria-label={`Decrease all item ${label.toLowerCase()} font size`} title={`Decrease all item ${label.toLowerCase()} font size`} onClick={() => onApplyFontSize(field, sizes[Math.max(0, safeIndex - 1)])} className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100">A-</button>
            <select aria-label={`All items ${label.toLowerCase()} font size`} title={`Set all item ${label.toLowerCase()} font size`} value={isUniform ? String(currentSize) : "mixed"} onChange={(event) => onApplyFontSize(field, Number(event.target.value))} className="h-7 rounded border border-slate-300 bg-white px-1 text-[10px] text-slate-700">
              {!isUniform && <option value="mixed" disabled>Mixed</option>}
              {sizes.map((size) => <option key={size} value={size}>{size}pt</option>)}
            </select>
            <button type="button" aria-label={`Increase all item ${label.toLowerCase()} font size`} title={`Increase all item ${label.toLowerCase()} font size`} onClick={() => onApplyFontSize(field, sizes[Math.min(sizes.length - 1, safeIndex + 1)])} className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100">A+</button>
          </label>
        );
      })}
    </div>
  );
}

function newId() {
  return `col-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useDocumentColumnSettings(companyId: number, documentType: DocumentType): DocumentColumnSettingsState {
  const [settings, setSettings] = useState<DocumentColumnSettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!companyId) {
      return () => { active = false; };
    }
    queueMicrotask(() => {
      if (active) {
        setLoading(true);
        setError("");
      }
    });
    fetch(`/api/document-columns?companyId=${companyId}&documentType=${documentType}`, { cache: "no-store" })
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) throw new Error((data as { error?: string }).error || "Column layouts could not be loaded.");
        return data as DocumentColumnSettings;
      })
      .then((data) => { if (active) setSettings(data); })
      .catch(() => {
        if (active) {
          setSettings(defaultDocumentColumnSettings(companyId, documentType));
          setError("");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId, documentType]);

  const layout = useMemo(
    () => activeDocumentColumnLayout(settings, companyId, documentType),
    [settings, companyId, documentType]
  );

  const save = async () => {
    if (!settings || !companyId) throw new Error("Select a company before saving column settings.");
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/document-columns", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error((data as { error?: string }).error || "Column layouts could not be saved.");
      setSettings(data as DocumentColumnSettings);
    } catch (saveError) {
      console.error(saveError);
      const message = saveError instanceof Error ? saveError.message : "Column layouts could not be saved.";
      setError(message);
      throw saveError;
    } finally {
      setSaving(false);
    }
  };

  return { settings, layout, loading, saving, error, setSettings, save };
}

type ColumnSettingsProps = DocumentColumnSettingsState & {
  companyId: number;
};

export function DocumentColumnSettingsButton({
  companyId,
  settings,
  layout,
  loading,
  saving,
  error,
  setSettings,
  save,
}: ColumnSettingsProps) {
  const [open, setOpen] = useState(false);
  const [newColumnName, setNewColumnName] = useState("");
  const [newColumnType, setNewColumnType] = useState<DocumentColumnType>("Text");
  const [newColumnOptions, setNewColumnOptions] = useState("");
  const [newLayoutName, setNewLayoutName] = useState("");
  const [notice, setNotice] = useState("");

  if (!companyId) return null;
  const activeLayoutEntry = settings?.companyId === companyId
    ? settings.layouts.find((entry) => entry.id === layout.id)
    : undefined;
  const activeLayout = activeLayoutEntry
    ? { ...activeLayoutEntry, columns: layout.columns }
    : undefined;
  if (!settings || !activeLayout) {
    return <span className="text-xs text-slate-500">{loading ? "Loading column layouts..." : error || "Column layouts unavailable."}</span>;
  }

  const updateSettings = (updater: (current: DocumentColumnSettings) => DocumentColumnSettings) => {
    setSettings((current) => current ? updater(current) : current);
    setNotice("");
  };

  const updateActiveLayout = (updater: (current: DocumentColumnLayout) => DocumentColumnLayout) => {
    updateSettings((current) => ({
      ...current,
      layouts: current.layouts.map((entry) => entry.id === current.activeLayoutId
        ? { ...updater({ ...entry, columns: activeLayout.columns }), columnsCustomized: true }
        : entry),
    }));
  };

  const updateColumn = (columnId: string, updater: (column: DocumentColumn) => DocumentColumn) => {
    updateActiveLayout((current) => ({
      ...current,
      columns: current.columns.map((column) => column.id === columnId ? updater(column) : column),
    }));
  };

  const addColumn = () => {
    const label = newColumnName.trim();
    if (!label) {
      setNotice("Enter a name for the new column.");
      return;
    }
    if (label.toLowerCase().startsWith("discount")) {
      setNotice("Discount columns are no longer supported.");
      return;
    }
    if (activeLayout.columns.length >= 30) {
      setNotice("A layout can contain up to 30 columns.");
      return;
    }
    const column: DocumentColumn = {
      id: newId(),
      label,
      type: newColumnType,
      custom: true,
      visibleInForm: true,
      visibleInPdf: true,
      visibleInPrint: true,
      options: newColumnType === "Dropdown"
        ? newColumnOptions.split(",").map((option) => option.trim()).filter(Boolean)
        : [],
      affectsTotals: false,
    };
    if (column.type === "Dropdown" && column.options.length === 0) {
      setNotice("Add at least one option for a dropdown column.");
      return;
    }
    updateActiveLayout((current) => ({ ...current, columns: [...current.columns, column] }));
    setNewColumnName("");
    setNewColumnOptions("");
  };

  const addLayout = () => {
    const name = newLayoutName.trim();
    if (!name || settings.layouts.length >= 20) {
      setNotice(name ? "A company can have up to 20 named layouts per document type." : "Enter a name for the layout.");
      return;
    }
    const nextLayout = {
      id: newId(),
      name,
      columns: activeLayout.columns.map((column) => ({ ...column, options: [...column.options] })),
      columnsCustomized: true,
    };
    updateSettings((current) => ({
      ...current,
      activeLayoutId: nextLayout.id,
      layouts: [...current.layouts, nextLayout],
    }));
    setNewLayoutName("");
  };

  const moveColumn = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= activeLayout.columns.length) return;
    updateActiveLayout((current) => {
      const columns = [...current.columns];
      [columns[index], columns[target]] = [columns[target], columns[index]];
      return { ...current, columns };
    });
  };

  const restoreDefaults = () => {
    updateSettings((current) => ({
      ...current,
      defaultLayoutId: current.activeLayoutId,
      layouts: current.layouts.map((entry) => entry.id === current.activeLayoutId
        ? { ...entry, columns: defaultDocumentColumnSettings(companyId, current.documentType).layouts[0].columns, columnsCustomized: true }
        : entry),
    }));
    setNotice("Default columns restored in the selected layout. Save to apply them.");
  };

  const setDefaultLayout = () => {
    updateSettings((current) => ({ ...current, defaultLayoutId: current.activeLayoutId }));
    setNotice("Selected layout is now the default. Save to keep the change.");
  };

  const deleteLayout = () => {
    if (activeLayout.id === settings.defaultLayoutId || settings.layouts.length === 1) {
      setNotice("The default layout cannot be removed.");
      return;
    }
    const next = settings.layouts.find((entry) => entry.id !== activeLayout.id)!;
    updateSettings((current) => ({
      ...current,
      activeLayoutId: next.id,
      layouts: current.layouts.filter((entry) => entry.id !== activeLayout.id),
    }));
  };

  const saveSettings = async () => {
    try {
      await save();
      setNotice("Column layout saved.");
    } catch {
      setNotice("");
    }
  };

  const previewColumns = activeLayout.columns.filter((column) => column.visibleInForm && !isDiscountDocumentColumn(column));
  const removeAllColumns = () => {
    if (!window.confirm(`Remove every column from the "${activeLayout.name}" layout? Documents using this layout will show an empty columns state.`)) return;
    updateActiveLayout((current) => ({ ...current, columns: [] }));
  };

  return (
    <>
      <button type="button" className={buttonClass} onClick={() => setOpen(true)}>
        Customize Columns
      </button>
      {open && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-3 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="column-settings-title" className="max-h-[94vh] w-full max-w-6xl overflow-y-auto rounded-xl bg-white shadow-2xl">
          <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
            <div>
              <h2 id="column-settings-title" className="text-lg font-bold">Customize Columns</h2>
              <p className="text-xs text-slate-500">Saved separately for this company and document type.</p>
            </div>
            <button type="button" className={buttonClass} onClick={() => setOpen(false)}>Close</button>
          </header>
          <div className="space-y-5 p-5">
            <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto_auto]">
              <label><span className="mb-1 block text-xs font-semibold">Named layout</span><select className={inputClass} value={activeLayout.id} onChange={(event) => updateSettings((current) => ({ ...current, activeLayoutId: event.target.value }))}>{settings.layouts.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}{entry.id === settings.defaultLayoutId ? " · Default" : ""}</option>)}</select></label>
              <label><span className="mb-1 block text-xs font-semibold">Rename selected layout</span><input className={inputClass} value={activeLayout.name} maxLength={60} onChange={(event) => updateActiveLayout((current) => ({ ...current, name: event.target.value }))} /></label>
              <button type="button" className={`${buttonClass} self-end`} onClick={setDefaultLayout}>Set as Default</button>
              <button type="button" className={`${buttonClass} self-end text-red-700`} disabled={activeLayout.id === settings.defaultLayoutId || settings.layouts.length === 1} onClick={deleteLayout}>Remove Layout</button>
            </div>
            <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
              <label><span className="mb-1 block text-xs font-semibold">Save current columns as layout</span><input className={inputClass} placeholder="e.g. Bank Branding" value={newLayoutName} maxLength={60} onChange={(event) => setNewLayoutName(event.target.value)} /></label>
              <div className="hidden md:block" />
              <button type="button" className={`${buttonClass} self-end`} onClick={addLayout}>Save As New Layout</button>
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[1150px] text-left text-xs">
                <thead className="bg-slate-50 uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">Order</th><th className="px-3 py-3">Column name</th><th className="px-3 py-3">Type</th><th className="px-3 py-3">Form</th><th className="px-3 py-3">PDF</th><th className="px-3 py-3">Print</th><th className="px-3 py-3">Options / Info</th><th className="px-3 py-3">Manage</th></tr></thead>
                <tbody>{activeLayout.columns.length === 0
                  ? <tr><td colSpan={8} className="border-t border-slate-100 px-3 py-5 text-center text-slate-600">No columns in this layout. Add a column below or restore the defaults.</td></tr>
                  : activeLayout.columns.map((column, index) => <tr key={column.id} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-3 py-2"><button type="button" aria-label={`Move ${column.label} up`} disabled={index === 0} onClick={() => moveColumn(index, -1)} className="px-1 text-slate-600 disabled:opacity-30">↑</button><button type="button" aria-label={`Move ${column.label} down`} disabled={index === activeLayout.columns.length - 1} onClick={() => moveColumn(index, 1)} className="px-1 text-slate-600 disabled:opacity-30">↓</button></td>
                  <td className="px-3 py-2"><input className={inputClass} maxLength={80} value={column.label} onChange={(event) => {
                    if (event.target.value.trim().toLowerCase().startsWith("discount")) {
                      setNotice("Discount columns are no longer supported.");
                      return;
                    }
                    updateColumn(column.id, (entry) => ({ ...entry, label: event.target.value }));
                  }} /></td>
                  <td className="px-3 py-2"><select className={inputClass} disabled={!column.custom} value={column.type} onChange={(event) => updateColumn(column.id, (entry) => ({ ...entry, type: event.target.value as DocumentColumnType, options: event.target.value === "Dropdown" ? entry.options : [] }))}>{documentColumnTypes.map((type) => <option key={type}>{type}</option>)}</select></td>
                  {(["visibleInForm", "visibleInPdf", "visibleInPrint"] as const).map((surface) => <td key={surface} className="px-3 py-2 text-center"><input aria-label={`${column.label} ${surface.replace("visibleIn", "")}`} type="checkbox" checked={column[surface]} onChange={(event) => updateColumn(column.id, (entry) => ({ ...entry, [surface]: event.target.checked }))} /></td>)}
                  <td className="max-w-56 px-3 py-2">{column.type === "Dropdown" && column.custom ? <input className={inputClass} placeholder="Option 1, Option 2" value={column.options.join(", ")} onChange={(event) => updateColumn(column.id, (entry) => ({ ...entry, options: event.target.value.split(",").map((option) => option.trim()).filter(Boolean).slice(0, 50) }))} /> : column.affectsTotals ? <span className="text-emerald-700">Calculated item amount feeds subtotal and GST.</span> : column.custom ? <span className="text-slate-500">Informational only; does not change totals.</span> : <span className="text-slate-500">Built-in document field</span>}</td>
                  <td className="px-3 py-2"><button type="button" className="font-semibold text-red-700 hover:underline" onClick={() => updateActiveLayout((current) => ({ ...current, columns: current.columns.filter((entry) => entry.id !== column.id) }))}>Remove</button></td>
                </tr>)}</tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">{activeLayout.columns.length} column{activeLayout.columns.length === 1 ? "" : "s"} in this layout.</p>
              <button type="button" className={`${buttonClass} text-red-700`} disabled={activeLayout.columns.length === 0} onClick={removeAllColumns}>Remove All Columns</button>
            </div>
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 md:grid-cols-[1fr_1fr_2fr_auto]">
              <label><span className="mb-1 block text-xs font-semibold">New column name</span><input className={inputClass} value={newColumnName} maxLength={80} onChange={(event) => setNewColumnName(event.target.value)} /></label>
              <label><span className="mb-1 block text-xs font-semibold">Column type</span><select className={inputClass} value={newColumnType} onChange={(event) => setNewColumnType(event.target.value as DocumentColumnType)}>{documentColumnTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
              {newColumnType === "Dropdown" ? <label><span className="mb-1 block text-xs font-semibold">Dropdown options</span><input className={inputClass} placeholder="Option 1, Option 2" value={newColumnOptions} onChange={(event) => setNewColumnOptions(event.target.value)} /></label> : <p className="self-end text-xs text-slate-500">Custom values are informational and do not alter document totals.</p>}
              <button type="button" className={`${buttonClass} self-end`} onClick={addColumn}>Add Column</button>
            </div>
            <div className="overflow-x-auto rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="mb-2 text-xs font-semibold text-amber-900">Live form preview</p>
              <table className="min-w-full text-left text-xs"><thead><tr>{previewColumns.map((column) => <th key={column.id} className="whitespace-nowrap px-2 py-2">{column.id === "quantity" && column.label === "SQ.FT / QTY" ? "Total Sq.ft / Qty" : column.label}</th>)}</tr></thead><tbody><tr>{previewColumns.map((column) => <td key={column.id} className="whitespace-nowrap px-2 py-2 text-slate-700">{previewValue(column)}</td>)}</tr></tbody></table>
              {previewColumns.length === 0 && <p className="text-xs text-slate-600">No columns are set to appear in the form.</p>}
            </div>
            {(notice || error) && <p role="status" className={`text-sm ${error ? "text-red-700" : "text-slate-600"}`}>{error || notice}</p>}
            <footer className="flex flex-wrap justify-between gap-3 border-t border-slate-200 pt-4">
              <button type="button" className={buttonClass} onClick={restoreDefaults}>Restore Default Columns</button>
              <div className="flex gap-2"><button type="button" className={buttonClass} disabled={saving} onClick={saveSettings}>{saving ? "Saving..." : "Save Layout"}</button><button type="button" className="rounded-md bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800" onClick={() => setOpen(false)}>Done</button></div>
            </footer>
          </div>
        </section>
      </div>}
    </>
  );
}

function previewValue(column: DocumentColumn) {
  if (column.custom) return column.type === "Calculated Amount" ? "₹1,44,550.00" : "Custom value";
  const samples: Record<string, string> = {
    description: "LED display panel",
    unit: "Sq.ft",
    quantity: "350",
    rate: "₹350.00",
    gst: "18%",
    amount: "₹1,44,550.00",
  };
  return samples[column.id] ?? "—";
}

type DocumentItemTableProps = {
  layout: DocumentColumnLayout;
  items: EditableDocumentItem[];
  products: ProductOption[];
  currency: (value: number) => string;
  documentType: DocumentType;
  globalDiscountPercent?: number;
  preserveLineValues?: boolean;
  onProductChange: (itemId: number, productId: string) => void;
  onAddProduct?: (itemId: number) => void;
  onInsertAfter: (itemId: number, newItemId: number) => void;
  onProductDescriptionChange: (itemId: number, value: string) => void;
  onItemFontSizeChange: (itemId: number, field: "headingFontSize" | "descriptionFontSize", value: number) => void;
  onApplyItemFontSizesToAll: (itemId: number) => void;
  onUnitChange: (itemId: number, value: string) => void;
  onSizeFieldChange: (itemId: number, field: ItemSizeField, value: string) => void;
  onRemoveSize: (itemId: number) => void;
  onFieldChange: (itemId: number, field: "quantity" | "rate" | "gstRate", value: string) => void;
  onCustomValueChange: (itemId: number, columnId: string, value: string) => void;
  onRemove: (itemId: number) => void;
  taxMode: DocumentTaxMode;
};

export function DocumentItemTable({
  layout,
  items,
  products,
  currency,
  documentType,
  globalDiscountPercent = 0,
  preserveLineValues = false,
  onProductChange,
  onAddProduct,
  onInsertAfter,
  onProductDescriptionChange,
  onItemFontSizeChange,
  onApplyItemFontSizesToAll,
  onUnitChange,
  onSizeFieldChange,
  onRemoveSize,
  onFieldChange,
  onCustomValueChange,
  onRemove,
  taxMode,
}: DocumentItemTableProps) {
  const [descriptionFocusRequests, setDescriptionFocusRequests] = useState<Record<number, number>>({});
  const [productFocusItemId, setProductFocusItemId] = useState<number | null>(null);
  const [customUnitSelected, setCustomUnitSelected] = useState<Record<number, boolean>>({});
  const [expandedSizeRows, setExpandedSizeRows] = useState<Record<number, boolean>>({});
  const [expandedQuantityRows, setExpandedQuantityRows] = useState<Record<number, boolean>>({});
  const productSelectRefs = useRef<Record<number, HTMLSelectElement | null>>({});
  const nextItemId = useRef(0);
  const columns = layout.columns.filter((column) => column.visibleInForm
    && !isDiscountDocumentColumn(column)
    && (taxMode !== "without-gst" || (column.id !== "gst" && column.type !== "GST (%)")));
  const hasAmountColumn = columns.some((column) => column.id === "amount");
  useEffect(() => {
    if (productFocusItemId === null || !items.some((item) => item.id === productFocusItemId)) return;
    const productSelect = productSelectRefs.current[productFocusItemId];
    if (!productSelect) return;
    productSelect.focus();
    setProductFocusItemId(null);
  }, [items, productFocusItemId]);

  const insertItemAfter = (itemId: number) => {
    const largestItemId = items.reduce((largest, item) => Math.max(largest, item.id), 0);
    const newItemId = Math.max(largestItemId + 1, nextItemId.current + 1);
    nextItemId.current = newItemId;
    onInsertAfter(itemId, newItemId);
    setProductFocusItemId(newItemId);
  };
  const discounts = allocateDiscountAmounts(items.map((item) => grossItemAmount(item.quantity, item.rate)), globalDiscountPercent);
  const calculated = (item: EditableDocumentItem, index: number) => {
    const gross = grossItemAmount(item.quantity, item.rate);
    const discount = documentType === "quotation"
      ? discounts[index] ?? 0
      : preserveLineValues
        ? roundItemAmount(Number(item.discountAmount ?? 0))
        : roundItemAmount(gross * Number(item.discountPercent ?? 0) / 100);
    const taxable = roundItemAmount(gross - discount);
    const tax = taxMode === "without-gst"
      ? 0
      : preserveLineValues && documentType === "invoice"
        ? roundItemAmount(Number(item.taxAmount ?? 0))
        : roundItemAmount(taxable * Number(item.gstRate ?? 0) / 100);
    return { discount, taxable, tax, total: roundItemAmount(taxable + tax) };
  };

  const sortedProducts = [...products].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
  const formColumnWidths: Record<string, string> = {
    size: "120px",
    unit: "82px",
    quantity: "68px",
    rate: "92px",
    gst: "64px",
    amount: "auto",
  };
  const fixedFormWidth = columns
    .filter((column) => column.id !== "description" && column.id !== "amount")
    .reduce((width, column) => width + Number.parseInt(formColumnWidths[column.id] ?? "110px", 10), 24);
  const formColumnWidth = (column: DocumentColumn) => column.id === "description"
    ? `calc(100% - ${fixedFormWidth}px)`
    : formColumnWidths[column.id] ?? (column.custom ? "110px" : undefined);

  if (columns.length === 0) {
    return <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">No item columns are configured. Use Customize Columns to add columns before editing item details.</p>;
  }

  return <div className="rounded-lg border border-slate-200 md:overflow-x-auto"><table className="block w-full min-w-0 md:table md:min-w-[980px] md:table-auto"><colgroup className="hidden md:table-column-group">{columns.map((column) => <col key={column.id} style={{ width: formColumnWidth(column) }} />)}<col style={{ width: "24px" }} /></colgroup><thead className="hidden bg-slate-50 md:table-header-group"><tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">{columns.map((column) => <th key={column.id} className={`${column.id === "quantity" || column.id === "rate" ? "leading-tight text-center" : "whitespace-nowrap"} px-1.5 py-2`}>{column.id === "quantity" && column.label === "SQ.FT / QTY" ? <span className="block leading-tight text-center">SQ.FT<br />/ QTY</span> : column.id === "rate" && column.label === "Rate / Sq.ft or Unit" ? <span className="block leading-tight text-center">RATE<br />/ UNIT</span> : documentColumnLabel(column, items)}</th>)}<th className="w-6 px-1 py-2"><span className="sr-only">Actions</span></th></tr></thead><tbody className="flex flex-col gap-2.5 md:table-row-group md:gap-0">{items.map((item, index) => {
    const amounts = calculated(item, index);
    const sizeValues = itemSizeValues(item);
    const showSizeEditor = Boolean(item.width || item.height || item.size || expandedSizeRows[item.id]);
    const showQuantityEditor = sizeValues.pieces > 1 || Boolean(item.piecesExplicit) || expandedQuantityRows[item.id] === true;
    return <tr key={item.id} className="grid grid-cols-2 gap-2.5 rounded-lg border border-slate-100 bg-white p-2.5 align-middle md:table-row md:gap-0 md:rounded-none md:border-0 md:border-t md:bg-transparent md:p-0">{columns.map((column) => {
      if (column.custom) {
        if (["Unit", "Quantity", "Total Sq.ft", "Rate per Sq.ft", "Rate per Unit", "GST (%)", "Calculated Amount"].includes(column.type)) {
          const itemValues = { ...item, discountAmount: amounts.discount, taxableAmount: amounts.taxable, taxAmount: amounts.tax };
          return <td key={column.id} className="whitespace-nowrap px-3 py-2 text-right text-sm">{documentColumnValue(column, itemValues, currency)}</td>;
        }
        const numberType = ["Number", "Quantity", "Total Sq.ft", "Rate per Sq.ft", "Rate per Unit", "GST (%)"].includes(column.type);
        return <td key={column.id} className="block min-w-0 px-0 py-0 md:table-cell md:min-w-32 md:px-3 md:py-2"><span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 md:hidden">{column.label}</span>{column.type === "Dropdown"
          ? <select aria-label={column.label} className={`${inputClass} text-base sm:text-sm`} value={item.customValues?.[column.id] ?? ""} onChange={(event) => onCustomValueChange(item.id, column.id, event.target.value)}><option value="">Select</option>{column.options.map((option) => <option key={option}>{option}</option>)}</select>
          : <input aria-label={column.label} className={`${inputClass} text-base sm:text-sm`} type={column.type === "Date" ? "date" : numberType ? "number" : "text"} step={numberType ? "0.01" : undefined} value={item.customValues?.[column.id] ?? ""} onChange={(event) => onCustomValueChange(item.id, column.id, event.target.value)} />}</td>;
      }

      switch (column.id) {
        case "description": {
          const selectedProduct = products.find((product) => String(product.id) === String(item.productId));
          const productDescriptionSource = itemDescriptionForDocument(
            item.productDescription,
            selectedProduct?.description,
            item.productDescriptionEdited
          );
          const productDescription = renderProductDescriptionHtml(productDescriptionSource);
          return <td key={column.id} className="col-span-2 block min-w-0 px-0 py-0 md:table-cell md:col-span-1 md:px-2 md:py-2">
            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 md:hidden">{documentColumnLabel(column, items)}</span>
            <select ref={(element) => { productSelectRefs.current[item.id] = element; }} aria-label={column.label} value={item.productId ?? ""} onChange={(event) => {
              const productId = event.target.value;
              if (productId === "__add_new_product__") {
                onAddProduct?.(item.id);
                return;
              }
              const product = sortedProducts.find((entry) => String(entry.id) === productId);
              setCustomUnitSelected((current) => ({ ...current, [item.id]: false }));
              if (!product?.description?.trim()) {
                setDescriptionFocusRequests((current) => ({ ...current, [item.id]: (current[item.id] ?? 0) + 1 }));
              }
              onProductChange(item.id, productId);
            }} style={{ fontSize: `${item.headingFontSize ?? 9.5}pt` }} className={`${inputClass} min-w-0 text-base sm:text-sm`}>
              <option value="">Choose product or service</option>
              {onAddProduct && <option value="__add_new_product__">+ Add New Product</option>}
              {item.productId && !products.some((product) => product.id === item.productId) && <option value={item.productId}>{item.productName} (saved snapshot)</option>}
              {sortedProducts.filter((product) => product.active !== false).map((product) => <option key={product.id} value={product.id}>{product.name}{product.category ? ` · ${product.category}` : ""}</option>)}
            </select>
            {onAddProduct && <button type="button" onClick={() => onAddProduct(item.id)} className="mt-1 text-xs font-semibold text-amber-700 hover:text-amber-900">+ New Item</button>}
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <span className="mr-0.5 text-[10px] font-medium text-slate-500">Heading</span>
              <button type="button" aria-label="Decrease heading font size" title="Decrease heading font size" onClick={() => onItemFontSizeChange(item.id, "headingFontSize", Math.max(8, (item.headingFontSize ?? 9.5) - 0.5))} className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100">A-</button>
              <select aria-label="Heading font size" title="Heading font size" value={item.headingFontSize ?? 9.5} onChange={(event) => onItemFontSizeChange(item.id, "headingFontSize", Number(event.target.value))} className="h-7 rounded border border-slate-300 bg-white px-1 text-[10px] text-slate-700">
                {headingFontSizes.map((size) => <option key={size} value={size}>{size}pt</option>)}
              </select>
              <button type="button" aria-label="Increase heading font size" title="Increase heading font size" onClick={() => onItemFontSizeChange(item.id, "headingFontSize", Math.min(12, (item.headingFontSize ?? 9.5) + 0.5))} className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100">A+</button>
              <button type="button" title="Apply this Heading & Description font size to all items in this document" onClick={() => onApplyItemFontSizesToAll(item.id)} className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800 hover:bg-amber-100">Apply to All</button>
            </div>
            <ItemDescriptionEditor
              value={productDescription}
              focusRequest={descriptionFocusRequests[item.id] ?? 0}
              descriptionFontSize={item.descriptionFontSize ?? 8.5}
              onDescriptionFontSizeChange={(fontSize) => onItemFontSizeChange(item.id, "descriptionFontSize", fontSize)}
              onChange={(value) => onProductDescriptionChange(item.id, value)}
            />
          </td>;
        }
        case "size": return <td key={column.id} className="block min-w-0 px-0 py-0 md:table-cell md:px-1.5 md:py-2">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 md:hidden">{documentColumnLabel(column, items)}</span>
          <div className="flex flex-wrap gap-2">
            {!showSizeEditor && <button
              type="button"
              onClick={() => setExpandedSizeRows((current) => ({ ...current, [item.id]: true }))}
              className="rounded-md border border-dashed border-slate-300 px-2.5 py-1.5 text-xs text-slate-600 hover:border-slate-500"
            >+ Size</button>}
            {!showQuantityEditor && <button
              type="button"
              onClick={() => {
                setExpandedQuantityRows((current) => ({ ...current, [item.id]: true }));
                onSizeFieldChange(item.id, "piecesExplicit", "true");
              }}
              className="rounded-md border border-dashed border-slate-300 px-2.5 py-1.5 text-xs text-slate-600 hover:border-slate-500"
            >+ Qty</button>}
          </div>
          {showSizeEditor && <div className="mt-1 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2">
            <div className="flex items-center gap-1">
              <input
                aria-label="Width"
                type="number"
                min="0"
                step="any"
                value={sizeValues.width}
                onChange={(event) => onSizeFieldChange(item.id, "width", event.target.value)}
                className="w-12 min-w-[48px] rounded-md border border-slate-300 bg-white px-1 py-1.5 text-center text-base outline-none focus:border-amber-500 sm:text-sm"
                placeholder="W"
              />
              <span aria-hidden="true" className="text-slate-500">×</span>
              <input
                aria-label="Height"
                type="number"
                min="0"
                step="any"
                value={sizeValues.height}
                onChange={(event) => onSizeFieldChange(item.id, "height", event.target.value)}
                className="w-12 min-w-[48px] rounded-md border border-slate-300 bg-white px-1 py-1.5 text-center text-base outline-none focus:border-amber-500 sm:text-sm"
                placeholder="H"
              />
            </div>
            <div className="flex items-center gap-1">
              <select
                aria-label="Size unit"
                value={sizeValues.sizeUnit}
                onChange={(event) => onSizeFieldChange(item.id, "sizeUnit", event.target.value)}
                className="w-16 rounded-md border border-slate-300 bg-white px-1 py-1 text-xs outline-none focus:border-amber-500"
              >
                <option value="Ft">Ft</option>
                <option value="Inch">Inch</option>
                <option value="mm">mm</option>
              </select>
              <button
                type="button"
                aria-label="Remove size"
                onClick={() => {
                  setExpandedSizeRows((current) => ({ ...current, [item.id]: false }));
                  onRemoveSize(item.id);
                }}
                className="rounded border border-slate-300 px-2 py-1 text-sm leading-none text-slate-500 hover:bg-white hover:text-slate-800"
              >×</button>
            </div>
          </div>}
          {showQuantityEditor && <div className="mt-2 flex items-center gap-2">
            <label htmlFor={`item-qty-${item.id}`} className="text-xs font-medium text-slate-600">Qty:</label>
            <input
              id={`item-qty-${item.id}`}
              aria-label="Pieces"
              type="number"
              min="1"
              step="1"
              value={sizeValues.pieces}
              onChange={(event) => onSizeFieldChange(item.id, "pieces", event.target.value)}
              className="min-w-[60px] rounded-md border border-slate-300 bg-white px-2 py-1 text-center text-base outline-none focus:border-amber-500 sm:text-sm"
            />
            <button
              type="button"
              aria-label="Remove quantity"
              onClick={() => {
                setExpandedQuantityRows((current) => ({ ...current, [item.id]: false }));
                onSizeFieldChange(item.id, "pieces", "1");
                onSizeFieldChange(item.id, "piecesExplicit", "false");
              }}
              className="rounded border border-slate-300 px-2 py-1 text-sm leading-none text-slate-500 hover:bg-slate-50 hover:text-slate-800"
            >×</button>
          </div>}
        </td>;
        case "unit": return <td key={column.id} className="block min-w-0 px-0 py-0 md:table-cell md:w-[82px] md:min-w-[82px] md:shrink-0 md:px-1 md:py-2">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 md:hidden">{documentColumnLabel(column, items)}</span>
          <select
            aria-label="Unit"
            className={`${inputClass} w-full min-w-[82px] text-base sm:text-sm md:shrink-0`}
            value={customUnitSelected[item.id] || isCustomDocumentUnit(item.unit) ? customUnitOptionValue : documentUnitSelectValue(item.unit)}
            onChange={(event) => {
              const isCustom = event.target.value === customUnitOptionValue;
              setCustomUnitSelected((current) => ({ ...current, [item.id]: isCustom }));
              onUnitChange(item.id, documentUnitFromSelection(item.unit, event.target.value));
            }}
          >
            <option value="">Select unit</option>
            {documentUnitOptions.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
            <option value={customUnitOptionValue}>Custom...</option>
          </select>
          {(customUnitSelected[item.id] || isCustomDocumentUnit(item.unit)) && (
            <input
              aria-label="Custom unit"
              className={`${inputClass} mt-2 text-base sm:text-sm`}
              type="text"
              required
              value={item.unit}
              onChange={(event) => onUnitChange(item.id, event.target.value)}
              placeholder="Enter custom unit (e.g., Set, Box, Rft, Pair)"
            />
          )}
        </td>;
        case "quantity": return <td key={column.id} className="block min-w-0 px-0 py-0 md:table-cell md:w-[68px] md:min-w-[68px] md:shrink-0 md:px-1 md:py-2"><span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 md:hidden">{documentColumnLabel(column, [item])}</span><input aria-label={documentColumnLabel(column, [item])} type="number" min="0.01" step="any" required value={item.quantity} onChange={(event) => onFieldChange(item.id, "quantity", event.target.value)} className={`${inputClass} min-w-[68px] w-full px-2 text-base text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none sm:text-sm md:w-[68px] md:shrink-0`} /></td>;
        case "rate": return <td key={column.id} className="block min-w-0 px-0 py-0 md:table-cell md:w-[92px] md:min-w-[92px] md:shrink-0 md:px-1 md:py-2"><span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 md:hidden">{documentColumnLabel(column, [item])}</span><input aria-label={documentColumnLabel(column, [item])} type="number" min="0" step="any" value={item.rate} onChange={(event) => onFieldChange(item.id, "rate", event.target.value)} className={`${inputClass} min-w-[92px] w-full px-2 text-base text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none sm:text-sm md:w-[92px] md:shrink-0`} /></td>;
        case "gst": return <td key={column.id} className="block min-w-0 px-0 py-0 md:table-cell md:w-[64px] md:min-w-[64px] md:shrink-0 md:px-1 md:py-2"><span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 md:hidden">{documentColumnLabel(column, [item])}</span><input aria-label={documentColumnLabel(column, [item])} type="number" min="0" max="100" step="any" value={item.gstRate} onChange={(event) => onFieldChange(item.id, "gstRate", event.target.value)} className={`${inputClass} min-w-[64px] w-full px-2 text-base text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none sm:text-sm md:w-[64px] md:shrink-0`} /></td>;
        case "amount": return <td key={column.id} className="block min-w-0 whitespace-nowrap px-0 py-0 text-left text-base font-semibold tabular-nums md:table-cell md:px-1 md:py-2 md:text-right md:text-sm">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 md:hidden">{documentColumnLabel(column, items)}</span>
          <div className="flex flex-col items-end gap-1">
            <span className="self-start md:self-auto">{currency(amounts.total)}</span>
            <button type="button" title="Insert new item right below this row" onClick={() => insertItemAfter(item.id)} className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 hover:bg-amber-100">+ Add</button>
          </div>
        </td>;
        default: return <td key={column.id} className="px-3 py-2">{item.customValues?.[column.id] ?? ""}</td>;
      }
    })}<td className="col-span-2 flex items-center justify-end gap-2 px-0 py-0 md:table-cell md:col-span-1 md:w-6 md:px-0.5 md:py-2">
      <button type="button" aria-label={`Remove ${item.productName || "item"}`} disabled={items.length === 1} onClick={() => onRemove(item.id)} className="w-6 text-lg leading-none text-slate-400 hover:text-red-600 disabled:opacity-30">×</button>
      {!hasAmountColumn && <button type="button" title="Insert new item right below this row" onClick={() => insertItemAfter(item.id)} className="mt-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 hover:bg-amber-100">+ Add</button>}
    </td></tr>;
  })}</tbody></table></div>;
}

export type DocumentItemPreviewTableProps = {
  columns: DocumentColumn[];
  items: DocumentItemValues[];
  hasAnySize?: boolean;
  currency: (value: number) => string;
  surface: "pdf" | "print";
  templateId: string;
  taxMode: DocumentTaxMode;
  layoutVariant?: "standard" | "tally-gst-standard";
  itemIndexOffset?: number;
  leftPaddingMm?: number;
  rightPaddingMm?: number;
};

export function hasAnyDocumentItemSize(items: DocumentItemValues[]) {
  return items.some((item) => Boolean(item.size?.trim()) || Boolean(item.width) || Boolean(item.height));
}

export function DocumentItemPreviewTable({ columns, items, hasAnySize: providedHasAnySize, currency, surface, templateId, taxMode, layoutVariant = "standard", itemIndexOffset = 0, leftPaddingMm, rightPaddingMm }: DocumentItemPreviewTableProps) {
  const hasAnySize = providedHasAnySize ?? hasAnyDocumentItemSize(items);
  const template = getQuotationTemplate(templateId);
  const tableHeaderStyle: CSSProperties = {
    backgroundColor: "var(--doc-table-header-bg, #1e293b)",
    color: "var(--doc-table-header-text, #ffffff)",
    WebkitPrintColorAdjust: "exact",
    printColorAdjust: "exact",
  };
  if (layoutVariant === "tally-gst-standard") {
    return (
      <div
        className="w-full max-w-full box-border"
        style={{
          paddingLeft: leftPaddingMm ? `var(--doc-left-padding-mm, ${leftPaddingMm}mm)` : undefined,
          paddingRight: rightPaddingMm ? `var(--doc-right-padding-mm, ${rightPaddingMm}mm)` : undefined,
          marginTop: documentDensitySectionGap,
        }}
      >
        <table data-tally-gst-standard-items className="w-full max-w-full table-auto border-collapse border border-slate-500 text-[10.5px] leading-[1.28]" style={{ lineHeight: "calc(1.22 * var(--doc-scale, 1))" }}>
          <thead style={tableHeaderStyle}>
            <tr>
              <th className="w-[1%] whitespace-nowrap border border-slate-800 px-1.5 py-1.5 text-center align-top font-semibold uppercase tracking-wider" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}><span className="block leading-[1.1]">S.<br />NO.</span></th>
              <th className="w-auto border border-slate-800 px-2.5 py-1.5 text-center font-semibold uppercase tracking-wider" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>ITEMS</th>
              <th className="w-[1%] whitespace-nowrap border border-slate-800 px-1.5 py-1.5 text-right font-semibold uppercase tracking-wider" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}><span className="block leading-[1.1]">SQ.FT<br />/ QTY</span></th>
              <th className="w-[1%] whitespace-nowrap border border-slate-800 px-1.5 py-1.5 text-right font-semibold uppercase tracking-wider" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>RATE</th>
              <th className="w-[1%] whitespace-nowrap border border-slate-800 px-1.5 py-1.5 text-right font-semibold uppercase tracking-wider" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>AMOUNT</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => {
              const productDescription = renderProductDescriptionHtml(item.productDescription, true);
              const amount = Number(item.taxableAmount ?? item.amount ?? 0);
              const sizeLabel = formatItemSizeValue(item);
              const sizeValues = itemSizeValues(item);
              return (
                <tr key={index} className="text-slate-900">
                  <td className="w-[1%] whitespace-nowrap border border-slate-500 px-1.5 py-1 text-center align-top tabular-nums" style={documentPreviewCellStyle()}>{itemIndexOffset + index + 1}</td>
                  <td className="border border-slate-500 px-2.5 py-1 align-top break-words" style={documentPreviewCellStyle()}>
                    <p className="mb-0.5 font-semibold leading-snug text-slate-900" style={itemHeadingFontStyle(item)}>{item.productName || "-"}</p>
                    {sizeLabel && <p className="mt-0.5 whitespace-nowrap text-slate-600" style={{ marginTop: "calc(2px * var(--doc-density, 1))", fontSize: "calc(8.5pt * var(--doc-scale, 1))" }}>{sizeLabel}</p>}
                    {(sizeValues.pieces > 1 || item.piecesExplicit) && <span className="block whitespace-nowrap text-slate-600" style={{ fontSize: "calc(8.5pt * var(--doc-scale, 1))" }}>({sizeValues.pieces} Pcs)</span>}
                    <div data-product-description className={`mt-0.5 ${productDescriptionPreviewClass}`} style={{ ...itemDescriptionFontStyle(item), marginTop: "calc(2px * var(--doc-density, 1))" }} dangerouslySetInnerHTML={{ __html: productDescription }} />
                  </td>
                  <td className="w-[1%] whitespace-nowrap tabular-nums border border-slate-500 px-1.5 py-1 text-right align-top" style={documentPreviewCellStyle()}>
                    <span className="block">{Number(item.quantity || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 })}</span>
                    <span className="block text-slate-600">{item.unit || "-"}</span>
                  </td>
                  <td className="w-[1%] whitespace-nowrap tabular-nums border border-slate-500 px-1.5 py-1 text-right align-top" style={documentPreviewCellStyle()}>
                    <span className="block">{currency(Number(item.rate) || 0)}</span>
                    <span className="block text-slate-600">per {item.unit || "unit"}</span>
                  </td>
                  <td className="w-[1%] whitespace-nowrap tabular-nums border border-slate-500 px-1.5 py-1 text-right align-top font-semibold" style={documentPreviewCellStyle()}>{currency(amount)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  const documentColumns = documentColumnsForTemplate(columns, templateId, taxMode, surface);
  const unitColumn = documentColumns.find((column) => column.id === "unit");
  const showUnitWithQuantity = unitColumn?.label === "Unit";
  const visibleColumns = documentColumns
    .filter((column) => (column.id !== "unit" || (unitColumn !== undefined && !showUnitWithQuantity))
      && (column.id !== "size" || hasAnySize));
  if (visibleColumns.length === 0) {
    return <div className="w-full max-w-full box-border py-1" style={{ paddingLeft: leftPaddingMm ? `var(--doc-left-padding-mm, ${leftPaddingMm}mm)` : undefined, paddingRight: rightPaddingMm ? `var(--doc-right-padding-mm, ${rightPaddingMm}mm)` : undefined }}>
      <p className="py-3 text-sm text-slate-600">No columns are configured for {surface === "pdf" ? "PDF" : "print"} output.</p>
    </div>;
  }
  const layout = template.layout;
  const executiveStriped = templateId === "executive-striped";
  const architecturalMinimal = templateId === "architectural-minimal";
  const corporateDoubleFrame = templateId === "corporate-double-frame";
  const modernAccentSidebar = templateId === "modern-accent-sidebar";
  const alignmentClass = (column: DocumentColumn) => {
    if (column.id === "description") {
      return "min-w-0 text-left align-top pr-3";
    }
    if (column.id === "size") {
      return "text-center align-top";
    }
    if (column.id === "quantity") {
      return `w-[1%] whitespace-nowrap text-right align-top`;
    }
    if (column.id === "rate") {
      return `w-[1%] whitespace-nowrap text-right align-top`;
    }
    if (column.id === "gst") {
      return `w-[1%] whitespace-nowrap text-right align-top`;
    }
    if (column.id === "amount") {
      return `w-[1%] whitespace-nowrap text-right align-top font-semibold`;
    }
    const numericCustomColumn = ["Number", "Quantity", "Total Sq.ft", "Rate per Sq.ft", "Rate per Unit", "GST (%)", "Calculated Amount"].includes(column.type);
    const tallyNumericColumn = ["tally-quantity", "tally-rate", "taxable-value", "cgst-value", "sgst-value", "igst-value"].includes(column.id);
    const numericColumn = numericCustomColumn || tallyNumericColumn;
    return `align-top ${numericColumn ? "w-[1%] whitespace-nowrap text-right" : "w-auto text-left"}`;
  };
  const isNowrapColumn = (column: DocumentColumn) => ["unit", "quantity", "rate", "gst", "amount", "tally-quantity", "tally-rate", "taxable-value", "cgst-value", "sgst-value", "igst-value"].includes(column.id)
    || ["Number", "Quantity", "Total Sq.ft", "Rate per Sq.ft", "Rate per Unit", "GST (%)", "Calculated Amount"].includes(column.type);
  const spacingClass = (column: DocumentColumn) => column.id === "description" ? "pl-2 pr-2 py-1.5" : "px-1.5 py-1.5";
  return <div className="w-full max-w-full box-border py-1" style={{ paddingBlock: "calc(4px * var(--doc-density, 1))", marginTop: "0", paddingLeft: leftPaddingMm ? `var(--doc-left-padding-mm, ${leftPaddingMm}mm)` : undefined, paddingRight: rightPaddingMm ? `var(--doc-right-padding-mm, ${rightPaddingMm}mm)` : undefined }}>
    <table className={`w-full max-w-full table-auto border-collapse ${architecturalMinimal ? "border-0" : corporateDoubleFrame ? "border-4 border-double border-slate-700" : "border border-slate-400"} ${visibleColumns.length > 8 ? "text-[10px]" : "text-xs"}`} style={{ fontFamily: layout === "elegant-gold" ? "Georgia, serif" : undefined, lineHeight: "calc(1.22 * var(--doc-scale, 1))" }}>
      <thead style={tableHeaderStyle}>
        <tr className={`text-[10.5px] font-bold uppercase tracking-wide ${architecturalMinimal ? "text-slate-700" : "text-white"}`}>
          <th className={`w-[1%] whitespace-nowrap px-1.5 py-2 text-center align-top leading-[1.1] font-bold ${architecturalMinimal ? "border-0 border-b-2 border-slate-400" : corporateDoubleFrame ? "border border-slate-500" : "border-r border-b border-slate-600"}`} style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>S.<br />NO.</th>
          {visibleColumns.map((column) => <th key={column.id} className={`${architecturalMinimal ? "border-0 border-b-2 border-slate-400" : corporateDoubleFrame ? "border border-slate-500" : "border-r border-b border-slate-600"} ${column.id === "description" ? "w-auto min-w-0 px-2.5 text-center align-middle" : `px-1.5 ${alignmentClass(column)}`} py-2 ${architecturalMinimal || corporateDoubleFrame ? "" : "last:border-r-0"} ${isNowrapColumn(column) ? "whitespace-nowrap" : "whitespace-normal break-words"}`} style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>{column.id === "quantity" && column.label === "SQ.FT / QTY" ? <span className="block leading-[1.1]">SQ.FT<br />/ QTY</span> : column.id === "rate" && column.label === "Rate / Sq.ft or Unit" ? <span className="block leading-[1.1]">RATE<br />/ UNIT</span> : documentColumnLabel(column, items)}</th>)}
        </tr>
      </thead>
      <tbody>{items.map((item, index) => <tr key={index} className={`text-slate-700 ${architecturalMinimal ? "border-0 border-b border-slate-200 bg-white" : corporateDoubleFrame ? "border-b border-slate-500" : executiveStriped ? "border-b border-slate-300 odd:bg-white even:bg-slate-50/90" : modernAccentSidebar ? "border-b border-slate-200 odd:bg-white even:bg-teal-50/40" : "border-b border-slate-300 odd:bg-white even:bg-slate-50/70"}`} style={{ WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>
        <td className={`w-[1%] whitespace-nowrap px-1.5 py-2 text-center align-top font-medium text-slate-700 ${architecturalMinimal ? "border-0 border-b border-slate-200" : corporateDoubleFrame ? "border-r border-slate-500" : "border-r border-b border-slate-300"}`} style={{ ...documentPreviewCellStyle(), WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>{itemIndexOffset + index + 1}</td>
        {visibleColumns.map((column) => {
          const productDescription = column.id === "description" ? renderProductDescriptionHtml(item.productDescription) : "";
          const itemSize = itemSizeValues(item);
          const sizeValue = formatItemSizeValue(item);
          return <td key={column.id} className={`${architecturalMinimal ? "border-0 border-b border-slate-200" : corporateDoubleFrame ? "border-r border-slate-500" : "border-r border-b border-slate-300"} ${architecturalMinimal || corporateDoubleFrame ? "" : "last:border-r-0"} ${column.id === "description" ? "w-auto min-w-0 text-left align-top" : alignmentClass(column)} ${isNowrapColumn(column) ? "whitespace-nowrap" : "whitespace-normal break-words"} ${spacingClass(column)} tabular-nums`} style={{ ...documentPreviewCellStyle(), WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>
            {column.id === "description" ? <>
              <div className="mb-0.5 break-words font-semibold leading-snug text-slate-900" style={itemHeadingFontStyle(item)}>{item.productName}</div>
              <div data-product-description className={productDescriptionPreviewClass} style={itemDescriptionFontStyle(item)} dangerouslySetInnerHTML={{ __html: productDescription }} />
            </> : column.id === "size" ? <>
              {sizeValue && <span className="block whitespace-nowrap">{sizeValue}</span>}
              {(itemSize.pieces > 1 || item.piecesExplicit) && <span className="block whitespace-nowrap text-slate-600" style={{ fontSize: "calc(8.5pt * var(--doc-scale, 1))" }}>({itemSize.pieces} Pcs)</span>}
            </> : column.id === "quantity" ? <>
              <span className="block">{documentColumnValue(column, item, currency)}</span>
              {showUnitWithQuantity && <span className="block font-normal text-slate-500" style={{ fontSize: "calc(8.5pt * var(--doc-scale, 1))" }}>{item.unit || "-"}</span>}
            </> : documentColumnValue(column, item, currency)}
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}
