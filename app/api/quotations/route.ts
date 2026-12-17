import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { financialYearForDate } from "@/lib/accounting-math";
import { normalizeCustomColumnValues, normalizeDocumentItemFontSize } from "@/lib/document-columns";
import { documentItemSearchText } from "@/lib/document-item-search";
import { nextDocumentNumber } from "@/lib/document-numbering";
import { allocateDiscountAmounts, grossItemAmount } from "@/lib/item-calculations";
import { synchronizeTrackingAfterQuotation } from "@/lib/tracking-sync";
import {
  initialCompany,
  readCompanies,
  readQuotationSettings,
} from "@/lib/company-data";
import {
  calculateDocumentRoundOff,
  isDocumentColor,
  normalizeTableHeaderBgColor,
  normalizeTableHeaderTextColor,
  normalizeDocumentFontSettings,
  snapshotCompany,
  type CompanySnapshot,
  type DocumentLetterheadSettings,
  type DocumentPartyRepeatSettings,
  type DocumentRoundOffFields,
  type DocumentShipToLabelFields,
  type DocumentFontFields,
  type QuoteTemplateRecord,
  type QuotationAnnexureFields,
  type QuotationAnnexurePhoto,
  type QuotationTemplateFields,
  validateDocumentLetterheadSettings,
} from "@/lib/company-types";
import { isQuotationTemplateId, type QuotationTemplateId } from "@/lib/quotation-templates";
import { normalizeShipTo, type ShipToDetails, type ShipToInput } from "@/lib/ship-to";
import { normalizeDocumentTermsFontSize, sanitizeProductDescriptionHtml } from "@/lib/product-description";
import { getJsonReadCache, invalidateJsonReadCache } from "@/lib/json-read-cache";
import { sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerModuleAccessError } from "@/lib/worker-access";

const QUOTATION_CACHE_KEY = "api:quotations";

function quotationScopeAllowed(request: Request, quotation: Quotation): boolean {
  const session = sessionFromRequest(request);
  if (!session || session.role === "admin") return Boolean(session);
  if (session.role !== "worker") return false;
  const scope = session.workerScopes?.quotations;
  if (scope?.mode !== "assigned") return true;
  const key = branchKeyForRecord("quotations", quotation);
  return Boolean(key && scope.branchKeys.includes(key));
}

type TaxMode = "local" | "interstate" | "without-gst";
type QuotationStatus = "Draft" | "Sent" | "Accepted" | "Rejected" | "Converted";
type PaymentStatus = "Unpaid" | "Paid";

type QuotationItem = {
  id: number;
  productId: number | null;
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
  unit: string;
  quantity: number;
  rate: number;
  gstRate: number;
  amount: number;
  customValues?: Record<string, string>;
};

type Quotation = DocumentPartyRepeatSettings & QuotationTemplateFields & QuotationAnnexureFields & DocumentRoundOffFields & DocumentShipToLabelFields & DocumentFontFields & {
  id: number;
  quotationNumber: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
  templateId: QuotationTemplateId;
  letterheadSettings?: DocumentLetterheadSettings;
  quotationDate: string;
  validUntil: string;
  clientId: number;
  clientName: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  email: string;
  billingAddress: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  shipToSameAsBillTo: boolean;
  shipTo: ShipToDetails;
  items: QuotationItem[];
  discountPercent: number;
  showGstInPrint?: boolean;
  taxMode: TaxMode;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  description: string;
  notes: string;
  terms: string;
  termsFontSize?: number;
  status: QuotationStatus;
  paymentStatus?: PaymentStatus;
  paymentStatusFromInvoice?: boolean;
  convertedInvoiceId: number | null;
  convertedInvoiceNumber: string;
};

type QuotationInput = Partial<Quotation> & {
  items?: unknown;
  companySnapshot?: CompanySnapshot;
  shipTo?: ShipToInput;
};

type QuotationItemInput = Partial<QuotationItem>;

const dataDir = path.join(process.cwd(), "data");
const dataFile = path.join(dataDir, "quotations.json");
const invoicesFile = path.join(dataDir, "invoices.json");
const quoteTemplatesFile = path.join(dataDir, "quote-templates.json");
const quoteTemplateCategories = ["LED Screen", "Signage Board", "AMC", "General"] as const;

function linkedInvoiceIsPaid(quotation: Quotation, invoices: unknown[]): boolean {
  return invoices.some((entry) => {
    if (typeof entry !== "object" || entry === null) return false;
    const invoice = entry as { id?: unknown; quotationId?: unknown; invoiceNumber?: unknown; status?: unknown };
    const isLinked = (quotation.convertedInvoiceId !== null && Number(invoice.id) === quotation.convertedInvoiceId)
      || (quotation.convertedInvoiceNumber !== "" && invoice.invoiceNumber === quotation.convertedInvoiceNumber)
      || Number(invoice.quotationId) === quotation.id;
    return isLinked && invoice.status === "Paid";
  });
}

