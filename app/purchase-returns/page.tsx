"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import type { CompanyProfile } from "@/lib/company-types";
import type { Purchase, PurchaseReturn } from "@/lib/accounting-types";
import { downloadPurchaseReturnPdf, printPurchaseReturnPdf } from "@/lib/purchase-record-pdf";

const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500";
const money = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const getToday = () => new Date().toISOString().slice(0, 10);

export default function PurchaseReturnsPage() {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [returns, setReturns] = useState<PurchaseReturn[]>([]);
  const [purchaseId, setPurchaseId] = useState("");
  const [editingReturnId, setEditingReturnId] = useState<number | null>(null);
  const [returnIdempotencyKey, setReturnIdempotencyKey] = useState("");
  const [returnDate, setReturnDate] = useState(getToday);
  const [reason, setReason] = useState("");
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadCompany = async (id: string) => {
    const [purchaseResponse, returnResponse] = await Promise.all([fetch(`/api/purchases?companyId=${id}`, { cache: "no-store" }), fetch(`/api/purchase-returns?companyId=${id}`, { cache: "no-store" })]);
    const [purchaseData, returnData] = await Promise.all([purchaseResponse.json(), returnResponse.json()]);
    if (!purchaseResponse.ok || !returnResponse.ok) throw new Error(purchaseData.error || returnData.error || "Purchase returns could not be loaded.");
    setPurchases(purchaseData); setReturns(returnData);
  };

  useEffect(() => {
    let active = true;
    fetch("/api/companies", { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error); return data as CompanyProfile[]; }).then(async (data) => {
      if (!active) return;
      setCompanies(data);
      const company = data.find((entry) => entry.active);
      if (company) { const id = String(company.id); setCompanyId(id); await loadCompany(id); }
    }).catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : "Purchase returns could not be loaded."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const selectedPurchase = purchases.find((purchase) => String(purchase.id) === purchaseId);
  const returnedQty = useMemo(() => {
    const totals = new Map<number, number>();
    for (const record of returns.filter((entry) => entry.purchaseId === Number(purchaseId) && entry.status !== "Cancelled" && entry.id !== editingReturnId)) for (const item of record.items) {
      const key = item.purchaseItemId ?? item.productId ?? 0;
      totals.set(key, (totals.get(key) ?? 0) + item.quantity);
    }
    return totals;
  }, [returns, purchaseId, editingReturnId]);

  const saveReturn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedPurchase) return;
    const items = selectedPurchase.items.map((item) => ({ purchaseItemId: item.id, productId: item.productId, quantity: Number(quantities[item.id] || 0) })).filter((item) => item.quantity > 0);
    if (!items.length) { setError("Enter a return quantity for at least one purchase item."); return; }
    try {
      setSaving(true); setError("");
      const requestKey = editingReturnId === null ? returnIdempotencyKey || crypto.randomUUID() : undefined;
      if (requestKey) setReturnIdempotencyKey(requestKey);
      const response = await fetch("/api/purchase-returns", { method: editingReturnId === null ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: editingReturnId, idempotencyKey: requestKey, companyId: Number(companyId), purchaseId: selectedPurchase.id, returnDate, reason, items }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Purchase return could not be saved.");
      setPurchaseId(""); setReason(""); setQuantities({}); setEditingReturnId(null); setReturnIdempotencyKey(""); await loadCompany(companyId);
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Purchase return could not be saved."); }
    finally { setSaving(false); }
  };

  const editReturn = (record: PurchaseReturn) => {
    const purchase = purchases.find((entry) => entry.id === record.purchaseId);
    if (!purchase) { setError("Original purchase bill could not be loaded."); return; }
    setEditingReturnId(record.id);
    setReturnIdempotencyKey("");
    setPurchaseId(String(record.purchaseId));
    setReturnDate(record.returnDate);
    setReason(record.reason);
    setQuantities(Object.fromEntries(record.items.map((item) => [item.purchaseItemId ?? purchase.items.find((line) => line.productId === item.productId)?.id ?? 0, item.quantity])));
    setError("");
  };

  const cancelReturn = async (record: PurchaseReturn) => {
    if (!window.confirm(`Cancel return ${record.returnNumber}? The record will be preserved and supplier payable restored.`)) return;
    const response = await fetch("/api/purchase-returns", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: record.id }) });
    const data = await response.json();
    if (!response.ok) { setError(data.error || "Return could not be cancelled."); return; }
    await loadCompany(companyId);
  };

  return <main className="min-h-screen bg-slate-100 text-slate-900"><header className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-5"><div><h1 className="text-2xl font-bold">Purchase Returns</h1><p className="mt-1 text-sm text-slate-500">Record supplier returns and adjust payables</p></div><a href="/purchases" className="text-sm font-semibold text-amber-700">Back to Purchases</a></header>
    <section className="space-y-5 p-5 md:p-8">{error && <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      <form onSubmit={saveReturn} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold">{editingReturnId === null ? "New Purchase Return" : "Edit Purchase Return"}</h2><div className="grid gap-3 sm:grid-cols-3"><label><span className="mb-1 block text-xs font-semibold">Company</span><select disabled={editingReturnId !== null} value={companyId} onChange={(event) => { const id = event.target.value; setCompanyId(id); setPurchaseId(""); void loadCompany(id).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Could not load purchases.")); }} className={inputClass}>{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label><label><span className="mb-1 block text-xs font-semibold">Original Purchase Bill</span><select required disabled={editingReturnId !== null} value={purchaseId} onChange={(event) => { setPurchaseId(event.target.value); setQuantities({}); }} className={inputClass}><option value="">Choose a bill</option>{purchases.map((purchase) => <option key={purchase.id} value={purchase.id}>{purchase.purchaseNumber} · {purchase.supplierSnapshot.name}</option>)}</select></label><label><span className="mb-1 block text-xs font-semibold">Return Date</span><input required type="date" value={returnDate} onChange={(event) => setReturnDate(event.target.value)} className={inputClass} /></label></div>
        {selectedPurchase && <div className="overflow-x-auto rounded border border-slate-200"><table className="w-full min-w-[650px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-3 py-2">Item</th><th className="px-3 py-2">Purchased</th><th className="px-3 py-2">Previously Returned</th><th className="px-3 py-2">Return Quantity</th></tr></thead><tbody>{selectedPurchase.items.map((item) => <tr key={item.id} className="border-t"><td className="px-3 py-2 text-sm">{item.productName}</td><td className="px-3 py-2 text-sm">{item.quantity}</td><td className="px-3 py-2 text-sm">{returnedQty.get(item.id) ?? returnedQty.get(item.productId ?? 0) ?? 0}</td><td className="px-3 py-2"><input type="number" min="0" max={Math.max(0, item.quantity - (returnedQty.get(item.id) ?? returnedQty.get(item.productId ?? 0) ?? 0))} step="0.01" value={quantities[item.id] ?? 0} onChange={(event) => setQuantities((current) => ({ ...current, [item.id]: Number(event.target.value) || 0 }))} className={inputClass} /></td></tr>)}</tbody></table></div>}
        <label className="block"><span className="mb-1 block text-xs font-semibold">Return Reason</span><textarea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} className={inputClass} /></label><div className="flex gap-2"><button type="submit" disabled={saving || !selectedPurchase} className="rounded bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{saving ? "Saving..." : editingReturnId === null ? "Save Return" : "Update Return"}</button>{editingReturnId !== null && <button type="button" onClick={() => { setEditingReturnId(null); setPurchaseId(""); setReason(""); setQuantities({}); }} className="rounded border px-4 py-2 text-sm">Stop Editing</button>}</div>
      </form>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm"><table className="w-full min-w-[850px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-4 py-3">Return No.</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Purchase Bill</th><th className="px-4 py-3">Supplier</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">Loading returns...</td></tr> : returns.length ? returns.map((record) => {
        const purchase = purchases.find((entry) => entry.id === record.purchaseId);
        const pdfData = { record, purchase };
        return <tr key={record.id} className="border-t"><td className="px-4 py-3 font-medium">{record.returnNumber}</td><td className="px-4 py-3 text-sm">{record.returnDate}</td><td className="px-4 py-3 text-sm">{record.purchaseNumber}</td><td className="px-4 py-3 text-sm">{record.supplierName}</td><td className="px-4 py-3 text-right">{money(record.total)}</td><td className="px-4 py-3 text-sm">{record.status === "Cancelled" ? "Cancelled" : "Recorded"}</td><td className="px-4 py-3 whitespace-nowrap"><button type="button" onClick={() => downloadPurchaseReturnPdf(pdfData)} className="mr-2 rounded border px-2 py-1 text-xs">PDF</button><button type="button" onClick={() => printPurchaseReturnPdf(pdfData)} className="mr-2 rounded border px-2 py-1 text-xs">Print</button>{record.status !== "Cancelled" && <><button type="button" onClick={() => editReturn(record)} className="mr-2 rounded border px-2 py-1 text-xs">Edit</button><button type="button" onClick={() => void cancelReturn(record)} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700">Cancel</button></>}</td></tr>;
      }) : <tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">No returns for this company.</td></tr>}</tbody></table></div>
    </section>
  </main>;
}
