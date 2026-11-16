"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CompanyProfile } from "@/lib/company-types";
import { financialYearForDate } from "@/lib/accounting-math";
import type { FinalWorkRecord, InventoryBalance, InventoryMovement, PurchaseOrder, PurchaseReturn } from "@/lib/accounting-types";

type Summary = {
  grossSales: number;
  invoiceDiscounts: number;
  netSales: number;
  outputGst: number;
  purchaseGross: number;
  purchaseReturnTotal: number;
  netPurchases: number;
  inputGst: number;
  expenseTotal: number;
  directExpenses: number;
  indirectExpenses: number;
  grossProfit: number;
  netProfit: number;
  netLoss: number;
  receivable: number;
  overdue: number;
  payable: number;
  receivedPayments: number;
  madePayments: number;
  invoiceCount: number;
  purchaseCount: number;
  quotationCount: number;
  clientsWithActivity: number;
  expenseOutstanding: number;
  purchaseOrderCount: number;
  stockValue: number;
  lowStockCount: number;
  finalWorkRecordCount: number;
};

type InvoiceRow = {
  invoiceNumber: string;
  invoiceDate: string;
  billTo: { name?: string };
  companySnapshot: { companyName?: string };
  grandTotal: number;
  status: string;
  balanceDue: number;
};
type PurchaseRow = {
  purchaseNumber: string;
  billDate: string;
  companySnapshot: { companyName?: string };
  supplierSnapshot: { name?: string };
  total: number;
  payable: number;
  status: string;
};
type ExpenseRow = {
  id: number;
  description: string;
  category: string;
  expenseDate: string;
  amount: number;
  gstAmount: number;
  companySnapshot: { companyName?: string };
};
type PaymentRow = {
  companySnapshot: { companyName?: string };
  paymentDate: string;
  documentNumber: string;
  direction: "received" | "made";
  amount: number;
  documentType: string;
};
type ReportData = {
  company: { companyName?: string } | null;
  financialYear: string;
  period: { start: string; end: string };
  summary: Summary;
  registers: {
    invoices: InvoiceRow[];
    purchases: PurchaseRow[];
    expenses: ExpenseRow[];
    payments: PaymentRow[];
    purchaseOrders: PurchaseOrder[];
    purchaseReturns: PurchaseReturn[];
    inventoryBalances: InventoryBalance[];
    inventoryMovements: InventoryMovement[];
    finalWorkRecords: FinalWorkRecord[];
  };
  customerLedger: Array<{ clientId: number; entries: Array<{ date: string; documentNumber: string; description: string; debit: number; credit: number; balance: number }>; balance: number }>;
  supplierLedger: Array<{ supplierId: number; entries: Array<{ date: string; documentNumber: string; description: string; debit: number; credit: number; balance: number }>; balance: number }>;
  cashBankSummary: Array<{ paymentMode: string; received: number; paid: number }>;
};
type TabId = "overview" | "sales" | "purchases" | "purchaseOrders" | "purchaseReturns" | "inventory" | "expenses" | "payments" | "customerLedger" | "supplierLedger" | "finalWork" | "gst" | "pnl";
type TableData = { headers: string[]; rows: Array<Array<string | number>> };

