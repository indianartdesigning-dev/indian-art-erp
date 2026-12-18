"use client";

import Image from "next/image";
import DocumentTemplateThumbnail from "@/components/document-template-thumbnail";
import DocumentLetterheadTemplateControls from "@/components/document-letterhead-template-controls";
import LetterheadCalibrationPanel from "@/components/letterhead-calibration-panel";
import DocumentPreviewPaper, { DocumentDescriptionBlock, type DocumentPreviewCalibrationApi } from "@/components/document-preview-paper";
import { ItemDescriptionEditor } from "@/components/item-description-editor";
import {
  formatCompanyAddress,
  stripRepeatedGstinPrefix,
  TallyGSTStandardFooter,
  TallyGSTStandardHeader,
  TallyGSTStandardPartyBlock,
  TallyGSTStandardSummary,
  TallyGSTStandardTaxSummary,
} from "@/components/tally-gst-standard-document";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { calculateDocumentRoundOff, customLetterheadDocumentSettings, defaultCompanyDocumentSettings, defaultDocumentLetterheadSettings, normalizeDocumentFontSettings, type CompanyProfile, type CompanySnapshot, type DocumentLetterheadSettings, type DocumentPartyRepeatSettings, type DocumentRoundOffFields, type DocumentShipToLabelFields, type DocumentFontFields, type DocumentFontSettings, type InvoiceAnnexureFields, type QuotationAnnexurePhoto, type QuotationSettings, validateDocumentLetterheadSettings } from "@/lib/company-types";
import { AllItemsFontControls, DocumentColumnSettingsButton, DocumentFontControls, DocumentItemPreviewTable, DocumentItemTable, useDocumentColumnSettings } from "@/components/document-column-settings";
import { activeDocumentColumnLayout } from "@/lib/document-columns";
import { cachedReferenceFetch, invalidateReferenceFetch } from "@/lib/reference-fetch-cache";
import { nextDocumentNumber } from "@/lib/document-numbering";
import { allocateDiscountAmounts, grossItemAmount } from "@/lib/item-calculations";
import { compressAnnexurePhotos } from "@/lib/annexure-photos";
import { buildClientFilterOptions, clientFilterKey } from "@/lib/client-filter-options";
import { buildCompanyFilterOptions, matchesCompanyFilter, normalizeCompanyName } from "@/lib/company-filter";
import { calculateSquareFeetFromSize, formatItemSizeValue, itemSizeValues, type ItemSizeField } from "@/lib/item-size";
import { documentUnitOptions } from "@/lib/document-units";
import { itemDescriptionForDocument, normalizeDocumentTermsFontSize, normalizeProductDescriptionFontSizes, renderProductDescriptionHtml } from "@/lib/product-description";
import type { InvoicePdfData } from "@/lib/invoice-pdf";
import { getQuotationTemplate, isQuotationTemplateId, quotationTemplates, type QuotationTemplateId } from "@/lib/quotation-templates";
import { snapshotCompany } from "@/lib/company-types";
import {
  normalizeShipToDetails,
  shipToRegisterDetails,
  shipToSearchText,
  shipToFromBillTo,
  uniqueShipToBranches,
  upsertShipToBranch,
  type ShipToDetails,
} from "@/lib/ship-to";

type Client = {
  id: number;
  name: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  email: string;
  billingAddress: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  paymentTerms: string;
  active: boolean;
  savedBranches?: ShipToDetails[];
};

type ClientDraft = Pick<Client, "name" | "companyName" | "contactPerson" | "mobile" | "email" | "billingAddress" | "city" | "state" | "pincode" | "gstin">;

type Product = {
  id: number;
  name: string;
  category: string;
  hsn?: string;
  unit: string;
  salesRate: number;
  gst: number;
  description?: string;
  active: boolean;
};

type ProductDraft = {
  name: string;
  category: string;
  unit: string;
  salesRate: number;
  gst: number;
  hsn: string;
  description: string;
};

type QuotationForConversion = DocumentPartyRepeatSettings & {
  id: number;
  quotationNumber: string;
  status: string;
  convertedInvoiceId?: number | null;
  convertedInvoiceNumber?: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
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
  items: Array<{ id: number; productId: number | null; productName: string; productDescription?: string; productDescriptionEdited?: boolean; headingFontSize?: number; descriptionFontSize?: number; hsn?: string; size?: string; width?: string; height?: string; sizeUnit?: "Ft" | "Inch" | "mm"; pieces?: number; piecesExplicit?: boolean; unit: string; quantity: number; rate: number; gstRate: number; customValues?: Record<string, string> }>;
  discountPercent: number;
  showGstInPrint?: boolean;
  enableRoundOff?: boolean;
  shipToLabel?: string;
  taxMode: TaxMode;
  description?: string;
  notes: string;
  terms: string;
  termsFontSize?: number;
  templateId: QuotationTemplateId;
  letterheadSettings?: DocumentLetterheadSettings;
};

type InvoiceStatus = "Draft" | "Sent" | "Paid" | "Partially Paid" | "Overdue" | "Cancelled";
type InvoicePaymentFilter = "All" | "Unpaid" | "Partially Paid" | "Paid";
type TaxMode = "local" | "interstate" | "without-gst";
function hasStandardDocumentHeader(templateId: QuotationTemplateId) {
  return ["classic", "modern", "premium-dark", "minimal", "corporate", "bold-header", "executive-striped", "royal-bank-ledger", "clean-modern-boxed"].includes(templateId);
}

const retiredExecutiveTemplateIds: readonly string[] = [
  "architectural-minimal",
  "corporate-double-frame",
  "modern-accent-sidebar",
  "simple-gst",
  "elegant-gold",
  "bold-header",
];
const availableQuotationTemplates = quotationTemplates.filter(
  (template) => !retiredExecutiveTemplateIds.includes(template.id),
);

function availableTemplateId(value: unknown): QuotationTemplateId {
  if (String(value) === "bold-header") return "classic";
  if (String(value) === "simple-gst" || String(value) === "elegant-gold") return "classic";
  if (retiredExecutiveTemplateIds.includes(String(value))) return "executive-striped";
  return isQuotationTemplateId(value) ? value : "classic";
}

function getAvailableQuotationTemplate(value: unknown) {
  return getQuotationTemplate(availableTemplateId(value));
}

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
  createdAt?: string;
  updatedAt?: string;
  invoiceNumber: string;
  itemSearchText?: string;
  quotationId: number | null;
  quotationNumber: string;
  invoiceDate: string;
  dueDate: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
  company?: Partial<CompanyProfile> & { name?: string };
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
  templateId: QuotationTemplateId;
  letterheadSettings?: DocumentLetterheadSettings;
};
type InvoiceForm = {
  invoiceNumber: string;
  quotationId: number | null;
  quotationNumber: string;
  invoiceDate: string;
  dueDate: string;
  companyId: string;
  companySnapshot: CompanySnapshot | null;
  clientId: string;
  billTo: PartyDetails;
  shipToSameAsBillTo: boolean;
  shipTo: InvoiceShipToDetails;
  shipToLabel: string;
  items: InvoiceItem[];
  taxMode: TaxMode;
  paymentTerms: string;
  paymentReceived: string;
  description: string;
  notes: string;
  terms: string;
  termsFontSize: number;
  status: InvoiceStatus;
  templateId: QuotationTemplateId;
  showGstInPrint: boolean;
  enableRoundOff: boolean;
  repeatPartyOnAllPages: boolean;
  showPageNumbers: boolean;
  letterheadSettings: DocumentLetterheadSettings;
  annexurePhotos: QuotationAnnexurePhoto[];
  useLetterheadOnAnnexure: boolean;
};
type InvoicePdfBatch = {
  id: string;
  invoiceIds: number[];
  index: number;
  printWindow: Window;
  stage: "loading" | "printing";
};
type Totals = {
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  roundOff: number;
  paymentReceived: number;
  balanceDue: number;
};

const statuses: InvoiceStatus[] = ["Draft", "Sent", "Paid", "Partially Paid", "Overdue", "Cancelled"];
const termsOptions = ["Advance", "Immediate", "7 Days", "15 Days", "30 Days", "45 Days", "60 Days"];
const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";
const emptyParty: PartyDetails = { name: "", companyName: "", contactPerson: "", mobile: "", email: "", address: "", city: "", state: "", pincode: "", gstin: "" };
const emptyShipTo: InvoiceShipToDetails = { name: "", companyName: "", contactPerson: "", mobile: "", email: "", address: "", city: "", state: "", pincode: "", gstin: "" };

function invoiceShipToFromBillTo(billTo: PartyDetails): InvoiceShipToDetails {
  return {
    ...shipToFromBillTo({
      clientName: billTo.name,
      companyName: billTo.companyName,
      contactPerson: billTo.contactPerson,
      mobile: billTo.mobile,
      billingAddress: billTo.address,
      city: billTo.city,
      state: billTo.state,
      pincode: billTo.pincode,
      gstin: billTo.gstin,
    }),
    email: billTo.email,
  };
}

function nextInvoiceNumber(invoices: Invoice[], company: CompanyProfile, date: string) {
  const parsedDate = new Date(`${date}T00:00:00`);
  const year = parsedDate.getMonth() >= 3 ? parsedDate.getFullYear() : parsedDate.getFullYear() - 1;
  const prefix = company.invoicePrefix || `${company.code}-INV`;
  const savedNumbers = invoices
    .filter((invoice) => invoice.companyId === company.id)
    .map((invoice) => invoice.invoiceNumber);
  return nextDocumentNumber(savedNumbers, prefix, year);
}

function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function invoiceItemAmounts(item: InvoiceItem, quantity: number, taxMode: TaxMode): Pick<InvoiceItem, "grossAmount" | "discountAmount" | "taxableAmount" | "taxAmount" | "amount"> {
  const grossAmount = grossItemAmount(quantity, Number(item.rate) || 0);
  const discountAmount = roundMoney(grossAmount * Number(item.discountPercent || 0) / 100);
  const taxableAmount = roundMoney(grossAmount - discountAmount);
  const taxAmount = taxMode === "without-gst"
    ? 0
    : roundMoney(taxableAmount * Number(item.gstRate || 0) / 100);
  return { grossAmount, discountAmount, taxableAmount, taxAmount, amount: taxableAmount };
}

