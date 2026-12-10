"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { financialYearForDate, financialYearRange, roundMoney } from "@/lib/accounting-math";
import type { Purchase, PurchaseReturn } from "@/lib/accounting-types";
import type { CompanyProfile } from "@/lib/company-types";
import {
  applyAggregateOpeningItc,
  calculateGstUtilization,
  calculatePurchaseRequirement,
  type GstTaxHeads,
} from "@/lib/gst-calculations";

type InvoiceRecord = {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate?: string;
  companyId: number;
  companySnapshot?: { companyName?: string; gstin?: string };
  billTo?: { name?: string; companyName?: string; gstin?: string };
  taxMode?: "local" | "interstate";
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess?: number;
  cessAmount?: number;
  items?: Array<{ cess?: number; cessAmount?: number }>;
  grandTotal: number;
  status: string;
};

type ItcEligibility = "pending" | "eligible" | "ineligible";
type SupplierMatchStatus = "pending" | "matched" | "not-matched";

type ItcMatchRecord = {
  id: number;
  companyId: number;
  purchaseId: number;
  financialYear: string;
  eligibility: ItcEligibility;
  supplierStatus: SupplierMatchStatus;
  updatedAt: string;
};

type OpeningItcRecord = {
  id: number;
  companyId: number;
  financialYear: string;
  amount: number;
  heads?: GstTaxHeads;
  updatedAt: string;
};

type PurchaseRow = {
  id: string;
  purchaseId: number | null;
  companyId: number;
  recordType: "Purchase" | "Purchase Return";
  date: string;
  number: string;
  supplier: string;
  gstin: string;
  supplyType: string;
  companyName: string;
  companyGstin: string;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  cessRecorded: boolean;
  eligibleHeads: GstTaxHeads;
  eligibleItc: number;
  ineligibleItc: number;
  pendingItc: number;
  eligibility: ItcEligibility;
  supplierStatus: SupplierMatchStatus;
  total: number;
  status: string;
};

type Totals = {
  taxable: number;
  heads: GstTaxHeads;
  gst: number;
  total: number;
  cessRecorded: boolean;
};

type PeriodPreset = "current-month" | "previous-month" | "current-quarter" | "financial-year" | "custom";
type PeriodRange = { start: string; end: string };
type CessRecord = {
  cess?: unknown;
  cessAmount?: unknown;
  items?: unknown;
};

const periodOptions: Array<{ value: PeriodPreset; label: string }> = [
  { value: "current-month", label: "Current Month" },
  { value: "previous-month", label: "Previous Month" },
  { value: "current-quarter", label: "Current Quarter" },
  { value: "financial-year", label: "Financial Year" },
  { value: "custom", label: "Custom Date Range" },
];
const inputClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

function responseError(data: unknown, fallback: string) {
  return typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
    ? data.error
    : fallback;
}

async function fetchArray<T>(url: string, fallback: string): Promise<T[]> {
  const response = await fetch(url, { cache: "no-store" });
  const data: unknown = await response.json();
  if (!response.ok) throw new Error(responseError(data, fallback));
  if (!Array.isArray(data)) throw new Error(fallback);
  return data as T[];
}

