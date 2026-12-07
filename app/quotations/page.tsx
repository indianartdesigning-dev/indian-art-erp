"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import WorkflowNavigation from "@/components/workflow-navigation";
import DocumentTemplateThumbnail from "@/components/document-template-thumbnail";
import DocumentLetterheadTemplateControls from "@/components/document-letterhead-template-controls";
import LetterheadCalibrationPanel from "@/components/letterhead-calibration-panel";
import DocumentPreviewPaper from "@/components/document-preview-paper";
import {
  TallyGSTStandardFooter,
  TallyGSTStandardHeader,
  TallyGSTStandardPartyBlock,
  TallyGSTStandardSummary,
  TallyGSTStandardTaxSummary,
} from "@/components/tally-gst-standard-document";
import { customLetterheadDocumentSettings, defaultCompanyDocumentSettings, defaultDocumentLetterheadSettings, snapshotCompany, type CompanyProfile, type CompanySnapshot, type DocumentLetterheadSettings, type QuotationSettings, validateDocumentLetterheadSettings } from "@/lib/company-types";
import { DocumentColumnSettingsButton, DocumentItemPreviewTable, DocumentItemTable, useDocumentColumnSettings } from "@/components/document-column-settings";
import { activeDocumentColumnLayout } from "@/lib/document-columns";
import { nextDocumentNumber } from "@/lib/document-numbering";
import { allocateDiscountAmounts, grossItemAmount, roundItemAmount } from "@/lib/item-calculations";
import { calculateSquareFeetFromSize, formatItemSizeValue, itemSizeValues, type ItemSizeField } from "@/lib/item-size";
import { itemDescriptionForDocument, renderProductDescriptionHtml } from "@/lib/product-description";
import { getQuotationTemplate, quotationTemplates, type QuotationTemplateId } from "@/lib/quotation-templates";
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

type TaxMode = "local" | "interstate" | "without-gst";
type QuotationStatus = "Draft" | "Sent" | "Accepted" | "Rejected" | "Converted";
type PaymentStatus = "Unpaid" | "Paid";

