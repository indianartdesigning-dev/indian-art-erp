import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import { readCompanies } from "@/lib/company-data";
import { readRecords } from "@/lib/accounting-store";
import type { Payment } from "@/lib/accounting-types";
import { financialYearForDate } from "@/lib/accounting-math";
import { nextDocumentNumber } from "@/lib/document-numbering";
import {
  isDocumentColor,
  calculateDocumentRoundOff,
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
  type InvoiceAnnexureFields,
  type QuotationAnnexurePhoto,
  validateDocumentLetterheadSettings,
} from "@/lib/company-types";
import { normalizeCustomColumnValues, normalizeDocumentItemFontSize } from "@/lib/document-columns";
import { documentItemSearchText } from "@/lib/document-item-search";
import { allocateDiscountAmounts, grossItemAmount } from "@/lib/item-calculations";
import { synchronizeTrackingAfterInvoice } from "@/lib/tracking-sync";
import { normalizeShipTo, type ShipToDetails } from "@/lib/ship-to";
import { normalizeDocumentTermsFontSize, sanitizeProductDescriptionHtml } from "@/lib/product-description";
import { isQuotationTemplateId } from "@/lib/quotation-templates";
import { getJsonReadCache, invalidateJsonReadCache } from "@/lib/json-read-cache";
import { sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerModuleAccessError } from "@/lib/worker-access";

const INVOICE_CACHE_KEY = "api:invoices";

function invoiceScopeAllowed(request: Request, invoice: Invoice): boolean {
  const session = sessionFromRequest(request);
  if (!session || session.role === "admin") return Boolean(session);
  if (session.role !== "worker") return false;
  const scope = session.workerScopes?.invoices;
  if (scope?.mode !== "assigned") return true;
  const key = branchKeyForRecord("invoices", invoice);
  return Boolean(key && scope.branchKeys.includes(key));
}

type InvoiceStatus = "Draft" | "Sent" | "Paid" | "Partially Paid" | "Overdue" | "Cancelled";
type TaxMode = "local" | "interstate" | "without-gst";

type PartyDetails = {
  name: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
};
type InvoiceShipToDetails = ShipToDetails & { email: string };

type InvoiceItem = {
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
  category: string;
  unit: string;
  quantity: number;
  rate: number;
  discountPercent: number;
  discountAmount: number;
  gstRate: number;
  grossAmount: number;
  taxableAmount: number;
  taxAmount: number;
  amount: number;
  customValues?: Record<string, string>;
};

type Invoice = DocumentPartyRepeatSettings & InvoiceAnnexureFields & DocumentRoundOffFields & DocumentShipToLabelFields & DocumentFontFields & {
  id: number;
  invoiceNumber: string;
  quotationId: number | null;
  quotationNumber: string;
  invoiceDate: string;
  dueDate: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
  clientId: number;
  billTo: PartyDetails;
  shipToSameAsBillTo: boolean;
  shipTo: InvoiceShipToDetails;
  items: InvoiceItem[];
  taxMode: TaxMode;
  paymentTerms: string;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  paymentReceived: number;
  balanceDue: number;
  description: string;
  subject?: string;
  notes: string;
  terms: string;
  termsFontSize?: number;
  status: InvoiceStatus;
  showGstInPrint?: boolean;
  templateId: string;
  letterheadSettings?: DocumentLetterheadSettings;
};

type InvoiceInput = Omit<Partial<Invoice>, "billTo" | "shipTo" | "items"> & {
  billTo?: Partial<PartyDetails>;
  shipTo?: Partial<InvoiceShipToDetails>;
  items?: unknown;
};
type QuoteConversionRecord = {
  id: number;
  quotationNumber?: string;
  status?: string;
  convertedInvoiceId?: number | null;
  convertedInvoiceNumber?: string;
  companyId?: number;
  companySnapshot?: CompanySnapshot;
  clientId?: number;
  clientName?: string;
  companyName?: string;
  contactPerson?: string;
  mobile?: string;
  email?: string;
  billingAddress?: string;
  city?: string;
  state?: string;
  pincode?: string;
  gstin?: string;
  shipToSameAsBillTo?: boolean;
  shipTo?: Partial<ShipToDetails>;
  shipToLabel?: string;
  items?: Array<Partial<InvoiceItem>>;
  discountPercent?: number;
  taxMode?: TaxMode;
  notes?: string;
  terms?: string;
  termsFontSize?: number;
  description?: string;
  templateId?: string;
  letterheadSettings?: DocumentLetterheadSettings;
  showPageNumbers?: boolean;
  tableHeaderBgColor?: string;
  tableHeaderTextColor?: string;
  annexurePhotos?: QuotationAnnexurePhoto[];
  useLetterheadOnAnnexure?: boolean;
};
type InvoiceItemInput = Partial<InvoiceItem>;

const dataDir = path.join(process.cwd(), "data");
const dataFile = path.join(dataDir, "invoices.json");
const statuses: InvoiceStatus[] = ["Draft", "Sent", "Paid", "Partially Paid", "Overdue", "Cancelled"];

