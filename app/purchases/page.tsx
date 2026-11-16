"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import { snapshotCompany, type CompanyProfile, type CompanySnapshot } from "@/lib/company-types";
import type { AccountingItem, Purchase, Supplier, TaxMode, TransactionStatus } from "@/lib/accounting-types";
import { calculateTax, roundMoney } from "@/lib/accounting-math";
import { productDescriptionPlainText } from "@/lib/product-description-pdf";
import { downloadPurchasePdf, printPurchasePdf } from "@/lib/purchase-pdf";

const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";
type Product = { id: number; name: string; category: string; unit: string; salesRate: number; purchaseRate: number; gst: number; hsn?: string; description?: string; active: boolean };
type PurchaseStatus = TransactionStatus | "Received" | "Unpaid";
type FormState = { companyId: string; companySnapshot: CompanySnapshot | null; supplierId: string; billNumber: string; billDate: string; dueDate: string; items: AccountingItem[]; taxMode: TaxMode; status: PurchaseStatus; notes: string };
const blankItem = (id = 1): AccountingItem => ({ id, productId: null, productName: "", unit: "", quantity: 1, rate: 0, discountPercent: 0, discountAmount: 0, gstRate: 0, grossAmount: 0, taxableAmount: 0, taxAmount: 0, amount: 0 });
const statusOptions: PurchaseStatus[] = ["Draft", "Unpaid", "Partially Paid", "Paid", "Overdue", "Cancelled"];
const money = (value: number) => `${value < 0 ? "-₹" : "₹"}${Math.abs(Number(value || 0)).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const today = () => { const value = new Date(); return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`; };
const emptyForm = (): FormState => ({ companyId: "", companySnapshot: null, supplierId: "", billNumber: "", billDate: "", dueDate: "", items: [blankItem()], taxMode: "local", status: "Draft", notes: "" });