const money = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatDate = (value: string) => {
  if (!value) return "-";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

function csvValue(value: string | number) {
  const text = String(value);
  const safeText = typeof value === "string" && /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

export default function ReportsPage() {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [companyId, setCompanyId] = useState("all");
  const [financialYear, setFinancialYear] = useState(financialYearForDate(new Date()));
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [report, setReport] = useState<ReportData | null>(null);
  const [tab, setTab] = useState<TabId>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const financialYearOptions = useMemo(() => {
    const now = new Date();
    const current = financialYearForDate(now);
    const previous = financialYearForDate(new Date(now.getFullYear() - 1, 3, 1));
    const next = financialYearForDate(new Date(now.getFullYear() + 1, 3, 1));
    return ["All Years", current, previous, next].filter((value, index, array) => array.indexOf(value) === index);
  }, []);

  const loadReport = useCallback(async (filters: { companyId: string; financialYear: string; startDate: string; endDate: string }) => {
    const params = new URLSearchParams();
    if (filters.companyId !== "all") params.set("companyId", filters.companyId);
    if (filters.startDate) params.set("start", filters.startDate);
    if (filters.endDate) params.set("end", filters.endDate);
    if (!filters.startDate && !filters.endDate && filters.financialYear !== "All Years") {
      params.set("financialYear", filters.financialYear);
    }
    const response = await fetch(`/api/reports?${params.toString()}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Report could not be loaded.");
    setReport(data as ReportData);
    setError("");
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const response = await fetch("/api/companies", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Companies could not be loaded.");
      const companyList = Array.isArray(data) ? data as CompanyProfile[] : [];
      if (!active) return;
      setCompanies(companyList);
      setCompanyId("all");
      await loadReport({ companyId: "all", financialYear: financialYearForDate(new Date()), startDate: "", endDate: "" });
    };
    init().catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Reports could not be loaded.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [loadReport]);

  const applyFilters = async () => {
    if (startDate && endDate && startDate > endDate) {
      setError("Start date must be on or before end date.");
      return;
    }
    setLoading(true);
    try {
      await loadReport({ companyId, financialYear, startDate, endDate });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Report could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  const tableData = useMemo<TableData>(() => {
    if (!report) return { headers: [], rows: [] };
    switch (tab) {
      case "sales":
        return {
          headers: ["Invoice", "Date", ...(companyId === "all" ? ["Company"] : []), "Customer", "Amount", "Balance", "Status"],
          rows: report.registers.invoices.map((invoice) => [
            invoice.invoiceNumber,
            formatDate(invoice.invoiceDate),
            ...(companyId === "all" ? [invoice.companySnapshot?.companyName || ""] : []),
            invoice.billTo?.name || "",
            invoice.grandTotal,
            invoice.balanceDue,
            invoice.status,
          ]),
        };
      case "purchases":
        return {
          headers: ["Bill", "Date", ...(companyId === "all" ? ["Company"] : []), "Supplier", "Total", "Payable", "Status"],
          rows: report.registers.purchases.map((purchase) => [
            purchase.purchaseNumber,
            formatDate(purchase.billDate),
            ...(companyId === "all" ? [purchase.companySnapshot?.companyName || ""] : []),
            purchase.supplierSnapshot?.name || "",
            purchase.total,
            purchase.payable,
            purchase.status,
          ]),
        };
      case "purchaseOrders":
        return {
          headers: ["Order", "Date", ...(companyId === "all" ? ["Company"] : []), "Supplier", "Total", "Received Qty", "Status"],
          rows: report.registers.purchaseOrders.map((order) => [
            order.orderNumber,
            formatDate(order.date),
            ...(companyId === "all" ? [order.companySnapshot.companyName] : []),
            order.supplierSnapshot.name,
            order.total,
            String(order.items.reduce((sum, item) => sum + (item.receivedQuantity ?? 0), 0)),
            order.status,
          ]),
        };
      case "purchaseReturns":
        return {
          headers: ["Return", "Date", "Purchase Bill", "Supplier", "Credit Total", "Status"],
          rows: report.registers.purchaseReturns.map((record) => [record.returnNumber, formatDate(record.returnDate), record.purchaseNumber, record.supplierName, record.total, record.status || "Recorded"]),
        };
      case "inventory":
        return {
          headers: ["Product", "Category", "Unit", "Received", "Issued / Returned", "Available", "Average Cost", "Stock Value", "Reorder"],
          rows: report.registers.inventoryBalances.map((balance) => [balance.productName, balance.category, balance.unit, String(balance.quantityIn), String(balance.quantityOut), String(balance.onHand), balance.averageUnitCost, balance.stockValue, String(balance.reorderLevel || "-")]),
        };
      case "finalWork":
        return {
          headers: ["Record", "Work", "Client / Department", "Work Order", "Location", "Value", "Completion", "Status", "Documents"],
          rows: report.registers.finalWorkRecords.map((record) => [record.recordNumber, record.workName, record.clientName || record.workForName, record.workOrderNumber || "-", record.workLocation || "-", record.workValue, formatDate(record.completionDate), record.status, String(record.documents.length)]),
        };
      case "gst":
        return {
          headers: ["GST summary", "Amount (INR)"],
          rows: [["Output GST", report.summary.outputGst], ["Purchase input GST after returns", report.summary.inputGst], ["Net GST position", report.summary.outputGst - report.summary.inputGst]],
        };
      case "expenses":
        return {
          headers: ["Date", ...(companyId === "all" ? ["Company"] : []), "Category", "Description", "Amount", "GST"],
          rows: report.registers.expenses.map((expense) => [
            formatDate(expense.expenseDate),
            ...(companyId === "all" ? [expense.companySnapshot?.companyName || ""] : []),
            expense.category || "",
            expense.description || "",
            expense.amount,
            expense.gstAmount,
          ]),
        };
      case "payments":
        return {
          headers: ["Date", ...(companyId === "all" ? ["Company"] : []), "Reference", "Type", "Direction", "Amount"],
          rows: report.registers.payments.map((payment) => [
            formatDate(payment.paymentDate),
            ...(companyId === "all" ? [payment.companySnapshot?.companyName || ""] : []),
            payment.documentNumber,
            payment.documentType,
            payment.direction === "received" ? "Received" : "Made",
            payment.amount,
          ]),
        };
      case "customerLedger":
        return {
          headers: ["Client ID", "Date", "Document", "Description", "Debit", "Credit", "Balance"],
          rows: report.customerLedger.flatMap((ledger) => ledger.entries.map((entry) => [ledger.clientId, formatDate(entry.date), entry.documentNumber, entry.description, entry.debit, entry.credit, entry.balance])),
        };
      case "supplierLedger":
        return {
          headers: ["Supplier ID", "Date", "Document", "Description", "Debit", "Credit", "Balance"],
          rows: report.supplierLedger.flatMap((ledger) => ledger.entries.map((entry) => [ledger.supplierId, formatDate(entry.date), entry.documentNumber, entry.description, entry.debit, entry.credit, entry.balance])),
        };
      case "pnl":
        return {
          headers: ["Profit & Loss line", "Amount (INR)"],
          rows: [
            ["Net sales (invoice accruals less sales adjustments)", report.summary.netSales],
            ["Less: Net purchase costs (after purchase returns)", -report.summary.netPurchases],
            ["Gross profit / (loss)", report.summary.grossProfit],
            ["Less: Operating expenses", -report.summary.expenseTotal],
            ["Net profit / (loss)", report.summary.netProfit],
            ["Cash received (reported separately; not used as sales)", report.summary.receivedPayments],
            ["Cash paid (reported separately; not used as purchase cost)", report.summary.madePayments],
          ],
        };
      default:
        return {
          headers: ["Metric", "Amount (INR)"],
          rows: [
            ["Gross sales", report.summary.grossSales],
            ["Discounts", report.summary.invoiceDiscounts],
            ["Net sales", report.summary.netSales],
            ["Purchase costs", report.summary.purchaseGross],
            ["Purchase returns", report.summary.purchaseReturnTotal],
            ["Expenses", report.summary.expenseTotal],
            ["Net profit / (loss)", report.summary.netProfit],
            ["Receivables", report.summary.receivable],
            ["Payables", report.summary.payable],
          ],
        };
    }
  }, [report, tab, companyId]);

  const exportCsv = () => {
    const csv = [tableData.headers, ...tableData.rows].map((row) => row.map(csvValue).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `indian-art-${tab}-report.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: TabId; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "sales", label: "Sales" },
    { id: "purchases", label: "Purchases" },
    { id: "purchaseOrders", label: "Purchase Orders" },
    { id: "purchaseReturns", label: "Purchase Returns" },
    { id: "inventory", label: "Stock" },
    { id: "expenses", label: "Expenses" },
    { id: "payments", label: "Payments" },
    { id: "customerLedger", label: "Customer Ledger" },
    { id: "supplierLedger", label: "Supplier Ledger" },
    { id: "finalWork", label: "Final Work" },
    { id: "gst", label: "GST" },
    { id: "pnl", label: "Profit & Loss" },
  ];
  const summaryCards = report ? [
    ["Gross Sales", money(report.summary.grossSales)],
    ["Net Sales", money(report.summary.netSales)],
    ["Purchase Costs", money(report.summary.netPurchases)],
    ["Expenses", money(report.summary.expenseTotal)],
    ["Gross Profit", money(report.summary.grossProfit)],
    ["Net Profit / Loss", money(report.summary.netProfit)],
    ["Receivables", money(report.summary.receivable)],
    ["Payables", money(report.summary.payable)],
    ["Expense Outstanding", money(report.summary.expenseOutstanding)],
    ["Stock Value", money(report.summary.stockValue)],
  ] : [];

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Financial Reports</h1>
            <p className="text-sm text-slate-500">Company-wise sales, purchases, expenses, payments and profit &amp; loss</p>
          </div>
          <div className="flex flex-wrap items-end gap-3 print:hidden">
            <label className="text-xs font-semibold text-slate-700">Company
              <select value={companyId} onChange={(event) => setCompanyId(event.target.value)} className="mt-1 block rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
                <option value="all">All Companies</option>
                {companies.map((company) => <option key={company.id} value={String(company.id)}>{company.companyName}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-700">Financial year
              <select value={financialYear} onChange={(event) => setFinancialYear(event.target.value)} className="mt-1 block rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
                {financialYearOptions.map((year) => <option key={year} value={year}>{year}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-700">From
              <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="mt-1 block rounded-md border border-slate-300 bg-white px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-semibold text-slate-700">To
              <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="mt-1 block rounded-md border border-slate-300 bg-white px-3 py-2 text-sm" />
            </label>
            <button type="button" onClick={() => void applyFilters()} disabled={loading} className="rounded-md bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">Apply</button>
            <button type="button" onClick={exportCsv} disabled={!report} className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50">Export CSV</button>
            <button type="button" onClick={() => window.print()} disabled={!report} className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50">Print / PDF</button>
          </div>
        </div>
      </header>

      <section className="space-y-5 p-5 md:p-8">
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 bg-white px-4 py-3 print:hidden">
          {tabs.map((item) => <button key={item.id} type="button" onClick={() => setTab(item.id)} className={`rounded-md px-3 py-2 text-sm font-semibold ${tab === item.id ? "bg-amber-400 text-slate-900" : "bg-slate-100 text-slate-700"}`}>{item.label}</button>)}
        </div>

        <div>
          <h2 className="text-lg font-bold">{companyId === "all" ? "All Companies" : companies.find((company) => String(company.id) === companyId)?.companyName} · {startDate || endDate ? `${startDate || "Beginning"} to ${endDate || "No end date"}` : financialYear}</h2>
          <p className="text-sm text-slate-500">Figures are calculated from saved records. Invoices count as sales on an accrual basis; payments are listed separately.</p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {summaryCards.map(([label, value]) => <div key={label} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 text-xl font-bold tabular-nums">{loading ? "..." : value}</p></div>)}
        </div>

        {tab === "pnl" && report && (
          <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="mb-3 text-lg font-bold">Profit &amp; Loss calculation</h3>
            <p className="mb-4 text-sm text-slate-600">Net Sales − Net Purchases − Operating Expenses. This is accrual-based; unpaid invoices remain sales and cash receipts are not counted as sales again.</p>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between border-b border-slate-100 pb-2"><span>Net sales (less sales adjustments)</span><strong>{money(report.summary.netSales)}</strong></div>
              <div className="flex justify-between border-b border-slate-100 pb-2"><span>Less: Net purchase costs (after returns)</span><strong>{money(report.summary.netPurchases)}</strong></div>
              <div className="flex justify-between border-b border-slate-100 pb-2"><span>Gross profit / (loss)</span><strong>{money(report.summary.grossProfit)}</strong></div>
              <div className="flex justify-between border-b border-slate-100 pb-2"><span>Less: Operating expenses</span><strong>{money(report.summary.expenseTotal)}</strong></div>
              <div className="flex justify-between text-base"><span>Net profit / (loss)</span><strong>{money(report.summary.netProfit)}</strong></div>
              <div className="mt-4 border-t border-slate-200 pt-3 text-xs text-slate-500">Cash received: {money(report.summary.receivedPayments)} · Cash paid: {money(report.summary.madePayments)}. These cash-flow figures are separate from the P&amp;L calculation.</div>
            </div>
          </div>
        )}

        {tab === "overview" && report && (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="mb-3 font-bold">Report coverage</h3>
              <p className="text-sm text-slate-600">Clients with activity: {report.summary.clientsWithActivity} · Invoices: {report.summary.invoiceCount} · Purchases: {report.summary.purchaseCount} · Quotations: {report.summary.quotationCount}</p>
              <p className="mt-2 text-sm text-slate-600">Output GST: {money(report.summary.outputGst)} · Input GST: {money(report.summary.inputGst)}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="mb-3 font-bold">Payments (cash activity)</h3>
              <p className="text-sm text-slate-600">Customer receipts: {money(report.summary.receivedPayments)}</p>
              <p className="mt-2 text-sm text-slate-600">Supplier payments: {money(report.summary.madePayments)}</p>
              <p className="mt-2 text-xs text-slate-500">Payments do not replace invoice sales or purchase costs in the Profit &amp; Loss report.</p>
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
              <h3 className="mb-3 font-bold">Cash / Bank Summary by Mode</h3>
              <table className="w-full min-w-[520px]"><thead className="border-b border-slate-200 text-left text-xs font-semibold uppercase text-slate-500"><tr><th className="py-2">Mode</th><th className="py-2 text-right">Received</th><th className="py-2 text-right">Paid</th><th className="py-2 text-right">Net Movement</th></tr></thead><tbody>{report.cashBankSummary.length ? report.cashBankSummary.map((entry) => <tr key={entry.paymentMode} className="border-b border-slate-100"><td className="py-2 text-sm">{entry.paymentMode}</td><td className="py-2 text-right text-sm">{money(entry.received)}</td><td className="py-2 text-right text-sm">{money(entry.paid)}</td><td className="py-2 text-right text-sm font-semibold">{money(entry.received - entry.paid)}</td></tr>) : <tr><td colSpan={4} className="py-5 text-center text-sm text-slate-500">No payment movements for this period.</td></tr>}</tbody></table>
            </div>
          </div>
        )}

        {!["overview", "pnl"].includes(tab) && (
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">{tableData.headers.map((header) => <th key={header} className="px-4 py-3">{header}</th>)}</tr></thead>
                <tbody>
                  {loading ? <tr><td colSpan={tableData.headers.length} className="px-4 py-8 text-center text-sm text-slate-500">Loading report...</td></tr>
                    : tableData.rows.length === 0 ? <tr><td colSpan={tableData.headers.length} className="px-4 py-8 text-center text-sm text-slate-500">No records for this company and period.</td></tr>
                      : tableData.rows.map((row, index) => <tr key={`${index}-${String(row[0])}`} className="border-t border-slate-100">{row.map((value, columnIndex) => <td key={`${columnIndex}-${String(value)}`} className={`px-4 py-3 text-sm ${typeof value === "number" ? "text-right tabular-nums" : ""}`}>{typeof value === "number" ? money(value) : value}</td>)}</tr>)}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
