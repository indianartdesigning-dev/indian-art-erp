"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { financialYearForDate } from "@/lib/accounting-math";
import type { PaymentFollowUp } from "@/lib/accounting-types";
import type { CompanyProfile } from "@/lib/company-types";
import { buildCompanyFilterOptions, matchesCompanyFilter, type CompanyFilterRecord } from "@/lib/company-filter";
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

type InvoiceCompanyReference = {
  invoiceNumber: string;
  companyId: number;
  companySnapshot?: { companyName?: string };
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
const paymentModes = ["Bank Transfer", "UPI", "Cash", "Cheque", "Other"] as const;
const todayDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const formatPaymentDate = (value?: string) => {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};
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
  const [invoiceReferences, setInvoiceReferences] = useState<InvoiceCompanyReference[]>([]);
  const [followUpError, setFollowUpError] = useState("");
  const [followUpCompanyError, setFollowUpCompanyError] = useState("");
  const [followUpLoading, setFollowUpLoading] = useState(true);
  const [selectedFollowUpCompany, setSelectedFollowUpCompany] = useState("ALL");
  const [followUpDialogOpen, setFollowUpDialogOpen] = useState(false);
  const [editingFollowUpId, setEditingFollowUpId] = useState<number | null>(null);
  const [followUpStatusFilter, setFollowUpStatusFilter] = useState<"All" | "Unpaid" | "Paid">("All");
  const [followUpSearch, setFollowUpSearch] = useState("");
  const [paymentPrompt, setPaymentPrompt] = useState<{ id: number; paidDate: string; paymentMode: string; paymentReference: string } | null>(null);
  const [followUpForm, setFollowUpForm] = useState({
    clientName: "",
    contactNumber: "",
    invoiceNumber: "",
    totalAmount: "",
    dueDate: "",
    status: "Unpaid" as PaymentFollowUp["status"],
    paidDate: "",
    paymentMode: "",
    paymentReference: "",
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
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/invoices?compact=1", { cache: "no-store" });
        const data: unknown = await response.json();
        if (!response.ok) {
          const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
            ? data.error
            : "Invoice company details could not be loaded.";
          throw new Error(message);
        }
        if (!Array.isArray(data) || data.some((entry) => typeof entry !== "object" || entry === null
          || !("invoiceNumber" in entry) || typeof entry.invoiceNumber !== "string"
          || !("companyId" in entry) || typeof entry.companyId !== "number")) {
          throw new Error("Invoice company details returned an invalid response.");
        }
        if (active) {
          setInvoiceReferences(data as InvoiceCompanyReference[]);
          setFollowUpCompanyError("");
        }
      } catch (loadError) {
        if (active) setFollowUpCompanyError(loadError instanceof Error ? loadError.message : "Invoice company details could not be loaded.");
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!followUpDialogOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (paymentPrompt) setPaymentPrompt(null);
        else {
          setPaymentPrompt(null);
          setFollowUpDialogOpen(false);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [followUpDialogOpen, paymentPrompt]);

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

  const saveFollowUp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingFollowUp(true);
    setFollowUpError("");
    const recordId = editingFollowUpId;
    try {
      const response = await fetch("/api/payment-followups", {
        method: recordId === null ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(recordId === null ? followUpForm : { id: recordId, ...followUpForm }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : recordId === null ? "Payment follow-up could not be saved." : "Payment follow-up could not be updated.";
        throw new Error(message);
      }
      const savedFollowUp = data as PaymentFollowUp;
      setFollowUps((current) => recordId === null
        ? [savedFollowUp, ...current]
        : current.map((entry) => entry.id === recordId ? savedFollowUp : entry));
      setFollowUpForm({ clientName: "", contactNumber: "", invoiceNumber: "", totalAmount: "", dueDate: "", status: "Unpaid", paidDate: "", paymentMode: "", paymentReference: "", remarks: "" });
      setEditingFollowUpId(null);
    } catch (saveError) {
      setFollowUpError(saveError instanceof Error ? saveError.message : "Payment follow-up could not be saved.");
    } finally {
      setSavingFollowUp(false);
    }
  };

  const startEditFollowUp = (entry: PaymentFollowUp) => {
    setEditingFollowUpId(entry.id);
    setFollowUpForm({
      clientName: entry.clientName,
      contactNumber: entry.contactNumber,
      invoiceNumber: entry.invoiceNumber,
      totalAmount: String(entry.totalAmount),
      dueDate: entry.dueDate,
      status: entry.status,
      paidDate: entry.paidDate ?? "",
      paymentMode: entry.paymentMode ?? "",
      paymentReference: entry.paymentReference ?? "",
      remarks: "",
    });
    setFollowUpError("");
  };

  const cancelEditFollowUp = () => {
    setEditingFollowUpId(null);
    setFollowUpForm({ clientName: "", contactNumber: "", invoiceNumber: "", totalAmount: "", dueDate: "", status: "Unpaid", paidDate: "", paymentMode: "", paymentReference: "", remarks: "" });
    setFollowUpError("");
  };

  const deleteFollowUp = async (entry: PaymentFollowUp) => {
    if (!window.confirm(`Permanently delete the payment follow-up for invoice ${entry.invoiceNumber}? This cannot be undone.`)) return;
    setSavingFollowUpId(entry.id);
    setFollowUpError("");
    try {
      const response = await fetch("/api/payment-followups", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: entry.id }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "Payment follow-up could not be deleted.";
        throw new Error(message);
      }
      setFollowUps((current) => current.filter((followUp) => followUp.id !== entry.id));
      if (editingFollowUpId === entry.id) cancelEditFollowUp();
    } catch (deleteError) {
      setFollowUpError(deleteError instanceof Error ? deleteError.message : "Payment follow-up could not be deleted.");
    } finally {
      setSavingFollowUpId(null);
    }
  };

  const downloadFollowUps = (format: "csv" | "xls") => {
    const remarksCount = Math.max(0, ...followUps.map((entry) => entry.remarksHistory.length));
    const headers = [
      "Sr. No.", "Client Name", "Client Contact Number", "Invoice Number", "Total Amount",
      "Due Date", "Payment Status", "Payment Received Date", "Payment Mode", "Payment Details / Reference", "Remarks History",
      ...Array.from({ length: remarksCount }, (_unused, index) => `Remark ${index + 1}`),
    ];
    const rows = followUps.map((entry, index) => {
      const remarks = [...entry.remarksHistory].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((remark) => {
        const date = new Date(remark.createdAt);
        const timestamp = Number.isNaN(date.getTime())
          ? remark.createdAt
          : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
        return `[${timestamp}]: ${remark.text}`;
      });
      return [
        String(index + 1),
        entry.clientName,
        entry.contactNumber,
        entry.invoiceNumber,
        String(entry.totalAmount),
        entry.dueDate,
        entry.status,
        entry.paidDate ?? "",
        entry.paymentMode ?? "",
        entry.paymentReference ?? "",
        remarks.join("\n"),
        ...Array.from({ length: remarksCount }, (_unused, remarkIndex) => remarks[remarkIndex] ?? ""),
      ];
    });
    const filename = `payment-follow-ups-${new Date().toISOString().slice(0, 10)}`;
    if (format === "csv") {
      const csv = [headers, ...rows]
        .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, "\"\"")}"`).join(","))
        .join("\r\n");
      const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${filename}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      return;
    }
    const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const table = `<table border="1"><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td style="white-space:pre-wrap">${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const url = URL.createObjectURL(new Blob([`\ufeff<html><body>${table}</body></html>`], { type: "application/vnd.ms-excel;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${filename}.xls`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const updateFollowUp = async (id: number, changes: { status?: PaymentFollowUp["status"]; contactNumber?: string; newRemark?: string; paidDate?: string; paymentMode?: string; paymentReference?: string }) => {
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
      return true;
    } catch (saveError) {
      setFollowUpError(saveError instanceof Error ? saveError.message : "Payment follow-up could not be updated.");
      return false;
    } finally {
      setSavingFollowUpId(null);
    }
  };

  const changeFollowUpStatus = (entry: PaymentFollowUp, status: PaymentFollowUp["status"]) => {
    if (status === "Paid" && entry.status !== "Paid") {
      setPaymentPrompt({ id: entry.id, paidDate: todayDate(), paymentMode: "", paymentReference: "" });
      return;
    }
    if (status !== entry.status) void updateFollowUp(entry.id, { status });
  };

  const savePaymentPrompt = async () => {
    if (!paymentPrompt) return;
    const saved = await updateFollowUp(paymentPrompt.id, {
      status: "Paid",
      paidDate: paymentPrompt.paidDate,
      paymentMode: paymentPrompt.paymentMode,
      paymentReference: paymentPrompt.paymentReference,
    });
    if (saved) setPaymentPrompt(null);
  };

  const addFollowUpRemark = async (id: number) => {
    const newRemark = newRemarkDrafts[id] ?? "";
    if (!newRemark.trim()) return;
    await updateFollowUp(id, { newRemark });
  };

  const followUpCompanyRecord = useCallback((entry: PaymentFollowUp): CompanyFilterRecord => {
    const metadata = entry as PaymentFollowUp & CompanyFilterRecord;
    const matchingInvoices = invoiceReferences.filter((reference) => reference.invoiceNumber.trim().toLocaleLowerCase() === entry.invoiceNumber.trim().toLocaleLowerCase());
    const invoiceCompanyIds = new Set(matchingInvoices.map((reference) => reference.companyId));
    const invoice = invoiceCompanyIds.size === 1 ? matchingInvoices[0] : undefined;
    return {
      companyId: metadata.companyId ?? invoice?.companyId,
      companyName: metadata.companyName ?? metadata.company?.name ?? invoice?.companySnapshot?.companyName,
      companySnapshot: metadata.companySnapshot ?? invoice?.companySnapshot,
      company: metadata.company,
    };
  }, [invoiceReferences]);
  const followUpCompanyOptions = useMemo(
    () => buildCompanyFilterOptions(companies, followUps.map(followUpCompanyRecord)),
    [companies, followUps, followUpCompanyRecord]
  );
  const selectedFollowUpCompanyOption = followUpCompanyOptions.find((option) => option.key === selectedFollowUpCompany);
  const companyScopedFollowUps = useMemo(
    () => selectedFollowUpCompanyOption
      ? followUps.filter((entry) => matchesCompanyFilter(followUpCompanyRecord(entry), selectedFollowUpCompanyOption, companies))
      : followUps,
    [companies, followUps, followUpCompanyRecord, selectedFollowUpCompanyOption]
  );
  const unpaidFollowUpCount = companyScopedFollowUps.filter((followUp) => followUp.status === "Unpaid").length;
  const paidFollowUpCount = companyScopedFollowUps.filter((followUp) => followUp.status === "Paid").length;
  const totalPaidAmount = companyScopedFollowUps.reduce((total, followUp) => total + (followUp.status === "Paid" ? followUp.totalAmount : 0), 0);
  const totalPendingAmount = companyScopedFollowUps.reduce((total, followUp) => total + (followUp.status === "Unpaid" ? followUp.totalAmount : 0), 0);
  const visibleFollowUps = companyScopedFollowUps.filter((entry) => {
    if (followUpStatusFilter !== "All" && entry.status !== followUpStatusFilter) return false;
    const query = followUpSearch.trim().toLocaleLowerCase();
    return !query || [entry.clientName, entry.contactNumber, entry.invoiceNumber, entry.paymentReference ?? ""]
      .some((value) => value.toLocaleLowerCase().includes(query));
  });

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

        <section aria-label="Payment, GST, and summary quick links" className="grid gap-3 md:grid-cols-3">
          <button type="button" onClick={() => setFollowUpDialogOpen(true)} aria-haspopup="dialog" className="group flex w-full items-center gap-4 rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-amber-200 hover:bg-amber-50/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 md:px-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-lg font-bold text-amber-700 ring-1 ring-inset ring-amber-100" aria-hidden="true">₹</span>
            <span className="min-w-0 flex-1">
              <span id="payment-follow-up-heading" className="block text-sm font-semibold text-slate-800 transition-colors group-hover:text-slate-950">Payment Follow-up</span>
              <span className="mt-0.5 block text-xs leading-5 text-slate-500">Manage invoice reminders, client contacts, and communication history.</span>
            </span>
            <span className="hidden rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-500 sm:inline-flex">
              {followUpLoading ? "Loading..." : `${unpaidFollowUpCount} pending · ${companyScopedFollowUps.length} total`}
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
          <Link href="/accounts-finance/summary" className="group flex w-full items-center gap-4 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3.5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-emerald-300 hover:bg-emerald-50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 md:px-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-lg font-bold text-emerald-700 ring-1 ring-inset ring-emerald-100" aria-hidden="true">▤</span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-slate-800 transition-colors group-hover:text-emerald-900">Quotation &amp; Invoice Summary</span>
              <span className="mt-0.5 block text-xs leading-5 text-slate-500">Generate branch-wise With GST &amp; Without GST client statements &amp; PDFs.</span>
            </span>
            <span className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-emerald-500 transition group-hover:bg-white group-hover:text-emerald-700" aria-hidden="true">→</span>
          </Link>
        </section>

        {followUpDialogOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-5" onClick={(event) => { if (event.target === event.currentTarget) { setPaymentPrompt(null); setFollowUpDialogOpen(false); } }}>
            <section role="dialog" aria-modal="true" aria-labelledby="payment-follow-up-dialog-title" className="flex max-h-[94vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
              <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-7">
                <div>
                  <h2 id="payment-follow-up-dialog-title" className="text-xl font-bold tracking-tight text-slate-900">Payment Follow-up</h2>
                  <p className="mt-1 text-sm text-slate-500">Track payments and keep a timestamped history of every client conversation.</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button type="button" onClick={() => downloadFollowUps("xls")} className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 sm:text-sm">Download Excel</button>
                  <button type="button" onClick={() => downloadFollowUps("csv")} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 sm:text-sm">Download CSV</button>
                  <button type="button" autoFocus onClick={() => { setPaymentPrompt(null); setFollowUpDialogOpen(false); }} aria-label="Close payment follow-up" className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800">✕</button>
                </div>
              </header>

              <div className="overflow-y-auto p-4 sm:p-6">
                <form onSubmit={saveFollowUp} className="mb-6 grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 xl:grid-cols-4">
                  {editingFollowUpId !== null && <p className="sm:col-span-2 xl:col-span-4 text-sm font-bold text-amber-800">Editing payment follow-up #{editingFollowUpId}</p>}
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
                    <select value={followUpForm.status} onChange={(event) => setFollowUpForm((current) => {
                      const status = event.target.value as PaymentFollowUp["status"];
                      return { ...current, status, paidDate: status === "Paid" && !current.paidDate ? todayDate() : current.paidDate };
                    })} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100">
                      <option value="Unpaid">Pending / Unpaid</option>
                      <option value="Paid">Paid</option>
                    </select>
                  </label>
                  {followUpForm.status === "Paid" && (
                    <>
                      <label className="text-xs font-semibold text-slate-600">
                        Payment Received Date
                        <input required type="date" value={followUpForm.paidDate} onChange={(event) => setFollowUpForm((current) => ({ ...current, paidDate: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                      </label>
                      <label className="text-xs font-semibold text-slate-600">
                        Payment Mode
                        <select required value={followUpForm.paymentMode} onChange={(event) => setFollowUpForm((current) => ({ ...current, paymentMode: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100">
                          <option value="">Select mode</option>
                          {paymentModes.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
                        </select>
                      </label>
                      <label className="text-xs font-semibold text-slate-600 sm:col-span-2">
                        Bank / Transaction / Cash Details
                        <input maxLength={500} value={followUpForm.paymentReference} onChange={(event) => setFollowUpForm((current) => ({ ...current, paymentReference: event.target.value }))} placeholder="e.g., HDFC Bank NEFT / UTR No. / Cash received by..." className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                      </label>
                    </>
                  )}
                  {editingFollowUpId === null ? (
                    <label className="text-xs font-semibold text-slate-600 sm:col-span-2">
                      Initial Remark (optional)
                      <input maxLength={2000} value={followUpForm.remarks} onChange={(event) => setFollowUpForm((current) => ({ ...current, remarks: event.target.value }))} placeholder="Add an initial follow-up note" className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                    </label>
                  ) : <p className="self-center text-xs text-slate-500 sm:col-span-2">Existing remarks history is preserved; add new remarks from the record row.</p>}
                  <div className="sm:col-span-2 xl:col-span-4">
                    <button type="submit" disabled={savingFollowUp} className="rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60">
                      {savingFollowUp ? "Saving follow-up..." : editingFollowUpId === null ? "Add Follow-up" : "Update Follow-up"}
                    </button>
                    {editingFollowUpId !== null && <button type="button" onClick={cancelEditFollowUp} disabled={savingFollowUp} className="ml-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Cancel</button>}
                  </div>
                </form>

                {followUpError && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{followUpError}</p>}

                <section aria-label="Payment follow-up filters and totals" className="mb-4 space-y-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Filter payment follow-ups by company">
                    <button type="button" aria-pressed={selectedFollowUpCompany === "ALL"} onClick={() => setSelectedFollowUpCompany("ALL")} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${selectedFollowUpCompany === "ALL" ? "border-amber-500 bg-amber-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50"}`}>
                      All Companies ({followUps.length})
                    </button>
                    {followUpCompanyOptions.map((option) => {
                      const count = followUps.filter((entry) => matchesCompanyFilter(followUpCompanyRecord(entry), option, companies)).length;
                      return <button key={option.key} type="button" aria-pressed={selectedFollowUpCompany === option.key} onClick={() => setSelectedFollowUpCompany(option.key)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${selectedFollowUpCompany === option.key ? "border-amber-500 bg-amber-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50"}`}>
                        {option.name} ({count})
                      </button>;
                    })}
                  </div>
                  {followUpCompanyError && <p role="alert" className="text-sm text-red-700">Company matching is incomplete: {followUpCompanyError}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by payment status">
                      {([
                        ["All", `All (${companyScopedFollowUps.length})`],
                        ["Unpaid", `Unpaid / Pending (${unpaidFollowUpCount})`],
                        ["Paid", `Paid (${paidFollowUpCount})`],
                      ] as const).map(([status, label]) => (
                        <button key={status} type="button" aria-pressed={followUpStatusFilter === status} onClick={() => setFollowUpStatusFilter(status)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${followUpStatusFilter === status ? "border-amber-500 bg-amber-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50"}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">Total Paid: {money(totalPaidAmount)}</span>
                      <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">Total Pending: {money(totalPendingAmount)}</span>
                    </div>
                  </div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Search payment follow-ups
                    <input type="search" value={followUpSearch} onChange={(event) => setFollowUpSearch(event.target.value)} placeholder="Client, contact, invoice, or payment reference" className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                  </label>
                </section>

                <div className="space-y-3 xl:hidden">
                  {followUpLoading ? <p className="rounded-xl border border-slate-200 py-8 text-center text-sm text-slate-500">Loading payment follow-ups...</p>
                    : visibleFollowUps.length ? visibleFollowUps.map((entry, index) => (
                      <article key={entry.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Sr. No. {index + 1} · Invoice {entry.invoiceNumber}</p><h3 className="mt-1 font-bold text-slate-900">{entry.clientName}</h3></div>
                          <select aria-label={`Payment status for ${entry.invoiceNumber}`} value={entry.status} disabled={savingFollowUpId === entry.id} onChange={(event) => changeFollowUpStatus(entry, event.target.value as PaymentFollowUp["status"])} className={`rounded-full border px-3 py-1.5 text-xs font-semibold outline-none disabled:opacity-60 ${entry.status === "Paid" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                            <option value="Paid">Paid</option><option value="Unpaid">Pending / Unpaid</option>
                          </select>
                        </div>
                        {entry.status === "Paid" && (entry.paidDate || entry.paymentMode || entry.paymentReference) && (
                          <div className="mt-3 rounded-lg bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
                            <p className="font-semibold">{formatPaymentDate(entry.paidDate)}{entry.paymentMode ? ` · ${entry.paymentMode}` : ""}</p>
                            {entry.paymentReference && <p className="mt-0.5 break-words text-emerald-800">{entry.paymentReference}</p>}
                          </div>
                        )}
                        <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                          <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Client Contact Number</p>{entry.contactNumber ? <a href={`tel:${entry.contactNumber.replace(/[^\d+]/g, "")}`} className="break-all font-medium text-amber-700">{entry.contactNumber}</a> : <p className="text-slate-400">Not provided</p>}</div>
                          <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Total Amount</p><p className="font-semibold">{money(entry.totalAmount)}</p></div>
                          <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Due Date</p><p>{new Date(`${entry.dueDate}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</p></div>
                        </div>
                        <div className="mt-4 border-t border-slate-100 pt-3">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Remarks History</p>
                          <ol className="mt-2 space-y-2">
                            {entry.remarksHistory.length ? entry.remarksHistory.map((remark, remarkIndex) => (
                              <li key={`${entry.id}-${remark.createdAt}-${remarkIndex}`} className="border-l-2 border-amber-200 pl-3">
                                <time dateTime={remark.createdAt} className="block text-[11px] font-medium text-slate-400">{new Date(remark.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "medium" })}</time>
                                <p className="mt-0.5 whitespace-pre-wrap break-words text-xs leading-5 text-slate-700">{remark.text}</p>
                              </li>
                            )) : <li className="text-xs text-slate-400">No remarks yet</li>}
                          </ol>
                          <label className="mt-3 block text-xs font-semibold text-slate-600">Add Remark
                            <textarea aria-label={`New remark for ${entry.invoiceNumber}`} rows={2} maxLength={2000} value={newRemarkDrafts[entry.id] ?? ""} disabled={savingFollowUpId === entry.id} onChange={(event) => setNewRemarkDrafts((current) => ({ ...current, [entry.id]: event.target.value }))} placeholder="Add a dated follow-up note" className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100 disabled:opacity-60" />
                          </label>
                          <button type="button" disabled={savingFollowUpId === entry.id || !(newRemarkDrafts[entry.id] ?? "").trim()} onClick={() => void addFollowUpRemark(entry.id)} className="mt-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-amber-300 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50">
                            {savingFollowUpId === entry.id ? "Saving..." : "Add to History"}
                          </button>
                        </div>
                        <div className="mt-3 flex justify-end gap-2 border-t border-slate-100 pt-3">
                          <button type="button" onClick={() => startEditFollowUp(entry)} className="rounded-lg border border-blue-200 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50">Edit</button>
                          <button type="button" disabled={savingFollowUpId === entry.id} onClick={() => void deleteFollowUp(entry)} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">Delete</button>
                        </div>
                      </article>
                    )) : <p className="rounded-xl border border-slate-200 py-8 text-center text-sm text-slate-500">{followUps.length ? "No payment follow-ups match these filters." : "No payment follow-ups yet. Add one using the form above."}</p>}
                </div>

                <div className="hidden overflow-hidden rounded-xl border border-slate-200 xl:block">
                  <table className="w-full table-fixed text-left text-xs 2xl:text-sm">
                    <colgroup>
                      <col style={{ width: "4%" }} /><col style={{ width: "10%" }} /><col style={{ width: "9%" }} />
                      <col style={{ width: "8%" }} /><col style={{ width: "8%" }} /><col style={{ width: "8%" }} />
                      <col style={{ width: "13%" }} /><col style={{ width: "18%" }} /><col style={{ width: "13%" }} /><col style={{ width: "9%" }} />
                    </colgroup>
                    <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 2xl:text-xs">
                      <tr>{["Sr. No.", "Client Name", "Client Contact", "Invoice", "Total Amount", "Due Date", "Payment Status", "Remarks History", "Add Remark", "Actions"].map((label) => <th key={label} scope="col" className="break-words px-2 py-3 font-semibold">{label}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {followUpLoading ? <tr><td colSpan={10} className="px-4 py-8 text-center text-slate-500">Loading payment follow-ups...</td></tr>
                        : visibleFollowUps.length ? visibleFollowUps.map((entry, index) => (
                          <tr key={entry.id} className="align-top">
                            <td className="px-2 py-3 text-center font-bold text-slate-500">{index + 1}</td>
                            <td className="break-words px-2 py-3 font-medium text-slate-800">{entry.clientName}</td>
                            <td className="break-all px-2 py-3">{entry.contactNumber ? <a href={`tel:${entry.contactNumber.replace(/[^\d+]/g, "")}`} className="font-medium text-amber-700 hover:text-amber-800">{entry.contactNumber}</a> : <span className="text-slate-400">Not provided</span>}</td>
                            <td className="break-words px-2 py-3 text-slate-600">{entry.invoiceNumber}</td>
                            <td className="break-words px-2 py-3 font-medium text-slate-800">{money(entry.totalAmount)}</td>
                            <td className="break-words px-2 py-3 text-slate-600">{new Date(`${entry.dueDate}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</td>
                            <td className="px-2 py-3">
                              <select aria-label={`Payment status for ${entry.invoiceNumber}`} value={entry.status} disabled={savingFollowUpId === entry.id} onChange={(event) => changeFollowUpStatus(entry, event.target.value as PaymentFollowUp["status"])} className={`max-w-full rounded-full border px-2 py-1.5 text-[10px] font-semibold outline-none disabled:opacity-60 2xl:text-xs ${entry.status === "Paid" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}><option value="Paid">Paid</option><option value="Unpaid">Unpaid</option></select>
                              {entry.status === "Paid" && (entry.paidDate || entry.paymentMode || entry.paymentReference) && <div className="mt-1.5 break-words text-[10px] leading-4 text-emerald-800 2xl:text-[11px]"><p className="font-semibold">{formatPaymentDate(entry.paidDate)}{entry.paymentMode ? ` · ${entry.paymentMode}` : ""}</p>{entry.paymentReference && <p>{entry.paymentReference}</p>}</div>}
                            </td>
                            <td className="break-words px-2 py-3"><ol className="max-h-40 space-y-2 overflow-y-auto">{entry.remarksHistory.length ? entry.remarksHistory.map((remark, remarkIndex) => <li key={`${entry.id}-${remark.createdAt}-${remarkIndex}`} className="border-l-2 border-amber-200 pl-2"><time dateTime={remark.createdAt} className="block text-[10px] font-medium text-slate-400">{new Date(remark.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</time><p className="mt-0.5 whitespace-pre-wrap break-words text-[11px] leading-4 text-slate-700">{remark.text}</p></li>) : <li className="text-[11px] text-slate-400">No remarks yet</li>}</ol></td>
                            <td className="px-2 py-3"><div className="flex flex-col gap-2"><textarea aria-label={`New remark for ${entry.invoiceNumber}`} rows={2} maxLength={2000} value={newRemarkDrafts[entry.id] ?? ""} disabled={savingFollowUpId === entry.id} onChange={(event) => setNewRemarkDrafts((current) => ({ ...current, [entry.id]: event.target.value }))} placeholder="Add a dated note" className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-800 outline-none focus:border-amber-400 disabled:opacity-60" /><button type="button" disabled={savingFollowUpId === entry.id || !(newRemarkDrafts[entry.id] ?? "").trim()} onClick={() => void addFollowUpRemark(entry.id)} className="self-start rounded-lg border border-slate-200 px-2 py-1.5 text-[10px] font-semibold text-slate-700 hover:border-amber-300 hover:bg-amber-50 disabled:opacity-50">Add to History</button></div></td>
                            <td className="px-2 py-3"><div className="flex flex-col gap-2"><button type="button" onClick={() => startEditFollowUp(entry)} className="rounded-lg border border-blue-200 px-2 py-1.5 text-[10px] font-bold text-blue-700 hover:bg-blue-50 2xl:text-xs">Edit</button><button type="button" disabled={savingFollowUpId === entry.id} onClick={() => void deleteFollowUp(entry)} className="rounded-lg border border-rose-200 px-2 py-1.5 text-[10px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50 2xl:text-xs">Delete</button></div></td>
                          </tr>
                        )) : <tr><td colSpan={10} className="px-4 py-8 text-center text-slate-500">{followUps.length ? "No payment follow-ups match these filters." : "No payment follow-ups yet. Add one using the form above."}</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
              {paymentPrompt && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4" onClick={(event) => { if (event.target === event.currentTarget) setPaymentPrompt(null); }}>
                  <form role="dialog" aria-modal="true" aria-labelledby="payment-confirmation-title" onSubmit={(event) => { event.preventDefault(); void savePaymentPrompt(); }} className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
                    <h3 id="payment-confirmation-title" className="text-lg font-bold text-slate-900">Record payment received</h3>
                    <p className="mt-1 text-sm text-slate-500">Enter the payment details before marking this follow-up as paid.</p>
                    {followUpError && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{followUpError}</p>}
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <label className="text-xs font-semibold text-slate-600">
                        Paid Date
                        <input required type="date" value={paymentPrompt.paidDate} onChange={(event) => setPaymentPrompt((current) => current ? { ...current, paidDate: event.target.value } : current)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                      </label>
                      <label className="text-xs font-semibold text-slate-600">
                        Payment Mode
                        <select required value={paymentPrompt.paymentMode} onChange={(event) => setPaymentPrompt((current) => current ? { ...current, paymentMode: event.target.value } : current)} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100">
                          <option value="">Select mode</option>
                          {paymentModes.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
                        </select>
                      </label>
                      <label className="text-xs font-semibold text-slate-600 sm:col-span-2">
                        Bank / Reference Detail
                        <input maxLength={500} value={paymentPrompt.paymentReference} onChange={(event) => setPaymentPrompt((current) => current ? { ...current, paymentReference: event.target.value } : current)} placeholder="e.g., HDFC Bank NEFT / UTR No. / Cash received by..." className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100" />
                      </label>
                    </div>
                    <div className="mt-5 flex justify-end gap-2">
                      <button type="button" onClick={() => setPaymentPrompt(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
                      <button type="submit" disabled={savingFollowUpId === paymentPrompt.id || !paymentPrompt.paidDate || !paymentPrompt.paymentMode} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60">{savingFollowUpId === paymentPrompt.id ? "Saving..." : "Save payment"}</button>
                    </div>
                  </form>
                </div>
              )}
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