function readInvoicesForPaymentStatus(): unknown[] {
  if (!fs.existsSync(invoicesFile)) return [];
  const contents = fs.readFileSync(invoicesFile, "utf-8");
  if (!contents.trim()) return [];
  const invoices: unknown = JSON.parse(contents);
  if (!Array.isArray(invoices)) {
    throw new Error("Invoice data must be an array.");
  }
  return invoices;
}

function withEffectivePaymentStatus(quotation: Quotation, invoices: unknown[]): Quotation {
  const paymentStatusFromInvoice = linkedInvoiceIsPaid(quotation, invoices);
  const enableRoundOff = quotation.enableRoundOff !== false;
  const unroundedGrandTotal = money(quotation.taxableAmount + quotation.cgst + quotation.sgst + quotation.igst);
  const roundOffCalculation = calculateDocumentRoundOff(unroundedGrandTotal, enableRoundOff);
  return {
    ...quotation,
    shipToLabel: quotation.shipToLabel?.trim() || "Ship To",
    enableRoundOff,
    roundOff: roundOffCalculation.roundOff,
    grandTotal: roundOffCalculation.roundedGrandTotal,
    internalRemark: quotation.internalRemark ?? "",
    paymentStatus: paymentStatusFromInvoice ? "Paid" : quotation.paymentStatus ?? "Unpaid",
    paymentStatusFromInvoice,
  };
}

function ensureDataFile() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(dataFile, "[]", "utf-8");
  }
}

function readQuotations(): Quotation[] {
  return getJsonReadCache(QUOTATION_CACHE_KEY, 10_000, () => {
    ensureDataFile();
    const contents = fs.readFileSync(dataFile, "utf-8");
    if (!contents.trim()) return [];
    const quotations: unknown = JSON.parse(contents);
    if (!Array.isArray(quotations)) {
      throw new Error("Quotation data must be an array.");
    }
  const records = quotations as Array<Quotation & Partial<Pick<Quotation, "companyId" | "companySnapshot" | "templateId" | "shipToSameAsBillTo" | "shipTo" | "convertedInvoiceId" | "convertedInvoiceNumber">>>;
  const companies = readCompanies();
  const settings = readQuotationSettings();
  const defaultCompany = companies.find((company) => company.companyName.toLowerCase() === "indian art")
    ?? companies.find((company) => company.id === settings.defaultCompanyId)
    ?? initialCompany;
  let changed = false;
  const migrated = records.map((quotation) => {
    if (quotation.companyId && quotation.companySnapshot && isQuotationTemplateId(quotation.templateId)
      && typeof quotation.shipToSameAsBillTo === "boolean" && quotation.shipTo) {
      return quotation as Quotation;
    }
    changed = true;
    const sameAsBillTo = quotation.shipToSameAsBillTo ?? true;
    return {
      ...quotation,
      companyId: Number(quotation.companyId) || defaultCompany.id,
      companySnapshot: quotation.companySnapshot ?? snapshotCompany(defaultCompany),
      templateId: isQuotationTemplateId(quotation.templateId) ? quotation.templateId : "classic",
      shipToSameAsBillTo: sameAsBillTo,
      shipTo: normalizeShipTo(quotation.shipTo, quotation, sameAsBillTo),
      convertedInvoiceId: Number(quotation.convertedInvoiceId) || null,
      convertedInvoiceNumber: String(quotation.convertedInvoiceNumber ?? ""),
    } as Quotation;
  });
    if (changed) {
      fs.writeFileSync(dataFile, JSON.stringify(migrated, null, 2), "utf-8");
      invalidateJsonReadCache(QUOTATION_CACHE_KEY);
    }
    return migrated;
  });
}

function readStoredQuotations(): Quotation[] {
  if (!fs.existsSync(dataFile)) return [];
  const contents = fs.readFileSync(dataFile, "utf-8");
  if (!contents.trim()) return [];
  const quotations: unknown = JSON.parse(contents);
  if (!Array.isArray(quotations)) throw new Error("Quotation data must be an array.");
  return quotations as Quotation[];
}

function readQuoteTemplates(): QuoteTemplateRecord<QuotationItem>[] {
  if (!fs.existsSync(quoteTemplatesFile)) return [];
  const contents = fs.readFileSync(quoteTemplatesFile, "utf-8");
  if (!contents.trim()) return [];
  const templates: unknown = JSON.parse(contents);
  if (!Array.isArray(templates)) throw new Error("Quote template data must be an array.");
  return templates as QuoteTemplateRecord<QuotationItem>[];
}

function writeQuoteTemplates(templates: QuoteTemplateRecord<QuotationItem>[]) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(quoteTemplatesFile, JSON.stringify(templates, null, 2), "utf-8");
}

