"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { financialYearForDate } from "@/lib/accounting-math";
import type { PaymentFollowUp } from "@/lib/accounting-types";
import type { CompanyProfile } from "@/lib/company-types";
import { ERP_MODULES } from "@/lib/worker-modules";

type Summary = {
  netSales: number;
  netPurchases: number;
  expenseTotal: number;
  netProfit: number;
  netLoss: number;
  invoiceCount: number;
};

type ReportData = {
  summary: Summary;
};

const moduleOrder = [
  "quotations",
  "companies",
  "invoices",
  "clients",
  "products",
  "inventory",
  "purchases",
  "purchase-orders",
  "purchase-returns",
  "expenses",
  "payments",
  "suppliers",
] as const;
const modulesById = new Map(ERP_MODULES.map((module) => [module.id, module]));
const financeModules = moduleOrder.map((id) => modulesById.get(id)).filter((module) => module !== undefined);
const modulePresentation: Record<string, { description: string; iconStyle: string }> = {
  quotations: { description: "Prepare and track client quotations.", iconStyle: "bg-violet-50 text-violet-700 ring-violet-100" },
  companies: { description: "Manage company profiles and financial settings.", iconStyle: "bg-sky-50 text-sky-700 ring-sky-100" },
  invoices: { description: "Create invoices and follow receivables.", iconStyle: "bg-emerald-50 text-emerald-700 ring-emerald-100" },
  clients: { description: "Maintain client profiles and account details.", iconStyle: "bg-blue-50 text-blue-700 ring-blue-100" },
  products: { description: "Manage products, pricing, and catalog details.", iconStyle: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-100" },
  inventory: { description: "Monitor stock levels and inventory movements.", iconStyle: "bg-cyan-50 text-cyan-700 ring-cyan-100" },
  purchases: { description: "Record supplier bills and purchase activity.", iconStyle: "bg-orange-50 text-orange-700 ring-orange-100" },
  "purchase-orders": { description: "Create and track supplier orders.", iconStyle: "bg-indigo-50 text-indigo-700 ring-indigo-100" },
  "purchase-returns": { description: "Manage returned goods and supplier credits.", iconStyle: "bg-rose-50 text-rose-700 ring-rose-100" },
  expenses: { description: "Track operating costs and reimbursements.", iconStyle: "bg-amber-50 text-amber-700 ring-amber-100" },
  payments: { description: "Record receipts and outgoing payments.", iconStyle: "bg-teal-50 text-teal-700 ring-teal-100" },
  suppliers: { description: "Maintain supplier contacts and account details.", iconStyle: "bg-lime-50 text-lime-800 ring-lime-100" },
};
const money = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function AccountsFinancePage() {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [companyId, setCompanyId] = useState("all");
  const [financialYear, setFinancialYear] = useState(financialYearForDate(new Date()));
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [followUps, setFollowUps] = useState<PaymentFollowUp[]>([]);
  const [followUpError, setFollowUpError] = useState("");
  const [followUpLoading, setFollowUpLoading] = useState(true);
  const [followUpDialogOpen, setFollowUpDialogOpen] = useState(false);
  const [followUpForm, setFollowUpForm] = useState({
    clientName: "",
    contactNumber: "",
    invoiceNumber: "",
    totalAmount: "",
    dueDate: "",
    status: "Unpaid" as PaymentFollowUp["status"],
    remarks: "",
  });
  const [savingFollowUp, setSavingFollowUp] = useState(false);
  const [savingFollowUpId, setSavingFollowUpId] = useState<number | null>(null);
  const [newRemarkDrafts, setNewRemarkDrafts] = useState<Record<number, string>>({});

  const financialYearOptions = useMemo(() => {
    const now = new Date();
    return ["All Years", financialYearForDate(now), financialYearForDate(new Date(now.getFullYear() - 1, 3, 1)), financialYearForDate(new Date(now.getFullYear() + 1, 3, 1))]
      .filter((year, index, years) => years.indexOf(year) === index);
  }, []);

  const loadReport = useCallback(async (selectedCompany: string, selectedYear: string) => {
    const params = new URLSearchParams();
    if (selectedCompany !== "all") params.set("companyId", selectedCompany);
    if (selectedYear !== "All Years") params.set("financialYear", selectedYear);
    const response = await fetch(`/api/reports?${params.toString()}`, { cache: "no-store" });
    const data: unknown = await response.json();
    if (!response.ok) {
      const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : "Financial data could not be loaded.";
      throw new Error(message);
    }
    setReport(data as ReportData);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/companies", { cache: "no-store" });
        const data: unknown = await response.json();
        if (!response.ok) {
          const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Companies could not be loaded.";
          throw new Error(message);
        }
        const companyList = Array.isArray(data) ? data as CompanyProfile[] : [];
        const defaultCompany = companyList.find((company) => company.active) ?? companyList[0];
        const selectedCompany = defaultCompany ? String(defaultCompany.id) : "all";
        const selectedYear = financialYearForDate(new Date());
        if (!active) return;
        setCompanies(companyList);
        setCompanyId(selectedCompany);
        setFinancialYear(selectedYear);
        await loadReport(selectedCompany, selectedYear);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Accounts and finance data could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [loadReport]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/payment-followups", { cache: "no-store" });
        const data: unknown = await response.json();
        if (!response.ok) {
          const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Payment follow-ups could not be loaded.";
          throw new Error(message);
        }
        if (!Array.isArray(data)) throw new Error("Payment follow-ups returned an invalid response.");
        if (active) {
          const entries = data as PaymentFollowUp[];
          setFollowUps(entries);
        }
      } catch (loadError) {
        if (active) setFollowUpError(loadError instanceof Error ? loadError.message : "Payment follow-ups could not be loaded.");
      } finally {
        if (active) setFollowUpLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!followUpDialogOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFollowUpDialogOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [followUpDialogOpen]);

  const changeFilters = async (nextCompany: string, nextYear: string) => {
    setCompanyId(nextCompany);
    setFinancialYear(nextYear);
    setLoading(true);
    setError("");
    try {
      await loadReport(nextCompany, nextYear);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Financial data could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  const addFollowUp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingFollowUp(true);
    setFollowUpError("");
    try {
      const response = await fetch("/api/payment-followups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(followUpForm),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Payment follow-up could not be saved.";
        throw new Error(message);
      }
      const savedFollowUp = data as PaymentFollowUp;
      setFollowUps((current) => [savedFollowUp, ...current]);
      setFollowUpForm({ clientName: "", contactNumber: "", invoiceNumber: "", totalAmount: "", dueDate: "", status: "Unpaid", remarks: "" });
    } catch (saveError) {
      setFollowUpError(saveError instanceof Error ? saveError.message : "Payment follow-up could not be saved.");
    } finally {
      setSavingFollowUp(false);
    }
  };

  const updateFollowUp = async (id: number, changes: { status?: PaymentFollowUp["status"]; contactNumber?: string; newRemark?: string }) => {
    setSavingFollowUpId(id);
    setFollowUpError("");
    try {
      const response = await fetch("/api/payment-followups", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...changes }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Payment follow-up could not be updated.";
        throw new Error(message);
      }
      const updatedFollowUp = data as PaymentFollowUp;
      setFollowUps((current) => current.map((entry) => entry.id === id ? updatedFollowUp : entry));
      if (changes.newRemark !== undefined) setNewRemarkDrafts((current) => ({ ...current, [id]: "" }));
    } catch (saveError) {
      setFollowUpError(saveError instanceof Error ? saveError.message : "Payment follow-up could not be updated.");
    } finally {
      setSavingFollowUpId(null);
    }
  };

  const addFollowUpRemark = async (id: number) => {
    const newRemark = newRemarkDrafts[id] ?? "";
    if (!newRemark.trim()) return;
    await updateFollowUp(id, { newRemark });
  };

  const unpaidFollowUpCount = followUps.filter((followUp) => followUp.status === "Unpaid").length;

  const netProfit = report
    ? report.summary.netSales - report.summary.netPurchases - report.summary.expenseTotal
    : 0;
  const stats = [
    { title: "Total Sales", value: report?.summary.netSales ?? 0, icon: "₹", iconStyle: "bg-emerald-50 text-emerald-700", accent: "border-t-emerald-400" },
    { title: "Total Purchases", value: report?.summary.netPurchases ?? 0, icon: "▣", iconStyle: "bg-violet-50 text-violet-700", accent: "border-t-violet-400" },
    { title: "Total Expenses", value: report?.summary.expenseTotal ?? 0, icon: "🧾", iconStyle: "bg-amber-50 text-amber-700", accent: "border-t-amber-400" },
    { title: netProfit < 0 ? "Net Loss" : "Net Profit", value: Math.abs(netProfit), icon: netProfit < 0 ? "📉" : "📈", iconStyle: netProfit < 0 ? "bg-rose-50 text-rose-700" : "bg-cyan-50 text-cyan-700", accent: netProfit < 0 ? "border-t-rose-400" : "border-t-cyan-400" },
  ];

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 md:px-8">
        <div>
          <Link href="/" className="text-xs font-semibold text-amber-700 hover:text-amber-800">← Dashboard</Link>
          <h1 className="mt-1 text-2xl font-bold">Accounts &amp; Finance</h1>
          <p className="text-sm text-slate-500">Live financial summary, payment follow-ups, and accounting modules</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
            Company
            <select aria-label="Company" value={companyId} onChange={(event) => void changeFilters(event.target.value, financialYear)} className="ml-2 bg-transparent font-semibold text-slate-900 outline-none">
              <option value="all">All Companies</option>
              {companies.map((company) => <option key={company.id} value={String(company.id)}>{company.companyName}</option>)}
            </select>
          </label>
          <label className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
            FY
            <select aria-label="Financial year" value={financialYear} onChange={(event) => void changeFilters(companyId, event.target.value)} className="ml-2 bg-transparent font-semibold text-slate-900 outline-none">
              {financialYearOptions.map((year) => <option key={year} value={year}>{year}</option>)}
            </select>
          </label>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-6 p-5 md:p-8">
        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm md:p-7" aria-labelledby="financial-summary-heading">
          <div className="mb-5">
            <h2 id="financial-summary-heading" className="text-xl font-bold tracking-tight text-slate-900">Live Financial Summary</h2>
            <p className="mt-1.5 text-sm text-slate-500">A current view of the selected company and financial year.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {stats.map((stat) => (
              <div key={stat.title} className={`rounded-xl border border-slate-200/80 border-t-2 ${stat.accent} bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md md:p-6`}>
                <div className="flex items-start justify-between gap-3">
                  <span className={`flex h-11 w-11 items-center justify-center rounded-xl text-xl font-bold ${stat.iconStyle}`} aria-hidden="true">{stat.icon}</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />Live</span>
                </div>
                <p className="mt-5 text-sm font-medium text-slate-500">{stat.title}</p>
                <p className={`mt-1 break-words text-2xl font-bold tracking-tight md:text-[1.7rem] ${stat.title === "Net Loss" ? "text-rose-700" : stat.title === "Net Profit" ? "text-emerald-700" : "text-slate-900"}`}>{loading ? "..." : money(stat.value)}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-400">Net profit / loss = net sales − net purchases − expenses</p>
        </section>

        <section aria-label="Payment and GST quick links" className="grid gap-3 md:grid-cols-3">
          <button type="button" onClick={() => setFollowUpDialogOpen(true)} aria-haspopup="dialog" className="group flex w-full items-center gap-4 rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-amber-200 hover:bg-amber-50/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 md:px-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-lg font-bold text-amber-700 ring-1 ring-inset ring-amber-100" aria-hidden="true">₹</span>
            <span className="min-w-0 flex-1">
              <span id="payment-follow-up-heading" className="block text-sm font-semibold text-slate-800 transition-colors group-hover:text-slate-950">Payment Follow-up</span>
              <span className="mt-0.5 block text-xs leading-5 text-slate-500">Manage invoice reminders, client contacts, and communication history.</span>
            </span>
            <span className="hidden rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-500 sm:inline-flex">
              {followUpLoading ? "Loading..." : `${unpaidFollowUpCount} pending · ${followUps.length} total`}
            </span>
            <span className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition group-hover:bg-white group-hover:text-amber-700" aria-hidden="true">→</span>
          </button>
          <Link href="/gst" className="group flex w-full items-center gap-4 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3.5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-indigo-300 hover:bg-indigo-50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 md:px-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-lg font-bold text-indigo-700 ring-1 ring-inset ring-indigo-100" aria-hidden="true">GST</span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-slate-800 transition-colors group-hover:text-indigo-900">GST Hub</span>
              <span className="mt-0.5 block text-xs leading-5 text-slate-500">Review tax liability, ITC, ledgers, and CA exports.</span>
            </span>
            <span className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-indigo-400 transition group-hover:bg-white group-hover:text-indigo-700" aria-hidden="true">→</span>
          </Link>
          <a href="https://services.gst.gov.in/" target="_blank" rel="noopener noreferrer" className="group flex w-full items-center gap-4 rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-emerald-200 hover:bg-emerald-50/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 md:px-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-lg font-bold text-emerald-700 ring-1 ring-inset ring-emerald-100" aria-hidden="true">↗</span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-slate-800 transition-colors group-hover:text-emerald-900">GST Portal</span>
              <span className="mt-0.5 block text-xs leading-5 text-slate-500">Open the official GST services portal.</span>
            </span>
            <span className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition group-hover:bg-white group-hover:text-emerald-700" aria-hidden="true">↗</span>
          </a>
        </section>

        {followUpDialogOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-5" onClick={(event) => { if (event.target === event.currentTarget) setFollowUpDialogOpen(false); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="payment-follow-up-dialog-title" className="flex max-h-[94vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
              <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-7">
                <div>
                  <h2 id="payment-follow-up-dialog-title" className="text-xl font-bold tracking-tight text-slate-900">Payment Follow-up</h2>
                  <p className="mt-1 text-sm text-slate-500">Track payments and keep a timestamped history of every client conversation.</p>
                </div>
                <button type="button" autoFocus onClick={() => setFollowUpDialogOpen(false)} aria-label="Close payment follow-up" className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800">✕</button>
              </header>

              <div className="overflow-y-auto p-4 sm:p-6">
                <form onSubmit={addFollowUp} className="mb-6 grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 xl:grid-cols-4">
                  <label className="text-xs font-semibold text-slate-600">
                    Client Name
                    <input required maxLength={160} value={followUpForm.clientName} onChange={(event) => setFollowUpForm((current) => ({ ...current, clientName: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    Client Contact Number
                    <input required type="tel" maxLength={30} pattern="[+()0-9 .-]{5,30}" value={followUpForm.contactNumber} onChange={(event) => setFollowUpForm((current) => ({ ...current, contactNumber: event.target.value }))} placeholder="+91 98765 43210" className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    Invoice Number
                    <input required maxLength={80} value={followUpForm.invoiceNumber} onChange={(event) => setFollowUpForm((current) => ({ ...current, invoiceNumber: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    Total Amount
                    <input required type="number" min="0.01" step="0.01" value={followUpForm.totalAmount} onChange={(event) => setFollowUpForm((current) => ({ ...current, totalAmount: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    Due Date
                    <input required type="date" value={followUpForm.dueDate} onChange={(event) => setFollowUpForm((current) => ({ ...current, dueDate: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    Payment Status
                    <select value={followUpForm.status} onChange={(event) => setFollowUpForm((current) => ({ ...current, status: event.target.value as PaymentFollowUp["status"] }))} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100">
                      <option value="Unpaid">Pending / Unpaid</option>
                      <option value="Paid">Paid</option>
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-600 sm:col-span-2">
                    Initial Remark (optional)
                    <input maxLength={2000} value={followUpForm.remarks} onChange={(event) => setFollowUpForm((current) => ({ ...current, remarks: event.target.value }))} placeholder="Add an initial follow-up note" className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                  </label>
                  <div className="sm:col-span-2 xl:col-span-4">
                    <button type="submit" disabled={savingFollowUp} className="rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60">
                      {savingFollowUp ? "Saving follow-up..." : "Add Follow-up"}
                    </button>
                  </div>
                </form>

                {followUpError && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{followUpError}</p>}

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[1380px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th scope="col" className="px-4 py-3 font-semibold">Client Name</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Client Contact Number</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Invoice Number</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Total Amount</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Due Date</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Payment Status</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Remarks History</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Add Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {followUpLoading ? (
                        <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">Loading payment follow-ups...</td></tr>
                      ) : followUps.length ? followUps.map((entry) => (
                        <tr key={entry.id} className="align-top">
                          <td className="px-4 py-3 font-medium text-slate-800">{entry.clientName}</td>
                          <td className="px-4 py-3">
                            {entry.contactNumber
                              ? <a href={`tel:${entry.contactNumber.replace(/[^\d+]/g, "")}`} className="whitespace-nowrap font-medium text-amber-700 hover:text-amber-800">{entry.contactNumber}</a>
                              : <span className="text-slate-400">Not provided</span>}
                          </td>
                          <td className="px-4 py-3 text-slate-600">{entry.invoiceNumber}</td>
                          <td className="px-4 py-3 font-medium text-slate-800">{money(entry.totalAmount)}</td>
                          <td className="px-4 py-3 text-slate-600">{new Date(`${entry.dueDate}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</td>
                          <td className="px-4 py-3">
                            <select aria-label={`Payment status for ${entry.invoiceNumber}`} value={entry.status} disabled={savingFollowUpId === entry.id} onChange={(event) => void updateFollowUp(entry.id, { status: event.target.value as PaymentFollowUp["status"] })} className={`rounded-full border px-3 py-1.5 text-xs font-semibold outline-none disabled:opacity-60 ${entry.status === "Paid" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                              <option value="Paid">Paid</option>
                              <option value="Unpaid">Pending / Unpaid</option>
                            </select>
                          </td>
                          <td className="px-4 py-3">
                            <ol className="max-h-44 min-w-64 space-y-3 overflow-y-auto">
                              {entry.remarksHistory.length ? entry.remarksHistory.map((remark, index) => (
                                <li key={`${entry.id}-${remark.createdAt}-${index}`} className="border-l-2 border-amber-200 pl-3">
                                  <time dateTime={remark.createdAt} className="block text-[11px] font-medium text-slate-400">{new Date(remark.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "medium" })}</time>
                                  <p className="mt-0.5 whitespace-pre-wrap text-xs leading-5 text-slate-700">{remark.text}</p>
                                </li>
                              )) : <li className="text-xs text-slate-400">No remarks yet</li>}
                            </ol>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex min-w-56 flex-col gap-2">
                              <textarea aria-label={`New remark for ${entry.invoiceNumber}`} rows={2} maxLength={2000} value={newRemarkDrafts[entry.id] ?? ""} disabled={savingFollowUpId === entry.id} onChange={(event) => setNewRemarkDrafts((current) => ({ ...current, [entry.id]: event.target.value }))} placeholder="Add a dated follow-up note" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100 disabled:opacity-60" />
                              <button type="button" disabled={savingFollowUpId === entry.id || !(newRemarkDrafts[entry.id] ?? "").trim()} onClick={() => void addFollowUpRemark(entry.id)} className="self-start whitespace-nowrap rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-amber-300 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50">
                                {savingFollowUpId === entry.id ? "Saving..." : "Add to History"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )) : (
                        <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">No payment follow-ups yet. Add one using the form above.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </div>
        )}

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm md:p-7" aria-labelledby="finance-modules-heading">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="finance-modules-heading" className="text-xl font-bold tracking-tight text-slate-900">Financial Modules</h2>
              <p className="mt-1.5 text-sm text-slate-500">Your finance workspace, organized for quick access.</p>
            </div>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-500">{financeModules.length} modules</span>
          </div>
          <div className="grid grid-cols-1 gap-3">
            {financeModules.map((module) => (
              <Link key={module.id} href={module.href} className="group flex items-center gap-4 rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-amber-200 hover:bg-amber-50/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 md:px-5">
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-lg font-bold ring-1 ring-inset ${modulePresentation[module.id]?.iconStyle ?? "bg-slate-50 text-slate-700 ring-slate-100"}`} aria-hidden="true">{module.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-800 transition-colors group-hover:text-slate-950">{module.label}</span>
                  <span className="mt-0.5 block text-xs leading-5 text-slate-500">{modulePresentation[module.id]?.description ?? "Open this financial workspace to manage its records."}</span>
                </span>
                <span className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition group-hover:bg-white group-hover:text-amber-700" aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
