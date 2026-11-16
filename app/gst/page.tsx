"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { financialYearForDate, financialYearRange, roundMoney } from "@/lib/accounting-math";
import type { Purchase, PurchaseReturn } from "@/lib/accounting-types";
import type { CompanyProfile } from "@/lib/company-types";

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
  grandTotal: number;
  status: string;
};

type OpeningItcRecord = {
  id: number;
  companyId: number;
  financialYear: string;
  amount: number;
  updatedAt: string;
};

type PurchaseRow = {
  id: string;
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
  itc: number;
  total: number;
  status: string;
};

type Totals = {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  total: number;
};

const months = [
  ["1", "January"], ["2", "February"], ["3", "March"], ["4", "April"],
  ["5", "May"], ["6", "June"], ["7", "July"], ["8", "August"],
  ["9", "September"], ["10", "October"], ["11", "November"], ["12", "December"],
];
const inputClass = "rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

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

function matchesPeriod(dateValue: string, selectedYear: string, selectedMonth: string) {
  const date = dateValue.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  if (selectedYear !== "all") {
    const range = financialYearRange(selectedYear);
    if (!range || date < range.start || date > range.end) return false;
  }
  if (selectedMonth === "all") return true;
  const month = String(Number(selectedMonth)).padStart(2, "0");
  if (selectedYear === "all") return date.slice(5, 7) === month;
  const startYear = Number(selectedYear.match(/\d{4}/)?.[0]);
  const year = Number(selectedMonth) >= 4 ? startYear : startYear + 1;
  return date.slice(0, 7) === `${year}-${month}`;
}

function invoiceTotals(rows: InvoiceRecord[]): Totals {
  const taxable = rows.reduce((sum, row) => sum + amount(row.taxableAmount), 0);
  const cgst = rows.reduce((sum, row) => sum + amount(row.cgst), 0);
  const sgst = rows.reduce((sum, row) => sum + amount(row.sgst), 0);
  const igst = rows.reduce((sum, row) => sum + amount(row.igst), 0);
  return {
    taxable: roundMoney(taxable),
    cgst: roundMoney(cgst),
    sgst: roundMoney(sgst),
    igst: roundMoney(igst),
    gst: roundMoney(cgst + sgst + igst),
    total: roundMoney(rows.reduce((sum, row) => sum + amount(row.grandTotal), 0)),
  };
}

