"use client";

import { type CSSProperties, type Dispatch, type SetStateAction, useEffect, useMemo, useState } from "react";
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
const productDescriptionClass = "whitespace-pre-line text-xs text-slate-500 [&_p]:my-[calc(2px*var(--doc-density,1))] [&_strong]:font-semibold [&_b]:font-semibold [&_strong]:text-slate-900 [&_b]:text-slate-900 [&_i]:italic [&_em]:italic [&_u]:underline [&_ul]:list-outside [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-outside [&_ol]:list-decimal [&_ol]:pl-4";

function documentDensityCellStyle(basePaddingPx: number): CSSProperties {
  return {
    paddingTop: `calc(${basePaddingPx}px * var(--doc-density, 1))`,
    paddingBottom: `calc(${basePaddingPx}px * var(--doc-density, 1))`,
    lineHeight: "var(--doc-line-height, 1.22)",
  };
}

const documentDensitySectionGap = "calc(1px * var(--doc-density, 1))";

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
      .catch((loadError: unknown) => {
        console.error(loadError);
        if (active) setError(loadError instanceof Error ? loadError.message : "Column layouts could not be loaded.");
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
  const activeLayout = settings?.companyId === companyId
    ? settings.layouts.find((entry) => entry.id === layout.id)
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
      layouts: current.layouts.map((entry) => entry.id === current.activeLayoutId ? updater(entry) : entry),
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
    const nextLayout = { id: newId(), name, columns: activeLayout.columns.map((column) => ({ ...column, options: [...column.options] })) };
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
        ? { ...entry, columns: defaultDocumentColumnSettings(companyId, current.documentType).layouts[0].columns }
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
                <tbody>{activeLayout.columns.map((column, index) => <tr key={column.id} className="border-t border-slate-100">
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
                  <td className="px-3 py-2">{column.custom ? <button type="button" className="font-semibold text-red-700 hover:underline" onClick={() => updateActiveLayout((current) => ({ ...current, columns: current.columns.filter((entry) => entry.id !== column.id) }))}>Remove</button> : <span className="text-slate-400">Required</span>}</td>
                </tr>)}</tbody>
              </table>
            </div>
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 md:grid-cols-[1fr_1fr_2fr_auto]">
              <label><span className="mb-1 block text-xs font-semibold">New column name</span><input className={inputClass} value={newColumnName} maxLength={80} onChange={(event) => setNewColumnName(event.target.value)} /></label>
              <label><span className="mb-1 block text-xs font-semibold">Column type</span><select className={inputClass} value={newColumnType} onChange={(event) => setNewColumnType(event.target.value as DocumentColumnType)}>{documentColumnTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
              {newColumnType === "Dropdown" ? <label><span className="mb-1 block text-xs font-semibold">Dropdown options</span><input className={inputClass} placeholder="Option 1, Option 2" value={newColumnOptions} onChange={(event) => setNewColumnOptions(event.target.value)} /></label> : <p className="self-end text-xs text-slate-500">Custom values are informational and do not alter document totals.</p>}
              <button type="button" className={`${buttonClass} self-end`} onClick={addColumn}>Add Column</button>
            </div>
            <div className="overflow-x-auto rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="mb-2 text-xs font-semibold text-amber-900">Live form preview</p>
              <table className="min-w-full text-left text-xs"><thead><tr>{previewColumns.map((column) => <th key={column.id} className="whitespace-nowrap px-2 py-2">{column.id === "quantity" ? "Total Sq.ft / Qty" : column.label}</th>)}</tr></thead><tbody><tr>{previewColumns.map((column) => <td key={column.id} className="whitespace-nowrap px-2 py-2 text-slate-700">{previewValue(column)}</td>)}</tr></tbody></table>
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
  onProductDescriptionChange: (itemId: number, value: string) => void;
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
  onProductDescriptionChange,
  onUnitChange,
  onSizeFieldChange,
  onRemoveSize,
  onFieldChange,
  onCustomValueChange,
  onRemove,
  taxMode,
}: DocumentItemTableProps) {
  const [descriptionFocusRequests, setDescriptionFocusRequests] = useState<Record<number, number>>({});
  const [customUnitSelected, setCustomUnitSelected] = useState<Record<number, boolean>>({});
  const [expandedSizeRows, setExpandedSizeRows] = useState<Record<number, boolean>>({});
  const [expandedQuantityRows, setExpandedQuantityRows] = useState<Record<number, boolean>>({});
  const columns = layout.columns.filter((column) => column.visibleInForm
    && !isDiscountDocumentColumn(column)
    && (taxMode !== "without-gst" || (column.id !== "gst" && column.type !== "GST (%)")));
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

  return <div className="overflow-x-auto rounded-lg border border-slate-200"><table className="w-full min-w-[900px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">{columns.map((column) => <th key={column.id} className="whitespace-nowrap px-3 py-3">{documentColumnLabel(column, items)}</th>)}<th className="px-3 py-3"><span className="sr-only">Actions</span></th></tr></thead><tbody>{items.map((item, index) => {
    const amounts = calculated(item, index);
    const sizeValues = itemSizeValues(item);
    const showSizeEditor = Boolean(item.width || item.height || item.size || expandedSizeRows[item.id]);
    const showQuantityEditor = sizeValues.pieces > 1 || Boolean(item.piecesExplicit) || expandedQuantityRows[item.id] === true;
    return <tr key={item.id} className="border-t border-slate-100 align-middle">{columns.map((column) => {
      if (column.custom) {
        if (["Unit", "Quantity", "Total Sq.ft", "Rate per Sq.ft", "Rate per Unit", "GST (%)", "Calculated Amount"].includes(column.type)) {
          const itemValues = { ...item, discountAmount: amounts.discount, taxableAmount: amounts.taxable, taxAmount: amounts.tax };
          return <td key={column.id} className="whitespace-nowrap px-3 py-2 text-right text-sm">{documentColumnValue(column, itemValues, currency)}</td>;
        }
        const numberType = ["Number", "Quantity", "Total Sq.ft", "Rate per Sq.ft", "Rate per Unit", "GST (%)"].includes(column.type);
        return <td key={column.id} className="min-w-32 px-3 py-2">{column.type === "Dropdown"
          ? <select aria-label={column.label} className={inputClass} value={item.customValues?.[column.id] ?? ""} onChange={(event) => onCustomValueChange(item.id, column.id, event.target.value)}><option value="">Select</option>{column.options.map((option) => <option key={option}>{option}</option>)}</select>
          : <input aria-label={column.label} className={inputClass} type={column.type === "Date" ? "date" : numberType ? "number" : "text"} step={numberType ? "0.01" : undefined} value={item.customValues?.[column.id] ?? ""} onChange={(event) => onCustomValueChange(item.id, column.id, event.target.value)} />}</td>;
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
          return <td key={column.id} className="min-w-56 px-3 py-2">
            <select aria-label={column.label} value={item.productId ?? ""} onChange={(event) => {
              const productId = event.target.value;
              const product = products.find((entry) => String(entry.id) === productId);
              setCustomUnitSelected((current) => ({ ...current, [item.id]: false }));
              if (!product?.description?.trim()) {
                setDescriptionFocusRequests((current) => ({ ...current, [item.id]: (current[item.id] ?? 0) + 1 }));
              }
              onProductChange(item.id, productId);
            }} className={inputClass}>
              <option value="">Choose product or service</option>
              {item.productId && !products.some((product) => product.id === item.productId) && <option value={item.productId}>{item.productName} (saved snapshot)</option>}
              {products.filter((product) => product.active !== false).map((product) => <option key={product.id} value={product.id}>{product.name}{product.category ? ` · ${product.category}` : ""}</option>)}
            </select>
            <ItemDescriptionEditor
              value={productDescription}
              focusRequest={descriptionFocusRequests[item.id] ?? 0}
              onChange={(value) => onProductDescriptionChange(item.id, value)}
            />
          </td>;
        }
        case "size": return <td key={column.id} className="w-[11rem] min-w-[11rem] px-2 py-2">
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
                step="0.01"
                value={sizeValues.width}
                onChange={(event) => onSizeFieldChange(item.id, "width", event.target.value)}
                className="w-16 min-w-[64px] rounded-md border border-slate-300 bg-white px-1 py-1.5 text-center text-sm outline-none focus:border-amber-500"
                placeholder="W"
              />
              <span aria-hidden="true" className="text-slate-500">×</span>
              <input
                aria-label="Height"
                type="number"
                min="0"
                step="0.01"
                value={sizeValues.height}
                onChange={(event) => onSizeFieldChange(item.id, "height", event.target.value)}
                className="w-16 min-w-[64px] rounded-md border border-slate-300 bg-white px-1 py-1.5 text-center text-sm outline-none focus:border-amber-500"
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
              className="min-w-[60px] rounded-md border border-slate-300 bg-white px-2 py-1 text-center text-sm outline-none focus:border-amber-500"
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
        case "unit": return <td key={column.id} className="min-w-40 px-3 py-2">
          <select
            aria-label="Unit"
            className={inputClass}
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
              className={`${inputClass} mt-2`}
              type="text"
              required
              value={item.unit}
              onChange={(event) => onUnitChange(item.id, event.target.value)}
              placeholder="Enter custom unit (e.g., Set, Box, Rft, Pair)"
            />
          )}
        </td>;
        case "quantity": return <td key={column.id} className="min-w-28 px-3 py-2"><input aria-label={documentColumnLabel(column, [item])} type="number" min="0.01" step="0.01" required value={item.quantity} onChange={(event) => onFieldChange(item.id, "quantity", event.target.value)} className={inputClass} /></td>;
        case "rate": return <td key={column.id} className="min-w-32 px-3 py-2"><input aria-label={documentColumnLabel(column, [item])} type="number" min="0" step="0.01" value={item.rate} onChange={(event) => onFieldChange(item.id, "rate", event.target.value)} className={inputClass} /></td>;
        case "gst": return <td key={column.id} className="min-w-24 px-3 py-2"><input aria-label="GST rate" type="number" min="0" max="100" step="0.01" value={item.gstRate} onChange={(event) => onFieldChange(item.id, "gstRate", event.target.value)} className={inputClass} /></td>;
        case "amount": return <td key={column.id} className="whitespace-nowrap px-3 py-2 text-right text-sm font-semibold tabular-nums">{currency(amounts.total)}</td>;
        default: return <td key={column.id} className="px-3 py-2">{item.customValues?.[column.id] ?? ""}</td>;
      }
    })}<td className="px-3 py-2"><button type="button" aria-label={`Remove ${item.productName || "item"}`} disabled={items.length === 1} onClick={() => onRemove(item.id)} className="px-2 py-1 text-lg text-slate-400 hover:text-red-600 disabled:opacity-30">×</button></td></tr>;
  })}</tbody></table>{columns.length === 0 && <p className="p-3 text-sm text-slate-600">No columns are shown in this form. Use Customize Columns to select columns.</p>}</div>;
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
  if (layoutVariant === "tally-gst-standard") {
    return (
      <div
        className="overflow-x-auto"
        style={{
          paddingLeft: leftPaddingMm ? `${leftPaddingMm}mm` : undefined,
          paddingRight: rightPaddingMm ? `${rightPaddingMm}mm` : undefined,
          marginTop: documentDensitySectionGap,
        }}
      >
        <table data-tally-gst-standard-items className="w-full table-fixed border-collapse border border-slate-500 text-[10.5px] leading-[1.28]" style={{ lineHeight: "var(--doc-line-height, 1.22)" }}>
          <colgroup>
            <col style={{ width: "6%" }} />
            <col style={{ width: "52%" }} />
            <col style={{ width: "12%" }} />
            <col style={{ width: "15%" }} />
            <col style={{ width: "15%" }} />
          </colgroup>
          <thead className="bg-slate-100 text-slate-900">
            <tr>
              <th className="border border-slate-800 bg-slate-100 px-2 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-900" style={documentDensityCellStyle(6)}>S.NO.</th>
              <th className="border border-slate-800 bg-slate-100 px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-900" style={documentDensityCellStyle(6)}>ITEMS</th>
              <th className="whitespace-nowrap tabular-nums border border-slate-800 bg-slate-100 px-2 py-1.5 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-900" style={documentDensityCellStyle(6)}>QTY.</th>
              <th className="whitespace-nowrap tabular-nums border border-slate-800 bg-slate-100 px-2 py-1.5 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-900" style={documentDensityCellStyle(6)}>RATE</th>
              <th className="whitespace-nowrap tabular-nums border border-slate-800 bg-slate-100 px-2 py-1.5 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-900" style={documentDensityCellStyle(6)}>AMOUNT</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => {
              const productDescription = renderProductDescriptionHtml(item.productDescription);
              const amount = Number(item.taxableAmount ?? item.amount ?? 0);
              const sizeLabel = formatItemSizeValue(item);
              const sizeValues = itemSizeValues(item);
              return (
                <tr key={index} className="text-slate-900">
                  <td className="border border-slate-500 px-2 py-1 text-center align-top tabular-nums" style={documentDensityCellStyle(4)}>{itemIndexOffset + index + 1}</td>
                  <td className="border border-slate-500 px-2 py-1 align-top" style={documentDensityCellStyle(4)}>
                    <p className="text-[10.5px] leading-[1.28] font-bold text-slate-950" style={{ lineHeight: "var(--doc-line-height, 1.22)" }}>{item.productName || "-"}</p>
                    {sizeLabel && <p className="mt-0.5 whitespace-nowrap text-[10px] text-slate-600" style={{ marginTop: "calc(2px * var(--doc-density, 1))" }}>{sizeLabel}</p>}
                    {(sizeValues.pieces > 1 || item.piecesExplicit) && <span className="block whitespace-nowrap text-[10px] text-slate-600">({sizeValues.pieces} Pcs)</span>}
                    <div data-product-description className={`mt-0.5 ${productDescriptionClass} text-[10.5px] leading-[1.28] text-slate-600`} style={{ fontSize: "10.5px", marginTop: "calc(2px * var(--doc-density, 1))", lineHeight: "var(--doc-line-height, 1.22)" }} dangerouslySetInnerHTML={{ __html: productDescription }} />
                  </td>
                  <td className="whitespace-nowrap tabular-nums border border-slate-500 px-2 py-1 text-right align-top" style={documentDensityCellStyle(4)}>
                    <span className="block">{Number(item.quantity || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 })}</span>
                    <span className="block text-slate-600">{item.unit || "-"}</span>
                  </td>
                  <td className="whitespace-nowrap tabular-nums border border-slate-500 px-2 py-1 text-right align-top" style={documentDensityCellStyle(4)}>
                    <span className="block">{currency(Number(item.rate) || 0)}</span>
                    <span className="block text-slate-600">per {item.unit || "unit"}</span>
                  </td>
                  <td className="whitespace-nowrap tabular-nums border border-slate-500 px-2 py-1 text-right align-top font-semibold" style={documentDensityCellStyle(4)}>{currency(amount)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  const visibleColumns = documentColumnsForTemplate(columns, templateId, taxMode, surface)
    .filter((column) => column.id !== "size" || hasAnySize);
  const layout = template.layout;
  const standardWidths: Record<string, number> = hasAnySize
    ? {
      description: 38,
      size: 12,
      unit: 8,
      quantity: 10,
      rate: 11,
      gst: 8,
      amount: 13,
    }
    : {
      description: 50,
      unit: 8,
      quantity: 10,
      rate: 11,
      gst: 8,
      amount: 13,
    };
  const hasStandardLayout = visibleColumns.length === Object.keys(standardWidths).length
    && Object.keys(standardWidths).every((id) => visibleColumns.some((column) => column.id === id));
  const descriptionWidth = visibleColumns.some((column) => column.id === "description")
    ? hasAnySize ? 40 : 50
    : visibleColumns.length ? 100 / visibleColumns.length : 100;
  const otherWidth = visibleColumns.length > 1
    ? (100 - descriptionWidth) / (visibleColumns.length - 1)
    : 100;
  const columnWidth = (column: DocumentColumn) => hasStandardLayout
    ? standardWidths[column.id]
    : column.id === "description" ? descriptionWidth : otherWidth;
  const alignmentClass = (column: DocumentColumn, header = false) => {
    if (column.id === "description") {
      return `${hasStandardLayout ? hasAnySize ? "w-[38%] " : "w-[50%] " : ""}text-left align-top pr-3`;
    }
    if (column.id === "size") {
      return `${hasStandardLayout ? "w-[12%] " : ""}text-center align-top`;
    }
    if (column.id === "unit") {
      return `${hasStandardLayout ? "w-[8%] " : ""}text-center align-top`;
    }
    if (column.id === "quantity") {
      return `${hasStandardLayout ? "w-[10%] " : ""}text-right text-[10px] align-top${header ? "" : " whitespace-nowrap"}`;
    }
    if (column.id === "rate") {
      return `${hasStandardLayout ? "w-[11%] " : ""}text-right text-[10px] align-top${header ? "" : " whitespace-nowrap"}`;
    }
    if (column.id === "gst") {
      return `${hasStandardLayout ? "w-[8%] " : ""}text-right text-[10px] align-top${header ? "" : " whitespace-nowrap"}`;
    }
    if (column.id === "amount") {
      return `${hasStandardLayout ? "w-[13%] " : ""}text-right text-[10px] align-top${header ? "" : " whitespace-nowrap"} font-semibold`;
    }
    const numericCustomColumn = ["Number", "Quantity", "Total Sq.ft", "Rate per Sq.ft", "Rate per Unit", "GST (%)", "Calculated Amount"].includes(column.type);
    const tallyNumericColumn = ["tally-quantity", "tally-rate", "taxable-value", "cgst-value", "sgst-value", "igst-value"].includes(column.id);
    const numericColumn = numericCustomColumn || tallyNumericColumn;
    return `align-top ${numericColumn ? "text-right text-[10px]" : "text-left"}${numericColumn && !header ? " whitespace-nowrap" : ""}`;
  };
  const isNowrapColumn = (column: DocumentColumn) => ["quantity", "rate", "gst", "amount", "tally-quantity", "tally-rate", "taxable-value", "cgst-value", "sgst-value", "igst-value"].includes(column.id)
    || ["Number", "Quantity", "Total Sq.ft", "Rate per Sq.ft", "Rate per Unit", "GST (%)", "Calculated Amount"].includes(column.type);
  const spacingClass = (column: DocumentColumn) => column.id === "description" ? "pl-2 pr-2 py-1.5" : "px-1 py-1.5";
  return <div className="overflow-x-auto py-2" style={{ paddingBlock: "calc(8px * var(--doc-density, 1))", marginTop: documentDensitySectionGap, paddingLeft: leftPaddingMm ? `${leftPaddingMm}mm` : undefined, paddingRight: rightPaddingMm ? `${rightPaddingMm}mm` : undefined }}>
    <table className={`w-full table-fixed border-collapse ${visibleColumns.length > 8 ? "text-[10px]" : "text-xs"}`} style={{ fontFamily: layout === "elegant-gold" ? "Georgia, serif" : undefined, lineHeight: "var(--doc-line-height, 1.22)" }}>
      <colgroup>{visibleColumns.map((column) => <col key={column.id} style={{ width: `${columnWidth(column)}%` }} />)}</colgroup>
      <thead className={`border-b border-slate-300 text-left font-semibold uppercase ${layout === "tally-classic" ? "text-white" : ""}`} style={{ color: layout === "tally-classic" ? template.accentText : template.accent, backgroundColor: layout === "tally-classic" ? template.accent : undefined }}>
        <tr>{visibleColumns.map((column) => <th key={column.id} className={`${isNowrapColumn(column) ? "whitespace-normal break-words text-[10px] leading-tight" : "whitespace-normal break-words"} ${spacingClass(column)} ${alignmentClass(column, true)}`} style={documentDensityCellStyle(6)}>{documentColumnLabel(column, items)}</th>)}</tr>
      </thead>
      <tbody>{items.map((item, index) => <tr key={index} className={`border-b border-slate-100 text-slate-700 ${layout === "tally-classic" && index % 2 === 1 ? "bg-slate-50" : ""}`}>
        {visibleColumns.map((column) => {
          const productDescription = column.id === "description" ? renderProductDescriptionHtml(item.productDescription) : "";
          const itemSize = itemSizeValues(item);
          const sizeValue = formatItemSizeValue(item);
          return <td key={column.id} className={`${isNowrapColumn(column) ? "whitespace-nowrap" : "whitespace-normal break-words"} ${spacingClass(column)} tabular-nums ${alignmentClass(column)}`} style={documentDensityCellStyle(6)}>
            {column.id === "description" ? <>
              <div>{item.productName}</div>
              <div data-product-description className={productDescriptionClass} dangerouslySetInnerHTML={{ __html: productDescription }} />
            </> : column.id === "size" ? <>
              {sizeValue && <span className="block whitespace-nowrap">{sizeValue}</span>}
              {(itemSize.pieces > 1 || item.piecesExplicit) && <span className="block whitespace-nowrap text-[10px] text-slate-600">({itemSize.pieces} Pcs)</span>}
            </> : documentColumnValue(column, item, currency)}
          </td>;
        })}
      </tr>)}</tbody>
    </table>
    {visibleColumns.length === 0 && <p className="py-3 text-sm text-slate-600">No columns are configured for {surface === "pdf" ? "PDF" : "print"} output.</p>}
  </div>;
}
