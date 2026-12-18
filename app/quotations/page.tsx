"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import WorkflowNavigation from "@/components/workflow-navigation";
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
import {
  calculateDocumentRoundOff,
  customLetterheadDocumentSettings,
  defaultCompanyDocumentSettings,
  defaultDocumentLetterheadSettings,
  defaultDocumentFontSettings,
  normalizeDocumentFontSettings,
  snapshotCompany,
  type CompanyProfile,
  type CompanySnapshot,
  type DocumentLetterheadSettings,
  type DocumentPartyRepeatSettings,
  type DocumentRoundOffFields,
  type DocumentShipToLabelFields,
  type DocumentFontFields,
  type DocumentFontSettings,
  type QuoteTemplateRecord,
  type QuotationAnnexureFields,
  type QuotationAnnexurePhoto,
  type QuotationSettings,
  type QuotationTemplateFields,
  validateDocumentLetterheadSettings,
} from "@/lib/company-types";
import { AllItemsFontControls, DocumentColumnSettingsButton, DocumentFontControls, DocumentItemPreviewTable, DocumentItemTable, useDocumentColumnSettings } from "@/components/document-column-settings";
import { activeDocumentColumnLayout } from "@/lib/document-columns";
import { cachedReferenceFetch, invalidateReferenceFetch } from "@/lib/reference-fetch-cache";
import { nextDocumentNumber } from "@/lib/document-numbering";
import { allocateDiscountAmounts, grossItemAmount, roundItemAmount } from "@/lib/item-calculations";
import { compressAnnexurePhotos } from "@/lib/annexure-photos";
import { buildClientFilterOptions, clientFilterKey } from "@/lib/client-filter-options";
import { buildCompanyFilterOptions, matchesCompanyFilter, normalizeCompanyName } from "@/lib/company-filter";
import { calculateSquareFeetFromSize, formatItemSizeValue, itemSizeValues, type ItemSizeField } from "@/lib/item-size";
import { documentUnitOptions } from "@/lib/document-units";
import { itemDescriptionForDocument, normalizeDocumentTermsFontSize, normalizeProductDescriptionFontSizes, renderProductDescriptionHtml } from "@/lib/product-description";
import { getQuotationTemplate, isQuotationTemplateId, quotationTemplates, type QuotationTemplateId } from "@/lib/quotation-templates";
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

type TaxMode = "local" | "interstate" | "without-gst";
type QuotationStatus = "Draft" | "Sent" | "Accepted" | "Rejected" | "Converted";
type PaymentStatus = "Unpaid" | "Paid";
type QuoteTemplateCategory = "LED Screen" | "Signage Board" | "AMC" | "General";
const quoteTemplateCategories: QuoteTemplateCategory[] = ["LED Screen", "Signage Board", "AMC", "General"];
type QuotationPdfBatch = {
  id: string;
  quotationIds: number[];
  index: number;
  printWindow: Window;
  stage: "loading" | "printing";
};

