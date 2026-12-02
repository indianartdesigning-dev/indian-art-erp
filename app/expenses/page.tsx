"use client";



import { type ChangeEvent, type FormEvent, useEffect, useMemo, useState } from "react";

import type { CompanyProfile } from "@/lib/company-types";

import type { Expense, PaymentMode } from "@/lib/accounting-types";
import { financialYearForDate } from "@/lib/accounting-math";



const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";

const categories = ["Office Expense", "Rent", "Electricity", "Internet", "Salary", "Transport", "Advertising", "Printing", "Software", "Maintenance", "Travel", "Miscellaneous"];

const modes: PaymentMode[] = ["Cash", "Bank Transfer", "UPI", "Cheque", "Card", "Other"];

type ExpenseForm = { companyId: string; expenseDate: string; dueDate: string; category: string; customCategory: string; description: string; vendor: string; taxableAmount: string; gstRate: string; taxMode: "local" | "interstate"; inputGstEligible: boolean; paymentMode: PaymentMode; referenceNumber: string; notes: string; attachmentName: string; attachmentData: string };

const blankForm = (): ExpenseForm => ({ companyId: "", expenseDate: getToday(), dueDate: "", category: "Office Expense", customCategory: "", description: "", vendor: "", taxableAmount: "", gstRate: "0", taxMode: "local", inputGstEligible: false, paymentMode: "Bank Transfer", referenceNumber: "", notes: "", attachmentName: "", attachmentData: "" });

const money = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const getToday = () => new Date().toISOString().slice(0, 10);