function normalizeAnnexurePhotos(photos: QuotationAnnexurePhoto[] | undefined): QuotationAnnexurePhoto[] {
  if (!Array.isArray(photos)) return [];
  return photos.map((photo) => ({
    id: String(photo.id ?? ""),
    imageUrl: String(photo.imageUrl ?? ""),
    title: String(photo.title ?? "").trim(),
    sizeText: String(photo.sizeText ?? "").trim(),
    description: String(photo.description ?? "").trim(),
  }));
}

function writeQuotations(quotations: Quotation[]) {
  ensureDataFile();
  fs.writeFileSync(dataFile, JSON.stringify(quotations, null, 2), "utf-8");
  invalidateJsonReadCache(QUOTATION_CACHE_KEY);
}

function money(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function finiteNumber(value: unknown, fallback = 0) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function nextQuotationNumber(quotations: Quotation[], year: number, prefix: string, companyId: number) {
  const savedNumbers = quotations
    .filter((quotation) => quotation.companyId === companyId)
    .map((quotation) => quotation.quotationNumber);
  return nextDocumentNumber(savedNumbers, prefix, year);
}

function normalizeQuotation(
  data: QuotationInput,
  id: number,
  quotationNumber: string,
  companyId: number,
  companySnapshot: CompanySnapshot,
  templateId: QuotationTemplateId
): Quotation {
  const rawItems = Array.isArray(data.items) ? (data.items as QuotationItemInput[]) : [];
  const items = rawItems.map((item, index) => {
    const quantity = finiteNumber(item.quantity);
    const rate = finiteNumber(item.rate);
    return {
      id: Number(item.id) || index + 1,
      productId: item.productId === null ? null : Number(item.productId) || null,
      productName: String(item.productName ?? "").trim(),
      productDescription: String(item.productDescription ?? ""),
      productDescriptionEdited: item.productDescriptionEdited === true,
      headingFontSize: normalizeDocumentItemFontSize(item.headingFontSize, 9.5, 8, 12),
      descriptionFontSize: normalizeDocumentItemFontSize(item.descriptionFontSize, 8, 6.5, 14),
      hsn: String(item.hsn ?? "").trim(),
      size: String(item.size ?? ""),
      width: item.width === undefined ? undefined : String(item.width ?? ""),
      height: item.height === undefined ? undefined : String(item.height ?? ""),
      sizeUnit: item.sizeUnit === "Ft" || item.sizeUnit === "Inch" || item.sizeUnit === "mm" ? item.sizeUnit : undefined,
      pieces: Number(item.pieces) > 0 ? finiteNumber(item.pieces) : undefined,
      piecesExplicit: Boolean(item.piecesExplicit),
      unit: String(item.unit ?? "").trim(),
      quantity,
      rate,
      gstRate: finiteNumber(item.gstRate),
      amount: grossItemAmount(quantity, rate),
      customValues: normalizeCustomColumnValues(item.customValues),
    };
  });

  const subtotal = money(items.reduce((total, item) => total + item.amount, 0));
  const discountPercent = finiteNumber(data.discountPercent);
  const itemDiscounts = allocateDiscountAmounts(items.map((item) => item.amount), discountPercent);
  const discountAmount = money(itemDiscounts.reduce((total, amount) => total + amount, 0));
  const taxableAmount = money(subtotal - discountAmount);
  const taxMode: TaxMode = data.taxMode === "interstate" || data.taxMode === "without-gst" ? data.taxMode : "local";
  const totalTax = taxMode === "without-gst" ? 0 : money(items.reduce((total, item, index) =>
    total + money((item.amount - itemDiscounts[index]) * item.gstRate / 100), 0));
  const cgst = taxMode === "local" ? money(totalTax / 2) : 0;
  const sgst = taxMode === "local" ? money(totalTax - cgst) : 0;
  const igst = taxMode === "interstate" ? totalTax : 0;
  const enableRoundOff = data.enableRoundOff !== false;
  const unroundedGrandTotal = money(taxableAmount + cgst + sgst + igst);
  const roundOffCalculation = calculateDocumentRoundOff(unroundedGrandTotal, enableRoundOff);
  const allowedStatuses: QuotationStatus[] = ["Draft", "Sent", "Accepted", "Rejected", "Converted"];
  const status = allowedStatuses.includes(data.status as QuotationStatus)
    ? (data.status as QuotationStatus)
    : "Draft";
  const tableHeaderBgColor = normalizeTableHeaderBgColor(
    data.tableHeaderBgColor ?? data.letterheadSettings?.tableHeaderBgColor,
  );
  const tableHeaderTextColor = normalizeTableHeaderTextColor(
    data.tableHeaderTextColor ?? data.letterheadSettings?.tableHeaderTextColor,
    tableHeaderBgColor,
  );
  const billTo = {
    clientName: String(data.clientName ?? ""),
    companyName: String(data.companyName ?? ""),
    contactPerson: String(data.contactPerson ?? ""),
    mobile: String(data.mobile ?? ""),
    email: String(data.email ?? "").trim(),
    billingAddress: String(data.billingAddress ?? ""),
    city: String(data.city ?? ""),
    state: String(data.state ?? ""),
    pincode: String(data.pincode ?? ""),
    gstin: String(data.gstin ?? ""),
  };
  const shipToSameAsBillTo = data.shipToSameAsBillTo !== false;
  const shipToLabel = String(data.shipToLabel ?? "").trim() || "Ship To";

  return {
    id,
    quotationNumber,
    companyId,
    companySnapshot,
    templateId,
    letterheadSettings: data.letterheadSettings,
    fontSettings: normalizeDocumentFontSettings(data.fontSettings),
    tableHeaderBgColor,
    tableHeaderTextColor,
    quotationDate: String(data.quotationDate ?? ""),
    validUntil: String(data.validUntil ?? ""),
    clientId: Number(data.clientId),
    clientName: String(data.clientName ?? "").trim(),
    companyName: String(data.companyName ?? "").trim(),
    contactPerson: String(data.contactPerson ?? "").trim(),
    mobile: String(data.mobile ?? "").trim(),
    email: String(data.email ?? "").trim(),
    billingAddress: String(data.billingAddress ?? "").trim(),
    city: String(data.city ?? "").trim(),
    state: String(data.state ?? "").trim(),
    pincode: String(data.pincode ?? "").trim(),
    gstin: String(data.gstin ?? "").trim().toUpperCase(),
    shipToSameAsBillTo,
    shipTo: normalizeShipTo(data.shipTo, billTo, shipToSameAsBillTo),
    shipToLabel,
    items,
    discountPercent,
    showGstInPrint: data.showGstInPrint !== false,
    repeatPartyOnAllPages: data.repeatPartyOnAllPages === true,
    showPageNumbers: data.showPageNumbers !== false,
    internalRemark: String(data.internalRemark ?? "").trim(),
    annexurePhotos: normalizeAnnexurePhotos(data.annexurePhotos),
    useLetterheadOnAnnexure: data.useLetterheadOnAnnexure
      ?? (templateId === "custom-letterhead" && Boolean(data.letterheadSettings?.letterheadImage)),
    taxMode,
    subtotal,
    discountAmount,
    taxableAmount,
    cgst,
    sgst,
    igst,
    enableRoundOff,
    roundOff: roundOffCalculation.roundOff,
    grandTotal: roundOffCalculation.roundedGrandTotal,
    description: String(data.description ?? "").trim(),
    notes: String(data.notes ?? "").trim(),
    terms: sanitizeProductDescriptionHtml(String(data.terms ?? "").trim()),
    termsFontSize: normalizeDocumentTermsFontSize(data.termsFontSize),
    status,
    paymentStatus: data.paymentStatus === "Paid" ? "Paid" : "Unpaid",
    convertedInvoiceId: Number(data.convertedInvoiceId) || null,
    convertedInvoiceNumber: String(data.convertedInvoiceNumber ?? ""),
  };
}

function validateQuotation(data: QuotationInput) {
  if (data.tableHeaderBgColor !== undefined && !isDocumentColor(data.tableHeaderBgColor)) {
    return "Table header background color must be a valid hex color.";
  }
  if (data.tableHeaderTextColor !== undefined && !isDocumentColor(data.tableHeaderTextColor)) {
    return "Table header text color must be a valid hex color.";
  }
  if (data.internalRemark !== undefined && typeof data.internalRemark !== "string") {
    return "Internal remark must be text.";
  }
  if (data.annexurePhotos !== undefined) {
    if (!Array.isArray(data.annexurePhotos)) {
      return "Annexure photos must be a list.";
    }
    if (data.annexurePhotos.some((photo) =>
      !photo || typeof photo.id !== "string" || !photo.id.trim()
      || typeof photo.imageUrl !== "string" || !photo.imageUrl.trim()
      || (photo.title !== undefined && typeof photo.title !== "string")
      || (photo.sizeText !== undefined && typeof photo.sizeText !== "string")
      || (photo.description !== undefined && typeof photo.description !== "string")
    )) {
      return "Annexure photos contain invalid data.";
    }
  }
  if (data.useLetterheadOnAnnexure !== undefined && typeof data.useLetterheadOnAnnexure !== "boolean") {
    return "Annexure letterhead setting must be a boolean.";
  }
  if (!Number(data.companyId) || !isQuotationTemplateId(data.templateId)) {
    return "Select a company and quotation template before saving.";
  }
  if (data.taxMode !== undefined && !["local", "interstate", "without-gst"].includes(data.taxMode)) {
    return "Choose a valid tax treatment.";
  }
  if (data.templateId === "custom-letterhead") {
    const letterheadError = validateDocumentLetterheadSettings(data.letterheadSettings, true);
    if (letterheadError) return letterheadError;
  } else if (data.letterheadSettings) {
    const letterheadError = validateDocumentLetterheadSettings(data.letterheadSettings);
    if (letterheadError) return letterheadError;
  }
  if (!String(data.clientName ?? "").trim() || !Number(data.clientId)) {
    return "Select a client before saving the quotation.";
  }
  if (!String(data.quotationDate ?? "").trim()) {
    return "Quotation date is required.";
  }
  if (!Array.isArray(data.items) || data.items.length === 0) {
    return "Add at least one quotation item.";
  }
  for (const rawItem of data.items as QuotationItemInput[]) {
    const quantity = finiteNumber(rawItem.quantity, -1);
    const rate = finiteNumber(rawItem.rate, -1);
    const gstRate = finiteNumber(rawItem.gstRate, -1);
    if (!String(rawItem.productName ?? "").trim() || quantity <= 0 || rate < 0 || gstRate < 0) {
      return "Each item needs a product, positive quantity, and valid rate and GST.";
    }
  }
  const discountPercent = finiteNumber(data.discountPercent, -1);
  if (discountPercent < 0 || discountPercent > 100) {
    return "Discount must be between 0 and 100 percent.";
  }
  return null;
}

export async function GET(request: Request) {
  const accessError = workerModuleAccessError(request, "quotations");
  if (accessError) return accessError;
  try {
    const url = new URL(request.url);
    if (url.searchParams.get("templates") === "1") {
      return NextResponse.json(readQuoteTemplates());
    }
    const quotations = readQuotations().filter((quotation) => quotationScopeAllowed(request, quotation));
    const invoices = readInvoicesForPaymentStatus();
    const id = Number(url.searchParams.get("id"));
    if (Number.isInteger(id) && id > 0) {
      const quotation = quotations.find((entry) => entry.id === id);
      if (quotation && !quotationScopeAllowed(request, quotation)) {
        return NextResponse.json({ error: "This quotation is outside your assigned scope." }, { status: 403 });
      }
      return quotation
        ? NextResponse.json(withEffectivePaymentStatus(quotation, invoices), { headers: { "Cache-Control": "private, max-age=5, stale-while-revalidate=30" } })
        : NextResponse.json({ error: "Quotation was not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    if (url.searchParams.get("summary") === "1") {
      return NextResponse.json(quotations.map((quotation) => ({
        id: quotation.id,
        quotationNumber: quotation.quotationNumber,
        companyId: quotation.companyId,
        clientId: quotation.clientId,
        clientName: quotation.clientName,
        companyName: quotation.companyName,
        city: quotation.city,
        shipToSameAsBillTo: quotation.shipToSameAsBillTo,
        shipTo: quotation.shipTo,
        quotationDate: quotation.quotationDate,
        taxableAmount: quotation.taxableAmount,
        cgst: quotation.cgst,
        sgst: quotation.sgst,
        igst: quotation.igst,
        grandTotal: calculateDocumentRoundOff(
          money(quotation.taxableAmount + quotation.cgst + quotation.sgst + quotation.igst),
          quotation.enableRoundOff !== false,
        ).roundedGrandTotal,
        items: quotation.items.map((item) => ({
          productName: item.productName,
          size: item.size,
          width: item.width,
          height: item.height,
          sizeUnit: item.sizeUnit,
          pieces: item.pieces,
          quantity: item.quantity,
          unit: item.unit,
        })),
      })), { headers: { "Cache-Control": "private, max-age=5, stale-while-revalidate=30" } });
    }
    if (url.searchParams.get("compact") === "1") {
      return NextResponse.json(quotations.map((quotation) => ({
        ...withEffectivePaymentStatus(quotation, invoices),
        companySnapshot: { ...quotation.companySnapshot, logo: "" },
        letterheadSettings: undefined,
        itemCount: quotation.items.length,
        items: undefined,
        itemSearchText: documentItemSearchText(quotation.items),
      })), { headers: { "Cache-Control": "private, max-age=5, stale-while-revalidate=30" } });
    }
    return NextResponse.json(quotations.map((quotation) => withEffectivePaymentStatus(quotation, invoices)), {
      headers: { "Cache-Control": "private, max-age=5, stale-while-revalidate=30" },
    });
  } catch (error) {
    console.error("Quotations GET error:", error);
    return NextResponse.json({ error: "Quotations could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const accessError = workerModuleAccessError(request, "quotations");
  if (accessError) return accessError;
  try {
    const data = (await request.json()) as QuotationInput & {
      action?: string;
      quotationId?: unknown;
      templateName?: unknown;
      templateCategory?: unknown;
    };
    if (data.action === "save-template") {
      const quotationId = Number(data.quotationId);
      const templateName = String(data.templateName ?? "").trim();
      const templateCategory = String(data.templateCategory ?? "General").trim() || "General";
      if (!Number.isInteger(quotationId) || quotationId <= 0 || !templateName || templateName.length > 120) {
        return NextResponse.json({ error: "Choose a quotation and enter a template name of up to 120 characters." }, { status: 400 });
      }
      if (!quoteTemplateCategories.includes(templateCategory as typeof quoteTemplateCategories[number])) {
        return NextResponse.json({ error: "Choose a valid quote template category." }, { status: 400 });
      }
      const source = readStoredQuotations().find((quotation) => quotation.id === quotationId);
      if (!source || !Array.isArray(source.items)) {
        return NextResponse.json({ error: "Quotation was not found or has no reusable items." }, { status: 404 });
      }
      const templates = readQuoteTemplates();
      const template: QuoteTemplateRecord<QuotationItem> = {
        id: templates.reduce((highest, entry) => Math.max(highest, entry.id), 0) + 1,
        isTemplate: true,
        templateName,
        templateCategory,
        sourceQuotationId: source.id,
        companyId: source.companyId,
        companyName: source.companySnapshot?.companyName ?? source.companyName,
        templateId: source.templateId,
        letterheadSettings: source.letterheadSettings,
        items: source.items.map((item) => ({ ...item })),
        discountPercent: Number(source.discountPercent) || 0,
        taxMode: source.taxMode,
        description: String(source.description ?? ""),
        notes: String(source.notes ?? ""),
        terms: String(source.terms ?? ""),
        termsFontSize: source.termsFontSize,
        defaultTotal: Number(source.grandTotal) || 0,
        showGstInPrint: source.showGstInPrint,
        repeatPartyOnAllPages: source.repeatPartyOnAllPages,
        showPageNumbers: source.showPageNumbers,
        tableHeaderBgColor: source.tableHeaderBgColor,
        tableHeaderTextColor: source.tableHeaderTextColor,
        annexurePhotos: normalizeAnnexurePhotos(source.annexurePhotos),
        useLetterheadOnAnnexure: source.useLetterheadOnAnnexure
          ?? (source.templateId === "custom-letterhead" && Boolean(source.letterheadSettings?.letterheadImage)),
      };
      templates.unshift(template);
      writeQuoteTemplates(templates);
      return NextResponse.json(template, { status: 201 });
    }
    const quotationData = data as QuotationInput;
    const scopeCandidate = {
      ...quotationData,
      id: 0,
    } as unknown as Quotation;
    if (!quotationScopeAllowed(request, scopeCandidate)) {
      return NextResponse.json({ error: "This quotation is outside your assigned scope." }, { status: 403 });
    }
    if (quotationData.status === "Converted") {
      return NextResponse.json({ error: "Use Convert to Invoice to convert an accepted quotation." }, { status: 400 });
    }
    const validationError = validateQuotation(quotationData);
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 400 });
    }

    const quotations = readQuotations();
    const company = readCompanies().find((entry) => entry.id === Number(quotationData.companyId) && entry.active);
    if (!company) {
      return NextResponse.json({ error: "Selected company is unavailable for new quotations." }, { status: 400 });
    }
    const requestedNumber = String(quotationData.quotationNumber ?? "").trim();
    if (requestedNumber && quotations.some((quotation) => quotation.companyId === company.id
      && quotation.quotationNumber.toLocaleLowerCase() === requestedNumber.toLocaleLowerCase())) {
      return NextResponse.json({ error: "That quotation number is already in use for this company." }, { status: 409 });
    }
    const id = quotations.reduce((highest, quotation) => Math.max(highest, quotation.id), 0) + 1;
    const year = Number(financialYearForDate(String(quotationData.quotationDate)).replace("FY ", "").slice(0, 4));
    const quotation = normalizeQuotation(
      quotationData,
      id,
      requestedNumber || nextQuotationNumber(quotations, year, company.quotationPrefix || company.code, company.id),
      company.id,
      snapshotCompany(company),
      quotationData.templateId as QuotationTemplateId
    );
    quotations.unshift(quotation);
    writeQuotations(quotations);
    synchronizeTrackingAfterQuotation(quotation);
    return NextResponse.json(quotation, { status: 201 });
  } catch (error) {
    console.error("Quotations POST error:", error);
    return NextResponse.json({ error: "Quotation could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const accessError = workerModuleAccessError(request, "quotations");
  if (accessError) return accessError;
  try {
    const data = (await request.json()) as QuotationInput & { previewSettings?: boolean };
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "A valid quotation ID is required." }, { status: 400 });
    }
    const scopedQuotation = readQuotations().find((quotation) => quotation.id === id);
    if (!scopedQuotation) return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
    if (!quotationScopeAllowed(request, scopedQuotation)) {
      return NextResponse.json({ error: "This quotation is outside your assigned scope." }, { status: 403 });
    }
    if (data.previewSettings === true) {
      if (!isQuotationTemplateId(data.templateId)) {
        return NextResponse.json({ error: "Choose a valid document design." }, { status: 400 });
      }
      if (typeof data.showGstInPrint !== "boolean"
        || typeof data.repeatPartyOnAllPages !== "boolean"
        || typeof data.showPageNumbers !== "boolean") {
        return NextResponse.json({ error: "Preview settings are incomplete." }, { status: 400 });
      }
      const quotations = readQuotations();
      const index = quotations.findIndex((quotation) => quotation.id === id);
      if (index < 0) return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
      const letterheadSettings = data.letterheadSettings ?? quotations[index].letterheadSettings;
      if (!letterheadSettings) return NextResponse.json({ error: "Letterhead calibration settings are required." }, { status: 400 });
      const settingsError = validateDocumentLetterheadSettings(letterheadSettings, data.templateId === "custom-letterhead");
      if (settingsError) return NextResponse.json({ error: settingsError }, { status: 400 });
      if (data.enableRoundOff !== undefined && typeof data.enableRoundOff !== "boolean") {
        return NextResponse.json({ error: "Round Off setting must be a boolean." }, { status: 400 });
      }
      const tableHeaderBgColor = normalizeTableHeaderBgColor(data.tableHeaderBgColor ?? quotations[index].tableHeaderBgColor);
      const enableRoundOff = data.enableRoundOff ?? quotations[index].enableRoundOff !== false;
      const unroundedGrandTotal = money(quotations[index].taxableAmount + quotations[index].cgst + quotations[index].sgst + quotations[index].igst);
      const roundOffCalculation = calculateDocumentRoundOff(unroundedGrandTotal, enableRoundOff);
      const updated = {
        ...quotations[index],
        templateId: data.templateId,
        tableHeaderBgColor,
        tableHeaderTextColor: normalizeTableHeaderTextColor(
          data.tableHeaderTextColor ?? quotations[index].tableHeaderTextColor,
          tableHeaderBgColor,
        ),
        showGstInPrint: data.showGstInPrint,
        repeatPartyOnAllPages: data.repeatPartyOnAllPages,
        showPageNumbers: data.showPageNumbers,
        letterheadSettings,
        enableRoundOff,
        roundOff: roundOffCalculation.roundOff,
        grandTotal: roundOffCalculation.roundedGrandTotal,
      };
      quotations[index] = updated;
      writeQuotations(quotations);
      return NextResponse.json(withEffectivePaymentStatus(updated, readInvoicesForPaymentStatus()));
    }
    if (Object.keys(data).length === 2 && Object.hasOwn(data, "internalRemark")) {
      if (typeof data.internalRemark !== "string") {
        return NextResponse.json({ error: "Internal remark must be text." }, { status: 400 });
      }
      const quotations = readQuotations();
      const index = quotations.findIndex((quotation) => quotation.id === id);
      if (index < 0) return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
      quotations[index] = { ...quotations[index], internalRemark: data.internalRemark.trim() };
      writeQuotations(quotations);
      return NextResponse.json(withEffectivePaymentStatus(quotations[index], readInvoicesForPaymentStatus()));
    }
    if (Object.keys(data).length === 2
      && Object.hasOwn(data, "showGstInPrint")
      && typeof data.showGstInPrint === "boolean") {
      const quotations = readQuotations();
      const index = quotations.findIndex((quotation) => quotation.id === id);
      if (index < 0) return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
      quotations[index] = { ...quotations[index], showGstInPrint: data.showGstInPrint };
      writeQuotations(quotations);
      return NextResponse.json(withEffectivePaymentStatus(quotations[index], readInvoicesForPaymentStatus()));
    }
    if (Object.keys(data).length === 2
      && Object.hasOwn(data, "repeatPartyOnAllPages")
      && typeof data.repeatPartyOnAllPages === "boolean") {
      const quotations = readQuotations();
      const index = quotations.findIndex((quotation) => quotation.id === id);
      if (index < 0) return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
      quotations[index] = { ...quotations[index], repeatPartyOnAllPages: data.repeatPartyOnAllPages };
      writeQuotations(quotations);
      return NextResponse.json(withEffectivePaymentStatus(quotations[index], readInvoicesForPaymentStatus()));
    }
    if (Object.keys(data).length === 2
      && Object.hasOwn(data, "fontSettings")) {
      const quotations = readQuotations();
      const index = quotations.findIndex((quotation) => quotation.id === id);
      if (index < 0) return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
      quotations[index] = { ...quotations[index], fontSettings: normalizeDocumentFontSettings(data.fontSettings) };
      writeQuotations(quotations);
      return NextResponse.json(withEffectivePaymentStatus(quotations[index], readInvoicesForPaymentStatus()));
    }
    if (Object.keys(data).length === 2
      && Object.hasOwn(data, "showPageNumbers")
      && typeof data.showPageNumbers === "boolean") {
      const quotations = readQuotations();
      const index = quotations.findIndex((quotation) => quotation.id === id);
      if (index < 0) return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
      quotations[index] = { ...quotations[index], showPageNumbers: data.showPageNumbers };
      writeQuotations(quotations);
      return NextResponse.json(withEffectivePaymentStatus(quotations[index], readInvoicesForPaymentStatus()));
    }
    const validationError = validateQuotation(data);
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 400 });
    }

    const quotations = readQuotations();
    const index = quotations.findIndex((quotation) => quotation.id === id);
    if (index < 0) {
      return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
    }
    const existing = quotations[index];
    const hasInvoiceLink = existing.status.toLowerCase() === "converted"
      || Boolean(existing.convertedInvoiceId || existing.convertedInvoiceNumber);
    const requestedCompanyId = Number(data.companyId);
    const companyChanged = requestedCompanyId !== existing.companyId;
    const selectedCompany = companyChanged
      ? readCompanies().find((entry) => entry.id === requestedCompanyId && entry.active)
      : null;
    if (companyChanged && !selectedCompany) {
      return NextResponse.json({ error: "Selected company is unavailable for new quotations." }, { status: 400 });
    }
    const requestedNumber = String(data.quotationNumber ?? "").trim() || existing.quotationNumber;
    const targetCompanyId = companyChanged ? selectedCompany!.id : existing.companyId;
    if (quotations.some((quotation) => quotation.id !== id && quotation.companyId === targetCompanyId
      && quotation.quotationNumber.toLocaleLowerCase() === requestedNumber.toLocaleLowerCase())) {
      return NextResponse.json({ error: "That quotation number is already in use for this company." }, { status: 409 });
    }
    const updateData: QuotationInput = {
      ...data,
      internalRemark: String(data.internalRemark ?? existing.internalRemark ?? "").trim(),
      annexurePhotos: data.annexurePhotos ?? existing.annexurePhotos ?? [],
      useLetterheadOnAnnexure: data.useLetterheadOnAnnexure
        ?? existing.useLetterheadOnAnnexure
        ?? (existing.templateId === "custom-letterhead" && Boolean(existing.letterheadSettings?.letterheadImage)),
      showPageNumbers: data.showPageNumbers ?? existing.showPageNumbers,
      ...(hasInvoiceLink ? {
        status: "Converted",
        convertedInvoiceId: existing.convertedInvoiceId ?? null,
        convertedInvoiceNumber: existing.convertedInvoiceNumber ?? "",
      } : {}),
    };
    const updated = normalizeQuotation(
      updateData,
      id,
      requestedNumber,
      companyChanged ? selectedCompany!.id : existing.companyId,
      companyChanged ? snapshotCompany(selectedCompany!) : existing.companySnapshot,
      data.templateId as QuotationTemplateId
    );
    quotations[index] = updated;
    writeQuotations(quotations);
    synchronizeTrackingAfterQuotation(updated, existing);
    return NextResponse.json(withEffectivePaymentStatus(updated, readInvoicesForPaymentStatus()));
  } catch (error) {
    console.error("Quotations PUT error:", error);
    return NextResponse.json({ error: "Quotation could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const accessError = workerModuleAccessError(request, "quotations");
  if (accessError) return accessError;
  try {
    const data = (await request.json()) as { id?: unknown; templateId?: unknown };
    if (Object.hasOwn(data, "templateId")) {
      const templateId = Number(data.templateId);
      if (!Number.isInteger(templateId) || templateId <= 0) {
        return NextResponse.json({ error: "A valid quote template ID is required." }, { status: 400 });
      }
      const templates = readQuoteTemplates();
      const remainingTemplates = templates.filter((template) => template.id !== templateId);
      if (remainingTemplates.length === templates.length) {
        return NextResponse.json({ error: "Quote template was not found." }, { status: 404 });
      }
      writeQuoteTemplates(remainingTemplates);
      return NextResponse.json({ success: true });
    }
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "A valid quotation ID is required." }, { status: 400 });
    }

    const quotations = readQuotations();
    const remaining = quotations.filter((quotation) => quotation.id !== id);
    if (remaining.length === quotations.length) {
      return NextResponse.json({ error: "Quotation was not found." }, { status: 404 });
    }
    const quotation = quotations.find((entry) => entry.id === id);
    if (quotation?.status.toLowerCase() === "converted" || quotation?.convertedInvoiceId || quotation?.convertedInvoiceNumber) {
      return NextResponse.json({ error: "A converted quotation cannot be deleted while it is linked to an invoice." }, { status: 409 });
    }
    writeQuotations(remaining);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Quotations DELETE error:", error);
    return NextResponse.json({ error: "Quotation could not be deleted." }, { status: 500 });
  }
}