function quoteTemplatePdfFilename(templateName: string) {
  const safeName = templateName
    .trim()
    .replace(/[<>:"\/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .slice(0, 100);
  return `${safeName || "Quotation-Template"}.pdf`;
}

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
  createdAt?: string;
  updatedAt?: string;
  itemCount?: number;
  quotationNumber: string;
  quoteNumber?: string;
  itemSearchText?: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
  company?: Partial<CompanyProfile> & { name?: string };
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
  shipToLabel?: string;
  items: QuotationItem[];
  discountPercent: number;
  showGstInPrint?: boolean;
  enableRoundOff?: boolean;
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

type QuotationForm = Omit<Quotation,
  | "id"
  | "quotationNumber"
  | "companyId"
  | "companySnapshot"
  | "templateId"
  | "clientId"
  | "subtotal"
  | "discountAmount"
  | "taxableAmount"
  | "cgst"
  | "sgst"
  | "igst"
  | "grandTotal"
  | "discountPercent"
  | "termsFontSize"
> & {
  quotationNumber: string;
  clientId: string;
  companyId: string;
  companySnapshot: CompanySnapshot | null;
  templateId: QuotationTemplateId;
  letterheadSettings: DocumentLetterheadSettings;
  discountPercent: string;
  termsFontSize: number;
  repeatPartyOnAllPages: boolean;
  showPageNumbers: boolean;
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
};

const statusOptions: QuotationStatus[] = ["Draft", "Sent", "Accepted", "Rejected"];
const inputClassName = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";
const emptyShipTo: ShipToDetails = {
  name: "",
  companyName: "",
  contactPerson: "",
  mobile: "",
  email: "",
  address: "",
  city: "",
  state: "",
  pincode: "",
  gstin: "",
};

function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function nextQuotationNumber(quotations: Quotation[], company: CompanyProfile, date: string) {
  const parsedDate = new Date(`${date}T00:00:00`);
  const year = parsedDate.getMonth() >= 3 ? parsedDate.getFullYear() : parsedDate.getFullYear() - 1;
  const prefix = company.quotationPrefix || company.code;
  const savedNumbers = quotations
    .filter((quotation) => quotation.companyId === company.id)
    .map((quotation) => quotation.quotationNumber);
  return nextDocumentNumber(savedNumbers, prefix, year);
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatCurrency(value: number) {
  const amount = Number(value || 0);
  const sign = amount < 0 ? "-₹" : "₹";
  return `${sign}${Math.abs(amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatRoundOff(value: number) {
  const amount = Number(value || 0);
  const absoluteAmount = Math.abs(amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return amount > 0 ? `+ ₹${absoluteAmount}` : amount < 0 ? `- ₹${absoluteAmount}` : `₹${absoluteAmount}`;
}

function formatDate(value: string) {
  if (!value) return "-";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function createEmptyItem(id = 1): QuotationItem {
  return {
    id,
    productId: null,
    productName: "",
    headingFontSize: 9.5,
    descriptionFontSize: 8.5,
    hsn: "",
    size: "",
    width: "",
    height: "",
    sizeUnit: "Ft",
    pieces: 1,
    unit: "",
    quantity: 1,
    rate: 0,
    gstRate: 0,
    amount: 0,
  };
}

function createEmptyForm(): QuotationForm {
  return {
    quotationNumber: "",
    companyId: "",
    companySnapshot: null,
    templateId: "classic",
    letterheadSettings: defaultDocumentLetterheadSettings(),
    quotationDate: "",
    validUntil: "",
    clientId: "",
    clientName: "",
    companyName: "",
    contactPerson: "",
    mobile: "",
    email: "",
    billingAddress: "",
    city: "",
    state: "",
    pincode: "",
    gstin: "",
    shipToSameAsBillTo: true,
    shipTo: { ...emptyShipTo },
    shipToLabel: "Ship To",
    items: [createEmptyItem()],
    discountPercent: "0",
    showGstInPrint: true,
    enableRoundOff: true,
    repeatPartyOnAllPages: false,
    showPageNumbers: true,
    taxMode: "local",
    description: "",
    notes: "",
    terms: "",
    termsFontSize: 8.5,
    status: "Draft",
    convertedInvoiceId: null,
    convertedInvoiceNumber: "",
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

function calculateTotals(items: QuotationItem[], discountValue: string, taxMode: TaxMode, enableRoundOff = true): Totals {
  const grossAmounts = items.map((item) => grossItemAmount(Number(item.quantity || 0), Number(item.rate || 0)));
  const subtotal = roundMoney(grossAmounts.reduce((sum, amount) => sum + amount, 0));
  const discountPercent = Math.min(100, Math.max(0, Number(discountValue) || 0));
  const discountAmounts = allocateDiscountAmounts(grossAmounts, discountPercent);
  const discountAmount = roundMoney(discountAmounts.reduce((sum, amount) => sum + amount, 0));
  const taxableAmount = roundMoney(subtotal - discountAmount);
  const totalTax = taxMode === "without-gst" ? 0 : roundMoney(items.reduce((sum, item, index) =>
    sum + roundMoney((grossAmounts[index] - discountAmounts[index]) * Number(item.gstRate || 0) / 100), 0));
  const cgst = taxMode === "local" ? roundMoney(totalTax / 2) : 0;
  const sgst = taxMode === "local" ? roundMoney(totalTax - cgst) : 0;
  const igst = taxMode === "interstate" ? totalTax : 0;
  const unroundedGrandTotal = roundMoney(taxableAmount + cgst + sgst + igst);
  const roundOffCalculation = calculateDocumentRoundOff(unroundedGrandTotal, enableRoundOff);
  return {
    subtotal,
    discountAmount,
    taxableAmount,
    cgst,
    sgst,
    igst,
    grandTotal: roundOffCalculation.roundedGrandTotal,
    roundOff: roundOffCalculation.roundOff,
  };
}

function quotationDiscountAmounts(items: QuotationItem[], discountPercent: number) {
  return allocateDiscountAmounts(
    items.map((item) => grossItemAmount(Number(item.quantity || 0), Number(item.rate || 0))),
    discountPercent
  );
}

function statusClass(status: QuotationStatus) {
  if (status.toLowerCase() === "converted") return "bg-indigo-100 text-indigo-800";
  if (status === "Accepted") return "bg-emerald-100 text-emerald-800";
  if (status === "Rejected") return "bg-red-100 text-red-700";
  if (status === "Sent") return "bg-blue-100 text-blue-800";
  return "bg-slate-100 text-slate-700";
}

function isConvertedOrLinked(quotation: Pick<Quotation, "status" | "convertedInvoiceId" | "convertedInvoiceNumber">) {
  return quotation.status.toLowerCase() === "converted"
    || Boolean(quotation.convertedInvoiceId || quotation.convertedInvoiceNumber);
}

export default function QuotationsPage() {
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [invoiceBranchHistory, setInvoiceBranchHistory] = useState<Array<{ clientId: number; shipTo: ShipToDetails }>>([]);
  const [branchHistoryError, setBranchHistoryError] = useState("");
  const [clients, setClients] = useState<Client[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const companyAssetsLoaded = useRef(new Set<number>());
  const companyAssetRequests = useRef(new Map<number, Promise<CompanyProfile>>());
  const [settings, setSettings] = useState<QuotationSettings>({ defaultCompanyId: 0, defaultTemplateId: "classic" });
  const [search, setSearch] = useState("");
  const [listPage, setListPage] = useState(1);
  const [dateSortOrder, setDateSortOrder] = useState<"latest" | "oldest">("latest");
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState("ALL");
  const [selectedClientFilter, setSelectedClientFilter] = useState("");
  const [workflowFilter, setWorkflowFilter] = useState<"All" | "Draft" | "Sent" | "Accepted">("All");
  const [paymentFilter, setPaymentFilter] = useState<"All" | PaymentStatus>("All");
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
  const [convertingQuotationId, setConvertingQuotationId] = useState<number | null>(null);
  const [revertingQuotationId, setRevertingQuotationId] = useState<number | null>(null);
  const [acceptingQuotationId, setAcceptingQuotationId] = useState<number | null>(null);
  const [updatingPaymentQuotationId, setUpdatingPaymentQuotationId] = useState<number | null>(null);
  const [duplicatingQuotationId, setDuplicatingQuotationId] = useState<number | null>(null);
  const [quoteTemplates, setQuoteTemplates] = useState<QuoteTemplateRecord<QuotationItem>[]>([]);
  const [showQuoteTemplates, setShowQuoteTemplates] = useState(false);
  const [quoteTemplateSearch, setQuoteTemplateSearch] = useState("");
  const [quoteTemplateCategory, setQuoteTemplateCategory] = useState<"All" | QuoteTemplateCategory>("All");
  const [quoteTemplateError, setQuoteTemplateError] = useState("");
  const [quoteTemplateNotice, setQuoteTemplateNotice] = useState("");
  const [templatePdfRequest, setTemplatePdfRequest] = useState<{
    requestId: string;
    quotationNumber: string;
    filename: string;
    printWindow: Window;
  } | null>(null);
  const templatePdfPrintStartedRef = useRef<string | null>(null);
  const [quotationToTemplate, setQuotationToTemplate] = useState<Quotation | null>(null);
  const [templateNameDraft, setTemplateNameDraft] = useState("");
  const [templateCategoryDraft, setTemplateCategoryDraft] = useState<QuoteTemplateCategory>("General");
  const [loadingTemplateSourceId, setLoadingTemplateSourceId] = useState<number | null>(null);
  const [savingQuoteTemplate, setSavingQuoteTemplate] = useState(false);
  const [annexureUploadBusy, setAnnexureUploadBusy] = useState(false);
  const [annexureUploadError, setAnnexureUploadError] = useState("");
  const [isAnnexureOpen, setIsAnnexureOpen] = useState(false);
  const annexureFileInputRef = useRef<HTMLInputElement | null>(null);
  const [editingRemarkId, setEditingRemarkId] = useState<number | null>(null);
  const [remarkDraft, setRemarkDraft] = useState("");
  const [savingRemarkId, setSavingRemarkId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [selectedQuotation, setSelectedQuotation] = useState<Quotation | null>(null);
  const [selectedQuotationIds, setSelectedQuotationIds] = useState<number[]>([]);
  const [quotationPdfBatch, setQuotationPdfBatch] = useState<QuotationPdfBatch | null>(null);
  const [quotationPdfBatchStatus, setQuotationPdfBatchStatus] = useState("");
  const quotationPdfBatchStepRef = useRef("");
  const quotationPdfBatchPrintRef = useRef("");
  const [liveQuotationCalibration, setLiveQuotationCalibration] = useState<{
    documentNumber: string;
    settings: DocumentLetterheadSettings;
  } | null>(null);
  const [quotationPreviewPagination, setQuotationPreviewPagination] = useState<{
    documentId: number;
    pageCount: number;
    contentScalePercent: number;
    contentDensityPercent: number;
    measurementVersion: number;
  } | null>(null);
  const quotationCalibrationApiRef = useRef<DocumentPreviewCalibrationApi | null>(null);
  const quotationCalibrationSaveRef = useRef<(() => Promise<DocumentLetterheadSettings | null>) | null>(null);
  const [savingPreviewSettings, setSavingPreviewSettings] = useState(false);
  const [previewSettingsNotice, setPreviewSettingsNotice] = useState("");
  const [previewSettingsError, setPreviewSettingsError] = useState("");

  useEffect(() => {
    if (!quoteTemplateNotice) return;
    const timeout = window.setTimeout(() => setQuoteTemplateNotice(""), 5000);
    return () => window.clearTimeout(timeout);
  }, [quoteTemplateNotice]);
  const isDraggingQuotationCalibrationRef = useRef(false);
  const [fittingQuotationToOnePage, setFittingQuotationToOnePage] = useState(false);
  const [showCompanyWizard, setShowCompanyWizard] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [wizardCompanyId, setWizardCompanyId] = useState("");
  const [wizardTemplateId, setWizardTemplateId] = useState<QuotationTemplateId>("classic");
  const [wizardLetterheadSettings, setWizardLetterheadSettings] = useState<DocumentLetterheadSettings>(defaultDocumentLetterheadSettings);
  const [wizardReturnToForm, setWizardReturnToForm] = useState(false);
  const [form, setForm] = useState<QuotationForm>(createEmptyForm);
  const [shipToSuggestionQuery, setShipToSuggestionQuery] = useState("");
  const columnSettings = useDocumentColumnSettings(Number(form.companyId) || 0, "quotation");
  const selectedColumnSettings = useDocumentColumnSettings(selectedQuotation?.companyId ?? (Number(form.companyId) || 0), "quotation");

  useEffect(() => {
    setQuotationPreviewPagination(null);
    setFittingQuotationToOnePage(false);
  }, [selectedQuotation?.id]);

  const loadCompanyAssets = useCallback((companyId: number) => {
    const company = companies.find((entry) => entry.id === companyId);
    if (company && companyAssetsLoaded.current.has(companyId)) {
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
        companyAssetsLoaded.current.add(companyId);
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
        companyAssetsLoaded.current.add(companyId);
        setCompanies((current) => current.some((entry) => entry.id === companyId)
          ? current.map((entry) => entry.id === companyId ? fallback : entry)
          : [...current, fallback]);
        return fallback;
      })
      .finally(() => companyAssetRequests.current.delete(companyId));
    companyAssetRequests.current.set(companyId, request);
    return request;
  }, [companies]);

  const loadQuotationDetails = useCallback(async (quotationId: number) => {
    const response = await fetch(`/api/quotations?id=${quotationId}`, { cache: "no-cache" });
    const data: unknown = await response.json();
    if (!response.ok) {
      const reason = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : "Quotation details could not be loaded.";
      throw new Error(reason);
    }
    if (typeof data !== "object" || data === null || !("id" in data) || data.id !== quotationId
      || !("companyId" in data) || typeof data.companyId !== "number"
      || !("items" in data) || !Array.isArray(data.items)) {
      throw new Error("Quotation details returned an invalid response.");
    }
    return data as Quotation;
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

  const updateQuotationPageNumberSetting = async (showPageNumbers: boolean) => {
    if (!selectedQuotation || selectedQuotation.id < 0 || savingPageNumberSetting) return;
    const previous = selectedQuotation;
    setSelectedQuotation({ ...previous, showPageNumbers });
    setQuotations((current) => current.map((quotation) => quotation.id === previous.id
      ? { ...quotation, showPageNumbers }
      : quotation));
    try {
      setSavingPageNumberSetting(true);
      const response = await fetch("/api/quotations", {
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
      setSelectedQuotation(data as Quotation);
      setQuotations((current) => current.map((quotation) => quotation.id === previous.id
        ? { ...quotation, showPageNumbers }
        : quotation));
    } catch (preferenceError) {
      console.error(preferenceError);
      setSelectedQuotation(previous);
      setQuotations((current) => current.map((quotation) => quotation.id === previous.id
        ? { ...quotation, showPageNumbers: previous.showPageNumbers }
        : quotation));
      setError(preferenceError instanceof Error ? preferenceError.message : "Page number preference could not be saved.");
    } finally {
      setSavingPageNumberSetting(false);
    }
  };

  useEffect(() => {
    let active = true;
    const requestedQuotationId = typeof window === "undefined"
      ? 0
      : Number(new URLSearchParams(window.location.search).get("quotationId")) || 0;
    void fetch("/api/invoices?compact=1", { cache: "no-cache" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Past invoice branches could not be loaded.");
      return Array.isArray(data) ? data as Array<{ clientId: number; shipTo: ShipToDetails }> : [];
    }).then((history) => {
      if (active) {
        setInvoiceBranchHistory(history);
        setBranchHistoryError("");
      }
    }).catch((historyError: unknown) => {
      console.error(historyError);
      if (active) setBranchHistoryError(historyError instanceof Error ? historyError.message : "Past invoice branches could not be loaded.");
    });
    Promise.all([
      cachedReferenceFetch<Quotation[]>("quotations:compact", "/api/quotations?compact=1"),
      cachedReferenceFetch<Client[]>("clients:all", "/api/clients"),
      cachedReferenceFetch<Product[]>("products:all", "/api/products"),
      cachedReferenceFetch<CompanyProfile[]>("companies:compact", "/api/companies?compact=1"),
      cachedReferenceFetch<QuotationSettings>("quotation-settings", "/api/companies/settings"),
    ]).then(async ([quotationData, clientData, productData, companyData, settingsData]) => {
      if (active) {
        setQuotations(quotationData);
        setClients(clientData);
        setProducts(productData);
        setCompanies(companyData);
        setSettings(settingsData);
      }
      if (requestedQuotationId) {
        const summary = quotationData.find((quotation) => quotation.id === requestedQuotationId);
        if (!summary) {
          if (active) setError("The linked quotation could not be found.");
          return;
        }
        try {
          const fullQuotation = await loadQuotationDetails(summary.id);
          const companyResponse = await fetch(`/api/companies?id=${fullQuotation.companyId}`, { cache: "no-store" });
          const companyData: unknown = await companyResponse.json();
          if (!companyResponse.ok
            || typeof companyData !== "object"
            || companyData === null
            || !("id" in companyData)
            || companyData.id !== fullQuotation.companyId
            || !("companyName" in companyData)
            || typeof companyData.companyName !== "string"
            || !("logo" in companyData)
            || typeof companyData.logo !== "string"
            || !("companySealSignature" in companyData)
            || typeof companyData.companySealSignature !== "string"
            || !("letterheadImage" in companyData)
            || typeof companyData.letterheadImage !== "string") {
            throw new Error("Company branding could not be loaded for the linked quotation.");
          }
          const fullCompany = companyData as CompanyProfile;
          companyAssetsLoaded.current.add(fullCompany.id);
          if (active) {
            setCompanies((current) => current.some((company) => company.id === fullCompany.id)
              ? current.map((company) => company.id === fullCompany.id ? fullCompany : company)
              : [...current, fullCompany]);
            setSelectedQuotation(fullQuotation);
          }
        } catch (detailsError) {
          if (active) setError(detailsError instanceof Error ? detailsError.message : "Quotation details could not be loaded.");
        }
      }
    }).catch((loadError: unknown) => {
      console.error(loadError);
      if (active) setError(loadError instanceof Error ? loadError.message : "Quotation data could not be loaded.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/quotations?templates=1", { cache: "no-store" })
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) {
          const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Quote templates could not be loaded.";
          throw new Error(message);
        }
        if (!Array.isArray(data)) throw new Error("Quote template data is invalid.");
        if (active) setQuoteTemplates(data as QuoteTemplateRecord<QuotationItem>[]);
      })
      .catch((loadError: unknown) => {
        if (active) setQuoteTemplateError(loadError instanceof Error ? loadError.message : "Quote templates could not be loaded.");
      });
    return () => {
      active = false;
    };
  }, []);

  const totals = useMemo(
    () => calculateTotals(form.items, form.discountPercent, form.taxMode, form.enableRoundOff),
    [form.items, form.discountPercent, form.taxMode, form.enableRoundOff]
  );
  const selectedClientForForm = clients.find((client) => String(client.id) === form.clientId);
  const shipToBranchHints = useMemo(() => uniqueShipToBranches([
    ...(selectedClientForForm?.savedBranches ?? []),
    ...quotations.filter((quotation) => quotation.clientId === Number(form.clientId)).map((quotation) => quotation.shipTo),
    ...invoiceBranchHistory.filter((invoice) => invoice.clientId === Number(form.clientId)).map((invoice) => invoice.shipTo),
  ]), [selectedClientForForm, quotations, invoiceBranchHistory, form.clientId]);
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
  const selectedQuotationDiscounts = selectedQuotation
    ? quotationDiscountAmounts(selectedQuotation.items, selectedQuotation.discountPercent)
    : [];
  const selectedQuotationDocumentItems = selectedQuotation ? selectedQuotation.items.map((item, index) => {
    const discountAmount = selectedQuotationDiscounts[index] ?? 0;
    const taxableAmount = roundItemAmount(item.amount - discountAmount);
    const taxAmount = selectedQuotation.taxMode === "without-gst"
      ? 0
      : roundItemAmount(taxableAmount * item.gstRate / 100);
    return {
      ...item,
      hsn: item.hsn || products.find((product) => product.id === item.productId)?.hsn || "",
      productDescription: renderProductDescriptionHtml(itemDescriptionForDocument(
        item.productDescription,
        products.find((product) => product.id === item.productId)?.description,
        item.productDescriptionEdited
      )),
      discountPercent: selectedQuotation.discountPercent,
      discountAmount,
      taxableAmount,
      taxAmount,
      customValues: item.customValues,
    };
  }) : [];
  const selectedQuotationLayout = activeDocumentColumnLayout(
    selectedColumnSettings.settings,
    selectedQuotation?.companyId ?? (Number(form.companyId) || 0),
    "quotation"
  );
  const selectedQuotationTemplate = getAvailableQuotationTemplate(selectedQuotation?.templateId ?? form.templateId);
  const customShipToHeading = (selectedQuotation?.shipToLabel || "").trim() || "Ship To";
  const isSelectedQuotationTallyGST = selectedQuotationTemplate.layout === "tally-gst-standard";
  const isSelectedQuotationStandardTemplate = hasStandardDocumentHeader(selectedQuotationTemplate.id);
  const isSelectedQuotationExecutiveDesign = ["executive-striped", "royal-bank-ledger", "clean-modern-boxed"].includes(selectedQuotationTemplate.id);
  const selectedQuotationCompanyName = (selectedQuotation?.company?.companyName
    || selectedQuotation?.companySnapshot?.companyName)?.trim().toLowerCase() ?? "";
  const selectedQuotationCompany = selectedQuotation
    ? companies.find((company) => String(company.id) === String(selectedQuotation.companyId))
      ?? companies.find((company) => Boolean(selectedQuotationCompanyName)
        && company.companyName?.trim().toLowerCase() === selectedQuotationCompanyName)
      ?? null
    : null;
  const selectedQuotationCompanyDetails = selectedQuotationCompany
    ? { ...(selectedQuotation?.companySnapshot ?? {}), ...(selectedQuotation?.company ?? {}), ...selectedQuotationCompany }
    : selectedQuotation
      ? { ...selectedQuotation.companySnapshot, ...selectedQuotation.company }
      : null;
  const resolvedLogoUrl = selectedQuotation?.company?.logoUrl
    || selectedQuotation?.company?.logo
    || selectedQuotationCompany?.logoUrl
    || selectedQuotationCompany?.logo
    || selectedQuotation?.companySnapshot?.logoUrl
    || selectedQuotation?.companySnapshot?.logo
    || "";
  const resolvedSealUrl = selectedQuotation?.company?.sealUrl
    || selectedQuotation?.company?.stampUrl
    || selectedQuotation?.company?.signatureUrl
    || selectedQuotation?.company?.companySealSignature
    || selectedQuotationCompany?.sealUrl
    || selectedQuotationCompany?.stampUrl
    || selectedQuotationCompany?.signatureUrl
    || selectedQuotationCompany?.companySealSignature
    || "";
  const selectedQuotationBankDetails = selectedQuotationCompanyDetails
    ? [
      selectedQuotationCompanyDetails.bankName,
      selectedQuotationCompanyDetails.accountNumber,
      selectedQuotationCompanyDetails.ifsc,
      selectedQuotationCompanyDetails.branch,
      selectedQuotationCompanyDetails.upi,
    ].filter(Boolean).join(" · ")
    : "";
  const selectedQuotationSavedLetterheadSettingsBase = selectedQuotation?.templateId === "custom-letterhead"
    ? customLetterheadDocumentSettings({
      ...(selectedQuotation.letterheadSettings ?? letterheadSettingsForCompany(selectedQuotationCompany, true)),
      ...(selectedQuotationCompany ? {
        letterheadTopMarginMm: selectedQuotationCompany.letterheadTopMarginMm,
        continuationTopMarginMm: selectedQuotationCompany.continuationTopMarginMm,
        letterheadBottomMarginMm: selectedQuotationCompany.letterheadBottomMarginMm,
        letterheadLeftPaddingMm: selectedQuotationCompany.letterheadLeftPaddingMm,
        letterheadRightPaddingMm: selectedQuotationCompany.letterheadRightPaddingMm,
        letterheadContentScalePercent: selectedQuotationCompany.letterheadContentScalePercent,
        showSealOnLetterhead: selectedQuotationCompany.showSealOnLetterhead,
        letterheadSealPosition: selectedQuotationCompany.letterheadSealPosition,
        contentScalePercent: selectedQuotationCompany.contentScalePercent ?? 100,
      } : {}),
    })
    : selectedQuotationCompany
      ? defaultDocumentLetterheadSettings({
        letterheadImage: selectedQuotationCompany.letterheadImage,
        letterheadTopMarginMm: selectedQuotationCompany.letterheadTopMarginMm,
        continuationTopMarginMm: selectedQuotationCompany.continuationTopMarginMm,
        letterheadBottomMarginMm: selectedQuotationCompany.letterheadBottomMarginMm ?? (selectedQuotationCompany.letterheadImage ? 45 : 0),
        letterheadLeftPaddingMm: selectedQuotationCompany.letterheadLeftPaddingMm,
        letterheadRightPaddingMm: selectedQuotationCompany.letterheadRightPaddingMm,
        letterheadContentScalePercent: selectedQuotationCompany.letterheadContentScalePercent,
        showSealOnLetterhead: selectedQuotationCompany.showSealOnLetterhead,
        letterheadSealPosition: selectedQuotationCompany.letterheadSealPosition,
        contentScalePercent: selectedQuotationCompany.contentScalePercent ?? 100,
        tableHeaderBgColor: selectedQuotationCompany.tableHeaderBgColor,
        tableHeaderTextColor: selectedQuotationCompany.tableHeaderTextColor,
      })
      : defaultDocumentLetterheadSettings({ ...defaultCompanyDocumentSettings(), letterheadBottomMarginMm: 0 });
  const selectedQuotationSavedLetterheadSettings = {
    ...selectedQuotationSavedLetterheadSettingsBase,
    documentTextColor: selectedQuotationCompany?.documentTextColor
      ?? selectedQuotation?.letterheadSettings?.documentTextColor
      ?? selectedQuotationSavedLetterheadSettingsBase.documentTextColor,
    partyNameColor: selectedQuotationCompany
      ? selectedQuotationCompany.partyNameColor
      : selectedQuotation?.letterheadSettings?.partyNameColor,
    tableHeaderBgColor: selectedQuotation?.tableHeaderBgColor
      ?? selectedQuotation?.letterheadSettings?.tableHeaderBgColor
      ?? selectedQuotationSavedLetterheadSettingsBase.tableHeaderBgColor,
    tableHeaderTextColor: selectedQuotation?.tableHeaderTextColor
      ?? selectedQuotation?.letterheadSettings?.tableHeaderTextColor
      ?? selectedQuotationSavedLetterheadSettingsBase.tableHeaderTextColor,
  };
  const selectedQuotationLiveCalibration = liveQuotationCalibration?.documentNumber === selectedQuotation?.quotationNumber
    ? liveQuotationCalibration?.settings ?? {}
    : {};
  const selectedQuotationLetterheadSettings = {
    ...selectedQuotationSavedLetterheadSettings,
    ...selectedQuotationLiveCalibration,
  };
  const updateQuotationSealSettings = (updates: Partial<Pick<DocumentLetterheadSettings, "showSealOnLetterhead" | "letterheadSealPosition">>) => {
    if (!selectedQuotation || selectedQuotation.id < 0) return;
    setLiveQuotationCalibration({
      documentNumber: selectedQuotation.quotationNumber,
      settings: { ...selectedQuotationLetterheadSettings, ...updates },
    });
  };
  const selectedQuotationPreviewPagination = quotationPreviewPagination?.documentId === selectedQuotation?.id
    ? quotationPreviewPagination
    : null;
  const selectedQuotationMeasuredPageCount = selectedQuotationPreviewPagination?.contentScalePercent
    === (selectedQuotationLetterheadSettings.contentScalePercent ?? 100)
    ? selectedQuotationPreviewPagination.pageCount
    : null;
  const selectedQuotationLetterheadMode = selectedQuotation?.templateId === "custom-letterhead";
  const isTemporaryTemplatePreview = selectedQuotation !== null && selectedQuotation.id < 0;
  const selectedQuotationHorizontalMarginMm = selectedQuotationLetterheadSettings.letterheadLeftPaddingMm;
  const selectedQuotationRightMarginMm = selectedQuotationLetterheadSettings.letterheadRightPaddingMm;
  const quotationForPdf = (quotation: Quotation) => {
    const company = companies.find((entry) => entry.id === quotation.companyId);
    return {
      ...quotation,
      letterheadSettings: quotation.templateId === "custom-letterhead"
        ? customLetterheadDocumentSettings({
          ...(quotation.letterheadSettings ?? letterheadSettingsForCompany(company, true)),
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

  const companyFilterOptions = useMemo(
    () => buildCompanyFilterOptions(companies, quotations),
    [companies, quotations]
  );
  const selectedCompanyOption = companyFilterOptions.find((option) => option.key === selectedCompanyFilter);
  const companyScopedQuotations = useMemo(
    () => selectedCompanyOption
      ? quotations.filter((quotation) => matchesCompanyFilter(quotation, selectedCompanyOption, companies))
      : quotations,
    [companies, quotations, selectedCompanyOption]
  );
  const clientFilterOptions = useMemo(
    () => buildClientFilterOptions(companyScopedQuotations.map((quotation) => quotation.clientName)),
    [companyScopedQuotations]
  );
  const selectedClientOption = clientFilterOptions.find((option) => option.key === selectedClientFilter);
  const filteredQuotationBase = useMemo(() => {
    const query = search.trim().toLowerCase();
    return companyScopedQuotations.filter((quotation) => {
      const matchesWorkflow = workflowFilter === "All" || quotation.status === workflowFilter;
      const matchesClient = !selectedClientFilter || clientFilterKey(quotation.clientName) === selectedClientFilter;
      const company = quotation.companySnapshot;
      const matchesQuery = !query || [
        quotation.quotationNumber,
        quotation.quoteNumber,
        quotation.companyName,
        company?.companyName,
        company?.legalName,
        company?.code,
        company?.officeAddress,
        company?.city,
        company?.state,
        company?.gstin,
        quotation.clientName,
        quotation.billingAddress,
        quotation.city,
        quotation.state,
        quotation.pincode,
        quotation.gstin,
        quotation.convertedInvoiceNumber,
        quotation.status,
        shipToSearchText(quotation.shipTo),
        quotation.itemSearchText,
        quotation.internalRemark,
      ].filter(Boolean).join(" ").toLowerCase().includes(query);
      return matchesWorkflow && matchesClient && matchesQuery;
    });
  }, [companyScopedQuotations, search, selectedClientFilter, workflowFilter]);
  const filteredQuotations = useMemo(
    () => filteredQuotationBase
      .filter((quotation) => paymentFilter === "All" || (quotation.paymentStatus ?? "Unpaid") === paymentFilter)
      .sort((a, b) => {
        const dateA = Date.parse(a.quotationDate);
        const dateB = Date.parse(b.quotationDate);
        const validDateA = Number.isFinite(dateA) ? dateA : 0;
        const validDateB = Number.isFinite(dateB) ? dateB : 0;
        const dateDifference = validDateB - validDateA;
        if (dateDifference !== 0) return dateSortOrder === "latest" ? dateDifference : -dateDifference;

        const timestampA = Date.parse(a.updatedAt ?? a.createdAt ?? "");
        const timestampB = Date.parse(b.updatedAt ?? b.createdAt ?? "");
        const validTimestampA = Number.isFinite(timestampA) ? timestampA : 0;
        const validTimestampB = Number.isFinite(timestampB) ? timestampB : 0;
        return validTimestampB - validTimestampA || b.id - a.id;
      }),
    [dateSortOrder, filteredQuotationBase, paymentFilter]
  );
  const quotationPaymentCounts = useMemo(() => ({
    All: filteredQuotationBase.length,
    Unpaid: filteredQuotationBase.filter((quotation) => (quotation.paymentStatus ?? "Unpaid") === "Unpaid").length,
    Paid: filteredQuotationBase.filter((quotation) => quotation.paymentStatus === "Paid").length,
  }), [filteredQuotationBase]);
  const filteredQuotationTotal = filteredQuotations.reduce((total, quotation) => total + quotation.grandTotal, 0);
  const quotationPageSize = 50;
  const quotationPageCount = Math.max(1, Math.ceil(filteredQuotations.length / quotationPageSize));
  const visibleQuotationPage = Math.min(listPage, quotationPageCount);
  const pagedQuotations = filteredQuotations.slice(
    (visibleQuotationPage - 1) * quotationPageSize,
    visibleQuotationPage * quotationPageSize
  );
  const allFilteredQuotationsSelected = filteredQuotations.length > 0
    && filteredQuotations.every((quotation) => selectedQuotationIds.includes(quotation.id));
  const someFilteredQuotationsSelected = filteredQuotations.some((quotation) => selectedQuotationIds.includes(quotation.id));

  const refreshQuotations = async () => {
    invalidateReferenceFetch("quotations:compact");
    const response = await fetch("/api/quotations?compact=1", { cache: "no-cache" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Quotations could not be loaded.");
    setQuotations(Array.isArray(data) ? data : []);
  };

  const saveQuotationRemark = async (quotation: Quotation) => {
    if (savingRemarkId !== null) return;
    const internalRemark = remarkDraft.trim();
    const previousRemark = quotation.internalRemark ?? "";
    setSavingRemarkId(quotation.id);
    setError("");
    setQuotations((current) => current.map((entry) => entry.id === quotation.id ? { ...entry, internalRemark } : entry));
    setSelectedQuotation((current) => current?.id === quotation.id ? { ...current, internalRemark } : current);
    try {
      const response = await fetch("/api/quotations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: quotation.id, internalRemark }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Internal remark could not be saved.";
        throw new Error(message);
      }
      setEditingRemarkId((current) => current === quotation.id ? null : current);
      setRemarkDraft("");
    } catch (saveError) {
      setQuotations((current) => current.map((entry) => entry.id === quotation.id ? { ...entry, internalRemark: previousRemark } : entry));
      setSelectedQuotation((current) => current?.id === quotation.id ? { ...current, internalRemark: previousRemark } : current);
      setError(saveError instanceof Error ? saveError.message : "Internal remark could not be saved.");
    } finally {
      setSavingRemarkId(null);
    }
  };

  const beginQuotationRemarkEdit = (quotation: Quotation) => {
    if (savingRemarkId !== null) return;
    setEditingRemarkId(quotation.id);
    setRemarkDraft(quotation.internalRemark ?? "");
  };

  const cancelQuotationRemarkEdit = () => {
    if (savingRemarkId !== null) return;
    setEditingRemarkId(null);
    setRemarkDraft("");
  };

  const toggleQuotationPaymentStatus = async (quotation: Quotation) => {
    try {
      setUpdatingPaymentQuotationId(quotation.id);
      setError("");
      const fullQuotation = await loadQuotationDetails(quotation.id);
      const paymentStatus: PaymentStatus = (quotation.paymentStatus ?? "Unpaid") === "Paid" ? "Unpaid" : "Paid";
      const response = await fetch("/api/quotations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fullQuotation, paymentStatus }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Quotation payment status could not be updated.");
      if (selectedQuotation?.id === quotation.id) setSelectedQuotation(data as Quotation);
      await refreshQuotations();
    } catch (paymentError) {
      console.error(paymentError);
      setError(paymentError instanceof Error ? paymentError.message : "Quotation payment status could not be updated.");
    } finally {
      setUpdatingPaymentQuotationId(null);
    }
  };

  const updateQuotationDocumentFonts = async (fontSettings: DocumentFontSettings) => {
    if (!selectedQuotation || selectedQuotation.id < 0) return;
    const previous = selectedQuotation.fontSettings;
    setSelectedQuotation({ ...selectedQuotation, fontSettings });
    setQuotations((current) => current.map((quotation) => quotation.id === selectedQuotation.id
      ? { ...quotation, fontSettings }
      : quotation));
    try {
      const response = await fetch("/api/quotations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: selectedQuotation.id, fontSettings }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Document fonts could not be saved.");
      setSelectedQuotation(data as Quotation);
    } catch (fontError) {
      setSelectedQuotation((current) => current ? { ...current, fontSettings: previous } : current);
      setError(fontError instanceof Error ? fontError.message : "Document fonts could not be saved.");
    }
  };

  const openQuotationDetails = async (quotation: Quotation) => {
    setSelectedQuotation({ ...quotation, items: quotation.items ?? [], templateId: availableTemplateId(quotation.templateId) });
    setLiveQuotationCalibration(null);
    setError("");
    try {
      const fullQuotation = await loadQuotationDetails(quotation.id);
      await loadCompanyAssets(fullQuotation.companyId);
      setLiveQuotationCalibration(null);
      setSelectedQuotation({ ...fullQuotation, templateId: availableTemplateId(fullQuotation.templateId) });
      setError("");
    } catch (detailsError) {
      setError(detailsError instanceof Error ? detailsError.message : "Quotation details could not be loaded.");
    }
  };

  const markQuotationAccepted = async (quotation: Quotation) => {
    if (quotation.status === "Accepted" || quotation.status === "Converted") return;
    try {
      setAcceptingQuotationId(quotation.id);
      setError("");
      const fullQuotation = await loadQuotationDetails(quotation.id);
      const response = await fetch("/api/quotations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fullQuotation, status: "Accepted" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Quotation could not be marked accepted.");
      if (selectedQuotation?.id === quotation.id) setSelectedQuotation(data as Quotation);
      await refreshQuotations();
    } catch (acceptError) {
      console.error(acceptError);
      setError(acceptError instanceof Error ? acceptError.message : "Quotation could not be marked accepted.");
    } finally {
      setAcceptingQuotationId(null);
    }
  };

  const revertQuotation = async (quotation: Quotation) => {
    if (!window.confirm(`Revert ${quotation.quotationNumber} to Accepted? This will delete its linked invoice if one exists. Invoices with recorded payments cannot be removed.`)) return;
    try {
      setRevertingQuotationId(quotation.id);
      setError("");
      const response = await fetch("/api/invoices", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: quotation.convertedInvoiceId, quotationId: quotation.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Quotation could not be reverted.");
      const updatedQuotation = { ...quotation, status: "Accepted" as const, convertedInvoiceId: null, convertedInvoiceNumber: "" };
      setQuotations((current) => current.map((entry) => entry.id === quotation.id ? updatedQuotation : entry));
      setSelectedQuotation((current) => current?.id === quotation.id ? updatedQuotation : current);
      await refreshQuotations();
    } catch (revertError) {
      console.error(revertError);
      setError(revertError instanceof Error ? revertError.message : "Quotation could not be reverted.");
    } finally {
      setRevertingQuotationId(null);
    }
  };

  const convertToInvoice = async (quotation: Quotation) => {
    if (quotation.status !== "Accepted" || quotation.convertedInvoiceId || quotation.convertedInvoiceNumber) {
      setError(quotation.convertedInvoiceNumber
        ? `This quotation is already linked to ${quotation.convertedInvoiceNumber}.`
        : "Only accepted, unconverted quotations can be converted.");
      return;
    }

    try {
      setConvertingQuotationId(quotation.id);
      setError("");
      const response = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "convert",
          quotationId: quotation.id,
          invoiceDate: today(),
          companyId: quotation.companyId,
          status: "Draft",
        }),
      });
      const invoiceData = await response.json();
      if (!response.ok) throw new Error(invoiceData.error || "Quotation could not be converted.");
      setSelectedQuotation((current) => current?.id === quotation.id ? {
        ...current,
        status: "Converted",
        convertedInvoiceId: Number(invoiceData.id),
        convertedInvoiceNumber: String(invoiceData.invoiceNumber),
      } : current);
      setQuotations((current) => current.map((entry) => entry.id === quotation.id ? {
        ...entry,
        status: "Converted",
        convertedInvoiceId: Number(invoiceData.id),
        convertedInvoiceNumber: String(invoiceData.invoiceNumber),
      } : entry));
      void rememberShipToBranch(quotation.clientId, quotation.shipTo).then((branchWarning) => {
        if (branchWarning) setError(branchWarning);
      });
    } catch (conversionError) {
      console.error(conversionError);
      setError(conversionError instanceof Error ? conversionError.message : "Quotation could not be converted.");
      try {
        await refreshQuotations();
      } catch (refreshError) {
        console.error(refreshError);
      }
    } finally {
      setConvertingQuotationId(null);
    }
  };

  const openNewQuotation = () => {
    const selectedCompany = selectedCompanyFilter !== "ALL"
      ? companies.find((company) => company.active && selectedCompanyOption?.ids.includes(company.id))
        ?? companies.find((company) => company.active && normalizeCompanyName(company.companyName) === selectedCompanyFilter)
        ?? null
      : null;
    if (selectedCompanyFilter !== "ALL" && !selectedCompany) {
      setError("The selected company is not active and cannot issue a new quotation.");
      return;
    }
    const defaultCompany = companies.find((company) => company.id === settings.defaultCompanyId && company.active)
      ?? companies.find((company) => company.active)
      ?? null;
    const preferredCompany = selectedCompany ?? defaultCompany;
    setEditingId(null);
    setWizardCompanyId(preferredCompany ? String(preferredCompany.id) : "");
    setWizardTemplateId(settings.defaultTemplateId);
    const companyLetterheadSettings = letterheadSettingsForCompany(preferredCompany, settings.defaultTemplateId === "custom-letterhead");
    setWizardLetterheadSettings(settings.defaultTemplateId === "custom-letterhead"
      ? customLetterheadDocumentSettings(companyLetterheadSettings)
      : companyLetterheadSettings);
    setWizardStep(1);
    setWizardReturnToForm(false);
    setError("");
    setShowCompanyWizard(true);
  };

  const beginSaveQuotationAsTemplate = async (quotation: Quotation) => {
    try {
      setLoadingTemplateSourceId(quotation.id);
      setQuoteTemplateError("");
      const fullQuotation = await loadQuotationDetails(quotation.id);
      setQuotationToTemplate(fullQuotation);
      setTemplateNameDraft(
        fullQuotation.description?.replace(/^\s*subject\s*:\s*/i, "").trim()
        || fullQuotation.items[0]?.productName
        || "",
      );
      setTemplateCategoryDraft("General");
    } catch (loadError) {
      setQuoteTemplateError(loadError instanceof Error ? loadError.message : "Quotation could not be loaded as a template.");
    } finally {
      setLoadingTemplateSourceId(null);
    }
  };

  const saveQuotationTemplate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!quotationToTemplate || !templateNameDraft.trim()) return;
    try {
      setSavingQuoteTemplate(true);
      setQuoteTemplateError("");
      const response = await fetch("/api/quotations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save-template",
          quotationId: quotationToTemplate.id,
          templateName: templateNameDraft.trim(),
          templateCategory: templateCategoryDraft,
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Quote template could not be saved.";
        throw new Error(message);
      }
      if (typeof data !== "object" || data === null || !("id" in data) || typeof data.id !== "number") {
        throw new Error("The saved quote template could not be loaded.");
      }
      setQuoteTemplates((current) => [data as QuoteTemplateRecord<QuotationItem>, ...current]);
      setQuotationToTemplate(null);
      setQuoteTemplateError("");
    } catch (saveError) {
      setQuoteTemplateError(saveError instanceof Error ? saveError.message : "Quote template could not be saved.");
    } finally {
      setSavingQuoteTemplate(false);
    }
  };

  const deleteQuoteTemplate = async (template: QuoteTemplateRecord<QuotationItem>) => {
    if (!window.confirm(`Delete quote template "${template.templateName}"?`)) return;
    try {
      setQuoteTemplateError("");
      const response = await fetch("/api/quotations", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: template.id }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Quote template could not be deleted.";
        throw new Error(message);
      }
      setQuoteTemplates((current) => current.filter((entry) => entry.id !== template.id));
    } catch (deleteError) {
      setQuoteTemplateError(deleteError instanceof Error ? deleteError.message : "Quote template could not be deleted.");
    }
  };

  const useQuoteTemplate = async (template: QuoteTemplateRecord<QuotationItem>) => {
    try {
      const company = await loadCompanyAssets(template.companyId);
      if (!company.active) {
        throw new Error("The template company is inactive. Choose an active company to create a quotation.");
      }
      const templateId = availableTemplateId(template.templateId);
      const savedLetterheadSettings = template.letterheadSettings
        ?? letterheadSettingsForCompany(company, templateId === "custom-letterhead");
      const letterheadSettings = templateId === "custom-letterhead"
        ? customLetterheadDocumentSettings(savedLetterheadSettings)
        : savedLetterheadSettings;
      const quotationDate = today();
      setEditingId(null);
      setForm({
        ...createEmptyForm(),
        quotationNumber: nextQuotationNumber(quotations, company, quotationDate),
        quotationDate,
        companyId: String(company.id),
        companySnapshot: snapshotCompany(company),
        templateId,
        letterheadSettings,
        description: template.description ?? "",
        notes: template.notes ?? "",
        terms: template.terms ?? "",
        termsFontSize: normalizeDocumentTermsFontSize(template.termsFontSize),
        discountPercent: String(template.discountPercent ?? 0),
        taxMode: template.taxMode,
        items: template.items.map((item, index) => ({
          ...item,
          id: Date.now() + index,
          customValues: { ...item.customValues },
        })),
        annexurePhotos: (template.annexurePhotos ?? []).map((photo) => ({ ...photo })),
        useLetterheadOnAnnexure: template.useLetterheadOnAnnexure ?? Boolean(letterheadSettings.letterheadImage),
      });
      setIsAnnexureOpen((template.annexurePhotos?.length ?? 0) > 0);
      setAnnexureUploadError("");
      setShowQuoteTemplates(false);
      setShowForm(true);
      setError("");
    } catch (templateError) {
      setQuoteTemplateError(templateError instanceof Error ? templateError.message : "Quote template could not be opened.");
    }
  };

  const exportQuoteTemplatePdf = async (
    template: QuoteTemplateRecord<QuotationItem>,
    shareOnWhatsApp = false,
  ) => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setError("The PDF preview window was blocked. Allow pop-ups and try again.");
      return;
    }

    const companyName = template.companyName
      || companies.find((entry) => entry.id === template.companyId)?.companyName
      || "Company";
    const templateTotal = calculateTotals(
      template.items,
      String(template.discountPercent),
      template.taxMode,
    ).grandTotal;
    const whatsappMessage = [
      `Company: ${companyName}`,
      `Proposal / Template: ${template.templateName}`,
      `Item count: ${template.items.length}`,
      `Grand Total: ${formatCurrency(templateTotal)}`,
      "Please find the attached quotation PDF.",
    ].join("\n");

    if (shareOnWhatsApp) {
      window.open(`https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`, "_blank", "noopener,noreferrer");
    }

    try {
      const company = await loadCompanyAssets(template.companyId);
      const templateId = availableTemplateId(template.templateId);
      const savedSettings = template.letterheadSettings
        ?? letterheadSettingsForCompany(company, templateId === "custom-letterhead");
      const settingsWithColors = {
        ...savedSettings,
        tableHeaderBgColor: template.tableHeaderBgColor
          ?? savedSettings.tableHeaderBgColor
          ?? company.tableHeaderBgColor,
        tableHeaderTextColor: template.tableHeaderTextColor
          ?? savedSettings.tableHeaderTextColor
          ?? company.tableHeaderTextColor,
      };
      const letterheadSettings = templateId === "custom-letterhead"
        ? customLetterheadDocumentSettings(settingsWithColors)
        : defaultDocumentLetterheadSettings(settingsWithColors);
      const items = template.items.map((item, index) => ({
        ...item,
        id: Date.now() + index,
        amount: grossItemAmount(Number(item.quantity || 0), Number(item.rate || 0)),
        customValues: { ...(item.customValues ?? {}) },
      }));
      const totals = calculateTotals(items, String(template.discountPercent), template.taxMode);
      const previewQuotation: Quotation = {
        id: -Math.max(1, template.id),
        quotationNumber: `TEMPLATE-${template.id}`,
        quotationDate: today(),
        validUntil: "",
        clientId: 0,
        clientName: "",
        companyName: "",
        contactPerson: "",
        mobile: "",
        email: "",
        billingAddress: "",
        city: "",
        state: "",
        pincode: "",
        gstin: "",
        shipToSameAsBillTo: true,
        shipTo: normalizeShipToDetails({}),
        companyId: company.id,
        companySnapshot: snapshotCompany(company),
        company,
        templateId,
        letterheadSettings,
        items,
        discountPercent: Number(template.discountPercent) || 0,
        showGstInPrint: template.showGstInPrint ?? true,
        repeatPartyOnAllPages: template.repeatPartyOnAllPages ?? false,
        showPageNumbers: template.showPageNumbers ?? true,
        enableRoundOff: true,
        shipToLabel: "Ship To",
        tableHeaderBgColor: settingsWithColors.tableHeaderBgColor,
        tableHeaderTextColor: settingsWithColors.tableHeaderTextColor,
        taxMode: template.taxMode,
        ...totals,
        description: template.description ?? "",
        notes: template.notes ?? "",
        terms: template.terms ?? "",
        termsFontSize: normalizeDocumentTermsFontSize(template.termsFontSize),
        status: "Draft",
        convertedInvoiceId: null,
        convertedInvoiceNumber: "",
        annexurePhotos: (template.annexurePhotos ?? []).map((photo) => ({ ...photo })),
        useLetterheadOnAnnexure: template.useLetterheadOnAnnexure
          ?? Boolean(letterheadSettings.letterheadImage),
      };

      setError("");
      setQuoteTemplateError("");
      setTemplatePdfRequest({
        requestId: `${template.id}-${Date.now()}`,
        quotationNumber: previewQuotation.quotationNumber,
        filename: quoteTemplatePdfFilename(template.templateName),
        printWindow,
      });
      setSelectedQuotation(previewQuotation);
      setShowQuoteTemplates(false);
      if (shareOnWhatsApp) {
        setQuoteTemplateNotice("PDF downloaded — attach it in WhatsApp to send!");
      }
    } catch (templateError) {
      if (!printWindow.closed) printWindow.close();
      const message = templateError instanceof Error
        ? templateError.message
        : "Quote template PDF could not be prepared.";
      setError(message);
      setQuoteTemplateError(message);
    }
  };

  const openCompanyWizard = () => {
    const defaultCompany = companies.find((company) => company.id === settings.defaultCompanyId && company.active)
      ?? companies.find((company) => company.active)
      ?? null;
    const companyId = form.companyId || (defaultCompany ? String(defaultCompany.id) : "");
    setWizardCompanyId(companyId);
    setWizardTemplateId(form.templateId || settings.defaultTemplateId);
    setWizardLetterheadSettings(form.letterheadSettings);
    setWizardStep(1);
    setWizardReturnToForm(true);
    setShowForm(false);
    setShowCompanyWizard(true);
  };

  const continueWithCompanyAndTemplate = async () => {
    const companySummary = companies.find((entry) => String(entry.id) === wizardCompanyId && entry.active);
    if (!companySummary) {
      setError("Choose an active company to continue.");
      return;
    }
    try {
      const company = await loadCompanyAssets(companySummary.id);
      const companyChanged = wizardReturnToForm && form.companyId !== String(company.id);
      const companyLetterheadSettings = letterheadSettingsForCompany(company, wizardTemplateId === "custom-letterhead");
      const selectedLetterheadSettings = wizardReturnToForm && !companyChanged
        ? wizardLetterheadSettings
        : {
          ...companyLetterheadSettings,
          ...wizardLetterheadSettings,
          letterheadImage: wizardLetterheadSettings.letterheadImage || companyLetterheadSettings.letterheadImage,
        };
      const letterheadSettings = wizardTemplateId === "custom-letterhead"
        ? customLetterheadDocumentSettings(selectedLetterheadSettings)
        : selectedLetterheadSettings;
      if (wizardTemplateId === "custom-letterhead") {
        const letterheadError = validateDocumentLetterheadSettings(letterheadSettings, true);
        if (letterheadError) {
          setError(letterheadError);
          return;
        }
      }
      setWizardLetterheadSettings(letterheadSettings);
      const selectedSnapshot = snapshotCompany(company);
      if (wizardReturnToForm) {
        setForm((current) => {
          const issuerChanged = current.companyId !== String(company.id);
          const documentDesignChanged = current.templateId !== wizardTemplateId;
          return {
            ...current,
            quotationNumber: issuerChanged ? nextQuotationNumber(quotations, company, today()) : current.quotationNumber,
            companyId: String(company.id),
            companySnapshot: selectedSnapshot,
            templateId: wizardTemplateId,
            letterheadSettings,
            terms: issuerChanged ? company.termsAndConditions : current.terms,
            useLetterheadOnAnnexure: issuerChanged || documentDesignChanged
              ? wizardTemplateId === "custom-letterhead" && Boolean(letterheadSettings.letterheadImage)
              : current.useLetterheadOnAnnexure,
          };
        });
      } else {
        setForm({
          ...createEmptyForm(),
          quotationNumber: nextQuotationNumber(quotations, company, today()),
          quotationDate: today(),
          companyId: String(company.id),
          companySnapshot: selectedSnapshot,
          templateId: wizardTemplateId,
          letterheadSettings,
          terms: company.termsAndConditions,
          useLetterheadOnAnnexure: Boolean(letterheadSettings.letterheadImage),
        });
      }
      setIsAnnexureOpen(wizardReturnToForm && (form.annexurePhotos?.length ?? 0) > 0);
      setAnnexureUploadError("");
      setShowCompanyWizard(false);
      setShowForm(true);
      setError("");
    } catch (companyError) {
      setError(companyError instanceof Error ? companyError.message : "Company branding could not be loaded.");
    }
  };

  const openEditQuotation = async (quotation: Quotation) => {
    try {
      const fullQuotation = await loadQuotationDetails(quotation.id);
      const company = await loadCompanyAssets(fullQuotation.companyId);
      const templateId = availableTemplateId(fullQuotation.templateId);
      setEditingId(fullQuotation.id);
      const baseLetterheadSettings = fullQuotation.letterheadSettings ?? letterheadSettingsForCompany(company, templateId === "custom-letterhead");
      const storedLetterheadSettings = {
        ...baseLetterheadSettings,
        tableHeaderBgColor: fullQuotation.tableHeaderBgColor
          ?? fullQuotation.letterheadSettings?.tableHeaderBgColor
          ?? baseLetterheadSettings.tableHeaderBgColor,
        tableHeaderTextColor: fullQuotation.tableHeaderTextColor
          ?? fullQuotation.letterheadSettings?.tableHeaderTextColor
          ?? baseLetterheadSettings.tableHeaderTextColor,
      };
      const letterheadSettings = templateId === "custom-letterhead"
        ? customLetterheadDocumentSettings(storedLetterheadSettings)
        : storedLetterheadSettings;
      setWizardLetterheadSettings(letterheadSettings);
      setForm({
        quotationNumber: fullQuotation.quotationNumber,
        companyId: String(fullQuotation.companyId),
        companySnapshot: fullQuotation.companySnapshot,
        templateId,
        letterheadSettings,
        annexurePhotos: Array.isArray(fullQuotation.annexurePhotos) ? fullQuotation.annexurePhotos : [],
        useLetterheadOnAnnexure: fullQuotation.useLetterheadOnAnnexure ?? Boolean(letterheadSettings.letterheadImage),
        quotationDate: fullQuotation.quotationDate,
        validUntil: fullQuotation.validUntil,
        clientId: String(fullQuotation.clientId),
        clientName: fullQuotation.clientName,
        companyName: fullQuotation.companyName,
        contactPerson: fullQuotation.contactPerson,
        mobile: fullQuotation.mobile,
        email: fullQuotation.email,
        billingAddress: fullQuotation.billingAddress,
        city: fullQuotation.city,
        state: fullQuotation.state,
        pincode: fullQuotation.pincode,
        gstin: fullQuotation.gstin,
        shipToSameAsBillTo: fullQuotation.shipToSameAsBillTo,
        shipTo: normalizeShipToDetails(fullQuotation.shipTo),
        shipToLabel: fullQuotation.shipToLabel?.trim() || "Ship To",
        items: fullQuotation.items.map((item) => ({
          ...item,
          productDescription: itemDescriptionForDocument(
            item.productDescription,
            products.find((product) => product.id === item.productId)?.description,
            item.productDescriptionEdited
          ),
        })),
        discountPercent: String(fullQuotation.discountPercent),
        showGstInPrint: fullQuotation.showGstInPrint !== false,
        repeatPartyOnAllPages: fullQuotation.repeatPartyOnAllPages === true,
        showPageNumbers: fullQuotation.showPageNumbers !== false,
        taxMode: fullQuotation.taxMode,
        enableRoundOff: fullQuotation.enableRoundOff !== false,
        description: fullQuotation.description ?? "",
        notes: fullQuotation.notes,
        terms: fullQuotation.terms,
        termsFontSize: normalizeDocumentTermsFontSize(fullQuotation.termsFontSize),
        status: isConvertedOrLinked(fullQuotation) ? "Converted" : fullQuotation.status,
        convertedInvoiceId: fullQuotation.convertedInvoiceId ?? null,
        convertedInvoiceNumber: fullQuotation.convertedInvoiceNumber ?? "",
      });
      setIsAnnexureOpen((fullQuotation.annexurePhotos?.length ?? 0) > 0);
      setAnnexureUploadError("");
      setSelectedQuotation(null);
      setLiveQuotationCalibration(null);
      setError("");
      setShowForm(true);
    } catch (editError) {
      setError(editError instanceof Error ? editError.message : "Quotation details could not be loaded.");
    }
  };

  const duplicateQuotation = async (quotation: Quotation) => {
    try {
      setDuplicatingQuotationId(quotation.id);
      setError("");
      const fullQuotation = await loadQuotationDetails(quotation.id);
      const company = await loadCompanyAssets(fullQuotation.companyId);
      const quotationDate = today();
      const response = await fetch("/api/quotations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...fullQuotation,
          id: undefined,
          quotationNumber: nextQuotationNumber(quotations, company, quotationDate),
          quotationDate,
          status: "Draft",
          convertedInvoiceId: null,
          convertedInvoiceNumber: "",
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Quotation could not be duplicated.");
      if (typeof data !== "object" || data === null || !("id" in data) || typeof data.id !== "number") {
        throw new Error("The duplicated quotation could not be loaded.");
      }
      const branchWarning = await rememberShipToBranch(fullQuotation.clientId, fullQuotation.shipTo);
      await refreshQuotations();
      await openEditQuotation(data as Quotation);
      if (branchWarning) setError(branchWarning);
    } catch (duplicateError) {
      console.error(duplicateError);
      setError(duplicateError instanceof Error ? duplicateError.message : "Quotation could not be duplicated.");
    } finally {
      setDuplicatingQuotationId(null);
    }
  };

  const selectClient = (clientId: string) => {
    setShipToSuggestionQuery("");
    const client = clients.find((entry) => String(entry.id) === clientId);
    const billTo = {
      clientId,
      clientName: client?.name ?? "",
      companyName: client?.companyName ?? "",
      contactPerson: client?.contactPerson ?? "",
      mobile: client?.mobile ?? "",
      email: client?.email ?? "",
      billingAddress: client?.billingAddress ?? "",
      city: client?.city ?? "",
      state: client?.state ?? "",
      pincode: client?.pincode ?? "",
      gstin: client?.gstin ?? "",
    };
    setForm((current) => ({
      ...current,
      ...billTo,
      shipTo: current.shipToSameAsBillTo ? shipToFromBillTo(billTo) : current.shipTo,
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
      const billTo = {
        clientId: String(client.id),
        clientName: client.name,
        companyName: client.companyName,
        contactPerson: client.contactPerson,
        mobile: client.mobile,
        email: client.email,
        billingAddress: client.billingAddress,
        city: client.city,
        state: client.state,
        pincode: client.pincode,
        gstin: client.gstin,
      };
      setForm((current) => ({
        ...current,
        ...billTo,
        shipTo: current.shipToSameAsBillTo ? shipToFromBillTo(billTo) : current.shipTo,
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
        items: current.items.map((item) => item.id === itemId ? {
          ...item,
          productId: product.id,
          productName: product.name,
          productDescription: product.description ?? "",
          productDescriptionEdited: false,
          hsn: product.hsn ?? "",
          unit: product.unit,
          rate: Number(product.salesRate) || 0,
          gstRate: Number(product.gst) || 0,
        } : item),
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

  const toggleQuotationRoundOff = (enableRoundOff: boolean) => {
    setSelectedQuotation((current) => {
      if (!current) return current;
      const unroundedGrandTotal = roundMoney(current.taxableAmount + current.cgst + current.sgst + current.igst);
      const roundOffCalculation = calculateDocumentRoundOff(unroundedGrandTotal, enableRoundOff);
      return {
        ...current,
        enableRoundOff,
        roundOff: roundOffCalculation.roundOff,
        grandTotal: roundOffCalculation.roundedGrandTotal,
      };
    });
  };

  const updateQuotationPreviewSettings = async () => {
    if (!selectedQuotation || selectedQuotation.id < 1) return;
    try {
      setSavingPreviewSettings(true);
      setPreviewSettingsNotice("");
      setPreviewSettingsError("");
      let calibrationSettings: DocumentLetterheadSettings = selectedQuotationLetterheadSettings;
      if (selectedQuotationCompany && quotationCalibrationSaveRef.current) {
        const savedSettings = await quotationCalibrationSaveRef.current();
        if (!savedSettings) throw new Error("Company calibration could not be saved.");
        calibrationSettings = savedSettings;
      }
      const response = await fetch("/api/quotations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedQuotation.id,
          previewSettings: true,
          templateId: availableTemplateId(selectedQuotation.templateId),
          tableHeaderBgColor: calibrationSettings.tableHeaderBgColor,
          tableHeaderTextColor: calibrationSettings.tableHeaderTextColor,
          showGstInPrint: selectedQuotation.showGstInPrint !== false,
          repeatPartyOnAllPages: selectedQuotation.repeatPartyOnAllPages === true,
          showPageNumbers: selectedQuotation.showPageNumbers !== false,
          enableRoundOff: selectedQuotation.enableRoundOff !== false,
          letterheadSettings: calibrationSettings,
        }),
      });
      const data = await response.json() as Quotation | { error?: string };
      if (!response.ok) throw new Error("error" in data ? data.error || "Preview settings could not be updated." : "Preview settings could not be updated.");
      const updatedQuotation = {
        ...data as Quotation,
        templateId: availableTemplateId((data as Quotation).templateId),
      };
      setSelectedQuotation(updatedQuotation);
      setQuotations((current) => current.map((quotation) => quotation.id === updatedQuotation.id ? updatedQuotation : quotation));
      setLiveQuotationCalibration(null);
      setPreviewSettingsNotice("Updated!");
    } catch (saveError) {
      console.error(saveError);
      setPreviewSettingsError(saveError instanceof Error ? saveError.message : "Preview settings could not be updated.");
    } finally {
      setSavingPreviewSettings(false);
    }
  };

  const updateQuotationGstVisibility = async (showGstInPrint: boolean) => {
    if (!selectedQuotation || selectedQuotation.id < 0 || savingGstVisibility) return;
    const previous = selectedQuotation;
    setSelectedQuotation({ ...previous, showGstInPrint });
    try {
      setSavingGstVisibility(true);
      const response = await fetch("/api/quotations", {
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
      setSelectedQuotation(data as Quotation);
    } catch (visibilityError) {
      console.error(visibilityError);
      setSelectedQuotation(previous);
      setError(visibilityError instanceof Error ? visibilityError.message : "GST print preference could not be saved.");
    } finally {
      setSavingGstVisibility(false);
    }
  };

  const updateQuotationPartyRepeatSetting = async (repeatPartyOnAllPages: boolean) => {
    if (!selectedQuotation || selectedQuotation.id < 0 || savingPartyRepeatSetting) return;
    const previous = selectedQuotation;
    setSelectedQuotation({ ...previous, repeatPartyOnAllPages });
    setQuotations((current) => current.map((quotation) => quotation.id === previous.id
      ? { ...quotation, repeatPartyOnAllPages }
      : quotation));
    try {
      setSavingPartyRepeatSetting(true);
      const response = await fetch("/api/quotations", {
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
      setSelectedQuotation(data as Quotation);
      setQuotations((current) => current.map((quotation) => quotation.id === previous.id
        ? { ...quotation, repeatPartyOnAllPages }
        : quotation));
    } catch (preferenceError) {
      console.error(preferenceError);
      setSelectedQuotation(previous);
      setQuotations((current) => current.map((quotation) => quotation.id === previous.id
        ? { ...quotation, repeatPartyOnAllPages: previous.repeatPartyOnAllPages }
        : quotation));
      setError(preferenceError instanceof Error ? preferenceError.message : "Bill To / Ship To page preference could not be saved.");
    } finally {
      setSavingPartyRepeatSetting(false);
    }
  };

  const setSameAsBillTo = (sameAsBillTo: boolean) => {
    setShipToSuggestionQuery("");
    setForm((current) => ({
      ...current,
      shipToSameAsBillTo: sameAsBillTo,
      shipTo: sameAsBillTo ? shipToFromBillTo(current) : current.shipTo,
    }));
  };

  const updateShipTo = (field: keyof ShipToDetails, value: string) => {
    if (field === "name" || field === "address") setShipToSuggestionQuery(value);
    setForm((current) => ({
      ...current,
      shipTo: { ...current.shipTo, [field]: value },
    }));
  };

  const applyShipToBranch = (branch: ShipToDetails) => {
    setForm((current) => ({ ...current, shipToSameAsBillTo: false, shipTo: { ...branch } }));
    setShipToSuggestionQuery("");
  };

  const clearShipToBranch = () => {
    setForm((current) => ({ ...current, shipToSameAsBillTo: false, shipTo: { ...emptyShipTo } }));
    setShipToSuggestionQuery("");
  };

  const selectProduct = (itemId: number, productId: string) => {
    const product = products.find((entry) => String(entry.id) === productId);
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => item.id !== itemId ? item : {
        ...item,
        productId: product?.id ?? null,
        productName: product?.name ?? "",
        hsn: product?.hsn ?? "",
        productDescription: product?.description?.trim()
          ? product.description
          : item.productDescriptionEdited ? item.productDescription ?? "" : "",
        productDescriptionEdited: product?.description?.trim() ? false : item.productDescriptionEdited === true,
        unit: product?.unit ?? "",
        rate: Number(product?.salesRate ?? 0),
        gstRate: Number(product?.gst ?? 0),
      }),
    }));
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

  const normalizeItemDescription = (item: QuotationItem) => {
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

  const updateCustomValue = (itemId: number, columnId: string, value: string) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => item.id === itemId
        ? { ...item, customValues: { ...item.customValues, [columnId]: value } }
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
        annexurePhotos: [...(current.annexurePhotos ?? []), ...photos],
      }));
      setIsAnnexureOpen(true);
    } catch (uploadError) {
      console.error("Could not upload quotation annexure photos:", uploadError);
      setAnnexureUploadError(uploadError instanceof Error ? uploadError.message : "Reference photos could not be compressed.");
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
      annexurePhotos: (current.annexurePhotos ?? []).map((photo) => photo.id === photoId
        ? { ...photo, [field]: value }
        : photo),
    }));
  };

  const removeAnnexurePhoto = (photoId: string) => {
    setForm((current) => ({
      ...current,
      annexurePhotos: (current.annexurePhotos ?? []).filter((photo) => photo.id !== photoId),
    }));
  };

  const updateItem = (itemId: number, field: "quantity" | "rate" | "gstRate", value: string) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => item.id === itemId ? { ...item, [field]: Number(value) || 0 } : item),
    }));
  };

  const updateItemSize = (itemId: number, field: ItemSizeField, value: string) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => {
        if (item.id !== itemId) return item;
        const updates: Partial<QuotationItem> = field === "width"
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
        return {
          ...nextItem,
          size: formatItemSizeValue(nextItem),
          ...(quantity === null ? {} : { quantity }),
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

  const saveQuotation = async (event: FormEvent<HTMLFormElement>) => {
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
    if (!form.clientId) {
      setError("Select a client before saving this quotation.");
      return;
    }
    const validItems = form.items.filter((item) => item.productName && item.quantity > 0);
    if (validItems.length === 0) {
      setError("Add at least one product or service with a quantity greater than zero.");
      return;
    }
    try {
      setSaving(true);
      setError("");
      const payload = {
        ...form,
        id: editingId,
        clientId: Number(form.clientId),
        companyId: Number(form.companyId),
        templateId: form.templateId,
        letterheadSettings: form.templateId === "custom-letterhead" ? form.letterheadSettings : undefined,
        tableHeaderBgColor: form.letterheadSettings.tableHeaderBgColor,
        tableHeaderTextColor: form.letterheadSettings.tableHeaderTextColor,
        discountPercent: Number(form.discountPercent || 0),
        items: validItems.map((item) => ({
          ...item,
          quantity: Number(item.quantity),
          rate: Number(item.rate),
          gstRate: Number(item.gstRate),
        })),
      };
      const response = await fetch("/api/quotations", {
        method: editingId === null ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Quotation could not be saved.");
      const branchWarning = await rememberShipToBranch(payload.clientId, payload.shipTo);
      setShowForm(false);
      setEditingId(null);
      await refreshQuotations();
      if (branchWarning) setError(branchWarning);
    } catch (saveError) {
      console.error(saveError);
      setError(saveError instanceof Error ? saveError.message : "Quotation could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const deleteQuotation = async (quotation: Quotation) => {
    if (!window.confirm(`Delete quotation ${quotation.quotationNumber}?`)) return;
    try {
      const response = await fetch("/api/quotations", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: quotation.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Quotation could not be deleted.");
      setQuotations((current) => current.filter((entry) => entry.id !== quotation.id));
      setSelectedQuotationIds((current) => current.filter((id) => id !== quotation.id));
      if (selectedQuotation?.id === quotation.id) {
        setSelectedQuotation(null);
        setLiveQuotationCalibration(null);
      }
    } catch (deleteError) {
      console.error(deleteError);
      setError(deleteError instanceof Error ? deleteError.message : "Quotation could not be deleted.");
    }
  };

  const downloadQuotationDocument = async (quotation: Quotation) => {
    try {
      const { downloadQuotationPdf } = await import("@/lib/quotation-pdf");
      downloadQuotationPdf({ ...quotationForPdf(quotation), items: selectedQuotationDocumentItems });
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "Quotation PDF could not be prepared.");
    }
  };

  const printQuotationDocument = async (quotation: Quotation) => {
    try {
      const { printQuotationPdf } = await import("@/lib/quotation-pdf");
      printQuotationPdf({ ...quotationForPdf(quotation), items: selectedQuotationDocumentItems });
    } catch (printError) {
      setError(printError instanceof Error ? printError.message : "Quotation print view could not be prepared.");
    }
  };

  useEffect(() => {
    if (!templatePdfRequest || !selectedQuotation
      || selectedQuotation.quotationNumber !== templatePdfRequest.quotationNumber
      || selectedColumnSettings.loading
      || (selectedColumnSettings.settings?.companyId !== selectedQuotation.companyId
        && !selectedColumnSettings.error)) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      if (templatePdfPrintStartedRef.current === templatePdfRequest.requestId) return;
      templatePdfPrintStartedRef.current = templatePdfRequest.requestId;
      void import("@/lib/quotation-pdf")
        .then(({ downloadQuotationPdf }) => {
          downloadQuotationPdf(
            { ...quotationForPdf(selectedQuotation), items: selectedQuotationDocumentItems },
            templatePdfRequest.filename,
            templatePdfRequest.printWindow,
          );
        })
        .catch((printError: unknown) => {
          if (!templatePdfRequest.printWindow.closed) templatePdfRequest.printWindow.close();
          setError(printError instanceof Error
            ? printError.message
            : "Quote template PDF could not be prepared.");
        })
        .finally(() => {
          templatePdfPrintStartedRef.current = null;
          setTemplatePdfRequest((current) => current?.requestId === templatePdfRequest.requestId ? null : current);
        });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [
    templatePdfRequest,
    selectedQuotation,
    selectedColumnSettings.loading,
    selectedColumnSettings.settings,
    selectedColumnSettings.error,
    selectedQuotationDocumentItems,
  ]);

  useEffect(() => {
    const batch = quotationPdfBatch;
    if (!batch || batch.stage !== "loading") return;
    const quotationId = batch.quotationIds[batch.index];
    const stepKey = `${batch.id}:${batch.index}`;
    if (quotationPdfBatchStepRef.current === stepKey) return;
    quotationPdfBatchStepRef.current = stepKey;
    const quotation = quotations.find((entry) => entry.id === quotationId);
    if (!quotation) {
      setQuotationPdfBatchStatus(`Stopped: quotation ${quotationId} is no longer available.`);
      setQuotationPdfBatch((current) => current?.id === batch.id ? null : current);
      batch.printWindow.close();
      return;
    }

    void (async () => {
      try {
        const fullQuotation = await loadQuotationDetails(quotationId);
        await loadCompanyAssets(fullQuotation.companyId);
        setSelectedQuotation(fullQuotation);
        setLiveQuotationCalibration(null);
        setQuotationPdfBatch((current) => current?.id === batch.id && current.index === batch.index
          ? { ...current, stage: "printing" }
          : current);
        setQuotationPdfBatchStatus(`Preparing PDF ${batch.index + 1} of ${batch.quotationIds.length}: ${fullQuotation.quotationNumber}`);
      } catch (batchError) {
        batch.printWindow.close();
        setQuotationPdfBatchStatus(`Stopped: ${batchError instanceof Error ? batchError.message : "Quotation PDF could not be prepared."}`);
        setQuotationPdfBatch((current) => current?.id === batch.id ? null : current);
      }
    })();
  }, [quotationPdfBatch, quotations, loadQuotationDetails, loadCompanyAssets]);

  useEffect(() => {
    const batch = quotationPdfBatch;
    if (!batch || batch.stage !== "printing") return;
    const quotationId = batch.quotationIds[batch.index];
    if (!selectedQuotation || selectedQuotation.id !== quotationId
      || selectedColumnSettings.loading
      || (selectedColumnSettings.settings?.companyId !== selectedQuotation.companyId
        && !selectedColumnSettings.error)) return;
    const stepKey = `${batch.id}:${batch.index}`;
    if (quotationPdfBatchPrintRef.current === stepKey) return;
    quotationPdfBatchPrintRef.current = stepKey;
    const finish = (printError?: Error) => {
      if (printError) {
        setQuotationPdfBatchStatus(`Stopped at ${selectedQuotation.quotationNumber}: ${printError.message}`);
        window.setTimeout(() => {
          if (!batch.printWindow.closed) batch.printWindow.close();
        }, 0);
        setQuotationPdfBatch((current) => current?.id === batch.id ? null : current);
        return;
      }
      const nextIndex = batch.index + 1;
      if (nextIndex >= batch.quotationIds.length) {
        setQuotationPdfBatchStatus(`Completed ${batch.quotationIds.length} quotation PDF print dialog${batch.quotationIds.length === 1 ? "" : "s"}. Choose Save as PDF for each file.`);
        setSelectedQuotation(null);
        window.setTimeout(() => {
          if (!batch.printWindow.closed) batch.printWindow.close();
        }, 0);
        setQuotationPdfBatch((current) => current?.id === batch.id ? null : current);
        return;
      }
      setQuotationPdfBatchStatus(`Completed ${nextIndex} of ${batch.quotationIds.length}; preparing the next PDF...`);
      setQuotationPdfBatch((current) => current?.id === batch.id
        ? { ...current, index: nextIndex, stage: "loading" }
        : current);
    };

    void import("@/lib/quotation-pdf")
      .then(({ downloadQuotationPdf }) => {
        if (batch.printWindow.closed) throw new Error("The PDF print window was closed.");
        setQuotationPdfBatchStatus(`Opening print dialog ${batch.index + 1} of ${batch.quotationIds.length}: ${selectedQuotation.quotationNumber}`);
        downloadQuotationPdf(
          { ...quotationForPdf(selectedQuotation), items: selectedQuotationDocumentItems },
          `${selectedQuotation.quotationNumber}.pdf`,
          batch.printWindow,
          {
            onAfterPrint: () => finish(),
            onError: finish,
          },
        );
      })
      .catch((batchError: unknown) => finish(batchError instanceof Error ? batchError : new Error("Quotation PDF could not be prepared.")));
  }, [
    quotationPdfBatch,
    selectedQuotation,
    selectedColumnSettings.loading,
    selectedColumnSettings.settings,
    selectedColumnSettings.error,
    selectedQuotationDocumentItems,
  ]);

  const startSelectedQuotationPdfBatch = () => {
    const quotationIds = quotations
      .filter((quotation) => selectedQuotationIds.includes(quotation.id))
      .map((quotation) => quotation.id);
    if (!quotationIds.length) return;
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setError("Allow pop-ups to print the selected quotation PDFs.");
      return;
    }
    const message = printWindow.document.createElement("p");
    message.textContent = "Preparing selected quotation PDFs...";
    printWindow.document.body.replaceChildren(message);
    const id = `${Date.now()}-${Math.random()}`;
    quotationPdfBatchStepRef.current = "";
    quotationPdfBatchPrintRef.current = "";
    setError("");
    setSelectedQuotation(null);
    setQuotationPdfBatchStatus(`Preparing 1 of ${quotationIds.length} quotation PDFs...`);
    setQuotationPdfBatch({ id, quotationIds, index: 0, printWindow, stage: "loading" });
  };

  const filteredQuoteTemplates = useMemo(() => quoteTemplates
    .filter((template) => quoteTemplateCategory === "All" || template.templateCategory === quoteTemplateCategory)
    .filter((template) => `${template.templateName} ${template.templateCategory} ${template.description} ${template.items.map((item) => item.productName).join(" ")}`
      .toLocaleLowerCase()
      .includes(quoteTemplateSearch.trim().toLocaleLowerCase()))
    .sort((left, right) => left.templateName.localeCompare(right.templateName)), [
    quoteTemplates,
    quoteTemplateCategory,
    quoteTemplateSearch,
  ]);

  const renderSummaryRow = (label: string, value: number, emphasize = false, layout?: string, scaled = false, signed = false) => (
    <div className={`flex items-center justify-between gap-6 ${emphasize ? `border-t pt-3 text-base font-bold ${layout === "premium-dark" ? "border-slate-600 text-white" : "border-slate-200 text-slate-950"}` : `text-sm ${layout === "premium-dark" ? "text-white" : "text-slate-600"}`} ${layout === "tally-classic" ? "tabular-nums" : ""}`} style={scaled ? { fontSize: "calc(8.5pt * var(--doc-scale, 1))", lineHeight: "calc(1.22 * var(--doc-scale, 1))" } : undefined}>
      <span className="min-w-0">{label}</span><span className="whitespace-nowrap tabular-nums">{signed ? formatRoundOff(value) : formatCurrency(value)}</span>
    </div>
  );

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      {quoteTemplateNotice && (
        <div role="status" aria-live="polite" className="fixed bottom-4 right-4 z-[80] max-w-sm rounded-lg bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-xl">
          {quoteTemplateNotice}
        </div>
      )}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Quotation Builder</h1>
          <p className="mt-1 text-sm text-slate-500">Prepare, track and manage client quotations</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => {
            setShowQuoteTemplates(true);
            setQuoteTemplateError("");
          }} disabled={loading} className="rounded-lg border border-amber-300 bg-white px-4 py-3 text-sm font-bold text-amber-900 transition hover:bg-amber-50 disabled:opacity-50">📋 Quote Templates ({quoteTemplates.length})</button>
          <button type="button" onClick={openNewQuotation} disabled={loading} className="rounded-lg bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50">+ New Quotation</button>
        </div>
      </header>

      <section className="space-y-5 p-5 md:p-8">
        {error && !showForm && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[
            ["All quotations", companyScopedQuotations.length, "All"],
            ["Draft", companyScopedQuotations.filter((quotation) => quotation.status === "Draft").length, "Draft"],
            ["Sent", companyScopedQuotations.filter((quotation) => quotation.status === "Sent").length, "Sent"],
            ["Accepted", companyScopedQuotations.filter((quotation) => quotation.status === "Accepted").length, "Accepted"],
          ].map(([label, value, filter]) => (
            <button key={label} type="button" aria-pressed={workflowFilter === filter} onClick={() => {
              setWorkflowFilter(filter as "All" | "Draft" | "Sent" | "Accepted");
              setListPage(1);
            }} className={`rounded-lg border px-4 py-4 text-left shadow-sm transition ${workflowFilter === filter ? "border-amber-400 bg-amber-50 ring-1 ring-amber-200" : "border-slate-200 bg-white hover:border-slate-300"}`}>
              <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
              <span className="mt-1 block text-2xl font-bold tabular-nums">{loading ? "..." : value}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
          <div>
            <h2 className="font-semibold">Quotation register</h2>
            <p className="mt-0.5 text-sm text-slate-500">{filteredQuotations.length} shown · {quotations.length} saved {quotations.length === 1 ? "quotation" : "quotations"}</p>
          </div>
          <div className="flex flex-col gap-3 sm:items-end">
            <div className="flex max-w-full flex-wrap gap-2" role="group" aria-label="Filter quotations by company">
              <button type="button" aria-pressed={selectedCompanyFilter === "ALL"} onClick={() => {
                setSelectedCompanyFilter("ALL");
                setSelectedClientFilter("");
                setListPage(1);
              }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${selectedCompanyFilter === "ALL" ? "border-amber-500 bg-amber-500 text-slate-950" : "border-slate-200 bg-white text-slate-700 hover:bg-amber-50"}`}>
                All Companies ({quotations.length})
              </button>
              {companyFilterOptions.map((option) => {
                const count = quotations.filter((quotation) => matchesCompanyFilter(quotation, option, companies)).length;
                return <button key={option.key} type="button" aria-pressed={selectedCompanyFilter === option.key} onClick={() => {
                  setSelectedCompanyFilter(option.key);
                  setSelectedClientFilter("");
                  setListPage(1);
                }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${selectedCompanyFilter === option.key ? "border-amber-500 bg-amber-500 text-slate-950" : "border-slate-200 bg-white text-slate-700 hover:bg-amber-50"}`}>
                  {option.name} ({count})
                </button>;
              })}
            </div>
            <label className="w-full sm:w-80">
              <span className="sr-only">Search quotations</span>
              <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setListPage(1); }} placeholder="Search quote no., client, ship-to, or product..." className={inputClassName} />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {(["All", "Unpaid", "Paid"] as const).map((filter) => (
                <button key={filter} type="button" aria-pressed={paymentFilter === filter} onClick={() => {
                  setPaymentFilter(filter);
                  setListPage(1);
                }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${paymentFilter === filter ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
                  {filter} ({quotationPaymentCounts[filter]})
                </button>
              ))}
              <label>
                <span className="sr-only">Filter by Client / Bank</span>
                <select aria-label="Filter by Client / Bank" value={selectedClientFilter} onChange={(event) => {
                  setSelectedClientFilter(event.target.value);
                  setListPage(1);
                }} className="max-w-56 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">
                  <option value="">All Clients ({companyScopedQuotations.length})</option>
                  {clientFilterOptions.map((option) => <option key={option.key} value={option.key}>{option.name} ({option.count})</option>)}
                </select>
              </label>
              <span className="text-xs font-semibold tabular-nums text-slate-600">Filtered Total Amount: {formatCurrency(filteredQuotationTotal)}</span>
            </div>
          </div>
        </div>

        {(selectedQuotationIds.length > 0 || quotationPdfBatchStatus) && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3" role="status" aria-live="polite">
            {selectedQuotationIds.length > 0 && <>
              <button type="button" onClick={startSelectedQuotationPdfBatch} disabled={quotationPdfBatch !== null} className="rounded-md bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                {quotationPdfBatch ? "Preparing PDFs..." : `Download Selected PDFs (${selectedQuotationIds.length})`}
              </button>
              <button type="button" onClick={() => setSelectedQuotationIds([])} disabled={quotationPdfBatch !== null} className="text-sm font-semibold text-blue-800 underline underline-offset-2 disabled:opacity-50">Clear Selection</button>
            </>}
            {quotationPdfBatchStatus && <span className="text-sm text-blue-950">{quotationPdfBatchStatus} Browser print dialogs may require Save as PDF confirmation for each document.</span>}
          </div>
        )}

        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1280px]">
              <thead className="bg-slate-50">
                <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3.5">Quotation No.</th>
                  <th className="px-4 py-3.5"><button type="button" onClick={() => { setDateSortOrder((current) => current === "latest" ? "oldest" : "latest"); setListPage(1); }} className="whitespace-nowrap hover:text-slate-900">{dateSortOrder === "latest" ? "DATE ↓ Latest" : "DATE ↑ Oldest"}</button></th>
                  <th className="px-4 py-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <label className="relative inline-flex">
                        <span className="sr-only">Choose Company filter</span>
                        <select aria-label="Choose Company filter" value={selectedCompanyFilter} onChange={(event) => {
                          setSelectedCompanyFilter(event.target.value);
                          setSelectedClientFilter("");
                          setListPage(1);
                        }} className="max-w-44 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold uppercase text-slate-700 focus:border-amber-500 focus:outline-none">
                          <option value="ALL">COMPANY ▾</option>
                          {companyFilterOptions.map((option) => <option key={option.key} value={option.key}>{option.name}</option>)}
                        </select>
                      </label>
                      {selectedCompanyOption && <button type="button" title={`Clear Company filter: ${selectedCompanyOption.name}`} onClick={() => {
                        setSelectedCompanyFilter("ALL");
                        setListPage(1);
                      }} className="max-w-52 truncate rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-200">COMPANY: {selectedCompanyOption.name} ✕</button>}
                    </div>
                  </th>
                  <th className="px-4 py-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <label className="relative inline-flex">
                        <span className="sr-only">Choose Client / Bank filter</span>
                        <select aria-label="Choose Client / Bank filter" value={selectedClientFilter || "__header__"} onChange={(event) => {
                          const value = event.target.value;
                          setSelectedClientFilter(value.startsWith("client:") ? value : "");
                          setListPage(1);
                        }} className="max-w-44 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold uppercase text-slate-700 focus:border-amber-500 focus:outline-none">
                          <option value="__header__">CLIENT ▾</option>
                          <option value="__all_clients__">All Clients ({companyScopedQuotations.length})</option>
                          {clientFilterOptions.map((option) => <option key={option.key} value={option.key}>{option.name} ({option.count})</option>)}
                        </select>
                      </label>
                      {selectedClientOption && <button type="button" title={`Clear Client filter: ${selectedClientOption.name}`} onClick={() => {
                        setSelectedClientFilter("");
                        setListPage(1);
                      }} className="max-w-52 truncate rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-200">CLIENT: {selectedClientOption.name} ×</button>}
                    </div>
                  </th>
                  <th className="px-4 py-3.5">Ship To</th>
                  <th className="px-4 py-3.5">Remark</th>
                  <th className="px-4 py-3.5 text-right">Grand Total</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>Actions</span>
                      <label className="inline-flex items-center gap-1.5 normal-case tracking-normal">
                        <input
                          type="checkbox"
                          aria-label="Select all filtered quotations"
                          checked={allFilteredQuotationsSelected}
                          disabled={quotationPdfBatch !== null || filteredQuotations.length === 0}
                          ref={(element) => {
                            if (element) element.indeterminate = someFilteredQuotationsSelected && !allFilteredQuotationsSelected;
                          }}
                          onChange={(event) => {
                            const filteredIds = filteredQuotations.map((quotation) => quotation.id);
                            setSelectedQuotationIds((current) => event.target.checked
                              ? [...new Set([...current, ...filteredIds])]
                              : current.filter((id) => !filteredIds.includes(id)));
                          }}
                          className="size-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />
                        <span className="text-[11px] font-medium">Select all</span>
                      </label>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={9} className="px-4 py-14 text-center text-sm text-slate-500">Loading quotations...</td></tr>
                ) : filteredQuotations.length === 0 ? (
                  <tr><td colSpan={9} className="px-4 py-14 text-center text-sm text-slate-500">{search || workflowFilter !== "All" || paymentFilter !== "All" || selectedClientFilter || selectedCompanyFilter !== "ALL" ? "No quotations match these filters." : "No quotations yet. Create a quotation to get started."}</td></tr>
                ) : pagedQuotations.map((quotation) => {
                  const shipTo = shipToRegisterDetails(quotation.shipTo);
                  return (
                  <tr key={quotation.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                    <td className="px-4 py-4 font-semibold text-slate-900">{quotation.quotationNumber}</td>
                    <td className="px-4 py-4 text-sm text-slate-600">{formatDate(quotation.quotationDate)}</td>
                    <td className="px-4 py-4 text-sm font-medium">{quotation.companySnapshot?.companyName || "Indian Art"}</td>
                    <td className="px-4 py-4">
                      <p className="text-sm font-semibold">{quotation.clientName}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{quotation.companyName || quotation.city || "-"}</p>
                    </td>
                    <td className="px-4 py-4">
                      {shipTo.hasData ? <>
                        <p className="text-sm font-semibold text-slate-900">{shipTo.primary}</p>
                        {shipTo.secondary && <p className="mt-0.5 text-xs text-slate-500">{shipTo.secondary}</p>}
                      </> : <p className="text-sm font-semibold text-slate-400">-</p>}
                    </td>
                    <td className="max-w-[190px] px-4 py-3">
                      {editingRemarkId === quotation.id ? (
                        <div className="space-y-1.5">
                          <textarea
                            autoFocus
                            rows={2}
                            value={remarkDraft}
                            disabled={savingRemarkId === quotation.id}
                            placeholder="Internal note (not printed)..."
                            onChange={(event) => setRemarkDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" && !event.shiftKey) {
                                event.preventDefault();
                                void saveQuotationRemark(quotation);
                              } else if (event.key === "Escape") {
                                event.preventDefault();
                                cancelQuotationRemarkEdit();
                              }
                            }}
                            className="w-full resize-y rounded border border-amber-300 px-2 py-1.5 text-xs text-slate-800 focus:border-amber-500 focus:outline-none"
                          />
                          <div className="flex items-center gap-1">
                            <button type="button" onClick={() => void saveQuotationRemark(quotation)} disabled={savingRemarkId !== null} className="rounded bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50">{savingRemarkId === quotation.id ? "Saving..." : "Save"}</button>
                            <button type="button" onClick={cancelQuotationRemarkEdit} disabled={savingRemarkId !== null} aria-label="Cancel remark editing" title="Cancel" className="rounded border border-slate-300 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100 disabled:opacity-50">✕</button>
                          </div>
                        </div>
                      ) : quotation.internalRemark?.trim() ? (
                        <button type="button" disabled={savingRemarkId !== null} onClick={() => beginQuotationRemarkEdit(quotation)} title="Click to edit internal remark (not shown in Print/PDF)" className="group flex max-w-[190px] cursor-pointer items-start gap-1.5 rounded border border-amber-200/80 bg-amber-50/70 px-2 py-1 text-left text-xs text-slate-700 hover:border-amber-400 disabled:cursor-not-allowed disabled:opacity-60">
                          <span className="line-clamp-2 min-w-0 flex-1">{quotation.internalRemark}</span>
                          <span aria-hidden="true" className="shrink-0 text-[11px] text-amber-700 opacity-70 group-hover:opacity-100">✎</span>
                        </button>
                      ) : (
                        <button type="button" disabled={savingRemarkId !== null} onClick={() => beginQuotationRemarkEdit(quotation)} className="cursor-pointer text-xs text-slate-400 hover:text-amber-700 hover:underline disabled:cursor-not-allowed disabled:opacity-60">+ Add remark</button>
                      )}
                    </td>
                    <td className="px-4 py-4 text-right text-sm font-semibold tabular-nums">{formatCurrency(quotation.grandTotal)}</td>
                    <td className="px-4 py-4"><div className="flex flex-col items-start gap-1"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass(quotation.status)}`}>{quotation.status}</span><button type="button" aria-label={quotation.paymentStatusFromInvoice ? `Quotation ${quotation.quotationNumber} is paid on its linked invoice` : `Mark quotation ${quotation.quotationNumber} ${(quotation.paymentStatus ?? "Unpaid") === "Paid" ? "unpaid" : "paid"}`} title={quotation.paymentStatusFromInvoice ? "Payment status follows the linked paid invoice" : undefined} onClick={() => void toggleQuotationPaymentStatus(quotation)} disabled={updatingPaymentQuotationId === quotation.id || quotation.paymentStatusFromInvoice} className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${(quotation.paymentStatus ?? "Unpaid") === "Paid" ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200" : "bg-amber-100 text-amber-800 hover:bg-amber-200"}`}>{updatingPaymentQuotationId === quotation.id ? "Updating..." : quotation.paymentStatus ?? "Unpaid"}</button>{quotation.convertedInvoiceNumber && <span className="text-xs text-slate-500">{quotation.convertedInvoiceNumber}</span>}</div></td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => void openQuotationDetails(quotation)} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100">View</button>
                        <button type="button" onClick={() => void beginSaveQuotationAsTemplate(quotation)} disabled={loadingTemplateSourceId !== null} className="rounded-md border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50">{loadingTemplateSourceId === quotation.id ? "Loading..." : "★ Save as Template"}</button>
                        <button type="button" onClick={() => void duplicateQuotation(quotation)} disabled={duplicatingQuotationId !== null} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{duplicatingQuotationId === quotation.id ? "Duplicating..." : "Duplicate"}</button>
                        {quotation.status === "Accepted" && !quotation.convertedInvoiceId && !quotation.convertedInvoiceNumber && <button type="button" onClick={() => void convertToInvoice(quotation)} disabled={convertingQuotationId === quotation.id} className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{convertingQuotationId === quotation.id ? "Converting..." : "Convert to Invoice / Bill"}</button>}
                        {!isConvertedOrLinked(quotation) && quotation.status !== "Accepted" && <button type="button" onClick={() => void markQuotationAccepted(quotation)} disabled={acceptingQuotationId === quotation.id} className="rounded-md border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">{acceptingQuotationId === quotation.id ? "Updating..." : "Mark Accepted"}</button>}
                        {(quotation.convertedInvoiceId || quotation.convertedInvoiceNumber) && <a href={quotation.convertedInvoiceId ? `/invoices?invoiceId=${quotation.convertedInvoiceId}` : `/invoices?invoiceNumber=${encodeURIComponent(quotation.convertedInvoiceNumber)}`} className="rounded-md border border-indigo-200 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">View Invoice{quotation.convertedInvoiceNumber ? ` · ${quotation.convertedInvoiceNumber}` : ""}</a>}
                        <button type="button" onClick={() => openEditQuotation(quotation)} className="rounded-md border border-blue-200 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50">Edit</button>
                        {isConvertedOrLinked(quotation) && <button type="button" onClick={() => void revertQuotation(quotation)} disabled={revertingQuotationId === quotation.id} className="rounded-md border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50">{revertingQuotationId === quotation.id ? "Reverting..." : "Revert to Accepted"}</button>}
                        {!isConvertedOrLinked(quotation) && <button type="button" onClick={() => void deleteQuotation(quotation)} className="rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50">Delete</button>}
                        <label className="inline-flex items-center px-1" title={`Select quotation ${quotation.quotationNumber} for PDF export`}>
                          <input
                            type="checkbox"
                            aria-label={`Select quotation ${quotation.quotationNumber}`}
                            checked={selectedQuotationIds.includes(quotation.id)}
                            disabled={quotationPdfBatch !== null}
                            onChange={(event) => setSelectedQuotationIds((current) => event.target.checked
                              ? current.includes(quotation.id) ? current : [...current, quotation.id]
                              : current.filter((id) => id !== quotation.id))}
                            className="size-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                          />
                        </label>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredQuotations.length > quotationPageSize && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
              <span>Showing {(visibleQuotationPage - 1) * quotationPageSize + 1}–{Math.min(visibleQuotationPage * quotationPageSize, filteredQuotations.length)} of {filteredQuotations.length}</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setListPage((page) => Math.max(1, page - 1))} disabled={visibleQuotationPage <= 1} className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">Previous</button>
                <span className="self-center">Page {visibleQuotationPage} of {quotationPageCount}</span>
                <button type="button" onClick={() => setListPage((page) => Math.min(quotationPageCount, page + 1))} disabled={visibleQuotationPage >= quotationPageCount} className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">Next</button>
              </div>
            </div>
          )}
        </div>
      </section>

      {showCompanyWizard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-slate-950/60 p-3 sm:p-5">
          <section aria-labelledby="quotation-wizard-title" className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden overscroll-contain rounded-xl bg-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-7">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Step {wizardStep} of 2</p>
                <h2 id="quotation-wizard-title" className="mt-0.5 text-xl font-bold">{wizardStep === 1 ? "Select Company" : "Choose Quotation Design"}</h2>
              </div>
              <button type="button" aria-label="Close selection" onClick={() => { setShowCompanyWizard(false); if (wizardReturnToForm) setShowForm(true); }} className="rounded-md px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100">×</button>
            </header>

            <div className="overflow-y-auto overscroll-contain p-5 sm:p-7">
              {wizardStep === 1 ? (
                <div className="mx-auto max-w-2xl space-y-5">
                  <p className="text-sm text-slate-600">Choose which company will issue this quotation. Its current profile will be saved with the quotation.</p>
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-700">Company</span>
                    <select value={wizardCompanyId} onChange={(event) => {
                      setWizardCompanyId(event.target.value);
                      const company = companies.find((entry) => String(entry.id) === event.target.value) ?? null;
                      const companyLetterheadSettings = letterheadSettingsForCompany(company, wizardTemplateId === "custom-letterhead");
                      setWizardLetterheadSettings(wizardTemplateId === "custom-letterhead"
                        ? customLetterheadDocumentSettings(companyLetterheadSettings)
                        : companyLetterheadSettings);
                    }} className={inputClassName}>
                      <option value="">Select an active company</option>
                      {companies.filter((company) => company.active).map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}
                    </select>
                  </label>
                  {companies.find((company) => String(company.id) === wizardCompanyId) && (() => {
                    const company = companies.find((entry) => String(entry.id) === wizardCompanyId)!;
                    return <div className="flex items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                      {company.logo ? <Image src={company.logo} alt="" width={80} height={56} unoptimized className="h-14 w-20 rounded border border-slate-200 bg-white object-contain p-2" /> : <span className="flex h-14 w-20 items-center justify-center rounded border border-slate-200 bg-white text-sm font-bold text-slate-500">{company.code}</span>}
                      <div className="min-w-0"><p className="font-semibold">{company.companyName}</p><p className="mt-0.5 text-sm text-slate-600">{company.taglineBusinessType || "Company profile"}</p><p className="mt-1 text-xs text-slate-500">{[company.city, company.state].filter(Boolean).join(", ") || "No location added"}{company.gstin ? ` · GSTIN ${company.gstin}` : ""}</p></div>
                    </div>;
                  })()}
                  <a href="/companies" className="inline-flex rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">+ Add New Company</a>
                </div>
              ) : (
                <div>
                  <p className="mb-4 text-sm text-slate-600">Select a design. You can change this later while building the quotation.</p>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {availableQuotationTemplates.map((template) => {
                      const selected = wizardTemplateId === template.id;
                      return <button key={template.id} type="button" aria-pressed={selected} onClick={() => {
                        setWizardTemplateId(template.id);
                        if (template.id === "custom-letterhead") {
                          const company = companies.find((entry) => String(entry.id) === wizardCompanyId);
                          setWizardLetterheadSettings((current) => customLetterheadDocumentSettings({
                            ...current,
                            letterheadImage: current.letterheadImage || company?.letterheadImage || "",
                            letterheadTopMarginMm: company?.letterheadTopMarginMm,
                            continuationTopMarginMm: company?.continuationTopMarginMm,
                            letterheadBottomMarginMm: company?.letterheadBottomMarginMm,
                            showSealOnLetterhead: company?.showSealOnLetterhead,
                            letterheadSealPosition: company?.letterheadSealPosition,
                          }));
                        }
                      }} className={`rounded-lg border p-3 text-left transition ${selected ? "border-amber-500 bg-amber-50 ring-2 ring-amber-200" : "border-slate-200 hover:border-slate-400"}`}>
                        <div className="mb-3 rounded shadow-sm"><DocumentTemplateThumbnail template={template} title="Quotation" /></div>
                        <h3 className="text-sm font-bold">{template.name}</h3>
                        <p className="mt-1 min-h-10 text-xs leading-5 text-slate-500">{template.description}</p>
                        <span className={`mt-2 inline-flex rounded-md px-2.5 py-1.5 text-xs font-semibold ${selected ? "bg-amber-500 text-slate-950" : "bg-slate-100 text-slate-700"}`}>{selected ? "Selected" : "Select template"}</span>
                      </button>;
                    })}
                  </div>
                  {wizardTemplateId === "custom-letterhead" && (
                    <DocumentLetterheadTemplateControls
                      settings={wizardLetterheadSettings}
                      onChange={setWizardLetterheadSettings}
                    />
                  )}
                  {error && <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
                </div>
              )}
            </div>

            <WorkflowNavigation
              backLabel={wizardStep === 1 ? "Cancel" : "Back"}
              onBack={() => wizardStep === 1
                ? (setShowCompanyWizard(false), wizardReturnToForm && setShowForm(true))
                : setWizardStep(1)}
              nextLabel={wizardStep === 1 ? "Choose Design" : "Continue to Quotation"}
              nextDisabled={wizardStep === 1 && (!wizardCompanyId || !companies.some((company) => company.active && String(company.id) === wizardCompanyId))}
              onNext={() => wizardStep === 1 ? setWizardStep(2) : continueWithCompanyAndTemplate()}
            />
          </section>
        </div>
      )}

      {showForm && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto overscroll-contain bg-slate-950/60 p-2 sm:p-5"
          onClick={(event) => {
            if (event.target === event.currentTarget && !saving && !annexureUploadBusy) setShowForm(false);
          }}
        >
          <form onSubmit={saveQuotation} onClick={(event) => event.stopPropagation()} className="flex max-h-[92dvh] w-[96vw] max-w-7xl flex-col overflow-hidden overscroll-contain rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-7">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">{editingId === null ? "New document" : "Update document"}</p>
                <h2 className="mt-0.5 text-xl font-bold">{editingId === null ? "Create Quotation" : `Edit ${form.quotationNumber}`}</h2>
              </div>
              <button type="button" onClick={() => setShowForm(false)} disabled={saving || annexureUploadBusy} aria-label="Close quotation form" className="rounded-md px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50">×</button>
            </div>

            <div className="space-y-6 overflow-y-auto overscroll-contain p-4 sm:p-6">
              {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  {form.companySnapshot?.logo ? <Image src={form.companySnapshot.logo} alt="" width={64} height={44} unoptimized className="h-11 w-16 rounded border border-slate-200 bg-white object-contain p-1" /> : <span className="flex h-11 w-16 items-center justify-center rounded border border-slate-200 bg-white text-xs font-bold text-slate-500">{form.companySnapshot?.code || "CO"}</span>}
                  <div className="min-w-0"><p className="truncate text-sm font-semibold">{form.companySnapshot?.companyName || "Select company"}</p><p className="mt-0.5 truncate text-xs text-slate-500">{availableQuotationTemplates.find((template) => template.id === form.templateId)?.name || "Quotation design"}</p></div>
                </div>
                <button type="button" onClick={openCompanyWizard} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold hover:bg-slate-100">Change Company / Design</button>
              </div>
              <section>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-800">Quotation details</h3>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Quotation Number *</span>
                    <input required value={form.quotationNumber} onChange={(event) => setForm((current) => ({ ...current, quotationNumber: event.target.value }))} className={inputClassName} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Quotation Date *</span>
                    <input required type="date" value={form.quotationDate} onChange={(event) => setForm((current) => ({ ...current, quotationDate: event.target.value }))} className={inputClassName} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Valid Until</span>
                    <input type="date" value={form.validUntil} onChange={(event) => setForm((current) => ({ ...current, validUntil: event.target.value }))} className={inputClassName} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Status</span>
                    <select value={form.status} disabled={form.status.toLowerCase() === "converted" || Boolean(form.convertedInvoiceId || form.convertedInvoiceNumber)} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as QuotationStatus }))} className={inputClassName}>
                      {form.status === "Converted" && <option value="Converted" disabled>Converted</option>}
                      {statusOptions.map((status) => <option key={status}>{status}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Tax treatment</span>
                    <select value={form.taxMode} onChange={(event) => setForm((current) => ({ ...current, taxMode: event.target.value as TaxMode }))} className={inputClassName}>
                      <option value="local">Local: CGST + SGST</option>
                      <option value="interstate">Interstate: IGST</option>
                      <option value="without-gst">Without GST</option>
                    </select>
                  </label>
                  <label className="block sm:col-span-2 lg:col-span-4">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Description</span>
                    <textarea rows={2} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} className={inputClassName} />
                  </label>
                </div>
              </section>

              <section className="border-t border-slate-200 pt-5">
                <h3 className="mb-3 text-sm font-bold text-slate-800">Bill to</h3>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(250px,0.8fr)_1.2fr]">
                  <div>
                    <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">Select Client *</span>
                    <select required value={form.clientId} onChange={(event) => {
                      if (event.target.value === "__add_new_client__") {
                        setClientCreateOpen(true);
                        return;
                      }
                      selectClient(event.target.value);
                    }} className={inputClassName}>
                      <option value="">Choose a client</option>
                      <option value="__add_new_client__">+ Add New Client</option>
                      {form.clientId && !clients.some((client) => String(client.id) === form.clientId) && <option value={form.clientId}>{form.clientName} (saved snapshot)</option>}
                      {clients.filter((client) => client.active !== false).map((client) => (
                        <option key={client.id} value={client.id}>{client.name}{client.companyName ? ` · ${client.companyName}` : ""}</option>
                      ))}
                    </select>
                    </label>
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
                          {label}<input type={field === "email" ? "email" : "text"} value={clientDraft[field]} onChange={(event) => setClientDraft((current) => ({ ...current, [field]: event.target.value }))} className={`${inputClassName} mt-1 px-2 py-1.5 text-xs`} />
                        </label>)}
                      </div>
                      <button type="button" onClick={() => void createClient()} disabled={savingClient || !clientDraft.name.trim()} className="mt-2 rounded-md bg-amber-400 px-3 py-1.5 text-xs font-semibold disabled:opacity-50">{savingClient ? "Saving..." : "Save & Select Client"}</button>
                    </div>}
                  </div>
                  <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Client / Company</p>
                      <p className="mt-1 text-sm font-semibold">{form.clientName || "Select a client"}{form.companyName ? ` · ${form.companyName}` : ""}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Contact</p>
                      <p className="mt-1 text-sm">{form.contactPerson || "-"} {form.mobile ? `· ${form.mobile}` : ""}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Billing Address</p>
                      <p className="mt-1 text-sm">{[form.billingAddress, form.city, form.state, form.pincode].filter(Boolean).join(", ") || "-"}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Email / GSTIN</p>
                      <p className="mt-1 break-words text-sm">{form.email || "-"}{form.gstin ? ` · ${form.gstin}` : ""}</p>
                    </div>
                  </div>
                </div>
              </section>

              <section className="border-t border-slate-200 pt-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span aria-hidden="true" className="text-sm text-slate-400">✎</span>
                      <input
                        aria-label="Ship To heading"
                        value={form.shipToLabel ?? "Ship To"}
                        onChange={(event) => setForm((current) => ({ ...current, shipToLabel: event.target.value }))}
                        placeholder="Ship To (click to rename, e.g. MAAL DIYA, Consignee...)"
                        className="min-w-0 rounded-md border border-slate-300 px-2 py-1 text-sm font-bold text-slate-800 hover:border-amber-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-100"
                      />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">Click heading to rename (e.g. MAAL DIYA, Consignee, Site Address)</p>
                    <p className="mt-0.5 text-xs text-slate-500">Delivery destination for this quotation.</p>
                  </div>
                </div>
                <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                  <label className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 text-xs font-medium text-slate-600">
                    <span className="whitespace-nowrap">Saved Branches / Sites</span>
                    <select aria-label="Saved Branches / Sites" value="" onChange={(event) => {
                      const branch = sortedShipToBranchHints[Number(event.target.value) - 1];
                      if (branch) applyShipToBranch(branch);
                    }} className={`${inputClassName} min-w-0 py-2 text-xs`}>
                      <option value="">Select saved branch / site ({sortedShipToBranchHints.length})...</option>
                      {sortedShipToBranchHints.map((branch, index) => (
                        <option key={`${branch.name}-${branch.address}-${index}`} value={String(index + 1)}>
                          {branch.name || branch.companyName || branch.address || "Unnamed branch"}{branch.city ? ` · ${branch.city}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setSameAsBillTo(true)} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Same as Bill To</button>
                    <button type="button" onClick={clearShipToBranch} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">+ New Branch / Clear</button>
                  </div>
                </div>
                {branchHistoryError && <p role="status" className="mb-3 text-xs text-amber-700">{branchHistoryError}</p>}
                {form.shipToSameAsBillTo ? (
                  <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                    <div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Ship To Name / Company</p><p className="mt-1 text-sm font-semibold">{form.shipTo.name || "Select a client"}{form.shipTo.companyName ? ` · ${form.shipTo.companyName}` : ""}</p></div>
                    <div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Contact / Mobile</p><p className="mt-1 text-sm">{form.shipTo.contactPerson || "-"}{form.shipTo.mobile ? ` · ${form.shipTo.mobile}` : ""}</p></div>
                    <div className="sm:col-span-2"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Full Address</p><p className="mt-1 text-sm">{[form.shipTo.address, form.shipTo.city, form.shipTo.state, form.shipTo.pincode].filter(Boolean).join(", ") || "-"}</p></div>
                    <div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Email / GSTIN</p><p className="mt-1 text-sm">{form.shipTo.email || "-"}{form.shipTo.gstin ? ` · ${form.shipTo.gstin}` : ""}</p></div>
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
                    ] as Array<[string, keyof ShipToDetails]>).map(([label, field]) => (
                      <label key={field} className="block">
                        <span className="mb-1 block text-xs font-semibold text-slate-700">{label}</span>
                        <input value={form.shipTo[field]} onChange={(event) => updateShipTo(field, event.target.value)} className={inputClassName} />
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
                    <label className="block sm:col-span-2 lg:col-span-3">
                      <span className="mb-1 block text-xs font-semibold text-slate-700">Full Address</span>
                      <textarea rows={2} value={form.shipTo.address} onChange={(event) => updateShipTo("address", event.target.value)} className={inputClassName} />
                    </label>
                  </div>
                )}
              </section>

              <section className="border-t border-slate-200 pt-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Items &amp; services</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Choose a product to load its description, unit, selling rate and GST.</p>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <AllItemsFontControls items={form.items} onApplyFontSize={applyAllItemFontSize} />
                    <DocumentColumnSettingsButton {...columnSettings} companyId={Number(form.companyId) || 0} />
                    <button type="button" onClick={() => setForm((current) => ({ ...current, items: [...current.items, createEmptyItem(Date.now() + current.items.length)] }))} className="shrink-0 rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50">+ Add Item</button>
                  </div>
                </div>
                <DocumentItemTable
                  layout={columnSettings.layout}
                  items={form.items}
                  products={products}
                  currency={formatCurrency}
                  documentType="quotation"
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
                        createEmptyItem(newItemId),
                        ...current.items.slice(itemIndex + 1),
                      ],
                    };
                  })}
                  globalDiscountPercent={Number(form.discountPercent) || 0}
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
                  <button type="button" onClick={() => setForm((current) => ({ ...current, items: [...current.items, createEmptyItem(Date.now() + current.items.length)] }))} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50">+ Add Item</button>
                </div>
                {productCreateItemId !== null && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 p-4">
                  <div className="mb-3 flex items-center justify-between"><div><h4 className="text-sm font-bold">Create Product / Item</h4><p className="text-xs text-slate-500">Saved to Product Master and selected in this row.</p></div><button type="button" aria-label="Close new item panel" onClick={() => setProductCreateItemId(null)} className="text-xl leading-none text-slate-500">×</button></div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="text-xs font-semibold">Item Name *<input value={productDraft.name} onChange={(event) => setProductDraft((current) => ({ ...current, name: event.target.value }))} className={`${inputClassName} mt-1`} /></label>
                    <label className="text-xs font-semibold">Category / Group<input value={productDraft.category} onChange={(event) => setProductDraft((current) => ({ ...current, category: event.target.value }))} className={`${inputClassName} mt-1`} /></label>
                    <label className="text-xs font-semibold">Unit<select value={productDraft.unit} onChange={(event) => setProductDraft((current) => ({ ...current, unit: event.target.value }))} className={`${inputClassName} mt-1`}>{documentUnitOptions.map((unit) => <option key={unit}>{unit}</option>)}</select></label>
                    <label className="text-xs font-semibold">Selling Rate<input type="number" min="0" step="0.01" value={productDraft.salesRate} onChange={(event) => setProductDraft((current) => ({ ...current, salesRate: Number(event.target.value) || 0 }))} className={`${inputClassName} mt-1`} /></label>
                    <label className="text-xs font-semibold">GST %<input type="number" min="0" max="100" step="0.01" value={productDraft.gst} onChange={(event) => setProductDraft((current) => ({ ...current, gst: Number(event.target.value) || 0 }))} className={`${inputClassName} mt-1`} /></label>
                    <label className="text-xs font-semibold">HSN / SAC<input value={productDraft.hsn} onChange={(event) => setProductDraft((current) => ({ ...current, hsn: event.target.value }))} className={`${inputClassName} mt-1`} /></label>
                    <label className="text-xs font-semibold sm:col-span-2">Description<textarea rows={2} value={productDraft.description} onChange={(event) => setProductDraft((current) => ({ ...current, description: event.target.value }))} className={`${inputClassName} mt-1`} /></label>
                  </div>
                  <button type="button" onClick={() => void createProductForItem()} disabled={savingProduct || !productDraft.name.trim()} className="mt-3 rounded-md bg-amber-400 px-3 py-2 text-xs font-semibold disabled:opacity-50">{savingProduct ? "Saving..." : "Save & Select Item"}</button>
                </div>}
              </section>

              <section className="grid grid-cols-1 gap-5 border-t border-slate-200 pt-5 lg:grid-cols-[1fr_340px]">
                <div className="space-y-4">
                  <label className="block max-w-xs">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Discount (%)</span>
                    <input type="number" min="0" max="100" step="0.01" value={form.discountPercent} onChange={(event) => setForm((current) => ({ ...current, discountPercent: event.target.value }))} className={inputClassName} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Notes</span>
                    <textarea rows={2} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} className={inputClassName} />
                  </label>
                  <div className="flex flex-col gap-2">
                    <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                      <input type="checkbox" checked={form.showGstInPrint !== false} onChange={(event) => setForm((current) => ({ ...current, showGstInPrint: event.target.checked }))} className="h-4 w-4 accent-amber-500" />
                      Show Subtotal, GST &amp; Grand Total in Print / PDF
                    </label>
                    <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                      <input type="checkbox" checked={form.showPageNumbers} onChange={(event) => setForm((current) => ({ ...current, showPageNumbers: event.target.checked }))} className="h-4 w-4 accent-amber-500" />
                      Show Page Numbers (Page 1 of X) in Print / PDF
                    </label>
                    <label className="flex items-start gap-2 text-sm font-medium text-slate-700">
                      <input type="checkbox" checked={form.repeatPartyOnAllPages} onChange={(event) => setForm((current) => ({ ...current, repeatPartyOnAllPages: event.target.checked }))} className="mt-0.5 h-4 w-4 accent-amber-500" />
                      <span>
                        <span className="block">Repeat Bill To &amp; Ship To on all pages</span>
                        <span className="block text-xs font-normal text-slate-500">Unchecked = 1st page only</span>
                      </span>
                    </label>
                  </div>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Terms &amp; Conditions</span>
                    <ItemDescriptionEditor
                      value={form.terms}
                      onChange={(terms) => setForm((current) => ({ ...current, terms }))}
                      descriptionFontSize={form.termsFontSize}
                      onDescriptionFontSizeChange={(termsFontSize) => setForm((current) => ({ ...current, termsFontSize }))}
                      fontSizeMin={7}
                      fontSizeMax={12}
                      editorLabel="Terms & Conditions"
                      placeholder="Add terms and conditions..."
                    />
                  </label>
                  <section className="rounded-lg border border-slate-200 bg-white p-3" aria-labelledby="quotation-annexure-title">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        aria-expanded={isAnnexureOpen}
                        aria-controls="quotation-annexure-content"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setIsAnnexureOpen((open) => !open);
                        }}
                        className="text-left text-sm font-semibold text-slate-800"
                      >
                        <span id="quotation-annexure-title">Product Photos / Reference Annexure</span>{" "}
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
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{form.annexurePhotos?.length ?? 0} photos attached</span>
                    </div>
                    <div id="quotation-annexure-content" hidden={!isAnnexureOpen} className="mt-3 space-y-3">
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
                      {(form.annexurePhotos ?? []).length > 0 && <div className="grid gap-3 sm:grid-cols-2">
                        {(form.annexurePhotos ?? []).map((photo, index) => (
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
                          checked={form.useLetterheadOnAnnexure === true}
                          disabled={!form.letterheadSettings?.letterheadImage}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) => setForm((current) => ({ ...current, useLetterheadOnAnnexure: event.target.checked }))}
                          className="mt-0.5 h-4 w-4 accent-amber-500"
                        />
                        <span>Apply Company Letterhead background on Photo Annexure page{!form.letterheadSettings?.letterheadImage && <span className="block font-normal text-slate-500">Select a company with a letterhead image to enable this option.</span>}</span>
                      </label>
                    </div>
                  </section>
                </div>
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
                  {renderSummaryRow("Subtotal", totals.subtotal)}
                  {totals.discountAmount > 0 && renderSummaryRow(`Discount (${Number(form.discountPercent || 0)}%)`, -totals.discountAmount)}
                  {form.taxMode !== "without-gst" && <div className="border-t border-slate-200 pt-3">
                    {form.taxMode === "local" ? (
                      <div className="space-y-2">
                        {renderSummaryRow("CGST", totals.cgst)}
                        {renderSummaryRow("SGST", totals.sgst)}
                      </div>
                    ) : renderSummaryRow("IGST", totals.igst)}
                  </div>}
                  <label className="flex items-center gap-2 border-t border-slate-200 pt-3 text-sm font-semibold text-slate-700">
                    <input type="checkbox" checked={form.enableRoundOff !== false} onChange={(event) => setForm((current) => ({ ...current, enableRoundOff: event.target.checked }))} className="h-4 w-4 rounded border-slate-300 accent-amber-500" />
                    Round Off to Nearest ₹1 (Round Figure)
                  </label>
                  {renderSummaryRow("Round Off", totals.roundOff, false, undefined, false, true)}
                  {renderSummaryRow("Grand Total", totals.grandTotal, true)}
                </div>
              </section>
            </div>

            <footer className="flex flex-wrap justify-end gap-3 border-t border-slate-200 px-5 py-4 sm:px-7">
              <button type="button" onClick={() => setShowForm(false)} disabled={saving || annexureUploadBusy} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={saving || annexureUploadBusy} className="rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">{saving ? "Saving..." : annexureUploadBusy ? "Compressing photos..." : editingId === null ? "Save Quotation" : "Update Quotation"}</button>
            </footer>
          </form>
        </div>
      )}

      {showQuoteTemplates && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-5" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowQuoteTemplates(false);
        }}>
          <section role="dialog" aria-modal="true" aria-labelledby="quote-templates-heading" className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div><h2 id="quote-templates-heading" className="text-lg font-bold">Quote Templates</h2><p className="text-xs text-slate-500">{quoteTemplates.length} reusable templates</p></div>
              <button type="button" onClick={() => setShowQuoteTemplates(false)} aria-label="Close quote templates" className="rounded-md px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100">×</button>
            </header>
            <div className="flex flex-wrap gap-2 border-b border-slate-200 p-4">
              <input aria-label="Search quote templates" value={quoteTemplateSearch} onChange={(event) => setQuoteTemplateSearch(event.target.value)} placeholder="Search templates..." className="min-w-[220px] flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm" />
              <select aria-label="Filter templates by category" value={quoteTemplateCategory} onChange={(event) => setQuoteTemplateCategory(event.target.value as "All" | QuoteTemplateCategory)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
                <option value="All">All Categories</option>
                {quoteTemplateCategories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </div>
            {quoteTemplateError && <p role="alert" className="mx-4 mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{quoteTemplateError}</p>}
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {filteredQuoteTemplates.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500">{quoteTemplateSearch || quoteTemplateCategory !== "All" ? "No templates match your filters." : "No quote templates saved yet. Use “★ Save as Template” on a quotation to create one."}</p>
              ) : filteredQuoteTemplates.map((template) => {
                const templateTotal = calculateTotals(template.items, String(template.discountPercent), template.taxMode).grandTotal;
                return (
                  <article key={template.id} className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-slate-900">{template.templateName}</h3><span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">{template.templateCategory}</span></div>
                      <p className="mt-1 text-xs text-slate-500">{template.items.length} {template.items.length === 1 ? "item" : "items"} · Default total {formatCurrency(templateTotal)} · {template.companyName || "Company"}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button type="button" onClick={() => void useQuoteTemplate(template)} className="rounded-md bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300">Use Template</button>
                      <button type="button" title={`Download PDF for ${template.templateName}`} onClick={() => void exportQuoteTemplatePdf(template)} className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-50">
                        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                          <path d="M5 2.75h6l4 4v10.5H5z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                          <path d="M11 2.75v4h4M10 9v5m0 0-2-2m2 2 2-2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        Download PDF
                      </button>
                      <button type="button" title={`Share ${template.templateName} on WhatsApp`} onClick={() => void exportQuoteTemplatePdf(template, true)} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                          <path d="M3 16.8 4 13.5A7.2 7.2 0 1 1 6.7 16z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                          <path d="M7.4 7.2c.2-.4.4-.4.7-.4h.3c.2 0 .3.1.4.4l.5 1.2c.1.2 0 .4-.1.6l-.4.5c-.1.1-.2.3 0 .5.3.5.8 1 1.3 1.3.2.1.4.1.5 0l.6-.7c.1-.2.3-.2.5-.1l1.2.6c.2.1.3.2.3.4 0 .3-.2.8-.5 1.1-.4.4-.9.6-1.4.5-1-.2-2.2-.8-3.2-1.8-1-1-1.6-2.2-1.8-3.2-.1-.4.2-.9.6-1.3z" fill="currentColor" />
                        </svg>
                        Share on WhatsApp
                      </button>
                      <button type="button" onClick={() => void deleteQuoteTemplate(template)} className="rounded-md border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50">Delete Template</button>
                    </div>
                  </article>
                );
              })}
            </div>
            <footer className="border-t border-slate-200 px-4 py-3 text-right"><button type="button" onClick={() => setShowQuoteTemplates(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50">Close</button></footer>
          </section>
        </div>
      )}

      {quotationToTemplate && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={saveQuotationTemplate} className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-2xl">
            <div><h2 className="text-lg font-bold">Save as Quote Template</h2><p className="mt-1 text-xs text-slate-500">This creates a separate reusable copy. The original quotation will not be changed.</p></div>
            {quoteTemplateError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{quoteTemplateError}</p>}
            <label className="block text-xs font-semibold text-slate-700">Template Name
              <input required maxLength={120} autoFocus value={templateNameDraft} onChange={(event) => setTemplateNameDraft(event.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal" placeholder="e.g. P4 Outdoor LED Screen Full Package" />
            </label>
            <label className="block text-xs font-semibold text-slate-700">Category
              <select value={templateCategoryDraft} onChange={(event) => setTemplateCategoryDraft(event.target.value as QuoteTemplateCategory)} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
                {quoteTemplateCategories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={savingQuoteTemplate} onClick={() => setQuotationToTemplate(null)} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={savingQuoteTemplate || !templateNameDraft.trim()} className="rounded-md bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50">{savingQuoteTemplate ? "Saving..." : "Save Template"}</button>
            </div>
          </form>
        </div>
      )}

      {selectedQuotation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-slate-950/60 p-3 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) { setSelectedQuotation(null); setLiveQuotationCalibration(null); } }}>
          <article
            className="max-h-[92dvh] w-full overflow-auto overscroll-contain rounded-xl bg-white shadow-2xl"
            style={{ maxWidth: "210mm" }}
          >
            {!isTemporaryTemplatePreview && <section data-print-exclude className="print:hidden space-y-3 border-b border-slate-200 px-5 py-4 sm:px-7">
              <label className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
                <span>Design Format</span>
                <select
                  aria-label="Design Format"
                  value={availableTemplateId(selectedQuotation.templateId)}
                  onChange={(event) => {
                    const templateId = event.target.value as QuotationTemplateId;
                    setSelectedQuotation((current) => current ? { ...current, templateId } : current);
                    setPreviewSettingsNotice("");
                  }}
                  className="min-w-60 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {availableQuotationTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
                </select>
              </label>
              <div className="flex flex-wrap gap-2" aria-label="Quick design formats">
                {availableQuotationTemplates.filter((template) => ["executive-striped", "royal-bank-ledger", "clean-modern-boxed"].includes(template.id)).map((template) => (
                  <button key={template.id} type="button" aria-pressed={availableTemplateId(selectedQuotation.templateId) === template.id} onClick={() => {
                    setSelectedQuotation((current) => current ? { ...current, templateId: template.id } : current);
                    setPreviewSettingsNotice("");
                  }} className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold ${selectedQuotation.templateId === template.id ? "border-teal-700 bg-teal-50 text-teal-900" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                    {template.name}
                  </button>
                ))}
              </div>
            </section>}
            <DocumentPreviewPaper
              kind="quotation"
              documentNumber={selectedQuotation.quotationNumber}
              fontSettings={normalizeDocumentFontSettings(selectedQuotation.fontSettings)}
              tallyGSTStandard={isSelectedQuotationTallyGST}
              customLetterheadOverlay={selectedQuotationLetterheadMode}
              hideTaxSummary={selectedQuotation.showGstInPrint === false}
              roundOff={selectedQuotation.roundOff ?? 0}
              shipToLabel={customShipToHeading}
              repeatPartyOnAllPages={selectedQuotation.repeatPartyOnAllPages === true}
              flattenPageOneOnlyFragments={isSelectedQuotationStandardTemplate}
              showPageNumbers={selectedQuotation.showPageNumbers !== false}
              annexurePhotos={selectedQuotation.annexurePhotos ?? []}
              annexureQuotationNumber={selectedQuotation.quotationNumber}
              annexureClientName={selectedQuotation.clientName}
              annexureLetterheadImage={selectedQuotationLetterheadSettings.letterheadImage}
              annexureLetterheadSettings={selectedQuotationLetterheadSettings}
              useLetterheadOnAnnexure={selectedQuotation.useLetterheadOnAnnexure ?? Boolean(selectedQuotationLetterheadSettings.letterheadImage)}
              forcePaginationMeasurement={fittingQuotationToOnePage}
              calibrationApiRef={quotationCalibrationApiRef}
              isDraggingCalibrationRef={isDraggingQuotationCalibrationRef}
              onPageCountChange={(pageCount, contentScalePercent, contentDensityPercent, measurementVersion) => setQuotationPreviewPagination({
                documentId: selectedQuotation.id,
                pageCount,
                contentScalePercent,
                contentDensityPercent,
                measurementVersion,
              })}
              letterheadSettings={selectedQuotationLetterheadMode ? selectedQuotationLetterheadSettings : {
                ...selectedQuotationLetterheadSettings,
                letterheadImage: "",
                letterheadTopMarginMm: isSelectedQuotationTallyGST
                  ? selectedQuotationLetterheadSettings.letterheadTopMarginMm
                  : 0,
                letterheadBottomMarginMm: isSelectedQuotationTallyGST
                  ? selectedQuotationLetterheadSettings.letterheadBottomMarginMm
                  : 0,
              }}
              className={selectedQuotationTemplate.layout === "tally-classic" ? "border border-slate-200" : selectedQuotationTemplate.layout === "elegant-gold" ? "border border-amber-700 font-serif" : ""}
              style={{ fontFamily: selectedQuotationTemplate.layout === "elegant-gold" ? "Georgia, serif" : undefined }}
            >
            {isSelectedQuotationTallyGST ? (
              <header data-document-page-header className="relative">
                <TallyGSTStandardHeader
                  title="QUOTATION"
                  isInvoice={false}
                />
                <div data-document-page-one-only data-print-exclude className="px-2 py-1" />
              </header>
            ) : <header
              data-document-page-header
              data-document-font-section="header"
              className={selectedQuotationLetterheadMode
                ? "relative h-0 border-0 p-0"
                : isSelectedQuotationStandardTemplate
                  ? `relative bg-white px-5 sm:px-7 ${selectedQuotationTemplate.layout === "modern" ? "py-2" : "py-4"} ${selectedQuotationTemplate.layout === "classic" || selectedQuotationTemplate.layout === "modern" ? "border-b-0" : "border-b-2"}`
                  : `flex flex-wrap items-start justify-between gap-4 border-b px-5 py-5 sm:px-7 ${
                selectedQuotationTemplate.layout === "premium-dark" ? "text-white" :
                selectedQuotationTemplate.layout === "bold-header" ? "text-white" :
                selectedQuotationTemplate.layout === "tally-classic" ? "bg-stone-50" :
                selectedQuotationTemplate.layout === "minimal" ? "border-slate-100" :
                "border-slate-200"
              }`}
              style={selectedQuotationLetterheadMode ? undefined : isSelectedQuotationStandardTemplate ? {
                fontFamily: normalizeDocumentFontSettings(selectedQuotation.fontSettings).header,
                paddingLeft: `var(--doc-left-padding-mm, ${selectedQuotationHorizontalMarginMm}mm)`,
                paddingRight: `var(--doc-right-padding-mm, ${selectedQuotationRightMarginMm}mm)`,
                borderBottomColor: "transparent",
                backgroundColor: "#fff",
              } : {
                fontFamily: normalizeDocumentFontSettings(selectedQuotation.fontSettings).header,
                paddingLeft: `var(--doc-left-padding-mm, ${selectedQuotationHorizontalMarginMm}mm)`,
                paddingRight: `var(--doc-right-padding-mm, ${selectedQuotationRightMarginMm}mm)`,
                backgroundColor: ["premium-dark", "bold-header"].includes(selectedQuotationTemplate.layout) ? selectedQuotationTemplate.accent : undefined,
                borderTop: selectedQuotationTemplate.layout === "indian-business"
                  ? "5px solid transparent"
                  : selectedQuotationTemplate.layout === "elegant-gold" ? `1px solid ${selectedQuotationTemplate.accent}`
                    : undefined,
                borderImage: selectedQuotationTemplate.layout === "indian-business" ? "linear-gradient(to right,#ff9933 33%,#f8fafc 33%,#f8fafc 66%,#138808 66%) 1" : undefined,
              }}
            >
              {isSelectedQuotationStandardTemplate ? (
                ["classic", "modern"].includes(selectedQuotationTemplate.layout) ? (
                <div data-document-page-one-only className={`flex w-full flex-col ${
                  selectedQuotationTemplate.layout === "modern"
                    ? "gap-1 items-start text-left"
                    : "gap-0 items-center text-center"
                }`}>
                  <div className={`flex flex-col ${
                    selectedQuotationTemplate.layout === "modern"
                      ? "w-full items-start text-left"
                      : "items-center text-center"
                  }`}>
                    {resolvedLogoUrl && <img src={resolvedLogoUrl} alt={selectedQuotationCompanyDetails?.companyName || "Company logo"} loading="eager" decoding="sync" className="mb-2 h-14 w-auto max-w-[120px] object-contain" />}
                    <h1 className="break-words text-[16px] font-extrabold uppercase leading-tight tracking-wide text-slate-900">{selectedQuotationCompanyDetails?.companyName || "Indian Art"}</h1>
                    <div className="mt-1 space-y-0.5 text-[11px] leading-[1.35] text-slate-700">
                      <div>{formatCompanyAddress(selectedQuotationCompanyDetails) || "-"}</div>
                      <p>Mob.: {selectedQuotationCompanyDetails?.mobile || "-"} | Email: {selectedQuotationCompanyDetails?.email || "-"}</p>
                      <p>GSTIN: {stripRepeatedGstinPrefix(selectedQuotationCompanyDetails?.gstin) || "-"} | PAN: {selectedQuotationCompanyDetails?.pan || "-"}</p>
                    </div>
                  </div>
                </div>
                ) : (
                <div data-document-page-one-only className={`grid w-full gap-4 ${
                  selectedQuotationTemplate.layout === "modern"
                    ? "grid-cols-[minmax(0,1.25fr)_minmax(180px,.75fr)] items-start [&>div:last-child]:text-left"
                    : selectedQuotationTemplate.layout === "premium-dark"
                      ? "grid-cols-[minmax(0,1fr)_220px] items-end [&>div:last-child]:text-right"
                      : selectedQuotationTemplate.layout === "minimal"
                        ? "grid-cols-[minmax(0,1.5fr)_auto] items-start [&>div:last-child]:text-right"
                        : selectedQuotationTemplate.layout === "indian-business"
                          ? "grid-cols-[220px_minmax(0,1fr)] items-center [&>div:first-child]:order-2 [&>div:last-child]:order-1 [&>div:last-child]:text-left"
                          : selectedQuotationTemplate.layout === "bold-header"
                            ? "grid-cols-[1fr_1fr] items-center [&>div:first-child]:text-right [&>div:last-child]:text-left"
                            : selectedQuotationTemplate.layout === "elegant-gold"
                              ? "grid-cols-[minmax(0,1.2fr)_minmax(210px,.8fr)] items-center [&>div:last-child]:text-right"
                              : selectedQuotationTemplate.layout === "simple-gst"
                                ? "grid-cols-[minmax(0,.75fr)_minmax(0,1.25fr)] items-center [&>div:first-child]:order-2 [&>div:last-child]:order-1 [&>div:first-child]:text-right"
                                : selectedQuotationTemplate.layout === "executive-striped"
                                  ? "grid-cols-[minmax(0,1fr)_260px] items-center [&>div:last-child]:rounded-lg [&>div:last-child]:border [&>div:last-child]:px-3 [&>div:last-child]:py-2"
                                  : selectedQuotationTemplate.layout === "royal-bank-ledger"
                                    ? "grid-cols-[260px_minmax(0,1fr)] items-center [&>div:first-child]:order-2 [&>div:last-child]:order-1 [&>div:last-child]:text-left"
                                    : selectedQuotationTemplate.layout === "clean-modern-boxed"
                                      ? "grid-cols-[1fr_1fr] items-end [&>div:last-child]:rounded-md [&>div:last-child]:bg-slate-50 [&>div:last-child]:px-3 [&>div:last-child]:py-2"
                                      : "grid-cols-[minmax(0,1fr)_auto] items-center"
                }`}>
                  <div className="flex min-w-0 items-center gap-3.5">
                    {resolvedLogoUrl && <img src={resolvedLogoUrl} alt={selectedQuotationCompanyDetails?.companyName || "Company logo"} loading="eager" decoding="sync" className="h-14 w-auto max-w-[96px] object-contain shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <h1 className="mb-1 break-words text-[15px] font-extrabold uppercase leading-tight tracking-wide text-slate-900">{selectedQuotationCompanyDetails?.companyName || "Indian Art"}</h1>
                      <div className="mt-1 space-y-0.5 text-[9px] leading-[1.4] text-slate-700">
                        <div className="font-semibold text-slate-800">OFFICE ADDRESS:</div>
                        <div>{formatCompanyAddress(selectedQuotationCompanyDetails) || "-"}</div>
                        <p className="whitespace-nowrap">Mob.: {selectedQuotationCompanyDetails?.mobile || "-"} | Email: {selectedQuotationCompanyDetails?.email || "-"}</p>
                        <p className="whitespace-nowrap">GSTIN: {stripRepeatedGstinPrefix(selectedQuotationCompanyDetails?.gstin) || "-"} | PAN: {selectedQuotationCompanyDetails?.pan || "-"}</p>
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <h2 className="text-[16px] font-extrabold uppercase tracking-widest text-slate-900">QUOTATION</h2>
                    <p className="mt-1 text-[11px] font-bold text-slate-900">Quotation No.: {selectedQuotation.quotationNumber}</p>
                    <p className="text-[10px] text-slate-700">Dated: {formatDate(selectedQuotation.quotationDate)}</p>
                    {selectedQuotation.validUntil && <p className="text-[10px] text-slate-600">Valid Until: {formatDate(selectedQuotation.validUntil)}</p>}
                  </div>
                </div>
                )
              ) : !selectedQuotationLetterheadMode && (
                selectedQuotationTemplate.layout === "elegant-gold" ? (
                  <div data-document-page-one-only className="grid w-full grid-cols-[minmax(0,1fr)_minmax(210px,.55fr)] items-end gap-5 border-b-2 pb-3" style={{ borderBottomColor: selectedQuotationTemplate.accent }}>
                    <div className="flex min-w-0 items-start gap-3">
                      {resolvedLogoUrl && <img src={resolvedLogoUrl} alt={selectedQuotationCompanyDetails?.companyName || "Company logo"} loading="eager" decoding="sync" className="h-14 w-auto max-w-[105px] object-contain" />}
                      <div className="min-w-0">
                        <h1 className="text-[15px] font-extrabold uppercase tracking-wide" style={{ color: selectedQuotationTemplate.accent }}>{selectedQuotationCompanyDetails?.companyName || "Indian Art"}</h1>
                        <div className="mt-1 space-y-0.5 text-[9px] leading-[1.35] text-slate-700">
                          <div>{formatCompanyAddress(selectedQuotationCompanyDetails) || "-"}</div>
                          <p>Mob.: {selectedQuotationCompanyDetails?.mobile || "-"} | Email: {selectedQuotationCompanyDetails?.email || "-"}</p>
                          <p>GSTIN: {stripRepeatedGstinPrefix(selectedQuotationCompanyDetails?.gstin) || "-"} | PAN: {selectedQuotationCompanyDetails?.pan || "-"}</p>
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <h2 className="text-[20px] font-black uppercase tracking-[0.18em]" style={{ color: selectedQuotationTemplate.accent }}>QUOTATION</h2>
                      <p className="mt-1 text-[11px] font-bold text-slate-900">Quotation No.: {selectedQuotation.quotationNumber}</p>
                      <p className="mt-0.5 whitespace-nowrap text-[10px] text-slate-700">Dated: {formatDate(selectedQuotation.quotationDate)}{selectedQuotation.validUntil ? ` | Valid Until: ${formatDate(selectedQuotation.validUntil)}` : ""}</p>
                    </div>
                  </div>
                ) : (
                  <div>
                    {!isSelectedQuotationExecutiveDesign && <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: ["premium-dark", "bold-header"].includes(selectedQuotationTemplate.layout) ? selectedQuotationTemplate.accentText : selectedQuotationTemplate.accent }}>{`${selectedQuotationCompanyDetails?.companyName || "Company"} · ${selectedQuotationTemplate.name}`}</p>}
                    <h2 className={`mt-1 text-xl font-bold ${selectedQuotationTemplate.layout === "executive-striped" ? "inline-flex rounded-full border border-slate-300 bg-white px-3 py-1 text-slate-900" : ""} ${selectedQuotationTemplate.layout === "premium-dark" || selectedQuotationTemplate.layout === "bold-header" ? "text-white" : "text-slate-900"}`}>{selectedQuotation.quotationNumber}</h2>
                    <p className={`mt-1 text-sm ${selectedQuotationTemplate.layout === "executive-striped" ? "inline-flex rounded-full bg-white px-3 py-1 text-slate-600" : ""} ${selectedQuotationTemplate.layout === "premium-dark" || selectedQuotationTemplate.layout === "bold-header" ? "text-slate-200" : "text-slate-500"}`}>{`Issued ${formatDate(selectedQuotation.quotationDate)}${selectedQuotation.validUntil ? ` · Valid until ${formatDate(selectedQuotation.validUntil)}` : ""}`}</p>
                  </div>
                )
              )}
              <div data-document-page-one-only data-print-exclude className={`print:hidden ${selectedQuotationLetterheadMode ? "absolute right-0 top-0 z-10" : ""}`} />
            </header>}
            {isSelectedQuotationTallyGST ? (
              <TallyGSTStandardPartyBlock
                {...(selectedQuotation.repeatPartyOnAllPages !== true ? { "data-document-page-one-only": true } : {})}
                repeatPartyOnAllPages={selectedQuotation.repeatPartyOnAllPages === true}
                company={selectedQuotationCompanyDetails}
                billTo={{
                  name: selectedQuotation.clientName,
                  companyName: selectedQuotation.companyName,
                  address: selectedQuotation.billingAddress,
                  city: selectedQuotation.city,
                  state: selectedQuotation.state,
                  pincode: selectedQuotation.pincode,
                  gstin: selectedQuotation.gstin,
                }}
                shipTo={{
                  name: selectedQuotation.shipTo.name,
                  companyName: selectedQuotation.shipTo.companyName,
                  address: selectedQuotation.shipTo.address,
                  city: selectedQuotation.shipTo.city,
                  state: selectedQuotation.shipTo.state,
                  pincode: selectedQuotation.shipTo.pincode,
                  gstin: selectedQuotation.shipTo.gstin,
                }}
                shipToLabel={customShipToHeading}
                placeOfSupply={selectedQuotation.state || selectedQuotation.shipTo.state}
                documentNumberLabel="Quotation No."
                documentNumber={selectedQuotation.quotationNumber}
                documentDateLabel="Dated"
                documentDate={formatDate(selectedQuotation.quotationDate)}
                validUntil={selectedQuotation.validUntil ? formatDate(selectedQuotation.validUntil) : ""}
              />
            ) : <>
              {selectedQuotationLetterheadMode && <div data-document-page-one-only className="mb-1.5 text-slate-900" style={{ paddingLeft: `var(--doc-left-padding-mm, ${selectedQuotationHorizontalMarginMm}mm)`, paddingRight: `var(--doc-right-padding-mm, ${selectedQuotationRightMarginMm}mm)` }}>
                <h2 className="text-[11px] font-bold tracking-tight">{selectedQuotation.quotationNumber}</h2>
                <p className="mt-0.5 text-[10px] text-slate-600">Issued {formatDate(selectedQuotation.quotationDate)}</p>
              </div>}
              <div {...(selectedQuotation.repeatPartyOnAllPages !== true ? { "data-document-page-one-only": true } : {})} className={`grid grid-cols-1 gap-5 border-b border-slate-200 ${selectedQuotationLetterheadMode ? "pt-0 pb-5" : selectedQuotationTemplate.layout === "modern" ? "py-2.5" : "py-5"} sm:grid-cols-2 ${selectedQuotationLetterheadMode || isSelectedQuotationStandardTemplate ? "lg:grid-cols-2" : "lg:grid-cols-3"} ${
              selectedQuotationTemplate.layout === "tally-classic" ? "bg-slate-50/60 [&>div]:border-b [&>div]:border-slate-200 [&>div]:pb-3" :
              ["simple-gst", "royal-bank-ledger", "clean-modern-boxed"].includes(selectedQuotationTemplate.id) ? "bg-slate-50 [&>div]:border [&>div]:border-slate-200 [&>div]:p-3" :
              selectedQuotationTemplate.layout === "elegant-gold" ? "bg-amber-50/30 [&>div]:border-b [&>div]:border-amber-200 [&>div]:pb-3" :
              selectedQuotationTemplate.layout === "bold-header" ? "border-t-4 [&>div]:border-l-2 [&>div]:pl-3" :
              selectedQuotationTemplate.layout === "modern" ? "" :
              selectedQuotationTemplate.layout === "indian-business" ? "bg-orange-50/30 [&>div]:border-b [&>div]:border-slate-200 [&>div]:pb-3" :
              ""
            }`} style={{ paddingTop: selectedQuotationTemplate.layout === "modern" ? "calc(1px * var(--doc-density, 1))" : selectedQuotationTemplate.layout === "classic" ? "calc(0px * var(--doc-density, 1))" : undefined, paddingBottom: selectedQuotationTemplate.layout === "modern" ? "calc(8px * var(--doc-density, 1))" : undefined, paddingLeft: `var(--doc-left-padding-mm, ${selectedQuotationHorizontalMarginMm}mm)`, paddingRight: `var(--doc-right-padding-mm, ${selectedQuotationRightMarginMm}mm)` }}>
              {selectedQuotationTemplate.layout === "modern" && (
                <div data-document-page-one-only className="col-span-full grid grid-cols-2 items-center py-0.5">
                  <p className="text-left text-[11px] text-slate-700">
                    <span className="font-bold text-slate-500">Quotation No.:</span>{" "}
                    <span className="font-extrabold text-slate-900">{selectedQuotation.quotationNumber}</span>
                  </p>
                  <p className="text-right whitespace-nowrap text-[11px] text-slate-700">
                    <span className="font-bold text-slate-500">Dated:</span>{" "}
                    <span className="font-bold text-slate-900">{formatDate(selectedQuotation.quotationDate)}</span>
                    {selectedQuotation.validUntil && (
                      <>{` | `}<span className="font-bold text-slate-500">Valid Until:</span>{" "}<span className="font-bold text-slate-900">{formatDate(selectedQuotation.validUntil)}</span></>
                    )}
                  </p>
                </div>
              )}
              {selectedQuotationTemplate.layout === "classic" && (
                <div data-document-page-one-only className="col-span-full grid grid-cols-2 items-center border-t-2 border-b-2 py-1" style={{ borderColor: selectedQuotationTemplate.accent }}>
                  <p className="text-left text-[11px] text-slate-700">
                    <span className="font-bold text-slate-500">Quotation No.:</span>{" "}
                    <span className="font-extrabold text-slate-900">{selectedQuotation.quotationNumber}</span>
                  </p>
                  <p className="text-right whitespace-nowrap text-[11px] text-slate-700">
                    <span className="font-bold text-slate-500">Dated:</span>{" "}
                    <span className="font-bold text-slate-900">{formatDate(selectedQuotation.quotationDate)}</span>
                    {selectedQuotation.validUntil && (
                      <>{` | `}<span className="font-bold text-slate-500">Valid Until:</span>{" "}<span className="font-bold text-slate-900">{formatDate(selectedQuotation.validUntil)}</span></>
                    )}
                  </p>
                </div>
              )}
              {!selectedQuotationLetterheadMode && !isSelectedQuotationStandardTemplate && <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Issued by</p>
              <div className="mt-1 flex items-start gap-3">{resolvedLogoUrl && <Image src={resolvedLogoUrl} alt={selectedQuotationCompanyDetails?.companyName || "Company Logo"} width={220} height={96} unoptimized loading="eager" decoding="sync" className="h-12 w-auto max-w-[110px] shrink-0 object-contain" />}<p className="font-semibold">{selectedQuotationCompanyDetails?.companyName || "Indian Art"}</p></div>
              {selectedQuotationCompanyDetails?.legalName && <p className="mt-1 text-sm text-slate-600">{selectedQuotationCompanyDetails.legalName}</p>}
              {selectedQuotationCompanyDetails?.taglineBusinessType && <p className="mt-1 text-sm text-slate-600">{selectedQuotationCompanyDetails.taglineBusinessType}</p>}
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{[selectedQuotationCompanyDetails?.officeAddress, selectedQuotationCompanyDetails?.city, selectedQuotationCompanyDetails?.state, selectedQuotationCompanyDetails?.pincode].filter(Boolean).join(", ") || ""}</p>
              <p className="mt-1 text-xs text-slate-500">{[selectedQuotationCompanyDetails?.mobile, selectedQuotationCompanyDetails?.alternateMobile, selectedQuotationCompanyDetails?.email, selectedQuotationCompanyDetails?.website, selectedQuotationCompanyDetails?.gstin ? `GSTIN ${selectedQuotationCompanyDetails.gstin}` : "", selectedQuotationCompanyDetails?.pan ? `PAN ${selectedQuotationCompanyDetails.pan}` : ""].filter(Boolean).join(" · ")}</p>
              </div>}
              <div data-document-font-section="bill-to" style={{ fontFamily: normalizeDocumentFontSettings(selectedQuotation.fontSettings).billTo }}>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Bill to</p>
                <p data-document-party-name className="mt-1 font-semibold">{selectedQuotation.clientName || selectedQuotation.companyName || "-"}</p>
                {selectedQuotation.companyName && selectedQuotation.companyName.trim().toLocaleLowerCase() !== selectedQuotation.clientName.trim().toLocaleLowerCase() && <p className="text-sm text-slate-600">{selectedQuotation.companyName}</p>}
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{[selectedQuotation.contactPerson, selectedQuotation.mobile, selectedQuotation.email, selectedQuotation.billingAddress, selectedQuotation.city, selectedQuotation.state, selectedQuotation.pincode].filter(Boolean).join(" · ") || "-"}</p>
                {selectedQuotation.gstin && <p className="mt-1 text-xs text-slate-500">GSTIN {isSelectedQuotationStandardTemplate ? stripRepeatedGstinPrefix(selectedQuotation.gstin) : selectedQuotation.gstin}</p>}
              </div>
              <div data-document-font-section="ship-to" style={{ fontFamily: normalizeDocumentFontSettings(selectedQuotation.fontSettings).shipTo }}>
                <p className="text-xs font-semibold tracking-wide text-slate-400">{customShipToHeading}</p>
                <p data-document-party-name className="mt-1 font-semibold">{selectedQuotation.shipTo.name || selectedQuotation.shipTo.companyName || "-"}</p>
                {selectedQuotation.shipTo.companyName && selectedQuotation.shipTo.companyName.trim().toLocaleLowerCase() !== selectedQuotation.shipTo.name.trim().toLocaleLowerCase() && <p className="text-sm text-slate-600">{selectedQuotation.shipTo.companyName}</p>}
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{[selectedQuotation.shipTo.contactPerson, selectedQuotation.shipTo.mobile, selectedQuotation.shipTo.address, selectedQuotation.shipTo.city, selectedQuotation.shipTo.state, selectedQuotation.shipTo.pincode].filter(Boolean).join(" · ") || "-"}</p>
                {selectedQuotation.shipTo.gstin && <p className="mt-1 text-xs text-slate-500">GSTIN {isSelectedQuotationStandardTemplate ? stripRepeatedGstinPrefix(selectedQuotation.shipTo.gstin) : selectedQuotation.shipTo.gstin}</p>}
              </div>
              </div>
            </>}
            <DocumentDescriptionBlock
              data-document-page-one-only
              description={selectedQuotation.description}
              leftPaddingMm={isSelectedQuotationTallyGST ? undefined : selectedQuotationHorizontalMarginMm}
              rightPaddingMm={isSelectedQuotationTallyGST ? undefined : selectedQuotationRightMarginMm}
            />
            <DocumentItemPreviewTable columns={selectedQuotationLayout.columns} items={selectedQuotationDocumentItems} currency={formatCurrency} surface="pdf" templateId={availableTemplateId(selectedQuotation.templateId)} taxMode={selectedQuotation.taxMode} layoutVariant={isSelectedQuotationTallyGST ? "tally-gst-standard" : "standard"} leftPaddingMm={isSelectedQuotationTallyGST ? undefined : selectedQuotationHorizontalMarginMm} rightPaddingMm={isSelectedQuotationTallyGST ? undefined : selectedQuotationRightMarginMm} />
            {isSelectedQuotationTallyGST && (
              <TallyGSTStandardSummary
                items={selectedQuotationDocumentItems}
                currency={formatCurrency}
                taxMode={selectedQuotation.taxMode}
                subtotal={selectedQuotation.subtotal}
                discountAmount={selectedQuotation.discountAmount}
                cgst={selectedQuotation.cgst}
                sgst={selectedQuotation.sgst}
                igst={selectedQuotation.igst}
                roundOff={selectedQuotation.roundOff ?? 0}
                grandTotal={selectedQuotation.grandTotal}
                showGstInPrint={selectedQuotation.showGstInPrint !== false}
              />
            )}
            {isSelectedQuotationTallyGST && selectedQuotation.showGstInPrint !== false && selectedQuotation.taxMode !== "without-gst" && (
              <TallyGSTStandardTaxSummary
                data-document-repeated-summary
                items={selectedQuotationDocumentItems}
                currency={formatCurrency}
                taxMode={selectedQuotation.taxMode}
                taxableAmount={selectedQuotation.taxableAmount}
                cgst={selectedQuotation.cgst}
                sgst={selectedQuotation.sgst}
                igst={selectedQuotation.igst}
                grandTotal={selectedQuotation.grandTotal}
              />
            )}
            {isSelectedQuotationTallyGST && <TallyGSTStandardFooter data-document-repeated-footer company={selectedQuotationCompanyDetails} terms={selectedQuotation.terms} termsFontSize={normalizeDocumentTermsFontSize(selectedQuotation.termsFontSize)} notes={selectedQuotation.notes} />}
            {!isSelectedQuotationTallyGST && <div className="box-border grid w-full max-w-full grid-cols-[minmax(0,1fr)_300px] gap-4 pb-2" style={{ paddingLeft: `var(--doc-left-padding-mm, ${selectedQuotationHorizontalMarginMm}mm)`, paddingRight: `var(--doc-right-padding-mm, ${selectedQuotationRightMarginMm}mm)` }}>
              <div className="space-y-4 text-sm">
                {selectedQuotation.notes && <p className="whitespace-pre-line"><span className="font-semibold">Notes:</span> {selectedQuotation.notes}</p>}
                {selectedQuotation.terms && <section>
                  <div className="mb-1 font-bold text-slate-900">Terms &amp; Conditions:</div>
                  <div
                    className="whitespace-pre-line text-slate-800 [&_ol]:list-decimal [&_ol]:pl-4 [&_ul]:list-disc [&_ul]:pl-4"
                    style={{ fontSize: `${normalizeDocumentTermsFontSize(selectedQuotation.termsFontSize)}pt`, lineHeight: 1.35 }}
                    dangerouslySetInnerHTML={{ __html: renderProductDescriptionHtml(selectedQuotation.terms) }}
                  />
                </section>}
                {!selectedQuotationLetterheadMode && selectedQuotationBankDetails && selectedQuotationTemplate.layout !== "royal-bank-ledger" && <div><p className="font-semibold">Bank Details</p><p>{selectedQuotationBankDetails}</p></div>}
                {selectedQuotationCompanyDetails?.termsAndConditions?.trim()
                  && selectedQuotationCompanyDetails.termsAndConditions.trim() !== selectedQuotation.terms?.trim()
                  && <section>
                    <div className="mb-1 font-bold text-slate-900">Company Terms &amp; Conditions:</div>
                    <div
                      className="whitespace-pre-line text-slate-800 [&_ol]:list-decimal [&_ol]:pl-4 [&_ul]:list-disc [&_ul]:pl-4"
                      style={{ fontSize: "8.5pt", lineHeight: 1.35 }}
                      dangerouslySetInnerHTML={{ __html: renderProductDescriptionHtml(selectedQuotationCompanyDetails.termsAndConditions) }}
                    />
                  </section>}
              </div>
              <div className="break-inside-avoid print:break-inside-avoid">
                {selectedQuotation.showGstInPrint !== false && <div className={`flex w-full max-w-full box-border flex-col ${
                  selectedQuotationTemplate.layout === "tally-classic" ? "rounded-none border-t border-slate-200 bg-white text-xs" :
                  selectedQuotationTemplate.layout === "executive-striped" ? "rounded-xl border border-slate-200 bg-white shadow-sm" :
                  selectedQuotationTemplate.layout === "royal-bank-ledger" ? "rounded-none border border-slate-500 bg-white" :
                  selectedQuotationTemplate.layout === "clean-modern-boxed" ? "rounded-xl border border-slate-200 bg-white shadow-sm" :
                  selectedQuotationTemplate.layout === "premium-dark" ? "rounded-none bg-slate-900" :
                  selectedQuotationTemplate.layout === "elegant-gold" ? "rounded-none border border-amber-600 bg-amber-50/50 font-serif" :
                  selectedQuotationTemplate.layout === "simple-gst" ? "rounded-none border-2 border-slate-300 bg-white" :
                  selectedQuotationTemplate.layout === "modern" ? "rounded-none bg-white" :
                  selectedQuotationTemplate.layout === "bold-header" ? "rounded-none border-2 bg-slate-50" :
                  selectedQuotationTemplate.layout === "indian-business" ? "rounded-sm border-t-2 bg-orange-50/50" :
                  "rounded-lg bg-slate-50"
                }`} style={{ borderColor: selectedQuotationTemplate.accent, gap: 6, padding: 8 }}>
                  <div data-document-table-header className="-mx-2 -mt-2 mb-1 px-2.5 py-2 text-[10.5px] font-bold uppercase tracking-wide" style={{ backgroundColor: "var(--doc-table-header-bg, #e2e8f0)", color: "var(--doc-table-header-text, #0f172a)", fontSize: "calc(8.5pt * var(--doc-scale, 1))", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>Totals</div>
                  {renderSummaryRow("Subtotal", selectedQuotation.subtotal, false, selectedQuotationTemplate.layout, true)}
                  {selectedQuotation.discountAmount > 0 && renderSummaryRow(`Discount (${selectedQuotation.discountPercent}%)`, -selectedQuotation.discountAmount, false, selectedQuotationTemplate.layout, true)}
                  {selectedQuotation.taxMode !== "without-gst" && (selectedQuotation.taxMode === "local" ? <>{renderSummaryRow("CGST", selectedQuotation.cgst, false, selectedQuotationTemplate.layout, true)}{renderSummaryRow("SGST", selectedQuotation.sgst, false, selectedQuotationTemplate.layout, true)}</> : renderSummaryRow("IGST", selectedQuotation.igst, false, selectedQuotationTemplate.layout, true))}
                  {Math.abs(selectedQuotation.roundOff ?? 0) > 0 && renderSummaryRow("Round Off", selectedQuotation.roundOff ?? 0, false, selectedQuotationTemplate.layout, true, true)}
                  {renderSummaryRow("Grand Total", selectedQuotation.grandTotal, true, selectedQuotationTemplate.layout, true)}
                </div>}
                {selectedQuotationLetterheadMode
                  ? selectedQuotationLetterheadSettings.showSealOnLetterhead && (
                    <div
                      data-document-company-seal
                      className={`mt-3 flex w-full ${selectedQuotationLetterheadSettings.letterheadSealPosition === "bottom-left" ? "justify-start text-left" : "justify-end text-right"}`}
                    >
                      <div className={`flex flex-col ${selectedQuotationLetterheadSettings.letterheadSealPosition === "bottom-left" ? "items-start" : "items-end"}`}>
                        {resolvedSealUrl
                          ? <Image src={resolvedSealUrl} alt="Company seal and signature" width={320} height={160} unoptimized loading="eager" decoding="sync" className="h-16 w-auto object-contain" />
                          : <div aria-hidden="true" className="flex h-16 w-40 items-center justify-center rounded-sm border border-dashed border-slate-400 text-[8px] uppercase tracking-wide text-slate-500">Authorized Signatory</div>}
                        <p className="mt-0.5 text-[9.5px] font-semibold text-slate-800">For {selectedQuotationCompany?.companyName || selectedQuotationCompanyDetails?.companyName || "Indian Art"}</p>
                      </div>
                    </div>
                  )
                  : resolvedSealUrl && (
                    <div data-document-company-seal className="mt-2 flex min-h-20 justify-end">
                      <Image src={resolvedSealUrl} alt="" width={320} height={160} unoptimized loading="eager" decoding="sync" className="h-16 w-40 object-contain" />
                    </div>
                  )}
                {selectedQuotationTemplate.layout === "royal-bank-ledger" && <div className="mt-3 break-inside-avoid border border-slate-500 px-3 py-2 text-[9px] text-slate-700"><h3 className="font-bold uppercase tracking-wide">Bank Details &amp; Authorized Signatory</h3>{selectedQuotationBankDetails && <p className="mt-1 whitespace-pre-line">{selectedQuotationBankDetails}</p>}<div className="mt-5 border-t border-slate-400 pt-1 text-right font-semibold">For {selectedQuotationCompanyDetails?.companyName || "Indian Art"}<br />Authorized Signatory</div></div>}
              </div>
            </div>}
            </DocumentPreviewPaper>
            {!isTemporaryTemplatePreview && <div data-print-exclude className="px-5 pb-5 sm:px-7">
              <LetterheadCalibrationPanel
                key={`${selectedQuotationCompany?.id ?? "no-company"}:${selectedQuotation.id}`}
                company={selectedQuotationCompany}
                documentHeaderBgColor={selectedQuotationLetterheadSettings.tableHeaderBgColor}
                documentHeaderTextColor={selectedQuotationLetterheadSettings.tableHeaderTextColor}
                documentTextColor={selectedQuotationLetterheadSettings.documentTextColor}
                partyNameColor={selectedQuotationLetterheadSettings.partyNameColor}
                activeLetterheadUrl={selectedQuotationLetterheadSettings.letterheadImage}
                showSealOnLetterhead={selectedQuotationLetterheadSettings.showSealOnLetterhead === true}
                letterheadSealPosition={selectedQuotationLetterheadSettings.letterheadSealPosition ?? "bottom-right"}
                customLetterheadActive={selectedQuotationLetterheadMode}
                pageCount={selectedQuotationMeasuredPageCount}
                pageCountScalePercent={selectedQuotationPreviewPagination?.contentScalePercent ?? null}
                pageCountDensityPercent={selectedQuotationPreviewPagination?.contentDensityPercent ?? null}
                pageCountMeasurementVersion={selectedQuotationPreviewPagination?.measurementVersion ?? 0}
                onFittingChange={setFittingQuotationToOnePage}
                isDraggingCalibrationRef={isDraggingQuotationCalibrationRef}
                onLetterheadImageChange={(image) => {
                  if (selectedQuotationLetterheadMode) quotationCalibrationApiRef.current?.updateLetterheadImage(image);
                }}
                onLivePreviewChange={(settings) => quotationCalibrationApiRef.current?.updateSettings(selectedQuotationLetterheadMode ? settings : {
                  ...settings,
                  letterheadImage: "",
                  letterheadTopMarginMm: 0,
                  letterheadBottomMarginMm: 0,
                })}
                onRequestPaginationMeasurement={() => quotationCalibrationApiRef.current?.requestMeasurement()}
                saveRequestRef={quotationCalibrationSaveRef}
                onChange={(settings) => setLiveQuotationCalibration({
                  documentNumber: selectedQuotation.quotationNumber,
                  settings,
                })}
                onSaved={(updatedCompany) => {
                  setCompanies((current) => current.map((company) => company.id === updatedCompany.id ? updatedCompany : company));
                }}
              />
            </div>}
            <footer data-print-exclude className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 px-5 py-4 sm:px-7">
              {previewSettingsError && <p role="alert" className="mr-auto w-full rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{previewSettingsError}</p>}
              {previewSettingsNotice && <p role="status" className="mr-auto text-xs font-semibold text-emerald-700">{previewSettingsNotice}</p>}
              {!isTemporaryTemplatePreview && <div className="mr-auto flex flex-wrap items-center gap-x-4 gap-y-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={selectedQuotation.showGstInPrint !== false} disabled={savingGstVisibility} onChange={(event) => void updateQuotationGstVisibility(event.target.checked)} className="h-4 w-4 accent-amber-500" />Show Subtotal, GST &amp; Grand Total in Print / PDF</label>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={selectedQuotation.repeatPartyOnAllPages === true} disabled={savingPartyRepeatSetting} onChange={(event) => void updateQuotationPartyRepeatSetting(event.target.checked)} className="h-4 w-4 accent-amber-500" /><span>Bill/Ship To: {selectedQuotation.repeatPartyOnAllPages === true ? "All Pages" : "1st Page Only"}</span></label>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={selectedQuotation.showPageNumbers !== false} disabled={savingPageNumberSetting} onChange={(event) => void updateQuotationPageNumberSetting(event.target.checked)} className="h-4 w-4 accent-amber-500" /><span>Page Numbers</span></label>
                {selectedQuotationLetterheadMode && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={selectedQuotationLetterheadSettings.showSealOnLetterhead === true}
                        onChange={(event) => updateQuotationSealSettings({ showSealOnLetterhead: event.target.checked })}
                        className="h-4 w-4 accent-amber-500"
                      />
                      Company Seal in Print / PDF
                      <span className="text-slate-500">{selectedQuotationLetterheadSettings.showSealOnLetterhead ? "Yes" : "No"}</span>
                    </label>
                    {selectedQuotationLetterheadSettings.showSealOnLetterhead && (
                      <div role="group" aria-label="Company seal position" className="flex gap-1">
                        {(["bottom-left", "bottom-right"] as const).map((position) => (
                          <button
                            key={position}
                            type="button"
                            aria-pressed={selectedQuotationLetterheadSettings.letterheadSealPosition === position}
                            onClick={() => updateQuotationSealSettings({ letterheadSealPosition: position })}
                            className={`rounded-md border px-2 py-1 text-[10px] font-semibold ${selectedQuotationLetterheadSettings.letterheadSealPosition === position ? "border-amber-500 bg-amber-50 text-slate-900" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                          >
                            {position === "bottom-left" ? "Bottom Left" : "Bottom Right"}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>}
              {!isTemporaryTemplatePreview && (
                <DocumentFontControls
                  value={normalizeDocumentFontSettings(selectedQuotation.fontSettings)}
                  onChange={(next) => void updateQuotationDocumentFonts(next)}
                />
              )}
              {!isTemporaryTemplatePreview && !isConvertedOrLinked(selectedQuotation) && selectedQuotation.status !== "Accepted" && <button type="button" onClick={() => void markQuotationAccepted(selectedQuotation)} disabled={acceptingQuotationId === selectedQuotation.id} className="rounded-lg border border-emerald-200 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60">{acceptingQuotationId === selectedQuotation.id ? "Updating..." : "Mark Accepted"}</button>}
              {!isTemporaryTemplatePreview && selectedQuotation.status === "Accepted" && !selectedQuotation.convertedInvoiceId && !selectedQuotation.convertedInvoiceNumber && <button type="button" onClick={() => void convertToInvoice(selectedQuotation)} disabled={convertingQuotationId === selectedQuotation.id} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60">{convertingQuotationId === selectedQuotation.id ? "Converting..." : "Convert to Invoice / Bill"}</button>}
              {!isTemporaryTemplatePreview && (selectedQuotation.convertedInvoiceId || selectedQuotation.convertedInvoiceNumber) && <a href={selectedQuotation.convertedInvoiceId ? `/invoices?invoiceId=${selectedQuotation.convertedInvoiceId}` : `/invoices?invoiceNumber=${encodeURIComponent(selectedQuotation.convertedInvoiceNumber)}`} className="self-center rounded-lg border border-indigo-200 px-4 py-2.5 text-sm font-semibold text-indigo-800 hover:bg-indigo-50">View Invoice{selectedQuotation.convertedInvoiceNumber ? ` · ${selectedQuotation.convertedInvoiceNumber}` : ""}</a>}
              {!isTemporaryTemplatePreview && isConvertedOrLinked(selectedQuotation) && <button type="button" onClick={() => void revertQuotation(selectedQuotation)} disabled={revertingQuotationId === selectedQuotation.id} className="rounded-lg border border-amber-200 px-4 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-60">{revertingQuotationId === selectedQuotation.id ? "Reverting..." : "Revert to Accepted"}</button>}
              <label className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={selectedQuotation.enableRoundOff !== false} onChange={(event) => toggleQuotationRoundOff(event.target.checked)} className="h-4 w-4 rounded border-slate-300 accent-amber-500" />Round Off</label>
              <button type="button" onClick={() => void downloadQuotationDocument(selectedQuotation)} className="rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-300">Save as PDF</button>
              <button type="button" onClick={() => void printQuotationDocument(selectedQuotation)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50">Print</button>
              {!isTemporaryTemplatePreview && <button type="button" onClick={() => void updateQuotationPreviewSettings()} disabled={savingPreviewSettings} className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-60">{savingPreviewSettings ? "Updating..." : "Update Quotation"}</button>}
              {!isTemporaryTemplatePreview && <button type="button" onClick={() => openEditQuotation(selectedQuotation)} className="rounded-lg border border-blue-200 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-50">Edit Quotation</button>}
              <button type="button" onClick={() => { setSelectedQuotation(null); setLiveQuotationCalibration(null); }} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50">Close</button>
            </footer>
          </article>
        </div>
      )}
    </main>
  );
}