export default function ExpensesPage() {

   const [companies, setCompanies] = useState<CompanyProfile[]>([]);

   const [expenses, setExpenses] = useState<Expense[]>([]);

   const [companyId, setCompanyId] = useState("");

   const [financialYear, setFinancialYear] = useState(financialYearForDate(new Date()));

   const [search, setSearch] = useState("");

   const [form, setForm] = useState<ExpenseForm>(blankForm());

   const [editingId, setEditingId] = useState<number | null>(null);

   const [showForm, setShowForm] = useState(false);

   const [loading, setLoading] = useState(true);

   const [saving, setSaving] = useState(false);

   const [error, setError] = useState("");



   const loadExpenses = async (selectedId: string, selectedFinancialYear = financialYear) => {

      const params = new URLSearchParams();

      if (selectedId) params.set("companyId", selectedId);

      if (selectedFinancialYear) params.set("financialYear", selectedFinancialYear);

      const response = await fetch(`/api/expenses?${params.toString()}`, { cache: "no-store" });

      const data = await response.json();

      if (!response.ok) throw new Error(data.error || "Expenses could not be loaded.");

      setExpenses(Array.isArray(data) ? data : []);

   };



   useEffect(() => {

      let active = true;
      const defaultYear = financialYearForDate(new Date());

      fetch("/api/companies", { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error); return data as CompanyProfile[]; }).then(async (data) => {

         if (!active) return;

         setCompanies(data);

         const selected = data.find((company) => company.active) ?? data[0];

         if (selected) {

            const id = String(selected.id);
            setCompanyId(id);
            setFinancialYear(defaultYear);
            setForm((current) => ({ ...current, companyId: id }));

            const response = await fetch(`/api/expenses?companyId=${id}&financialYear=${defaultYear}`, { cache: "no-store" });

            const records = await response.json();

            if (!response.ok) throw new Error(records.error || "Expenses could not be loaded.");

            if (active) setExpenses(Array.isArray(records) ? records : []);

         }

      }).catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : "Expense data could not be loaded."); }).finally(() => { if (active) setLoading(false); });

      return () => { active = false; };

   }, []);



   const financialYearOptions = useMemo(() => {
      const years = new Set<string>([financialYearForDate(new Date())]);

      expenses.forEach((expense) => {
         if (expense.financialYear) years.add(expense.financialYear);
      });

      return Array.from(years).sort((left, right) => right.localeCompare(left));
   }, [expenses]);

   const filtered = useMemo(() => { const query = search.trim().toLowerCase(); return expenses.filter((expense) => !query || `${expense.category} ${expense.description} ${expense.vendor} ${expense.referenceNumber}`.toLowerCase().includes(query)); }, [expenses, search]);

   const total = expenses.filter((expense) => expense.status !== "Cancelled").reduce((sum, expense) => sum + expense.amount, 0);

   const gstTotal = expenses.filter((expense) => expense.status !== "Cancelled").reduce((sum, expense) => sum + expense.gstAmount, 0);



   const openAdd = () => {
    setEditingId(null);
    setForm({
      ...blankForm(),
      companyId,
      expenseDate: getToday(),
    });
    setShowForm(true);
    setError("");
  };

   const openEdit = (expense: Expense) => { setEditingId(expense.id); setForm({ companyId: String(expense.companyId), expenseDate: expense.expenseDate, dueDate: expense.dueDate ?? "", category: categories.includes(expense.category) ? expense.category : "Miscellaneous", customCategory: categories.includes(expense.category) ? "" : expense.category, description: expense.description, vendor: expense.vendor, taxableAmount: String(expense.taxableAmount), gstRate: String(expense.gstRate), taxMode: expense.taxMode ?? "local", inputGstEligible: expense.inputGstEligible === true, paymentMode: expense.paymentMode, referenceNumber: expense.referenceNumber, notes: expense.notes, attachmentName: expense.attachmentName, attachmentData: expense.attachmentData }); setShowForm(true); };

   const uploadReceipt = (event: ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 4_000_000) { setError("Receipt must be smaller than 4 MB."); return; } const reader = new FileReader(); reader.onload = () => { if (typeof reader.result === "string") setForm((current) => ({ ...current, attachmentName: file.name, attachmentData: reader.result as string })); }; reader.onerror = () => setError("Receipt could not be read."); reader.readAsDataURL(file); };

   const saveExpense = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); try { setSaving(true); setError(""); const targetCompanyId = form.companyId || companyId; const response = await fetch("/api/expenses", { method: editingId === null ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, id: editingId, companyId: Number(targetCompanyId), category: form.category === "Miscellaneous" && form.customCategory.trim() ? form.customCategory.trim() : form.category, taxableAmount: Number(form.taxableAmount), gstRate: Number(form.gstRate) }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Expense could not be saved."); setShowForm(false); await loadExpenses(targetCompanyId, financialYear); } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Expense could not be saved."); } finally { setSaving(false); } };

   const cancelExpense = async (expense: Expense) => { if (!window.confirm(`Cancel expense ${expense.description || expense.category}? The record will be preserved.`)) return; const response = await fetch("/api/expenses", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...expense, status: "Cancelled" }) }); const data = await response.json(); if (!response.ok) { setError(data.error || "Expense could not be cancelled."); return; } await loadExpenses(companyId, financialYear); };

   const deleteExpense = async (expense: Expense) => { if (!window.confirm(`Permanently delete expense ${expense.description || expense.category}?`)) return; const response = await fetch("/api/expenses", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: expense.id }) }); const data = await response.json(); if (!response.ok) { setError(data.error || "Expense could not be deleted."); return; } await loadExpenses(companyId, financialYear); };



   return <main className="min-h-screen bg-slate-100 text-slate-900"><header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5 md:px-8"><div><h1 className="text-2xl font-bold">Expenses</h1><p className="mt-1 text-sm text-slate-500">Record and review company operating expenses</p></div><button type="button" onClick={openAdd} className="rounded-lg bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950">+ Add Expense</button></header>

      <section className="space-y-5 p-5 md:p-8">{error && !showForm && <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

         <div className="grid gap-3 sm:grid-cols-4"><div className="rounded-lg border border-slate-200 bg-white p-4"><p className="text-xs font-semibold uppercase text-slate-500">Total Expenses</p><p className="mt-1 text-xl font-bold">{loading ? "..." : money(total)}</p></div><div className="rounded-lg border border-slate-200 bg-white p-4"><p className="text-xs font-semibold uppercase text-slate-500">GST on Expenses</p><p className="mt-1 text-xl font-bold">{loading ? "..." : money(gstTotal)}</p></div><label className="rounded-lg border border-slate-200 bg-white p-4"><span className="mb-1 block text-xs font-semibold uppercase text-slate-500">Company</span><select value={companyId} onChange={(event) => { const value = event.target.value; setCompanyId(value); setForm((current) => ({ ...current, companyId: value })); void loadExpenses(value, financialYear).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Expenses could not be loaded.")); }} className="w-full bg-transparent text-sm font-semibold outline-none">{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label><label className="rounded-lg border border-slate-200 bg-white p-4"><span className="mb-1 block text-xs font-semibold uppercase text-slate-500">Financial Year</span><select value={financialYear} onChange={(event) => { const value = event.target.value; setFinancialYear(value); if (companyId) { void loadExpenses(companyId, value).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Expenses could not be loaded.")); } }} className="w-full bg-transparent text-sm font-semibold outline-none"><option value="">All Years</option>{financialYearOptions.map((year) => <option key={year} value={year}>{year}</option>)}</select></label></div>

         <div className="flex justify-end"><input aria-label="Search expenses" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search expenses" className="w-full max-w-sm rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm" /></div>

         <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm"><table className="w-full min-w-[1450px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-4 py-3">Expense No.</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Description / Payee</th><th className="px-4 py-3">Due</th><th className="px-4 py-3">Mode</th><th className="px-4 py-3 text-right">Taxable</th><th className="px-4 py-3 text-right">GST</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3 text-right">Paid</th><th className="px-4 py-3 text-right">Outstanding</th><th className="px-4 py-3">Payment Status</th><th className="px-4 py-3">Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan={13} className="p-10 text-center text-sm text-slate-500">Loading expenses...</td></tr> : filtered.length ? filtered.map((expense) => <tr key={expense.id} className={`border-t border-slate-100 ${expense.status === "Cancelled" ? "text-slate-400" : ""}`}><td className="px-4 py-3 font-mono text-xs">{expense.expenseNumber || `Expense ${expense.id}`}</td><td className="px-4 py-3 text-sm">{expense.expenseDate}</td><td className="px-4 py-3 text-sm font-medium">{expense.category}</td><td className="px-4 py-3 text-sm">{expense.description || expense.vendor || "-"}</td><td className="px-4 py-3 text-sm">{expense.dueDate || "-"}</td><td className="px-4 py-3 text-sm">{expense.paymentMode}</td><td className="px-4 py-3 text-right">{money(expense.taxableAmount)}</td><td className="px-4 py-3 text-right">{money(expense.gstAmount)}</td><td className="px-4 py-3 text-right font-semibold">{money(expense.amount)}</td><td className="px-4 py-3 text-right">{money(expense.paidAmount ?? 0)}</td><td className="px-4 py-3 text-right">{money(expense.outstanding ?? Math.max(0, expense.amount - (expense.paidAmount ?? 0)))}</td><td className="px-4 py-3 text-sm">{expense.status === "Cancelled" ? "Cancelled" : expense.paymentStatus || "Unpaid"}</td><td className="px-4 py-3 whitespace-nowrap">{expense.status !== "Cancelled" && <><a href="/payments" className="mr-2 rounded border border-emerald-200 px-2 py-1 text-xs text-emerald-800">Settle</a><button type="button" onClick={() => openEdit(expense)} className="mr-2 rounded border px-2 py-1 text-xs">Edit</button><button type="button" onClick={() => void cancelExpense(expense)} className="mr-2 rounded border border-amber-200 px-2 py-1 text-xs text-amber-700">Cancel</button></>}<button type="button" onClick={() => void deleteExpense(expense)} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700">Delete</button></td></tr>) : <tr><td colSpan={13} className="p-10 text-center text-sm text-slate-500">No expenses for this company.</td></tr>}</tbody></table></div>

      </section>

      {showForm && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"><form onSubmit={saveExpense} className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"><header className="border-b p-5"><h2 className="font-bold">{editingId === null ? "Add Expense" : `Edit ${expenses.find((expense) => expense.id === editingId)?.expenseNumber || "Expense"}`}</h2></header><div className="grid grid-cols-1 gap-3 overflow-y-auto p-5 sm:grid-cols-2"><label><span className="mb-1 block text-xs font-semibold">Company *</span><select disabled={editingId !== null} required value={form.companyId} onChange={(event) => setForm((current) => ({ ...current, companyId: event.target.value }))} className={inputClass}>{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label><label><span className="mb-1 block text-xs font-semibold">Expense Date *</span><input required type="date" value={form.expenseDate} onChange={(event) => setForm((current) => ({ ...current, expenseDate: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Due Date</span><input type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Category *</span><select value={form.category} onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))} className={inputClass}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>{form.category === "Miscellaneous" && <label><span className="mb-1 block text-xs font-semibold">Custom Category</span><input value={form.customCategory} onChange={(event) => setForm((current) => ({ ...current, customCategory: event.target.value }))} className={inputClass} /></label>}<label><span className="mb-1 block text-xs font-semibold">Description</span><input value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Vendor / Payee</span><input value={form.vendor} onChange={(event) => setForm((current) => ({ ...current, vendor: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Amount (taxable) *</span><input required type="number" min="0.01" step="0.01" value={form.taxableAmount} onChange={(event) => setForm((current) => ({ ...current, taxableAmount: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Tax Treatment</span><select value={form.taxMode} onChange={(event) => setForm((current) => ({ ...current, taxMode: event.target.value as "local" | "interstate" }))} className={inputClass}><option value="local">Local · CGST + SGST</option><option value="interstate">Interstate · IGST</option></select></label><label><span className="mb-1 block text-xs font-semibold">GST Rate %</span><input type="number" min="0" max="100" step="0.01" value={form.gstRate} onChange={(event) => setForm((current) => ({ ...current, gstRate: event.target.value }))} className={inputClass} /></label><label className="flex items-center gap-2 self-end rounded-md border border-slate-200 px-3 py-3 text-sm"><input type="checkbox" checked={form.inputGstEligible} onChange={(event) => setForm((current) => ({ ...current, inputGstEligible: event.target.checked }))} className="h-4 w-4" />Input GST eligible</label><label><span className="mb-1 block text-xs font-semibold">Payment Mode</span><select value={form.paymentMode} onChange={(event) => setForm((current) => ({ ...current, paymentMode: event.target.value as PaymentMode }))} className={inputClass}>{modes.map((mode) => <option key={mode}>{mode}</option>)}</select></label><label><span className="mb-1 block text-xs font-semibold">Reference Number</span><input value={form.referenceNumber} onChange={(event) => setForm((current) => ({ ...current, referenceNumber: event.target.value }))} className={inputClass} /></label><label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold">Notes</span><textarea rows={3} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} className={inputClass} /></label><label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold">Receipt Attachment (max 4 MB)</span><input type="file" onChange={uploadReceipt} className="text-sm" />{form.attachmentName && <span className="ml-2 text-xs text-slate-500">{form.attachmentName}</span>}</label></div><footer className="flex justify-end gap-3 border-t p-4"><button type="button" onClick={() => setShowForm(false)} className="rounded border px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded bg-slate-950 px-4 py-2 text-sm font-semibold text-white">{saving ? "Saving..." : "Save Expense"}</button></footer></form></div>}

   </main>;

}