function currency(value: number) {
  const amount = Number(value || 0);
  return `${amount < 0 ? "-₹" : "₹"}${Math.abs(amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function roundOffCurrency(value: number) {
  const amount = Number(value || 0);
  const absoluteAmount = Math.abs(amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return amount > 0 ? `+ ₹${absoluteAmount}` : amount < 0 ? `- ₹${absoluteAmount}` : `₹${absoluteAmount}`;
}

function csvCell(value: unknown) {
  if (typeof value === "number") return value.toFixed(2);
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function dateLabel(value: string) {
  if (!value) return "-";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function blankItem(id = 1): InvoiceItem {
  return { id, productId: null, productName: "", headingFontSize: 9.5, descriptionFontSize: 8.5, hsn: "", size: "", width: "", height: "", sizeUnit: "Ft", pieces: 1, category: "", unit: "", quantity: 1, rate: 0, discountPercent: 0, discountAmount: 0, gstRate: 0, grossAmount: 0, taxableAmount: 0, taxAmount: 0, amount: 0 };
}

function blankForm(): InvoiceForm {
  return {
    invoiceNumber: "",
    quotationId: null,
    quotationNumber: "",
    invoiceDate: "",
    dueDate: "",
    companyId: "",
    companySnapshot: null,
    clientId: "",
    billTo: { ...emptyParty },
    shipToSameAsBillTo: true,
    shipTo: { ...emptyShipTo },
    shipToLabel: "Ship To",
    items: [blankItem()],
    taxMode: "local",
    paymentTerms: "Immediate",
    paymentReceived: "0",
    description: "",
    notes: "",
    terms: "",
    termsFontSize: 8.5,
    status: "Draft",
    templateId: "classic",
    showGstInPrint: true,
    enableRoundOff: true,
    repeatPartyOnAllPages: false,
    showPageNumbers: true,
    letterheadSettings: defaultDocumentLetterheadSettings(),
    annexurePhotos: [],
    useLetterheadOnAnnexure: false,
  };
}

function letterheadSettingsForCompany(company: CompanyProfile | null | undefined, customLetterheadActive = false) {
  const settings = company ? {
    letterheadImage: company.letterheadImage,
    letterheadTopMarginMm: company.letterheadTopMarginMm,
    continuationTopMarginMm: company.continuationTopMarginMm,
    letterheadBottomMarginMm: company.letterheadBottomMarginMm ?? (company.letterheadImage ? 45 : 0),
    letterheadLeftPaddingMm: company.letterheadLeftPaddingMm,
    letterheadRightPaddingMm: company.letterheadRightPaddingMm,
    letterheadContentScalePercent: company.letterheadContentScalePercent,
    showSealOnLetterhead: company.showSealOnLetterhead,
    letterheadSealPosition: company.letterheadSealPosition,
    contentScalePercent: company.contentScalePercent ?? 100,
    tableHeaderBgColor: company.tableHeaderBgColor,
    tableHeaderTextColor: company.tableHeaderTextColor,
    documentTextColor: company.documentTextColor,
    partyNameColor: company.partyNameColor,
  } : {};
  return customLetterheadActive
    ? customLetterheadDocumentSettings({
      ...settings,
      letterheadBottomMarginMm: company?.letterheadBottomMarginMm,
    })
    : defaultDocumentLetterheadSettings(settings);
}

function calculateTotals(items: InvoiceItem[], taxMode: TaxMode, received: string, preserveItemAmounts = false, enableRoundOff = true): Totals {
  const lineTotals = items.map((item) => {
    const grossAmount = grossItemAmount(Number(item.quantity || 0), Number(item.rate || 0));
    const discountAmount = preserveItemAmounts
      ? roundMoney(Number(item.discountAmount || 0))
      : roundMoney(grossAmount * Number(item.discountPercent || 0) / 100);
    const taxableAmount = roundMoney(grossAmount - discountAmount);
    return {
      grossAmount,
      discountAmount,
      taxableAmount,
      taxAmount: taxMode === "without-gst"
        ? 0
        : preserveItemAmounts
          ? roundMoney(Number(item.taxAmount || 0))
          : roundMoney(taxableAmount * Number(item.gstRate || 0) / 100),
    };
  });
  const subtotal = roundMoney(lineTotals.reduce((sum, line) => sum + line.grossAmount, 0));
  const discountAmount = roundMoney(lineTotals.reduce((sum, line) => sum + line.discountAmount, 0));
  const taxableAmount = roundMoney(lineTotals.reduce((sum, line) => sum + line.taxableAmount, 0));
  const tax = taxMode === "without-gst" ? 0 : roundMoney(lineTotals.reduce((sum, line) => sum + line.taxAmount, 0));
  const cgst = taxMode === "local" ? roundMoney(tax / 2) : 0;
  const sgst = taxMode === "local" ? roundMoney(tax - cgst) : 0;
  const igst = taxMode === "interstate" ? tax : 0;
  const unroundedGrandTotal = roundMoney(taxableAmount + cgst + sgst + igst);
  const roundOffCalculation = calculateDocumentRoundOff(unroundedGrandTotal, enableRoundOff);
  const grandTotal = roundOffCalculation.roundedGrandTotal;
  const paymentReceived = Math.min(grandTotal, Math.max(0, Number(received) || 0));
  return {
    subtotal,
    discountAmount,
    taxableAmount,
    cgst,
    sgst,
    igst,
    grandTotal,
    roundOff: roundOffCalculation.roundOff,
    paymentReceived,
    balanceDue: roundMoney(Math.max(0, grandTotal - paymentReceived)),
  };
}

function discountLineAmount(item: InvoiceItem, preserveItemAmount = false) {
  const grossAmount = grossItemAmount(Number(item.quantity || 0), Number(item.rate || 0));
  return preserveItemAmount
    ? roundMoney(Number(item.discountAmount || 0))
    : roundMoney(grossAmount * Number(item.discountPercent || 0) / 100);
}

function statusStyle(status: InvoiceStatus) {
  if (status === "Paid") return "bg-emerald-100 text-emerald-800";
  if (status === "Partially Paid") return "bg-amber-100 text-amber-800";
  if (status === "Overdue") return "bg-red-100 text-red-800";
  if (status === "Sent") return "bg-blue-100 text-blue-800";
  if (status === "Cancelled") return "bg-slate-200 text-slate-600";
  return "bg-slate-100 text-slate-700";
}

function statusFromPayment(status: InvoiceStatus, totals: Totals): InvoiceStatus {
  if (status === "Cancelled") return status;
  if (totals.grandTotal > 0 && totals.paymentReceived >= totals.grandTotal) return "Paid";
  if (totals.paymentReceived > 0) return "Partially Paid";
  return status;
}

function invoicePaymentCategory(invoice: Pick<Invoice, "status">): "Unpaid" | "Partially Paid" | "Paid" | "Cancelled" {
  if (invoice.status === "Paid") return "Paid";
  if (invoice.status === "Partially Paid") return "Partially Paid";
  if (invoice.status === "Cancelled") return "Cancelled";
  return "Unpaid";
}

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [quotationBranchHistory, setQuotationBranchHistory] = useState<Array<{ clientId: number; shipTo: ShipToDetails }>>([]);
  const [branchHistoryError, setBranchHistoryError] = useState("");
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const companyAssetCache = useRef(new Map<number, CompanyProfile>());
  const companyAssetRequests = useRef(new Map<number, Promise<CompanyProfile>>());
  const [clients, setClients] = useState<Client[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<QuotationSettings>({ defaultCompanyId: 0, defaultTemplateId: "classic" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clientCreateOpen, setClientCreateOpen] = useState(false);
  const [clientDraft, setClientDraft] = useState<ClientDraft>({
    name: "", companyName: "", contactPerson: "", mobile: "", email: "", billingAddress: "", city: "", state: "", pincode: "", gstin: "",
  });
  const [savingClient, setSavingClient] = useState(false);
  const [productCreateItemId, setProductCreateItemId] = useState<number | null>(null);
  const [productDraft, setProductDraft] = useState<ProductDraft>({
    name: "", category: "", unit: "Sq.ft", salesRate: 0, gst: 0, hsn: "", description: "",
  });
  const [savingProduct, setSavingProduct] = useState(false);
  const [savingGstVisibility, setSavingGstVisibility] = useState(false);
  const [savingPartyRepeatSetting, setSavingPartyRepeatSetting] = useState(false);
  const [savingPageNumberSetting, setSavingPageNumberSetting] = useState(false);
  const [duplicatingInvoiceId, setDuplicatingInvoiceId] = useState<number | null>(null);
  const [editingRemarkId, setEditingRemarkId] = useState<number | null>(null);
  const [remarkDraft, setRemarkDraft] = useState("");
  const [savingRemarkId, setSavingRemarkId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [listPage, setListPage] = useState(1);
  const [dateSortOrder, setDateSortOrder] = useState<"latest" | "oldest">("latest");
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState("ALL");
  const [selectedClientFilter, setSelectedClientFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | "All">("All");
  const [paymentFilter, setPaymentFilter] = useState<InvoicePaymentFilter>("All");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<number[]>([]);
  const [invoicePdfBatch, setInvoicePdfBatch] = useState<InvoicePdfBatch | null>(null);
  const [invoicePdfBatchStatus, setInvoicePdfBatchStatus] = useState("");
  const invoicePdfBatchStepRef = useRef("");
  const invoicePdfBatchPrintRef = useRef("");
  const [liveInvoiceCalibration, setLiveInvoiceCalibration] = useState<{
    documentNumber: string;
    settings: DocumentLetterheadSettings;
  } | null>(null);
  const [invoicePreviewPagination, setInvoicePreviewPagination] = useState<{
    documentId: number;
    pageCount: number;
    contentScalePercent: number;
    contentDensityPercent: number;
    measurementVersion: number;
  } | null>(null);
  const invoiceCalibrationApiRef = useRef<DocumentPreviewCalibrationApi | null>(null);
  const invoiceCalibrationSaveRef = useRef<(() => Promise<DocumentLetterheadSettings | null>) | null>(null);
  const [savingPreviewSettings, setSavingPreviewSettings] = useState(false);
  const [previewSettingsNotice, setPreviewSettingsNotice] = useState("");
  const [previewSettingsError, setPreviewSettingsError] = useState("");
  const isDraggingInvoiceCalibrationRef = useRef(false);
  const [fittingInvoiceToOnePage, setFittingInvoiceToOnePage] = useState(false);
  const [previewingDraft, setPreviewingDraft] = useState(false);
  const [form, setForm] = useState<InvoiceForm>(blankForm);
  const [annexureUploadBusy, setAnnexureUploadBusy] = useState(false);
  const [annexureUploadError, setAnnexureUploadError] = useState("");
  const [isAnnexureOpen, setIsAnnexureOpen] = useState(false);
  const annexureFileInputRef = useRef<HTMLInputElement | null>(null);
  const [shipToSuggestionQuery, setShipToSuggestionQuery] = useState("");
  const columnSettings = useDocumentColumnSettings(Number(form.companyId) || 0, "invoice");
  const selectedColumnSettings = useDocumentColumnSettings(selectedInvoice?.companyId ?? (Number(form.companyId) || 0), "invoice");

  useEffect(() => {
    setInvoicePreviewPagination(null);
    setFittingInvoiceToOnePage(false);
  }, [selectedInvoice?.id]);

  const loadCompanyAssets = useCallback((companyId: number) => {
    const company = companyAssetCache.current.get(companyId);
    if (company) {
      setCompanies((current) => current.some((entry) => entry.id === companyId)
        ? current.map((entry) => entry.id === companyId ? company : entry)
        : [...current, company]);
      return Promise.resolve(company);
    }
    const pending = companyAssetRequests.current.get(companyId);
    if (pending) return pending;

    const request = fetch(`/api/companies?id=${companyId}`, { cache: "no-store" })
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) {
          const reason = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Company branding could not be loaded.";
          throw new Error(reason);
        }
        if (typeof data !== "object" || data === null || !("id" in data) || data.id !== companyId
          || !("companyName" in data) || typeof data.companyName !== "string"
          || !("logo" in data) || typeof data.logo !== "string"
          || !("companySealSignature" in data) || typeof data.companySealSignature !== "string"
          || !("letterheadImage" in data) || typeof data.letterheadImage !== "string") {
          throw new Error("Company branding returned an invalid response.");
        }
        const fullCompany = data as CompanyProfile;
        companyAssetCache.current.set(companyId, fullCompany);
        setCompanies((current) => current.some((entry) => entry.id === companyId)
          ? current.map((entry) => entry.id === companyId ? fullCompany : entry)
          : [...current, fullCompany]);
        return fullCompany;
      })
      .catch(() => {
        const fallback = company ?? companies[0] ?? ({
          id: companyId,
          code: "",
          companyName: "Indian Art",
          legalName: "",
          active: false,
          ...defaultCompanyDocumentSettings(),
        } as unknown as CompanyProfile);
        companyAssetCache.current.set(companyId, fallback);
        setCompanies((current) => current.some((entry) => entry.id === companyId)
          ? current.map((entry) => entry.id === companyId ? fallback : entry)
          : [...current, fallback]);
        return fallback;
      })
      .finally(() => companyAssetRequests.current.delete(companyId));
    companyAssetRequests.current.set(companyId, request);
    return request;
  }, []);

  const loadInvoiceDetails = useCallback(async (invoiceId: number) => {
    const response = await fetch(`/api/invoices?id=${invoiceId}`, { cache: "no-cache" });
    const data: unknown = await response.json();
    if (!response.ok) {
      const reason = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : "Invoice details could not be loaded.";
      throw new Error(reason);
    }
    if (typeof data !== "object" || data === null || !("id" in data) || data.id !== invoiceId
      || !("companyId" in data) || typeof data.companyId !== "number"
      || !("items" in data) || !Array.isArray(data.items)) {
      throw new Error("Invoice details returned an invalid response.");
    }
    return data as Invoice;
  }, []);

  const rememberShipToBranch = async (clientId: number, input: ShipToDetails): Promise<string | null> => {
    const branch = normalizeShipToDetails(input);
    if (!branch.name && !branch.address) return null;
    const client = clients.find((entry) => entry.id === clientId);
    if (!client) return "The document was saved, but its client branch hint could not be saved because the client was not found.";
    const savedBranches = upsertShipToBranch(client.savedBranches ?? [], branch);
    if (JSON.stringify(savedBranches) === JSON.stringify(client.savedBranches ?? [])) return null;

    try {
      const response = await fetch("/api/clients", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: client.id, name: client.name, savedBranches }),
      });
      const data = await response.json();
      if (!response.ok) {
        return `The document was saved, but its branch hint could not be saved: ${data.error || "Client update failed."}`;
      }
      const updatedClient = data as Client;
      setClients((current) => current.map((entry) => entry.id === updatedClient.id ? updatedClient : entry));
      return null;
    } catch (branchError) {
      console.error(branchError);
      return `The document was saved, but its branch hint could not be saved: ${branchError instanceof Error ? branchError.message : "Client update failed."}`;
    }
  };

  const updateInvoicePageNumberSetting = async (showPageNumbers: boolean) => {
    if (!selectedInvoice || savingPageNumberSetting) return;
    if (previewingDraft) {
      setForm((current) => ({ ...current, showPageNumbers }));
      setSelectedInvoice({ ...selectedInvoice, showPageNumbers });
      return;
    }
    const previous = selectedInvoice;
    setSelectedInvoice({ ...previous, showPageNumbers });
    setInvoices((current) => current.map((invoice) => invoice.id === previous.id
      ? { ...invoice, showPageNumbers }
      : invoice));
    try {
      setSavingPageNumberSetting(true);
      const response = await fetch("/api/invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: previous.id, showPageNumbers }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Page number preference could not be saved.";
        throw new Error(message);
      }
      setSelectedInvoice(data as Invoice);
      setInvoices((current) => current.map((invoice) => invoice.id === previous.id
        ? { ...invoice, showPageNumbers }
        : invoice));
    } catch (preferenceError) {
      console.error(preferenceError);
      setSelectedInvoice(previous);
      setInvoices((current) => current.map((invoice) => invoice.id === previous.id
        ? { ...invoice, showPageNumbers: previous.showPageNumbers }
        : invoice));
      setError(preferenceError instanceof Error ? preferenceError.message : "Page number preference could not be saved.");
    } finally {
      setSavingPageNumberSetting(false);
    }
  };

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams(window.location.search);
    const conversionId = Number(query.get("convertQuotationId")) || 0;
    const requestedInvoiceId = Number(query.get("invoiceId")) || 0;
    const requestedInvoiceNumber = query.get("invoiceNumber")?.trim().toLowerCase() ?? "";
    void fetch("/api/quotations?compact=1", { cache: "no-cache" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Past quotation branches could not be loaded.");
      return Array.isArray(data) ? data as Array<{ clientId: number; shipTo: ShipToDetails }> : [];
    }).then((history) => {
      if (active) {
        setQuotationBranchHistory(history);
        setBranchHistoryError("");
      }
    }).catch((historyError: unknown) => {
      console.error(historyError);
      if (active) setBranchHistoryError(historyError instanceof Error ? historyError.message : "Past quotation branches could not be loaded.");
    });
    Promise.all([
      cachedReferenceFetch<Invoice[]>("invoices:compact", "/api/invoices?compact=1"),
      cachedReferenceFetch<CompanyProfile[]>("companies:compact", "/api/companies?compact=1"),
      cachedReferenceFetch<Client[]>("clients:all", "/api/clients"),
      cachedReferenceFetch<Product[]>("products:all", "/api/products"),
      cachedReferenceFetch<QuotationSettings>("quotation-settings", "/api/companies/settings"),
      conversionId ? fetch(`/api/quotations?id=${conversionId}`, { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error || "Quotation could not be loaded."); return data as QuotationForConversion; }) : Promise.resolve(null as QuotationForConversion | null),
    ]).then(async ([invoiceData, companyData, clientData, productData, defaultData, quotationData]) => {
      if (!active) return;
      setInvoices(invoiceData);
      setCompanies(companyData);
      setClients(clientData);
      setProducts(productData);
      setSettings(defaultData);
      if (requestedInvoiceId || requestedInvoiceNumber) {
        const linkedInvoiceSummary = invoiceData.find((entry) =>
          requestedInvoiceId ? entry.id === requestedInvoiceId : entry.invoiceNumber.toLowerCase() === requestedInvoiceNumber
        );
        if (linkedInvoiceSummary) {
          const linkedInvoice = await loadInvoiceDetails(linkedInvoiceSummary.id);
          await loadCompanyAssets(linkedInvoice.companyId);
          if (active) {
            setLiveInvoiceCalibration(null);
            setSelectedInvoice(linkedInvoice);
            setPreviewingDraft(false);
          }
        } else {
          setError("The linked invoice could not be found.");
        }
      }
      if (conversionId) {
        const quotation = quotationData;
        if (!quotation || quotation.status !== "Accepted" || quotation.convertedInvoiceId || quotation.convertedInvoiceNumber) {
          setError(quotation?.convertedInvoiceNumber ? `This quotation is already linked to ${quotation.convertedInvoiceNumber}.` : "Only accepted quotations can be converted to invoices.");
        } else {
          const company = await loadCompanyAssets(quotation.companyId);
          if (!active) return;
          const client = clientData.find((entry) => entry.id === quotation.clientId);
          const quotationDiscounts = allocateDiscountAmounts(
            quotation.items.map((item) => grossItemAmount(item.quantity, item.rate)),
            quotation.discountPercent
          );
          const items = quotation.items.map((item, index) => {
            const product = productData.find((entry) => entry.id === item.productId);
            const grossAmount = grossItemAmount(item.quantity, item.rate);
            const discountAmount = quotationDiscounts[index] ?? 0;
            const taxableAmount = roundMoney(grossAmount - discountAmount);
            const taxAmount = roundMoney(taxableAmount * item.gstRate / 100);
            return { ...item, category: product?.category ?? "", discountPercent: quotation.discountPercent, discountAmount, grossAmount, taxableAmount, taxAmount, amount: taxableAmount };
          });
          setEditingId(null);
          setForm({
            ...blankForm(),
                invoiceNumber: nextInvoiceNumber(invoiceData, company, today()),
            invoiceDate: today(),
            companyId: String(quotation.companyId),
            companySnapshot: quotation.companySnapshot,
            clientId: String(quotation.clientId),
            billTo: { name: quotation.clientName, companyName: quotation.companyName, contactPerson: quotation.contactPerson, mobile: quotation.mobile, email: quotation.email, address: quotation.billingAddress, city: quotation.city, state: quotation.state, pincode: quotation.pincode, gstin: quotation.gstin },
            shipToSameAsBillTo: quotation.shipToSameAsBillTo,
            shipTo: { ...quotation.shipTo, email: quotation.shipToSameAsBillTo ? quotation.email : "" },
            shipToLabel: quotation.shipToLabel?.trim() || "Ship To",
            items,
            taxMode: quotation.taxMode,
            enableRoundOff: quotation.enableRoundOff !== false,
            showGstInPrint: quotation.showGstInPrint !== false,
            repeatPartyOnAllPages: quotation.repeatPartyOnAllPages === true,
            showPageNumbers: quotation.showPageNumbers !== false,
            paymentTerms: client?.paymentTerms || "Immediate",
            description: quotation.description ?? "",
            notes: quotation.notes,
            terms: quotation.terms,
            termsFontSize: normalizeDocumentTermsFontSize(quotation.termsFontSize),
            status: "Draft",
            templateId: quotation.templateId,
            letterheadSettings: {
              ...(quotation.letterheadSettings ?? letterheadSettingsForCompany(company)),
              tableHeaderBgColor: quotation.tableHeaderBgColor
                ?? quotation.letterheadSettings?.tableHeaderBgColor
                ?? company.tableHeaderBgColor,
              tableHeaderTextColor: quotation.tableHeaderTextColor
                ?? quotation.letterheadSettings?.tableHeaderTextColor
                ?? company.tableHeaderTextColor,
            },
            quotationId: quotation.id,
            quotationNumber: quotation.quotationNumber,
          });
          setShowForm(true);
          window.history.replaceState({}, "", "/invoices");
        }
      }
    }).catch((loadError: unknown) => {
      console.error(loadError);
      if (active) setError(loadError instanceof Error ? loadError.message : "Invoice data could not be loaded.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadCompanyAssets, loadInvoiceDetails]);

  const totals = useMemo(
    () => calculateTotals(form.items, form.taxMode, form.paymentReceived, form.quotationId !== null, form.enableRoundOff),
    [form.items, form.taxMode, form.paymentReceived, form.quotationId, form.enableRoundOff]
  );
  const selectedClientForForm = clients.find((client) => String(client.id) === form.clientId);
  const shipToBranchHints = useMemo(() => uniqueShipToBranches([
    ...(selectedClientForForm?.savedBranches ?? []),
    ...invoices.filter((invoice) => invoice.clientId === Number(form.clientId)).map((invoice) => invoice.shipTo),
    ...quotationBranchHistory.filter((quotation) => quotation.clientId === Number(form.clientId)).map((quotation) => quotation.shipTo),
  ]), [selectedClientForForm, invoices, quotationBranchHistory, form.clientId]);
  const sortedShipToBranchHints = useMemo(
    () => [...shipToBranchHints].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })),
    [shipToBranchHints]
  );
  const matchingShipToBranchHints = useMemo(() => {
    const query = shipToSuggestionQuery.trim().toLocaleLowerCase();
    if (!query) return [];
    return shipToBranchHints.filter((branch) =>
      `${branch.name} ${branch.companyName} ${branch.address} ${branch.city} ${branch.state}`.toLocaleLowerCase().includes(query)
    );
  }, [shipToBranchHints, shipToSuggestionQuery]);
  const companyFilterOptions = useMemo(
    () => buildCompanyFilterOptions(companies, invoices),
    [companies, invoices]
  );
  const selectedCompanyOption = companyFilterOptions.find((option) => option.key === selectedCompanyFilter);
  const companyScopedInvoices = useMemo(
    () => selectedCompanyOption
      ? invoices.filter((invoice) => matchesCompanyFilter(invoice, selectedCompanyOption, companies))
      : invoices,
    [companies, invoices, selectedCompanyOption]
  );
  const clientFilterOptions = useMemo(
    () => buildClientFilterOptions(companyScopedInvoices.map((invoice) => invoice.billTo.name)),
    [companyScopedInvoices]
  );
  const selectedClientOption = clientFilterOptions.find((option) => option.key === selectedClientFilter);
  const filteredInvoiceBase = useMemo(() => {
    const query = search.trim().toLowerCase();
    const invalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);
    return companyScopedInvoices.filter((invoice) => {
      const matchesStatus = statusFilter === "All" || invoice.status === statusFilter;
      const matchesClient = !selectedClientFilter || clientFilterKey(invoice.billTo.name) === selectedClientFilter;
      const company = invoice.companySnapshot;
      const billTo = invoice.billTo;
      const matchesQuery = !query || [
        invoice.invoiceNumber,
        company.companyName,
        company.legalName,
        company.code,
        company.officeAddress,
        company.city,
        company.state,
        company.gstin,
        billTo.name,
        billTo.companyName,
        billTo.address,
        billTo.city,
        billTo.state,
        billTo.pincode,
        shipToSearchText(invoice.shipTo),
        invoice.itemSearchText,
        invoice.internalRemark,
      ].filter(Boolean).join(" ").toLowerCase().includes(query);
      const matchesDateRange = !invalidDateRange
        && (!fromDate || invoice.invoiceDate >= fromDate)
        && (!toDate || invoice.invoiceDate <= toDate);
      return matchesStatus && matchesClient && matchesQuery && matchesDateRange;
    });
  }, [companyScopedInvoices, fromDate, search, selectedClientFilter, statusFilter, toDate]);
  const filteredInvoices = useMemo(() => filteredInvoiceBase
    .filter((invoice) => {
      const paymentCategory = invoicePaymentCategory(invoice);
      return paymentFilter === "All"
        || paymentCategory === paymentFilter
        || (paymentFilter === "Unpaid" && paymentCategory === "Unpaid");
    })
    .sort((a, b) => {
      const dateA = Date.parse(a.invoiceDate);
      const dateB = Date.parse(b.invoiceDate);
      const validDateA = Number.isFinite(dateA) ? dateA : 0;
      const validDateB = Number.isFinite(dateB) ? dateB : 0;
      const dateDifference = validDateB - validDateA;
      if (dateDifference !== 0) return dateSortOrder === "latest" ? dateDifference : -dateDifference;

      const timestampA = Date.parse(a.updatedAt ?? a.createdAt ?? "");
      const timestampB = Date.parse(b.updatedAt ?? b.createdAt ?? "");
      const validTimestampA = Number.isFinite(timestampA) ? timestampA : 0;
      const validTimestampB = Number.isFinite(timestampB) ? timestampB : 0;
      return validTimestampB - validTimestampA || b.id - a.id;
    }), [dateSortOrder, filteredInvoiceBase, paymentFilter]);
  const invoicePaymentCounts = useMemo(() => ({
    All: filteredInvoiceBase.length,
    Unpaid: filteredInvoiceBase.filter((invoice) => invoicePaymentCategory(invoice) === "Unpaid").length,
    "Partially Paid": filteredInvoiceBase.filter((invoice) => invoicePaymentCategory(invoice) === "Partially Paid").length,
    Paid: filteredInvoiceBase.filter((invoice) => invoicePaymentCategory(invoice) === "Paid").length,
  }), [filteredInvoiceBase]);
  const filteredInvoiceTotal = filteredInvoices.reduce((total, invoice) => total + invoice.grandTotal, 0);
  const invoicePageSize = 50;
  const invoicePageCount = Math.max(1, Math.ceil(filteredInvoices.length / invoicePageSize));
  const visibleInvoicePage = Math.min(listPage, invoicePageCount);
  const pagedInvoices = filteredInvoices.slice(
    (visibleInvoicePage - 1) * invoicePageSize,
    visibleInvoicePage * invoicePageSize
  );
  const allFilteredInvoicesSelected = filteredInvoices.length > 0
    && filteredInvoices.every((invoice) => selectedInvoiceIds.includes(invoice.id));
  const someFilteredInvoicesSelected = filteredInvoices.some((invoice) => selectedInvoiceIds.includes(invoice.id));
  const invalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);

  const downloadInvoiceCsv = () => {
    if (invalidDateRange) return;
    const headers = [
      "Invoice No",
      "Date",
      "Due Date",
      "Company",
      "Company GSTIN",
      "Bill To",
      "Bill To GSTIN",
      "Supply Type",
      "Taxable Value",
      "CGST",
      "SGST",
      "IGST",
      "Grand Total",
      "Balance Due",
      "Status",
    ];
    const rows = filteredInvoices.map((invoice) => [
      invoice.invoiceNumber,
      invoice.invoiceDate,
      invoice.dueDate,
      invoice.companySnapshot.companyName,
      invoice.companySnapshot.gstin,
      invoice.billTo.name || invoice.billTo.companyName,
      invoice.billTo.gstin,
      invoice.taxMode === "without-gst" ? "Without GST" : invoice.taxMode === "interstate" ? "Inter-state" : "Intra-state",
      invoice.taxableAmount,
      invoice.cgst,
      invoice.sgst,
      invoice.igst,
      invoice.grandTotal,
      invoice.balanceDue,
      invoice.status,
    ]);
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const file = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `Invoices-${fromDate || "all-dates"}-to-${toDate || "all-dates"}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const refreshInvoices = async () => {
    invalidateReferenceFetch("invoices:compact");
    const response = await fetch("/api/invoices?compact=1", { cache: "no-cache" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Invoices could not be loaded.");
    setInvoices(Array.isArray(data) ? data : []);
  };

  const saveInvoiceRemark = async (invoice: Invoice) => {
    if (savingRemarkId !== null) return;
    const internalRemark = remarkDraft.trim();
    const previousRemark = invoice.internalRemark ?? "";
    setSavingRemarkId(invoice.id);
    setError("");
    setInvoices((current) => current.map((entry) => entry.id === invoice.id ? { ...entry, internalRemark } : entry));
    setSelectedInvoice((current) => current?.id === invoice.id ? { ...current, internalRemark } : current);
    try {
      const response = await fetch("/api/invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: invoice.id, internalRemark }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Internal remark could not be saved.";
        throw new Error(message);
      }
      setEditingRemarkId((current) => current === invoice.id ? null : current);
      setRemarkDraft("");
    } catch (saveError) {
      setInvoices((current) => current.map((entry) => entry.id === invoice.id ? { ...entry, internalRemark: previousRemark } : entry));
      setSelectedInvoice((current) => current?.id === invoice.id ? { ...current, internalRemark: previousRemark } : current);
      setError(saveError instanceof Error ? saveError.message : "Internal remark could not be saved.");
    } finally {
      setSavingRemarkId(null);
    }
  };

  const beginInvoiceRemarkEdit = (invoice: Invoice) => {
    if (savingRemarkId !== null) return;
    setEditingRemarkId(invoice.id);
    setRemarkDraft(invoice.internalRemark ?? "");
  };

  const cancelInvoiceRemarkEdit = () => {
    if (savingRemarkId !== null) return;
    setEditingRemarkId(null);
    setRemarkDraft("");
  };

  const openNewInvoice = async () => {
    const selectedCompany = selectedCompanyFilter !== "ALL"
      ? companies.find((company) => company.active && selectedCompanyOption?.ids.includes(company.id))
        ?? companies.find((company) => company.active && normalizeCompanyName(company.companyName) === selectedCompanyFilter)
        ?? null
      : null;
    if (selectedCompanyFilter !== "ALL" && !selectedCompany) {
      setError("The selected company is not active and cannot issue a new invoice.");
      return;
    }
    const companySummary = companies.find((entry) => entry.id === settings.defaultCompanyId && entry.active)
      ?? companies.find((entry) => entry.active)
      ?? null;
    const preferredCompany = selectedCompany ?? companySummary;
    if (!preferredCompany) {
      setError("Create or activate an issuing company before creating an invoice.");
      return;
    }
    try {
      const company = await loadCompanyAssets(preferredCompany.id);
      const templateId = settings.defaultTemplateId;
      const companyLetterheadSettings = letterheadSettingsForCompany(company, templateId === "custom-letterhead");
      setEditingId(null);
      setForm({
        ...blankForm(),
        invoiceNumber: nextInvoiceNumber(invoices, company, today()),
        invoiceDate: today(),
        companyId: String(company.id),
        companySnapshot: snapshotCompany(company),
        paymentTerms: "Immediate",
        templateId,
        letterheadSettings: templateId === "custom-letterhead"
          ? customLetterheadDocumentSettings(companyLetterheadSettings)
          : companyLetterheadSettings,
        useLetterheadOnAnnexure: Boolean(companyLetterheadSettings.letterheadImage),
      });
      setIsAnnexureOpen(false);
      setAnnexureUploadError("");
      setError("");
      setShowForm(true);
    } catch (companyError) {
      setError(companyError instanceof Error ? companyError.message : "Company branding could not be loaded.");
    }
  };

  const populateInvoiceEditor = (invoice: Invoice, company: CompanyProfile, duplicate = false) => {
    setEditingId(duplicate ? null : invoice.id);
    const templateId = availableTemplateId(invoice.templateId);
    setForm({
      invoiceNumber: duplicate ? nextInvoiceNumber(invoices, company, today()) : invoice.invoiceNumber,
      quotationId: duplicate ? null : invoice.quotationId ?? null,
      quotationNumber: duplicate ? "" : invoice.quotationNumber ?? "",
      invoiceDate: duplicate ? today() : invoice.invoiceDate,
      dueDate: duplicate ? "" : invoice.dueDate,
      companyId: String(invoice.companyId),
      companySnapshot: invoice.companySnapshot,
      clientId: String(invoice.clientId),
      billTo: { ...invoice.billTo },
      shipToSameAsBillTo: invoice.shipToSameAsBillTo,
      shipTo: { ...invoice.shipTo },
      shipToLabel: invoice.shipToLabel?.trim() || "Ship To",
      items: invoice.items.map((item, index) => ({
        ...item,
        id: duplicate ? Date.now() + index : item.id,
        productDescription: renderProductDescriptionHtml(itemDescriptionForDocument(
          item.productDescription,
          products.find((product) => product.id === item.productId)?.description,
          item.productDescriptionEdited
        )),
      })),
      taxMode: invoice.taxMode,
      enableRoundOff: invoice.enableRoundOff !== false,
      paymentTerms: invoice.paymentTerms,
      paymentReceived: duplicate ? "0" : String(invoice.paymentReceived),
      description: invoice.description ?? "",
      notes: invoice.notes,
      terms: invoice.terms ?? "",
      termsFontSize: normalizeDocumentTermsFontSize(invoice.termsFontSize),
      status: duplicate ? "Draft" : invoice.status,
      templateId,
      showGstInPrint: invoice.showGstInPrint !== false,
      repeatPartyOnAllPages: invoice.repeatPartyOnAllPages === true,
      showPageNumbers: invoice.showPageNumbers !== false,
      annexurePhotos: (invoice.annexurePhotos ?? []).map((photo, index) => ({
        ...photo,
        id: duplicate ? `annexure-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}` : photo.id,
      })),
      useLetterheadOnAnnexure: invoice.useLetterheadOnAnnexure
        ?? Boolean(invoice.letterheadSettings?.letterheadImage),
      letterheadSettings: templateId === "custom-letterhead"
        ? customLetterheadDocumentSettings({
          ...(invoice.letterheadSettings ?? letterheadSettingsForCompany(company, true)),
          tableHeaderBgColor: invoice.tableHeaderBgColor
            ?? invoice.letterheadSettings?.tableHeaderBgColor
            ?? company.tableHeaderBgColor,
          tableHeaderTextColor: invoice.tableHeaderTextColor
            ?? invoice.letterheadSettings?.tableHeaderTextColor
            ?? company.tableHeaderTextColor,
          letterheadTopMarginMm: invoice.letterheadSettings?.letterheadTopMarginMm ?? company.letterheadTopMarginMm ?? 38,
        })
        : {
          ...(invoice.letterheadSettings ?? letterheadSettingsForCompany(company)),
          tableHeaderBgColor: invoice.tableHeaderBgColor
            ?? invoice.letterheadSettings?.tableHeaderBgColor
            ?? company.tableHeaderBgColor,
          tableHeaderTextColor: invoice.tableHeaderTextColor
            ?? invoice.letterheadSettings?.tableHeaderTextColor
            ?? company.tableHeaderTextColor,
        },
    });
    setIsAnnexureOpen((invoice.annexurePhotos?.length ?? 0) > 0);
    setAnnexureUploadError("");
    setSelectedInvoice(null);
    setLiveInvoiceCalibration(null);
    setError("");
    setShowForm(true);
  };

  const openEditInvoice = async (invoice: Invoice) => {
    try {
      const fullInvoice = await loadInvoiceDetails(invoice.id);
      const company = await loadCompanyAssets(fullInvoice.companyId);
      populateInvoiceEditor(fullInvoice, company);
      setPreviewingDraft(false);
    } catch (editError) {
      setError(editError instanceof Error ? editError.message : "Invoice details could not be loaded.");
    }
  };

  const duplicateInvoice = async (invoice: Invoice) => {
    try {
      const fullInvoice = await loadInvoiceDetails(invoice.id);
      const company = await loadCompanyAssets(fullInvoice.companyId);
      populateInvoiceEditor(fullInvoice, company, true);
      setPreviewingDraft(false);
    } catch (duplicateError) {
      setError(duplicateError instanceof Error ? duplicateError.message : "Invoice details could not be loaded.");
    }
  };

  const createInvoiceDuplicate = async (invoice: Invoice) => {
    try {
      setDuplicatingInvoiceId(invoice.id);
      setError("");
      const fullInvoice = await loadInvoiceDetails(invoice.id);
      const company = await loadCompanyAssets(fullInvoice.companyId);
      const invoiceDate = today();
      const response = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...fullInvoice,
          templateId: availableTemplateId(fullInvoice.templateId),
          id: undefined,
          invoiceNumber: nextInvoiceNumber(invoices, company, invoiceDate),
          quotationId: null,
          quotationNumber: "",
          invoiceDate,
          paymentReceived: 0,
          status: "Draft",
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Invoice could not be duplicated.");
      if (typeof data !== "object" || data === null || !("id" in data) || typeof data.id !== "number") {
        throw new Error("The duplicated invoice could not be loaded.");
      }
      const branchWarning = await rememberShipToBranch(fullInvoice.clientId, fullInvoice.shipTo);
      await refreshInvoices();
      await openEditInvoice(data as Invoice);
      if (branchWarning) setError(branchWarning);
    } catch (duplicateError) {
      console.error(duplicateError);
      setError(duplicateError instanceof Error ? duplicateError.message : "Invoice could not be duplicated.");
    } finally {
      setDuplicatingInvoiceId(null);
    }
  };

  const updateInvoiceDocumentFonts = async (fontSettings: DocumentFontSettings) => {
    if (!selectedInvoice || previewingDraft) return;
    const previous = selectedInvoice.fontSettings;
    setSelectedInvoice({ ...selectedInvoice, fontSettings });
    setInvoices((current) => current.map((invoice) => invoice.id === selectedInvoice.id
      ? { ...invoice, fontSettings }
      : invoice));
    try {
      const response = await fetch("/api/invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: selectedInvoice.id, fontSettings }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Document fonts could not be saved.");
      setSelectedInvoice(data as Invoice);
    } catch (fontError) {
      setSelectedInvoice((current) => current ? { ...current, fontSettings: previous } : current);
      setError(fontError instanceof Error ? fontError.message : "Document fonts could not be saved.");
    }
  };

  const openInvoiceDetails = async (invoice: Invoice) => {
    setSelectedInvoice({ ...invoice, items: invoice.items ?? [], templateId: availableTemplateId(invoice.templateId) });
    setLiveInvoiceCalibration(null);
    setPreviewingDraft(false);
    setError("");
    try {
      const fullInvoice = await loadInvoiceDetails(invoice.id);
      await loadCompanyAssets(fullInvoice.companyId);
      setLiveInvoiceCalibration(null);
      setSelectedInvoice({ ...fullInvoice, templateId: availableTemplateId(fullInvoice.templateId) });
      setPreviewingDraft(false);
      setError("");
    } catch (detailsError) {
      setError(detailsError instanceof Error ? detailsError.message : "Invoice details could not be loaded.");
    }
  };

  const openDraftPreview = async () => {
    if (!form.companySnapshot) {
      setError("Select a company before previewing this invoice.");
      return;
    }
    let company: CompanyProfile;
    try {
      company = await loadCompanyAssets(Number(form.companyId));
    } catch (companyError) {
      setError(companyError instanceof Error ? companyError.message : "Company branding could not be loaded.");
      return;
    }
    const previewItems = form.items.map((item) => {
      const grossAmount = grossItemAmount(item.quantity, item.rate);
      const discountAmount = discountLineAmount(item, form.quotationId !== null);
      const taxableAmount = roundMoney(grossAmount - discountAmount);
      const taxAmount = form.taxMode === "without-gst"
        ? 0
        : form.quotationId !== null
          ? roundMoney(item.taxAmount)
          : roundMoney(taxableAmount * item.gstRate / 100);
      return { ...item, grossAmount, discountAmount, taxableAmount, taxAmount, amount: taxableAmount };
    });
    const draft: Invoice = {
      id: editingId ?? -1,
      invoiceNumber: form.invoiceNumber || "DRAFT PREVIEW",
      quotationId: form.quotationId,
      quotationNumber: form.quotationNumber,
      invoiceDate: form.invoiceDate,
      dueDate: form.dueDate,
      companyId: Number(form.companyId),
      companySnapshot: form.companySnapshot,
      company,
      clientId: Number(form.clientId),
      billTo: { ...form.billTo },
      shipToSameAsBillTo: form.shipToSameAsBillTo,
      shipTo: { ...form.shipTo },
      shipToLabel: form.shipToLabel,
      items: previewItems,
      taxMode: form.taxMode,
      paymentTerms: form.paymentTerms,
      description: form.description,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      taxableAmount: totals.taxableAmount,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      enableRoundOff: form.enableRoundOff,
      roundOff: totals.roundOff,
      grandTotal: totals.grandTotal,
      paymentReceived: totals.paymentReceived,
      balanceDue: totals.balanceDue,
      notes: form.notes,
      terms: form.terms,
      termsFontSize: form.termsFontSize,
      status: statusFromPayment(form.status, totals),
      templateId: form.templateId,
      showGstInPrint: form.showGstInPrint,
      repeatPartyOnAllPages: form.repeatPartyOnAllPages,
      showPageNumbers: form.showPageNumbers,
      tableHeaderBgColor: form.letterheadSettings.tableHeaderBgColor,
      tableHeaderTextColor: form.letterheadSettings.tableHeaderTextColor,
      letterheadSettings: form.letterheadSettings,
      annexurePhotos: form.annexurePhotos.map((photo) => ({ ...photo })),
      useLetterheadOnAnnexure: form.useLetterheadOnAnnexure,
    };
    setLiveInvoiceCalibration(null);
    setPreviewingDraft(true);
    setSelectedInvoice(draft);
  };

  const selectClient = (clientId: string) => {
    setShipToSuggestionQuery("");
    const client = clients.find((entry) => String(entry.id) === clientId);
    const billTo: PartyDetails = client ? {
      name: client.name,
      companyName: client.companyName,
      contactPerson: client.contactPerson,
      mobile: client.mobile,
      email: client.email,
      address: client.billingAddress,
      city: client.city,
      state: client.state,
      pincode: client.pincode,
      gstin: client.gstin,
    } : { ...emptyParty };
    setForm((current) => ({
      ...current,
      clientId,
      billTo,
      shipTo: current.shipToSameAsBillTo ? invoiceShipToFromBillTo(billTo) : current.shipTo,
      paymentTerms: client?.paymentTerms || current.paymentTerms,
    }));
  };

  const createClient = async () => {
    const name = clientDraft.name.trim();
    if (!name) {
      setError("Client / Company Name is required.");
      return;
    }
    try {
      setSavingClient(true);
      setError("");
      const response = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...clientDraft,
          name,
          companyName: clientDraft.companyName.trim() || name,
          contactPerson: clientDraft.contactPerson.trim(),
          mobile: clientDraft.mobile.trim(),
          email: clientDraft.email.trim(),
          billingAddress: clientDraft.billingAddress.trim(),
          city: clientDraft.city.trim(),
          state: clientDraft.state.trim(),
          pincode: clientDraft.pincode.trim(),
          gstin: clientDraft.gstin.trim(),
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Client could not be saved.";
        throw new Error(message);
      }
      const client = data as Client;
      setClients((current) => [...current, client]);
      const billTo: PartyDetails = {
        name: client.name,
        companyName: client.companyName,
        contactPerson: client.contactPerson,
        mobile: client.mobile,
        email: client.email,
        address: client.billingAddress,
        city: client.city,
        state: client.state,
        pincode: client.pincode,
        gstin: client.gstin,
      };
      setForm((current) => ({
        ...current,
        clientId: String(client.id),
        billTo,
        shipTo: current.shipToSameAsBillTo ? invoiceShipToFromBillTo(billTo) : current.shipTo,
        paymentTerms: client.paymentTerms || current.paymentTerms,
      }));
      setClientDraft({ name: "", companyName: "", contactPerson: "", mobile: "", email: "", billingAddress: "", city: "", state: "", pincode: "", gstin: "" });
      setClientCreateOpen(false);
    } catch (clientError) {
      console.error(clientError);
      setError(clientError instanceof Error ? clientError.message : "Client could not be saved.");
    } finally {
      setSavingClient(false);
    }
  };

  const createProductForItem = async () => {
    const itemId = productCreateItemId;
    const name = productDraft.name.trim();
    if (!name || itemId === null) {
      setError("Item Name is required.");
      return;
    }
    try {
      setSavingProduct(true);
      setError("");
      const response = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          category: productDraft.category.trim() || "General",
          unit: productDraft.unit || "Sq.ft",
          salesRate: Number(productDraft.salesRate) || 0,
          gst: Number(productDraft.gst) || 0,
          hsn: productDraft.hsn.trim(),
          description: productDraft.description.trim(),
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Product could not be saved.";
        throw new Error(message);
      }
      const product = data as Product;
      setProducts((current) => [...current, product].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })));
      setForm((current) => ({
        ...current,
        items: current.items.map((item) => {
          if (item.id !== itemId) return item;
          const updated = {
            ...item,
            productId: product.id,
            productName: product.name,
            productDescription: product.description ?? "",
            productDescriptionEdited: false,
            hsn: product.hsn ?? "",
            category: product.category ?? "",
            unit: product.unit,
            rate: Number(product.salesRate) || 0,
            gstRate: Number(product.gst) || 0,
          };
          return { ...updated, ...invoiceItemAmounts(updated, updated.quantity, current.taxMode) };
        }),
      }));
      setProductDraft({ name: "", category: "", unit: "Sq.ft", salesRate: 0, gst: 0, hsn: "", description: "" });
      setProductCreateItemId(null);
    } catch (productError) {
      console.error(productError);
      setError(productError instanceof Error ? productError.message : "Product could not be saved.");
    } finally {
      setSavingProduct(false);
    }
  };

  const toggleInvoiceRoundOff = (enableRoundOff: boolean) => {
    if (previewingDraft) {
      setForm((current) => ({ ...current, enableRoundOff }));
    }
    setSelectedInvoice((current) => {
      if (!current) return current;
      const unroundedGrandTotal = roundMoney(current.taxableAmount + current.cgst + current.sgst + current.igst);
      const roundOffCalculation = calculateDocumentRoundOff(unroundedGrandTotal, enableRoundOff);
      const paymentReceived = Math.min(roundOffCalculation.roundedGrandTotal, Math.max(0, current.paymentReceived));
      return {
        ...current,
        enableRoundOff,
        roundOff: roundOffCalculation.roundOff,
        grandTotal: roundOffCalculation.roundedGrandTotal,
        paymentReceived,
        balanceDue: roundMoney(Math.max(0, roundOffCalculation.roundedGrandTotal - paymentReceived)),
      };
    });
  };

  const updateInvoicePreviewSettings = async () => {
    if (!selectedInvoice || selectedInvoice.id < 1 || previewingDraft) return;
    try {
      setSavingPreviewSettings(true);
      setPreviewSettingsNotice("");
      setPreviewSettingsError("");
      let calibrationSettings: DocumentLetterheadSettings = selectedInvoiceLetterheadSettings;
      if (selectedInvoiceCompany && invoiceCalibrationSaveRef.current) {
        const savedSettings = await invoiceCalibrationSaveRef.current();
        if (!savedSettings) throw new Error("Company calibration could not be saved.");
        calibrationSettings = savedSettings;
      }
      const response = await fetch("/api/invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedInvoice.id,
          previewSettings: true,
          templateId: availableTemplateId(selectedInvoice.templateId),
          tableHeaderBgColor: calibrationSettings.tableHeaderBgColor,
          tableHeaderTextColor: calibrationSettings.tableHeaderTextColor,
          showGstInPrint: selectedInvoice.showGstInPrint !== false,
          repeatPartyOnAllPages: selectedInvoice.repeatPartyOnAllPages === true,
          showPageNumbers: selectedInvoice.showPageNumbers !== false,
          enableRoundOff: selectedInvoice.enableRoundOff !== false,
          letterheadSettings: calibrationSettings,
        }),
      });
      const data = await response.json() as Invoice | { error?: string };
      if (!response.ok) throw new Error("error" in data ? data.error || "Preview settings could not be updated." : "Preview settings could not be updated.");
      const savedInvoice = data as Invoice;
      const updatedInvoice = { ...savedInvoice, templateId: availableTemplateId(savedInvoice.templateId) };
      setSelectedInvoice(updatedInvoice);
      setInvoices((current) => current.map((invoice) => invoice.id === updatedInvoice.id ? updatedInvoice : invoice));
      setLiveInvoiceCalibration(null);
      setPreviewSettingsNotice("Updated!");
    } catch (saveError) {
      console.error(saveError);
      setPreviewSettingsError(saveError instanceof Error ? saveError.message : "Preview settings could not be updated.");
    } finally {
      setSavingPreviewSettings(false);
    }
  };

  const updateInvoiceGstVisibility = async (showGstInPrint: boolean) => {
    if (!selectedInvoice || savingGstVisibility) return;
    if (previewingDraft) {
      setForm((current) => ({ ...current, showGstInPrint }));
      setSelectedInvoice({ ...selectedInvoice, showGstInPrint });
      return;
    }
    const previous = selectedInvoice;
    setSelectedInvoice({ ...previous, showGstInPrint });
    try {
      setSavingGstVisibility(true);
      const response = await fetch("/api/invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: previous.id, showGstInPrint }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "GST print preference could not be saved.";
        throw new Error(message);
      }
      setSelectedInvoice(data as Invoice);
    } catch (visibilityError) {
      console.error(visibilityError);
      setSelectedInvoice(previous);
      setError(visibilityError instanceof Error ? visibilityError.message : "GST print preference could not be saved.");
    } finally {
      setSavingGstVisibility(false);
    }
  };

  const updateInvoicePartyRepeatSetting = async (repeatPartyOnAllPages: boolean) => {
    if (!selectedInvoice || savingPartyRepeatSetting) return;
    if (previewingDraft) {
      setForm((current) => ({ ...current, repeatPartyOnAllPages }));
      setSelectedInvoice({ ...selectedInvoice, repeatPartyOnAllPages });
      return;
    }
    const previous = selectedInvoice;
    setSelectedInvoice({ ...previous, repeatPartyOnAllPages });
    setInvoices((current) => current.map((invoice) => invoice.id === previous.id
      ? { ...invoice, repeatPartyOnAllPages }
      : invoice));
    try {
      setSavingPartyRepeatSetting(true);
      const response = await fetch("/api/invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: previous.id, repeatPartyOnAllPages }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Bill To / Ship To page preference could not be saved.";
        throw new Error(message);
      }
      setSelectedInvoice(data as Invoice);
      setInvoices((current) => current.map((invoice) => invoice.id === previous.id
        ? { ...invoice, repeatPartyOnAllPages }
        : invoice));
    } catch (preferenceError) {
      console.error(preferenceError);
      setSelectedInvoice(previous);
      setInvoices((current) => current.map((invoice) => invoice.id === previous.id
        ? { ...invoice, repeatPartyOnAllPages: previous.repeatPartyOnAllPages }
        : invoice));
      setError(preferenceError instanceof Error ? preferenceError.message : "Bill To / Ship To page preference could not be saved.");
    } finally {
      setSavingPartyRepeatSetting(false);
    }
  };

  const toggleSameAddress = (same: boolean) => {
    setShipToSuggestionQuery("");
    setForm((current) => ({
      ...current,
      shipToSameAsBillTo: same,
      shipTo: same ? invoiceShipToFromBillTo(current.billTo) : current.shipTo,
    }));
  };

  const updateShipTo = (field: keyof InvoiceShipToDetails, value: string) => {
    if (field === "name" || field === "address") setShipToSuggestionQuery(value);
    setForm((current) => ({ ...current, shipTo: { ...current.shipTo, [field]: value } }));
  };

  const applyShipToBranch = (branch: ShipToDetails) => {
    setForm((current) => ({ ...current, shipToSameAsBillTo: false, shipTo: { ...branch } }));
    setShipToSuggestionQuery("");
  };

  const clearShipToBranch = () => {
    setForm((current) => ({ ...current, shipToSameAsBillTo: false, shipTo: { ...emptyShipTo } }));
    setShipToSuggestionQuery("");
  };

  const selectCompany = async (companyId: string) => {
    if (!companyId) {
      setForm((current) => ({ ...current, companyId: "", companySnapshot: null }));
      return;
    }
    const companySummary = companies.find((entry) => String(entry.id) === companyId);
    if (!companySummary) {
      setError("Selected company is unavailable.");
      return;
    }
    try {
      const company = await loadCompanyAssets(companySummary.id);
      setForm((current) => ({
        ...current,
        invoiceNumber: current.companyId === companyId
          ? current.invoiceNumber
          : nextInvoiceNumber(invoices, company, today()),
        companyId,
        companySnapshot: snapshotCompany(company),
        letterheadSettings: current.companyId === companyId
          ? current.letterheadSettings
          : letterheadSettingsForCompany(company),
        useLetterheadOnAnnexure: current.companyId === companyId
          ? current.useLetterheadOnAnnexure
          : Boolean(company.letterheadImage),
      }));
      setError("");
    } catch (companyError) {
      setError(companyError instanceof Error ? companyError.message : "Company branding could not be loaded.");
    }
  };

  const selectProduct = (itemId: number, productId: string) => {
    const product = products.find((entry) => String(entry.id) === productId);
    setForm((current) => ({ ...current, items: current.items.map((item) => item.id === itemId ? {
      ...item,
      productId: product?.id ?? null,
      productName: product?.name ?? "",
      hsn: product?.hsn ?? "",
      productDescription: product?.description?.trim()
        ? product.description
        : item.productDescriptionEdited ? item.productDescription ?? "" : "",
      productDescriptionEdited: product?.description?.trim() ? false : item.productDescriptionEdited === true,
      category: product?.category ?? "",
      unit: product?.unit ?? "",
      rate: Number(product?.salesRate ?? 0),
      gstRate: Number(product?.gst ?? 0),
    } : item) }));
  };

  const updateProductDescription = (itemId: number, value: string) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => item.id === itemId
        ? { ...item, productDescription: value, productDescriptionEdited: true }
        : item),
    }));
  };

  const updateItemFontSize = (itemId: number, field: "headingFontSize" | "descriptionFontSize", value: number) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => item.id === itemId ? { ...item, [field]: value } : item),
    }));
  };

  const normalizeItemDescription = (item: InvoiceItem) => {
    const productDescription = products.find((product) => product.id === item.productId)?.description;
    return normalizeProductDescriptionFontSizes(itemDescriptionForDocument(
      item.productDescription,
      productDescription,
      item.productDescriptionEdited,
    ));
  };

  const applyItemFontSizesToAll = (itemId: number) => {
    setForm((current) => {
      const sourceItem = current.items.find((item) => item.id === itemId);
      if (!sourceItem) return current;
      const headingFontSize = sourceItem.headingFontSize ?? 9.5;
      const descriptionFontSize = sourceItem.descriptionFontSize ?? 8.5;
      return {
        ...current,
        items: current.items.map((item) => ({
          ...item,
          headingFontSize,
          descriptionFontSize,
          productDescription: normalizeItemDescription(item),
        })),
      };
    });
  };

  const applyAllItemFontSize = (field: "headingFontSize" | "descriptionFontSize", value: number) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => ({
        ...item,
        [field]: value,
        ...(field === "descriptionFontSize"
          ? { productDescription: normalizeItemDescription(item) }
          : {}),
      })),
    }));
  };

  const updateItem = (itemId: number, field: "quantity" | "rate" | "gstRate", value: string) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => {
        if (item.id !== itemId) return item;
        const updatedItem = { ...item, [field]: Math.max(0, Number(value) || 0) };
        return { ...updatedItem, ...invoiceItemAmounts(updatedItem, updatedItem.quantity, current.taxMode) };
      }),
    }));
  };

  const updateItemSize = (itemId: number, field: ItemSizeField, value: string) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => {
        if (item.id !== itemId) return item;
        const updates: Partial<InvoiceItem> = field === "width"
          ? { width: value }
          : field === "height"
            ? { height: value }
            : field === "sizeUnit"
              ? { sizeUnit: value === "Inch" || value === "mm" ? value : "Ft" }
              : field === "piecesExplicit"
                ? { piecesExplicit: value === "true" }
                : { pieces: Math.max(1, Number(value) || 1), piecesExplicit: true };
        const nextItem = { ...item, ...itemSizeValues(item), ...updates, size: "" };
        const quantity = calculateSquareFeetFromSize(nextItem);
        const sizedItem = { ...nextItem, size: formatItemSizeValue(nextItem) };
        return {
          ...sizedItem,
          ...(quantity === null ? {} : { quantity, ...invoiceItemAmounts(sizedItem, quantity, current.taxMode) }),
        };
      }),
    }));
  };

  const removeItemSize = (itemId: number) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => item.id === itemId
        ? { ...item, size: "", width: "", height: "", sizeUnit: "Ft", pieces: itemSizeValues(item).pieces }
        : item),
    }));
  };

  const uploadAnnexurePhotos = async (files: FileList | null) => {
    setIsAnnexureOpen(true);
    try {
      const selectedFiles = Array.from(files ?? []);
      if (selectedFiles.length === 0) return;
      if (selectedFiles.some((file) => !file.type.startsWith("image/"))) {
        setAnnexureUploadError("Choose image files only.");
        return;
      }
      const oversizedFile = selectedFiles.find((file) => file.size > 20 * 1024 * 1024);
      if (oversizedFile) {
        setAnnexureUploadError(`${oversizedFile.name} is larger than the 20 MB upload limit.`);
        return;
      }
      setAnnexureUploadBusy(true);
      setAnnexureUploadError("");
      const photos = await compressAnnexurePhotos(selectedFiles);
      setForm((current) => ({
        ...current,
        annexurePhotos: [...current.annexurePhotos, ...photos],
      }));
      setIsAnnexureOpen(true);
    } catch (uploadError) {
      console.error("Could not upload invoice annexure photos:", uploadError);
      setAnnexureUploadError(uploadError instanceof Error
        ? uploadError.message
        : "Reference photos could not be compressed.");
    } finally {
      setAnnexureUploadBusy(false);
    }
  };

  const updateAnnexurePhoto = (
    photoId: string,
    field: "title" | "sizeText" | "description",
    value: string,
  ) => {
    setForm((current) => ({
      ...current,
      annexurePhotos: current.annexurePhotos.map((photo) => photo.id === photoId
        ? { ...photo, [field]: value }
        : photo),
    }));
  };

  const removeAnnexurePhoto = (photoId: string) => {
    setForm((current) => ({
      ...current,
      annexurePhotos: current.annexurePhotos.filter((photo) => photo.id !== photoId),
    }));
  };

  const updateCustomValue = (itemId: number, columnId: string, value: string) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => item.id === itemId
        ? { ...item, customValues: { ...item.customValues, [columnId]: value } }
        : item),
    }));
  };

  const saveInvoice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (annexureUploadBusy) {
      setError("Wait for the reference photos to finish uploading before saving.");
      return;
    }
    if (form.templateId === "custom-letterhead") {
      const letterheadError = validateDocumentLetterheadSettings(form.letterheadSettings, true);
      if (letterheadError) {
        setError(letterheadError);
        return;
      }
    }
    if (!form.companyId || !form.clientId) {
      setError("Select a company and client before saving.");
      return;
    }
    if (!form.items.some((item) => item.productName && item.quantity > 0)) {
      setError("Add at least one product or service with a quantity greater than zero.");
      return;
    }
    try {
      setSaving(true);
      setError("");
      const response = await fetch("/api/invoices", {
        method: editingId === null ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          id: editingId,
          companyId: Number(form.companyId),
          clientId: Number(form.clientId),
          paymentReceived: Number(form.paymentReceived || 0),
          letterheadSettings: form.templateId === "custom-letterhead" ? form.letterheadSettings : undefined,
          tableHeaderBgColor: form.letterheadSettings.tableHeaderBgColor,
          tableHeaderTextColor: form.letterheadSettings.tableHeaderTextColor,
          items: form.items.filter((item) => item.productName && item.quantity > 0),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Invoice could not be saved.");
      const branchWarning = await rememberShipToBranch(Number(form.clientId), form.shipTo);
      setShowForm(false);
      setEditingId(null);
      await refreshInvoices();
      if (branchWarning) setError(branchWarning);
    } catch (saveError) {
      console.error(saveError);
      setError(saveError instanceof Error ? saveError.message : "Invoice could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const deleteInvoice = async (invoice: Invoice) => {
    if (!window.confirm(`Delete invoice ${invoice.invoiceNumber}?`)) return;
    try {
      const response = await fetch("/api/invoices", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: invoice.id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Invoice could not be deleted.");
      setInvoices((current) => current.filter((entry) => entry.id !== invoice.id));
      setSelectedInvoiceIds((current) => current.filter((id) => id !== invoice.id));
      if (selectedInvoice?.id === invoice.id) {
        setSelectedInvoice(null);
        setLiveInvoiceCalibration(null);
      }
    } catch (deleteError) {
      console.error(deleteError);
      setError(deleteError instanceof Error ? deleteError.message : "Invoice could not be deleted.");
    }
  };

  const selectedInvoiceLayout = activeDocumentColumnLayout(
    selectedColumnSettings.settings,
    selectedInvoice?.companyId ?? (Number(form.companyId) || 0),
    "invoice"
  );
  const selectedInvoiceTemplate = getAvailableQuotationTemplate(selectedInvoice?.templateId ?? form.templateId);
  const customShipToHeading = (selectedInvoice?.shipToLabel || "").trim() || "Ship To";
  const isSelectedInvoiceTallyGST = selectedInvoiceTemplate.layout === "tally-gst-standard";
  const isSelectedInvoiceStandardTemplate = hasStandardDocumentHeader(selectedInvoiceTemplate.id);
  const isSelectedInvoiceExecutiveDesign = ["executive-striped", "royal-bank-ledger", "clean-modern-boxed"].includes(selectedInvoiceTemplate.id);
  const selectedInvoiceCompanyName = (selectedInvoice?.company?.companyName
    || selectedInvoice?.companySnapshot?.companyName)?.trim().toLowerCase() ?? "";
  const selectedInvoiceCompany = selectedInvoice
    ? companies.find((company) => String(company.id) === String(selectedInvoice.companyId))
      ?? companies.find((company) => Boolean(selectedInvoiceCompanyName)
        && company.companyName?.trim().toLowerCase() === selectedInvoiceCompanyName)
      ?? null
    : null;
  const selectedInvoiceCompanyDetails = selectedInvoiceCompany
    ? { ...(selectedInvoice?.companySnapshot ?? {}), ...(selectedInvoice?.company ?? {}), ...selectedInvoiceCompany }
    : selectedInvoice
      ? { ...selectedInvoice.companySnapshot, ...selectedInvoice.company }
      : null;
  const resolvedLogoUrl = selectedInvoice?.company?.logoUrl
    || selectedInvoice?.company?.logo
    || selectedInvoiceCompany?.logoUrl
    || selectedInvoiceCompany?.logo
    || selectedInvoice?.companySnapshot?.logoUrl
    || selectedInvoice?.companySnapshot?.logo
    || "";
  const resolvedSealUrl = selectedInvoice?.company?.sealUrl
    || selectedInvoice?.company?.stampUrl
    || selectedInvoice?.company?.signatureUrl
    || selectedInvoice?.company?.companySealSignature
    || selectedInvoiceCompany?.sealUrl
    || selectedInvoiceCompany?.stampUrl
    || selectedInvoiceCompany?.signatureUrl
    || selectedInvoiceCompany?.companySealSignature
    || "";
  const selectedInvoiceBankDetails = selectedInvoiceCompanyDetails
    ? [
      selectedInvoiceCompanyDetails.bankName,
      selectedInvoiceCompanyDetails.accountNumber,
      selectedInvoiceCompanyDetails.ifsc,
      selectedInvoiceCompanyDetails.branch,
      selectedInvoiceCompanyDetails.upi,
    ].filter(Boolean).join(" · ")
    : "";
  const selectedInvoiceSavedLetterheadSettingsBase = selectedInvoice?.templateId === "custom-letterhead"
    ? customLetterheadDocumentSettings({
      ...(selectedInvoice.letterheadSettings ?? letterheadSettingsForCompany(selectedInvoiceCompany, true)),
      ...(selectedInvoiceCompany ? {
        letterheadTopMarginMm: selectedInvoiceCompany.letterheadTopMarginMm,
        continuationTopMarginMm: selectedInvoiceCompany.continuationTopMarginMm,
        letterheadBottomMarginMm: selectedInvoiceCompany.letterheadBottomMarginMm,
        letterheadLeftPaddingMm: selectedInvoiceCompany.letterheadLeftPaddingMm,
        letterheadRightPaddingMm: selectedInvoiceCompany.letterheadRightPaddingMm,
        letterheadContentScalePercent: selectedInvoiceCompany.letterheadContentScalePercent,
        showSealOnLetterhead: selectedInvoiceCompany.showSealOnLetterhead,
        letterheadSealPosition: selectedInvoiceCompany.letterheadSealPosition,
        contentScalePercent: selectedInvoiceCompany.contentScalePercent ?? 100,
      } : {}),
    })
    : selectedInvoiceCompany
      ? defaultDocumentLetterheadSettings({
        letterheadImage: selectedInvoiceCompany.letterheadImage,
        letterheadTopMarginMm: selectedInvoiceCompany.letterheadTopMarginMm,
        continuationTopMarginMm: selectedInvoiceCompany.continuationTopMarginMm,
        letterheadBottomMarginMm: selectedInvoiceCompany.letterheadBottomMarginMm ?? (selectedInvoiceCompany.letterheadImage ? 45 : 0),
        letterheadLeftPaddingMm: selectedInvoiceCompany.letterheadLeftPaddingMm,
        letterheadRightPaddingMm: selectedInvoiceCompany.letterheadRightPaddingMm,
        letterheadContentScalePercent: selectedInvoiceCompany.letterheadContentScalePercent,
        showSealOnLetterhead: selectedInvoiceCompany.showSealOnLetterhead,
        letterheadSealPosition: selectedInvoiceCompany.letterheadSealPosition,
        contentScalePercent: selectedInvoiceCompany.contentScalePercent ?? 100,
        tableHeaderBgColor: selectedInvoiceCompany.tableHeaderBgColor,
        tableHeaderTextColor: selectedInvoiceCompany.tableHeaderTextColor,
      })
      : defaultDocumentLetterheadSettings({ ...defaultCompanyDocumentSettings(), letterheadBottomMarginMm: 0 });
  const selectedInvoiceSavedLetterheadSettings = {
    ...selectedInvoiceSavedLetterheadSettingsBase,
    documentTextColor: selectedInvoiceCompany?.documentTextColor
      ?? selectedInvoice?.letterheadSettings?.documentTextColor
      ?? selectedInvoiceSavedLetterheadSettingsBase.documentTextColor,
    partyNameColor: selectedInvoiceCompany
      ? selectedInvoiceCompany.partyNameColor
      : selectedInvoice?.letterheadSettings?.partyNameColor,
    tableHeaderBgColor: selectedInvoice?.tableHeaderBgColor
      ?? selectedInvoice?.letterheadSettings?.tableHeaderBgColor
      ?? selectedInvoiceSavedLetterheadSettingsBase.tableHeaderBgColor,
    tableHeaderTextColor: selectedInvoice?.tableHeaderTextColor
      ?? selectedInvoice?.letterheadSettings?.tableHeaderTextColor
      ?? selectedInvoiceSavedLetterheadSettingsBase.tableHeaderTextColor,
  };
  const selectedInvoiceLiveCalibration = liveInvoiceCalibration?.documentNumber === selectedInvoice?.invoiceNumber
    ? liveInvoiceCalibration?.settings ?? {}
    : {};
  const selectedInvoiceLetterheadSettings = {
    ...selectedInvoiceSavedLetterheadSettings,
    ...selectedInvoiceLiveCalibration,
  };
  const updateInvoiceSealSettings = (updates: Partial<Pick<DocumentLetterheadSettings, "showSealOnLetterhead" | "letterheadSealPosition">>) => {
    if (!selectedInvoice) return;
    setLiveInvoiceCalibration({
      documentNumber: selectedInvoice.invoiceNumber,
      settings: { ...selectedInvoiceLetterheadSettings, ...updates },
    });
  };
  const selectedInvoicePreviewPagination = invoicePreviewPagination?.documentId === selectedInvoice?.id
    ? invoicePreviewPagination
    : null;
  const selectedInvoiceMeasuredPageCount = selectedInvoicePreviewPagination?.contentScalePercent
    === (selectedInvoiceLetterheadSettings.contentScalePercent ?? 100)
    ? selectedInvoicePreviewPagination.pageCount
    : null;
  const selectedInvoiceLetterheadMode = selectedInvoice?.templateId === "custom-letterhead";
  const selectedInvoiceHorizontalMarginMm = selectedInvoiceLetterheadSettings.letterheadLeftPaddingMm;
  const selectedInvoiceRightMarginMm = selectedInvoiceLetterheadSettings.letterheadRightPaddingMm;
  const invoiceForPdf = (invoice: Invoice): InvoicePdfData => {
    const company = companies.find((entry) => entry.id === invoice.companyId);
    return {
      ...invoice,
      items: invoice.items.map((item) => ({
        ...item,
        productDescription: renderProductDescriptionHtml(itemDescriptionForDocument(
          item.productDescription,
          products.find((product) => product.id === item.productId)?.description,
          item.productDescriptionEdited
        )),
      })),
      description: invoice.description ?? "",
      letterheadSettings: invoice.templateId === "custom-letterhead"
        ? customLetterheadDocumentSettings({
          ...(invoice.letterheadSettings ?? letterheadSettingsForCompany(company, true)),
          ...(company ? {
            letterheadTopMarginMm: company.letterheadTopMarginMm,
            continuationTopMarginMm: company.continuationTopMarginMm,
            letterheadBottomMarginMm: company.letterheadBottomMarginMm,
            letterheadLeftPaddingMm: company.letterheadLeftPaddingMm,
            letterheadRightPaddingMm: company.letterheadRightPaddingMm,
            letterheadContentScalePercent: company.letterheadContentScalePercent,
            showSealOnLetterhead: company.showSealOnLetterhead,
            letterheadSealPosition: company.letterheadSealPosition,
            contentScalePercent: company.contentScalePercent ?? 100,
          } : {}),
        })
        : company ? {
        letterheadImage: company.letterheadImage,
        letterheadTopMarginMm: company.letterheadTopMarginMm,
        continuationTopMarginMm: company.continuationTopMarginMm,
        letterheadBottomMarginMm: company.letterheadBottomMarginMm ?? (company.letterheadImage ? 45 : 0),
        letterheadLeftPaddingMm: company.letterheadLeftPaddingMm,
        letterheadRightPaddingMm: company.letterheadRightPaddingMm,
        letterheadContentScalePercent: company.letterheadContentScalePercent,
        showSealOnLetterhead: company.showSealOnLetterhead,
        letterheadSealPosition: company.letterheadSealPosition,
        contentScalePercent: company.contentScalePercent ?? 100,
      } : defaultDocumentLetterheadSettings({ ...defaultCompanyDocumentSettings(), letterheadBottomMarginMm: 0 }),
    };
  };
  const downloadInvoiceDocument = async (invoice: Invoice) => {
    try {
      const { downloadInvoicePdf } = await import("@/lib/invoice-pdf");
      downloadInvoicePdf(invoiceForPdf(invoice));
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "Invoice PDF could not be prepared.");
    }
  };
  const printInvoiceDocument = async (invoice: Invoice) => {
    try {
      const { printInvoicePdf } = await import("@/lib/invoice-pdf");
      printInvoicePdf(invoiceForPdf(invoice));
    } catch (printError) {
      setError(printError instanceof Error ? printError.message : "Invoice print view could not be prepared.");
    }
  };

  useEffect(() => {
    const batch = invoicePdfBatch;
    if (!batch || batch.stage !== "loading") return;
    const invoiceId = batch.invoiceIds[batch.index];
    const stepKey = `${batch.id}:${batch.index}`;
    if (invoicePdfBatchStepRef.current === stepKey) return;
    invoicePdfBatchStepRef.current = stepKey;
    const invoice = invoices.find((entry) => entry.id === invoiceId);
    if (!invoice) {
      setInvoicePdfBatchStatus(`Stopped: invoice ${invoiceId} is no longer available.`);
      setInvoicePdfBatch((current) => current?.id === batch.id ? null : current);
      batch.printWindow.close();
      return;
    }

    void (async () => {
      try {
        const fullInvoice = await loadInvoiceDetails(invoiceId);
        await loadCompanyAssets(fullInvoice.companyId);
        setSelectedInvoice({ ...fullInvoice, templateId: availableTemplateId(fullInvoice.templateId) });
        setPreviewingDraft(false);
        setInvoicePdfBatch((current) => current?.id === batch.id && current.index === batch.index
          ? { ...current, stage: "printing" }
          : current);
        setInvoicePdfBatchStatus(`Preparing PDF ${batch.index + 1} of ${batch.invoiceIds.length}: ${fullInvoice.invoiceNumber}`);
      } catch (batchError) {
        batch.printWindow.close();
        setInvoicePdfBatchStatus(`Stopped: ${batchError instanceof Error ? batchError.message : "Invoice PDF could not be prepared."}`);
        setInvoicePdfBatch((current) => current?.id === batch.id ? null : current);
      }
    })();
  }, [invoicePdfBatch, invoices, loadInvoiceDetails, loadCompanyAssets]);

  useEffect(() => {
    const batch = invoicePdfBatch;
    if (!batch || batch.stage !== "printing") return;
    const invoiceId = batch.invoiceIds[batch.index];
    if (!selectedInvoice || selectedInvoice.id !== invoiceId) return;
    const stepKey = `${batch.id}:${batch.index}`;
    if (invoicePdfBatchPrintRef.current === stepKey) return;
    invoicePdfBatchPrintRef.current = stepKey;
    const finish = (printError?: Error) => {
      if (printError) {
        setInvoicePdfBatchStatus(`Stopped at ${selectedInvoice.invoiceNumber}: ${printError.message}`);
        window.setTimeout(() => {
          if (!batch.printWindow.closed) batch.printWindow.close();
        }, 0);
        setInvoicePdfBatch((current) => current?.id === batch.id ? null : current);
        return;
      }
      const nextIndex = batch.index + 1;
      if (nextIndex >= batch.invoiceIds.length) {
        setInvoicePdfBatchStatus(`Completed ${batch.invoiceIds.length} invoice PDF print dialog${batch.invoiceIds.length === 1 ? "" : "s"}. Choose Save as PDF for each file.`);
        setSelectedInvoice(null);
        window.setTimeout(() => {
          if (!batch.printWindow.closed) batch.printWindow.close();
        }, 0);
        setInvoicePdfBatch((current) => current?.id === batch.id ? null : current);
        return;
      }
      setInvoicePdfBatchStatus(`Completed ${nextIndex} of ${batch.invoiceIds.length}; preparing the next PDF...`);
      setInvoicePdfBatch((current) => current?.id === batch.id
        ? { ...current, index: nextIndex, stage: "loading" }
        : current);
    };

    void import("@/lib/invoice-pdf")
      .then(({ downloadInvoicePdf }) => {
        if (batch.printWindow.closed) throw new Error("The PDF print window was closed.");
        setInvoicePdfBatchStatus(`Opening print dialog ${batch.index + 1} of ${batch.invoiceIds.length}: ${selectedInvoice.invoiceNumber}`);
        downloadInvoicePdf(
          invoiceForPdf(selectedInvoice),
          `${selectedInvoice.invoiceNumber}.pdf`,
          batch.printWindow,
          {
            onAfterPrint: () => finish(),
            onError: finish,
          },
        );
      })
      .catch((batchError: unknown) => finish(batchError instanceof Error ? batchError : new Error("Invoice PDF could not be prepared.")));
  }, [invoicePdfBatch, selectedInvoice]);

  const startSelectedInvoicePdfBatch = () => {
    const invoiceIds = invoices
      .filter((invoice) => selectedInvoiceIds.includes(invoice.id))
      .map((invoice) => invoice.id);
    if (!invoiceIds.length) return;
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setError("Allow pop-ups to print the selected invoice PDFs.");
      return;
    }
    const message = printWindow.document.createElement("p");
    message.textContent = "Preparing selected invoice PDFs...";
    printWindow.document.body.replaceChildren(message);
    const id = `${Date.now()}-${Math.random()}`;
    invoicePdfBatchStepRef.current = "";
    invoicePdfBatchPrintRef.current = "";
    setError("");
    setSelectedInvoice(null);
    setInvoicePdfBatchStatus(`Preparing 1 of ${invoiceIds.length} invoice PDFs...`);
    setInvoicePdfBatch({ id, invoiceIds, index: 0, printWindow, stage: "loading" });
  };

  const renderSummary = (label: string, amount: number, strong = false, layout?: string, scaled = false, signed = false) => (
    <div className={`flex items-center justify-between gap-4 ${strong ? `border-t pt-3 font-bold ${layout === "premium-dark" ? "border-slate-600 text-white" : "border-slate-200 text-slate-950"}` : `text-sm ${layout === "premium-dark" ? "text-white" : "text-slate-600"}`} ${layout === "tally-classic" ? "tabular-nums" : ""}`} style={scaled ? { fontSize: "calc(8.5pt * var(--doc-scale, 1))", lineHeight: "calc(1.22 * var(--doc-scale, 1))" } : undefined}><span className="min-w-0">{label}</span><span className="whitespace-nowrap tabular-nums">{signed ? roundOffCurrency(amount) : currency(amount)}</span></div>
  );

  const templateCards = () => availableQuotationTemplates.map((template) => (
    <button key={template.id} type="button" aria-pressed={form.templateId === template.id} onClick={() => setForm((current) => {
      const company = companies.find((entry) => entry.id === Number(current.companyId));
      return {
        ...current,
        templateId: template.id,
        letterheadSettings: template.id === "custom-letterhead"
          ? customLetterheadDocumentSettings({
            ...current.letterheadSettings,
            letterheadImage: current.letterheadSettings.letterheadImage || company?.letterheadImage || "",
            letterheadTopMarginMm: company?.letterheadTopMarginMm,
            continuationTopMarginMm: company?.continuationTopMarginMm,
            letterheadBottomMarginMm: company?.letterheadBottomMarginMm,
            showSealOnLetterhead: company?.showSealOnLetterhead,
            letterheadSealPosition: company?.letterheadSealPosition,
          })
          : current.letterheadSettings,
      };
    })} className={`rounded-lg border p-2.5 text-left ${form.templateId === template.id ? "border-amber-500 bg-amber-50 ring-2 ring-amber-200" : "border-slate-200 hover:border-slate-400"}`}>
      <div className="mb-2"><DocumentTemplateThumbnail template={template} title="Invoice" /></div>
      <span className="block truncate text-xs font-bold">{template.name}</span>
    </button>
  ));
  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div><h1 className="text-2xl font-bold tracking-tight">Bills &amp; Invoices</h1><p className="mt-1 text-sm text-slate-500">Create invoices, record payments and track balances</p></div>
        <button type="button" onClick={openNewInvoice} disabled={loading} className="rounded-lg bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50">+ New Invoice</button>
      </header>

      <section className="space-y-5 p-5 md:p-8">
        {error && !showForm && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["Invoices", companyScopedInvoices.length],
            ["Awaiting payment", companyScopedInvoices.filter((invoice) => invoice.balanceDue > 0 && invoice.status !== "Cancelled").length],
            ["Paid", companyScopedInvoices.filter((invoice) => invoice.status === "Paid").length],
            ["Outstanding", currency(companyScopedInvoices.reduce((sum, invoice) => sum + invoice.balanceDue, 0))],
          ].map(([label, value]) => <div key={label} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 text-xl font-bold tabular-nums">{loading ? "..." : value}</p></div>)}
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
          <div><h2 className="font-semibold">Invoice register</h2><p className="mt-0.5 text-sm text-slate-500">{filteredInvoices.length} shown · {invoices.length} saved {invoices.length === 1 ? "invoice" : "invoices"}</p></div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(240px,1fr)_180px]">
            <div className="flex max-w-full flex-wrap gap-2 sm:col-span-2" role="group" aria-label="Filter invoices by company">
              <button type="button" aria-pressed={selectedCompanyFilter === "ALL"} onClick={() => {
                setSelectedCompanyFilter("ALL");
                setSelectedClientFilter("");
                setListPage(1);
              }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${selectedCompanyFilter === "ALL" ? "border-amber-500 bg-amber-500 text-slate-950" : "border-slate-200 bg-white text-slate-700 hover:bg-amber-50"}`}>
                All Companies ({invoices.length})
              </button>
              {companyFilterOptions.map((option) => {
                const count = invoices.filter((invoice) => matchesCompanyFilter(invoice, option, companies)).length;
                return <button key={option.key} type="button" aria-pressed={selectedCompanyFilter === option.key} onClick={() => {
                  setSelectedCompanyFilter(option.key);
                  setSelectedClientFilter("");
                  setListPage(1);
                }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${selectedCompanyFilter === option.key ? "border-amber-500 bg-amber-500 text-slate-950" : "border-slate-200 bg-white text-slate-700 hover:bg-amber-50"}`}>
                  {option.name} ({count})
                </button>;
              })}
            </div>
            <input type="search" aria-label="Search invoices" value={search} onChange={(event) => { setSearch(event.target.value); setListPage(1); }} placeholder="Search invoice no., client, ship-to, or product..." className={inputClass} />
            <select aria-label="Filter invoice status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value as InvoiceStatus | "All"); setListPage(1); }} className={inputClass}><option>All</option>{statuses.map((status) => <option key={status}>{status}</option>)}</select>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              {(["All", "Unpaid", "Partially Paid", "Paid"] as const).map((filter) => (
                <button key={filter} type="button" aria-pressed={paymentFilter === filter} onClick={() => {
                  setPaymentFilter(filter);
                  setListPage(1);
                }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${paymentFilter === filter ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
                  {filter} ({invoicePaymentCounts[filter]})
                </button>
              ))}
                <label>
                  <span className="sr-only">Filter by Client / Bank</span>
                  <select aria-label="Filter by Client / Bank" value={selectedClientFilter} onChange={(event) => {
                    setSelectedClientFilter(event.target.value);
                    setListPage(1);
                  }} className="max-w-56 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">
                    <option value="">All Clients ({companyScopedInvoices.length})</option>
                    {clientFilterOptions.map((option) => <option key={option.key} value={option.key}>{option.name} ({option.count})</option>)}
                  </select>
                </label>
              <span className="text-xs font-semibold tabular-nums text-slate-600">Filtered Total Amount: {currency(filteredInvoiceTotal)}</span>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="grid items-end gap-3 sm:grid-cols-[minmax(180px,1fr)_minmax(180px,1fr)_auto]">
            <label className="text-xs font-semibold text-slate-600">From Date<input type="date" aria-label="From Date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setListPage(1); }} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-semibold text-slate-600">To Date<input type="date" aria-label="To Date" value={toDate} onChange={(event) => { setToDate(event.target.value); setListPage(1); }} className={`${inputClass} mt-1`} /></label>
            <button type="button" onClick={downloadInvoiceCsv} disabled={loading || invalidDateRange} className="rounded-md bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50">Download Excel / CSV</button>
          </div>
          {invalidDateRange && <p role="alert" className="mt-2 text-sm text-red-700">From Date must be on or before To Date.</p>}
        </div>

        {(selectedInvoiceIds.length > 0 || invoicePdfBatchStatus) && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3" role="status" aria-live="polite">
            {selectedInvoiceIds.length > 0 && <>
              <button type="button" onClick={startSelectedInvoicePdfBatch} disabled={invoicePdfBatch !== null} className="rounded-md bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                {invoicePdfBatch ? "Preparing PDFs..." : `Download Selected PDFs (${selectedInvoiceIds.length})`}
              </button>
              <button type="button" onClick={() => setSelectedInvoiceIds([])} disabled={invoicePdfBatch !== null} className="text-sm font-semibold text-blue-800 underline underline-offset-2 disabled:opacity-50">Clear Selection</button>
            </>}
            {invoicePdfBatchStatus && <span className="text-sm text-blue-950">{invoicePdfBatchStatus} Browser print dialogs may require Save as PDF confirmation for each document.</span>}
          </div>
        )}

        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto"><table className="w-full min-w-[1450px]">
            <thead className="bg-slate-50"><tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500"><th className="px-4 py-3.5">Invoice No.</th><th className="px-4 py-3.5"><button type="button" onClick={() => { setDateSortOrder((current) => current === "latest" ? "oldest" : "latest"); setListPage(1); }} className="whitespace-nowrap hover:text-slate-900">{dateSortOrder === "latest" ? "DATE ↓ Latest" : "DATE ↑ Oldest"}</button></th><th className="px-4 py-3.5">Due Date</th><th className="px-4 py-3.5"><div className="flex flex-wrap items-center gap-1.5"><label className="relative inline-flex"><span className="sr-only">Choose Company filter</span><select aria-label="Choose Company filter" value={selectedCompanyFilter} onChange={(event) => { setSelectedCompanyFilter(event.target.value); setSelectedClientFilter(""); setListPage(1); }} className="max-w-44 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold uppercase text-slate-700 focus:border-amber-500 focus:outline-none"><option value="ALL">COMPANY ▾</option>{companyFilterOptions.map((option) => <option key={option.key} value={option.key}>{option.name}</option>)}</select></label>{selectedCompanyOption && <button type="button" title={`Clear Company filter: ${selectedCompanyOption.name}`} onClick={() => { setSelectedCompanyFilter("ALL"); setListPage(1); }} className="max-w-52 truncate rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-200">COMPANY: {selectedCompanyOption.name} ✕</button>}</div></th><th className="px-4 py-3.5"><div className="flex flex-wrap items-center gap-1.5"><label className="relative inline-flex"><span className="sr-only">Choose Client / Bank filter</span><select aria-label="Choose Client / Bank filter" value={selectedClientFilter || "__header__"} onChange={(event) => { const value = event.target.value; setSelectedClientFilter(value.startsWith("client:") ? value : ""); setListPage(1); }} className="max-w-44 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold uppercase text-slate-700 focus:border-amber-500 focus:outline-none"><option value="__header__">CLIENT ▾</option><option value="__all_clients__">All Clients ({companyScopedInvoices.length})</option>{clientFilterOptions.map((option) => <option key={option.key} value={option.key}>{option.name} ({option.count})</option>)}</select></label>{selectedClientOption && <button type="button" title={`Clear Client filter: ${selectedClientOption.name}`} onClick={() => { setSelectedClientFilter(""); setListPage(1); }} className="max-w-52 truncate rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-200">CLIENT: {selectedClientOption.name} ×</button>}</div></th><th className="px-4 py-3.5">Ship To</th><th className="px-4 py-3.5">Remark</th><th className="px-4 py-3.5 text-right">Grand Total</th><th className="px-4 py-3.5 text-right">Balance Due</th><th className="px-4 py-3.5">Status</th><th className="px-4 py-3.5"><div className="flex flex-wrap items-center gap-2"><span>Actions</span><label className="inline-flex items-center gap-1.5 normal-case tracking-normal"><input type="checkbox" aria-label="Select all filtered invoices" checked={allFilteredInvoicesSelected} disabled={invoicePdfBatch !== null || filteredInvoices.length === 0} ref={(element) => { if (element) element.indeterminate = someFilteredInvoicesSelected && !allFilteredInvoicesSelected; }} onChange={(event) => { const filteredIds = filteredInvoices.map((invoice) => invoice.id); setSelectedInvoiceIds((current) => event.target.checked ? [...new Set([...current, ...filteredIds])] : current.filter((id) => !filteredIds.includes(id))); }} className="size-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600" /><span className="text-[11px] font-medium">Select all</span></label></div></th></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={11} className="px-4 py-12 text-center text-sm text-slate-500">Loading invoices...</td></tr> : filteredInvoices.length === 0 ? <tr><td colSpan={11} className="px-4 py-12 text-center text-sm text-slate-500">{search || statusFilter !== "All" || paymentFilter !== "All" || fromDate || toDate || selectedClientFilter || selectedCompanyFilter !== "ALL" ? "No invoices match these filters." : "No invoices yet. Create an invoice to get started."}</td></tr> : pagedInvoices.map((invoice) => {
                const shipTo = shipToRegisterDetails(invoice.shipTo);
                return (
                <tr key={invoice.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                  <td className="px-4 py-4 font-semibold">{invoice.invoiceNumber}</td><td className="px-4 py-4 text-sm">{dateLabel(invoice.invoiceDate)}</td><td className="px-4 py-4 text-sm">{dateLabel(invoice.dueDate)}</td><td className="px-4 py-4 text-sm font-medium">{invoice.companySnapshot.companyName}</td>
                  <td className="px-4 py-4">
                    <p className="text-sm font-semibold">{invoice.billTo.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{invoice.billTo.companyName || invoice.billTo.city || "-"}</p>
                  </td>
                  <td className="px-4 py-4">
                    {shipTo.hasData ? <>
                      <p className="text-sm font-semibold text-slate-900">{shipTo.primary}</p>
                      {shipTo.secondary && <p className="mt-0.5 text-xs text-slate-500">{shipTo.secondary}</p>}
                    </> : <p className="text-sm font-semibold text-slate-400">-</p>}
                  </td>
                  <td className="max-w-[190px] px-4 py-3">
                    {editingRemarkId === invoice.id ? (
                      <div className="space-y-1.5">
                        <textarea
                          autoFocus
                          rows={2}
                          value={remarkDraft}
                          disabled={savingRemarkId === invoice.id}
                          placeholder="Internal note (not printed)..."
                          onChange={(event) => setRemarkDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.shiftKey) {
                              event.preventDefault();
                              void saveInvoiceRemark(invoice);
                            } else if (event.key === "Escape") {
                              event.preventDefault();
                              cancelInvoiceRemarkEdit();
                            }
                          }}
                          className="w-full resize-y rounded border border-amber-300 px-2 py-1.5 text-xs text-slate-800 focus:border-amber-500 focus:outline-none"
                        />
                        <div className="flex items-center gap-1">
                          <button type="button" onClick={() => void saveInvoiceRemark(invoice)} disabled={savingRemarkId !== null} className="rounded bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50">{savingRemarkId === invoice.id ? "Saving..." : "Save"}</button>
                          <button type="button" onClick={cancelInvoiceRemarkEdit} disabled={savingRemarkId !== null} aria-label="Cancel remark editing" title="Cancel" className="rounded border border-slate-300 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100 disabled:opacity-50">✕</button>
                        </div>
                      </div>
                    ) : invoice.internalRemark?.trim() ? (
                      <button type="button" disabled={savingRemarkId !== null} onClick={() => beginInvoiceRemarkEdit(invoice)} title="Click to edit internal remark (not shown in Print/PDF)" className="group flex max-w-[190px] cursor-pointer items-start gap-1.5 rounded border border-amber-200/80 bg-amber-50/70 px-2 py-1 text-left text-xs text-slate-700 hover:border-amber-400 disabled:cursor-not-allowed disabled:opacity-60">
                        <span className="line-clamp-2 min-w-0 flex-1">{invoice.internalRemark}</span>
                        <span aria-hidden="true" className="shrink-0 text-[11px] text-amber-700 opacity-70 group-hover:opacity-100">✎</span>
                      </button>
                    ) : (
                      <button type="button" disabled={savingRemarkId !== null} onClick={() => beginInvoiceRemarkEdit(invoice)} className="cursor-pointer text-xs text-slate-400 hover:text-amber-700 hover:underline disabled:cursor-not-allowed disabled:opacity-60">+ Add remark</button>
                    )}
                  </td>
                  <td className="px-4 py-4 text-right text-sm font-semibold tabular-nums">{currency(invoice.grandTotal)}</td><td className="px-4 py-4 text-right text-sm font-semibold tabular-nums">{currency(invoice.balanceDue)}</td><td className="px-4 py-4"><div className="flex flex-wrap items-center gap-1.5"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle(invoice.status)}`}>{invoice.status}</span>{invoicePaymentCategory(invoice) === "Unpaid" && <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${invoice.status === "Overdue" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>Unpaid</span>}</div></td>
                  <td className="px-4 py-4"><div className="flex flex-wrap gap-1.5"><button type="button" onClick={() => void openInvoiceDetails(invoice)} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100">View</button><button type="button" onClick={() => void createInvoiceDuplicate(invoice)} disabled={duplicatingInvoiceId !== null} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{duplicatingInvoiceId === invoice.id ? "Duplicating..." : "Duplicate"}</button><button type="button" onClick={() => void openEditInvoice(invoice)} className="rounded-md border border-blue-200 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50">Edit</button><button type="button" onClick={() => void deleteInvoice(invoice)} className="rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50">Delete</button><label className="inline-flex items-center px-1" title={`Select invoice ${invoice.invoiceNumber} for PDF export`}><input type="checkbox" aria-label={`Select invoice ${invoice.invoiceNumber}`} checked={selectedInvoiceIds.includes(invoice.id)} disabled={invoicePdfBatch !== null} onChange={(event) => setSelectedInvoiceIds((current) => event.target.checked ? current.includes(invoice.id) ? current : [...current, invoice.id] : current.filter((id) => id !== invoice.id))} className="size-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600" /></label></div></td>
                </tr>
                );
              })}
            </tbody>
          </table></div>
          {filteredInvoices.length > invoicePageSize && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
              <span>Showing {(visibleInvoicePage - 1) * invoicePageSize + 1}–{Math.min(visibleInvoicePage * invoicePageSize, filteredInvoices.length)} of {filteredInvoices.length}</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setListPage((page) => Math.max(1, page - 1))} disabled={visibleInvoicePage <= 1} className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">Previous</button>
                <span className="self-center">Page {visibleInvoicePage} of {invoicePageCount}</span>
                <button type="button" onClick={() => setListPage((page) => Math.min(invoicePageCount, page + 1))} disabled={visibleInvoicePage >= invoicePageCount} className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">Next</button>
              </div>
            </div>
          )}
        </div>
      </section>

      {showForm && <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto overscroll-contain bg-slate-950/60 p-2 sm:p-5">
        <form onSubmit={saveInvoice} className="flex max-h-[92dvh] w-[96vw] max-w-7xl flex-col overflow-hidden overscroll-contain rounded-xl bg-white shadow-2xl">
          <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-7"><div><p className="text-xs font-semibold uppercase tracking-wide text-amber-700">{editingId === null ? "New invoice" : "Edit invoice"}</p><h2 className="mt-0.5 text-xl font-bold">{editingId === null ? "Create Invoice" : form.invoiceNumber}</h2></div><button type="button" aria-label="Close invoice form" disabled={saving || annexureUploadBusy} onClick={() => setShowForm(false)} className="rounded-md px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50">×</button></header>
          <div className="space-y-6 overflow-y-auto overscroll-contain p-4 sm:p-6">
            {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4"><div className="flex items-center gap-3">{form.companySnapshot?.logo ? <Image src={form.companySnapshot.logo} alt="" width={64} height={44} unoptimized className="h-11 w-16 object-contain" /> : <span className="flex h-11 w-16 items-center justify-center rounded border border-slate-200 bg-white text-xs font-bold text-slate-500">{form.companySnapshot?.code || "CO"}</span>}<div><p className="text-sm font-semibold">{form.companySnapshot?.companyName || "Select a company"}</p><p className="text-xs text-slate-500">Invoice number can be changed before saving</p></div></div>
              <label className="w-full max-w-sm"><span className="mb-1 block text-xs font-semibold text-slate-700">Issuing Company *</span><select required disabled={editingId !== null} value={form.companyId} onChange={(event) => selectCompany(event.target.value)} className={`${inputClass} disabled:bg-slate-100`}><option value="">Choose company</option>{companies.filter((company) => company.active || company.id === Number(form.companyId)).map((company) => <option key={company.id} value={company.id}>{company.companyName}{company.active ? "" : " (Archived)"}</option>)}</select>{editingId !== null && <span className="mt-1 block text-xs text-slate-500">Issuer is fixed after invoice creation. Duplicate to issue from another company.</span>}</label>
            </div>

            <section>
              <h3 className="mb-3 text-sm font-bold">Invoice Details</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label><span className="mb-1 block text-xs font-semibold">Invoice Number *</span><input required value={form.invoiceNumber} onChange={(event) => setForm((current) => ({ ...current, invoiceNumber: event.target.value }))} className={inputClass} /></label>
                <label><span className="mb-1 block text-xs font-semibold">Invoice Date *</span><input type="date" required value={form.invoiceDate} onChange={(event) => setForm((current) => ({ ...current, invoiceDate: event.target.value }))} className={inputClass} /></label>
                <label><span className="mb-1 block text-xs font-semibold">Due Date</span><input type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} className={inputClass} /></label>
                <label><span className="mb-1 block text-xs font-semibold">Status</span><select value={statusFromPayment(form.status, totals)} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as InvoiceStatus }))} className={inputClass}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
                <label><span className="mb-1 block text-xs font-semibold">Supply</span><select value={form.taxMode} onChange={(event) => setForm((current) => ({ ...current, taxMode: event.target.value as TaxMode }))} className={inputClass}><option value="local">Local · CGST + SGST</option><option value="interstate">Interstate · IGST</option><option value="without-gst">Without GST</option></select></label>
                <label className="sm:col-span-2 lg:col-span-4"><span className="mb-1 block text-xs font-semibold">Description</span><textarea rows={2} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} className={inputClass} /></label>
              </div>
            </section>

            <section className="border-t border-slate-200 pt-5">
              <h3 className="mb-3 text-sm font-bold">Bill To</h3>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(240px,0.8fr)_1.2fr]">
                <div>
                  <label><span className="mb-1 block text-xs font-semibold">Select Client *</span><select required value={form.clientId} onChange={(event) => {
                    if (event.target.value === "__add_new_client__") {
                      setClientCreateOpen(true);
                      return;
                    }
                    selectClient(event.target.value);
                  }} className={inputClass}><option value="">Choose client</option><option value="__add_new_client__">+ Add New Client</option>{form.clientId && !clients.some((client) => String(client.id) === form.clientId) && <option value={form.clientId}>{form.billTo.name} (saved snapshot)</option>}{clients.filter((client) => client.active !== false).map((client) => <option key={client.id} value={client.id}>{client.name}{client.companyName ? ` · ${client.companyName}` : ""}</option>)}</select></label>
                  <button type="button" onClick={() => setClientCreateOpen(true)} className="mt-1 text-xs font-semibold text-amber-700 hover:text-amber-900">+ New Client</button>
                  {clientCreateOpen && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                    <div className="mb-2 flex items-center justify-between"><p className="text-xs font-bold">Create Client</p><button type="button" aria-label="Close new client panel" onClick={() => setClientCreateOpen(false)} className="text-lg leading-none text-slate-500">×</button></div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {([
                        ["Client / Company Name *", "name"],
                        ["Company Name", "companyName"],
                        ["Contact Person", "contactPerson"],
                        ["Mobile", "mobile"],
                        ["Email", "email"],
                        ["GSTIN", "gstin"],
                        ["Address", "billingAddress"],
                        ["City", "city"],
                        ["State", "state"],
                        ["Pincode", "pincode"],
                      ] as Array<[string, keyof ClientDraft]>).map(([label, field]) => <label key={field} className="text-[11px] font-semibold text-slate-600">
                        {label}<input type={field === "email" ? "email" : "text"} value={clientDraft[field]} onChange={(event) => setClientDraft((current) => ({ ...current, [field]: event.target.value }))} className={`${inputClass} mt-1 px-2 py-1.5 text-xs`} />
                      </label>)}
                    </div>
                    <button type="button" onClick={() => void createClient()} disabled={savingClient || !clientDraft.name.trim()} className="mt-2 rounded-md bg-amber-400 px-3 py-1.5 text-xs font-semibold disabled:opacity-50">{savingClient ? "Saving..." : "Save & Select Client"}</button>
                  </div>}
                </div>
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2"><div><p className="text-[11px] font-semibold uppercase text-slate-400">Name / Company</p><p className="mt-1 text-sm font-semibold">{form.billTo.name || "Select client"}{form.billTo.companyName ? ` · ${form.billTo.companyName}` : ""}</p></div><div><p className="text-[11px] font-semibold uppercase text-slate-400">Contact</p><p className="mt-1 text-sm">{form.billTo.contactPerson || "-"}{form.billTo.mobile ? ` · ${form.billTo.mobile}` : ""}</p></div><div><p className="text-[11px] font-semibold uppercase text-slate-400">Billing Address</p><p className="mt-1 text-sm">{[form.billTo.address, form.billTo.city, form.billTo.state, form.billTo.pincode].filter(Boolean).join(", ") || "-"}</p></div><div><p className="text-[11px] font-semibold uppercase text-slate-400">Email / GSTIN</p><p className="mt-1 break-words text-sm">{form.billTo.email || "-"}{form.billTo.gstin ? ` · ${form.billTo.gstin}` : ""}</p></div></div>
              </div>
            </section>

            <section className="border-t border-slate-200 pt-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true" className="text-sm text-slate-400">✎</span>
                    <input
                      aria-label="Ship To heading"
                      value={form.shipToLabel}
                      onChange={(event) => setForm((current) => ({ ...current, shipToLabel: event.target.value }))}
                      placeholder="Ship To (click to rename, e.g. MAAL DIYA, Consignee...)"
                      className="min-w-0 rounded-md border border-slate-300 px-2 py-1 text-sm font-bold text-slate-800 hover:border-amber-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-100"
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">Click heading to rename (e.g. MAAL DIYA, Consignee, Site Address)</p>
                  <p className="mt-0.5 text-xs text-slate-500">Delivery destination for this invoice.</p>
                </div>
              </div>
              <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                <label className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-xs font-medium text-slate-600">
                  <span className="whitespace-nowrap">Saved Branches / Sites</span>
                  <select aria-label="Saved Branches / Sites" value="" onChange={(event) => {
                    const branch = sortedShipToBranchHints[Number(event.target.value) - 1];
                    if (branch) applyShipToBranch(branch);
                  }} className={`${inputClass} min-w-0 py-2 text-xs`}>
                    <option value="">Select saved branch / site ({sortedShipToBranchHints.length})...</option>
                    {sortedShipToBranchHints.map((branch, index) => (
                      <option key={`${branch.name}-${branch.address}-${index}`} value={String(index + 1)}>
                        {branch.name || branch.companyName || branch.address || "Unnamed branch"}{branch.city ? ` · ${branch.city}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => toggleSameAddress(true)} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Same as Bill To</button>
                  <button type="button" onClick={clearShipToBranch} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">+ New Branch / Clear</button>
                </div>
              </div>
              {branchHistoryError && <p role="status" className="mb-3 text-xs text-amber-700">{branchHistoryError}</p>}
              {form.shipToSameAsBillTo ? (
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                  <div><p className="text-[11px] font-semibold uppercase text-slate-400">Ship To Name / Company</p><p className="mt-1 text-sm font-semibold">{form.shipTo.name || "Select client"}{form.shipTo.companyName ? ` · ${form.shipTo.companyName}` : ""}</p></div>
                  <div><p className="text-[11px] font-semibold uppercase text-slate-400">Contact / Mobile</p><p className="mt-1 text-sm">{form.shipTo.contactPerson || "-"}{form.shipTo.mobile ? ` · ${form.shipTo.mobile}` : ""}</p></div>
                  <div className="sm:col-span-2"><p className="text-[11px] font-semibold uppercase text-slate-400">Address</p><p className="mt-1 text-sm">{[form.shipTo.address, form.shipTo.city, form.shipTo.state, form.shipTo.pincode].filter(Boolean).join(", ") || "-"}</p></div>
                  <div><p className="text-[11px] font-semibold uppercase text-slate-400">Email / GSTIN</p><p className="mt-1 text-sm">{form.shipTo.email || "-"}{form.shipTo.gstin ? ` · ${form.shipTo.gstin}` : ""}</p></div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {([
                    ["Ship To Name", "name"],
                    ["Company Name", "companyName"],
                    ["Contact Person", "contactPerson"],
                    ["Mobile", "mobile"],
                    ["Email", "email"],
                    ["City", "city"],
                    ["State", "state"],
                    ["Pincode", "pincode"],
                    ["GSTIN", "gstin"],
                  ] as Array<[string, keyof InvoiceShipToDetails]>).map(([label, field]) => (
                    <label key={field} className="block">
                      <span className="mb-1 block text-xs font-semibold">{label}</span>
                      <input value={form.shipTo[field]} onChange={(event) => updateShipTo(field, event.target.value)} className={inputClass} />
                      {field === "name" && matchingShipToBranchHints.length > 0 && (
                        <div role="listbox" aria-label="Matching saved Ship To branches" className="mt-1 max-h-40 overflow-y-auto rounded-md border border-slate-200 bg-white p-1 shadow-sm">
                          {matchingShipToBranchHints.map((branch, index) => (
                            <button key={`${branch.name}-${branch.address}-${index}`} type="button" role="option" onClick={() => applyShipToBranch(branch)} className="block w-full rounded px-2 py-1.5 text-left text-xs text-slate-700 hover:bg-amber-50">
                              📍 {[branch.name || branch.companyName || branch.address, [branch.city, branch.state].filter(Boolean).join(", ")].filter(Boolean).join(", ")}
                            </button>
                          ))}
                        </div>
                      )}
                    </label>
                  ))}
                  <label className="sm:col-span-2 lg:col-span-3">
                    <span className="mb-1 block text-xs font-semibold">Full Address</span>
                    <textarea rows={2} value={form.shipTo.address} onChange={(event) => updateShipTo("address", event.target.value)} className={inputClass} />
                  </label>
                </div>
              )}
            </section>

            <section className="border-t border-slate-200 pt-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div><h3 className="text-sm font-bold">Products &amp; Services</h3><p className="mt-0.5 text-xs text-slate-500">Rates and GST are loaded from Product Master and remain editable.</p></div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <AllItemsFontControls items={form.items} onApplyFontSize={applyAllItemFontSize} />
                  <DocumentColumnSettingsButton {...columnSettings} companyId={Number(form.companyId) || 0} />
                  <button type="button" onClick={() => setForm((current) => ({ ...current, items: [...current.items, blankItem(Date.now() + current.items.length)] }))} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50">+ Add Item</button>
                </div>
              </div>
              <DocumentItemTable
                layout={columnSettings.layout}
                items={form.items}
                products={products}
                currency={currency}
                documentType="invoice"
                preserveLineValues={form.quotationId !== null}
                taxMode={form.taxMode}
                onAddProduct={(itemId) => {
                  setProductCreateItemId(itemId);
                  setProductDraft({ name: "", category: "", unit: "Sq.ft", salesRate: 0, gst: 0, hsn: "", description: "" });
                }}
                onInsertAfter={(itemId, newItemId) => setForm((current) => {
                  const itemIndex = current.items.findIndex((item) => item.id === itemId);
                  if (itemIndex < 0) return current;
                  return {
                    ...current,
                    items: [
                      ...current.items.slice(0, itemIndex + 1),
                      blankItem(newItemId),
                      ...current.items.slice(itemIndex + 1),
                    ],
                  };
                })}
                onProductChange={selectProduct}
                onProductDescriptionChange={updateProductDescription}
                onItemFontSizeChange={updateItemFontSize}
                onApplyItemFontSizesToAll={applyItemFontSizesToAll}
                onUnitChange={(itemId, value) => setForm((current) => ({
                  ...current,
                  items: current.items.map((item) => item.id === itemId ? { ...item, unit: value } : item),
                }))}
                onSizeFieldChange={updateItemSize}
                onRemoveSize={removeItemSize}
                onFieldChange={updateItem}
                onCustomValueChange={updateCustomValue}
                onRemove={(itemId) => setForm((current) => ({ ...current, items: current.items.filter((item) => item.id !== itemId) }))}
              />
              <div className="mt-2 flex justify-end">
                <button type="button" onClick={() => setForm((current) => ({ ...current, items: [...current.items, blankItem(Date.now() + current.items.length)] }))} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50">+ Add Item</button>
              </div>
              {productCreateItemId !== null && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 p-4">
                <div className="mb-3 flex items-center justify-between"><div><h4 className="text-sm font-bold">Create Product / Item</h4><p className="text-xs text-slate-500">Saved to Product Master and selected in this row.</p></div><button type="button" aria-label="Close new item panel" onClick={() => setProductCreateItemId(null)} className="text-xl leading-none text-slate-500">×</button></div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="text-xs font-semibold">Item Name *<input value={productDraft.name} onChange={(event) => setProductDraft((current) => ({ ...current, name: event.target.value }))} className={`${inputClass} mt-1`} /></label>
                  <label className="text-xs font-semibold">Category / Group<input value={productDraft.category} onChange={(event) => setProductDraft((current) => ({ ...current, category: event.target.value }))} className={`${inputClass} mt-1`} /></label>
                  <label className="text-xs font-semibold">Unit<select value={productDraft.unit} onChange={(event) => setProductDraft((current) => ({ ...current, unit: event.target.value }))} className={`${inputClass} mt-1`}>{documentUnitOptions.map((unit) => <option key={unit}>{unit}</option>)}</select></label>
                  <label className="text-xs font-semibold">Selling Rate<input type="number" min="0" step="0.01" value={productDraft.salesRate} onChange={(event) => setProductDraft((current) => ({ ...current, salesRate: Number(event.target.value) || 0 }))} className={`${inputClass} mt-1`} /></label>
                  <label className="text-xs font-semibold">GST %<input type="number" min="0" max="100" step="0.01" value={productDraft.gst} onChange={(event) => setProductDraft((current) => ({ ...current, gst: Number(event.target.value) || 0 }))} className={`${inputClass} mt-1`} /></label>
                  <label className="text-xs font-semibold">HSN / SAC<input value={productDraft.hsn} onChange={(event) => setProductDraft((current) => ({ ...current, hsn: event.target.value }))} className={`${inputClass} mt-1`} /></label>
                  <label className="text-xs font-semibold sm:col-span-2">Description<textarea rows={2} value={productDraft.description} onChange={(event) => setProductDraft((current) => ({ ...current, description: event.target.value }))} className={`${inputClass} mt-1`} /></label>
                </div>
                <button type="button" onClick={() => void createProductForItem()} disabled={savingProduct || !productDraft.name.trim()} className="mt-3 rounded-md bg-amber-400 px-3 py-2 text-xs font-semibold disabled:opacity-50">{savingProduct ? "Saving..." : "Save & Select Item"}</button>
              </div>}
            </section>

            <section className="grid grid-cols-1 gap-5 border-t border-slate-200 pt-5 lg:grid-cols-[1fr_350px]">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label><span className="mb-1 block text-xs font-semibold">Payment Terms</span><select value={form.paymentTerms} onChange={(event) => setForm((current) => ({ ...current, paymentTerms: event.target.value }))} className={inputClass}>{termsOptions.map((term) => <option key={term}>{term}</option>)}</select></label>
                <label><span className="mb-1 block text-xs font-semibold">Payment Received (INR)</span><input type="number" min="0" step="0.01" disabled={editingId !== null} value={form.paymentReceived} onChange={(event) => setForm((current) => ({ ...current, paymentReceived: event.target.value }))} className={inputClass} /><span className="mt-1 block text-xs text-slate-500">{editingId === null ? "For invoice creation; record later settlements in Payments." : "Manage further receipts in the Payments module."}</span></label>
                <label><span className="mb-1 block text-xs font-semibold">Notes</span><textarea rows={3} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} className={inputClass} /></label>
                <div className="flex flex-col gap-2">
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={form.showGstInPrint !== false} onChange={(event) => setForm((current) => ({ ...current, showGstInPrint: event.target.checked }))} className="h-4 w-4 accent-amber-500" />Show Subtotal, GST &amp; Grand Total in Print / PDF</label>
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={form.showPageNumbers} onChange={(event) => setForm((current) => ({ ...current, showPageNumbers: event.target.checked }))} className="h-4 w-4 accent-amber-500" />Show Page Numbers (Page 1 of X) in Print / PDF</label>
                  <label className="flex items-start gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={form.repeatPartyOnAllPages} onChange={(event) => setForm((current) => ({ ...current, repeatPartyOnAllPages: event.target.checked }))} className="mt-0.5 h-4 w-4 accent-amber-500" /><span><span className="block">Repeat Bill To &amp; Ship To on all pages</span><span className="block text-xs font-normal text-slate-500">Unchecked = 1st page only</span></span></label>
                </div>
                <label className="block"><span className="mb-1 block text-xs font-semibold">Terms &amp; Conditions</span><ItemDescriptionEditor value={form.terms} onChange={(terms) => setForm((current) => ({ ...current, terms }))} descriptionFontSize={form.termsFontSize} onDescriptionFontSizeChange={(termsFontSize) => setForm((current) => ({ ...current, termsFontSize }))} fontSizeMin={7} fontSizeMax={12} editorLabel="Terms & Conditions" placeholder="Add terms and conditions..." /></label>
                <section className="sm:col-span-2 rounded-lg border border-slate-200 bg-white p-3" aria-labelledby="invoice-annexure-title">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      aria-expanded={isAnnexureOpen}
                      aria-controls="invoice-annexure-content"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setIsAnnexureOpen((open) => !open);
                      }}
                      className="text-left text-sm font-semibold text-slate-800"
                    >
                      <span id="invoice-annexure-title">Product / Work Photos Annexure</span>{" "}
                      <span className="font-normal text-slate-500">(Optional — Prints as Last Pages)</span>
                    </button>
                    {isAnnexureOpen && (
                      <button
                        type="button"
                        disabled={annexureUploadBusy}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          annexureFileInputRef.current?.click();
                        }}
                        className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {annexureUploadBusy ? "Compressing photos..." : "Upload Photos"}
                      </button>
                    )}
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{form.annexurePhotos.length} photos attached</span>
                  </div>
                  <div id="invoice-annexure-content" hidden={!isAnnexureOpen} className="mt-3 space-y-3">
                    <p className="text-xs text-slate-500">Upload as many product or site work photos as needed (auto-compressed for crisp multi-page A4 PDF).</p>
                    <input
                      ref={annexureFileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={annexureUploadBusy}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => {
                        void uploadAnnexurePhotos(event.currentTarget.files);
                        event.currentTarget.value = "";
                      }}
                      className="sr-only"
                    />
                    {annexureUploadError && <p role="alert" className="text-xs text-red-700">{annexureUploadError}</p>}
                    {form.annexurePhotos.length > 0 && <div className="grid gap-3 sm:grid-cols-2">
                      {form.annexurePhotos.map((photo, index) => (
                        <article key={photo.id} className="flex min-w-0 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                          <Image src={photo.imageUrl} alt={photo.title || `Reference photo ${index + 1}`} width={104} height={104} unoptimized className="h-24 w-24 shrink-0 rounded border border-slate-200 bg-white object-contain" />
                          <div className="min-w-0 flex-1 space-y-2">
                            <label className="block text-[11px] font-semibold text-slate-600">Photo Title / Caption
                              <input value={photo.title ?? ""} onChange={(event) => updateAnnexurePhoto(photo.id, "title", event.target.value)} className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal text-slate-800" />
                            </label>
                            <label className="block text-[11px] font-semibold text-slate-600">Size / Dimension
                              <input value={photo.sizeText ?? ""} placeholder="15 x 4.2 Ft" onChange={(event) => updateAnnexurePhoto(photo.id, "sizeText", event.target.value)} className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal text-slate-800" />
                            </label>
                            <label className="block text-[11px] font-semibold text-slate-600">Short Description
                              <textarea rows={2} value={photo.description ?? ""} onChange={(event) => updateAnnexurePhoto(photo.id, "description", event.target.value)} className="mt-1 w-full resize-y rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal text-slate-800" />
                            </label>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                removeAnnexurePhoto(photo.id);
                              }}
                              className="rounded border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50"
                            >
                              Remove
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>}
                    <label className="flex items-start gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={form.useLetterheadOnAnnexure}
                        disabled={!form.letterheadSettings.letterheadImage}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => setForm((current) => ({ ...current, useLetterheadOnAnnexure: event.target.checked }))}
                        className="mt-0.5 h-4 w-4 accent-amber-500"
                      />
                      Apply Company Letterhead background on Photo Annexure page
                    </label>
                  </div>
                </section>
                <div className="sm:col-span-2">
                  <h3 className="mb-2 text-xs font-semibold">Invoice Design</h3>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{templateCards()}</div>
                  {form.templateId === "custom-letterhead" && (
                    <DocumentLetterheadTemplateControls
                      settings={form.letterheadSettings}
                      onChange={(letterheadSettings) => setForm((current) => ({ ...current, letterheadSettings }))}
                    />
                  )}
                </div>
              </div>
              <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">{renderSummary("Subtotal", totals.subtotal)}{totals.discountAmount > 0 && renderSummary("Discount", -totals.discountAmount)}{form.taxMode !== "without-gst" && <div className="space-y-2 border-t border-slate-200 pt-3">{form.taxMode === "local" ? <>{renderSummary("CGST", totals.cgst)}{renderSummary("SGST", totals.sgst)}</> : renderSummary("IGST", totals.igst)}</div>}<label className="flex items-center gap-2 border-t border-slate-200 pt-3 text-sm font-semibold text-slate-700"><input type="checkbox" checked={form.enableRoundOff} onChange={(event) => setForm((current) => ({ ...current, enableRoundOff: event.target.checked }))} className="h-4 w-4 rounded border-slate-300 accent-amber-500" />Round Off to Nearest ₹1 (Round Figure)</label>{renderSummary("Round Off", totals.roundOff, false, undefined, false, true)}{renderSummary("Grand Total", totals.grandTotal, true)}{renderSummary("Payment Received", totals.paymentReceived)}{renderSummary("Balance Due", totals.balanceDue, true)}</div>
            </section>
          </div>
          <footer className="flex flex-wrap justify-end gap-3 border-t border-slate-200 px-5 py-4 sm:px-7"><button type="button" onClick={openDraftPreview} disabled={annexureUploadBusy} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">Preview</button><button type="button" onClick={() => setShowForm(false)} disabled={saving || annexureUploadBusy} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold disabled:opacity-50">Cancel</button><button type="submit" disabled={saving || annexureUploadBusy} className="rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">{saving ? "Saving..." : annexureUploadBusy ? "Compressing photos..." : editingId === null ? "Save Invoice" : "Update Invoice"}</button></footer>
        </form>
      </div>}

      {selectedInvoice && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-slate-950/60 p-3 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) { setSelectedInvoice(null); setPreviewingDraft(false); setLiveInvoiceCalibration(null); } }}>
        <article
          className="max-h-[92dvh] w-full overflow-auto overscroll-contain rounded-xl bg-white shadow-2xl"
          style={{ maxWidth: "210mm" }}
        >
          {!previewingDraft && <section data-print-exclude className="print:hidden space-y-3 border-b border-slate-200 px-5 py-4 sm:px-7">
            <label className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
              <span>Design Format</span>
              <select
                aria-label="Design Format"
                value={availableTemplateId(selectedInvoice.templateId)}
                onChange={(event) => {
                  const templateId = event.target.value as QuotationTemplateId;
                  setSelectedInvoice((current) => current ? { ...current, templateId } : current);
                  setPreviewSettingsNotice("");
                }}
                className="min-w-60 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {availableQuotationTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
              </select>
            </label>
            <div className="flex flex-wrap gap-2" aria-label="Quick design formats">
              {availableQuotationTemplates.filter((template) => ["executive-striped", "royal-bank-ledger", "clean-modern-boxed"].includes(template.id)).map((template) => (
                <button key={template.id} type="button" aria-pressed={availableTemplateId(selectedInvoice.templateId) === template.id} onClick={() => {
                  setSelectedInvoice((current) => current ? { ...current, templateId: template.id } : current);
                  setPreviewSettingsNotice("");
                }} className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold ${selectedInvoice.templateId === template.id ? "border-teal-700 bg-teal-50 text-teal-900" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                  {template.name}
                </button>
              ))}
            </div>
          </section>}
          <DocumentPreviewPaper
            kind="invoice"
            documentNumber={selectedInvoice.invoiceNumber}
            fontSettings={normalizeDocumentFontSettings(selectedInvoice.fontSettings)}
            tallyGSTStandard={isSelectedInvoiceTallyGST}
            customLetterheadOverlay={selectedInvoiceLetterheadMode}
            hideTaxSummary={selectedInvoice.showGstInPrint === false}
            roundOff={selectedInvoice.roundOff ?? 0}
            shipToLabel={customShipToHeading}
            repeatPartyOnAllPages={selectedInvoice.repeatPartyOnAllPages === true}
            flattenPageOneOnlyFragments={isSelectedInvoiceStandardTemplate}
            showPageNumbers={selectedInvoice.showPageNumbers !== false}
            annexurePhotos={selectedInvoice.annexurePhotos ?? []}
            annexureQuotationNumber={selectedInvoice.invoiceNumber}
            annexureClientName={selectedInvoice.billTo.name}
            annexureLetterheadImage={selectedInvoiceLetterheadSettings.letterheadImage}
            annexureLetterheadSettings={selectedInvoiceLetterheadSettings}
            useLetterheadOnAnnexure={selectedInvoice.useLetterheadOnAnnexure
              ?? Boolean(selectedInvoiceLetterheadSettings.letterheadImage)}
            forcePaginationMeasurement={fittingInvoiceToOnePage}
            calibrationApiRef={invoiceCalibrationApiRef}
            isDraggingCalibrationRef={isDraggingInvoiceCalibrationRef}
            onPageCountChange={(pageCount, contentScalePercent, contentDensityPercent, measurementVersion) => setInvoicePreviewPagination({
              documentId: selectedInvoice.id,
              pageCount,
              contentScalePercent,
              contentDensityPercent,
              measurementVersion,
            })}
            letterheadSettings={selectedInvoiceLetterheadMode ? selectedInvoiceLetterheadSettings : {
              ...selectedInvoiceLetterheadSettings,
              letterheadImage: "",
              letterheadTopMarginMm: isSelectedInvoiceTallyGST
                ? selectedInvoiceLetterheadSettings.letterheadTopMarginMm
                : 0,
              letterheadBottomMarginMm: isSelectedInvoiceTallyGST
                ? selectedInvoiceLetterheadSettings.letterheadBottomMarginMm
                : 0,
            }}
            className={selectedInvoiceTemplate.layout === "tally-classic" ? "border border-slate-200" : selectedInvoiceTemplate.layout === "elegant-gold" ? "border border-amber-700 font-serif" : ""}
            style={{ fontFamily: selectedInvoiceTemplate.layout === "elegant-gold" ? "Georgia, serif" : undefined }}
          >
          {isSelectedInvoiceTallyGST ? (
            <header data-document-page-header className="relative">
              <TallyGSTStandardHeader
                title="TAX INVOICE"
                isInvoice
              />
              <div data-document-page-one-only data-print-exclude className="px-2 py-1" />
            </header>
          ) : <header
            data-document-page-header
            data-document-font-section="header"
            className={selectedInvoiceLetterheadMode
              ? "relative h-0 border-0 p-0"
              : isSelectedInvoiceStandardTemplate
                ? `relative bg-white px-5 sm:px-7 ${selectedInvoiceTemplate.layout === "modern" ? "py-2" : "py-4"} ${selectedInvoiceTemplate.layout === "classic" || selectedInvoiceTemplate.layout === "modern" ? "border-b-0" : "border-b-2"}`
              : `flex flex-wrap items-start justify-between gap-4 border-b px-5 py-5 sm:px-7 ${["premium-dark", "bold-header"].includes(selectedInvoiceTemplate.layout) ? "text-white" : selectedInvoiceTemplate.layout === "tally-classic" ? "bg-stone-50" : "border-slate-200"}`}
            style={selectedInvoiceLetterheadMode ? undefined : isSelectedInvoiceStandardTemplate ? {
              fontFamily: normalizeDocumentFontSettings(selectedInvoice.fontSettings).header,
              paddingLeft: `var(--doc-left-padding-mm, ${selectedInvoiceHorizontalMarginMm}mm)`,
              paddingRight: `var(--doc-right-padding-mm, ${selectedInvoiceRightMarginMm}mm)`,
              borderBottomColor: "transparent",
              backgroundColor: "#fff",
            } : {
              fontFamily: normalizeDocumentFontSettings(selectedInvoice.fontSettings).header,
              paddingLeft: `var(--doc-left-padding-mm, ${selectedInvoiceHorizontalMarginMm}mm)`,
              paddingRight: `var(--doc-right-padding-mm, ${selectedInvoiceRightMarginMm}mm)`,
              backgroundColor: ["premium-dark", "bold-header"].includes(selectedInvoiceTemplate.layout) ? selectedInvoiceTemplate.accent : undefined,
              borderTop: selectedInvoiceTemplate.layout === "indian-business" ? "5px solid transparent" : selectedInvoiceTemplate.layout === "elegant-gold" ? `1px solid ${selectedInvoiceTemplate.accent}` : undefined,
              borderImage: selectedInvoiceTemplate.layout === "indian-business" ? "linear-gradient(to right,#ff9933 33%,#f8fafc 33%,#f8fafc 66%,#138808 66%) 1" : undefined,
            }}
          >
            {isSelectedInvoiceStandardTemplate ? (
              ["classic", "modern"].includes(selectedInvoiceTemplate.layout) ? (
              <div data-document-page-one-only className={`flex w-full flex-col ${
                selectedInvoiceTemplate.layout === "modern"
                  ? "gap-1 items-start text-left"
                  : "gap-0 items-center text-center"
              }`}>
                <div className={`flex flex-col ${
                  selectedInvoiceTemplate.layout === "modern"
                    ? "w-full items-start text-left"
                    : "items-center text-center"
                }`}>
                  {resolvedLogoUrl && <img src={resolvedLogoUrl} alt={selectedInvoiceCompanyDetails?.companyName || "Company logo"} loading="eager" decoding="sync" className="mb-2 h-14 w-auto max-w-[120px] object-contain" />}
                  <h1 className="break-words text-[16px] font-extrabold uppercase leading-tight tracking-wide text-slate-900">{selectedInvoiceCompanyDetails?.companyName || "Indian Art"}</h1>
                  <div className="mt-1 space-y-0.5 text-[11px] leading-[1.35] text-slate-700">
                    <div>{formatCompanyAddress(selectedInvoiceCompanyDetails) || "-"}</div>
                    <p>Mob.: {selectedInvoiceCompanyDetails?.mobile || "-"} | Email: {selectedInvoiceCompanyDetails?.email || "-"}</p>
                    <p>GSTIN: {stripRepeatedGstinPrefix(selectedInvoiceCompanyDetails?.gstin) || "-"} | PAN: {selectedInvoiceCompanyDetails?.pan || "-"}</p>
                  </div>
                </div>
              </div>
              ) : (
              <div data-document-page-one-only className={`grid w-full gap-4 ${
                selectedInvoiceTemplate.layout === "modern"
                  ? "grid-cols-[minmax(0,1.25fr)_minmax(180px,.75fr)] items-start [&>div:last-child]:text-left"
                  : selectedInvoiceTemplate.layout === "premium-dark"
                    ? "grid-cols-[minmax(0,1fr)_220px] items-end [&>div:last-child]:text-right"
                    : selectedInvoiceTemplate.layout === "minimal"
                      ? "grid-cols-[minmax(0,1.5fr)_auto] items-start [&>div:last-child]:text-right"
                      : selectedInvoiceTemplate.layout === "indian-business"
                        ? "grid-cols-[220px_minmax(0,1fr)] items-center [&>div:first-child]:order-2 [&>div:last-child]:order-1 [&>div:last-child]:text-left"
                        : selectedInvoiceTemplate.layout === "bold-header"
                          ? "grid-cols-[1fr_1fr] items-center [&>div:first-child]:text-right [&>div:last-child]:text-left"
                          : selectedInvoiceTemplate.layout === "elegant-gold"
                            ? "grid-cols-[minmax(0,1.2fr)_minmax(210px,.8fr)] items-center [&>div:last-child]:text-right"
                            : selectedInvoiceTemplate.layout === "simple-gst"
                              ? "grid-cols-[minmax(0,.75fr)_minmax(0,1.25fr)] items-center [&>div:first-child]:order-2 [&>div:last-child]:order-1 [&>div:first-child]:text-right"
                              : selectedInvoiceTemplate.layout === "executive-striped"
                                ? "grid-cols-[minmax(0,1fr)_260px] items-center [&>div:last-child]:rounded-lg [&>div:last-child]:border [&>div:last-child]:px-3 [&>div:last-child]:py-2"
                                : selectedInvoiceTemplate.layout === "royal-bank-ledger"
                                  ? "grid-cols-[260px_minmax(0,1fr)] items-center [&>div:first-child]:order-2 [&>div:last-child]:order-1 [&>div:last-child]:text-left"
                                  : selectedInvoiceTemplate.layout === "clean-modern-boxed"
                                    ? "grid-cols-[1fr_1fr] items-end [&>div:last-child]:rounded-md [&>div:last-child]:bg-slate-50 [&>div:last-child]:px-3 [&>div:last-child]:py-2"
                                    : "grid-cols-[minmax(0,1fr)_auto] items-center"
              }`}>
                <div className="flex min-w-0 items-center gap-3.5">
                  {resolvedLogoUrl && <img src={resolvedLogoUrl} alt={selectedInvoiceCompanyDetails?.companyName || "Company logo"} loading="eager" decoding="sync" className="h-14 w-auto max-w-[96px] object-contain shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <h1 className="mb-1 break-words text-[15px] font-extrabold uppercase leading-tight tracking-wide text-slate-900">{selectedInvoiceCompanyDetails?.companyName || "Indian Art"}</h1>
                    <div className="mt-1 space-y-0.5 text-[9px] leading-[1.4] text-slate-700">
                      <div className="font-semibold text-slate-800">OFFICE ADDRESS:</div>
                      <div>{formatCompanyAddress(selectedInvoiceCompanyDetails) || "-"}</div>
                      <p className="whitespace-nowrap">Mob.: {selectedInvoiceCompanyDetails?.mobile || "-"} | Email: {selectedInvoiceCompanyDetails?.email || "-"}</p>
                      <p className="whitespace-nowrap">GSTIN: {stripRepeatedGstinPrefix(selectedInvoiceCompanyDetails?.gstin) || "-"} | PAN: {selectedInvoiceCompanyDetails?.pan || "-"}</p>
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <h2 className="text-[16px] font-extrabold uppercase tracking-widest text-slate-900">TAX INVOICE</h2>
                  <p className="mt-1 text-[11px] font-bold text-slate-900">Invoice No.: {selectedInvoice.invoiceNumber}</p>
                  <p className="text-[10px] text-slate-700">Dated: {dateLabel(selectedInvoice.invoiceDate)}</p>
                  {selectedInvoice.dueDate && <p className="text-[10px] text-slate-600">Due Date: {dateLabel(selectedInvoice.dueDate)}</p>}
                </div>
              </div>
              )
            ) : !selectedInvoiceLetterheadMode && (
              selectedInvoiceTemplate.layout === "elegant-gold" ? (
                <div data-document-page-one-only className="grid w-full grid-cols-[minmax(0,1fr)_minmax(210px,.55fr)] items-end gap-5 border-b-2 pb-3" style={{ borderBottomColor: selectedInvoiceTemplate.accent }}>
                  <div className="flex min-w-0 items-start gap-3">
                    {resolvedLogoUrl && <img src={resolvedLogoUrl} alt={selectedInvoiceCompanyDetails?.companyName || "Company logo"} loading="eager" decoding="sync" className="h-14 w-auto max-w-[105px] object-contain" />}
                    <div className="min-w-0">
                      <h1 className="text-[15px] font-extrabold uppercase tracking-wide" style={{ color: selectedInvoiceTemplate.accent }}>{selectedInvoiceCompanyDetails?.companyName || "Indian Art"}</h1>
                      <div className="mt-1 space-y-0.5 text-[9px] leading-[1.35] text-slate-700">
                        <div>{formatCompanyAddress(selectedInvoiceCompanyDetails) || "-"}</div>
                        <p>Mob.: {selectedInvoiceCompanyDetails?.mobile || "-"} | Email: {selectedInvoiceCompanyDetails?.email || "-"}</p>
                        <p>GSTIN: {stripRepeatedGstinPrefix(selectedInvoiceCompanyDetails?.gstin) || "-"} | PAN: {selectedInvoiceCompanyDetails?.pan || "-"}</p>
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <h2 className="text-[20px] font-black uppercase tracking-[0.18em]" style={{ color: selectedInvoiceTemplate.accent }}>TAX INVOICE</h2>
                    <p className="mt-1 text-[11px] font-bold text-slate-900">Invoice No.: {selectedInvoice.invoiceNumber}</p>
                    <p className="mt-0.5 whitespace-nowrap text-[10px] text-slate-700">Dated: {dateLabel(selectedInvoice.invoiceDate)}{selectedInvoice.dueDate ? ` | Due Date: ${dateLabel(selectedInvoice.dueDate)}` : ""}</p>
                  </div>
                </div>
              ) : (
                <div>
                  {!isSelectedInvoiceExecutiveDesign && <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: ["premium-dark", "bold-header"].includes(selectedInvoiceTemplate.layout) ? selectedInvoiceTemplate.accentText : selectedInvoiceTemplate.accent }}>{`${selectedInvoiceCompanyDetails?.companyName || "Company"} · ${selectedInvoiceTemplate.name}`}</p>}
                  <h2 className={`mt-1 text-xl font-bold ${selectedInvoiceTemplate.layout === "executive-striped" ? "inline-flex rounded-full border border-slate-300 bg-white px-3 py-1 text-slate-900" : ""} ${["premium-dark", "bold-header"].includes(selectedInvoiceTemplate.layout) ? "text-white" : "text-slate-900"}`}>{selectedInvoice.invoiceNumber}</h2>
                  <p className={`mt-1 text-sm ${selectedInvoiceTemplate.layout === "executive-striped" ? "inline-flex rounded-full bg-white px-3 py-1 text-slate-600" : ""} ${["premium-dark", "bold-header"].includes(selectedInvoiceTemplate.layout) ? "text-slate-200" : "text-slate-500"}`}>{`Invoice ${dateLabel(selectedInvoice.invoiceDate)}${selectedInvoice.dueDate ? ` · Due ${dateLabel(selectedInvoice.dueDate)}` : ""}`}</p>
                </div>
              )
            )}
            <div data-document-page-one-only data-print-exclude className={`print:hidden ${selectedInvoiceLetterheadMode ? "absolute right-0 top-0 z-10" : ""}`} />
          </header>}
          {isSelectedInvoiceTallyGST ? (
            <TallyGSTStandardPartyBlock
              {...(selectedInvoice.repeatPartyOnAllPages !== true ? { "data-document-page-one-only": true } : {})}
              repeatPartyOnAllPages={selectedInvoice.repeatPartyOnAllPages === true}
              company={selectedInvoiceCompanyDetails}
              billTo={{
                name: selectedInvoice.billTo.name,
                companyName: selectedInvoice.billTo.companyName,
                address: selectedInvoice.billTo.address,
                city: selectedInvoice.billTo.city,
                state: selectedInvoice.billTo.state,
                pincode: selectedInvoice.billTo.pincode,
                gstin: selectedInvoice.billTo.gstin,
              }}
              shipTo={{
                name: selectedInvoice.shipTo.name,
                companyName: selectedInvoice.shipTo.companyName,
                address: selectedInvoice.shipTo.address,
                city: selectedInvoice.shipTo.city,
                state: selectedInvoice.shipTo.state,
                pincode: selectedInvoice.shipTo.pincode,
                gstin: selectedInvoice.shipTo.gstin,
              }}
              shipToLabel={customShipToHeading}
              placeOfSupply={selectedInvoice.billTo.state || selectedInvoice.shipTo.state}
              documentNumberLabel="Invoice No."
              documentNumber={selectedInvoice.invoiceNumber}
              documentDateLabel="Dated"
              documentDate={dateLabel(selectedInvoice.invoiceDate)}
              reference={selectedInvoice.quotationNumber}
            />
          ) : <>
            {selectedInvoiceLetterheadMode && <div data-document-page-one-only className="mb-1.5 text-slate-900" style={{ paddingLeft: `var(--doc-left-padding-mm, ${selectedInvoiceHorizontalMarginMm}mm)`, paddingRight: `var(--doc-right-padding-mm, ${selectedInvoiceRightMarginMm}mm)` }}>
              <h2 className="text-[11px] font-bold tracking-tight">{selectedInvoice.invoiceNumber}</h2>
              <p className="mt-0.5 text-[10px] text-slate-600">Issued {dateLabel(selectedInvoice.invoiceDate)}</p>
            </div>}
            <div {...(selectedInvoice.repeatPartyOnAllPages !== true ? { "data-document-page-one-only": true } : {})} className={`grid grid-cols-1 gap-5 border-b border-slate-200 ${selectedInvoiceLetterheadMode ? "pt-0 pb-5" : selectedInvoiceTemplate.layout === "modern" ? "py-2.5" : "py-5"} sm:grid-cols-2 ${selectedInvoiceLetterheadMode || isSelectedInvoiceStandardTemplate ? "lg:grid-cols-2" : "lg:grid-cols-3"} ${
            selectedInvoiceTemplate.layout === "tally-classic" ? "bg-slate-50/60 [&>div]:border-b [&>div]:border-slate-200 [&>div]:pb-3" :
            ["simple-gst", "royal-bank-ledger", "clean-modern-boxed"].includes(selectedInvoiceTemplate.id) ? "bg-slate-50 [&>div]:border [&>div]:border-slate-200 [&>div]:p-3" :
            selectedInvoiceTemplate.layout === "elegant-gold" ? "bg-amber-50/30 [&>div]:border-b [&>div]:border-amber-200 [&>div]:pb-3" :
            selectedInvoiceTemplate.layout === "bold-header" ? "border-t-4 [&>div]:border-l-2 [&>div]:pl-3" :
            selectedInvoiceTemplate.layout === "modern" ? "" :
            selectedInvoiceTemplate.layout === "indian-business" ? "bg-orange-50/30 [&>div]:border-b [&>div]:border-slate-200 [&>div]:pb-3" :
            ""
          }`} style={{ paddingTop: selectedInvoiceTemplate.layout === "modern" ? "calc(1px * var(--doc-density, 1))" : selectedInvoiceTemplate.layout === "classic" ? "calc(0px * var(--doc-density, 1))" : undefined, paddingBottom: selectedInvoiceTemplate.layout === "modern" ? "calc(8px * var(--doc-density, 1))" : undefined, paddingLeft: `var(--doc-left-padding-mm, ${selectedInvoiceHorizontalMarginMm}mm)`, paddingRight: `var(--doc-right-padding-mm, ${selectedInvoiceRightMarginMm}mm)` }}>
            {selectedInvoiceTemplate.layout === "modern" && (
              <div data-document-page-one-only className="col-span-full grid grid-cols-2 items-center py-0.5">
                <p className="text-left text-[11px] text-slate-700">
                  <span className="font-bold text-slate-500">Invoice No.:</span>{" "}
                  <span className="font-extrabold text-slate-900">{selectedInvoice.invoiceNumber}</span>
                </p>
                <p className="text-right whitespace-nowrap text-[11px] text-slate-700">
                  <span className="font-bold text-slate-500">Dated:</span>{" "}
                  <span className="font-bold text-slate-900">{dateLabel(selectedInvoice.invoiceDate)}</span>
                  {selectedInvoice.dueDate && (
                    <>{` | `}<span className="font-bold text-slate-500">Due Date:</span>{" "}<span className="font-bold text-slate-900">{dateLabel(selectedInvoice.dueDate)}</span></>
                  )}
                </p>
              </div>
            )}
            {selectedInvoiceTemplate.layout === "classic" && (
              <div data-document-page-one-only className="col-span-full grid grid-cols-2 items-center border-t-2 border-b-2 py-1" style={{ borderColor: selectedInvoiceTemplate.accent }}>
                <p className="text-left text-[11px] text-slate-700">
                  <span className="font-bold text-slate-500">Invoice No.:</span>{" "}
                  <span className="font-extrabold text-slate-900">{selectedInvoice.invoiceNumber}</span>
                </p>
                <p className="text-right whitespace-nowrap text-[11px] text-slate-700">
                  <span className="font-bold text-slate-500">Dated:</span>{" "}
                  <span className="font-bold text-slate-900">{dateLabel(selectedInvoice.invoiceDate)}</span>
                  {selectedInvoice.dueDate && (
                    <>{` | `}<span className="font-bold text-slate-500">Due Date:</span>{" "}<span className="font-bold text-slate-900">{dateLabel(selectedInvoice.dueDate)}</span></>
                  )}
                </p>
              </div>
            )}
            {!selectedInvoiceLetterheadMode && !isSelectedInvoiceStandardTemplate && <div><p className="text-xs font-semibold uppercase text-slate-400">Issued by</p><div className="mt-1 flex items-start gap-3">{resolvedLogoUrl && <Image src={resolvedLogoUrl} alt={selectedInvoiceCompanyDetails?.companyName || "Company Logo"} width={220} height={96} unoptimized loading="eager" decoding="sync" className="h-12 w-auto max-w-[110px] shrink-0 object-contain" />}<strong>{selectedInvoiceCompanyDetails?.companyName}</strong></div>{selectedInvoiceCompanyDetails?.legalName && <p className="mt-1 text-sm text-slate-600">{selectedInvoiceCompanyDetails.legalName}</p>}{selectedInvoiceCompanyDetails?.taglineBusinessType && <p className="mt-1 text-sm text-slate-600">{selectedInvoiceCompanyDetails.taglineBusinessType}</p>}<p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{[selectedInvoiceCompanyDetails?.officeAddress, selectedInvoiceCompanyDetails?.city, selectedInvoiceCompanyDetails?.state, selectedInvoiceCompanyDetails?.pincode].filter(Boolean).join(", ")}</p><p className="mt-1 text-xs text-slate-500">{[selectedInvoiceCompanyDetails?.mobile, selectedInvoiceCompanyDetails?.alternateMobile, selectedInvoiceCompanyDetails?.email, selectedInvoiceCompanyDetails?.website, selectedInvoiceCompanyDetails?.gstin ? `GSTIN ${selectedInvoiceCompanyDetails.gstin}` : "", selectedInvoiceCompanyDetails?.pan ? `PAN ${selectedInvoiceCompanyDetails.pan}` : ""].filter(Boolean).join(" · ")}</p></div>}
            <PartyPreview title="Bill To" party={selectedInvoice.billTo} cleanGstin={isSelectedInvoiceStandardTemplate} fontFamily={normalizeDocumentFontSettings(selectedInvoice.fontSettings).billTo} />
            <PartyPreview title={customShipToHeading} party={selectedInvoice.shipTo} cleanGstin={isSelectedInvoiceStandardTemplate} fontFamily={normalizeDocumentFontSettings(selectedInvoice.fontSettings).shipTo} />
            </div>
          </>}
          <DocumentDescriptionBlock
            data-document-page-one-only
            description={selectedInvoice.description}
            leftPaddingMm={isSelectedInvoiceTallyGST ? undefined : selectedInvoiceHorizontalMarginMm}
            rightPaddingMm={isSelectedInvoiceTallyGST ? undefined : selectedInvoiceRightMarginMm}
          />
          <DocumentItemPreviewTable columns={selectedInvoiceLayout.columns} items={selectedInvoice.items.map((item) => ({
            ...item,
            hsn: item.hsn || products.find((product) => product.id === item.productId)?.hsn || "",
            productDescription: renderProductDescriptionHtml(itemDescriptionForDocument(
              item.productDescription,
              products.find((product) => product.id === item.productId)?.description,
              item.productDescriptionEdited
            )),
          }))} currency={currency} surface="pdf" templateId={availableTemplateId(selectedInvoice.templateId)} taxMode={selectedInvoice.taxMode} layoutVariant={isSelectedInvoiceTallyGST ? "tally-gst-standard" : "standard"} leftPaddingMm={isSelectedInvoiceTallyGST ? undefined : selectedInvoiceHorizontalMarginMm} rightPaddingMm={isSelectedInvoiceTallyGST ? undefined : selectedInvoiceRightMarginMm} />
          {isSelectedInvoiceTallyGST && (
            <TallyGSTStandardSummary
              items={selectedInvoice.items.map((item) => ({
                ...item,
                hsn: item.hsn || products.find((product) => product.id === item.productId)?.hsn || "",
                productDescription: itemDescriptionForDocument(
                  item.productDescription,
                  products.find((product) => product.id === item.productId)?.description,
                  item.productDescriptionEdited
                ),
              }))}
              currency={currency}
              taxMode={selectedInvoice.taxMode}
              subtotal={selectedInvoice.subtotal}
              discountAmount={selectedInvoice.discountAmount}
              cgst={selectedInvoice.cgst}
              sgst={selectedInvoice.sgst}
              igst={selectedInvoice.igst}
              roundOff={selectedInvoice.roundOff ?? 0}
              grandTotal={selectedInvoice.grandTotal}
              paymentReceived={selectedInvoice.paymentReceived}
              balanceDue={selectedInvoice.balanceDue}
              showGstInPrint={selectedInvoice.showGstInPrint !== false}
            />
          )}
          {isSelectedInvoiceTallyGST && selectedInvoice.showGstInPrint !== false && selectedInvoice.taxMode !== "without-gst" && (
            <TallyGSTStandardTaxSummary
              data-document-repeated-summary
              items={selectedInvoice.items.map((item) => ({
                ...item,
                hsn: item.hsn || products.find((product) => product.id === item.productId)?.hsn || "",
                productDescription: itemDescriptionForDocument(
                  item.productDescription,
                  products.find((product) => product.id === item.productId)?.description,
                  item.productDescriptionEdited
                ),
              }))}
              currency={currency}
              taxMode={selectedInvoice.taxMode}
              taxableAmount={selectedInvoice.taxableAmount}
              cgst={selectedInvoice.cgst}
              sgst={selectedInvoice.sgst}
              igst={selectedInvoice.igst}
              grandTotal={selectedInvoice.grandTotal}
            />
          )}
          {isSelectedInvoiceTallyGST && <TallyGSTStandardFooter data-document-repeated-footer company={selectedInvoiceCompanyDetails} terms={selectedInvoice.terms} termsFontSize={normalizeDocumentTermsFontSize(selectedInvoice.termsFontSize)} notes={selectedInvoice.notes} />}
          {!isSelectedInvoiceTallyGST && <div className="box-border grid w-full max-w-full grid-cols-[minmax(0,1fr)_320px] gap-4 pb-2" style={{ paddingLeft: `var(--doc-left-padding-mm, ${selectedInvoiceHorizontalMarginMm}mm)`, paddingRight: `var(--doc-right-padding-mm, ${selectedInvoiceRightMarginMm}mm)` }}>
            <div className="space-y-3 text-sm">
              {selectedInvoice.notes && <p className="whitespace-pre-line"><strong>Notes:</strong> {selectedInvoice.notes}</p>}
              {selectedInvoice.terms && <section>
                <div className="mb-1 font-bold text-slate-900">Terms &amp; Conditions:</div>
                <div
                  className="whitespace-pre-line text-slate-800 [&_ol]:list-decimal [&_ol]:pl-4 [&_ul]:list-disc [&_ul]:pl-4"
                  style={{ fontSize: `${normalizeDocumentTermsFontSize(selectedInvoice.termsFontSize)}pt`, lineHeight: 1.35 }}
                  dangerouslySetInnerHTML={{ __html: renderProductDescriptionHtml(selectedInvoice.terms) }}
                />
              </section>}
              {!selectedInvoiceLetterheadMode && selectedInvoiceBankDetails && selectedInvoiceTemplate.layout !== "royal-bank-ledger" && <div><p className="font-semibold">Bank Details</p><p>{selectedInvoiceBankDetails}</p></div>}
              {selectedInvoiceCompanyDetails?.termsAndConditions?.trim()
                && selectedInvoiceCompanyDetails.termsAndConditions.trim() !== selectedInvoice.terms?.trim()
                && <section>
                  <div className="mb-1 font-bold text-slate-900">Company Terms &amp; Conditions:</div>
                  <div
                    className="whitespace-pre-line text-slate-800 [&_ol]:list-decimal [&_ol]:pl-4 [&_ul]:list-disc [&_ul]:pl-4"
                    style={{ fontSize: "8.5pt", lineHeight: 1.35 }}
                    dangerouslySetInnerHTML={{ __html: renderProductDescriptionHtml(selectedInvoiceCompanyDetails.termsAndConditions) }}
                  />
                </section>}
            </div>
            <div className="break-inside-avoid print:break-inside-avoid">
              {selectedInvoice.showGstInPrint !== false && <div className={`flex w-full max-w-full box-border flex-col ${
                selectedInvoiceTemplate.layout === "tally-classic" ? "rounded-none border-t border-slate-200 bg-white text-xs" :
                selectedInvoiceTemplate.layout === "executive-striped" ? "rounded-xl border border-slate-200 bg-white shadow-sm" :
                selectedInvoiceTemplate.layout === "royal-bank-ledger" ? "rounded-none border border-slate-500 bg-white" :
                selectedInvoiceTemplate.layout === "clean-modern-boxed" ? "rounded-xl border border-slate-200 bg-white shadow-sm" :
                selectedInvoiceTemplate.layout === "premium-dark" ? "rounded-none bg-slate-900" :
                selectedInvoiceTemplate.layout === "elegant-gold" ? "rounded-none border border-amber-600 bg-amber-50/50 font-serif" :
                selectedInvoiceTemplate.layout === "simple-gst" ? "rounded-none border-2 border-slate-300 bg-white" :
                selectedInvoiceTemplate.layout === "modern" ? "rounded-none bg-white" :
                selectedInvoiceTemplate.layout === "bold-header" ? "rounded-none border-2 bg-slate-50" :
                selectedInvoiceTemplate.layout === "indian-business" ? "rounded-sm border-t-2 bg-orange-50/50" :
                "rounded-lg bg-slate-50"
              }`} style={{ borderColor: selectedInvoiceTemplate.accent, gap: 6, padding: 8 }}>
                <div data-document-table-header className="-mx-2 -mt-2 mb-1 px-2.5 py-2 text-[10.5px] font-bold uppercase tracking-wide" style={{ backgroundColor: "var(--doc-table-header-bg, #e2e8f0)", color: "var(--doc-table-header-text, #0f172a)", fontSize: "calc(8.5pt * var(--doc-scale, 1))", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>Totals</div>
                {renderSummary("Subtotal", selectedInvoice.subtotal, false, selectedInvoiceTemplate.layout, true)}
                {selectedInvoice.discountAmount > 0 && renderSummary("Discount", -selectedInvoice.discountAmount, false, selectedInvoiceTemplate.layout, true)}
                {selectedInvoice.taxMode !== "without-gst" && (selectedInvoice.taxMode === "local" ? <>{renderSummary("CGST", selectedInvoice.cgst, false, selectedInvoiceTemplate.layout, true)}{renderSummary("SGST", selectedInvoice.sgst, false, selectedInvoiceTemplate.layout, true)}</> : renderSummary("IGST", selectedInvoice.igst, false, selectedInvoiceTemplate.layout, true))}
                {Math.abs(selectedInvoice.roundOff ?? 0) > 0 && renderSummary("Round Off", selectedInvoice.roundOff ?? 0, false, selectedInvoiceTemplate.layout, true, true)}
                {renderSummary("Grand Total", selectedInvoice.grandTotal, true, selectedInvoiceTemplate.layout, true)}
                {renderSummary("Payment Received", selectedInvoice.paymentReceived, false, selectedInvoiceTemplate.layout, true)}
                {renderSummary("Balance Due", selectedInvoice.balanceDue, true, selectedInvoiceTemplate.layout, true)}
              </div>}
              {selectedInvoiceLetterheadMode
                ? selectedInvoiceLetterheadSettings.showSealOnLetterhead && (
                  <div
                    data-document-company-seal
                    className={`mt-3 flex w-full ${selectedInvoiceLetterheadSettings.letterheadSealPosition === "bottom-left" ? "justify-start text-left" : "justify-end text-right"}`}
                  >
                    <div className={`flex flex-col ${selectedInvoiceLetterheadSettings.letterheadSealPosition === "bottom-left" ? "items-start" : "items-end"}`}>
                      {resolvedSealUrl
                        ? <Image src={resolvedSealUrl} alt="Company seal and signature" width={320} height={160} unoptimized loading="eager" decoding="sync" className="h-16 w-auto object-contain" />
                        : <div aria-hidden="true" className="flex h-16 w-40 items-center justify-center rounded-sm border border-dashed border-slate-400 text-[8px] uppercase tracking-wide text-slate-500">Authorized Signatory</div>}
                      <p className="mt-0.5 text-[9.5px] font-semibold text-slate-800">For {selectedInvoiceCompany?.companyName || selectedInvoiceCompanyDetails?.companyName || "Indian Art"}</p>
                    </div>
                  </div>
                )
                : resolvedSealUrl && (
                  <div data-document-company-seal className="mt-2 flex min-h-20 justify-end">
                    <Image src={resolvedSealUrl} alt="" width={320} height={160} unoptimized loading="eager" decoding="sync" className="h-16 w-40 object-contain" />
                  </div>
                )}
              {selectedInvoiceTemplate.layout === "royal-bank-ledger" && <div className="mt-3 break-inside-avoid border border-slate-500 px-3 py-2 text-[9px] text-slate-700"><h3 className="font-bold uppercase tracking-wide">Bank Details &amp; Authorized Signatory</h3>{selectedInvoiceBankDetails && <p className="mt-1 whitespace-pre-line">{selectedInvoiceBankDetails}</p>}<div className="mt-5 border-t border-slate-400 pt-1 text-right font-semibold">For {selectedInvoiceCompanyDetails?.companyName || "Indian Art"}<br />Authorized Signatory</div></div>}
            </div>
          </div>}
          </DocumentPreviewPaper>
          <div data-print-exclude className="px-5 pb-5 sm:px-7">
            <LetterheadCalibrationPanel
              key={`${selectedInvoiceCompany?.id ?? "no-company"}:${selectedInvoice.id}`}
              company={selectedInvoiceCompany}
              documentHeaderBgColor={selectedInvoiceLetterheadSettings.tableHeaderBgColor}
              documentHeaderTextColor={selectedInvoiceLetterheadSettings.tableHeaderTextColor}
              documentTextColor={selectedInvoiceLetterheadSettings.documentTextColor}
              partyNameColor={selectedInvoiceLetterheadSettings.partyNameColor}
              activeLetterheadUrl={selectedInvoiceLetterheadSettings.letterheadImage}
              showSealOnLetterhead={selectedInvoiceLetterheadSettings.showSealOnLetterhead === true}
              letterheadSealPosition={selectedInvoiceLetterheadSettings.letterheadSealPosition ?? "bottom-right"}
              customLetterheadActive={selectedInvoiceLetterheadMode}
              pageCount={selectedInvoiceMeasuredPageCount}
              pageCountScalePercent={selectedInvoicePreviewPagination?.contentScalePercent ?? null}
              pageCountDensityPercent={selectedInvoicePreviewPagination?.contentDensityPercent ?? null}
              pageCountMeasurementVersion={selectedInvoicePreviewPagination?.measurementVersion ?? 0}
              onFittingChange={setFittingInvoiceToOnePage}
              isDraggingCalibrationRef={isDraggingInvoiceCalibrationRef}
              onLetterheadImageChange={(image) => {
                if (selectedInvoiceLetterheadMode) invoiceCalibrationApiRef.current?.updateLetterheadImage(image);
              }}
              onLivePreviewChange={(settings) => invoiceCalibrationApiRef.current?.updateSettings(selectedInvoiceLetterheadMode ? settings : {
                ...settings,
                letterheadImage: "",
                letterheadTopMarginMm: 0,
                letterheadBottomMarginMm: 0,
              })}
              onRequestPaginationMeasurement={() => invoiceCalibrationApiRef.current?.requestMeasurement()}
              saveRequestRef={invoiceCalibrationSaveRef}
              onChange={(settings) => setLiveInvoiceCalibration({
                documentNumber: selectedInvoice.invoiceNumber,
                settings,
              })}
              onSaved={(updatedCompany) => {
                companyAssetCache.current.set(updatedCompany.id, updatedCompany);
                setCompanies((current) => current.map((company) => company.id === updatedCompany.id ? updatedCompany : company));
              }}
            />
          </div>
          <footer data-print-exclude className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 px-5 py-4 sm:px-7">
            {previewSettingsError && <p role="alert" className="mr-auto w-full rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{previewSettingsError}</p>}
            {previewSettingsNotice && <p role="status" className="mr-auto text-xs font-semibold text-emerald-700">{previewSettingsNotice}</p>}
            <div className="mr-auto flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={selectedInvoice.showGstInPrint !== false} disabled={savingGstVisibility} onChange={(event) => void updateInvoiceGstVisibility(event.target.checked)} className="h-4 w-4 accent-amber-500" />Show Subtotal, GST &amp; Grand Total in Print / PDF</label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={selectedInvoice.repeatPartyOnAllPages === true} disabled={savingPartyRepeatSetting} onChange={(event) => void updateInvoicePartyRepeatSetting(event.target.checked)} className="h-4 w-4 accent-amber-500" /><span>Bill/Ship To: {selectedInvoice.repeatPartyOnAllPages === true ? "All Pages" : "1st Page Only"}</span></label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={selectedInvoice.showPageNumbers !== false} disabled={!previewingDraft && savingPageNumberSetting} onChange={(event) => void updateInvoicePageNumberSetting(event.target.checked)} className="h-4 w-4 accent-amber-500" /><span>Page Numbers</span></label>
              {selectedInvoiceLetterheadMode && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={selectedInvoiceLetterheadSettings.showSealOnLetterhead === true}
                      onChange={(event) => updateInvoiceSealSettings({ showSealOnLetterhead: event.target.checked })}
                      className="h-4 w-4 accent-amber-500"
                    />
                    Company Seal in Print / PDF
                    <span className="text-slate-500">{selectedInvoiceLetterheadSettings.showSealOnLetterhead ? "Yes" : "No"}</span>
                  </label>
                  {selectedInvoiceLetterheadSettings.showSealOnLetterhead && (
                    <div role="group" aria-label="Company seal position" className="flex gap-1">
                      {(["bottom-left", "bottom-right"] as const).map((position) => (
                        <button
                          key={position}
                          type="button"
                          aria-pressed={selectedInvoiceLetterheadSettings.letterheadSealPosition === position}
                          onClick={() => updateInvoiceSealSettings({ letterheadSealPosition: position })}
                          className={`rounded-md border px-2 py-1 text-[10px] font-semibold ${selectedInvoiceLetterheadSettings.letterheadSealPosition === position ? "border-amber-500 bg-amber-50 text-slate-900" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                        >
                          {position === "bottom-left" ? "Bottom Left" : "Bottom Right"}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            {!previewingDraft && (
              <DocumentFontControls
                value={normalizeDocumentFontSettings(selectedInvoice.fontSettings)}
                onChange={(next) => void updateInvoiceDocumentFonts(next)}
              />
            )}
            <label className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={selectedInvoice.enableRoundOff !== false} onChange={(event) => toggleInvoiceRoundOff(event.target.checked)} className="h-4 w-4 rounded border-slate-300 accent-amber-500" />Round Off</label><button type="button" onClick={() => void downloadInvoiceDocument(selectedInvoice)} className="rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-300">Save as PDF</button><button type="button" onClick={() => void printInvoiceDocument(selectedInvoice)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold">Print</button>{!previewingDraft && <button type="button" onClick={() => void updateInvoicePreviewSettings()} disabled={savingPreviewSettings} className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-60">{savingPreviewSettings ? "Updating..." : "Update Invoice"}</button>}{previewingDraft ? <button type="button" onClick={() => { setSelectedInvoice(null); setPreviewingDraft(false); setLiveInvoiceCalibration(null); }} className="rounded-lg border border-blue-200 px-4 py-2.5 text-sm font-semibold text-blue-700">Return to Editor</button> : <><button type="button" onClick={() => duplicateInvoice(selectedInvoice)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold">Duplicate</button><button type="button" onClick={() => openEditInvoice(selectedInvoice)} className="rounded-lg border border-blue-200 px-4 py-2.5 text-sm font-semibold text-blue-700">Edit Invoice</button></>}<button type="button" onClick={() => { setSelectedInvoice(null); setPreviewingDraft(false); setLiveInvoiceCalibration(null); }} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold">Close</button>
          </footer>
        </article>
      </div>}
    </main>
  );
}

function PartyPreview({
  title,
  party,
  cleanGstin = false,
  fontFamily,
}: {
  title: string;
  party: PartyDetails | ShipToDetails;
  cleanGstin?: boolean;
  fontFamily?: string;
}) {
  const gstin = cleanGstin ? stripRepeatedGstinPrefix(party.gstin) : party.gstin;
  const companyName = party.companyName?.trim();
  const partyName = party.name?.trim();
  const showCompanyName = Boolean(companyName
    && companyName.toLocaleLowerCase() !== partyName.toLocaleLowerCase());
  return <div style={{ fontFamily }}><p className={`text-xs font-semibold text-slate-400 ${title === "Bill To" ? "uppercase" : ""}`}>{title}</p><p data-document-party-name className="mt-1 font-semibold">{partyName || companyName || "-"}</p>{showCompanyName && <p className="text-sm text-slate-600">{companyName}</p>}<p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{[party.contactPerson, party.mobile, "email" in party ? party.email : "", party.address, party.city, party.state, party.pincode].filter(Boolean).join(" · ")}</p>{gstin && <p className="mt-1 text-xs text-slate-500">GSTIN {gstin}</p>}</div>;
}
