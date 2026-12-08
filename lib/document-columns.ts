import { formatItemSizeLabel } from "@/lib/item-size";

export type DocumentType = "quotation" | "invoice";
export type DocumentColumnType =
  | "Text"
  | "Number"
  | "Unit"
  | "Quantity"
  | "Total Sq.ft"
  | "Rate per Sq.ft"
  | "Rate per Unit"
  // Retained to read legacy column settings; discount columns are filtered from all document surfaces.
  | "Discount (% or amount)"
  | "GST (%)"
  | "Calculated Amount"
  | "Date"
  | "Dropdown";

export type DocumentColumn = {
  id: string;
  label: string;
  type: DocumentColumnType;
  custom: boolean;
  visibleInForm: boolean;
  visibleInPdf: boolean;
  visibleInPrint: boolean;
  options: string[];
  affectsTotals: boolean;
};

export type DocumentColumnLayout = {
  id: string;
  name: string;
  columns: DocumentColumn[];
};

export type DocumentColumnSettings = {
  companyId: number;
  documentType: DocumentType;
  defaultLayoutId: string;
  activeLayoutId: string;
  layouts: DocumentColumnLayout[];
};

export type DocumentTaxMode = "local" | "interstate" | "without-gst";

export function normalizeDocumentItemFontSize(value: unknown, fallback: number, min: number, max: number) {
  if (value === null || value === undefined || value === "") return fallback;
  const size = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(size)) return fallback;
  return Math.min(max, Math.max(min, Math.round(size * 2) / 2));
}

export type DocumentItemValues = {
  productName: string;
  productDescription?: string;
  productDescriptionEdited?: boolean;
  headingFontSize?: number;
  descriptionFontSize?: number;
  hsn?: string;
  size?: string;
  width?: string;
  height?: string;
  sizeUnit?: "Ft" | "Inch" | "mm";
  pieces?: number;
  piecesExplicit?: boolean;
  quantityManualOverride?: boolean;
  unit: string;
  quantity: number;
  rate: number;
  discountPercent?: number;
  discountAmount?: number;
  gstRate: number;
  grossAmount?: number;
  taxableAmount?: number;
  taxAmount?: number;
  amount?: number;
  customValues?: Record<string, string>;
};

export const documentColumnTypes: DocumentColumnType[] = [
  "Text",
  "Number",
  "Unit",
  "Quantity",
  "Total Sq.ft",
  "Rate per Sq.ft",
  "Rate per Unit",
  "GST (%)",
  "Calculated Amount",
  "Date",
  "Dropdown",
];

function systemColumn(id: string, label: string, type: DocumentColumnType, affectsTotals = false): DocumentColumn {
  return {
    id,
    label,
    type,
    custom: false,
    visibleInForm: true,
    visibleInPdf: true,
    visibleInPrint: true,
    options: [],
    affectsTotals,
  };
}

export function defaultDocumentColumnSettings(companyId: number, documentType: DocumentType): DocumentColumnSettings {
  const columns = [
    systemColumn("description", "Item Description", "Text"),
    systemColumn("size", "Size", "Text"),
    systemColumn("unit", "Unit", "Unit"),
    systemColumn("quantity", "SQ.FT / QTY", "Quantity"),
    systemColumn("rate", "Rate / Sq.ft or Unit", "Rate per Unit"),
    systemColumn("gst", "GST", "GST (%)"),
    systemColumn("amount", "Amount", "Calculated Amount", true),
  ];
  const layout: DocumentColumnLayout = { id: "default", name: "Default", columns };
  return {
    companyId,
    documentType,
    defaultLayoutId: layout.id,
    activeLayoutId: layout.id,
    layouts: [layout],
  };
}

export function isDiscountDocumentColumn(column: Pick<DocumentColumn, "id" | "label" | "type">): boolean {
  const label = typeof column.label === "string" ? column.label.trim().toLowerCase() : "";
  return column.id === "discount" || column.type === "Discount (% or amount)"
    || label.startsWith("discount");
}

export function activeDocumentColumnLayout(settings: DocumentColumnSettings | null, companyId: number, documentType: DocumentType) {
  const defaults = defaultDocumentColumnSettings(companyId, documentType);
  if (settings && (settings.companyId !== companyId || settings.documentType !== documentType)) {
    return defaults.layouts[0];
  }
  const layout = settings?.layouts.find((entry) => entry.id === settings.activeLayoutId)
    ?? settings?.layouts.find((layout) => layout.id === settings.defaultLayoutId)
    ?? defaults.layouts[0];
  const columns = layout.columns.filter((column) => !isDiscountDocumentColumn(column));
  const existingSizeColumn = columns.find((column) => column.id === "size");
  const sizeColumn = existingSizeColumn
    ? { ...existingSizeColumn, ...systemColumn("size", "Size", "Text") }
    : systemColumn("size", "Size", "Text");
  const columnsWithoutSize = columns.filter((column) => column.id !== "size");
  const descriptionIndex = columnsWithoutSize.findIndex((column) => column.id === "description");
  const unitIndex = columnsWithoutSize.findIndex((column) => column.id === "unit");
  const insertionIndex = descriptionIndex >= 0 ? descriptionIndex + 1 : unitIndex >= 0 ? unitIndex : 0;
  columnsWithoutSize.splice(insertionIndex, 0, sizeColumn);
  return { ...layout, columns: columnsWithoutSize };
}

