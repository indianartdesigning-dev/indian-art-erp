"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CompanyProfile } from "@/lib/company-types";
import type { ShipToDetails } from "@/lib/ship-to";

type ClientRecord = {
  id: number;
  name: string;
  companyName: string;
  city: string;
  active: boolean;
};

type SummaryItem = {
  productName?: string;
  title?: string;
  name?: string;
  size?: string;
  width?: string;
  height?: string;
  sizeUnit?: string;
  pieces?: number;
  quantity?: number;
  unit?: string;
};

type SummaryDocument = {
  id: number;
  documentNumber: string;
  companyId: number;
  clientId: number;
  clientName: string;
  clientCompanyName: string;
  clientCity: string;
  billTo?: Partial<ShipToDetails>;
  shipTo?: Partial<ShipToDetails>;
  documentDate: string;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  items: SummaryItem[];
};

type DocumentType = "invoices" | "quotations";
type TaxDisplayMode = "without-gst" | "with-gst";
type ClientOption = { id: number; label: string };

const money = (value: number) => `₹${value.toLocaleString("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function amount(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function dateLabel(value: string): string {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function clientLabel(companyName: string, name: string, city: string): string {
  const names = [...new Set([companyName, name].filter(Boolean))];
  const primary = names.join(" · ") || "Client";
  return city ? `${primary}, ${city}` : primary;
}

function parseItems(value: unknown): SummaryItem[] {
  if (!Array.isArray(value)) throw new Error("Document item summaries returned an invalid response.");
  return value.map((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error("Document item summaries returned an invalid response.");
    }
    const item = entry as Record<string, unknown>;
    return {
      productName: text(item.productName),
      title: text(item.title),
      name: text(item.name),
      size: text(item.size),
      width: text(item.width),
      height: text(item.height),
      sizeUnit: text(item.sizeUnit),
      pieces: amount(item.pieces),
      quantity: amount(item.quantity),
      unit: text(item.unit),
    };
  });
}

function normalizeInvoice(value: unknown): SummaryDocument {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Invoice summaries returned an invalid response.");
  }
  const invoice = value as Record<string, unknown>;
  if (!Number.isInteger(invoice.id) || !Number.isInteger(invoice.companyId)
    || !Number.isInteger(invoice.clientId) || typeof invoice.invoiceNumber !== "string"
    || typeof invoice.invoiceDate !== "string" || typeof invoice.billTo !== "object"
    || invoice.billTo === null || typeof invoice.shipTo !== "object" || invoice.shipTo === null) {
    throw new Error("Invoice summaries returned an invalid response.");
  }
  const billTo = invoice.billTo as Record<string, unknown>;
  return {
    id: Number(invoice.id),
    documentNumber: invoice.invoiceNumber,
    companyId: Number(invoice.companyId),
    clientId: Number(invoice.clientId),
    clientName: text(billTo.name),
    clientCompanyName: text(billTo.companyName),
    clientCity: text(billTo.city),
    billTo: billTo as Partial<ShipToDetails>,
    shipTo: invoice.shipTo as Partial<ShipToDetails>,
    documentDate: invoice.invoiceDate,
    taxableAmount: amount(invoice.taxableAmount),
    cgst: amount(invoice.cgst),
    sgst: amount(invoice.sgst),
    igst: amount(invoice.igst),
    grandTotal: amount(invoice.grandTotal),
    items: parseItems(invoice.items),
  };
}

function normalizeQuotation(value: unknown): SummaryDocument {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Quotation summaries returned an invalid response.");
  }
  const quotation = value as Record<string, unknown>;
  if (!Number.isInteger(quotation.id) || !Number.isInteger(quotation.companyId)
    || !Number.isInteger(quotation.clientId) || typeof quotation.quotationNumber !== "string"
    || typeof quotation.quotationDate !== "string" || typeof quotation.shipTo !== "object"
    || quotation.shipTo === null) {
    throw new Error("Quotation summaries returned an invalid response.");
  }
  return {
    id: Number(quotation.id),
    documentNumber: quotation.quotationNumber,
    companyId: Number(quotation.companyId),
    clientId: Number(quotation.clientId),
    clientName: text(quotation.clientName),
    clientCompanyName: text(quotation.companyName),
    clientCity: text(quotation.city),
    shipTo: quotation.shipTo as Partial<ShipToDetails>,
    documentDate: quotation.quotationDate,
    taxableAmount: amount(quotation.taxableAmount),
    cgst: amount(quotation.cgst),
    sgst: amount(quotation.sgst),
    igst: amount(quotation.igst),
    grandTotal: amount(quotation.grandTotal),
    items: parseItems(quotation.items),
  };
}

async function fetchArray(url: string, fallback: string, signal: AbortSignal): Promise<unknown[]> {
  const response = await fetch(url, { cache: "no-store", signal });
  const data: unknown = await response.json();
  if (!response.ok) {
    const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
      ? data.error
      : fallback;
    throw new Error(message);
  }
  if (!Array.isArray(data)) throw new Error(fallback);
  return data;
}

function itemDescription(item: SummaryItem): string {
  const productName = item.productName || "Item";
  const size = item.size || ([item.width, item.height].filter(Boolean).join(" × ")
    + (item.width && item.height && item.sizeUnit ? ` ${item.sizeUnit}` : ""));
  const quantity = item.quantity && item.quantity > 0
    ? `${item.quantity.toLocaleString("en-IN")} ${item.unit || "qty"}`
    : "";
  const pieces = item.pieces && item.pieces > 0 ? `${item.pieces.toLocaleString("en-IN")} pcs` : "";
  const details = [size, quantity, pieces].filter(Boolean).join(" · ");
  return details ? `${productName} — ${details}` : productName;
}

function normalizedClientName(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function branchLabel(record: SummaryDocument): string {
  const shipTo = record.shipTo ?? {};
  const shipToName = text(shipTo.name) || text(shipTo.companyName);
  const shipToLocation = [text(shipTo.address), text(shipTo.city), text(shipTo.state), text(shipTo.pincode)]
    .filter(Boolean)
    .join(", ");
  if (shipToName || shipToLocation) return [shipToName, shipToLocation].filter(Boolean).join(" · ");
  const billTo = record.billTo ?? {};
  return [text(billTo.name) || text(billTo.companyName), text(billTo.city), text(billTo.address)]
    .filter(Boolean)
    .join(" · ") || "—";
}

function parseClients(data: unknown[]): ClientRecord[] {
  return data.map((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)
      || !Number.isInteger((entry as Record<string, unknown>).id)) {
      throw new Error("Clients returned an invalid response.");
    }
    const client = entry as Record<string, unknown>;
    return {
      id: Number(client.id),
      name: text(client.name),
      companyName: text(client.companyName),
      city: text(client.city),
      active: client.active === true,
    };
  });
}

export default function QuotationInvoiceSummaryPage() {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [invoices, setInvoices] = useState<SummaryDocument[]>([]);
  const [quotations, setQuotations] = useState<SummaryDocument[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [documentType, setDocumentType] = useState<DocumentType>("invoices");
  const [taxDisplayMode, setTaxDisplayMode] = useState<TaxDisplayMode>("without-gst");
  const [clientId, setClientId] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const [companyData, clientData, invoiceData, quotationData] = await Promise.all([
          fetchArray("/api/companies?compact=1", "Companies could not be loaded.", controller.signal),
          fetchArray("/api/clients", "Clients could not be loaded.", controller.signal),
          fetchArray("/api/invoices?summary=1", "Invoice summaries could not be loaded.", controller.signal),
          fetchArray("/api/quotations?summary=1", "Quotation summaries could not be loaded.", controller.signal),
        ]);
        const companyList = companyData.map((entry) => {
          if (typeof entry !== "object" || entry === null || Array.isArray(entry)
            || !Number.isInteger((entry as Record<string, unknown>).id)
            || typeof (entry as Record<string, unknown>).companyName !== "string") {
            throw new Error("Companies returned an invalid response.");
          }
          return entry as CompanyProfile;
        });
        setCompanies(companyList);
        setClients(parseClients(clientData));
        setInvoices(invoiceData.map(normalizeInvoice));
        setQuotations(quotationData.map(normalizeQuotation));
        const defaultCompany = companyList.find((company) => company.active) ?? companyList[0];
        setCompanyId(defaultCompany ? String(defaultCompany.id) : "");
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(loadError instanceof Error ? loadError.message : "Summary data could not be loaded.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  const sourceDocuments = documentType === "invoices" ? invoices : quotations;
  const filteredRows = useMemo(() => {
    const selectedClient = clientId === "all"
      ? undefined
      : clients.find((client) => String(client.id) === clientId);
    const selectedClientDocument = clientId === "all"
      ? undefined
      : [...invoices, ...quotations].find((record) => String(record.clientId) === clientId);
    const selectedClientNames = new Set([
      selectedClient?.name,
      selectedClient?.companyName,
      selectedClientDocument?.clientName,
      selectedClientDocument?.clientCompanyName,
    ].map((value) => normalizedClientName(value ?? "")).filter(Boolean));
    const selectedClientId = clientId === "all" ? "" : String(Number(clientId));
    const hasSelectedClientId = clientId !== "all" && sourceDocuments.some((record) =>
      String(record.companyId) === companyId && String(record.clientId) === selectedClientId
    );

    return sourceDocuments.filter((record) => {
      const matchesClientId = String(record.clientId) === selectedClientId;
      const matchesClientName = [record.clientName, record.clientCompanyName]
          .map(normalizedClientName)
          .some((name) => selectedClientNames.has(name));
      const clientMatches = clientId === "all"
        || matchesClientId
        || (!hasSelectedClientId && matchesClientName);
      return String(record.companyId) === companyId
        && clientMatches
        && (!fromDate || record.documentDate >= fromDate)
        && (!toDate || record.documentDate <= toDate);
    });
  }, [sourceDocuments, companyId, clientId, fromDate, toDate, clients, invoices, quotations]);

  useEffect(() => {
    setSelectedIds(filteredRows.map((record) => record.id));
  }, [filteredRows]);

  const selectedRows = filteredRows.filter((record) => selectedIds.includes(record.id));
  const selectedClientOption = useMemo(() => {
    if (clientId === "all") return null;
    const client = clients.find((entry) => String(entry.id) === clientId);
    if (client) return { id: client.id, label: clientLabel(client.companyName, client.name, client.city) };
    const record = sourceDocuments.find((entry) => String(entry.clientId) === clientId);
    return record
      ? { id: record.clientId, label: clientLabel(record.clientCompanyName, record.clientName, record.clientCity) }
      : null;
  }, [clientId, clients, sourceDocuments]);

  const clientOptions = useMemo(() => {
    const options = new Map<number, ClientOption>();
    for (const client of clients) {
      options.set(client.id, {
        id: client.id,
        label: clientLabel(client.companyName, client.name, client.city),
      });
    }
    for (const record of [...invoices, ...quotations]) {
      if (!options.has(record.clientId)) {
        options.set(record.clientId, {
          id: record.clientId,
          label: clientLabel(record.clientCompanyName, record.clientName, record.clientCity),
        });
      }
    }
    return [...options.values()].sort((left, right) => left.label.localeCompare(right.label));
  }, [clients, invoices, quotations]);

  const company = companies.find((entry) => String(entry.id) === companyId);
  const totals = selectedRows.reduce((summary, record) => ({
    taxable: summary.taxable + record.taxableAmount,
    gst: summary.gst + record.cgst + record.sgst + record.igst,
    gross: summary.gross + record.grandTotal,
  }), { taxable: 0, gst: 0, gross: 0 });
  const documentLabel = documentType === "invoices" ? "Tax Invoice" : "Quotation";
  const documentPlural = documentType === "invoices" ? "invoices" : "quotations";
  const documentLabelPlural = documentType === "invoices" ? "Invoices" : "Quotations";
  const modeLabel = taxDisplayMode === "without-gst" ? "Without GST" : "With GST";
  const selectedClientName = selectedClientOption?.label ?? "All Clients";
  const address = company
    ? [company.officeAddress, company.city, company.state, company.pincode].filter(Boolean).join(", ")
    : "";
  const dates = selectedRows.map((record) => record.documentDate).filter(Boolean).sort();
  const dateRangeLabel = fromDate || toDate
    ? `${fromDate ? dateLabel(fromDate) : "Beginning"} – ${toDate ? dateLabel(toDate) : "Present"}`
    : dates.length ? `Latest document: ${dateLabel(dates[dates.length - 1])}` : "No document dates";
  const branches = [...new Set(selectedRows.map(branchLabel).filter((label) => label !== "—"))];
  const branchNote = branches.length
    ? `${branches.slice(0, 5).join("; ")}${branches.length > 5 ? `; and ${branches.length - 5} more` : ""}`
    : "No branch details were provided.";
  const rowAmount = (record: SummaryDocument) => taxDisplayMode === "without-gst"
    ? record.taxableAmount
    : record.grandTotal;
  const allRowsSelected = filteredRows.length > 0 && selectedRows.length === filteredRows.length;
  const someRowsSelected = selectedRows.length > 0 && !allRowsSelected;
  const invalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someRowsSelected;
  }, [someRowsSelected]);

  const toggleAllRows = (checked: boolean) => {
    setSelectedIds(checked ? filteredRows.map((record) => record.id) : []);
  };

  const printSummary = () => window.print();

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-5 text-slate-900 sm:px-6 lg:px-8 print:h-auto print:min-h-0 print:bg-white print:pb-0 print:p-0 print:overflow-visible">
      <style>{`
        @page { size: A4 portrait; margin: 14mm 12mm; }
        @media print {
          html, body { width: auto !important; height: auto !important; min-height: 0 !important; margin: 0 !important; background: #fff !important; color: #0f172a !important; }
          body, main { height: auto !important; min-height: 0 !important; margin-bottom: 0 !important; padding-bottom: 0 !important; }
          .summary-print-footer { position: fixed; right: 0; bottom: -13mm; left: 0; display: flex !important; justify-content: space-between; border-top: 1px solid #cbd5e1; padding-top: 2mm; color: #475569; font-size: 8pt; }
          .summary-print-footer::after { content: "Page " counter(page) " of " counter(pages); }
          .summary-document { width: 100% !important; max-width: none !important; margin: 0 !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; break-after: auto !important; page-break-after: auto !important; }
          .summary-document thead { display: table-header-group; }
          .summary-document tr, .summary-document header { break-inside: avoid; page-break-inside: avoid; }
          .summary-document table { width: 100%; border-collapse: collapse; }
          .summary-document th, .summary-document td { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
        }
      `}</style>

      <header className="mx-auto mb-5 flex max-w-7xl flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <Link href="/accounts-finance" className="text-sm font-semibold text-emerald-700 hover:text-emerald-800">← Back to Accounts &amp; Finance</Link>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Quotation &amp; Invoice Summary</h1>
          <p className="mt-1 text-sm text-slate-600">Prepare a branch-wise client statement for printing or PDF.</p>
        </div>
        <button type="button" onClick={printSummary} disabled={!company || loading} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">
          Print / Download Summary PDF
        </button>
      </header>

      <section className="mx-auto mb-5 max-w-7xl space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:hidden" aria-label="Statement filters">
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {loading && <p role="status" className="text-sm text-slate-500">Loading companies, clients, invoices, and quotations…</p>}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <label className="text-xs font-semibold text-slate-600">
            Company
            <select aria-label="Company" value={companyId} onChange={(event) => setCompanyId(event.target.value)} disabled={loading} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900">
              {companies.map((entry) => <option key={entry.id} value={String(entry.id)}>{entry.companyName}</option>)}
            </select>
          </label>

          <fieldset>
            <legend className="mb-1 text-xs font-semibold text-slate-600">Document Type</legend>
            <div className="flex rounded-lg border border-slate-300 p-1" role="group" aria-label="Document type">
              {([
                ["invoices", "Tax Invoices"],
                ["quotations", "Quotations"],
              ] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={documentType === value} onClick={() => setDocumentType(value)} className={`min-h-10 flex-1 rounded-md px-3 text-sm font-semibold ${documentType === value ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}>
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-1 text-xs font-semibold text-slate-600">Tax Display Mode</legend>
            <div className="flex rounded-lg border border-slate-300 p-1" role="group" aria-label="Tax display mode">
              {([
                ["without-gst", "Without GST"],
                ["with-gst", "With GST"],
              ] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={taxDisplayMode === value} onClick={() => setTaxDisplayMode(value)} className={`min-h-10 flex-1 rounded-md px-2 text-xs font-semibold sm:text-sm ${taxDisplayMode === value ? "bg-emerald-700 text-white" : "text-slate-700 hover:bg-slate-100"}`}>
                  {value === "without-gst" ? "Without GST (Taxable Amount)" : "With GST (Including Tax)"}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="text-xs font-semibold text-slate-600">
            Client / Bank
            <select aria-label="Client / Bank" value={clientId} onChange={(event) => setClientId(event.target.value)} disabled={loading} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900">
              <option value="all">All Clients</option>
              {clientOptions.map((option) => <option key={option.id} value={String(option.id)}>{option.label}</option>)}
            </select>
          </label>

          <label className="text-xs font-semibold text-slate-600">
            From Date
            <input aria-label="From Date" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
          </label>
          <div className="flex items-end gap-3">
            <label className="min-w-0 flex-1 text-xs font-semibold text-slate-600">
              To Date
              <input aria-label="To Date" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900" />
            </label>
            <button type="button" onClick={() => { setFromDate(""); setToDate(""); }} className="mb-px rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Clear Dates</button>
          </div>
        </div>
        {invalidDateRange && <p role="alert" className="text-sm text-red-700">From Date must be on or before To Date.</p>}
      </section>

      <section className="mx-auto mb-5 max-w-7xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm print:hidden" aria-label="Select documents for the statement">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="font-semibold text-slate-900">Select Documents</h2>
            <p className="text-sm text-slate-500">{selectedRows.length} of {filteredRows.length} selected</p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
            <input ref={selectAllRef} type="checkbox" checked={allRowsSelected} disabled={filteredRows.length === 0} onChange={(event) => toggleAllRows(event.target.checked)} className="size-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600" />
            Select All / Deselect All
          </label>
        </div>
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th className="w-12 px-4 py-3"><span className="sr-only">Select</span></th>
                <th className="px-4 py-3">{documentType === "invoices" ? "Invoice No." : "Quotation No."}</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Client / Bank</th>
                <th className="px-4 py-3">Branch / Ship To</th>
                <th className="px-4 py-3 text-right">{taxDisplayMode === "without-gst" ? "Taxable Amount" : "Gross Amount"}</th>
              </tr>
            </thead>
            <tbody>
              {!loading && filteredRows.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">{invalidDateRange ? "Choose a valid date range." : "No matching documents were found."}</td></tr>
              )}
              {filteredRows.map((record) => (
                <tr key={record.id} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <input type="checkbox" aria-label={`Select ${record.documentNumber}`} checked={selectedIds.includes(record.id)} onChange={(event) => setSelectedIds((current) => event.target.checked
                      ? current.includes(record.id) ? current : [...current, record.id]
                      : current.filter((id) => id !== record.id))} className="size-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600" />
                  </td>
                  <td className="px-4 py-3 font-semibold">{record.documentNumber}</td>
                  <td className="whitespace-nowrap px-4 py-3">{dateLabel(record.documentDate)}</td>
                  <td className="px-4 py-3">{clientLabel(record.clientCompanyName, record.clientName, record.clientCity)}</td>
                  <td className="max-w-64 px-4 py-3">{branchLabel(record)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{money(rowAmount(record))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <article className="summary-document mx-auto max-w-5xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm print:w-full print:max-w-none print:m-0 print:rounded-none print:border-0 print:px-2 print:py-1 print:shadow-none">
        <header className="mb-5 border-b-2 border-slate-800 pb-4 text-center">
          <h1 className="text-2xl font-extrabold uppercase tracking-wide text-slate-900">{company?.companyName || "Company"}</h1>
          {address && <p className="mt-1 text-sm text-slate-600">{address}</p>}
          {company?.gstin && <p className="mt-1 text-xs font-semibold tracking-wide text-slate-700">GSTIN: {company.gstin}</p>}
          <h2 className="mt-4 text-lg font-bold text-slate-900">Branch-wise {documentLabel} Summary ({modeLabel})</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            Consolidated statement of {taxDisplayMode === "without-gst" ? "taxable amounts (excluding CGST & SGST)" : "gross amounts (including GST)"} across {selectedRows.length} {company?.companyName || "company"} {documentPlural} {documentType === "invoices" ? "billed" : "quoted"} to {selectedClientName}.
          </p>
        </header>

        <table className="mb-6 w-full border-collapse text-sm">
          <tbody>
            <tr>
              <th className="w-1/4 border border-slate-300 bg-slate-50 px-3 py-2 text-left font-semibold">Vendor Name</th>
              <td className="w-1/4 break-words border border-slate-300 px-3 py-2">{company?.companyName || "—"} (GSTIN: {company?.gstin || "—"})</td>
              <th className="w-1/4 border border-slate-300 bg-slate-50 px-3 py-2 text-left font-semibold">Client (Bill To)</th>
              <td className="w-1/4 break-words border border-slate-300 px-3 py-2">{selectedClientName}</td>
            </tr>
            <tr>
              <th className="border border-slate-300 bg-slate-50 px-3 py-2 text-left font-semibold">Statement Period / Date</th>
              <td className="border border-slate-300 px-3 py-2">{dateRangeLabel}</td>
              <th className="border border-slate-300 bg-slate-50 px-3 py-2 text-left font-semibold">Total {documentLabelPlural}</th>
              <td className="border border-slate-300 px-3 py-2">{selectedRows.length} {documentPlural}</td>
            </tr>
            <tr>
              <th className="border border-slate-300 bg-slate-50 px-3 py-2 text-left font-semibold">Total Without GST</th>
              <td className="border border-slate-300 px-3 py-2 font-semibold tabular-nums">{money(totals.taxable)}</td>
              <th className="border border-slate-300 bg-slate-50 px-3 py-2 text-left font-semibold">Total With GST</th>
              <td className="border border-slate-300 px-3 py-2 font-semibold tabular-nums">{money(totals.gross)} <span className="font-normal text-slate-600">(GST: {money(totals.gst)})</span></td>
            </tr>
          </tbody>
        </table>

        <section className="mb-6">
          <h3 className="mb-2 text-base font-bold text-slate-900">
            1. {documentType === "invoices" ? "Invoice-wise" : "Quotation-wise"} Amount Summary ({taxDisplayMode === "without-gst" ? "Excluding GST" : "Including GST"})
          </h3>
          <table className="w-full table-fixed border-collapse text-[11px] leading-5 sm:text-xs">
            <colgroup>
              {(taxDisplayMode === "without-gst"
                ? ["5%", "12%", "10%", "18%", "31%", "24%"]
                : ["5%", "10%", "9%", "16%", "24%", "12%", "10%", "14%"]
              ).map((width, index) => <col key={index} style={{ width }} />)}
            </colgroup>
            <thead className="bg-slate-100 text-slate-800">
              <tr>
                <th className="border border-slate-300 px-2 py-2 text-left">S. No.</th>
                <th className="border border-slate-300 px-2 py-2 text-left">{documentType === "invoices" ? "Invoice" : "Quotation"} No.</th>
                <th className="border border-slate-300 px-2 py-2 text-left">Date</th>
                <th className="border border-slate-300 px-2 py-2 text-left">Branch / Ship To</th>
                <th className="border border-slate-300 px-2 py-2 text-left">Work / Item Summary</th>
                {taxDisplayMode === "without-gst" ? (
                  <th className="border border-slate-300 px-2 py-2 text-right">Amount Without GST (₹)</th>
                ) : (
                  <>
                    <th className="border border-slate-300 px-2 py-2 text-right">Taxable (₹)</th>
                    <th className="border border-slate-300 px-2 py-2 text-right">GST (₹)</th>
                    <th className="border border-slate-300 px-2 py-2 text-right">Amount With GST (₹)</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {selectedRows.map((record, index) => (
                <tr key={record.id}>
                  <td className="border border-slate-300 px-2 py-2">{index + 1}</td>
                  <td className="border border-slate-300 px-2 py-2 font-semibold">{record.documentNumber}</td>
                  <td className="whitespace-nowrap border border-slate-300 px-2 py-2">{dateLabel(record.documentDate)}</td>
                  <td className="break-words border border-slate-300 px-2 py-2">{branchLabel(record)}</td>
                  <td className="break-words border border-slate-300 px-2 py-2">
                    {documentType === "quotations"
                      ? record.items.length
                        ? <ol className="list-decimal space-y-0.5 pl-4">{record.items.map((item, itemIndex) => <li key={`${record.id}-${itemIndex}`}>{item.productName || item.title || item.name || "Item"}</li>)}</ol>
                        : "—"
                      : record.items.length
                        ? <ul className="space-y-0.5">{record.items.map((item, itemIndex) => <li key={`${record.id}-${itemIndex}`}>{itemDescription(item)}</li>)}</ul>
                        : "—"}
                  </td>
                  {taxDisplayMode === "without-gst" ? (
                    <td className="whitespace-nowrap border border-slate-300 px-2 py-2 text-right tabular-nums">{money(record.taxableAmount)}</td>
                  ) : (
                    <>
                      <td className="whitespace-nowrap border border-slate-300 px-2 py-2 text-right tabular-nums">{money(record.taxableAmount)}</td>
                      <td className="whitespace-nowrap border border-slate-300 px-2 py-2 text-right tabular-nums">{money(record.cgst + record.sgst + record.igst)}</td>
                      <td className="whitespace-nowrap border border-slate-300 px-2 py-2 text-right tabular-nums">{money(record.grandTotal)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 font-bold text-slate-900">
                <td colSpan={5} className="border border-slate-300 px-2 py-2">
                  Grand Total ({modeLabel} — {selectedRows.length} {documentPlural})
                </td>
                {taxDisplayMode === "without-gst" ? (
                  <td className="whitespace-nowrap border border-slate-300 px-2 py-2 text-right tabular-nums">{money(totals.taxable)}</td>
                ) : (
                  <>
                    <td className="whitespace-nowrap border border-slate-300 px-2 py-2 text-right tabular-nums">{money(totals.taxable)}</td>
                    <td className="whitespace-nowrap border border-slate-300 px-2 py-2 text-right tabular-nums">{money(totals.gst)}</td>
                    <td className="whitespace-nowrap border border-slate-300 px-2 py-2 text-right tabular-nums">{money(totals.gross)}</td>
                  </>
                )}
              </tr>
            </tfoot>
          </table>
        </section>

        <section>
          <h3 className="mb-2 text-base font-bold text-slate-900">2. Key Notes</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-700">
            <li><span className="font-semibold">Basis:</span> {taxDisplayMode === "without-gst" ? "Amounts represent taxable value before GST." : "Amounts represent gross value including GST."}</li>
            <li><span className="font-semibold">Totals:</span> Total Without GST {money(totals.taxable)} · Total GST {money(totals.gst)} · Total With GST {money(totals.gross)}.</li>
            <li><span className="font-semibold">Branches covered:</span> {branchNote}</li>
          </ul>
        </section>
        <footer className="summary-print-footer hidden" aria-hidden="true">
          <span>{company?.companyName || "Company"} Branch-wise Summary</span>
        </footer>
      </article>
    </main>
  );
}
