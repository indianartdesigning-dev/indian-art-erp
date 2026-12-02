"use client";

import { Fragment, type FormEvent, useEffect, useMemo, useState } from "react";
import type { CompanyProfile } from "@/lib/company-types";
import type { Payment, Purchase, Supplier } from "@/lib/accounting-types";

const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";
const emptyForm = { companyId: "", name: "", legalName: "", contactPerson: "", mobile: "", alternateMobile: "", email: "", address: "", city: "", state: "", pincode: "", gstin: "", pan: "", paymentTerms: "Immediate", openingBalance: "0", openingBalanceType: "payable" as "payable" | "advance", active: true, notes: "" };
type SupplierForm = typeof emptyForm;
type SupplierSummary = Supplier & { outstandingBalance: number; purchaseHistory: Purchase[]; returnHistory: Array<{ id: number; returnNumber: string; returnDate: string; total: number; status?: string }>; paymentHistory: Payment[] };
const money = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<SupplierSummary[]>([]);
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<SupplierForm>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [expandedSupplierId, setExpandedSupplierId] = useState<number | null>(null);

  const loadSuppliers = async (selectedCompany = companyId) => {
    const query = selectedCompany ? `?companyId=${selectedCompany}` : "";
    const response = await fetch(`/api/suppliers${query}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Suppliers could not be loaded.");
    setSuppliers(Array.isArray(data) ? data as SupplierSummary[] : []);
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/companies", { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error); return data as CompanyProfile[]; }),
      fetch("/api/suppliers", { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error);       return data as SupplierSummary[]; }),
    ]).then(([companyData, supplierData]) => {
      if (!active) return;
      setCompanies(companyData);
      if (companyData.length) {
        const selectedCompanyId = companyData.find((company) => company.active)?.id ?? companyData[0].id;
        setCompanyId(String(selectedCompanyId));
        setSuppliers(supplierData.filter((supplier) => supplier.companyId === selectedCompanyId));
      }
    }).catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : "Supplier data could not be loaded."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return suppliers.filter((supplier) => (!companyId || supplier.companyId === Number(companyId))
      && (!query || `${supplier.name} ${supplier.legalName} ${supplier.gstin} ${supplier.mobile} ${supplier.city}`.toLowerCase().includes(query)));
  }, [suppliers, search, companyId]);

  const changeCompany = (id: string) => {
    setCompanyId(id);
    setExpandedSupplierId(null);
    void loadSuppliers(id).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Suppliers could not be loaded."));
  };

  const openAdd = () => { setEditingId(null); setForm({ ...emptyForm, companyId: companyId || "" }); setError(""); setShowForm(true); };
  const openEdit = (supplier: Supplier) => { setEditingId(supplier.id); setForm({ companyId: String(supplier.companyId), name: supplier.name, legalName: supplier.legalName, contactPerson: supplier.contactPerson, mobile: supplier.mobile, alternateMobile: supplier.alternateMobile, email: supplier.email, address: supplier.address, city: supplier.city, state: supplier.state, pincode: supplier.pincode, gstin: supplier.gstin, pan: supplier.pan, paymentTerms: supplier.paymentTerms, openingBalance: String(supplier.openingBalance), openingBalanceType: supplier.openingBalanceType ?? "payable", active: supplier.active, notes: supplier.notes }); setShowForm(true); };

  const saveSupplier = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      setSaving(true); setError("");
      const response = await fetch("/api/suppliers", { method: editingId === null ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, id: editingId, companyId: Number(form.companyId), openingBalance: Number(form.openingBalance || 0) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Supplier could not be saved.");
      setShowForm(false); setEditingId(null); await loadSuppliers(companyId);
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Supplier could not be saved."); }
    finally { setSaving(false); }
  };

  const deleteSupplier = async (supplier: Supplier) => {
    if (!window.confirm(`Permanently delete supplier ${supplier.name}?`)) return;
    try {
      const response = await fetch("/api/suppliers", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: supplier.id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Supplier could not be deleted.");
      await loadSuppliers(companyId);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Supplier could not be deleted.");
    }
  };

  const textField = (label: string, key: Exclude<keyof SupplierForm, "active" | "companyId">, type = "text") => <label><span className="mb-1 block text-xs font-semibold">{label}</span><input type={type} value={form[key]} onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))} className={inputClass} /></label>;

  return <main className="min-h-screen bg-slate-100 text-slate-900">
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5 md:px-8"><div><h1 className="text-2xl font-bold">Supplier Master</h1><p className="mt-1 text-sm text-slate-500">Maintain purchase suppliers separately from service vendors</p></div><button type="button" onClick={openAdd} className="rounded-lg bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950">+ Add Supplier</button></header>
    <section className="space-y-5 p-5 md:p-8">
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end"><label className="block w-full sm:max-w-sm"><span className="mb-1 block text-xs font-semibold">Company</span><select value={companyId} onChange={(event) => changeCompany(event.target.value)} className={inputClass}>{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label><input aria-label="Search suppliers" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search suppliers" className={`${inputClass} sm:max-w-sm`} /></div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm"><table className="w-full min-w-[1050px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-4 py-3">Supplier</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Mobile</th><th className="px-4 py-3">City</th><th className="px-4 py-3">GSTIN</th><th className="px-4 py-3 text-right">Outstanding</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan={8} className="p-10 text-center text-sm text-slate-500">Loading suppliers...</td></tr> : filtered.length ? filtered.map((supplier) => <Fragment key={supplier.id}><tr className="border-t border-slate-100"><td className="px-4 py-3 font-semibold">{supplier.name}</td><td className="px-4 py-3 text-sm">{supplier.contactPerson || "-"}</td><td className="px-4 py-3 text-sm">{supplier.mobile || "-"}</td><td className="px-4 py-3 text-sm">{supplier.city || "-"}</td><td className="px-4 py-3 text-sm">{supplier.gstin || "-"}</td><td className="px-4 py-3 text-right font-semibold">{money(supplier.outstandingBalance)}</td><td className="px-4 py-3 text-sm">{supplier.active ? "Active" : "Inactive"}</td><td className="px-4 py-3"><button type="button" onClick={() => setExpandedSupplierId(expandedSupplierId === supplier.id ? null : supplier.id)} className="mr-2 rounded border px-2.5 py-1.5 text-xs">{expandedSupplierId === supplier.id ? "Hide History" : "History"}</button><button type="button" onClick={() => openEdit(supplier)} className="mr-2 rounded border border-slate-300 px-2.5 py-1.5 text-xs">Edit</button><button type="button" onClick={() => void deleteSupplier(supplier)} className="rounded border border-red-200 px-2.5 py-1.5 text-xs text-red-700">Delete</button></td></tr>{expandedSupplierId === supplier.id && <tr className="bg-slate-50"><td colSpan={8} className="px-5 py-4"><div className="grid gap-5 md:grid-cols-2"><div><h3 className="mb-2 text-sm font-semibold">Purchase History</h3>{supplier.purchaseHistory.length ? <ul className="space-y-1 text-sm">{supplier.purchaseHistory.map((purchase) => <li key={purchase.id} className="flex justify-between gap-3"><span>{purchase.purchaseNumber} · {purchase.billDate} · {purchase.status}</span><span>{money(purchase.total)}</span></li>)}</ul> : <p className="text-sm text-slate-500">No purchase bills.</p>}</div><div><h3 className="mb-2 text-sm font-semibold">Payments</h3>{supplier.paymentHistory.length ? <ul className="space-y-1 text-sm">{supplier.paymentHistory.map((payment) => <li key={payment.id} className="flex justify-between gap-3"><span>{payment.documentNumber} · {payment.paymentDate} · {payment.paymentMode}</span><span>{money(payment.amount)}</span></li>)}</ul> : <p className="text-sm text-slate-500">No supplier payments.</p>}<p className="mt-3 text-sm font-semibold">Opening balance: {money(supplier.openingBalance)} · Outstanding: {money(supplier.outstandingBalance)}</p></div></div></td></tr>}</Fragment>) : <tr><td colSpan={8} className="p-10 text-center text-sm text-slate-500">No suppliers for this company.</td></tr>}</tbody></table></div>
      {filtered.some((supplier) => supplier.returnHistory.length > 0) && <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white"><div className="border-b border-slate-200 p-4"><h2 className="font-semibold">Supplier Return History</h2></div><table className="w-full min-w-[700px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-4 py-3">Supplier</th><th className="px-4 py-3">Return No.</th><th className="px-4 py-3">Date</th><th className="px-4 py-3 text-right">Credit</th><th className="px-4 py-3">Status</th></tr></thead><tbody>{filtered.flatMap((supplier) => supplier.returnHistory.map((record) => ({ supplier, record }))).map(({ supplier, record }) => <tr key={`${supplier.id}-${record.id}`} className="border-t border-slate-100"><td className="px-4 py-3 text-sm">{supplier.name}</td><td className="px-4 py-3 font-mono text-xs">{record.returnNumber}</td><td className="px-4 py-3 text-sm">{record.returnDate}</td><td className="px-4 py-3 text-right">{money(record.total)}</td><td className="px-4 py-3 text-sm">{record.status || "Recorded"}</td></tr>)}</tbody></table></div>}
    </section>
    {showForm && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"><form onSubmit={saveSupplier} className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"><header className="border-b border-slate-200 px-5 py-4"><h2 className="text-lg font-bold">{editingId === null ? "Add Supplier" : "Edit Supplier"}</h2>{editingId !== null && <p className="mt-1 text-xs text-slate-500">Supplier code: {suppliers.find((supplier) => supplier.id === editingId)?.supplierCode || "-"}</p>}</header><div className="grid grid-cols-1 gap-3 overflow-y-auto p-5 sm:grid-cols-2 lg:grid-cols-3"><label><span className="mb-1 block text-xs font-semibold">Company *</span><select required disabled={editingId !== null} value={form.companyId} onChange={(event) => setForm((current) => ({ ...current, companyId: event.target.value }))} className={inputClass}>{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label>{textField("Supplier Name *", "name")}{textField("Legal Name", "legalName")}{textField("Contact Person", "contactPerson")}{textField("Mobile", "mobile", "tel")}{textField("Alternate Mobile", "alternateMobile", "tel")}{textField("Email", "email", "email")}{textField("Address", "address")}{textField("City", "city")}{textField("State", "state")}{textField("Pincode", "pincode")}{textField("GSTIN", "gstin")}{textField("PAN", "pan")}{textField("Opening Balance", "openingBalance", "number")}<label><span className="mb-1 block text-xs font-semibold">Opening Balance Type</span><select value={form.openingBalanceType} onChange={(event) => setForm((current) => ({ ...current, openingBalanceType: event.target.value as "payable" | "advance" }))} className={inputClass}><option value="payable">Payable to supplier</option><option value="advance">Advance with supplier</option></select></label><label><span className="mb-1 block text-xs font-semibold">Payment Terms</span><select value={form.paymentTerms} onChange={(event) => setForm((current) => ({ ...current, paymentTerms: event.target.value }))} className={inputClass}>{["Advance", "Immediate", "7 Days", "15 Days", "30 Days", "45 Days", "60 Days"].map((term) => <option key={term}>{term}</option>)}</select></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))} />Active</label><label className="sm:col-span-2 lg:col-span-3"><span className="mb-1 block text-xs font-semibold">Notes</span><textarea rows={3} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} className={inputClass} /></label></div><footer className="flex justify-end gap-3 border-t border-slate-200 p-4"><button type="button" onClick={() => setShowForm(false)} className="rounded border border-slate-300 px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded bg-slate-950 px-4 py-2 text-sm font-semibold text-white">{saving ? "Saving..." : "Save Supplier"}</button></footer></form></div>}
  </main>;
}