export function documentColumnLabel(column: DocumentColumn, items: DocumentItemValues[]) {
  if (column.id === "quantity") {
    return "SQ.FT / QTY";
  }
  if (column.id === "rate") {
    if (items.length > 0 && items.every((item) => isSqFt(item.unit))) return "Rate / Sq.ft";
    if (items.length > 0 && items.every((item) => isSqInch(item.unit))) return "Rate / Sq.inch";
    return "Rate / Unit or Sq.ft";
  }
  return column.label;
}

export function documentColumnValue(column: DocumentColumn, item: DocumentItemValues, currency: (value: number) => string) {
  if (column.custom) {
    switch (column.type) {
      case "Unit": return item.unit || "-";
      case "Quantity":
      case "Total Sq.ft": return String(item.quantity);
      case "Rate per Sq.ft":
      case "Rate per Unit": return currency(item.rate);
      case "GST (%)": return `${item.gstRate}%`;
      case "Calculated Amount":
        return currency(Number(item.taxableAmount ?? item.amount ?? 0) + Number(item.taxAmount ?? 0));
      default: return item.customValues?.[column.id] ?? "";
    }
  }
  switch (column.id) {
    case "description": return item.productName;
    case "size": return formatItemSizeLabel(item);
    case "unit": return item.unit || "-";
    case "quantity": return String(item.quantity);
    case "rate": return currency(item.rate);
    case "tally-quantity": return [item.quantity, item.unit].filter(Boolean).join(" ");
    case "tally-rate": return currency(item.rate);
    case "taxable-value": return currency(Number(item.taxableAmount ?? item.amount ?? 0));
    case "cgst-value": return currency(Number(item.taxAmount ?? 0) / 2);
    case "sgst-value": return currency(Number(item.taxAmount ?? 0) / 2);
    case "igst-value": return currency(Number(item.taxAmount ?? 0));
    case "gst": return `${item.gstRate}%`;
    case "amount": return currency(Number(item.taxableAmount ?? item.amount ?? 0) + Number(item.taxAmount ?? 0));
    default: return item.customValues?.[column.id] ?? "";
  }
}

export function documentColumnsForTemplate(
  columns: DocumentColumn[],
  templateId: string,
  taxMode: DocumentTaxMode,
  surface: "pdf" | "print",
): DocumentColumn[] {
  const visibleColumns = columns.filter((column) => !isDiscountDocumentColumn(column)
    && (surface === "pdf" ? column.visibleInPdf : column.visibleInPrint)
    && (taxMode !== "without-gst" || (column.id !== "gst" && column.type !== "GST (%)")));
  if (templateId !== "tally-classic") return visibleColumns;

  const makeColumn = (id: string, label: string): DocumentColumn => ({
    id,
    label,
    type: "Text",
    custom: false,
    visibleInForm: false,
    visibleInPdf: true,
    visibleInPrint: true,
    options: [],
    affectsTotals: false,
  });
  const accountingColumns = [
    makeColumn("description", "Particulars"),
    makeColumn("size", "Size"),
    makeColumn("tally-quantity", "Qty / Unit"),
    makeColumn("tally-rate", "Rate"),
    makeColumn("taxable-value", "Taxable Value"),
    ...(taxMode === "without-gst" ? [] : [makeColumn("gst", "GST %")]),
    ...(taxMode === "without-gst" ? [] : taxMode === "local"
      ? [makeColumn("cgst-value", "CGST"), makeColumn("sgst-value", "SGST")]
      : [makeColumn("igst-value", "IGST")]),
    makeColumn("amount", "Net Amount"),
  ];
  return [...accountingColumns, ...visibleColumns.filter((column) => column.custom)];
}

export function documentPdfColumnStyles(columns: DocumentColumn[], width: number) {
  const descriptionIndex = columns.findIndex((column) => column.id === "description");
  const descriptionWidth = descriptionIndex < 0 ? 0 : Math.min(width * 0.42, Math.max(48, width * 0.34));
  const otherColumns = columns.length - (descriptionIndex < 0 ? 0 : 1);
  const remainingWidth = width - descriptionWidth;
  const weight = (column: DocumentColumn) => {
    if (column.id === "unit" || column.id === "gst") return 0.8;
    if (["amount", "taxable-value", "cgst-value", "sgst-value", "igst-value"].includes(column.id)) return 1.2;
    return 1;
  };
  const totalWeight = columns.reduce((sum, column, index) => sum + (index === descriptionIndex ? 0 : weight(column)), 0);

  return columns.reduce<Record<number, { cellWidth: number; halign: "left" | "right" }>>((styles, column, index) => {
    const cellWidth = index === descriptionIndex
      ? descriptionWidth
      : otherColumns > 0 ? remainingWidth * weight(column) / totalWeight : width;
    const numericCustomColumn = ["Number", "Quantity", "Total Sq.ft", "Rate per Sq.ft", "Rate per Unit", "GST (%)", "Calculated Amount"].includes(column.type);
    styles[index] = {
      cellWidth,
      halign: index === descriptionIndex || (column.custom && !numericCustomColumn) ? "left" : "right",
    };
    return styles;
  }, {});
}

export function normalizeCustomColumnValues(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, entry]) => /^[a-zA-Z0-9_-]{1,64}$/.test(key) && ["string", "number"].includes(typeof entry))
      .slice(0, 50)
      .map(([key, entry]) => [key, String(entry).slice(0, 1000)])
  ) as Record<string, string>;
}

function isSqFt(unit: string) {
  return ["sq.ft", "sqft", "sq ft", "per sq.ft", "per sqft", "per sq ft"].includes((unit ?? "").trim().toLowerCase());
}

function isSqInch(unit: string) {
  return ["sq.inch", "sq inch", "sqinch", "sq. in", "sq in"].includes((unit ?? "").trim().toLowerCase());
}
