"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { CompanyProfile } from "@/lib/company-types";
import type { Expense, Payment, Purchase } from "@/lib/accounting-types";
import { downloadPaymentPdf, paymentDocumentNumber, printPaymentPdf } from "@/lib/purchase-record-pdf";

type InvoiceParty = { name: string; companyName?: string; contactPerson?: string; mobile?: string; email?: string; address?: string; city?: string; state?: string; pincode?: string; gstin?: string };
type InvoiceOption = { id: number; invoiceNumber: string; companyId: number; billTo: InvoiceParty; balanceDue: number; status: string };
type InvoiceType = "invoice" | "purchase" | "expense";
const modes = ["Cash", "Bank Transfer", "UPI", "Cheque", "Card", "Other"] as const;
const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500";
const money = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
type ExpenseOption = Pick<Expense, "id" | "companyId" | "amount" | "vendor" | "category" | "expenseNumber" | "paidAmount" | "outstanding" | "paymentStatus" | "status">;

export default function PaymentsPage() {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [payments, setPayments] = useState<Payment[]>([]);
  const [invoices, setInvoices] = useState<InvoiceOption[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [expenses, setExpenses] = useState<ExpenseOption[]>([]);
  const [documentType, setDocumentType] = useState<InvoiceType>("invoice");
  const [documentId, setDocumentId] = useState("");
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState<(typeof modes)[number]>("Bank Transfer");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [editingPaymentId, setEditingPaymentId] = useState<number | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const isReceipt = documentType === "invoice";
  const documents: Array<InvoiceOption | Purchase | ExpenseOption> = documentType === "invoice" ? invoices : documentType === "purchase" ? purchases : expenses;
  const documentName = (document: InvoiceOption | Purchase | ExpenseOption) => "invoiceNumber" in document ? document.invoiceNumber : "purchaseNumber" in document ? document.purchaseNumber : document.expenseNumber || `Expense ${document.id}`;
  const documentParty = (document: InvoiceOption | Purchase | ExpenseOption) => "billTo" in document ? document.billTo.name : "supplierSnapshot" in document ? document.supplierSnapshot.name : document.vendor || document.category;
  const documentBalance = (document: InvoiceOption | Purchase | ExpenseOption) => "balanceDue" in document ? document.balanceDue : "payable" in document ? document.payable : document.outstanding ?? Math.max(0, document.amount - (document.paidAmount ?? 0));
  const outstanding = documents.filter((document) =>
    documentBalance(document) > 0 && document.status !== "Cancelled");
  const documentOptions = editingPaymentId === null ? outstanding : documents;
  const selectedDocument = documents.find((document) => String(document.id) === documentId);
  const editingPayment = payments.find((payment) => payment.id === editingPaymentId);
  const paymentsByDate = useMemo(() => payments, [payments]);

  const loadCompanyData = async (selectedId: string) => {
    const query = selectedId ? `?companyId=${selectedId}` : "";
    const [paymentResponse, invoiceResponse, purchaseResponse, expenseResponse] = await Promise.all([fetch(`/api/payments${query}`, { cache: "no-store" }), fetch(`/api/invoices${query}`, { cache: "no-store" }), fetch(`/api/purchases${query}`, { cache: "no-store" }), fetch(`/api/expenses${query}`, { cache: "no-store" })]);
    const [paymentData, invoiceData, purchaseData, expenseData] = await Promise.all([paymentResponse.json(), invoiceResponse.json(), purchaseResponse.json(), expenseResponse.json()]);
    if (!paymentResponse.ok || !invoiceResponse.ok || !purchaseResponse.ok || !expenseResponse.ok) throw new Error(paymentData.error || invoiceData.error || purchaseData.error || expenseData.error || "Payments could not be loaded.");
    setPayments(paymentData);
    setInvoices(invoiceData);
    setPurchases(purchaseData);
    setExpenses(expenseData);
  };

  useEffect(() => {
    let active = true;
    fetch("/api/companies", { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error); return data as CompanyProfile[]; }).then(async (data) => {
      if (!active) return;
      setCompanies(data);
      const selected = data.find((company) => company.active);
      if (selected) {
        const id = String(selected.id);
        setCompanyId(id);
        const query = `?companyId=${id}`;
        const [payRes, invoiceRes, purchaseRes, expenseRes] = await Promise.all([fetch(`/api/payments${query}`), fetch(`/api/invoices${query}`), fetch(`/api/purchases${query}`), fetch(`/api/expenses${query}`)]);
        const [payData, invoiceData, purchaseData, expenseData] = await Promise.all([payRes.json(), invoiceRes.json(), purchaseRes.json(), expenseRes.json()]);
        if (active) { setPayments(payData); setInvoices(invoiceData); setPurchases(purchaseData); setExpenses(expenseData); }
      }
    }).catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : "Payment data could not be loaded."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const recordPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!companyId || !documentId) { setError("Choose a company and document."); return; }
    try {
      setSaving(true); setError("");
      const requestKey = idempotencyKey || crypto.randomUUID();
      setIdempotencyKey(requestKey);
      const response = await fetch("/api/payments", { method: editingPaymentId === null ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: editingPaymentId, idempotencyKey: requestKey, companyId: Number(companyId), direction: isReceipt ? "received" : "made", documentType, documentId: Number(documentId), paymentDate, amount: Number(amount), paymentMode, referenceNumber, notes }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Payment could not be recorded.");
      setAmount(""); setReferenceNumber(""); setNotes(""); setDocumentId(""); setEditingPaymentId(null); setIdempotencyKey("");
      await loadCompanyData(companyId);
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Payment could not be recorded."); }
    finally { setSaving(false); }
  };

  const editPayment = (payment: Payment) => {
    setEditingPaymentId(payment.id);
    setDocumentType(payment.documentType);
    setDocumentId(String(payment.documentId));
    setPaymentDate(payment.paymentDate);
    setAmount(String(payment.amount));
    setPaymentMode(payment.paymentMode);
    setReferenceNumber(payment.referenceNumber);
    setNotes(payment.notes);
    setError("");
  };
  const cancelPayment = async (payment: Payment) => {
    if (!window.confirm(`Cancel payment ${payment.documentNumber} for ${money(payment.amount)}? The linked balance will be restored.`)) return;
    const response = await fetch("/api/payments", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: payment.id }) });
    const data = await response.json();
    if (!response.ok) { setError(data.error || "Payment could not be cancelled."); return; }
    await loadCompanyData(companyId);
  };

  return <main className="min-h-screen bg-slate-100 text-slate-900"><header className="border-b border-slate-200 bg-white px-5 py-5 md:px-8"><h1 className="text-2xl font-bold">Payments</h1><p className="mt-1 text-sm text-slate-500">Receive customer payments and record supplier payments by company</p></header>
    <section className="space-y-5 p-5 md:p-8">{error && <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      <div className="grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_1.2fr]">
        <form onSubmit={recordPayment} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold">{editingPaymentId === null ? "Record Payment" : "Edit Payment"}</h2>
          <label className="block"><span className="mb-1 block text-xs font-semibold">Company *</span><select required disabled={editingPaymentId !== null} value={companyId} onChange={(event) => { const value = event.target.value; setCompanyId(value); setDocumentId(""); void loadCompanyData(value).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Payments could not be loaded.")); }} className={inputClass}>{companies.filter((company) => company.active).map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label>
          <div className="grid grid-cols-3 gap-2"><button type="button" disabled={editingPaymentId !== null} onClick={() => { setDocumentType("invoice"); setDocumentId(""); }} className={`rounded-md border px-2 py-2 text-xs font-semibold disabled:opacity-50 ${documentType === "invoice" ? "border-amber-400 bg-amber-50" : "border-slate-300"}`}>Customer Receipt</button><button type="button" disabled={editingPaymentId !== null} onClick={() => { setDocumentType("purchase"); setDocumentId(""); }} className={`rounded-md border px-2 py-2 text-xs font-semibold disabled:opacity-50 ${documentType === "purchase" ? "border-amber-400 bg-amber-50" : "border-slate-300"}`}>Supplier Payment</button><button type="button" disabled={editingPaymentId !== null} onClick={() => { setDocumentType("expense"); setDocumentId(""); }} className={`rounded-md border px-2 py-2 text-xs font-semibold disabled:opacity-50 ${documentType === "expense" ? "border-amber-400 bg-amber-50" : "border-slate-300"}`}>Expense Payment</button></div>
          <label className="block"><span className="mb-1 block text-xs font-semibold">{documentType === "invoice" ? "Invoice" : documentType === "purchase" ? "Purchase Bill" : "Expense"} *</span><select required disabled={editingPaymentId !== null} value={documentId} onChange={(event) => setDocumentId(event.target.value)} className={inputClass}><option value="">Choose document</option>{documentOptions.map((document) => <option key={document.id} value={document.id}>{documentName(document)} · {documentParty(document)} · due {money(documentBalance(document))}</option>)}</select></label>
          {selectedDocument && <p className="rounded bg-slate-50 p-3 text-sm">Outstanding balance: <strong>{money(documentBalance(selectedDocument))}</strong></p>}
          <label className="block"><span className="mb-1 block text-xs font-semibold">Payment Date *</span><input type="date" required value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} className={inputClass} /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold">Amount *</span><input type="number" required min="0.01" max={selectedDocument ? documentBalance(selectedDocument) + (editingPayment?.amount ?? 0) : undefined} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} className={inputClass} /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold">Payment Mode</span><select value={paymentMode} onChange={(event) => setPaymentMode(event.target.value as (typeof modes)[number])} className={inputClass}>{modes.map((mode) => <option key={mode}>{mode}</option>)}</select></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold">Reference Number</span><input value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} className={inputClass} /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold">Notes</span><textarea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} className={inputClass} /></label>
          <button type="submit" disabled={saving} className="w-full rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving..." : editingPaymentId !== null ? "Update Payment" : isReceipt ? "Record Receipt" : "Record Supplier Payment"}</button>{editingPaymentId !== null && <button type="button" onClick={() => { setEditingPaymentId(null); setDocumentId(""); setAmount(""); setReferenceNumber(""); setNotes(""); setIdempotencyKey(""); }} className="w-full rounded border px-4 py-2 text-sm">Stop Editing</button>}
        </form>
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 p-4"><h2 className="font-semibold">Payment Register</h2><p className="mt-1 text-sm text-slate-500">{paymentsByDate.length} transactions, including cancelled history</p></div><div className="overflow-x-auto"><table className="w-full min-w-[1100px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-4 py-3">Date</th><th className="px-4 py-3">Document</th><th className="px-4 py-3">Party</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Mode</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3">Reference</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan={9} className="p-10 text-center text-sm text-slate-500">Loading payments...</td></tr> : paymentsByDate.length ? paymentsByDate.map((payment) => {
          const purchase = payment.documentType === "purchase" ? purchases.find((entry) => entry.id === payment.documentId) : undefined;
          const invoice = payment.documentType === "invoice" ? invoices.find((entry) => entry.id === payment.documentId) : undefined;
          const expense = payment.documentType === "expense" ? expenses.find((entry) => entry.id === payment.documentId) : undefined;
          const pdfData = { payment, party: purchase?.supplierSnapshot ?? invoice?.billTo ?? { name: expense?.vendor || expense?.category || payment.partyName } };
          return <tr key={payment.id} className={`border-t border-slate-100 ${payment.status === "Cancelled" ? "text-slate-400" : ""}`}><td className="px-4 py-3 text-sm">{payment.paymentDate}</td><td className="px-4 py-3 text-sm font-medium">{payment.documentNumber}</td><td className="px-4 py-3 text-sm">{payment.partyName}</td><td className="px-4 py-3 text-sm">{payment.direction === "received" ? "Received" : "Paid"}</td><td className="px-4 py-3 text-sm">{payment.paymentMode}</td><td className="px-4 py-3 text-right font-semibold">{money(payment.amount)}</td><td className="px-4 py-3 text-sm">{payment.referenceNumber || "-"}</td><td className="px-4 py-3 text-sm">{payment.status === "Cancelled" ? "Cancelled" : "Recorded"}</td><td className="px-4 py-3 whitespace-nowrap"><button type="button" onClick={() => downloadPaymentPdf(pdfData)} className="mr-2 rounded border px-2 py-1 text-xs" title={paymentDocumentNumber(payment)}>PDF</button><button type="button" onClick={() => printPaymentPdf(pdfData)} className="mr-2 rounded border px-2 py-1 text-xs" title={paymentDocumentNumber(payment)}>Print</button>{payment.status !== "Cancelled" && <><button type="button" onClick={() => editPayment(payment)} className="mr-2 rounded border px-2 py-1 text-xs">Edit</button><button type="button" onClick={() => void cancelPayment(payment)} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700">Cancel</button></>}</td></tr>;
        }) : <tr><td colSpan={9} className="p-10 text-center text-sm text-slate-500">No payments recorded for this company.</td></tr>}</tbody></table></div></div>
      </div>
    </section>
  </main>;
}