function ensureDataFile() {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(dataFile)) fs.writeFileSync(dataFile, "[]", "utf-8");
}

function readInvoices(): Invoice[] {
  return getJsonReadCache(INVOICE_CACHE_KEY, 10_000, () => {
    ensureDataFile();
    const contents = fs.readFileSync(dataFile, "utf-8");
    if (!contents.trim()) return [];
    const data: unknown = JSON.parse(contents);
    if (!Array.isArray(data)) throw new Error("Invoice data must be an array.");
    return data as Invoice[];
  });
}

function writeInvoices(invoices: Invoice[]) {
  ensureDataFile();
  fs.writeFileSync(dataFile, JSON.stringify(invoices, null, 2), "utf-8");
  invalidateJsonReadCache(INVOICE_CACHE_KEY);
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

function readQuotationRecords(): QuoteConversionRecord[] {
  const file = path.join(dataDir, "quotations.json");
  if (!fs.existsSync(file)) return [];
  const contents = fs.readFileSync(file, "utf-8");
  if (!contents.trim()) return [];
  const data: unknown = JSON.parse(contents);
  if (!Array.isArray(data)) throw new Error("Quotation data must be an array.");
  return data as QuoteConversionRecord[];
}

function writeQuotationRecords(quotations: QuoteConversionRecord[]) {
  const file = path.join(dataDir, "quotations.json");
  fs.writeFileSync(file, JSON.stringify(quotations, null, 2), "utf-8");
  invalidateJsonReadCache("api:quotations");
}

function money(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function quotationInvoiceItems(quotation: QuoteConversionRecord): InvoiceItemInput[] {
  const items = quotation.items ?? [];
  const grossAmounts = items.map((item) => grossItemAmount(number(item.quantity), number(item.rate)));
  const discountPercent = Math.min(100, Math.max(0, number(quotation.discountPercent)));
  const discountAmounts = allocateDiscountAmounts(grossAmounts, discountPercent);
  const itemTaxAmounts = items.map((item, index) => money(
    (grossAmounts[index] - discountAmounts[index]) * number(item.gstRate) / 100
  ));

  return items.map((item, index) => {
    const grossAmount = grossAmounts[index];
    const discountAmount = discountAmounts[index];
    return {
      ...item,
      category: "",
      discountPercent,
      discountAmount,
      taxableAmount: money(grossAmount - discountAmount),
      taxAmount: itemTaxAmounts[index],
    };
  });
}

function number(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nextInvoiceNumber(invoices: Invoice[], year: number, prefix: string, companyId: number) {
  const savedNumbers = invoices
    .filter((invoice) => invoice.companyId === companyId)
    .map((invoice) => invoice.invoiceNumber);
  return nextDocumentNumber(savedNumbers, prefix, year);
}

function normalizeInvoice(
  data: InvoiceInput,
  id: number,
  invoiceNumber: string,
  companyId: number,
  companySnapshot: CompanySnapshot
): Invoice {
  const billInput = (data.billTo ?? {}) as Partial<PartyDetails>;
  const billTo: PartyDetails = {
    name: String(billInput.name ?? "").trim(),
    companyName: String(billInput.companyName ?? "").trim(),
    contactPerson: String(billInput.contactPerson ?? "").trim(),
    mobile: String(billInput.mobile ?? "").trim(),
    email: String(billInput.email ?? "").trim(),
    address: String(billInput.address ?? "").trim(),
    city: String(billInput.city ?? "").trim(),
    state: String(billInput.state ?? "").trim(),
    pincode: String(billInput.pincode ?? "").trim(),
    gstin: String(billInput.gstin ?? "").trim().toUpperCase(),
  };
  const sameAsBillTo = data.shipToSameAsBillTo !== false;
  const normalizedShipTo = normalizeShipTo(data.shipTo, {
    clientName: billTo.name,
    companyName: billTo.companyName,
    contactPerson: billTo.contactPerson,
    mobile: billTo.mobile,
    billingAddress: billTo.address,
    city: billTo.city,
    state: billTo.state,
    pincode: billTo.pincode,
    gstin: billTo.gstin,
  }, sameAsBillTo);
  const shipTo: InvoiceShipToDetails = {
    ...normalizedShipTo,
    email: sameAsBillTo ? billTo.email : String(data.shipTo?.email ?? "").trim(),
  };
  const shipToLabel = String(data.shipToLabel ?? "").trim() || "Ship To";

  const taxMode: TaxMode = data.taxMode === "interstate" || data.taxMode === "without-gst" ? data.taxMode : "local";
  const rawItems = Array.isArray(data.items) ? data.items as InvoiceItemInput[] : [];
  const items = rawItems.map((item, index) => {
    const quantity = number(item.quantity);
    const rate = number(item.rate);
    const grossAmount = money(quantity * rate);
    const discountPercent = Math.min(100, Math.max(0, number(item.discountPercent)));
    const discountAmount = data.quotationId
      ? money(Math.min(grossAmount, Math.max(0, number(item.discountAmount))))
      : money(grossAmount * discountPercent / 100);
    const taxableAmount = money(grossAmount - discountAmount);
    const taxAmount = taxMode === "without-gst"
      ? 0
      : data.quotationId
        ? money(number(item.taxAmount))
        : money(taxableAmount * number(item.gstRate) / 100);
    return {
      id: Number(item.id) || index + 1,
      productId: Number(item.productId) || null,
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
      pieces: number(item.pieces) > 0 ? number(item.pieces) : undefined,
      piecesExplicit: Boolean(item.piecesExplicit),
      category: String(item.category ?? "").trim(),
      unit: String(item.unit ?? "").trim(),
      quantity,
      rate,
      customValues: normalizeCustomColumnValues(item.customValues),
      discountPercent,
      discountAmount,
      gstRate: number(item.gstRate),
      grossAmount,
      taxableAmount,
      taxAmount,
      amount: taxableAmount,
    };
  });
  const subtotal = money(items.reduce((sum, item) => sum + item.grossAmount, 0));
  const discountAmount = money(items.reduce((sum, item) => sum + item.discountAmount, 0));
  const taxableAmount = money(items.reduce((sum, item) => sum + item.taxableAmount, 0));
  const totalTax = taxMode === "without-gst" ? 0 : money(items.reduce((sum, item) => sum + item.taxAmount, 0));
  const cgst = taxMode === "local" ? money(totalTax / 2) : 0;
  const sgst = taxMode === "local" ? money(totalTax - cgst) : 0;
  const igst = taxMode === "interstate" ? totalTax : 0;
  const enableRoundOff = data.enableRoundOff !== false;
  const unroundedGrandTotal = money(taxableAmount + cgst + sgst + igst);
  const roundOffCalculation = calculateDocumentRoundOff(unroundedGrandTotal, enableRoundOff);
  const grandTotal = roundOffCalculation.roundedGrandTotal;
  const roundOff = roundOffCalculation.roundOff;
  const paymentReceived = Math.min(grandTotal, Math.max(0, money(number(data.paymentReceived))));
  const balanceDue = money(Math.max(0, grandTotal - paymentReceived));
  const requestedStatus = statuses.includes(data.status as InvoiceStatus) ? data.status as InvoiceStatus : "Draft";
  const status = requestedStatus !== "Cancelled"
    ? paymentReceived >= grandTotal && grandTotal > 0
      ? "Paid"
      : paymentReceived > 0
        ? "Partially Paid"
        : requestedStatus
    : requestedStatus;
  const tableHeaderBgColor = normalizeTableHeaderBgColor(
    data.tableHeaderBgColor ?? data.letterheadSettings?.tableHeaderBgColor,
  );
  const tableHeaderTextColor = normalizeTableHeaderTextColor(
    data.tableHeaderTextColor ?? data.letterheadSettings?.tableHeaderTextColor,
    tableHeaderBgColor,
  );

  return {
    id,
    invoiceNumber,
    quotationId: Number(data.quotationId) || null,
    quotationNumber: String(data.quotationNumber ?? "").trim(),
    invoiceDate: String(data.invoiceDate ?? ""),
    dueDate: String(data.dueDate ?? ""),
    companyId,
    companySnapshot,
    clientId: Number(data.clientId),
    billTo,
    shipToSameAsBillTo: sameAsBillTo,
    shipTo,
    shipToLabel,
    items,
    taxMode,
    paymentTerms: String(data.paymentTerms ?? "").trim(),
    subtotal,
    discountAmount,
    taxableAmount,
    cgst,
    sgst,
    igst,
    enableRoundOff,
    roundOff,
    grandTotal,
    paymentReceived,
    balanceDue,
    description: String(data.description ?? "").trim(),
    subject: String(data.subject ?? "").trim(),
    notes: String(data.notes ?? "").trim(),
    terms: sanitizeProductDescriptionHtml(String(data.terms ?? "").trim()),
    termsFontSize: normalizeDocumentTermsFontSize(data.termsFontSize),
    status,
    showGstInPrint: data.showGstInPrint !== false,
    repeatPartyOnAllPages: data.repeatPartyOnAllPages === true,
    showPageNumbers: data.showPageNumbers !== false,
    internalRemark: String(data.internalRemark ?? "").trim(),
    templateId: String(data.templateId ?? "classic"),
    letterheadSettings: data.letterheadSettings,
    fontSettings: normalizeDocumentFontSettings(data.fontSettings),
    tableHeaderBgColor,
    tableHeaderTextColor,
    annexurePhotos: normalizeAnnexurePhotos(data.annexurePhotos),
    useLetterheadOnAnnexure: data.useLetterheadOnAnnexure
      ?? Boolean(data.letterheadSettings?.letterheadImage),
  };
}

function validateInvoice(data: InvoiceInput) {
  if (data.tableHeaderBgColor !== undefined && !isDocumentColor(data.tableHeaderBgColor)) {
    return "Table header background color must be a valid hex color.";
  }
  if (data.tableHeaderTextColor !== undefined && !isDocumentColor(data.tableHeaderTextColor)) {
    return "Table header text color must be a valid hex color.";
  }
  if (data.annexurePhotos !== undefined) {
    if (!Array.isArray(data.annexurePhotos)) return "Annexure photos must be a list.";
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
  if (data.internalRemark !== undefined && typeof data.internalRemark !== "string") return "Internal remark must be text.";
  if (!Number(data.companyId)) return "Select a company.";
  if (data.taxMode !== undefined && !["local", "interstate", "without-gst"].includes(data.taxMode)) return "Choose a valid tax treatment.";
  if (data.templateId === "custom-letterhead") {
    const letterheadError = validateDocumentLetterheadSettings(data.letterheadSettings, true);
    if (letterheadError) return letterheadError;
  } else if (data.letterheadSettings) {
    const letterheadError = validateDocumentLetterheadSettings(data.letterheadSettings);
    if (letterheadError) return letterheadError;
  }
  if (!Number(data.clientId) || !String(data.billTo?.name ?? "").trim()) return "Select a client.";
  if (!String(data.invoiceDate ?? "").trim()) return "Invoice date is required.";
  if (!Array.isArray(data.items) || data.items.length === 0) return "Add at least one invoice item.";
  for (const item of data.items as InvoiceItemInput[]) {
    if (!String(item.productName ?? "").trim() || number(item.quantity) <= 0 || number(item.rate, -1) < 0 || number(item.gstRate, -1) < 0) {
      return "Each item needs a product, positive quantity, and valid rate and GST.";
    }
    if (number(item.discountPercent) < 0 || number(item.discountPercent) > 100) return "Item discount must be between 0 and 100 percent.";
  }
  return null;
}

export async function GET(request: Request) {
  const accessError = workerModuleAccessError(request, "invoices");
  if (accessError) return accessError;
  try {
    const today = new Date().toISOString().slice(0, 10);
    const url = new URL(request.url);
    const companyId = Number(url.searchParams.get("companyId"));
    let invoices = readInvoices().map((invoice) => {
      const overdue = invoice.dueDate < today
        && invoice.balanceDue > 0
        && invoice.status !== "Draft"
        && invoice.status !== "Cancelled"
        && invoice.status !== "Paid";
      const enableRoundOff = invoice.enableRoundOff !== false;
      const unroundedGrandTotal = money(invoice.taxableAmount + invoice.cgst + invoice.sgst + invoice.igst);
      const roundOffCalculation = calculateDocumentRoundOff(unroundedGrandTotal, enableRoundOff);
      const grandTotal = roundOffCalculation.roundedGrandTotal;
      const paymentReceived = Math.min(grandTotal, Math.max(0, money(invoice.paymentReceived)));
      return {
        ...invoice,
        shipToLabel: invoice.shipToLabel?.trim() || "Ship To",
        enableRoundOff,
        roundOff: roundOffCalculation.roundOff,
        grandTotal,
        balanceDue: money(Math.max(0, grandTotal - paymentReceived)),
        internalRemark: invoice.internalRemark ?? "",
        ...(overdue && invoice.status !== "Overdue" ? { status: "Overdue" as const } : {}),
      };
    });
    invoices = invoices.filter((invoice) => invoiceScopeAllowed(request, invoice));
    const id = Number(url.searchParams.get("id"));
    if (Number.isInteger(id) && id > 0) {
      const invoice = invoices.find((entry) => entry.id === id);
      return invoice
        ? NextResponse.json(invoice, { headers: { "Cache-Control": "private, max-age=5, stale-while-revalidate=30" } })
        : NextResponse.json({ error: "Invoice was not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    const filteredInvoices = companyId ? invoices.filter((invoice) => invoice.companyId === companyId) : invoices;
    if (url.searchParams.get("summary") === "1") {
      return NextResponse.json(filteredInvoices.map((invoice) => ({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        companyId: invoice.companyId,
        clientId: invoice.clientId,
        billTo: invoice.billTo,
        shipToSameAsBillTo: invoice.shipToSameAsBillTo,
        shipTo: invoice.shipTo,
        invoiceDate: invoice.invoiceDate,
        taxableAmount: invoice.taxableAmount,
        cgst: invoice.cgst,
        sgst: invoice.sgst,
        igst: invoice.igst,
        grandTotal: calculateDocumentRoundOff(
          money(invoice.taxableAmount + invoice.cgst + invoice.sgst + invoice.igst),
          invoice.enableRoundOff !== false,
        ).roundedGrandTotal,
        items: invoice.items.map((item) => ({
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
      return NextResponse.json(filteredInvoices.map((invoice) => ({
        ...invoice,
        companySnapshot: { ...invoice.companySnapshot, logo: "" },
        letterheadSettings: undefined,
        items: undefined,
        itemSearchText: documentItemSearchText(invoice.items),
      })), { headers: { "Cache-Control": "private, max-age=5, stale-while-revalidate=30" } });
    }
    return NextResponse.json(filteredInvoices, {
      headers: { "Cache-Control": "private, max-age=5, stale-while-revalidate=30" },
    });
  } catch (error) {
    console.error("Invoices GET error:", error);
    return NextResponse.json({ error: "Invoices could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const accessError = workerModuleAccessError(request, "invoices");
  if (accessError) return accessError;
  try {
    const requestData = await request.json() as InvoiceInput & { action?: string };
    const scopeCandidate = { ...requestData, id: 0 } as unknown as Invoice;
    if (!invoiceScopeAllowed(request, scopeCandidate)) {
      return NextResponse.json({ error: "This invoice is outside your assigned scope." }, { status: 403 });
    }
    const isQuotationConversion = requestData.action === "convert";
    const data = isQuotationConversion ? {
      ...requestData,
      dueDate: "",
      items: [],
      billTo: {},
      shipTo: {},
    } as InvoiceInput : requestData;
    if (!isQuotationConversion) {
      const validationError = validateInvoice(data);
      if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
    }
    const quotationId = Number(data.quotationId) || null;
    const quotationRecords = quotationId ? readQuotationRecords() : null;
    const quoteIndex = quotationId ? quotationRecords!.findIndex((quote) => quote.id === quotationId) : -1;
    const quotation = quotationId ? quotationRecords![quoteIndex] : null;
    if (quotationId && !quotation) return NextResponse.json({ error: "Source quotation was not found." }, { status: 404 });
    if (quotation && (quotation.convertedInvoiceId || quotation.convertedInvoiceNumber)) return NextResponse.json({ error: "This quotation has already been converted." }, { status: 409 });
    if (quotation && quotation.status !== "Accepted") return NextResponse.json({ error: "Only accepted quotations can be converted to invoices." }, { status: 400 });
    if (quotation && Number(quotation.companyId) !== Number(data.companyId)) return NextResponse.json({ error: "Converted invoice must use the quotation's company." }, { status: 400 });
    const company = readCompanies().find((entry) => entry.id === Number(data.companyId) && (quotation ? true : entry.active));
    if (!company) return NextResponse.json({ error: "Selected company is unavailable." }, { status: 400 });
    const invoices = readInvoices();
    const requestedNumber = String(data.invoiceNumber ?? "").trim();
    if (requestedNumber && invoices.some((invoice) => invoice.companyId === company.id
      && invoice.invoiceNumber.toLocaleLowerCase() === requestedNumber.toLocaleLowerCase())) {
      return NextResponse.json({ error: "That invoice number is already in use for this company." }, { status: 409 });
    }
    if (quotationId && invoices.some((invoice) => invoice.quotationId === quotationId)) return NextResponse.json({ error: "An invoice already exists for this quotation." }, { status: 409 });
    const id = invoices.reduce((highest, invoice) => Math.max(highest, invoice.id), 0) + 1;
    const companySnapshot = quotation?.companySnapshot as CompanySnapshot | undefined;
    const invoiceData: InvoiceInput = quotation ? {
      ...data,
      quotationId,
      quotationNumber: String(quotation.quotationNumber ?? ""),
      companyId: Number(quotation.companyId),
      companySnapshot: companySnapshot ?? snapshotCompany(company),
      clientId: Number(quotation.clientId),
      billTo: {
        name: String(quotation.clientName ?? ""),
        companyName: String(quotation.companyName ?? ""),
        contactPerson: String(quotation.contactPerson ?? ""),
        mobile: String(quotation.mobile ?? ""),
        email: String(quotation.email ?? ""),
        address: String(quotation.billingAddress ?? ""),
        city: String(quotation.city ?? ""),
        state: String(quotation.state ?? ""),
        pincode: String(quotation.pincode ?? ""),
        gstin: String(quotation.gstin ?? ""),
      },
      shipToSameAsBillTo: quotation.shipToSameAsBillTo !== false,
      shipTo: { ...quotation.shipTo, email: "" },
      shipToLabel: String(quotation.shipToLabel ?? "").trim() || "Ship To",
      items: quotationInvoiceItems(quotation),
      taxMode: quotation.taxMode,
      showPageNumbers: data.showPageNumbers ?? quotation.showPageNumbers,
      paymentReceived: 0,
      notes: String(quotation.notes ?? ""),
      terms: String(quotation.terms ?? ""),
      termsFontSize: normalizeDocumentTermsFontSize(quotation.termsFontSize),
      description: "",
      subject: "",
      status: "Draft",
      templateId: String(quotation.templateId ?? data.templateId ?? "classic"),
      tableHeaderBgColor: quotation.tableHeaderBgColor,
      tableHeaderTextColor: quotation.tableHeaderTextColor,
      letterheadSettings: quotation.templateId === "custom-letterhead" && quotation.letterheadSettings
        ? {
          ...quotation.letterheadSettings,
          letterheadTopMarginMm: Math.max(50, quotation.letterheadSettings.letterheadTopMarginMm),
        }
        : quotation.letterheadSettings,
      annexurePhotos: (quotation.annexurePhotos ?? []).map((photo) => ({
        ...photo,
        id: `annexure-${randomUUID()}`,
      })),
      useLetterheadOnAnnexure: quotation.useLetterheadOnAnnexure
        ?? Boolean(quotation.letterheadSettings?.letterheadImage),
    } : data;
    const fiscalYear = financialYearForDate(String(data.invoiceDate)).replace("FY ", "").slice(0, 4);
    const invoice = normalizeInvoice(invoiceData, id, requestedNumber || nextInvoiceNumber(invoices, Number(fiscalYear), company.invoicePrefix || `${company.code}-INV`, company.id), company.id, companySnapshot ?? snapshotCompany(company));
    invoices.unshift(invoice);
    writeInvoices(invoices);
    if (quotation && quotationRecords) {
      quotationRecords[quoteIndex] = { ...quotation, status: "Converted", convertedInvoiceId: invoice.id, convertedInvoiceNumber: invoice.invoiceNumber };
      writeQuotationRecords(quotationRecords);
    }
    synchronizeTrackingAfterInvoice();
    return NextResponse.json(invoice, { status: 201 });
  } catch (error) {
    console.error("Invoices POST error:", error);
    return NextResponse.json({ error: "Invoice could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const accessError = workerModuleAccessError(request, "invoices");
  if (accessError) return accessError;
  try {
    const data = await request.json() as InvoiceInput & { previewSettings?: boolean };
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid invoice ID is required." }, { status: 400 });
    const scopedInvoice = readInvoices().find((invoice) => invoice.id === id);
    if (!scopedInvoice) return NextResponse.json({ error: "Invoice was not found." }, { status: 404 });
    if (!invoiceScopeAllowed(request, scopedInvoice)) {
      return NextResponse.json({ error: "This invoice is outside your assigned scope." }, { status: 403 });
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
      if (data.enableRoundOff !== undefined && typeof data.enableRoundOff !== "boolean") {
        return NextResponse.json({ error: "Round Off setting must be a boolean." }, { status: 400 });
      }
      const invoices = readInvoices();
      const index = invoices.findIndex((invoice) => invoice.id === id);
      if (index < 0) return NextResponse.json({ error: "Invoice was not found." }, { status: 404 });
      const letterheadSettings = data.letterheadSettings ?? invoices[index].letterheadSettings;
      if (!letterheadSettings) return NextResponse.json({ error: "Letterhead calibration settings are required." }, { status: 400 });
      const settingsError = validateDocumentLetterheadSettings(letterheadSettings, data.templateId === "custom-letterhead");
      if (settingsError) return NextResponse.json({ error: settingsError }, { status: 400 });
      const tableHeaderBgColor = normalizeTableHeaderBgColor(data.tableHeaderBgColor ?? invoices[index].tableHeaderBgColor);
      const enableRoundOff = data.enableRoundOff ?? invoices[index].enableRoundOff !== false;
      const unroundedGrandTotal = money(invoices[index].taxableAmount + invoices[index].cgst + invoices[index].sgst + invoices[index].igst);
      const roundOffCalculation = calculateDocumentRoundOff(unroundedGrandTotal, enableRoundOff);
      const grandTotal = roundOffCalculation.roundedGrandTotal;
      const paymentReceived = Math.min(grandTotal, Math.max(0, money(invoices[index].paymentReceived)));
      const updated = {
        ...invoices[index],
        templateId: data.templateId,
        tableHeaderBgColor,
        tableHeaderTextColor: normalizeTableHeaderTextColor(
          data.tableHeaderTextColor ?? invoices[index].tableHeaderTextColor,
          tableHeaderBgColor,
        ),
        showGstInPrint: data.showGstInPrint,
        repeatPartyOnAllPages: data.repeatPartyOnAllPages,
        showPageNumbers: data.showPageNumbers,
        letterheadSettings,
        enableRoundOff,
        roundOff: roundOffCalculation.roundOff,
        grandTotal,
        paymentReceived,
        balanceDue: money(Math.max(0, grandTotal - paymentReceived)),
        status: invoices[index].status !== "Cancelled"
          ? paymentReceived >= grandTotal && grandTotal > 0
            ? "Paid"
            : paymentReceived > 0
              ? "Partially Paid"
              : invoices[index].status
          : invoices[index].status,
      };
      invoices[index] = updated;
      writeInvoices(invoices);
      return NextResponse.json(updated);
    }
    if (Object.keys(data).length === 2 && Object.hasOwn(data, "internalRemark")) {
      if (typeof data.internalRemark !== "string") return NextResponse.json({ error: "Internal remark must be text." }, { status: 400 });
      const invoices = readInvoices();
      const index = invoices.findIndex((invoice) => invoice.id === id);
      if (index < 0) return NextResponse.json({ error: "Invoice was not found." }, { status: 404 });
      invoices[index] = { ...invoices[index], internalRemark: data.internalRemark.trim() };
      writeInvoices(invoices);
      return NextResponse.json(invoices[index]);
    }
    if (Object.keys(data).length === 2
      && Object.hasOwn(data, "showGstInPrint")
      && typeof data.showGstInPrint === "boolean") {
      const invoices = readInvoices();
      const index = invoices.findIndex((invoice) => invoice.id === id);
      if (index < 0) return NextResponse.json({ error: "Invoice was not found." }, { status: 404 });
      invoices[index] = { ...invoices[index], showGstInPrint: data.showGstInPrint };
      writeInvoices(invoices);
      return NextResponse.json(invoices[index]);
    }
    if (Object.keys(data).length === 2
      && Object.hasOwn(data, "repeatPartyOnAllPages")
      && typeof data.repeatPartyOnAllPages === "boolean") {
      const invoices = readInvoices();
      const index = invoices.findIndex((invoice) => invoice.id === id);
      if (index < 0) return NextResponse.json({ error: "Invoice was not found." }, { status: 404 });
      invoices[index] = { ...invoices[index], repeatPartyOnAllPages: data.repeatPartyOnAllPages };
      writeInvoices(invoices);
      return NextResponse.json(invoices[index]);
    }
    if (Object.keys(data).length === 2
      && Object.hasOwn(data, "fontSettings")) {
      const invoices = readInvoices();
      const index = invoices.findIndex((invoice) => invoice.id === id);
      if (index < 0) return NextResponse.json({ error: "Invoice was not found." }, { status: 404 });
      invoices[index] = { ...invoices[index], fontSettings: normalizeDocumentFontSettings(data.fontSettings) };
      writeInvoices(invoices);
      return NextResponse.json(invoices[index]);
    }
    if (Object.keys(data).length === 2
      && Object.hasOwn(data, "showPageNumbers")
      && typeof data.showPageNumbers === "boolean") {
      const invoices = readInvoices();
      const index = invoices.findIndex((invoice) => invoice.id === id);
      if (index < 0) return NextResponse.json({ error: "Invoice was not found." }, { status: 404 });
      invoices[index] = { ...invoices[index], showPageNumbers: data.showPageNumbers };
      writeInvoices(invoices);
      return NextResponse.json(invoices[index]);
    }
    const validationError = validateInvoice(data);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
    const invoices = readInvoices();
    const index = invoices.findIndex((invoice) => invoice.id === id);
    if (index < 0) return NextResponse.json({ error: "Invoice was not found." }, { status: 404 });
    const existing = invoices[index];
    if (data.quotationId !== undefined && Number(data.quotationId || 0) !== Number(existing.quotationId || 0)) {
      return NextResponse.json({ error: "Invoice quotation reference cannot be changed." }, { status: 400 });
    }
    const companyChanged = Number(data.companyId) !== existing.companyId;
    if (companyChanged) return NextResponse.json({ error: "An issued invoice cannot be moved to another company. Duplicate it to create a new company invoice." }, { status: 400 });
    const requestedNumber = String(data.invoiceNumber ?? "").trim() || existing.invoiceNumber;
    if (invoices.some((invoice) => invoice.id !== id && invoice.companyId === existing.companyId
      && invoice.invoiceNumber.toLocaleLowerCase() === requestedNumber.toLocaleLowerCase())) {
      return NextResponse.json({ error: "That invoice number is already in use for this company." }, { status: 409 });
    }
    const invoicePayments = readRecords<Payment>("payments.json").filter((payment) =>
      payment.status !== "Cancelled" && payment.documentType === "invoice" && payment.documentId === id && payment.companyId === existing.companyId);
    const linkedPaymentTotal = invoicePayments.reduce((sum, payment) => sum + payment.amount, 0);
    const unlinkedPaymentTotal = Math.max(0, existing.paymentReceived - linkedPaymentTotal);
    const updated = normalizeInvoice(
      {
        ...data,
        internalRemark: String(data.internalRemark ?? existing.internalRemark ?? "").trim(),
        paymentReceived: unlinkedPaymentTotal + linkedPaymentTotal,
        showPageNumbers: data.showPageNumbers ?? existing.showPageNumbers,
        annexurePhotos: data.annexurePhotos ?? existing.annexurePhotos ?? [],
        useLetterheadOnAnnexure: data.useLetterheadOnAnnexure
          ?? existing.useLetterheadOnAnnexure
          ?? Boolean(existing.letterheadSettings?.letterheadImage),
      },
      id,
      requestedNumber,
      existing.companyId,
      existing.companySnapshot
    );
    if (updated.paymentReceived + 0.001 < unlinkedPaymentTotal + linkedPaymentTotal) {
      return NextResponse.json({ error: "Invoice total cannot be reduced below its recorded payments." }, { status: 400 });
    }
    if (data.status === "Cancelled" && linkedPaymentTotal > 0) {
      return NextResponse.json({ error: "An invoice with recorded payments cannot be cancelled. Cancel its payments first." }, { status: 409 });
    }
    invoices[index] = updated;
    writeInvoices(invoices);
    synchronizeTrackingAfterInvoice();
    return NextResponse.json(updated);
  } catch (error) {
    console.error("Invoices PUT error:", error);
    return NextResponse.json({ error: "Invoice could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const accessError = workerModuleAccessError(request, "invoices");
  if (accessError) return accessError;
  try {
    const data = await request.json() as { id?: unknown; quotationId?: unknown };
    const id = Number(data.id);
    const requestedQuotationId = Number(data.quotationId);
    const hasInvoiceId = Number.isInteger(id) && id > 0;
    const hasQuotationId = Number.isInteger(requestedQuotationId) && requestedQuotationId > 0;
    if (!hasInvoiceId && !hasQuotationId) return NextResponse.json({ error: "A valid invoice or quotation ID is required." }, { status: 400 });
    const invoices = readInvoices();
    const quotations = hasQuotationId ? readQuotationRecords() : null;
    const quotationIndex = quotations?.findIndex((quotation) => quotation.id === requestedQuotationId) ?? -1;
    const quotation = quotationIndex >= 0 ? quotations?.[quotationIndex] : undefined;
    const invoice = (hasInvoiceId ? invoices.find((entry) => entry.id === id) : undefined)
      ?? (hasQuotationId
        ? invoices.find((entry) => Number(entry.quotationId) === requestedQuotationId)
          ?? (quotation?.convertedInvoiceId ? invoices.find((entry) => entry.id === Number(quotation.convertedInvoiceId)) : undefined)
          ?? (quotation?.convertedInvoiceNumber
            ? invoices.find((entry) => entry.invoiceNumber.toLocaleLowerCase() === String(quotation.convertedInvoiceNumber).toLocaleLowerCase())
            : undefined)
        : undefined);
    if (invoice && !invoiceScopeAllowed(request, invoice)) {
      return NextResponse.json({ error: "This invoice is outside your assigned scope." }, { status: 403 });
    }
    if (!invoice) {
      if (!hasQuotationId || quotationIndex < 0 || !quotation
        || (String(quotation.status ?? "").toLowerCase() !== "converted" && !quotation.convertedInvoiceId && !quotation.convertedInvoiceNumber)) {
        return NextResponse.json({ error: "Invoice was not found." }, { status: 404 });
      }
      if (hasInvoiceId && quotation.convertedInvoiceId && Number(quotation.convertedInvoiceId) !== id) {
        return NextResponse.json({ error: "The invoice is not linked to this quotation." }, { status: 409 });
      }
      quotations![quotationIndex] = { ...quotation, status: "Accepted", convertedInvoiceId: null, convertedInvoiceNumber: "" };
      writeQuotationRecords(quotations!);
      synchronizeTrackingAfterInvoice();
      return NextResponse.json({ success: true });
    }
    if (hasQuotationId && invoice.quotationId && Number(invoice.quotationId) !== requestedQuotationId) {
      return NextResponse.json({ error: "The invoice is not linked to this quotation." }, { status: 409 });
    }
    if (hasQuotationId && !invoice.quotationId && (!quotation
      || (Number(quotation.convertedInvoiceId) !== invoice.id
        && String(quotation.convertedInvoiceNumber ?? "").toLocaleLowerCase() !== invoice.invoiceNumber.toLocaleLowerCase()))) {
      return NextResponse.json({ error: "The invoice is not linked to this quotation." }, { status: 409 });
    }
    const linkedPayments = readRecords<Payment>("payments.json").some((payment) =>
      payment.status !== "Cancelled" && payment.documentType === "invoice" && payment.documentId === invoice.id && payment.companyId === invoice.companyId);
    if (linkedPayments) return NextResponse.json({ error: "An invoice with recorded payments cannot be deleted. Cancel its payments first." }, { status: 409 });
    const remaining = invoices.filter((entry) => entry.id !== invoice.id);
    writeInvoices(remaining);
    const linkedQuotationId = Number(invoice.quotationId) || (hasQuotationId ? requestedQuotationId : 0);
    const linkedQuotations = quotations ?? (linkedQuotationId ? readQuotationRecords() : null);
    const linkedQuotationIndex = linkedQuotations?.findIndex((entry) => entry.id === linkedQuotationId) ?? -1;
    if (linkedQuotations && linkedQuotationIndex >= 0) {
      const linkedQuotation = linkedQuotations[linkedQuotationIndex];
      const isLinkedInvoice = invoice.quotationId === linkedQuotation.id
        || Number(linkedQuotation.convertedInvoiceId) === invoice.id
        || String(linkedQuotation.convertedInvoiceNumber ?? "").toLocaleLowerCase() === invoice.invoiceNumber.toLocaleLowerCase();
      if (isLinkedInvoice) {
        linkedQuotations[linkedQuotationIndex] = {
          ...linkedQuotation,
          status: "Accepted",
          convertedInvoiceId: null,
          convertedInvoiceNumber: "",
        };
        try {
          writeQuotationRecords(linkedQuotations);
        } catch (error) {
          writeInvoices(invoices);
          throw error;
        }
      }
    }
    synchronizeTrackingAfterInvoice();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Invoices DELETE error:", error);
    return NextResponse.json({ error: "Invoice could not be deleted." }, { status: 500 });
  }
}