type QuotationItem = {
  id: number;
  productId: number | null;
  productName: string;
  productDescription?: string;
  productDescriptionEdited?: boolean;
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

type Quotation = {
  id: number;
  itemCount?: number;
  quotationNumber: string;
  quoteNumber?: string;
  itemSearchText?: string;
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
> & {
  quotationNumber: string;
  clientId: string;
  companyId: string;
  companySnapshot: CompanySnapshot | null;
  templateId: QuotationTemplateId;
  letterheadSettings: DocumentLetterheadSettings;
  discountPercent: string;
};

type Totals = {
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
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
    items: [createEmptyItem()],
    discountPercent: "0",
    taxMode: "local",
    description: "",
    notes: "",
    terms: "",
    status: "Draft",
    convertedInvoiceId: null,
    convertedInvoiceNumber: "",
  };
}

function letterheadSettingsForCompany(company: CompanyProfile | null | undefined, customLetterheadActive = false) {
  const settings = company ? {
    letterheadImage: company.letterheadImage,
    letterheadTopMarginMm: company.letterheadTopMarginMm,
    letterheadBottomMarginMm: company.letterheadBottomMarginMm ?? (company.letterheadImage ? 45 : 0),
    letterheadLeftPaddingMm: company.letterheadLeftPaddingMm,
    letterheadRightPaddingMm: company.letterheadRightPaddingMm,
    letterheadContentScalePercent: company.letterheadContentScalePercent,
  } : {};
  return customLetterheadActive
    ? customLetterheadDocumentSettings({
      ...settings,
      letterheadBottomMarginMm: company?.letterheadBottomMarginMm,
    })
    : defaultDocumentLetterheadSettings(settings);
}

function calculateTotals(items: QuotationItem[], discountValue: string, taxMode: TaxMode): Totals {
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
  return {
    subtotal,
    discountAmount,
    taxableAmount,
    cgst,
    sgst,
    igst,
    grandTotal: roundMoney(taxableAmount + cgst + sgst + igst),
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
  const [workflowFilter, setWorkflowFilter] = useState<"All" | "Draft" | "Sent" | "Accepted">("All");
  const [paymentFilter, setPaymentFilter] = useState<"All" | PaymentStatus>("All");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [convertingQuotationId, setConvertingQuotationId] = useState<number | null>(null);
  const [revertingQuotationId, setRevertingQuotationId] = useState<number | null>(null);
  const [acceptingQuotationId, setAcceptingQuotationId] = useState<number | null>(null);
  const [updatingPaymentQuotationId, setUpdatingPaymentQuotationId] = useState<number | null>(null);
  const [duplicatingQuotationId, setDuplicatingQuotationId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [selectedQuotation, setSelectedQuotation] = useState<Quotation | null>(null);
  const [liveQuotationCalibration, setLiveQuotationCalibration] = useState<{
    documentNumber: string;
    settings: Pick<DocumentLetterheadSettings,
      | "letterheadTopMarginMm"
      | "letterheadBottomMarginMm"
      | "letterheadLeftPaddingMm"
      | "letterheadRightPaddingMm"
      | "letterheadContentScalePercent"
    >;
  } | null>(null);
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

  const loadCompanyAssets = (companyId: number) => {
    const company = companies.find((entry) => entry.id === companyId);
    if (company && companyAssetsLoaded.current.has(companyId)) return Promise.resolve(company);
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
        setCompanies((current) => current.map((entry) => entry.id === companyId ? fullCompany : entry));
        return fullCompany;
      })
      .finally(() => companyAssetRequests.current.delete(companyId));
    companyAssetRequests.current.set(companyId, request);
    return request;
  };

  const loadQuotationDetails = async (quotationId: number) => {
    const response = await fetch(`/api/quotations?id=${quotationId}`, { cache: "no-store" });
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
  };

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

  useEffect(() => {
    let active = true;
    const requestedQuotationId = typeof window === "undefined"
      ? 0
      : Number(new URLSearchParams(window.location.search).get("quotationId")) || 0;
    void fetch("/api/invoices?compact=1", { cache: "no-store" }).then(async (response) => {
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
      fetch("/api/quotations?compact=1", { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Quotations could not be loaded.");
        return Array.isArray(data) ? data as Quotation[] : [];
      }),
      fetch("/api/clients", { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Clients could not be loaded.");
        return Array.isArray(data) ? data as Client[] : [];
      }),
      fetch("/api/products", { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Products could not be loaded.");
        return Array.isArray(data) ? data as Product[] : [];
      }),
      fetch("/api/companies?compact=1", { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Companies could not be loaded.");
        return Array.isArray(data) ? data as CompanyProfile[] : [];
      }),
      fetch("/api/companies/settings", { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Quotation defaults could not be loaded.");
        return data as QuotationSettings;
      }),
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

  const totals = useMemo(
    () => calculateTotals(form.items, form.discountPercent, form.taxMode),
    [form.items, form.discountPercent, form.taxMode]
  );
  const selectedClientForForm = clients.find((client) => String(client.id) === form.clientId);
  const shipToBranchHints = useMemo(() => uniqueShipToBranches([
    ...(selectedClientForForm?.savedBranches ?? []),
    ...quotations.filter((quotation) => quotation.clientId === Number(form.clientId)).map((quotation) => quotation.shipTo),
    ...invoiceBranchHistory.filter((invoice) => invoice.clientId === Number(form.clientId)).map((invoice) => invoice.shipTo),
  ]), [selectedClientForForm, quotations, invoiceBranchHistory, form.clientId]);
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
  const selectedQuotationTemplate = getQuotationTemplate(selectedQuotation?.templateId ?? form.templateId);
  const isSelectedQuotationTallyGST = selectedQuotationTemplate.layout === "tally-gst-standard";
  const selectedQuotationCompany = selectedQuotation
    ? companies.find((company) => company.id === selectedQuotation.companyId) ?? null
    : null;
  const selectedQuotationCompanyDetails = selectedQuotationCompany
    ?? selectedQuotation?.companySnapshot
    ?? null;
  const selectedQuotationBankDetails = selectedQuotationCompanyDetails
    ? [
      selectedQuotationCompanyDetails.bankName,
      selectedQuotationCompanyDetails.accountNumber,
      selectedQuotationCompanyDetails.ifsc,
      selectedQuotationCompanyDetails.branch,
      selectedQuotationCompanyDetails.upi,
    ].filter(Boolean).join(" · ")
    : "";
  const selectedQuotationSavedLetterheadSettings = selectedQuotation?.templateId === "custom-letterhead"
    ? customLetterheadDocumentSettings({
      ...(selectedQuotation.letterheadSettings ?? letterheadSettingsForCompany(selectedQuotationCompany, true)),
      ...(selectedQuotationCompany ? {
        letterheadTopMarginMm: selectedQuotationCompany.letterheadTopMarginMm,
        letterheadBottomMarginMm: selectedQuotationCompany.letterheadBottomMarginMm,
        letterheadLeftPaddingMm: selectedQuotationCompany.letterheadLeftPaddingMm,
        letterheadRightPaddingMm: selectedQuotationCompany.letterheadRightPaddingMm,
        letterheadContentScalePercent: selectedQuotationCompany.letterheadContentScalePercent,
      } : {}),
    })
    : selectedQuotationCompany
      ? defaultDocumentLetterheadSettings({
        letterheadImage: selectedQuotationCompany.letterheadImage,
        letterheadTopMarginMm: selectedQuotationCompany.letterheadTopMarginMm,
        letterheadBottomMarginMm: selectedQuotationCompany.letterheadBottomMarginMm ?? (selectedQuotationCompany.letterheadImage ? 45 : 0),
        letterheadLeftPaddingMm: selectedQuotationCompany.letterheadLeftPaddingMm,
        letterheadRightPaddingMm: selectedQuotationCompany.letterheadRightPaddingMm,
        letterheadContentScalePercent: selectedQuotationCompany.letterheadContentScalePercent,
      })
      : defaultDocumentLetterheadSettings({ ...defaultCompanyDocumentSettings(), letterheadBottomMarginMm: 0 });
  const selectedQuotationLiveCalibration = liveQuotationCalibration?.documentNumber === selectedQuotation?.quotationNumber
    ? liveQuotationCalibration?.settings ?? {}
    : {};
  const selectedQuotationLetterheadSettings = {
    ...selectedQuotationSavedLetterheadSettings,
    ...selectedQuotationLiveCalibration,
  };
  const selectedQuotationLetterheadMode = selectedQuotation?.templateId === "custom-letterhead";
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
            letterheadBottomMarginMm: company.letterheadBottomMarginMm,
            letterheadLeftPaddingMm: company.letterheadLeftPaddingMm,
            letterheadRightPaddingMm: company.letterheadRightPaddingMm,
            letterheadContentScalePercent: company.letterheadContentScalePercent,
          } : {}),
        })
        : company ? {
        letterheadImage: company.letterheadImage,
        letterheadTopMarginMm: company.letterheadTopMarginMm,
        letterheadBottomMarginMm: company.letterheadBottomMarginMm ?? (company.letterheadImage ? 45 : 0),
        letterheadLeftPaddingMm: company.letterheadLeftPaddingMm,
        letterheadRightPaddingMm: company.letterheadRightPaddingMm,
        letterheadContentScalePercent: company.letterheadContentScalePercent,
      } : defaultDocumentLetterheadSettings({ ...defaultCompanyDocumentSettings(), letterheadBottomMarginMm: 0 }),
    };
  };

  const filteredQuotationBase = useMemo(() => {
    const query = search.trim().toLowerCase();
    return quotations.filter((quotation) => {
      const matchesWorkflow = workflowFilter === "All" || quotation.status === workflowFilter;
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
      ].filter(Boolean).join(" ").toLowerCase().includes(query);
      return matchesWorkflow && matchesQuery;
    });
  }, [quotations, search, workflowFilter]);
  const filteredQuotations = useMemo(
    () => filteredQuotationBase.filter((quotation) =>
      paymentFilter === "All" || (quotation.paymentStatus ?? "Unpaid") === paymentFilter
    ),
    [filteredQuotationBase, paymentFilter]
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

  const refreshQuotations = async () => {
    const response = await fetch("/api/quotations?compact=1", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Quotations could not be loaded.");
    setQuotations(Array.isArray(data) ? data : []);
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

  const openQuotationDetails = async (quotation: Quotation) => {
    try {
      const fullQuotation = await loadQuotationDetails(quotation.id);
      await loadCompanyAssets(fullQuotation.companyId);
      setLiveQuotationCalibration(null);
      setSelectedQuotation(fullQuotation);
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

    const client = clients.find((entry) => entry.id === quotation.clientId);
    try {
      setConvertingQuotationId(quotation.id);
      setError("");
      const fullQuotation = await loadQuotationDetails(quotation.id);
      const response = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quotationId: quotation.id,
          quotationNumber: quotation.quotationNumber,
          invoiceDate: today(),
          dueDate: "",
          companyId: quotation.companyId,
          companySnapshot: fullQuotation.companySnapshot,
          clientId: fullQuotation.clientId,
          billTo: {
            name: fullQuotation.clientName,
            companyName: fullQuotation.companyName,
            contactPerson: fullQuotation.contactPerson,
            mobile: fullQuotation.mobile,
            email: fullQuotation.email,
            address: fullQuotation.billingAddress,
            city: fullQuotation.city,
            state: fullQuotation.state,
            pincode: fullQuotation.pincode,
            gstin: fullQuotation.gstin,
          },
          shipToSameAsBillTo: fullQuotation.shipToSameAsBillTo,
          shipTo: {
            ...fullQuotation.shipTo,
            email: fullQuotation.shipToSameAsBillTo ? fullQuotation.email : "",
          },
          items: fullQuotation.items.map((item) => ({
            ...item,
            category: products.find((product) => product.id === item.productId)?.category ?? "",
            discountPercent: fullQuotation.discountPercent,
          })),
          taxMode: fullQuotation.taxMode,
          paymentTerms: client?.paymentTerms || "Immediate",
          paymentReceived: 0,
          notes: fullQuotation.notes,
          status: "Draft",
          templateId: fullQuotation.templateId,
          letterheadSettings: fullQuotation.letterheadSettings,
        }),
      });
      const invoiceData = await response.json();
      if (!response.ok) throw new Error(invoiceData.error || "Quotation could not be converted.");
      const branchWarning = await rememberShipToBranch(fullQuotation.clientId, fullQuotation.shipTo);
      setSelectedQuotation((current) => current?.id === quotation.id ? {
        ...current,
        status: "Converted",
        convertedInvoiceId: Number(invoiceData.id),
        convertedInvoiceNumber: String(invoiceData.invoiceNumber),
      } : current);
      try {
        await refreshQuotations();
      } catch (refreshError) {
        console.error(refreshError);
        setError(`Invoice ${String(invoiceData.invoiceNumber)} was created, but the quotation list could not be refreshed.`);
      }
      if (branchWarning) setError(branchWarning);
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
    const defaultCompany = companies.find((company) => company.id === settings.defaultCompanyId && company.active)
      ?? companies.find((company) => company.active)
      ?? null;
    setEditingId(null);
    setWizardCompanyId(defaultCompany ? String(defaultCompany.id) : "");
    setWizardTemplateId(settings.defaultTemplateId);
    const companyLetterheadSettings = letterheadSettingsForCompany(defaultCompany, settings.defaultTemplateId === "custom-letterhead");
    setWizardLetterheadSettings(settings.defaultTemplateId === "custom-letterhead"
      ? customLetterheadDocumentSettings(companyLetterheadSettings)
      : companyLetterheadSettings);
    setWizardStep(1);
    setWizardReturnToForm(false);
    setError("");
    setShowCompanyWizard(true);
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
          return {
            ...current,
            quotationNumber: issuerChanged ? nextQuotationNumber(quotations, company, today()) : current.quotationNumber,
            companyId: String(company.id),
            companySnapshot: selectedSnapshot,
            templateId: wizardTemplateId,
            letterheadSettings,
            terms: issuerChanged ? company.termsAndConditions : current.terms,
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
        });
      }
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
      setEditingId(fullQuotation.id);
      const storedLetterheadSettings = fullQuotation.letterheadSettings ?? letterheadSettingsForCompany(company, fullQuotation.templateId === "custom-letterhead");
      const letterheadSettings = fullQuotation.templateId === "custom-letterhead"
        ? customLetterheadDocumentSettings(storedLetterheadSettings)
        : storedLetterheadSettings;
      setWizardLetterheadSettings(letterheadSettings);
      setForm({
        quotationNumber: fullQuotation.quotationNumber,
        companyId: String(fullQuotation.companyId),
        companySnapshot: fullQuotation.companySnapshot,
        templateId: fullQuotation.templateId,
        letterheadSettings,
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
        items: fullQuotation.items.map((item) => ({
          ...item,
          productDescription: itemDescriptionForDocument(
            item.productDescription,
            products.find((product) => product.id === item.productId)?.description,
            item.productDescriptionEdited
          ),
        })),
        discountPercent: String(fullQuotation.discountPercent),
        taxMode: fullQuotation.taxMode,
        description: fullQuotation.description ?? "",
        notes: fullQuotation.notes,
        terms: fullQuotation.terms,
        status: isConvertedOrLinked(fullQuotation) ? "Converted" : fullQuotation.status,
        convertedInvoiceId: fullQuotation.convertedInvoiceId ?? null,
        convertedInvoiceNumber: fullQuotation.convertedInvoiceNumber ?? "",
      });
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

  const updateCustomValue = (itemId: number, columnId: string, value: string) => {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => item.id === itemId
        ? { ...item, customValues: { ...item.customValues, [columnId]: value } }
        : item),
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

  const renderSummaryRow = (label: string, value: number, emphasize = false, layout?: string) => (
    <div className={`flex items-center justify-between gap-6 ${emphasize ? `border-t pt-3 text-base font-bold ${layout === "premium-dark" ? "border-slate-600 text-white" : "border-slate-200 text-slate-950"}` : `text-sm ${layout === "premium-dark" ? "text-white" : "text-slate-600"}`} ${layout === "tally-classic" ? "tabular-nums" : ""}`}>
      <span>{label}</span><span className="tabular-nums">{formatCurrency(value)}</span>
    </div>
  );

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Quotation Builder</h1>
          <p className="mt-1 text-sm text-slate-500">Prepare, track and manage client quotations</p>
        </div>
        <button type="button" onClick={openNewQuotation} disabled={loading} className="rounded-lg bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50">+ New Quotation</button>
      </header>

      <section className="space-y-5 p-5 md:p-8">
        {error && !showForm && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[
            ["All quotations", quotations.length, "All"],
            ["Draft", quotations.filter((quotation) => quotation.status === "Draft").length, "Draft"],
            ["Sent", quotations.filter((quotation) => quotation.status === "Sent").length, "Sent"],
            ["Accepted", quotations.filter((quotation) => quotation.status === "Accepted").length, "Accepted"],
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
              <span className="text-xs font-semibold tabular-nums text-slate-600">Filtered Total Amount: {formatCurrency(filteredQuotationTotal)}</span>
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px]">
              <thead className="bg-slate-50">
                <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3.5">Quotation No.</th>
                  <th className="px-4 py-3.5">Date</th>
                  <th className="px-4 py-3.5">Company</th>
                  <th className="px-4 py-3.5">Client</th>
                  <th className="px-4 py-3.5">Ship To</th>
                  <th className="px-4 py-3.5">Items</th>
                  <th className="px-4 py-3.5 text-right">Grand Total</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={9} className="px-4 py-14 text-center text-sm text-slate-500">Loading quotations...</td></tr>
                ) : filteredQuotations.length === 0 ? (
                  <tr><td colSpan={9} className="px-4 py-14 text-center text-sm text-slate-500">{search || workflowFilter !== "All" || paymentFilter !== "All" ? "No quotations match these filters." : "No quotations yet. Create a quotation to get started."}</td></tr>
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
                    <td className="px-4 py-4 text-sm text-slate-600">{quotation.itemCount ?? quotation.items?.length ?? 0}</td>
                    <td className="px-4 py-4 text-right text-sm font-semibold tabular-nums">{formatCurrency(quotation.grandTotal)}</td>
                    <td className="px-4 py-4"><div className="flex flex-col items-start gap-1"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass(quotation.status)}`}>{quotation.status}</span><button type="button" aria-label={quotation.paymentStatusFromInvoice ? `Quotation ${quotation.quotationNumber} is paid on its linked invoice` : `Mark quotation ${quotation.quotationNumber} ${(quotation.paymentStatus ?? "Unpaid") === "Paid" ? "unpaid" : "paid"}`} title={quotation.paymentStatusFromInvoice ? "Payment status follows the linked paid invoice" : undefined} onClick={() => void toggleQuotationPaymentStatus(quotation)} disabled={updatingPaymentQuotationId === quotation.id || quotation.paymentStatusFromInvoice} className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${(quotation.paymentStatus ?? "Unpaid") === "Paid" ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200" : "bg-amber-100 text-amber-800 hover:bg-amber-200"}`}>{updatingPaymentQuotationId === quotation.id ? "Updating..." : quotation.paymentStatus ?? "Unpaid"}</button>{quotation.convertedInvoiceNumber && <span className="text-xs text-slate-500">{quotation.convertedInvoiceNumber}</span>}</div></td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => void openQuotationDetails(quotation)} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100">View</button>
                        <button type="button" onClick={() => void duplicateQuotation(quotation)} disabled={duplicatingQuotationId !== null} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{duplicatingQuotationId === quotation.id ? "Duplicating..." : "Duplicate"}</button>
                        {quotation.status === "Accepted" && !quotation.convertedInvoiceId && !quotation.convertedInvoiceNumber && <button type="button" onClick={() => void convertToInvoice(quotation)} disabled={convertingQuotationId === quotation.id} className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">{convertingQuotationId === quotation.id ? "Converting..." : "Convert to Invoice / Bill"}</button>}
                        {!isConvertedOrLinked(quotation) && quotation.status !== "Accepted" && <button type="button" onClick={() => void markQuotationAccepted(quotation)} disabled={acceptingQuotationId === quotation.id} className="rounded-md border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">{acceptingQuotationId === quotation.id ? "Updating..." : "Mark Accepted"}</button>}
                        {(quotation.convertedInvoiceId || quotation.convertedInvoiceNumber) && <a href={quotation.convertedInvoiceId ? `/invoices?invoiceId=${quotation.convertedInvoiceId}` : `/invoices?invoiceNumber=${encodeURIComponent(quotation.convertedInvoiceNumber)}`} className="rounded-md border border-indigo-200 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">View Invoice{quotation.convertedInvoiceNumber ? ` · ${quotation.convertedInvoiceNumber}` : ""}</a>}
                        <button type="button" onClick={() => openEditQuotation(quotation)} className="rounded-md border border-blue-200 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50">Edit</button>
                        {isConvertedOrLinked(quotation) && <button type="button" onClick={() => void revertQuotation(quotation)} disabled={revertingQuotationId === quotation.id} className="rounded-md border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50">{revertingQuotationId === quotation.id ? "Reverting..." : "Revert to Accepted"}</button>}
                        {!isConvertedOrLinked(quotation) && <button type="button" onClick={() => void deleteQuotation(quotation)} className="rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50">Delete</button>}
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
                    {quotationTemplates.map((template) => {
                      const selected = wizardTemplateId === template.id;
                      return <button key={template.id} type="button" aria-pressed={selected} onClick={() => {
                        setWizardTemplateId(template.id);
                        if (template.id === "custom-letterhead") {
                          const company = companies.find((entry) => String(entry.id) === wizardCompanyId);
                          setWizardLetterheadSettings((current) => customLetterheadDocumentSettings({
                            ...current,
                            letterheadImage: current.letterheadImage || company?.letterheadImage || "",
                            letterheadTopMarginMm: company?.letterheadTopMarginMm,
                            letterheadBottomMarginMm: company?.letterheadBottomMarginMm,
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
        <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto overscroll-contain bg-slate-950/60 p-2 sm:p-5">
          <form onSubmit={saveQuotation} className="flex max-h-[92dvh] w-[96vw] max-w-7xl flex-col overflow-hidden overscroll-contain rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-7">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">{editingId === null ? "New document" : "Update document"}</p>
                <h2 className="mt-0.5 text-xl font-bold">{editingId === null ? "Create Quotation" : `Edit ${form.quotationNumber}`}</h2>
              </div>
              <button type="button" onClick={() => setShowForm(false)} aria-label="Close quotation form" className="rounded-md px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-900">×</button>
            </div>

            <div className="space-y-6 overflow-y-auto overscroll-contain p-4 sm:p-6">
              {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  {form.companySnapshot?.logo ? <Image src={form.companySnapshot.logo} alt="" width={64} height={44} unoptimized className="h-11 w-16 rounded border border-slate-200 bg-white object-contain p-1" /> : <span className="flex h-11 w-16 items-center justify-center rounded border border-slate-200 bg-white text-xs font-bold text-slate-500">{form.companySnapshot?.code || "CO"}</span>}
                  <div className="min-w-0"><p className="truncate text-sm font-semibold">{form.companySnapshot?.companyName || "Select company"}</p><p className="mt-0.5 truncate text-xs text-slate-500">{quotationTemplates.find((template) => template.id === form.templateId)?.name || "Quotation design"}</p></div>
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
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Select Client *</span>
                    <select required value={form.clientId} onChange={(event) => selectClient(event.target.value)} className={inputClassName}>
                      <option value="">Choose a client</option>
                      {form.clientId && !clients.some((client) => String(client.id) === form.clientId) && <option value={form.clientId}>{form.clientName} (saved snapshot)</option>}
                      {clients.filter((client) => client.active !== false).map((client) => (
                        <option key={client.id} value={client.id}>{client.name}{client.companyName ? ` · ${client.companyName}` : ""}</option>
                      ))}
                    </select>
                  </label>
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
                    <h3 className="text-sm font-bold text-slate-800">Ship To</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Delivery destination for this quotation.</p>
                  </div>
                  <label className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700">
                    <input type="checkbox" checked={form.shipToSameAsBillTo} onChange={(event) => setSameAsBillTo(event.target.checked)} className="h-4 w-4 accent-amber-500" />
                    Same as Bill To
                  </label>
                </div>
                <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                  {shipToBranchHints.length > 0 && (
                    <div className="min-w-0 flex-1">
                      <p className="mb-2 text-xs font-semibold text-slate-600">Saved Branches / Sites</p>
                      <div className="flex flex-wrap gap-2">
                        {shipToBranchHints.map((branch, index) => (
                          <button key={`${branch.name}-${branch.address}-${index}`} type="button" onClick={() => applyShipToBranch(branch)} className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100">
                            📍 {[branch.name || branch.companyName || branch.address, [branch.city, branch.state].filter(Boolean).join(", ")].filter(Boolean).join(", ")}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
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
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Items &amp; services</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Choose a product to load its description, unit, selling rate and GST.</p>
                  </div>
                  <div className="flex gap-2">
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
                  globalDiscountPercent={Number(form.discountPercent) || 0}
                  onProductChange={selectProduct}
                  onProductDescriptionChange={updateProductDescription}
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
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">Terms &amp; Conditions</span>
                    <textarea rows={3} value={form.terms} onChange={(event) => setForm((current) => ({ ...current, terms: event.target.value }))} className={inputClassName} />
                  </label>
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
                  {renderSummaryRow("Grand Total", totals.grandTotal, true)}
                </div>
              </section>
            </div>

            <footer className="flex flex-wrap justify-end gap-3 border-t border-slate-200 px-5 py-4 sm:px-7">
              <button type="button" onClick={() => setShowForm(false)} disabled={saving} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={saving} className="rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">{saving ? "Saving..." : editingId === null ? "Save Quotation" : "Update Quotation"}</button>
            </footer>
          </form>
        </div>
      )}

      {selectedQuotation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-slate-950/60 p-3 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) { setSelectedQuotation(null); setLiveQuotationCalibration(null); } }}>
          <article
            className="max-h-[92dvh] w-full overflow-auto overscroll-contain rounded-xl bg-white shadow-2xl"
            style={{ maxWidth: "210mm" }}
          >
            <DocumentPreviewPaper
              kind="quotation"
              documentNumber={selectedQuotation.quotationNumber}
              tallyGSTStandard={isSelectedQuotationTallyGST}
              letterheadSettings={selectedQuotationLetterheadMode ? selectedQuotationLetterheadSettings : {
                ...selectedQuotationLetterheadSettings,
                letterheadImage: "",
                letterheadTopMarginMm: 0,
                letterheadBottomMarginMm: 0,
              }}
              className={selectedQuotationTemplate.layout === "tally-classic" ? "border border-slate-200" : selectedQuotationTemplate.layout === "elegant-gold" ? "border border-amber-700 font-serif" : ""}
              style={{ fontFamily: selectedQuotationTemplate.layout === "elegant-gold" ? "Georgia, serif" : undefined }}
            >
            {isSelectedQuotationTallyGST ? (
              <header data-document-page-header className="relative border-b border-slate-500">
                <TallyGSTStandardHeader
                  title="QUOTATION"
                  isInvoice={false}
                />
                <div data-document-page-one-only data-print-exclude className="flex justify-end gap-2 px-2 py-1">
                  <span data-print-exclude className={`rounded-full px-2 py-1 text-[10px] font-semibold ${statusClass(selectedQuotation.status)}`}>{selectedQuotation.status}</span>
                  <button type="button" data-print-exclude aria-label="Close quotation" onClick={() => { setSelectedQuotation(null); setLiveQuotationCalibration(null); }} className="rounded-md px-2 py-1 text-xl leading-none text-slate-400 hover:bg-slate-100">×</button>
                </div>
              </header>
            ) : <header
              data-document-page-header
              className={`flex flex-wrap items-start justify-between gap-4 border-b px-5 py-5 sm:px-7 ${
                selectedQuotationTemplate.layout === "premium-dark" ? "text-white" :
                selectedQuotationTemplate.layout === "bold-header" ? "text-white" :
                selectedQuotationTemplate.layout === "tally-classic" ? "bg-stone-50" :
                selectedQuotationTemplate.layout === "minimal" ? "border-slate-100" :
                "border-slate-200"
              }`}
              style={{
                paddingLeft: `${selectedQuotationHorizontalMarginMm}mm`,
                paddingRight: `${selectedQuotationRightMarginMm}mm`,
                backgroundColor: ["premium-dark", "bold-header"].includes(selectedQuotationTemplate.layout) ? selectedQuotationTemplate.accent : undefined,
                borderTop: selectedQuotationTemplate.layout === "indian-business"
                  ? "5px solid transparent"
                  : selectedQuotationTemplate.layout === "elegant-gold" ? `1px solid ${selectedQuotationTemplate.accent}` : undefined,
                borderImage: selectedQuotationTemplate.layout === "indian-business" ? "linear-gradient(to right,#ff9933 33%,#f8fafc 33%,#f8fafc 66%,#138808 66%) 1" : undefined,
                borderLeft: selectedQuotationTemplate.layout === "modern" ? `5px solid ${selectedQuotationTemplate.accent}` : undefined,
              }}
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: ["premium-dark", "bold-header"].includes(selectedQuotationTemplate.layout) ? selectedQuotationTemplate.accentText : selectedQuotationTemplate.accent }}>{selectedQuotationLetterheadMode ? `${selectedQuotationCompanyDetails?.companyName || "Company"} · Quotation` : `${selectedQuotationCompanyDetails?.companyName || "Company"} · ${selectedQuotationTemplate.name}`}</p>
                <h2 className={`mt-1 text-xl font-bold ${selectedQuotationTemplate.layout === "premium-dark" || selectedQuotationTemplate.layout === "bold-header" ? "text-white" : "text-slate-900"}`}>{selectedQuotation.quotationNumber}</h2>
                <p className={`mt-1 text-sm ${selectedQuotationTemplate.layout === "premium-dark" || selectedQuotationTemplate.layout === "bold-header" ? "text-slate-200" : "text-slate-500"}`}>Issued {formatDate(selectedQuotation.quotationDate)}{selectedQuotation.validUntil ? ` · Valid until ${formatDate(selectedQuotation.validUntil)}` : ""}</p>
              </div>
              <div data-document-page-one-only className="flex items-center gap-3">
                <span data-print-exclude className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(selectedQuotation.status)}`}>{selectedQuotation.status}</span>
                <button type="button" data-print-exclude aria-label="Close quotation" onClick={() => { setSelectedQuotation(null); setLiveQuotationCalibration(null); }} className="rounded-md px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100">×</button>
              </div>
            </header>}
            {isSelectedQuotationTallyGST ? (
              <TallyGSTStandardPartyBlock
                data-document-page-one-only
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
                placeOfSupply={selectedQuotation.state || selectedQuotation.shipTo.state}
                documentNumberLabel="Quotation No."
                documentNumber={selectedQuotation.quotationNumber}
                documentDateLabel="Dated"
                documentDate={formatDate(selectedQuotation.quotationDate)}
                reference={selectedQuotation.validUntil ? `Valid until ${formatDate(selectedQuotation.validUntil)}` : ""}
              />
            ) : <div data-document-page-one-only className={`grid grid-cols-1 gap-5 border-b border-slate-200 py-5 sm:grid-cols-2 ${selectedQuotationLetterheadMode ? "lg:grid-cols-2" : "lg:grid-cols-3"} ${
              selectedQuotationTemplate.layout === "tally-classic" ? "bg-slate-50/60 [&>div]:border-b [&>div]:border-slate-200 [&>div]:pb-3" :
              selectedQuotationTemplate.layout === "simple-gst" ? "bg-slate-50 [&>div]:border [&>div]:border-slate-200 [&>div]:p-3" :
              selectedQuotationTemplate.layout === "elegant-gold" ? "bg-amber-50/30 [&>div]:border-b [&>div]:border-amber-200 [&>div]:pb-3" :
              selectedQuotationTemplate.layout === "bold-header" ? "border-t-4 [&>div]:border-l-2 [&>div]:pl-3" :
              selectedQuotationTemplate.layout === "modern" ? "[&>div]:border-l-2 [&>div]:pl-3" :
              selectedQuotationTemplate.layout === "indian-business" ? "bg-orange-50/30 [&>div]:border-b [&>div]:border-slate-200 [&>div]:pb-3" :
              ""
            }`} style={{ paddingLeft: `${selectedQuotationHorizontalMarginMm}mm`, paddingRight: `${selectedQuotationRightMarginMm}mm` }}>
              {!selectedQuotationLetterheadMode && <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Issued by</p>
              <div className="mt-1 flex items-center gap-3">{selectedQuotationCompanyDetails?.logo && <Image src={selectedQuotationCompanyDetails.logo} alt="" width={56} height={40} unoptimized className="h-10 w-14 object-contain" />}<p className="font-semibold">{selectedQuotationCompanyDetails?.companyName || "Indian Art"}</p></div>
              {selectedQuotationCompanyDetails?.legalName && <p className="mt-1 text-sm text-slate-600">{selectedQuotationCompanyDetails.legalName}</p>}
              {selectedQuotationCompanyDetails?.taglineBusinessType && <p className="mt-1 text-sm text-slate-600">{selectedQuotationCompanyDetails.taglineBusinessType}</p>}
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{[selectedQuotationCompanyDetails?.officeAddress, selectedQuotationCompanyDetails?.city, selectedQuotationCompanyDetails?.state, selectedQuotationCompanyDetails?.pincode].filter(Boolean).join(", ") || ""}</p>
              <p className="mt-1 text-xs text-slate-500">{[selectedQuotationCompanyDetails?.mobile, selectedQuotationCompanyDetails?.alternateMobile, selectedQuotationCompanyDetails?.email, selectedQuotationCompanyDetails?.website, selectedQuotationCompanyDetails?.gstin ? `GSTIN ${selectedQuotationCompanyDetails.gstin}` : "", selectedQuotationCompanyDetails?.pan ? `PAN ${selectedQuotationCompanyDetails.pan}` : ""].filter(Boolean).join(" · ")}</p>
              </div>}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Bill to</p>
                <p className="mt-1 font-semibold">{selectedQuotation.clientName}</p>
                {selectedQuotation.companyName && <p className="text-sm text-slate-600">{selectedQuotation.companyName}</p>}
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{[selectedQuotation.contactPerson, selectedQuotation.mobile, selectedQuotation.email, selectedQuotation.billingAddress, selectedQuotation.city, selectedQuotation.state, selectedQuotation.pincode].filter(Boolean).join(" · ") || "-"}</p>
                {selectedQuotation.gstin && <p className="mt-1 text-xs text-slate-500">GSTIN {selectedQuotation.gstin}</p>}
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Ship to</p>
                <p className="mt-1 font-semibold">{selectedQuotation.shipTo.name || "-"}</p>
                {selectedQuotation.shipTo.companyName && <p className="text-sm text-slate-600">{selectedQuotation.shipTo.companyName}</p>}
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{[selectedQuotation.shipTo.contactPerson, selectedQuotation.shipTo.mobile, selectedQuotation.shipTo.address, selectedQuotation.shipTo.city, selectedQuotation.shipTo.state, selectedQuotation.shipTo.pincode].filter(Boolean).join(" · ") || "-"}</p>
                {selectedQuotation.shipTo.gstin && <p className="mt-1 text-xs text-slate-500">GSTIN {selectedQuotation.shipTo.gstin}</p>}
              </div>
              <div className="sm:col-span-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Tax treatment</p>
                <p className="mt-1 text-sm font-medium">{selectedQuotation.taxMode === "without-gst" ? "Without GST" : selectedQuotation.taxMode === "local" ? "Local supply · CGST + SGST" : "Interstate supply · IGST"}</p>
              </div>
            </div>}
            <DocumentItemPreviewTable columns={selectedQuotationLayout.columns} items={selectedQuotationDocumentItems} currency={formatCurrency} surface="pdf" templateId={selectedQuotation.templateId} taxMode={selectedQuotation.taxMode} layoutVariant={isSelectedQuotationTallyGST ? "tally-gst-standard" : "standard"} leftPaddingMm={isSelectedQuotationTallyGST ? undefined : selectedQuotationHorizontalMarginMm} rightPaddingMm={isSelectedQuotationTallyGST ? undefined : selectedQuotationRightMarginMm} />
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
                grandTotal={selectedQuotation.grandTotal}
              />
            )}
            {isSelectedQuotationTallyGST && (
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
            {isSelectedQuotationTallyGST && <TallyGSTStandardFooter data-document-repeated-footer company={selectedQuotationCompanyDetails} />}
            {!isSelectedQuotationTallyGST && <div className="grid grid-cols-[minmax(0,1fr)_300px] gap-4 pb-2" style={{ paddingLeft: `${selectedQuotationHorizontalMarginMm}mm`, paddingRight: `${selectedQuotationRightMarginMm}mm` }}>
              <div className="space-y-4 text-sm">
                {selectedQuotation.notes && <p><span className="font-semibold">Notes:</span> {selectedQuotation.notes}</p>}
                {selectedQuotation.terms && <p className="whitespace-pre-wrap"><span className="font-semibold">Terms &amp; Conditions:</span> {selectedQuotation.terms}</p>}
                {!selectedQuotationLetterheadMode && selectedQuotationBankDetails && <div><p className="font-semibold">Bank Details</p><p>{selectedQuotationBankDetails}</p></div>}
                {!selectedQuotationLetterheadMode && selectedQuotationCompanyDetails?.termsAndConditions && <p className="whitespace-pre-wrap"><span className="font-semibold">Company Terms &amp; Conditions:</span> {selectedQuotationCompanyDetails.termsAndConditions}</p>}
              </div>
              <div className="break-inside-avoid print:break-inside-avoid">
                <div className={`space-y-1.5 p-2 ${
                  selectedQuotationTemplate.layout === "tally-classic" ? "rounded-none border-t border-slate-200 bg-white text-xs" :
                  selectedQuotationTemplate.layout === "premium-dark" ? "rounded-none bg-slate-900" :
                  selectedQuotationTemplate.layout === "elegant-gold" ? "rounded-none border border-amber-600 bg-amber-50/50 font-serif" :
                  selectedQuotationTemplate.layout === "simple-gst" ? "rounded-none border-2 border-slate-300 bg-white" :
                  selectedQuotationTemplate.layout === "modern" ? "rounded-none border-l-4 bg-white" :
                  selectedQuotationTemplate.layout === "bold-header" ? "rounded-none border-2 bg-slate-50" :
                  selectedQuotationTemplate.layout === "indian-business" ? "rounded-sm border-t-2 bg-orange-50/50" :
                  "rounded-lg bg-slate-50"
                }`} style={{ borderColor: selectedQuotationTemplate.accent }}>
                  {renderSummaryRow("Subtotal", selectedQuotation.subtotal, false, selectedQuotationTemplate.layout)}
                  {selectedQuotation.discountAmount > 0 && renderSummaryRow(`Discount (${selectedQuotation.discountPercent}%)`, -selectedQuotation.discountAmount, false, selectedQuotationTemplate.layout)}
                  {selectedQuotation.taxMode !== "without-gst" && (selectedQuotation.taxMode === "local" ? <>{renderSummaryRow("CGST", selectedQuotation.cgst, false, selectedQuotationTemplate.layout)}{renderSummaryRow("SGST", selectedQuotation.sgst, false, selectedQuotationTemplate.layout)}</> : renderSummaryRow("IGST", selectedQuotation.igst, false, selectedQuotationTemplate.layout))}
                  {renderSummaryRow("Grand Total", selectedQuotation.grandTotal, true, selectedQuotationTemplate.layout)}
                </div>
                <div className="mt-2 flex min-h-20 justify-end">
                  {selectedQuotationCompany?.companySealSignature && <Image src={selectedQuotationCompany.companySealSignature} alt="" width={320} height={160} unoptimized loading="eager" className="h-16 w-40 object-contain" />}
                </div>
              </div>
            </div>}
            </DocumentPreviewPaper>
            <div data-print-exclude className="px-5 pb-5 sm:px-7">
              <LetterheadCalibrationPanel
                key={`${selectedQuotationCompany?.id ?? "no-company"}:${selectedQuotation.templateId}`}
                company={selectedQuotationCompany}
                customLetterheadActive={selectedQuotationLetterheadMode}
                onChange={({ letterheadTopMarginMm, letterheadBottomMarginMm, letterheadLeftPaddingMm, letterheadRightPaddingMm, letterheadContentScalePercent }) => setLiveQuotationCalibration({
                  documentNumber: selectedQuotation.quotationNumber,
                  settings: {
                    letterheadTopMarginMm,
                    letterheadBottomMarginMm,
                    letterheadLeftPaddingMm,
                    letterheadRightPaddingMm,
                    letterheadContentScalePercent,
                  },
                })}
                onSaved={(updatedCompany) => {
                  setCompanies((current) => current.map((company) => company.id === updatedCompany.id ? updatedCompany : company));
                  setLiveQuotationCalibration(null);
                }}
              />
            </div>
            <footer data-print-exclude className="flex flex-wrap justify-end gap-3 border-t border-slate-200 px-5 py-4 sm:px-7">
              {!isConvertedOrLinked(selectedQuotation) && selectedQuotation.status !== "Accepted" && <button type="button" onClick={() => void markQuotationAccepted(selectedQuotation)} disabled={acceptingQuotationId === selectedQuotation.id} className="rounded-lg border border-emerald-200 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60">{acceptingQuotationId === selectedQuotation.id ? "Updating..." : "Mark Accepted"}</button>}
              {selectedQuotation.status === "Accepted" && !selectedQuotation.convertedInvoiceId && !selectedQuotation.convertedInvoiceNumber && <button type="button" onClick={() => void convertToInvoice(selectedQuotation)} disabled={convertingQuotationId === selectedQuotation.id} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60">{convertingQuotationId === selectedQuotation.id ? "Converting..." : "Convert to Invoice / Bill"}</button>}
              {(selectedQuotation.convertedInvoiceId || selectedQuotation.convertedInvoiceNumber) && <a href={selectedQuotation.convertedInvoiceId ? `/invoices?invoiceId=${selectedQuotation.convertedInvoiceId}` : `/invoices?invoiceNumber=${encodeURIComponent(selectedQuotation.convertedInvoiceNumber)}`} className="self-center rounded-lg border border-indigo-200 px-4 py-2.5 text-sm font-semibold text-indigo-800 hover:bg-indigo-50">View Invoice{selectedQuotation.convertedInvoiceNumber ? ` · ${selectedQuotation.convertedInvoiceNumber}` : ""}</a>}
              {isConvertedOrLinked(selectedQuotation) && <button type="button" onClick={() => void revertQuotation(selectedQuotation)} disabled={revertingQuotationId === selectedQuotation.id} className="rounded-lg border border-amber-200 px-4 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-60">{revertingQuotationId === selectedQuotation.id ? "Reverting..." : "Revert to Accepted"}</button>}
              <button type="button" onClick={() => void downloadQuotationDocument(selectedQuotation)} className="rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-300">Save as PDF</button>
              <button type="button" onClick={() => void printQuotationDocument(selectedQuotation)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50">Print</button>
              <button type="button" onClick={() => openEditQuotation(selectedQuotation)} className="rounded-lg border border-blue-200 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-50">Edit Quotation</button>
              <button type="button" onClick={() => { setSelectedQuotation(null); setLiveQuotationCalibration(null); }} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50">Close</button>
            </footer>
          </article>
        </div>
      )}
    </main>
  );
}
