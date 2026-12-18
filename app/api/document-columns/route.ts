import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { readCompanies } from "@/lib/company-data";
import { workerModuleAccessError } from "@/lib/worker-access";
import {
  defaultDocumentColumnSettings,
  documentColumnTypes,
  isDiscountDocumentColumn,
  type DocumentColumn,
  type DocumentColumnLayout,
  type DocumentColumnSettings,
  type DocumentColumnType,
  type DocumentType,
} from "@/lib/document-columns";

const settingsFile = path.join(process.cwd(), "data", "document-column-settings.json");
const systemColumnIds = ["description", "size", "unit", "quantity", "rate", "gst", "amount"];

type StoredSettings = DocumentColumnSettings[];

function readSettings(): StoredSettings {
  if (!fs.existsSync(settingsFile)) return [];
  const contents = fs.readFileSync(settingsFile, "utf-8");
  if (!contents.trim()) return [];
  const data: unknown = JSON.parse(contents);
  if (!Array.isArray(data)) throw new Error("Document column settings must be an array.");
  return data as StoredSettings;
}

function writeSettings(settings: StoredSettings) {
  const directory = path.dirname(settingsFile);
  if (!fs.existsSync(directory)) fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2), "utf-8");
}

function validDocumentType(value: unknown): value is DocumentType {
  return value === "quotation" || value === "invoice";
}

function sanitizeColumn(value: unknown): DocumentColumn | null {
  if (!value || typeof value !== "object") return null;
  const column = value as Partial<DocumentColumn>;
  if (typeof column.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(column.id)) return null;
  if (typeof column.label !== "string" || !column.label.trim() || column.label.length > 80) return null;
  if (!documentColumnTypes.includes(column.type as DocumentColumnType)) return null;
  if (typeof column.custom !== "boolean"
    || typeof column.visibleInForm !== "boolean"
    || typeof column.visibleInPdf !== "boolean"
    || typeof column.visibleInPrint !== "boolean") return null;
  const options = Array.isArray(column.options)
    ? column.options.filter((option): option is string => typeof option === "string").map((option) => option.trim()).filter(Boolean).slice(0, 50)
    : [];
  if (column.type === "Dropdown" && options.length === 0) return null;
  if (column.affectsTotals !== (column.id === "amount" && !column.custom)) return null;
  if (column.custom === false && !systemColumnIds.includes(column.id)) return null;
  return {
    id: column.id,
    label: column.label.trim(),
    type: column.type as DocumentColumnType,
    custom: column.custom,
    visibleInForm: column.visibleInForm,
    visibleInPdf: column.visibleInPdf,
    visibleInPrint: column.visibleInPrint,
    options,
    affectsTotals: column.affectsTotals,
  };
}

function sanitizeSettings(value: unknown): DocumentColumnSettings | null {
  if (!value || typeof value !== "object") return null;
  const settings = value as Partial<DocumentColumnSettings>;
  const companyId = Number(settings.companyId);
  if (!Number.isInteger(companyId) || companyId <= 0 || !validDocumentType(settings.documentType)) return null;
  if (!Array.isArray(settings.layouts) || settings.layouts.length === 0 || settings.layouts.length > 20) return null;

  const layouts: DocumentColumnLayout[] = [];
  for (const rawLayout of settings.layouts) {
    if (!rawLayout || typeof rawLayout !== "object") return null;
    const layout = rawLayout as Partial<DocumentColumnLayout>;
    if (typeof layout.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(layout.id)) return null;
    if (typeof layout.name !== "string" || !layout.name.trim() || layout.name.length > 60) return null;
    if (!Array.isArray(layout.columns) || layout.columns.length > 30) return null;
    if (layout.columnsCustomized !== undefined && typeof layout.columnsCustomized !== "boolean") return null;
    const columns = layout.columns
      .filter((column) => !column || typeof column !== "object" || !isDiscountDocumentColumn(column as Pick<DocumentColumn, "id" | "label" | "type">))
      .map(sanitizeColumn);
    if (columns.some((column) => column === null)) return null;
    const safeColumns = columns as DocumentColumn[];
    if (new Set(safeColumns.map((column) => column.id)).size !== safeColumns.length) return null;
    layouts.push({
      id: layout.id,
      name: layout.name.trim(),
      columns: safeColumns,
      ...(layout.columnsCustomized === true ? { columnsCustomized: true } : {}),
    });
  }

  if (new Set(layouts.map((layout) => layout.id)).size !== layouts.length) return null;
  const defaultLayoutId = String(settings.defaultLayoutId ?? "");
  const activeLayoutId = String(settings.activeLayoutId ?? "");
  if (!layouts.some((layout) => layout.id === defaultLayoutId) || !layouts.some((layout) => layout.id === activeLayoutId)) return null;
  return { companyId, documentType: settings.documentType, defaultLayoutId, activeLayoutId, layouts };
}

function validCompany(companyId: number) {
  return readCompanies().some((company) => company.id === companyId);
}

export async function GET(request: Request) {
  const accessError = workerModuleAccessError(request, "accounts-finance");
  if (accessError) return accessError;
  try {
    const url = new URL(request.url);
    const companyId = Number(url.searchParams.get("companyId"));
    const documentType = url.searchParams.get("documentType");
    if (!Number.isInteger(companyId) || companyId <= 0 || !validDocumentType(documentType)) {
      return NextResponse.json({ error: "A valid company and document type are required." }, { status: 400 });
    }
    if (!validCompany(companyId)) return NextResponse.json({ error: "Company was not found." }, { status: 404 });
    const storedSettings = readSettings().find((entry) => entry.companyId === companyId && entry.documentType === documentType);
    const settings = (storedSettings && sanitizeSettings(storedSettings))
      ?? defaultDocumentColumnSettings(companyId, documentType);
    return NextResponse.json(settings);
  } catch (error) {
    console.error("Document columns GET error:", error);
    return NextResponse.json({ error: "Document column layouts could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const accessError = workerModuleAccessError(request, "accounts-finance");
  if (accessError) return accessError;
  try {
    const settings = sanitizeSettings(await request.json());
    if (!settings) return NextResponse.json({ error: "The document column layout is invalid." }, { status: 400 });
    if (!validCompany(settings.companyId)) return NextResponse.json({ error: "Company was not found." }, { status: 404 });
    const savedSettings = readSettings();
    const index = savedSettings.findIndex((entry) => entry.companyId === settings.companyId && entry.documentType === settings.documentType);
    if (index < 0) savedSettings.push(settings);
    else savedSettings[index] = settings;
    writeSettings(savedSettings);
    return NextResponse.json(settings);
  } catch (error) {
    console.error("Document columns PUT error:", error);
    return NextResponse.json({ error: "Document column layouts could not be saved." }, { status: 500 });
  }
}