function amount(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function dateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function periodRange(
  preset: PeriodPreset,
  financialYear: string,
  customStart: string,
  customEnd: string,
  now = new Date(),
): PeriodRange | null {
  if (preset === "financial-year") return financialYearRange(financialYear);
  if (preset === "custom") {
    return customStart && customEnd && customStart <= customEnd
      ? { start: customStart, end: customEnd }
      : null;
  }
  if (preset === "previous-month") {
    return {
      start: dateInputValue(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
      end: dateInputValue(new Date(now.getFullYear(), now.getMonth(), 0)),
    };
  }
  if (preset === "current-quarter") {
    const fiscalMonth = (now.getMonth() + 9) % 12;
    const quarterStartMonth = (3 + Math.floor(fiscalMonth / 3) * 3) % 12;
    return {
      start: dateInputValue(new Date(now.getFullYear(), quarterStartMonth, 1)),
      end: dateInputValue(new Date(now.getFullYear(), quarterStartMonth + 3, 0)),
    };
  }
  return {
    start: dateInputValue(new Date(now.getFullYear(), now.getMonth(), 1)),
    end: dateInputValue(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  };
}

function money(value: number) {
  const number = Number(value) || 0;
  const formatted = Math.abs(number).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${number < 0 ? "−" : ""}₹${formatted}`;
}

function csvCell(value: unknown) {
  let text = String(value ?? "");
  if (typeof value !== "number" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function csvAmount(value: number) {
  return roundMoney(value);
}

function dateLabel(value: string) {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function financialYears(dates: string[]) {
  const years = new Set([financialYearForDate(new Date())]);
  for (const date of dates) {
    if (date && !Number.isNaN(Date.parse(`${date.slice(0, 10)}T00:00:00`))) years.add(financialYearForDate(date.slice(0, 10)));
  }
  return [...years].sort((first, second) => Number(second.match(/\d{4}/)?.[0]) - Number(first.match(/\d{4}/)?.[0]));
}

function matchesPeriod(dateValue: string, range: PeriodRange | null) {
  const date = dateValue.slice(0, 10);
  return Boolean(range && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= range.start && date <= range.end);
}

function hasExcludedStatus(status: string) {
  return ["cancelled", "canceled", "deleted", "void"].includes(status.trim().toLowerCase());
}

function hasExcludedInvoiceStatus(status: string) {
  return ["cancelled", "canceled", "deleted"].includes(status.trim().toLowerCase());
}

function isDraft(status: string) {
  return status.trim().toLowerCase() === "draft";
}

function cessAmount(record: CessRecord) {
  if (record.cessAmount !== undefined && record.cessAmount !== null) {
    return { amount: amount(record.cessAmount), recorded: true };
  }
  if (record.cess !== undefined && record.cess !== null) {
    return { amount: amount(record.cess), recorded: true };
  }
  const recordedItems = Array.isArray(record.items)
    ? record.items.flatMap((item) => {
      if (typeof item !== "object" || item === null) return [];
      const itemRecord = item as Record<string, unknown>;
      const itemCess = itemRecord.cessAmount ?? itemRecord.cess;
      return itemCess === undefined || itemCess === null ? [] : [amount(itemCess)];
    })
    : [];
  return {
    amount: recordedItems.reduce((sum, item) => sum + item, 0),
    recorded: recordedItems.length > 0,
  };
}

function taxHeads(record: { cgst?: unknown; sgst?: unknown; igst?: unknown } & CessRecord): GstTaxHeads {
  return {
    igst: amount(record.igst),
    cgst: amount(record.cgst),
    sgst: amount(record.sgst),
    cess: cessAmount(record).amount,
  };
}

function totalTax(heads: GstTaxHeads) {
  return roundMoney(heads.igst + heads.cgst + heads.sgst + heads.cess);
}

function sumTaxHeads(rows: GstTaxHeads[]): GstTaxHeads {
  return {
    igst: roundMoney(rows.reduce((sum, row) => sum + row.igst, 0)),
    cgst: roundMoney(rows.reduce((sum, row) => sum + row.cgst, 0)),
    sgst: roundMoney(rows.reduce((sum, row) => sum + row.sgst, 0)),
    cess: roundMoney(rows.reduce((sum, row) => sum + row.cess, 0)),
  };
}

function matchKey(companyId: number, purchaseId: number) {
  return `${companyId}:${purchaseId}`;
}

function classifyItc(heads: GstTaxHeads, eligibility: ItcEligibility, supplierStatus: SupplierMatchStatus) {
  const total = totalTax(heads);
  const confirmedEligible = eligibility === "eligible" && supplierStatus === "matched";
  const confirmedIneligible = eligibility === "ineligible";
  return {
    eligibleHeads: confirmedEligible ? heads : { igst: 0, cgst: 0, sgst: 0, cess: 0 },
    eligibleItc: confirmedEligible ? total : 0,
    ineligibleItc: confirmedIneligible ? total : 0,
    pendingItc: confirmedEligible || confirmedIneligible ? 0 : total,
  };
}

function invoiceTotals(rows: InvoiceRecord[]): Totals {
  const heads = sumTaxHeads(rows.map(taxHeads));
  const taxable = roundMoney(rows.reduce((sum, row) => sum + amount(row.taxableAmount), 0));
  return {
    taxable,
    heads,
    gst: totalTax(heads),
    total: roundMoney(rows.reduce((sum, row) => sum + amount(row.grandTotal), 0)),
    cessRecorded: rows.some((row) => cessAmount(row).recorded),
  };
}

export default function GstPage() {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [purchaseReturns, setPurchaseReturns] = useState<PurchaseReturn[]>([]);
  const [itcMatches, setItcMatches] = useState<ItcMatchRecord[]>([]);
  const [companyId, setCompanyId] = useState("all");
  const [financialYear, setFinancialYear] = useState(financialYearForDate(new Date()));
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("current-month");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [activeTab, setActiveTab] = useState<"GSTR-1" | "GSTR-2B" | "GSTR-3B">("GSTR-1");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingMatchKey, setSavingMatchKey] = useState("");
  const [itcSaveError, setItcSaveError] = useState("");
  const [openingItcAmountDraft, setOpeningItcAmountDraft] = useState("0.00");
  const [openingItcLoadedKey, setOpeningItcLoadedKey] = useState("");
  const [savingOpeningItc, setSavingOpeningItc] = useState(false);
  const [openingItcLoadAttempt, setOpeningItcLoadAttempt] = useState(0);
  const [openingItcError, setOpeningItcError] = useState("");
  const [openingItcSaved, setOpeningItcSaved] = useState("");
  const [fallbackPurchaseGstRate, setFallbackPurchaseGstRate] = useState(18);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [companyList, invoiceList, purchaseList, returnList, matchList] = await Promise.all([
          fetchArray<CompanyProfile>("/api/companies", "Companies could not be loaded."),
          fetchArray<InvoiceRecord>("/api/invoices", "Invoices could not be loaded."),
          fetchArray<Purchase>("/api/purchases", "Purchases could not be loaded."),
          fetchArray<PurchaseReturn>("/api/purchase-returns", "Purchase returns could not be loaded."),
          fetchArray<ItcMatchRecord>("/api/gst/itc-matches?includeHistorical=true", "Purchase ITC reconciliation data could not be loaded."),
        ]);
        if (!active) return;
        setCompanies(companyList);
        setInvoices(invoiceList);
        setPurchases(purchaseList);
        setPurchaseReturns(returnList);
        setItcMatches(matchList);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "GST data could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const selectedRange = useMemo(
    () => periodRange(periodPreset, financialYear, customStart, customEnd),
    [periodPreset, financialYear, customStart, customEnd],
  );
  const openingFinancialYear = selectedRange
    ? financialYearForDate(selectedRange.start) === financialYearForDate(selectedRange.end)
      ? financialYearForDate(selectedRange.start)
      : null
    : null;
  const openingItcRequestKey = companyId !== "all" && openingFinancialYear
    ? `${companyId}:${openingFinancialYear}`
    : "";
  const openingItcLoading = Boolean(openingItcRequestKey) && openingItcLoadedKey !== openingItcRequestKey;

  useEffect(() => {
    if (!openingItcRequestKey || !openingFinancialYear || openingItcLoadedKey === openingItcRequestKey) return;

    let active = true;
    const params = new URLSearchParams({
      companyId,
      financialYear: openingFinancialYear,
    });
    void (async () => {
      try {
        const records = await fetchArray<OpeningItcRecord>(`/api/gst/opening-itc?${params.toString()}`, "Opening ITC could not be loaded.");
        if (!active) return;
        setOpeningItcError("");
        setOpeningItcSaved("");
        const record = records.find((item) => item.companyId === Number(companyId) && item.financialYear === openingFinancialYear);
        const total = record?.heads
          ? totalTax(record.heads)
          : amount(record?.amount);
        setOpeningItcAmountDraft(total.toFixed(2));
        setOpeningItcLoadedKey(openingItcRequestKey);
      } catch (loadError) {
        if (active) {
          setOpeningItcError(loadError instanceof Error ? loadError.message : "Opening ITC could not be loaded.");
        }
      }
    })();
    return () => { active = false; };
  }, [companyId, openingFinancialYear, openingItcLoadAttempt, openingItcLoadedKey, openingItcRequestKey]);

  const years = useMemo(() => financialYears([
    ...invoices.map((invoice) => invoice.invoiceDate),
    ...purchases.map((purchase) => purchase.billDate),
    ...purchaseReturns.map((record) => record.returnDate),
  ]), [invoices, purchases, purchaseReturns]);

  const itcMatchMap = useMemo(
    () => new Map(itcMatches.map((match) => [matchKey(match.companyId, match.purchaseId), match])),
    [itcMatches],
  );

  const invoiceRows = useMemo(() => invoices
    .filter((invoice) =>
      (companyId === "all" || invoice.companyId === Number(companyId))
      && !hasExcludedInvoiceStatus(invoice.status)
      && matchesPeriod(invoice.invoiceDate, selectedRange),
    )
    .sort((first, second) => second.invoiceDate.localeCompare(first.invoiceDate)),
  [companyId, invoices, selectedRange]);

  const purchaseRows = useMemo(() => {
    const bills: PurchaseRow[] = purchases
      .filter((purchase) =>
        (companyId === "all" || purchase.companyId === Number(companyId))
        && !hasExcludedStatus(purchase.status)
        && !isDraft(purchase.status)
        && matchesPeriod(purchase.billDate, selectedRange),
      )
      .map((purchase) => {
        const match = itcMatchMap.get(matchKey(purchase.companyId, purchase.id));
        const eligibility = match?.eligibility ?? "pending";
        const supplierStatus = match?.supplierStatus ?? "pending";
        const cess = cessAmount(purchase);
        const heads = taxHeads(purchase);
        return {
          id: `purchase-${purchase.id}`,
          purchaseId: purchase.id,
          companyId: purchase.companyId,
          recordType: "Purchase" as const,
          date: purchase.billDate,
          number: purchase.billNumber || purchase.purchaseNumber,
          supplier: purchase.supplierSnapshot?.name || "Supplier",
          gstin: purchase.supplierSnapshot?.gstin || "",
          supplyType: purchase.taxMode === "interstate" ? "Inter-state" : "Intra-state",
          companyName: purchase.companySnapshot?.companyName || "",
          companyGstin: purchase.companySnapshot?.gstin || "",
          taxable: amount(purchase.taxableAmount),
          cgst: heads.cgst,
          sgst: heads.sgst,
          igst: heads.igst,
          cess: heads.cess,
          cessRecorded: cess.recorded,
          ...classifyItc(heads, eligibility, supplierStatus),
          eligibility,
          supplierStatus,
          total: amount(purchase.total),
          status: purchase.status,
        };
      });
    const purchasesById = new Map(purchases.map((purchase) => [purchase.id, purchase]));
    const returns: PurchaseRow[] = purchaseReturns
      .filter((record) =>
        (companyId === "all" || record.companyId === Number(companyId))
        && !hasExcludedStatus(record.status ?? "")
        && !isDraft(record.status ?? "")
        && matchesPeriod(record.returnDate, selectedRange),
      )
      .map((record) => {
        const purchase = purchasesById.get(record.purchaseId);
        const match = itcMatchMap.get(matchKey(record.companyId, record.purchaseId));
        const eligibility = match?.eligibility ?? "pending";
        const supplierStatus = match?.supplierStatus ?? "pending";
        const cess = cessAmount(record);
        const returnedHeads = taxHeads(record);
        const heads = {
          igst: -returnedHeads.igst,
          cgst: -returnedHeads.cgst,
          sgst: -returnedHeads.sgst,
          cess: -returnedHeads.cess,
        };
        return {
          id: `return-${record.id}`,
          purchaseId: record.purchaseId,
          companyId: record.companyId,
          recordType: "Purchase Return" as const,
          date: record.returnDate,
          number: record.returnNumber,
          supplier: record.supplierName || "Supplier",
          gstin: purchase?.supplierSnapshot?.gstin || "",
          supplyType: purchase?.taxMode === "interstate" ? "Inter-state" : "Intra-state",
          companyName: record.companySnapshot?.companyName || purchase?.companySnapshot?.companyName || "",
          companyGstin: record.companySnapshot?.gstin || purchase?.companySnapshot?.gstin || "",
          taxable: -amount(record.taxableAmount),
          cgst: heads.cgst,
          sgst: heads.sgst,
          igst: heads.igst,
          cess: heads.cess,
          cessRecorded: cess.recorded,
          ...classifyItc(heads, eligibility, supplierStatus),
          eligibility,
          supplierStatus,
          total: -amount(record.total),
          status: record.status || "Recorded",
        };
      });
    return [...bills, ...returns].sort((first, second) => second.date.localeCompare(first.date));
  }, [companyId, itcMatchMap, purchaseReturns, purchases, selectedRange]);

  const gstInvoices = invoiceRows;
  const gstSalesTotals = useMemo(() => invoiceTotals(gstInvoices), [gstInvoices]);
  const purchaseTotals = useMemo(() => {
    const heads = sumTaxHeads(purchaseRows.map((row) => ({
      igst: row.igst,
      cgst: row.cgst,
      sgst: row.sgst,
      cess: row.cess,
    })));
    return {
      taxable: roundMoney(purchaseRows.reduce((sum, row) => sum + row.taxable, 0)),
      heads,
      gst: totalTax(heads),
      total: roundMoney(purchaseRows.reduce((sum, row) => sum + row.total, 0)),
      cessRecorded: purchaseRows.some((row) => row.cessRecorded),
    };
  }, [purchaseRows]);
  const eligibleItcHeads = useMemo(() => sumTaxHeads(purchaseRows.map((row) => row.eligibleHeads)), [purchaseRows]);
  const eligibleItc = totalTax(eligibleItcHeads);
  const ineligibleItc = roundMoney(purchaseRows.reduce((sum, row) => sum + row.ineligibleItc, 0));
  const pendingItc = roundMoney(purchaseRows.reduce((sum, row) => sum + row.pendingItc, 0));
  const eligibleTaxablePurchases = roundMoney(purchaseRows.reduce(
    (sum, row) => sum + (row.eligibility === "eligible" && row.supplierStatus === "matched" ? row.taxable : 0),
    0,
  ));
  const openingItcAmount = openingItcRequestKey && !openingItcLoading
    ? roundMoney(Math.max(0, amount(openingItcAmountDraft)))
    : 0;
  const utilization = useMemo(
    () => calculateGstUtilization(gstSalesTotals.heads, eligibleItcHeads),
    [eligibleItcHeads, gstSalesTotals.heads],
  );
  const openingUtilization = applyAggregateOpeningItc(utilization.cashPayable, openingItcAmount);
  const openingItcApplied = openingUtilization.applied;
  const openingItcUnutilized = openingUtilization.unutilized;
  const netTaxLiability = openingUtilization.netLiability;
  const purchaseRequirement = calculatePurchaseRequirement(
    netTaxLiability,
    eligibleTaxablePurchases,
    eligibleItc,
    fallbackPurchaseGstRate,
  );
  const customRangeInvalid = periodPreset === "custom" && Boolean(customStart && customEnd && customStart > customEnd);
  const customRangeIncomplete = periodPreset === "custom" && (!customStart || !customEnd);
  const selectedCompany = companies.find((company) => String(company.id) === companyId);
  const selectedCompanyName = companyId === "all" ? "All Companies" : selectedCompany?.companyName || "Selected Company";
  const selectedPeriodName = selectedRange
    ? `${periodOptions.find((option) => option.value === periodPreset)?.label} · ${dateLabel(selectedRange.start)} – ${dateLabel(selectedRange.end)}`
    : "Select a valid date range";

  async function saveItcMatch(
    row: PurchaseRow,
    changes: Partial<Pick<ItcMatchRecord, "eligibility" | "supplierStatus">>,
  ) {
    if (row.recordType !== "Purchase" || !row.purchaseId) return;
    const key = matchKey(row.companyId, row.purchaseId);
    const current = itcMatchMap.get(key);
    const eligibility = changes.eligibility ?? current?.eligibility ?? "pending";
    const supplierStatus = changes.supplierStatus ?? current?.supplierStatus ?? "pending";
    setSavingMatchKey(key);
    setItcSaveError("");
    try {
      const response = await fetch("/api/gst/itc-matches", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: row.companyId,
          purchaseId: row.purchaseId,
          financialYear: financialYearForDate(row.date),
          eligibility,
          supplierStatus,
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "Purchase ITC reconciliation could not be saved."));
      if (typeof data !== "object" || data === null || !("purchaseId" in data)) {
        throw new Error("The reconciliation API returned an invalid response.");
      }
      const saved = data as ItcMatchRecord;
      setItcMatches((currentMatches) => [
        ...currentMatches.filter((match) => matchKey(match.companyId, match.purchaseId) !== key),
        saved,
      ]);
    } catch (saveError) {
      setItcSaveError(saveError instanceof Error ? saveError.message : "Purchase ITC reconciliation could not be saved.");
    } finally {
      setSavingMatchKey("");
    }
  }

  async function saveOpeningItc() {
    if (!openingItcRequestKey || !openingFinancialYear || companyId === "all") {
      setOpeningItcError("Select one company and a period contained within a single financial year.");
      return;
    }
    if (openingItcLoading) {
      setOpeningItcError("Wait for the existing opening ITC balance to finish loading.");
      return;
    }
    const enteredAmount = openingItcAmountDraft.trim() === "" ? 0 : Number(openingItcAmountDraft);
    if (!Number.isFinite(enteredAmount) || enteredAmount < 0) {
      setOpeningItcError("Enter a valid non-negative opening ITC amount.");
      return;
    }

    setSavingOpeningItc(true);
    setOpeningItcError("");
    setOpeningItcSaved("");
    try {
      const response = await fetch("/api/gst/opening-itc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: Number(companyId),
          financialYear: openingFinancialYear,
          amount: roundMoney(enteredAmount),
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "Opening ITC could not be saved."));
      if (typeof data !== "object" || data === null || !("amount" in data)) {
        throw new Error("The opening ITC API returned an invalid response.");
      }
      const saved = data as OpeningItcRecord;
      setOpeningItcAmountDraft(amount(saved.amount).toFixed(2));
      setOpeningItcLoadedKey(openingItcRequestKey);
      setOpeningItcSaved(`Opening ITC saved for ${openingFinancialYear}.`);
    } catch (saveError) {
      setOpeningItcError(saveError instanceof Error ? saveError.message : "Opening ITC could not be saved.");
    } finally {
      setSavingOpeningItc(false);
    }
  }

  function downloadCaCsv() {
    if (!selectedRange) return;
    const headers = [
      "Record Type",
      "Invoice / Bill No",
      "Date",
      "Client / Company Name",
      "GSTIN",
      "Supply Type",
      "Taxable Value",
      "CGST",
      "SGST",
      "IGST",
      "Cess",
      "Eligible ITC",
      "Ineligible ITC",
      "Pending ITC",
      "Total Amount",
      "ERP Company Name",
      "ERP Company GSTIN",
      "Status",
    ];
    const invoiceLines = gstInvoices.map((invoice) => [
      "Sales Invoice",
      invoice.invoiceNumber,
      invoice.invoiceDate,
      invoice.billTo?.companyName || invoice.billTo?.name || "",
      invoice.billTo?.gstin || "",
      invoice.taxMode === "interstate" ? "Inter-state" : "Intra-state",
      csvAmount(amount(invoice.taxableAmount)),
      csvAmount(amount(invoice.cgst)),
      csvAmount(amount(invoice.sgst)),
      csvAmount(amount(invoice.igst)),
      csvAmount(cessAmount(invoice).amount),
      "",
      "",
      "",
      csvAmount(amount(invoice.grandTotal)),
      invoice.companySnapshot?.companyName || "",
      invoice.companySnapshot?.gstin || "",
      invoice.status,
    ]);
    const purchaseLines = purchaseRows.map((purchase) => [
      purchase.recordType,
      purchase.number,
      purchase.date,
      purchase.supplier,
      purchase.gstin,
      purchase.supplyType,
      csvAmount(purchase.taxable),
      csvAmount(purchase.cgst),
      csvAmount(purchase.sgst),
      csvAmount(purchase.igst),
      csvAmount(purchase.cess),
      csvAmount(purchase.eligibleItc),
      csvAmount(purchase.ineligibleItc),
      csvAmount(purchase.pendingItc),
      csvAmount(purchase.total),
      purchase.companyName,
      purchase.companyGstin,
      purchase.status,
    ]);
    const csv = [headers, ...invoiceLines, ...purchaseLines]
      .map((row) => row.map((value) => typeof value === "number" ? value.toFixed(2) : csvCell(value)).join(","))
      .join("\r\n");
    const file = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `GST-CA-${companyId === "all" ? "all-companies" : selectedCompany?.code || companyId}-${selectedRange.start}-to-${selectedRange.end}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadCaJson() {
    if (!selectedRange) return;
    const json = {
      generatedAt: new Date().toISOString(),
      filters: {
        companyId: companyId === "all" ? null : Number(companyId),
        companyName: selectedCompanyName,
        preset: periodPreset,
        startDate: selectedRange.start,
        endDate: selectedRange.end,
      },
      gstr1: {
        salesInvoices: gstInvoices.map((invoice) => ({
          invoiceNumber: invoice.invoiceNumber,
          date: invoice.invoiceDate,
          dueDate: invoice.dueDate,
          clientName: invoice.billTo?.companyName || invoice.billTo?.name || "",
          clientGstin: invoice.billTo?.gstin || "",
          supplyType: invoice.taxMode === "interstate" ? "inter-state" : "intra-state",
          taxableValue: amount(invoice.taxableAmount),
          cgst: amount(invoice.cgst),
          sgst: amount(invoice.sgst),
          igst: amount(invoice.igst),
          cess: cessAmount(invoice).amount,
          total: amount(invoice.grandTotal),
        })),
        totals: gstSalesTotals,
      },
      gstr2b: {
        purchaseEntries: purchaseRows.map((purchase) => ({
          recordType: purchase.recordType,
          documentNumber: purchase.number,
          date: purchase.date,
          supplierName: purchase.supplier,
          supplierGstin: purchase.gstin,
          supplyType: purchase.supplyType === "Inter-state" ? "inter-state" : "intra-state",
          taxableValue: roundMoney(purchase.taxable),
          cgst: roundMoney(purchase.cgst),
          sgst: roundMoney(purchase.sgst),
          igst: roundMoney(purchase.igst),
          cess: roundMoney(purchase.cess),
          eligibleItc: roundMoney(purchase.eligibleItc),
          ineligibleItc: roundMoney(purchase.ineligibleItc),
          pendingItc: roundMoney(purchase.pendingItc),
          eligibility: purchase.eligibility,
          supplierStatus: purchase.supplierStatus,
          total: roundMoney(purchase.total),
          status: purchase.status,
        })),
        totals: {
          taxableValue: purchaseTotals.taxable,
          ...purchaseTotals.heads,
          eligibleItc,
          ineligibleItc,
          pendingItc,
          total: purchaseTotals.total,
        },
      },
      gstr3b: {
        outputTax: gstSalesTotals.heads,
        eligibleItc: eligibleItcHeads,
        openingItcFinancialYear: openingFinancialYear,
        openingItcAmount,
        openingItcApplied,
        openingItcUnutilized,
        cashPayableBeforeOpeningItc: utilization.cashPayable,
        netTaxLiability,
        itcReversalsByTaxHead: utilization.itcReversalByHead,
        setOffAppliedByTaxHead: utilization.appliedByHead,
        cashPayableByTaxHead: utilization.payableByHead,
        unutilizedItc: utilization.unutilizedItc,
      },
    };
    const file = new Blob([JSON.stringify(json, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `GST-Portal-Preparation-${companyId === "all" ? "all-companies" : selectedCompany?.code || companyId}-${selectedRange.start}-to-${selectedRange.end}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function printCaSummary() {
    window.print();
  }

  const tabs: Array<{ id: "GSTR-1" | "GSTR-2B" | "GSTR-3B"; label: string }> = [
    { id: "GSTR-1", label: "GSTR-1 · Sales" },
    { id: "GSTR-2B", label: "GSTR-2B · Purchases / ITC" },
    { id: "GSTR-3B", label: "GSTR-3B · Monthly Summary" },
  ];

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/accounts-finance" className="text-xs font-semibold text-indigo-700 hover:text-indigo-900">← Accounts &amp; Finance</Link>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">GST Hub</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">Actual issued sales, reconciled purchase ITC, and tax-head-wise liability for the selected period.</p>
          </div>
          <a href="https://services.gst.gov.in/" target="_blank" rel="noopener noreferrer" className="rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800">Open GST Portal ↗</a>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-5 p-5 md:p-8">
        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}

        <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4" aria-label="GST filters">
          <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-slate-600">
            Company
            <select aria-label="Company" className={inputClass} value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
              <option value="all">All Companies</option>
              {companies.map((company) => <option key={company.id} value={String(company.id)}>{company.companyName}</option>)}
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-slate-600">
            Period
            <select aria-label="Period" className={inputClass} value={periodPreset} onChange={(event) => setPeriodPreset(event.target.value as PeriodPreset)}>
              {periodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          {periodPreset === "financial-year" && (
            <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-slate-600">
              Financial Year
              <select aria-label="Financial year" className={inputClass} value={financialYear} onChange={(event) => setFinancialYear(event.target.value)}>
                {years.map((year) => <option key={year} value={year}>{year}</option>)}
              </select>
            </label>
          )}
          {periodPreset === "custom" && (
            <>
              <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-slate-600">
                Start date
                <input aria-label="Start date" type="date" className={inputClass} value={customStart} onChange={(event) => setCustomStart(event.target.value)} />
              </label>
              <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-slate-600">
                End date
                <input aria-label="End date" type="date" className={inputClass} value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} />
              </label>
            </>
          )}
          <p className="self-end pb-2 text-xs text-slate-500 sm:col-span-2 lg:col-span-1 lg:text-right">
            {loading ? "Loading…" : `${gstInvoices.length} GST invoices · ${purchaseRows.length} purchase / return entries`}
          </p>
          {customRangeIncomplete && <p role="status" className="text-xs text-indigo-700 sm:col-span-2">Choose both start and end dates to view a custom period.</p>}
          {customRangeInvalid && <p role="alert" className="text-xs text-rose-700 sm:col-span-2">End date must be on or after the start date.</p>}
        </section>
        {!selectedRange && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Select a valid period to calculate GST totals.</p>}

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="ca-export-title">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 id="ca-export-title" className="text-base font-bold text-slate-900">CA Export Center</h2>
              <p className="mt-1 text-sm text-slate-500">Exports use the selected company and period: <span className="font-medium text-slate-700">{selectedCompanyName} · {selectedPeriodName}</span></p>
            </div>
            <p className="text-xs text-slate-500">PDF opens the print dialog; choose “Save as PDF”.</p>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <button type="button" onClick={downloadCaCsv} disabled={loading || !selectedRange} className="flex items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-white px-4 py-3 text-sm font-semibold text-indigo-800 hover:bg-indigo-50 disabled:cursor-wait disabled:opacity-60">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8"><path d="M4 4.75h16v14.5H4zM4 9.5h16M9.3 9.5v9.75m5.4-9.75v9.75M4 14.25h16" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Download Excel / CSV
            </button>
            <button type="button" onClick={downloadCaJson} disabled={loading || !selectedRange} className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8"><path d="m8 6-5 6 5 6m8-12 5 6-5 6m-2-14-4 16" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Download JSON
            </button>
            <button type="button" onClick={printCaSummary} disabled={loading || !selectedRange} className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8"><path d="M7 8V4h10v4M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v6H7z" strokeLinecap="round" strokeLinejoin="round" /><path d="M17 11h.01" strokeLinecap="round" /></svg>
              Download PDF Summary
            </button>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div role="tablist" aria-label="GST sections" className="grid border-b border-slate-200 sm:grid-cols-3">
            {tabs.map((tab) => (
              <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} onClick={() => setActiveTab(tab.id)} className={`border-b-2 px-4 py-4 text-left text-sm font-semibold transition ${activeTab === tab.id ? "border-indigo-600 bg-indigo-50/60 text-indigo-800" : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}>
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === "GSTR-1" && (
            <div role="tabpanel">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-bold text-slate-900">Sales invoices</h2>
                <p className="mt-1 text-xs text-slate-500">All saved invoices contribute to output GST unless cancelled or deleted.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Invoice No</th>
                      <th className="px-5 py-3 font-semibold">Date</th>
                      <th className="px-5 py-3 font-semibold">Client Name</th>
                      <th className="px-5 py-3 text-right font-semibold">Taxable Value</th>
                      <th className="px-5 py-3 text-right font-semibold">CGST</th>
                      <th className="px-5 py-3 text-right font-semibold">SGST</th>
                      <th className="px-5 py-3 text-right font-semibold">IGST</th>
                      <th className="px-5 py-3 text-right font-semibold">Cess</th>
                      <th className="px-5 py-3 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoiceRows.map((invoice, index) => (
                      <tr key={invoice.id} className={index % 2 ? "bg-slate-50/60" : "bg-white"}>
                        <td className="whitespace-nowrap px-5 py-3.5 font-semibold text-slate-900">
                          {invoice.invoiceNumber}
                          {isDraft(invoice.status) && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Draft · included</span>}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-slate-600">{dateLabel(invoice.invoiceDate)}</td>
                        <td className="px-5 py-3.5 text-slate-700">{invoice.billTo?.name || invoice.billTo?.companyName || "—"}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(amount(invoice.taxableAmount))}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(amount(invoice.cgst))}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(amount(invoice.sgst))}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(amount(invoice.igst))}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{cessAmount(invoice).recorded ? money(cessAmount(invoice).amount) : "Not recorded"}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right font-semibold tabular-nums">{money(amount(invoice.grandTotal))}</td>
                      </tr>
                    ))}
                    {!loading && invoiceRows.length === 0 && <tr><td colSpan={9} className="px-5 py-12 text-center text-slate-500">No sales invoices found for these filters.</td></tr>}
                  </tbody>
                  {invoiceRows.length > 0 && (
                    <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-800">
                      <tr>
                        <td colSpan={3} className="px-5 py-3.5">Total GST invoices</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(gstSalesTotals.taxable)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(gstSalesTotals.heads.cgst)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(gstSalesTotals.heads.sgst)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(gstSalesTotals.heads.igst)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{gstSalesTotals.cessRecorded ? money(gstSalesTotals.heads.cess) : "Not recorded"}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(gstSalesTotals.total)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {activeTab === "GSTR-2B" && (
            <div role="tabpanel">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-bold text-slate-900">Purchases and input tax credit</h2>
                <p className="mt-1 text-xs text-slate-500">Only bills marked eligible and supplier-matched are included as claimable ITC. Returns reverse the classification of their original bill.</p>
              </div>
              <div className="space-y-3 p-4">
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900">
                  Pending review, unmatched, and explicitly ineligible GST are excluded from claimable ITC. Reconcile eligibility and the supplier / GSTR-2B match for each bill.
                </p>
                {itcSaveError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">{itcSaveError}</p>}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1550px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Bill / Return No</th>
                      <th className="px-5 py-3 font-semibold">Date</th>
                      <th className="px-5 py-3 font-semibold">Supplier</th>
                      <th className="px-5 py-3 text-right font-semibold">Taxable Value</th>
                      <th className="px-5 py-3 text-right font-semibold">CGST</th>
                      <th className="px-5 py-3 text-right font-semibold">SGST</th>
                      <th className="px-5 py-3 text-right font-semibold">IGST</th>
                      <th className="px-5 py-3 text-right font-semibold">Cess</th>
                      <th className="px-5 py-3 text-right font-semibold">Eligible ITC</th>
                      <th className="px-5 py-3 text-right font-semibold">Ineligible ITC</th>
                      <th className="px-5 py-3 text-right font-semibold">Pending ITC</th>
                      <th className="px-5 py-3 font-semibold">Eligibility</th>
                      <th className="px-5 py-3 font-semibold">Supplier / 2B Match</th>
                      <th className="px-5 py-3 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {purchaseRows.map((row, index) => (
                      <tr key={row.id} className={index % 2 ? "bg-slate-50/60" : "bg-white"}>
                        <td className="whitespace-nowrap px-5 py-3.5 font-semibold text-slate-900">{row.number}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-slate-600">{dateLabel(row.date)}</td>
                        <td className="px-5 py-3.5 text-slate-700">{row.supplier}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(row.taxable)}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(row.cgst)}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(row.sgst)}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(row.igst)}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{row.cessRecorded ? money(row.cess) : "Not recorded"}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(row.eligibleItc)}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(row.ineligibleItc)}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(row.pendingItc)}</td>
                        <td className="px-5 py-3.5">
                          {row.recordType === "Purchase" && row.purchaseId ? (
                            <select
                              aria-label={`ITC eligibility for ${row.number}`}
                              className={`${inputClass} min-w-36`}
                              value={row.eligibility}
                              disabled={Boolean(savingMatchKey)}
                              onChange={(event) => void saveItcMatch(row, { eligibility: event.target.value as ItcEligibility })}
                            >
                              <option value="pending">Pending review</option>
                              <option value="eligible">Eligible</option>
                              <option value="ineligible">Ineligible</option>
                            </select>
                          ) : <span className="text-xs font-medium text-slate-600">{row.eligibility}</span>}
                        </td>
                        <td className="px-5 py-3.5">
                          {row.recordType === "Purchase" && row.purchaseId ? (
                            <select
                              aria-label={`Supplier / GSTR-2B match for ${row.number}`}
                              className={`${inputClass} min-w-40`}
                              value={row.supplierStatus}
                              disabled={Boolean(savingMatchKey)}
                              onChange={(event) => void saveItcMatch(row, { supplierStatus: event.target.value as SupplierMatchStatus })}
                            >
                              <option value="pending">Pending</option>
                              <option value="matched">Matched</option>
                              <option value="not-matched">Not matched</option>
                            </select>
                          ) : <span className="text-xs font-medium text-slate-600">{row.supplierStatus}</span>}
                          {row.recordType === "Purchase" && row.purchaseId !== null && savingMatchKey === matchKey(row.companyId, row.purchaseId) && <span className="mt-1 block text-[11px] text-slate-500">Saving…</span>}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right font-semibold tabular-nums">{money(row.total)}</td>
                      </tr>
                    ))}
                    {!loading && purchaseRows.length === 0 && <tr><td colSpan={14} className="px-5 py-12 text-center text-slate-500">No purchases or returns found for these filters.</td></tr>}
                  </tbody>
                  {purchaseRows.length > 0 && (
                    <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-800">
                      <tr>
                        <td colSpan={3} className="px-5 py-3.5">Net purchase / return totals</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(purchaseTotals.taxable)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(purchaseTotals.heads.cgst)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(purchaseTotals.heads.sgst)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(purchaseTotals.heads.igst)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{purchaseTotals.cessRecorded ? money(purchaseTotals.heads.cess) : "Not recorded"}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(eligibleItc)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(ineligibleItc)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(pendingItc)}</td>
                        <td colSpan={2} className="px-5 py-3.5">—</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(purchaseTotals.total)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {activeTab === "GSTR-3B" && (
            <div role="tabpanel" className="p-5 md:p-6">
              <div>
                <h2 className="font-bold text-slate-900">Actual tax liability &amp; utilization</h2>
                <p className="mt-1 text-sm text-slate-500">Computed from issued invoices, eligible matched ITC, and purchase returns for {selectedPeriodName}.</p>
              </div>
              <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="opening-itc-title">
                <div>
                  <h3 id="opening-itc-title" className="font-bold text-slate-900">Opening / Old ITC</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">Enter the total opening ITC amount shown on the GST portal. Draft values update net liability immediately; the aggregate is applied after current-period head-wise utilization, not assigned to a tax head. Save to persist it for this company and financial year.</p>
                </div>
                {companyId === "all" ? (
                  <p className="mt-3 rounded-lg bg-indigo-50 px-3 py-2.5 text-sm text-indigo-800">Select one company in the filters above to load or save its opening balance.</p>
                ) : !selectedRange ? (
                  <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900">Choose a valid period before editing opening ITC.</p>
                ) : !openingFinancialYear ? (
                  <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900">This custom date range spans financial years. Choose a range within one financial year to apply its opening balance safely.</p>
                ) : (
                  <>
                    <p className="mt-3 text-xs font-medium text-slate-600">{selectedCompanyName} · {openingFinancialYear}</p>
                    <label className="mt-3 grid max-w-sm gap-1.5 text-xs font-semibold text-slate-600">
                      Opening ITC total
                      <input
                        aria-label="Opening ITC total"
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        value={openingItcLoading ? "" : openingItcAmountDraft}
                        disabled={openingItcLoading || savingOpeningItc}
                        onChange={(event) => {
                          setOpeningItcAmountDraft(event.target.value);
                          setOpeningItcError("");
                          setOpeningItcSaved("");
                        }}
                        className={`${inputClass} disabled:bg-slate-100`}
                      />
                    </label>
                    {openingItcLoading && <p role="status" className="mt-3 text-xs text-slate-500">Loading saved opening ITC…</p>}
                    {openingItcError && (
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <p role="alert" className="text-sm text-rose-700">{openingItcError}</p>
                        {openingItcLoading && <button type="button" onClick={() => { setOpeningItcError(""); setOpeningItcLoadAttempt((attempt) => attempt + 1); }} className="text-sm font-semibold text-indigo-700 hover:text-indigo-900">Retry loading</button>}
                      </div>
                    )}
                    {openingItcSaved && <p role="status" className="mt-3 text-sm text-emerald-700">{openingItcSaved}</p>}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-slate-500">Current draft amount: <span className="font-semibold tabular-nums text-slate-700">{money(openingItcAmount)}</span></p>
                      <button
                        type="button"
                        onClick={() => void saveOpeningItc()}
                        disabled={openingItcLoading || savingOpeningItc}
                        className="rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {savingOpeningItc ? "Saving…" : "Save opening ITC"}
                      </button>
                    </div>
                  </>
                )}
              </section>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
                {[
                  { label: "Taxable Sales", value: money(gstSalesTotals.taxable), color: "border-t-emerald-500" },
                  { label: "Output GST", value: money(gstSalesTotals.gst), color: "border-t-sky-500" },
                  { label: "Net Eligible ITC", value: money(eligibleItc), color: "border-t-indigo-500" },
                  { label: "Opening / Old ITC", value: companyId === "all" ? "Select one company" : !openingFinancialYear ? "Single-FY range required" : openingItcLoading ? "Loading…" : money(openingItcAmount), color: "border-t-violet-500" },
                  { label: "Pending ITC (not claimed)", value: money(pendingItc), color: "border-t-amber-500" },
                  { label: "Net GST Tax Liability", value: money(netTaxLiability), color: "border-t-rose-500" },
                ].map((card) => (
                  <article key={card.label} className={`rounded-lg border border-slate-200 border-t-4 ${card.color} bg-white p-4`}>
                    <p className="text-sm text-slate-500">{card.label}</p>
                    <p className="mt-2 text-xl font-bold tabular-nums text-slate-900">{loading ? "…" : card.value}</p>
                  </article>
                ))}
              </div>

              <section className="mt-5 grid gap-4 lg:grid-cols-2" aria-labelledby="gst-breakdown-title">
                <h3 id="gst-breakdown-title" className="sr-only">Detailed tax breakdown</h3>
                <article className="rounded-xl border border-slate-200 bg-white p-4">
                  <h4 className="font-bold text-slate-900">Sales breakdown</h4>
                  <p className="mt-1 text-xs text-slate-500">All saved invoices are included unless cancelled or deleted.</p>
                  <dl className="mt-3 divide-y divide-slate-100 text-sm">
                    {[
                      ["Taxable Sales", money(gstSalesTotals.taxable)],
                      ["Output CGST", money(gstSalesTotals.heads.cgst)],
                      ["Output SGST", money(gstSalesTotals.heads.sgst)],
                      ["Output IGST", money(gstSalesTotals.heads.igst)],
                      ["Output Cess", gstSalesTotals.cessRecorded ? money(gstSalesTotals.heads.cess) : "Not recorded"],
                      ["Total Output GST", money(gstSalesTotals.gst)],
                    ].map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-2"><dt className="text-slate-600">{label}</dt><dd className="text-right font-medium tabular-nums text-slate-900">{value}</dd></div>)}
                  </dl>
                </article>
                <article className="rounded-xl border border-slate-200 bg-white p-4">
                  <h4 className="font-bold text-slate-900">Purchases and ITC breakdown</h4>
                  <p className="mt-1 text-xs text-slate-500">Purchase returns are netted in the period and reverse their original ITC classification.</p>
                  <dl className="mt-3 divide-y divide-slate-100 text-sm">
                    {[
                      ["Net Taxable Purchases", money(purchaseTotals.taxable)],
                      ["Purchase CGST", money(purchaseTotals.heads.cgst)],
                      ["Purchase SGST", money(purchaseTotals.heads.sgst)],
                      ["Purchase IGST", money(purchaseTotals.heads.igst)],
                      ["Purchase Cess", purchaseTotals.cessRecorded ? money(purchaseTotals.heads.cess) : "Not recorded"],
                      ["Eligible matched ITC", money(eligibleItc)],
                      ["Explicitly ineligible ITC", money(ineligibleItc)],
                      ["Pending / unmatched ITC", money(pendingItc)],
                    ].map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-2"><dt className="text-slate-600">{label}</dt><dd className="text-right font-medium tabular-nums text-slate-900">{value}</dd></div>)}
                  </dl>
                </article>
              </section>

              <section className="mt-5 rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="itc-utilization-title">
                <h3 id="itc-utilization-title" className="font-bold text-slate-900">Tax-head ITC utilization</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">Current-period eligible ITC is utilized by tax head. Set-off order: IGST against IGST, then CGST, then SGST; CGST against CGST then IGST; SGST against SGST then IGST; Cess against Cess only. The portal’s aggregate opening amount is applied separately to remaining overall liability.</p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                      <tr><th className="px-3 py-2 font-semibold">Tax Head</th><th className="px-3 py-2 text-right font-semibold">Output Tax</th><th className="px-3 py-2 text-right font-semibold">ITC Reversal</th><th className="px-3 py-2 text-right font-semibold">Eligible ITC Applied</th><th className="px-3 py-2 text-right font-semibold">Cash Payable Before Opening ITC</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {([
                        ["IGST", "igst"],
                        ["CGST", "cgst"],
                        ["SGST", "sgst"],
                        ["Cess", "cess"],
                      ] as Array<[string, keyof GstTaxHeads]>).map(([label, head]) => (
                        <tr key={head}>
                          <th className="px-3 py-2 text-left font-medium text-slate-700">{label}</th>
                          <td className="px-3 py-2 text-right tabular-nums">{money(gstSalesTotals.heads[head])}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{money(utilization.itcReversalByHead[head])}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{money(utilization.appliedByHead[head])}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(utilization.payableByHead[head])}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t border-slate-200 bg-slate-50 font-bold">
                      <tr><td className="px-3 py-2">Total</td><td className="px-3 py-2 text-right tabular-nums">{money(gstSalesTotals.gst)}</td><td className="px-3 py-2 text-right tabular-nums">{money(totalTax(utilization.itcReversalByHead))}</td><td className="px-3 py-2 text-right tabular-nums">{money(totalTax(utilization.appliedByHead))}</td><td className="px-3 py-2 text-right tabular-nums">{money(utilization.cashPayable)}</td></tr>
                    </tfoot>
                  </table>
                </div>
                <p className="mt-3 text-xs text-slate-500">Unutilized current-period eligible ITC after tax-head set-off: IGST {money(utilization.unutilizedItc.igst)}, CGST {money(utilization.unutilizedItc.cgst)}, SGST {money(utilization.unutilizedItc.sgst)}, Cess {money(utilization.unutilizedItc.cess)}.</p>
                <p className="mt-2 text-xs text-slate-600">Opening ITC total {money(openingItcAmount)}; applied to remaining overall liability {money(openingItcApplied)}; unutilized opening balance {money(openingItcUnutilized)}. This aggregate is not assigned to a tax head.</p>
              </section>

              <section className="mt-5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 md:p-5" aria-labelledby="tax-planning-title">
                <h3 id="tax-planning-title" className="font-bold text-slate-900">Purchase requirement analysis <span className="font-normal text-indigo-700">(projection)</span></h3>
                <p className="mt-1 text-xs leading-5 text-slate-600">Uses the weighted rate from eligible, supplier-matched purchase records when available; otherwise it uses the selected standard rate. This projection does not create ITC eligibility or recommend recording purchases that did not occur.</p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <article className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Remaining Net Tax Liability</p>
                    <p className="mt-2 text-lg font-bold tabular-nums text-slate-900">{loading ? "…" : money(netTaxLiability)}</p>
                  </article>
                  <article className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Actual Average Eligible GST Rate</p>
                    <p className="mt-2 text-lg font-bold tabular-nums text-slate-900">{loading ? "…" : purchaseRequirement.weightedEligibleGstRate === null ? `${purchaseRequirement.gstRate}% GST${purchaseRequirement.gstRate === 18 ? " (Default)" : ""}` : `${purchaseRequirement.weightedEligibleGstRate.toFixed(2)}%`}</p>
                    {purchaseRequirement.weightedEligibleGstRate === null ? (
                      <label className="mt-2 grid gap-1 text-xs font-medium text-slate-600">
                        Estimate rate
                        <select
                          aria-label="Estimated purchase GST rate"
                          className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800"
                          value={fallbackPurchaseGstRate}
                          onChange={(event) => setFallbackPurchaseGstRate(Number(event.target.value))}
                        >
                          <option value={18}>18% GST (Default)</option>
                          <option value={12}>12% GST</option>
                          <option value={28}>28% GST</option>
                          <option value={5}>5% GST</option>
                        </select>
                      </label>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">Eligible matched GST ÷ eligible taxable purchases</p>
                    )}
                  </article>
                  <article className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Estimated Taxable Purchase Required</p>
                    <p className="mt-2 text-lg font-bold tabular-nums text-indigo-900">{loading ? "…" : money(purchaseRequirement.estimatedTaxablePurchase)}</p>
                  </article>
                  <article className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Additional Eligible ITC Required</p>
                    <p className="mt-2 text-lg font-bold tabular-nums text-slate-900">{loading ? "…" : money(purchaseRequirement.additionalItcRequired)}</p>
                  </article>
                </div>
                <p role="status" className="mt-3 rounded-lg border border-indigo-100 bg-white px-3 py-2.5 text-sm leading-6 text-slate-700">
                  {loading
                    ? "Calculating from recorded purchase data…"
                    : purchaseRequirement.weightedEligibleGstRate === null
                      ? `Calculated using ${purchaseRequirement.gstRate}% standard GST rate (switchable above) until supplier purchase bills are reconciled in GSTR-2B.`
                      : `${money(netTaxLiability)} remaining liability ÷ ${purchaseRequirement.weightedEligibleGstRate.toFixed(2)}% actual eligible purchase rate = ${money(purchaseRequirement.estimatedTaxablePurchase)} projected taxable purchases. Additional eligible ITC required is ${money(purchaseRequirement.additionalItcRequired)}.`}
                </p>
              </section>

              <div className="mt-4 space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
                <p>The portal’s aggregate opening ITC is applied separately to the overall liability after current-period tax-head utilization. It is not allocated to IGST/CGST/SGST/Cess in the tax-head table.</p>
                <p>Cess is shown only when explicitly present in source records. Current invoice and purchase models do not expose a cess field; unavailable cess is reported as “Not recorded,” not inferred as zero.</p>
              </div>
            </div>
          )}
        </section>

        <p className="text-xs leading-5 text-slate-500">GST figures are a management summary based on recorded invoices, purchases, and returns. Confirm eligibility and filing values with your tax adviser.</p>
      </div>

      <section id="gst-ca-print-summary" className="hidden print:block">
        <h1 className="text-2xl font-bold">GST Summary for CA</h1>
        <p className="mt-2 text-sm"><strong>Company:</strong> {selectedCompanyName}</p>
        <p className="mt-1 text-sm"><strong>Period:</strong> {selectedPeriodName}</p>
        <p className="mt-1 text-sm"><strong>Generated:</strong> {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })}</p>

        <h2 className="mt-8 border-b border-slate-300 pb-2 text-lg font-bold">GST Sales (Cancelled and Deleted Excluded)</h2>
        <table className="mt-3 w-full border-collapse text-sm">
          <tbody>
            <tr><th className="border border-slate-300 p-2 text-left">Taxable Value</th><td className="border border-slate-300 p-2 text-right">{money(gstSalesTotals.taxable)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">CGST</th><td className="border border-slate-300 p-2 text-right">{money(gstSalesTotals.heads.cgst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">SGST</th><td className="border border-slate-300 p-2 text-right">{money(gstSalesTotals.heads.sgst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">IGST</th><td className="border border-slate-300 p-2 text-right">{money(gstSalesTotals.heads.igst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Cess</th><td className="border border-slate-300 p-2 text-right">{gstSalesTotals.cessRecorded ? money(gstSalesTotals.heads.cess) : "Not recorded"}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Output GST</th><td className="border border-slate-300 p-2 text-right">{money(gstSalesTotals.gst)}</td></tr>
          </tbody>
        </table>

        <h2 className="mt-8 border-b border-slate-300 pb-2 text-lg font-bold">Purchases and Returns</h2>
        <table className="mt-3 w-full border-collapse text-sm">
          <tbody>
            <tr><th className="border border-slate-300 p-2 text-left">Net Taxable Value</th><td className="border border-slate-300 p-2 text-right">{money(purchaseTotals.taxable)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">CGST</th><td className="border border-slate-300 p-2 text-right">{money(purchaseTotals.heads.cgst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">SGST</th><td className="border border-slate-300 p-2 text-right">{money(purchaseTotals.heads.sgst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">IGST</th><td className="border border-slate-300 p-2 text-right">{money(purchaseTotals.heads.igst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Cess</th><td className="border border-slate-300 p-2 text-right">{purchaseTotals.cessRecorded ? money(purchaseTotals.heads.cess) : "Not recorded"}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Eligible matched ITC</th><td className="border border-slate-300 p-2 text-right">{money(eligibleItc)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Pending ITC</th><td className="border border-slate-300 p-2 text-right">{money(pendingItc)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Ineligible ITC</th><td className="border border-slate-300 p-2 text-right">{money(ineligibleItc)}</td></tr>
          </tbody>
        </table>

        <h2 className="mt-8 border-b border-slate-300 pb-2 text-lg font-bold">Opening / Old ITC {openingFinancialYear ? `(${openingFinancialYear})` : ""}</h2>
        <table className="mt-3 w-full border-collapse text-sm">
          <tbody>
            <tr><th className="border border-slate-300 p-2 text-left">Opening ITC amount</th><td className="border border-slate-300 p-2 text-right">{money(openingItcAmount)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Opening ITC applied to overall liability</th><td className="border border-slate-300 p-2 text-right">{money(openingItcApplied)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Unutilized opening ITC</th><td className="border border-slate-300 p-2 text-right">{money(openingItcUnutilized)}</td></tr>
          </tbody>
        </table>

        <h2 className="mt-8 border-b border-slate-300 pb-2 text-lg font-bold">Tax-head Utilization (before aggregate opening ITC)</h2>
        <table className="mt-3 w-full border-collapse text-sm">
          <tbody>
            {(["igst", "cgst", "sgst", "cess"] as const).map((head) => (
              <tr key={head}>
                <th className="border border-slate-300 p-2 text-left">{head.toUpperCase()} payable after ITC reversals and eligible set-off</th>
                <td className="border border-slate-300 p-2 text-right">{money(utilization.payableByHead[head])}</td>
              </tr>
            ))}
            <tr><th className="border border-slate-300 p-2 text-left">Cash payable before opening ITC</th><td className="border border-slate-300 p-2 text-right">{money(utilization.cashPayable)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left font-bold">Net GST Tax Liability</th><td className="border border-slate-300 p-2 text-right font-bold">{money(netTaxLiability)}</td></tr>
          </tbody>
        </table>
        <p className="mt-6 text-xs">The aggregate opening ITC is applied separately to overall liability and is not allocated to an individual tax head. Confirm portal balances and filing values with your tax adviser.</p>
      </section>

      <style jsx global>{`
        @media print {
          @page { size: A4; margin: 0; }
          html, body { margin: 0 !important; background: #fff !important; }
          body * { visibility: hidden !important; }
          #gst-ca-print-summary,
          #gst-ca-print-summary * { visibility: visible !important; }
          #gst-ca-print-summary {
            display: block !important;
            position: absolute;
            inset: 0;
            width: 210mm;
            min-height: 297mm;
            box-sizing: border-box;
            padding: 18mm;
            color: #0f172a;
            background: #fff;
          }
        }
      `}</style>
    </main>
  );
}
