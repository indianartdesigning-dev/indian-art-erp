"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import type { CompanyProfile } from "@/lib/company-types";
import type { InventoryBalance, InventoryMovementType } from "@/lib/accounting-types";

type Product = { id: number; name: string; unit: string; stockTracked?: boolean; active: boolean };
type Movement = {
  id: string;
  movementReference: string;
  date: string;
  companyId: number;
  productId: number;
  productName: string;
  unit: string;
  movementType: InventoryMovementType;
  quantityIn: number;
  quantityOut: number;
  unitCost: number;
  totalValue: number;
  sourceType: string;
  sourceId: number;
  location: string;
  remarks: string;
};
type AdjustmentForm = {
  productId: string;
  date: string;
  movementType: InventoryMovementType;
  quantity: string;
  unitCost: string;
  location: string;
  remarks: string;
};

const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500";
const money = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const today = () => new Date().toISOString().slice(0, 10);
const emptyForm = (): AdjustmentForm => ({ productId: "", date: today(), movementType: "Adjustment In", quantity: "", unitCost: "", location: "", remarks: "" });
const movementTypes: InventoryMovementType[] = ["Opening Stock", "Adjustment In", "Adjustment Out", "Stock Issue", "Consumption"];

export default function InventoryPage() {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [balances, setBalances] = useState<InventoryBalance[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [form, setForm] = useState<AdjustmentForm>(emptyForm);
  const [showAdjustment, setShowAdjustment] = useState(false);
  const [tab, setTab] = useState<"balances" | "movements">("balances");
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [adjustmentKey, setAdjustmentKey] = useState("");
  const [error, setError] = useState("");

  const loadInventory = async (selectedCompanyId: string, start = startDate, end = endDate) => {
    const params = new URLSearchParams();
    if (selectedCompanyId) params.set("companyId", selectedCompanyId);
    if (start) params.set("start", start);
    if (end) params.set("end", end);
    const response = await fetch(`/api/inventory?${params}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Inventory could not be loaded.");
    setBalances(Array.isArray(data.balances) ? data.balances : []);
    setMovements(Array.isArray(data.movements) ? data.movements : []);
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/companies", { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Companies could not be loaded.");
        return Array.isArray(data) ? data as CompanyProfile[] : [];
      }),
      fetch("/api/products", { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Products could not be loaded.");
        return Array.isArray(data) ? data as Product[] : [];
      }),
    ]).then(async ([companyData, productData]) => {
      if (!active) return;
      setCompanies(companyData);
      setProducts(productData.filter((product) => product.stockTracked && product.active));
      const selected = companyData.find((company) => company.active) ?? companyData[0];
      if (selected) {
        const id = String(selected.id);
        setCompanyId(id);
        const inventoryResponse = await fetch(`/api/inventory?companyId=${id}`, { cache: "no-store" });
        const inventoryData = await inventoryResponse.json();
        if (!inventoryResponse.ok) throw new Error(inventoryData.error || "Inventory could not be loaded.");
        setBalances(Array.isArray(inventoryData.balances) ? inventoryData.balances : []);
        setMovements(Array.isArray(inventoryData.movements) ? inventoryData.movements : []);
      }
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Inventory could not be loaded.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const visibleBalances = useMemo(() => balances
    .filter((balance) => !search.trim() || `${balance.productName} ${balance.category} ${balance.unit}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((left, right) => left.productName.localeCompare(right.productName)), [balances, search]);
  const visibleMovements = useMemo(() => movements
    .filter((movement) => !search.trim() || `${movement.movementReference} ${movement.productName} ${movement.movementType} ${movement.remarks}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id)), [movements, search]);
  const totalValue = balances.reduce((sum, balance) => sum + balance.stockValue, 0);
  const lowStockCount = balances.filter((balance) => balance.lowStock).length;

  const applyDates = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (startDate && endDate && startDate > endDate) { setError("Start date must be on or before end date."); return; }
    setLoading(true);
    setError("");
    try { await loadInventory(companyId); }
    catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Inventory could not be loaded."); }
    finally { setLoading(false); }
  };

  const saveAdjustment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      setSaving(true);
      setError("");
      const response = await fetch("/api/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, companyId: Number(companyId), productId: Number(form.productId), quantity: Number(form.quantity), unitCost: Number(form.unitCost || 0), idempotencyKey: adjustmentKey || crypto.randomUUID() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Stock adjustment could not be saved.");
      setShowAdjustment(false);
      setAdjustmentKey("");
      setForm(emptyForm());
      await loadInventory(companyId);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Stock adjustment could not be saved.");
    } finally { setSaving(false); }
  };

  const exportCsv = () => {
    const rows = tab === "balances"
      ? [["Product", "Category", "Unit", "Received", "Issued/Returned", "Available", "Average Cost", "Stock Value", "Reorder Level"], ...visibleBalances.map((balance) => [balance.productName, balance.category, balance.unit, balance.quantityIn, balance.quantityOut, balance.onHand, balance.averageUnitCost, balance.stockValue, balance.reorderLevel])]
      : [["Reference", "Date", "Product", "Type", "In", "Out", "Unit Cost", "Value", "Location", "Source", "Remarks"], ...visibleMovements.map((movement) => [movement.movementReference, movement.date, movement.productName, movement.movementType, movement.quantityIn, movement.quantityOut, movement.unitCost, movement.totalValue, movement.location, movement.sourceType, movement.remarks])];
    const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = tab === "balances" ? "stock-summary.csv" : "stock-movements.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return <main className="min-h-screen bg-slate-100 text-slate-900">
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5 md:px-8">
      <div><h1 className="text-2xl font-bold">Inventory &amp; Stock</h1><p className="mt-1 text-sm text-slate-500">Balances and auditable movements from recorded purchases and returns</p></div>
      <button type="button" onClick={() => { setForm(emptyForm()); setAdjustmentKey(crypto.randomUUID()); setShowAdjustment(true); }} disabled={!products.length || !companyId} className="rounded-md bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-40">+ Stock Adjustment</button>
    </header>
    <section className="space-y-5 p-5 md:p-8">
      {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-md border border-slate-200 bg-white p-4"><p className="text-xs font-semibold uppercase text-slate-500">Tracked Items</p><p className="mt-1 text-xl font-bold">{loading ? "..." : balances.length}</p></div>
        <div className="rounded-md border border-slate-200 bg-white p-4"><p className="text-xs font-semibold uppercase text-slate-500">Stock Valuation</p><p className="mt-1 text-xl font-bold">{loading ? "..." : money(totalValue)}</p><p className="text-xs text-slate-500">Moving average cost</p></div>
        <div className="rounded-md border border-slate-200 bg-white p-4"><p className="text-xs font-semibold uppercase text-slate-500">At / Below Reorder</p><p className="mt-1 text-xl font-bold">{loading ? "..." : lowStockCount}</p></div>
      </div>
      <form onSubmit={applyDates} className="flex flex-wrap items-end gap-3 rounded-md border border-slate-200 bg-white p-4">
        <label className="min-w-56 flex-1"><span className="mb-1 block text-xs font-semibold">Company</span><select value={companyId} onChange={(event) => { setCompanyId(event.target.value); setLoading(true); void loadInventory(event.target.value, "", "").catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Inventory could not be loaded.")).finally(() => setLoading(false)); }} className={inputClass}>{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label>
        <label><span className="mb-1 block text-xs font-semibold">From</span><input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className={inputClass} /></label>
        <label><span className="mb-1 block text-xs font-semibold">To / Balance date</span><input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className={inputClass} /></label>
        <button type="submit" className="rounded-md border border-slate-300 px-4 py-2.5 text-sm font-semibold">Apply dates</button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 border-b border-slate-300" role="tablist" aria-label="Inventory views">
          <button type="button" role="tab" aria-selected={tab === "balances"} onClick={() => setTab("balances")} className={`border-b-2 px-4 py-2 text-sm font-semibold ${tab === "balances" ? "border-amber-500 text-slate-950" : "border-transparent text-slate-500"}`}>Stock Summary</button>
          <button type="button" role="tab" aria-selected={tab === "movements"} onClick={() => setTab("movements")} className={`border-b-2 px-4 py-2 text-sm font-semibold ${tab === "movements" ? "border-amber-500 text-slate-950" : "border-transparent text-slate-500"}`}>Movement Ledger</button>
        </div>
        <div className="flex gap-2"><input type="search" aria-label="Search inventory" placeholder="Search stock" value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} w-56`} /><button type="button" onClick={exportCsv} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold">Export CSV</button></div>
      </div>
      {tab === "balances" ? <div className="overflow-x-auto rounded-md border border-slate-200 bg-white"><table className="w-full min-w-[900px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-4 py-3">Product</th><th className="px-4 py-3">Category</th><th className="px-4 py-3 text-right">Received</th><th className="px-4 py-3 text-right">Issued / Returned</th><th className="px-4 py-3 text-right">Available</th><th className="px-4 py-3 text-right">Avg. Cost</th><th className="px-4 py-3 text-right">Valuation</th><th className="px-4 py-3">Reorder</th></tr></thead><tbody>
        {loading ? <tr><td colSpan={8} className="p-10 text-center text-sm text-slate-500">Loading stock...</td></tr> : visibleBalances.length ? visibleBalances.map((balance) => <tr key={`${balance.companyId}-${balance.productId}`} className="border-t border-slate-100"><td className="px-4 py-3 font-semibold">{balance.productName}<span className="ml-2 text-xs font-normal text-slate-500">{balance.unit}</span></td><td className="px-4 py-3 text-sm">{balance.category}</td><td className="px-4 py-3 text-right">{balance.quantityIn}</td><td className="px-4 py-3 text-right">{balance.quantityOut}</td><td className="px-4 py-3 text-right font-semibold">{balance.onHand}</td><td className="px-4 py-3 text-right">{money(balance.averageUnitCost)}</td><td className="px-4 py-3 text-right">{money(balance.stockValue)}</td><td className="px-4 py-3 text-sm">{balance.lowStock ? <span className="font-semibold text-red-700">Low · {balance.reorderLevel}</span> : balance.reorderLevel || "-"}</td></tr>) : <tr><td colSpan={8} className="p-10 text-center text-sm text-slate-500">No stock-tracked products. Configure eligible goods in Product Master.</td></tr>}
      </tbody></table></div> : <div className="overflow-x-auto rounded-md border border-slate-200 bg-white"><table className="w-full min-w-[1050px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-4 py-3">Movement</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Product</th><th className="px-4 py-3">Type</th><th className="px-4 py-3 text-right">In</th><th className="px-4 py-3 text-right">Out</th><th className="px-4 py-3 text-right">Unit Cost</th><th className="px-4 py-3">Location</th><th className="px-4 py-3">Source / Reason</th></tr></thead><tbody>
        {loading ? <tr><td colSpan={9} className="p-10 text-center text-sm text-slate-500">Loading movements...</td></tr> : visibleMovements.length ? visibleMovements.map((movement) => <tr key={movement.id} className="border-t border-slate-100"><td className="px-4 py-3 font-mono text-xs">{movement.movementReference}</td><td className="px-4 py-3 text-sm">{movement.date}</td><td className="px-4 py-3 text-sm font-semibold">{movement.productName}</td><td className="px-4 py-3 text-sm">{movement.movementType}</td><td className="px-4 py-3 text-right">{movement.quantityIn || "-"}</td><td className="px-4 py-3 text-right">{movement.quantityOut || "-"}</td><td className="px-4 py-3 text-right">{money(movement.unitCost)}</td><td className="px-4 py-3 text-sm">{movement.location || "-"}</td><td className="px-4 py-3 text-sm">{movement.remarks}</td></tr>) : <tr><td colSpan={9} className="p-10 text-center text-sm text-slate-500">No movements in this date range.</td></tr>}
      </tbody></table></div>}
    </section>
    {showAdjustment && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"><form onSubmit={saveAdjustment} className="w-full max-w-xl space-y-4 rounded-lg bg-white p-5 shadow-xl"><h2 className="text-lg font-bold">Record Stock Movement</h2><p className="text-sm text-slate-500">An opening quantity is recorded once. Other movements require a reason and preserve the audit trail.</p><div className="grid gap-3 sm:grid-cols-2"><label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold">Product *</span><select required value={form.productId} onChange={(event) => setForm((current) => ({ ...current, productId: event.target.value }))} className={inputClass}><option value="">Select stock-tracked product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.unit}</option>)}</select></label><label><span className="mb-1 block text-xs font-semibold">Movement *</span><select value={form.movementType} onChange={(event) => setForm((current) => ({ ...current, movementType: event.target.value as InventoryMovementType }))} className={inputClass}>{movementTypes.map((type) => <option key={type}>{type}</option>)}</select></label><label><span className="mb-1 block text-xs font-semibold">Date *</span><input required type="date" value={form.date} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Quantity *</span><input required type="number" min="0.01" step="0.01" value={form.quantity} onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Unit cost (₹)</span><input type="number" min="0" step="0.01" value={form.unitCost} onChange={(event) => setForm((current) => ({ ...current, unitCost: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Location</span><input maxLength={120} value={form.location} onChange={(event) => setForm((current) => ({ ...current, location: event.target.value }))} className={inputClass} /></label><label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold">Reason / remarks *</span><textarea required maxLength={1000} rows={3} value={form.remarks} onChange={(event) => setForm((current) => ({ ...current, remarks: event.target.value }))} className={inputClass} /></label></div>{error && <div role="alert" className="text-sm text-red-700">{error}</div>}<div className="flex justify-end gap-2"><button type="button" disabled={saving} onClick={() => setShowAdjustment(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving..." : "Record Movement"}</button></div></form></div>}
  </main>;
}