export default function PurchasesPage() {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [selectedPurchase, setSelectedPurchase] = useState<Purchase | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);

  const loadCompanyData = async (selectedId: string) => {
    const query = selectedId ? `?companyId=${selectedId}` : "";
    const [purchaseResponse, supplierResponse] = await Promise.all([fetch(`/api/purchases${query}`, { cache: "no-store" }), fetch(`/api/suppliers${query}`, { cache: "no-store" })]);
    const [purchaseData, supplierData] = await Promise.all([purchaseResponse.json(), supplierResponse.json()]);
    if (!purchaseResponse.ok) throw new Error(purchaseData.error || "Purchases could not be loaded.");
    if (!supplierResponse.ok) throw new Error(supplierData.error || "Suppliers could not be loaded.");
    setPurchases(Array.isArray(purchaseData) ? purchaseData : []);
    setSuppliers(Array.isArray(supplierData) ? supplierData : []);
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/companies", { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error); return Array.isArray(data) ? data as CompanyProfile[] : []; }),
      fetch("/api/products", { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error); return Array.isArray(data) ? data as Product[] : []; }),
    ]).then(async ([companyData, productData]) => {
      if (!active) return;
      setCompanies(companyData);
      setProducts(productData);
      const defaultCompany = companyData.find((company) => company.active);
      const id = defaultCompany ? String(defaultCompany.id) : "";
      setCompanyId(id);
      const query = id ? `?companyId=${id}` : "";
      const [purchasesResponse, suppliersResponse] = await Promise.all([fetch(`/api/purchases${query}`, { cache: "no-store" }), fetch(`/api/suppliers${query}`, { cache: "no-store" })]);
      const [purchaseData, supplierData] = await Promise.all([purchasesResponse.json(), suppliersResponse.json()]);
      if (!purchasesResponse.ok || !suppliersResponse.ok) throw new Error(purchaseData.error || supplierData.error || "Purchase data could not be loaded.");
      if (active) { setPurchases(purchaseData); setSuppliers(supplierData); }
    }).catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : "Purchase data could not be loaded."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const totals = useMemo(() => calculateTax(form.items, form.taxMode), [form.items, form.taxMode]);
  const filtered = useMemo(() => purchases.filter((purchase) => (statusFilter === "All" || purchase.status === statusFilter) && (!search.trim() || `${purchase.purchaseNumber} ${purchase.billNumber} ${purchase.supplierSnapshot.name}`.toLowerCase().includes(search.trim().toLowerCase()))), [purchases, search, statusFilter]);

  const changeCompany = (value: string) => {
    setCompanyId(value);
    const company = companies.find((entry) => String(entry.id) === value);
    setForm((current) => ({ ...current, companyId: value, companySnapshot: company ? snapshot(company) : null, supplierId: "" }));
    void loadCompanyData(value).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Company purchases could not be loaded."));
  };
  const openNew = () => { const company = companies.find((entry) => String(entry.id) === companyId); setEditingId(null); setForm({ ...emptyForm(), companyId, companySnapshot: company ? snapshot(company) : null, billDate: today() }); setError(""); setShowForm(true); };
  const openEdit = (purchase: Purchase) => { setEditingId(purchase.id); setForm({ companyId: String(purchase.companyId), companySnapshot: purchase.companySnapshot, supplierId: String(purchase.supplierId), billNumber: purchase.billNumber, billDate: purchase.billDate, dueDate: purchase.dueDate, items: purchase.items.map((item) => ({ ...item })), taxMode: purchase.taxMode, status: purchase.status, notes: purchase.notes }); setShowForm(true); };
  const selectSupplier = (id: string) => setForm((current) => ({ ...current, supplierId: id }));
  const selectProduct = (itemId: number, id: string) => { const product = products.find((entry) => String(entry.id) === id); setForm((current) => ({ ...current, items: current.items.map((item) => item.id === itemId ? { ...item, productId: product?.id ?? null, productName: product?.name ?? "", description: productDescriptionPlainText(product?.description), hsn: product?.hsn ?? "", unit: product?.unit ?? "", rate: Number(product?.purchaseRate ?? product?.salesRate ?? 0), gstRate: Number(product?.gst ?? 0) } : item) })); };
  const updateLine = (id: number, field: "quantity" | "rate" | "discountPercent" | "gstRate", value: string) => setForm((current) => ({ ...current, items: current.items.map((item) => item.id === id ? { ...item, [field]: Math.max(0, Number(value) || 0) } : item) }));

  const savePurchase = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      setSaving(true); setError("");
      const response = await fetch("/api/purchases", { method: editingId === null ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, id: editingId, companyId: Number(form.companyId), supplierId: Number(form.supplierId) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Purchase could not be saved.");
      setShowForm(false); await loadCompanyData(companyId);
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Purchase could not be saved."); }
    finally { setSaving(false); }
  };
  const cancelPurchase = async (purchase: Purchase) => { if (!window.confirm(`Cancel purchase ${purchase.purchaseNumber}? The record will be preserved.`)) return; const response = await fetch("/api/purchases", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: purchase.id }) }); const data = await response.json(); if (!response.ok) { setError(data.error || "Purchase could not be cancelled."); return; } await loadCompanyData(companyId); };

  const renderTotal = (label: string, amount: number, strong = false) => <div className={`flex justify-between gap-4 ${strong ? "border-t border-slate-200 pt-3 font-bold" : "text-sm text-slate-600"}`}><span>{label}</span><span>{money(amount)}</span></div>;
  const statuses = ["All", "Draft", "Unpaid", "Received", "Paid", "Partially Paid", "Overdue", "Cancelled"];

  return <main className="min-h-screen bg-slate-100 text-slate-900">
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5 md:px-8"><div><h1 className="text-2xl font-bold">Purchases &amp; Purchase Bills</h1><p className="mt-1 text-sm text-slate-500">Manage company-specific supplier bills and payables</p></div><div className="flex flex-wrap gap-2"><a href="/suppliers" className="rounded-lg border border-slate-300 px-4 py-3 text-sm font-semibold">Supplier Master</a><button type="button" onClick={openNew} disabled={!suppliers.length} className="rounded-lg bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-40">+ Purchase Bill</button></div></header>
    <section className="space-y-5 p-5 md:p-8">
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["Purchases", purchases.length], ["Taxable Purchases", money(purchases.reduce((sum, purchase) => sum + purchase.taxableAmount, 0))], ["Input GST", money(purchases.reduce((sum, purchase) => sum + purchase.cgst + purchase.sgst + purchase.igst, 0))], ["Payable", money(purchases.reduce((sum, purchase) => sum + purchase.payable, 0))]].map(([label, value]) => <div key={label} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-semibold uppercase text-slate-500">{label}</p><p className="mt-1 text-xl font-bold">{loading ? "..." : value}</p></div>)}</div>
      <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row"><label><span className="mb-1 block text-xs font-semibold">Company</span><select value={companyId} onChange={(event) => changeCompany(event.target.value)} className={`${inputClass} min-w-56`}>{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label><div className="grid gap-2 sm:grid-cols-2"><input aria-label="Search purchases" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search purchase, bill or supplier" className={inputClass} /><select aria-label="Filter purchase status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className={inputClass}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></div></div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm"><table className="w-full min-w-[1050px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-4 py-3">Purchase No.</th><th className="px-4 py-3">Supplier Bill</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Supplier</th><th className="px-4 py-3">FY</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3 text-right">Payable</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan={9} className="p-10 text-center text-sm text-slate-500">Loading purchases...</td></tr> : filtered.length ? filtered.map((purchase) => <tr key={purchase.id} className="border-t border-slate-100"><td className="px-4 py-3 font-semibold">{purchase.purchaseNumber}</td><td className="px-4 py-3 text-sm">{purchase.billNumber || "-"}</td><td className="px-4 py-3 text-sm">{purchase.billDate}</td><td className="px-4 py-3 text-sm">{purchase.supplierSnapshot.name}</td><td className="px-4 py-3 text-sm">{purchase.financialYear}</td><td className="px-4 py-3 text-right">{money(purchase.total)}</td><td className="px-4 py-3 text-right">{money(purchase.payable)}</td><td className="px-4 py-3 text-sm">{purchase.status}</td><td className="px-4 py-3"><button type="button" onClick={() => setSelectedPurchase(purchase)} className="mr-2 rounded border border-slate-300 px-2 py-1 text-xs">View</button><button type="button" onClick={() => downloadPurchasePdf(purchase)} className="mr-2 rounded border border-slate-300 px-2 py-1 text-xs">PDF</button>{purchase.status !== "Cancelled" && <><button type="button" onClick={() => openEdit(purchase)} className="mr-2 rounded border border-blue-200 px-2 py-1 text-xs text-blue-700">Edit</button><button type="button" onClick={() => void cancelPurchase(purchase)} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700">Cancel</button></>}</td></tr>) : <tr><td colSpan={9} className="p-10 text-center text-sm text-slate-500">No purchases for this company.</td></tr>}</tbody></table></div>
      <p className="text-sm text-slate-500"><a href="/purchase-returns" className="font-semibold text-amber-700">Purchase Returns</a> · <a href="/payments" className="font-semibold text-amber-700">Supplier Payments</a> · <a href="/purchase-orders" className="font-semibold text-amber-700">Purchase Orders</a></p>
    </section>
    {showForm && <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-2 sm:p-5"><form onSubmit={savePurchase} className="flex max-h-[95vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"><header className="border-b border-slate-200 px-5 py-4"><h2 className="text-lg font-bold">{editingId ? "Edit Purchase Bill" : "New Purchase Bill"}</h2>{form.companySnapshot && <p className="text-sm text-slate-500">{form.companySnapshot.companyName} · {editingId ? "Existing purchase" : "Number generated on save"}</p>}</header><div className="space-y-5 overflow-y-auto p-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"><label><span className="mb-1 block text-xs font-semibold">Company *</span><select required disabled={editingId !== null} value={form.companyId} onChange={(event) => changeCompany(event.target.value)} className={inputClass}>{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label><label><span className="mb-1 block text-xs font-semibold">Supplier *</span><select required value={form.supplierId} onChange={(event) => selectSupplier(event.target.value)} className={inputClass}><option value="">Choose supplier</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label><label><span className="mb-1 block text-xs font-semibold">Supplier Bill Number</span><input value={form.billNumber} onChange={(event) => setForm((current) => ({ ...current, billNumber: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Status</span><select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as PurchaseStatus }))} className={inputClass}>{statusOptions.map((status) => <option key={status}>{status}</option>)}</select></label><label><span className="mb-1 block text-xs font-semibold">Bill Date *</span><input required type="date" value={form.billDate} onChange={(event) => setForm((current) => ({ ...current, billDate: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Due Date</span><input type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Tax Treatment</span><select value={form.taxMode} onChange={(event) => setForm((current) => ({ ...current, taxMode: event.target.value as TaxMode }))} className={inputClass}><option value="local">Local · CGST + SGST</option><option value="interstate">Interstate · IGST</option></select></label></div>
      <div className="overflow-x-auto rounded border border-slate-200"><table className="w-full min-w-[900px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-3 py-2">Item</th><th className="px-3 py-2">Unit</th><th className="px-3 py-2">Qty</th><th className="px-3 py-2">Rate</th><th className="px-3 py-2">Discount %</th><th className="px-3 py-2">GST %</th><th className="px-3 py-2 text-right">Taxable</th><th /></tr></thead><tbody>{form.items.map((item) => <tr key={item.id} className="border-t border-slate-100"><td className="px-3 py-2"><select value={item.productId ?? ""} onChange={(event) => selectProduct(item.id, event.target.value)} className={inputClass}><option value="">Select product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></td><td className="px-3 py-2 text-sm">{item.unit || "-"}</td>{(["quantity", "rate", "discountPercent", "gstRate"] as const).map((field) => <td key={field} className="px-3 py-2"><input aria-label={field} type="number" min="0" step="0.01" value={item[field]} onChange={(event) => updateLine(item.id, field, event.target.value)} className={inputClass} /></td>)}<td className="px-3 py-2 text-right">{money(roundMoney(item.quantity * item.rate * (1 - item.discountPercent / 100)))}</td><td><button type="button" onClick={() => setForm((current) => ({ ...current, items: current.items.length > 1 ? current.items.filter((entry) => entry.id !== item.id) : current.items }))} aria-label="Remove item">×</button></td></tr>)}</tbody></table></div>
      <button type="button" onClick={() => setForm((current) => ({ ...current, items: [...current.items, blankItem(Date.now() + current.items.length)] }))} className="rounded border border-slate-300 px-3 py-2 text-sm">+ Add Item</button>
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]"><label><span className="mb-1 block text-xs font-semibold">Notes</span><textarea rows={3} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} className={inputClass} /></label><div className="space-y-2 rounded bg-slate-50 p-4">{renderTotal("Subtotal", totals.subtotal)}{renderTotal("Discount", -totals.discountAmount)}{form.taxMode === "local" ? <>{renderTotal("CGST", totals.cgst)}{renderTotal("SGST", totals.sgst)}</> : renderTotal("IGST", totals.igst)}{renderTotal("Total", totals.total, true)}<p className="text-xs text-slate-500">Record supplier settlements in the Payments module so payment history and balances stay in sync.</p></div></div>
    </div><footer className="flex justify-end gap-3 border-t border-slate-200 p-4"><button type="button" onClick={() => setShowForm(false)} className="rounded border border-slate-300 px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded bg-slate-950 px-4 py-2 text-sm font-semibold text-white">{saving ? "Saving..." : "Save Purchase"}</button></footer></form></div>}
    {selectedPurchase && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedPurchase(null); }}><article className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-6"><div className="flex justify-between"><div><h2 className="text-xl font-bold">{selectedPurchase.purchaseNumber}</h2><p className="text-sm text-slate-500">{selectedPurchase.companySnapshot.companyName} · {selectedPurchase.supplierSnapshot.name} · {selectedPurchase.billDate}</p></div><div className="flex gap-2"><button type="button" onClick={() => printPurchasePdf(selectedPurchase)} className="rounded border px-3 py-1 text-sm">Print</button><button type="button" onClick={() => downloadPurchasePdf(selectedPurchase)} className="rounded border px-3 py-1 text-sm">Download PDF</button><button type="button" onClick={() => setSelectedPurchase(null)}>Close</button></div></div><div className="mt-5 space-y-2">{renderTotal("Subtotal", selectedPurchase.subtotal)}{renderTotal("Discount", -selectedPurchase.discountAmount)}{renderTotal("Taxable Purchases", selectedPurchase.taxableAmount)}{selectedPurchase.taxMode === "local" ? <>{renderTotal("CGST", selectedPurchase.cgst)}{renderTotal("SGST", selectedPurchase.sgst)}</> : renderTotal("IGST", selectedPurchase.igst)}{renderTotal("Total", selectedPurchase.total, true)}{renderTotal("Paid", selectedPurchase.paymentMade)}{renderTotal("Purchase Returns", selectedPurchase.returnAmount)}{renderTotal("Payable", selectedPurchase.payable, true)}</div></article></div>}
  </main>;
}

function snapshot(company: CompanyProfile): CompanySnapshot {
  return snapshotCompany(company);
}