export default function GstPage() {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [purchaseReturns, setPurchaseReturns] = useState<PurchaseReturn[]>([]);
  const [companyId, setCompanyId] = useState("all");
  const [financialYear, setFinancialYear] = useState("all");
  const [month, setMonth] = useState("all");
  const [activeTab, setActiveTab] = useState<"GSTR-1" | "GSTR-2B" | "GSTR-3B">("GSTR-1");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [openingItcRecords, setOpeningItcRecords] = useState<OpeningItcRecord[]>([]);
  const [openingItcDraft, setOpeningItcDraft] = useState("0.00");
  const [openingItcLoadedKey, setOpeningItcLoadedKey] = useState("");
  const [savingOpeningItc, setSavingOpeningItc] = useState(false);
  const [openingItcError, setOpeningItcError] = useState("");
  const [openingItcSaved, setOpeningItcSaved] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [companyList, invoiceList, purchaseList, returnList] = await Promise.all([
          fetchArray<CompanyProfile>("/api/companies", "Companies could not be loaded."),
          fetchArray<InvoiceRecord>("/api/invoices", "Invoices could not be loaded."),
          fetchArray<Purchase>("/api/purchases", "Purchases could not be loaded."),
          fetchArray<PurchaseReturn>("/api/purchase-returns", "Purchase returns could not be loaded."),
        ]);
        if (!active) return;
        setCompanies(companyList);
        setInvoices(invoiceList);
        setPurchases(purchaseList);
        setPurchaseReturns(returnList);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "GST data could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const openingItcRequestKey = financialYear === "all" ? "" : `${companyId}:${financialYear}`;
  const openingItcLoading = Boolean(openingItcRequestKey) && openingItcLoadedKey !== openingItcRequestKey;

  useEffect(() => {
    if (!openingItcRequestKey) return;
    let active = true;
    const params = new URLSearchParams({ financialYear });
    if (companyId !== "all") params.set("companyId", companyId);
    void (async () => {
      try {
        const records = await fetchArray<OpeningItcRecord>(`/api/gst/opening-itc?${params.toString()}`, "Opening ITC could not be loaded.");
        if (active) {
          setOpeningItcRecords(records);
          setOpeningItcDraft(records.reduce((sum, record) => sum + amount(record.amount), 0).toFixed(2));
          setOpeningItcError("");
        }
      } catch (loadError) {
        if (active) {
          setOpeningItcRecords([]);
          setOpeningItcDraft("0.00");
          setOpeningItcError(loadError instanceof Error ? loadError.message : "Opening ITC could not be loaded.");
        }
      } finally {
        if (active) setOpeningItcLoadedKey(openingItcRequestKey);
      }
    })();
    return () => { active = false; };
  }, [companyId, financialYear, openingItcRequestKey]);

  const years = useMemo(() => financialYears([
    ...invoices.map((invoice) => invoice.invoiceDate),
    ...purchases.map((purchase) => purchase.billDate),
    ...purchaseReturns.map((record) => record.returnDate),
  ]), [invoices, purchases, purchaseReturns]);

  const invoiceRows = useMemo(() => invoices
    .filter((invoice) =>
      (companyId === "all" || invoice.companyId === Number(companyId))
      && invoice.status !== "Cancelled"
      && matchesPeriod(invoice.invoiceDate, financialYear, month),
    )
    .sort((first, second) => second.invoiceDate.localeCompare(first.invoiceDate)),
  [companyId, financialYear, invoices, month]);

  const purchaseRows = useMemo(() => {
    const bills: PurchaseRow[] = purchases
      .filter((purchase) =>
        (companyId === "all" || purchase.companyId === Number(companyId))
        && purchase.status !== "Cancelled"
        && matchesPeriod(purchase.billDate, financialYear, month),
      )
      .map((purchase) => ({
        id: `purchase-${purchase.id}`,
        recordType: "Purchase" as const,
        date: purchase.billDate,
        number: purchase.billNumber || purchase.purchaseNumber,
        supplier: purchase.supplierSnapshot?.name || "Supplier",
        gstin: purchase.supplierSnapshot?.gstin || "",
        supplyType: purchase.taxMode === "interstate" ? "Inter-state" : "Intra-state",
        companyName: purchase.companySnapshot?.companyName || "",
        companyGstin: purchase.companySnapshot?.gstin || "",
        taxable: amount(purchase.taxableAmount),
        cgst: amount(purchase.cgst),
        sgst: amount(purchase.sgst),
        igst: amount(purchase.igst),
        itc: amount(purchase.cgst) + amount(purchase.sgst) + amount(purchase.igst),
        total: amount(purchase.total),
        status: purchase.status,
      }));
    const purchasesById = new Map(purchases.map((purchase) => [purchase.id, purchase]));
    const returns: PurchaseRow[] = purchaseReturns
      .filter((record) =>
        (companyId === "all" || record.companyId === Number(companyId))
        && record.status !== "Cancelled"
        && matchesPeriod(record.returnDate, financialYear, month),
      )
      .map((record) => {
        const purchase = purchasesById.get(record.purchaseId);
        return {
          id: `return-${record.id}`,
          recordType: "Purchase Return" as const,
          date: record.returnDate,
          number: record.returnNumber,
          supplier: record.supplierName || "Supplier",
          gstin: purchase?.supplierSnapshot?.gstin || "",
          supplyType: purchase?.taxMode === "interstate" ? "Inter-state" : "Intra-state",
          companyName: record.companySnapshot?.companyName || purchase?.companySnapshot?.companyName || "",
          companyGstin: record.companySnapshot?.gstin || purchase?.companySnapshot?.gstin || "",
          taxable: -amount(record.taxableAmount),
          cgst: -amount(record.cgst),
          sgst: -amount(record.sgst),
          igst: -amount(record.igst),
          itc: -(amount(record.cgst) + amount(record.sgst) + amount(record.igst)),
          total: -amount(record.total),
          status: record.status || "Recorded",
        };
      });
    return [...bills, ...returns].sort((first, second) => second.date.localeCompare(first.date));
  }, [companyId, financialYear, month, purchaseReturns, purchases]);

  const issuedInvoices = useMemo(() => invoiceRows.filter((invoice) => invoice.status !== "Draft"), [invoiceRows]);
  const salesTotals = useMemo(() => invoiceTotals(invoiceRows), [invoiceRows]);
  const issuedSalesTotals = useMemo(() => invoiceTotals(issuedInvoices), [issuedInvoices]);
  const purchaseTotals = useMemo(() => {
    const taxable = roundMoney(purchaseRows.reduce((sum, row) => sum + row.taxable, 0));
    const cgst = roundMoney(purchaseRows.reduce((sum, row) => sum + row.cgst, 0));
    const sgst = roundMoney(purchaseRows.reduce((sum, row) => sum + row.sgst, 0));
    const igst = roundMoney(purchaseRows.reduce((sum, row) => sum + row.igst, 0));
    return {
      taxable,
      cgst,
      sgst,
      igst,
      gst: roundMoney(cgst + sgst + igst),
      total: roundMoney(purchaseRows.reduce((sum, row) => sum + row.total, 0)),
    };
  }, [purchaseRows]);
  const purchaseItc = purchaseTotals.gst;
  const openingItc = openingItcLoading
    ? 0
    : roundMoney(openingItcRecords
      .filter((record) => record.financialYear === financialYear && (companyId === "all" || String(record.companyId) === companyId))
      .reduce((sum, record) => sum + amount(record.amount), 0));
  const netTaxPayable = roundMoney(issuedSalesTotals.gst - purchaseItc - openingItc);
  const purchaseItcOffset = roundMoney(Math.min(Math.max(0, issuedSalesTotals.gst), Math.max(0, purchaseItc)));
  const purchaseItcOffsetPercent = issuedSalesTotals.gst > 0
    ? Math.min(100, purchaseItcOffset / issuedSalesTotals.gst * 100)
    : 0;
  const remainingPurchaseItc = roundMoney(Math.max(0, purchaseItc - purchaseItcOffset));
  const currentNetOutputTaxLiability = roundMoney(issuedSalesTotals.gst - purchaseItc);
  const remainingLiabilityForPlanning = Math.max(0, netTaxPayable);
  const actualSalesGstRate = issuedSalesTotals.taxable > 0 && issuedSalesTotals.gst > 0
    ? issuedSalesTotals.gst / issuedSalesTotals.taxable * 100
    : null;
  const estimatedPurchaseValue = actualSalesGstRate !== null && remainingLiabilityForPlanning > 0
    ? roundMoney(remainingLiabilityForPlanning / (actualSalesGstRate / 100))
    : null;
  const selectedCompany = companies.find((company) => String(company.id) === companyId);
  const selectedCompanyName = companyId === "all" ? "All Companies" : selectedCompany?.companyName || "Selected Company";
  const selectedMonthName = month === "all" ? "All Months" : months.find(([value]) => value === month)?.[1] || month;
  const selectedPeriodName = `${selectedMonthName} · ${financialYear === "all" ? "All Years" : financialYear}`;

  function downloadCaCsv() {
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
      "Total Amount",
      "ERP Company Name",
      "ERP Company GSTIN",
      "Status",
    ];
    const invoiceLines = invoiceRows.map((invoice) => [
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
    anchor.download = `GST-CA-${companyId === "all" ? "all-companies" : selectedCompany?.code || companyId}-${financialYear === "all" ? "all-years" : financialYear.replace(/\s+/g, "-")}-${month === "all" ? "all-months" : months[Number(month) - 1][1]}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadCaJson() {
    const json = {
      generatedAt: new Date().toISOString(),
      filters: {
        companyId: companyId === "all" ? null : Number(companyId),
        companyName: selectedCompanyName,
        financialYear,
        month: month === "all" ? null : Number(month),
        monthName: selectedMonthName,
      },
      gstr1: {
        salesInvoices: invoiceRows.map((invoice) => ({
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
          total: amount(invoice.grandTotal),
          status: invoice.status,
        })),
        totals: salesTotals,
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
          total: roundMoney(purchase.total),
          status: purchase.status,
        })),
        totals: {
          taxableValue: purchaseTotals.taxable,
          cgst: purchaseTotals.cgst,
          sgst: purchaseTotals.sgst,
          igst: purchaseTotals.igst,
          eligibleItcBeforeReview: purchaseItc,
          total: purchaseTotals.total,
        },
      },
      gstr3b: {
        outputTax: issuedSalesTotals.gst,
        currentPurchaseItc: purchaseItc,
        openingItc,
        netTaxPayable,
      },
    };
    const file = new Blob([JSON.stringify(json, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `GST-Portal-Preparation-${companyId === "all" ? "all-companies" : selectedCompany?.code || companyId}-${financialYear === "all" ? "all-years" : financialYear.replace(/\s+/g, "-")}-${month === "all" ? "all-months" : selectedMonthName}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function printCaSummary() {
    window.print();
  }

  async function saveOpeningItc() {
    if (companyId === "all" || financialYear === "all") {
      setOpeningItcError("Select one company and financial year to save an opening ITC balance.");
      return;
    }
    if (!openingItcDraft.trim() || !Number.isFinite(Number(openingItcDraft)) || Number(openingItcDraft) < 0) {
      setOpeningItcError("Enter a valid non-negative amount.");
      return;
    }
    setSavingOpeningItc(true);
    setOpeningItcError("");
    setOpeningItcSaved("");
    try {
      const response = await fetch("/api/gst/opening-itc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: Number(companyId), financialYear, amount: Number(openingItcDraft) }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "Opening ITC could not be saved."));
      const record = data as OpeningItcRecord;
      setOpeningItcRecords([record]);
      setOpeningItcDraft(record.amount.toFixed(2));
      setOpeningItcSaved("Opening balance saved.");
    } catch (saveError) {
      setOpeningItcError(saveError instanceof Error ? saveError.message : "Opening ITC could not be saved.");
    } finally {
      setSavingOpeningItc(false);
    }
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
            <p className="mt-1 text-sm text-slate-500">A simple view of sales, purchase ITC, and monthly tax totals.</p>
          </div>
          <a href="https://services.gst.gov.in/" target="_blank" rel="noopener noreferrer" className="rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800">Open GST Portal ↗</a>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-5 p-5 md:p-8">
        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}

        <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="GST filters">
          <label className="grid gap-1.5 text-xs font-semibold text-slate-600">
            Company
            <select aria-label="Company" className={inputClass} value={companyId} onChange={(event) => { setOpeningItcLoadedKey(""); setCompanyId(event.target.value); }}>
              <option value="all">All Companies</option>
              {companies.map((company) => <option key={company.id} value={String(company.id)}>{company.companyName}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-slate-600">
            Financial Year
            <select aria-label="Financial year" className={inputClass} value={financialYear} onChange={(event) => { setOpeningItcLoadedKey(""); setFinancialYear(event.target.value); }}>
              <option value="all">All Years</option>
              {years.map((year) => <option key={year} value={year}>{year}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-slate-600">
            Month
            <select aria-label="Month" className={inputClass} value={month} onChange={(event) => setMonth(event.target.value)}>
              <option value="all">All Months</option>
              {months.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <p className="ml-auto pb-2 text-xs text-slate-500">{loading ? "Loading…" : `${invoiceRows.length} invoices · ${purchaseRows.length} purchase entries`}</p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="ca-export-title">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 id="ca-export-title" className="text-base font-bold text-slate-900">CA Export Center</h2>
              <p className="mt-1 text-sm text-slate-500">Exports use the selected company and period: <span className="font-medium text-slate-700">{selectedCompanyName} · {selectedPeriodName}</span></p>
            </div>
            <p className="text-xs text-slate-500">PDF opens the print dialog; choose “Save as PDF”.</p>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <button type="button" onClick={downloadCaCsv} disabled={loading} className="flex items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-white px-4 py-3 text-sm font-semibold text-indigo-800 hover:bg-indigo-50 disabled:cursor-wait disabled:opacity-60">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8"><path d="M4 4.75h16v14.5H4zM4 9.5h16M9.3 9.5v9.75m5.4-9.75v9.75M4 14.25h16" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Download Excel / CSV
            </button>
            <button type="button" onClick={downloadCaJson} disabled={loading || openingItcLoading} className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8"><path d="m8 6-5 6 5 6m8-12 5 6-5 6m-2-14-4 16" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Download JSON
            </button>
            <button type="button" onClick={printCaSummary} disabled={loading || openingItcLoading} className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60">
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
                <p className="mt-1 text-xs text-slate-500">Invoices are read from the same invoice API as the Invoices page. Drafts are shown with a badge; GSTR-3B totals exclude drafts.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Invoice No</th>
                      <th className="px-5 py-3 font-semibold">Date</th>
                      <th className="px-5 py-3 font-semibold">Client Name</th>
                      <th className="px-5 py-3 text-right font-semibold">Taxable Value</th>
                      <th className="px-5 py-3 text-right font-semibold">GST</th>
                      <th className="px-5 py-3 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoiceRows.map((invoice, index) => (
                      <tr key={invoice.id} className={index % 2 ? "bg-slate-50/60" : "bg-white"}>
                        <td className="whitespace-nowrap px-5 py-3.5 font-semibold text-slate-900">
                          {invoice.invoiceNumber}
                          {invoice.status === "Draft" && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Draft</span>}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-slate-600">{dateLabel(invoice.invoiceDate)}</td>
                        <td className="px-5 py-3.5 text-slate-700">{invoice.billTo?.name || invoice.billTo?.companyName || "—"}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(amount(invoice.taxableAmount))}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(amount(invoice.cgst) + amount(invoice.sgst) + amount(invoice.igst))}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right font-semibold tabular-nums">{money(amount(invoice.grandTotal))}</td>
                      </tr>
                    ))}
                    {!loading && invoiceRows.length === 0 && <tr><td colSpan={6} className="px-5 py-12 text-center text-slate-500">No sales invoices found for these filters.</td></tr>}
                  </tbody>
                  {invoiceRows.length > 0 && (
                    <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-800">
                      <tr>
                        <td colSpan={3} className="px-5 py-3.5">Invoice totals</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(salesTotals.taxable)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(salesTotals.gst)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(salesTotals.total)}</td>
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
                <p className="mt-1 text-xs text-slate-500">Recorded purchase GST is shown as ITC for review. Supplier returns appear as negative entries.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Bill / Return No</th>
                      <th className="px-5 py-3 font-semibold">Date</th>
                      <th className="px-5 py-3 font-semibold">Supplier</th>
                      <th className="px-5 py-3 text-right font-semibold">Taxable Value</th>
                      <th className="px-5 py-3 text-right font-semibold">ITC</th>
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
                        <td className="whitespace-nowrap px-5 py-3.5 text-right tabular-nums">{money(row.itc)}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-right font-semibold tabular-nums">{money(row.total)}</td>
                      </tr>
                    ))}
                    {!loading && purchaseRows.length === 0 && <tr><td colSpan={6} className="px-5 py-12 text-center text-slate-500">No purchases found for these filters.</td></tr>}
                  </tbody>
                  {purchaseRows.length > 0 && (
                    <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-800">
                      <tr>
                        <td colSpan={3} className="px-5 py-3.5">Purchase totals</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(purchaseTotals.taxable)}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums">{money(purchaseItc)}</td>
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
                <h2 className="font-bold text-slate-900">Monthly tax summary</h2>
                <p className="mt-1 text-sm text-slate-500">A simple estimate for the selected company and period. Review purchase ITC eligibility before filing.</p>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  { label: "Output GST", value: issuedSalesTotals.gst, color: "border-t-emerald-500" },
                  { label: "Purchase ITC", value: purchaseItc, color: "border-t-sky-500" },
                  { label: "Opening / Old ITC", value: openingItc, color: "border-t-violet-500" },
                  { label: "Net tax / cash outflow", value: netTaxPayable, color: "border-t-amber-500" },
                ].map((card) => (
                  <article key={card.label} className={`rounded-lg border border-slate-200 border-t-4 ${card.color} bg-white p-4`}>
                    <p className="text-sm text-slate-500">{card.label}</p>
                    <p className="mt-2 text-xl font-bold tabular-nums text-slate-900">{loading || openingItcLoading ? "…" : money(card.value)}</p>
                  </article>
                ))}
              </div>
              <section className="mt-5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 md:p-5" aria-labelledby="tax-planning-title">
                <div>
                  <h3 id="tax-planning-title" className="font-bold text-slate-900">Tax &amp; Purchase Planning Summary</h3>
                  <p className="mt-1 text-xs text-slate-600">Current-period view based on issued sales, recorded purchases, and purchase returns.</p>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  <article className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total Output Tax (Sales)</p>
                    <p className="mt-2 text-xl font-bold tabular-nums text-slate-900">{loading ? "…" : money(issuedSalesTotals.gst)}</p>
                  </article>
                  <article className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total Available Purchase ITC</p>
                    <p className="mt-2 text-xl font-bold tabular-nums text-slate-900">{loading ? "…" : money(purchaseItc)}</p>
                  </article>
                  <article className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Net Tax Liability / Balance Payable</p>
                    <p className="mt-2 text-xl font-bold tabular-nums text-slate-900">{loading || openingItcLoading ? "…" : money(netTaxPayable)}</p>
                  </article>
                </div>
                <div className="mt-4 rounded-lg border border-indigo-100 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <p className="font-semibold text-slate-800">Purchase ITC offsetting sales tax</p>
                  <p className="font-bold tabular-nums text-indigo-800">{loading ? "…" : `${money(purchaseItcOffset)} · ${purchaseItcOffsetPercent.toFixed(1)}%`}</p>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Purchase ITC offset of output tax" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(purchaseItcOffsetPercent)}>
                    <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${purchaseItcOffsetPercent}%` }} />
                  </div>
                  <p className="mt-3 text-sm leading-6 text-slate-600">
                    {loading || openingItcLoading
                      ? "Loading the selected-period tax and credit totals…"
                      : issuedSalesTotals.gst <= 0
                      ? "There is no output tax in this period. Recorded purchase ITC may be available for eligible offset against future tax."
                      : purchaseItcOffset <= 0
                        ? "No current purchase ITC is available to offset sales tax. Review qualifying vendor purchases and supporting tax invoices for cash-flow planning."
                        : remainingPurchaseItc > 0
                          ? `${money(purchaseItcOffset)} of current purchase ITC offsets ${purchaseItcOffsetPercent.toFixed(1)}% of output tax. ${money(remainingPurchaseItc)} remains before opening ITC; confirm eligibility before planning a claim.`
                          : netTaxPayable > 0
                            ? `Current purchase ITC offsets all output tax. After opening ITC, estimated cash payable is ${money(netTaxPayable)}.`
                            : netTaxPayable < 0
                              ? `Current purchase ITC offsets all output tax. An estimated excess credit of ${money(Math.abs(netTaxPayable))} remains after opening ITC.`
                              : "Current purchase ITC offsets all output tax; no estimated cash payable remains after opening ITC."}
                  </p>
                  <p className="mt-2 text-xs text-slate-500">Use this estimate to plan upcoming vendor purchases and cash flow. Only eligible, properly documented ITC should be claimed.</p>
                </div>
                <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
                  <div>
                    <h4 className="font-bold text-slate-900">Smart Purchase Target Calculator</h4>
                    <p className="mt-1 text-xs text-slate-500">Uses the weighted average GST rate from issued sales invoices in the selected period.</p>
                  </div>
                  <div className="mt-4 grid gap-3 md:grid-cols-3">
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current Net Output Tax Liability</p>
                      <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">{loading ? "…" : money(currentNetOutputTaxLiability)}</p>
                      <p className="mt-1 text-xs text-slate-500">Output GST less current purchase ITC: {money(issuedSalesTotals.gst)} − {money(purchaseItc)}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Actual Average Sales GST Rate</p>
                      <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">{loading ? "…" : actualSalesGstRate === null ? "Not available" : `${actualSalesGstRate.toFixed(2)}%`}</p>
                      <p className="mt-1 text-xs text-slate-500">Issued sales GST ÷ issued sales taxable value</p>
                    </div>
                    <div className="rounded-lg bg-indigo-50 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Estimated Taxable Purchase Required</p>
                      <p className="mt-1 text-lg font-bold tabular-nums text-indigo-900">{loading || openingItcLoading || estimatedPurchaseValue === null ? "—" : money(estimatedPurchaseValue)}</p>
                      <p className="mt-1 text-xs text-indigo-700">Based on remaining liability after current and opening credits.</p>
                    </div>
                  </div>
                  <p role="status" className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2.5 text-sm leading-6 text-slate-700">
                    {loading || openingItcLoading
                      ? "Calculating the purchase estimate for the selected period…"
                      : remainingLiabilityForPlanning <= 0
                        ? "There is no remaining estimated cash tax liability after current and opening ITC, so no additional purchase value is required to offset this period's tax."
                        : actualSalesGstRate === null
                          ? "No sales tax was found on issued invoices in this period, so the system cannot calculate a purchase target from your actual sales GST rate."
                          : `To offset your remaining estimated tax liability of ${money(remainingLiabilityForPlanning)}, approximately ${money(estimatedPurchaseValue ?? 0)} in genuine taxable purchases at your actual average rate of ${actualSalesGstRate.toFixed(2)}% would generate an equivalent amount of ITC, subject to eligibility.`}
                  </p>
                  <p className="mt-2 text-xs leading-5 text-slate-500">Planning estimate only, based on the sales mix in this period. Record only purchases that actually occurred; an estimate does not make a purchase ITC-eligible. Confirm GST rates and claim eligibility with your tax adviser.</p>
                </div>
              </section>
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                <span className="font-semibold">Calculation:</span> Output GST − Purchase ITC − Opening / Old ITC
              </div>
              <div className="mt-5 max-w-xl rounded-xl border border-slate-200 p-4">
                <h3 className="text-sm font-bold text-slate-900">Opening / Old ITC</h3>
                <p className="mt-1 text-xs text-slate-500">Saved per company and financial year.</p>
                {companyId === "all" || financialYear === "all"
                  ? <p className="mt-3 text-xs text-indigo-700">Select one company and a financial year above to edit this balance.</p>
                  : <div className="mt-3 flex flex-wrap gap-2">
                    <label htmlFor="opening-itc-amount" className="sr-only">Opening ITC amount</label>
                    <input id="opening-itc-amount" type="number" min="0" step="0.01" value={openingItcDraft} onChange={(event) => { setOpeningItcDraft(event.target.value); setOpeningItcError(""); setOpeningItcSaved(""); }} disabled={openingItcLoading} className={`${inputClass} min-w-0 flex-1 disabled:bg-slate-100`} />
                    <button type="button" onClick={() => void saveOpeningItc()} disabled={savingOpeningItc || openingItcLoading} className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">{savingOpeningItc ? "Saving…" : "Save balance"}</button>
                  </div>}
                {selectedCompany && financialYear !== "all" && <p className="mt-2 text-xs text-slate-500">{selectedCompany.companyName} · {financialYear}</p>}
                {openingItcError && <p role="alert" className="mt-2 text-xs text-rose-700">{openingItcError}</p>}
                {openingItcSaved && <p role="status" className="mt-2 text-xs text-emerald-700">{openingItcSaved}</p>}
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

        <h2 className="mt-8 border-b border-slate-300 pb-2 text-lg font-bold">Issued Sales (Drafts Excluded)</h2>
        <table className="mt-3 w-full border-collapse text-sm">
          <tbody>
            <tr><th className="border border-slate-300 p-2 text-left">Taxable Value</th><td className="border border-slate-300 p-2 text-right">{money(issuedSalesTotals.taxable)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">CGST</th><td className="border border-slate-300 p-2 text-right">{money(issuedSalesTotals.cgst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">SGST</th><td className="border border-slate-300 p-2 text-right">{money(issuedSalesTotals.sgst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">IGST</th><td className="border border-slate-300 p-2 text-right">{money(issuedSalesTotals.igst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Output GST</th><td className="border border-slate-300 p-2 text-right">{money(issuedSalesTotals.gst)}</td></tr>
          </tbody>
        </table>

        <h2 className="mt-8 border-b border-slate-300 pb-2 text-lg font-bold">Purchases and Returns</h2>
        <table className="mt-3 w-full border-collapse text-sm">
          <tbody>
            <tr><th className="border border-slate-300 p-2 text-left">Net Taxable Value</th><td className="border border-slate-300 p-2 text-right">{money(purchaseTotals.taxable)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">CGST</th><td className="border border-slate-300 p-2 text-right">{money(purchaseTotals.cgst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">SGST</th><td className="border border-slate-300 p-2 text-right">{money(purchaseTotals.sgst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">IGST</th><td className="border border-slate-300 p-2 text-right">{money(purchaseTotals.igst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Net Purchase ITC</th><td className="border border-slate-300 p-2 text-right">{money(purchaseItc)}</td></tr>
          </tbody>
        </table>

        <h2 className="mt-8 border-b border-slate-300 pb-2 text-lg font-bold">Estimated Tax Liability</h2>
        <table className="mt-3 w-full border-collapse text-sm">
          <tbody>
            <tr><th className="border border-slate-300 p-2 text-left">Output GST</th><td className="border border-slate-300 p-2 text-right">{money(issuedSalesTotals.gst)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Less: Purchase ITC</th><td className="border border-slate-300 p-2 text-right">{money(purchaseItc)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left">Less: Opening / Old ITC</th><td className="border border-slate-300 p-2 text-right">{money(openingItc)}</td></tr>
            <tr><th className="border border-slate-300 p-2 text-left font-bold">Estimated Net Tax / Cash Outflow</th><td className="border border-slate-300 p-2 text-right font-bold">{money(netTaxPayable)}</td></tr>
          </tbody>
        </table>
        <p className="mt-6 text-xs">Management summary only. Confirm ITC eligibility and final return values before filing.</p>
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
