"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_VENDOR_CATEGORIES, type Vendor } from "@/lib/vendor-types";

type VendorForm = Omit<Vendor, "id" | "createdAt" | "updatedAt">;

const emptyForm: VendorForm = {
  name: "",
  managerName: "",
  phone: "",
  email: "",
  address: "",
  state: "",
  city: "",
  category: "",
  creditDays: 0,
  creditLimitAmount: 0,
  rating: 3,
  remarks: "",
  active: true,
};

const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";

function responseError(data: unknown, fallback: string) {
  return typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
    ? data.error
    : fallback;
}

function creditLabel(days: number) {
  return days === 0 ? "Immediate" : `${days} ${days === 1 ? "day" : "days"}`;
}

function money(amount: number) {
  return `₹${Number(amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function ratingStars(rating: number) {
  return Array.from({ length: 5 }, (_, index) => (
    <span key={index} className={index < rating ? "text-amber-500" : "text-slate-300"} aria-hidden="true">★</span>
  ));
}

export default function VendorsPage() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [categories, setCategories] = useState<string[]>([...DEFAULT_VENDOR_CATEGORIES]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [ratingFilter, setRatingFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<VendorForm>(emptyForm);
  const [customCategory, setCustomCategory] = useState("");

  const loadData = useCallback(async () => {
    setError("");
    try {
      const [vendorsResponse, categoriesResponse] = await Promise.all([
        fetch("/api/vendors", { cache: "no-store" }),
        fetch("/api/vendors/categories", { cache: "no-store" }),
      ]);
      const [vendorData, categoryData] = await Promise.all([
        vendorsResponse.json() as Promise<unknown>,
        categoriesResponse.json() as Promise<unknown>,
      ]);
      if (!vendorsResponse.ok) throw new Error(responseError(vendorData, "Vendors could not be loaded."));
      if (!categoriesResponse.ok) throw new Error(responseError(categoryData, "Vendor categories could not be loaded."));
      if (!Array.isArray(vendorData) || !Array.isArray(categoryData)) {
        throw new Error("The vendors API returned invalid data.");
      }

      const records = vendorData as Vendor[];
      const savedCategories = categoryData.filter((category): category is string => typeof category === "string");
      const usedCategories = records.map((vendor) => vendor.category).filter(Boolean);
      setVendors(records);
      setCategories([...new Set([...savedCategories, ...usedCategories])].sort((first, second) => first.localeCompare(second)));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Vendors could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadData);
  }, [loadData]);

  const states = useMemo(
    () => [...new Set(vendors.map((vendor) => vendor.state.trim()).filter(Boolean))].sort((first, second) => first.localeCompare(second)),
    [vendors],
  );

  const filteredVendors = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return vendors.filter((vendor) => {
      const searchable = [
        vendor.name,
        vendor.managerName,
        vendor.phone,
        vendor.email,
        vendor.address,
        vendor.city,
        vendor.state,
        vendor.category,
        vendor.remarks,
      ].join(" ").toLocaleLowerCase();
      return (!query || searchable.includes(query))
        && (stateFilter === "all" || vendor.state === stateFilter)
        && (categoryFilter === "all" || vendor.category === categoryFilter)
        && (ratingFilter === "all" || (ratingFilter === "5" ? vendor.rating === 5 : vendor.rating >= Number(ratingFilter)))
        && (statusFilter === "all" || (statusFilter === "active" ? vendor.active : !vendor.active));
    });
  }, [vendors, search, stateFilter, categoryFilter, ratingFilter, statusFilter]);

  const openAdd = () => {
    setEditingId(null);
    setForm({ ...emptyForm });
    setCustomCategory("");
    setError("");
    setShowForm(true);
  };

  const openEdit = (vendor: Vendor) => {
    setEditingId(vendor.id);
    setForm({
      name: vendor.name,
      managerName: vendor.managerName,
      phone: vendor.phone,
      email: vendor.email,
      address: vendor.address,
      state: vendor.state,
      city: vendor.city,
      category: vendor.category,
      creditDays: vendor.creditDays,
      creditLimitAmount: vendor.creditLimitAmount ?? 0,
      rating: vendor.rating,
      remarks: vendor.remarks,
      active: vendor.active,
    });
    setCustomCategory("");
    setError("");
    setShowForm(true);
  };

  const saveCategory = async (value: string) => {
    const name = value.trim();
    if (!name) throw new Error("Enter a custom category name.");

    setSavingCategory(true);
    setError("");
    try {
      const response = await fetch("/api/vendors/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "Vendor category could not be saved."));
      if (!Array.isArray(data) || !data.every((category) => typeof category === "string")) {
        throw new Error("The vendor categories API returned invalid data.");
      }

      const nextCategories = data as string[];
      const savedName = nextCategories.find((category) => category.toLocaleLowerCase() === name.toLocaleLowerCase()) ?? name;
      setCategories(nextCategories);
      setForm((current) => ({ ...current, category: savedName }));
      setCustomCategory("");
      return savedName;
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : "Vendor category could not be saved.";
      throw new Error(message);
    } finally {
      setSavingCategory(false);
    }
  };

  const deleteVendor = async (vendor: Vendor) => {
    if (!window.confirm(`Permanently delete ${vendor.name}? This action cannot be undone.`)) return;
    setError("");
    try {
      const response = await fetch("/api/vendors", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: vendor.id }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "Vendor could not be deleted."));
      await loadData();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Vendor could not be deleted.");
    }
  };

  const addCustomCategory = async () => {
    try {
      await saveCategory(customCategory);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Vendor category could not be saved.");
    }
  };

  const saveVendor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const category = form.category === "Other" ? await saveCategory(customCategory) : form.category;
      const response = await fetch("/api/vendors", {
        method: editingId === null ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, id: editingId, category }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "Vendor could not be saved."));

      setShowForm(false);
      setEditingId(null);
      await loadData();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Vendor could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const setVendorActive = async (vendor: Vendor, active: boolean) => {
    setError("");
    try {
      const response = await fetch("/api/vendors", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...vendor, active }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "Vendor status could not be updated."));
      await loadData();
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "Vendor status could not be updated.");
    }
  };

  const activeCount = vendors.filter((vendor) => vendor.active).length;
  const averageRating = vendors.length
    ? (vendors.reduce((sum, vendor) => sum + vendor.rating, 0) / vendors.length).toFixed(1)
    : "—";

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div>
          <Link href="/" className="text-xs font-semibold text-amber-700 hover:text-amber-800">← Dashboard</Link>
          <h1 className="mt-2 text-2xl font-bold">Vendors</h1>
          <p className="mt-1 text-sm text-slate-500">Manage service providers and contractors separately from suppliers.</p>
        </div>
        <button type="button" onClick={openAdd} className="rounded-lg bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300">+ Add Vendor</button>
      </header>

      <section className="space-y-5 p-5 md:p-8">
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total Vendors</p>
            <p className="mt-2 text-2xl font-bold">{vendors.length}</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Active Vendors</p>
            <p className="mt-2 text-2xl font-bold">{activeCount}</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Average Rating</p>
            <p className="mt-2 text-2xl font-bold">{averageRating} <span className="text-base text-amber-500">★</span></p>
          </div>
        </div>

        <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 xl:grid-cols-5">
          <label>
            <span className="mb-1 block text-xs font-semibold">Search vendors</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, contact, location, remarks..." className={inputClass} />
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold">State</span>
            <select value={stateFilter} onChange={(event) => setStateFilter(event.target.value)} className={inputClass}>
              <option value="all">All states</option>
              {states.map((state) => <option key={state} value={state}>{state}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold">Category</span>
            <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className={inputClass}>
              <option value="all">All categories</option>
              {categories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold">Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className={inputClass}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold">Rating</span>
            <select value={ratingFilter} onChange={(event) => setRatingFilter(event.target.value)} className={inputClass}>
              <option value="all">All ratings</option>
              <option value="5">5 Stars</option>
              <option value="4">4+ Stars</option>
              <option value="3">3+ Stars</option>
              <option value="2">2+ Stars</option>
              <option value="1">1+ Stars</option>
            </select>
          </label>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[1320px]">
            <thead className="bg-slate-50">
              <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Vendor / Company</th>
                <th className="px-4 py-3">Manager / Contact</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Credit Terms</th>
                <th className="px-4 py-3">Credit Limit</th>
                <th className="px-4 py-3">Rating</th>
                <th className="px-4 py-3">Remarks</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={10} className="p-10 text-center text-sm text-slate-500">Loading vendors...</td></tr>
              ) : filteredVendors.length ? filteredVendors.map((vendor) => (
                <tr key={vendor.id} className="border-t border-slate-100 align-top">
                  <td className="px-4 py-3">
                    <p className="font-semibold">{vendor.name}</p>
                    <p className="mt-1 text-xs text-slate-500">{vendor.email || "No email provided"}</p>
                  </td>
                  <td className="px-4 py-3 text-sm">
                    <p>{vendor.managerName || "—"}</p>
                    <p className="mt-1 text-xs text-slate-500">{vendor.phone || "No phone provided"}</p>
                  </td>
                  <td className="px-4 py-3 text-sm">
                    <p className="max-w-64 whitespace-pre-wrap">{vendor.address || "—"}</p>
                    <p className="mt-1 text-xs text-slate-500">{[vendor.city, vendor.state].filter(Boolean).join(", ") || "Location not provided"}</p>
                  </td>
                  <td className="px-4 py-3 text-sm">{vendor.category}</td>
                  <td className="px-4 py-3 text-sm whitespace-nowrap">{creditLabel(vendor.creditDays)}</td>
                  <td className="px-4 py-3 text-sm font-semibold whitespace-nowrap">{money(vendor.creditLimitAmount)}</td>
                  <td className="px-4 py-3 text-sm whitespace-nowrap">
                    <span role="img" aria-label={`${vendor.rating} out of 5 stars`}>{ratingStars(vendor.rating)}</span>
                    <span className="ml-1 text-xs text-slate-500">{vendor.rating}/5</span>
                  </td>
                  <td className="px-4 py-3 text-sm"><p className="max-w-56 whitespace-pre-wrap">{vendor.remarks || "—"}</p></td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${vendor.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                      {vendor.active ? "Active" : "Archived"}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <button type="button" onClick={() => openEdit(vendor)} className="mr-2 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-50">Edit</button>
                    <button type="button" onClick={() => void setVendorActive(vendor, !vendor.active)} className={`rounded border px-2.5 py-1.5 text-xs font-semibold ${vendor.active ? "border-red-200 text-red-700 hover:bg-red-50" : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"}`}>
                      {vendor.active ? "Archive" : "Restore"}
                    </button>
                    <button type="button" onClick={() => void deleteVendor(vendor)} className="ml-2 rounded border border-red-300 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50">Delete</button>
                  </td>
                </tr>
              )) : (
                <tr><td colSpan={10} className="p-10 text-center text-sm text-slate-500">{vendors.length ? "No vendors match these filters." : "No vendors yet. Add a service provider or contractor to get started."}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setShowForm(false); }}>
          <form onSubmit={saveVendor} className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            <header className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-lg font-bold">{editingId === null ? "Add Vendor" : "Edit Vendor"}</h2>
              <p className="mt-1 text-xs text-slate-500">Vendor profiles are maintained separately from purchase suppliers.</p>
            </header>
            {error && <div role="alert" className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
            <div className="grid grid-cols-1 gap-4 overflow-y-auto p-5 sm:grid-cols-2 lg:grid-cols-3">
              <label>
                <span className="mb-1 block text-xs font-semibold">Vendor / Company Name *</span>
                <input required maxLength={160} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} className={inputClass} />
              </label>
              <label>
                <span className="mb-1 block text-xs font-semibold">Manager Name</span>
                <input value={form.managerName} onChange={(event) => setForm((current) => ({ ...current, managerName: event.target.value }))} className={inputClass} />
              </label>
              <label>
                <span className="mb-1 block text-xs font-semibold">Direct Contact Number *</span>
                <input required type="tel" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} className={inputClass} />
              </label>
              <label>
                <span className="mb-1 block text-xs font-semibold">Email Address</span>
                <input type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} className={inputClass} />
              </label>
              <label>
                <span className="mb-1 block text-xs font-semibold">Category *</span>
                <select required value={form.category} onChange={(event) => { setForm((current) => ({ ...current, category: event.target.value })); if (event.target.value === "Other") setCustomCategory(""); }} className={inputClass}>
                  <option value="">Select category</option>
                  {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                  <option value="Other">Other</option>
                </select>
              </label>
              <label>
                <span className="mb-1 block text-xs font-semibold">Credit Days</span>
                <input type="number" min={0} max={365} step={1} list="vendor-credit-day-options" value={form.creditDays} onChange={(event) => setForm((current) => ({ ...current, creditDays: Number(event.target.value) }))} className={inputClass} />
                <datalist id="vendor-credit-day-options">
                  <option value={0} label="Immediate" />
                  <option value={15} label="15 Days" />
                  <option value={30} label="30 Days" />
                  <option value={45} label="45 Days" />
                  <option value={60} label="60 Days" />
                </datalist>
                <span className="mt-1 block text-xs text-slate-500">0 means Immediate; common choices are 15, 30, 45, and 60 days.</span>
              </label>
              <label>
                <span className="mb-1 block text-xs font-semibold">Credit Limit Amount (₹)</span>
                <input type="number" min={0} step="0.01" value={form.creditLimitAmount} onChange={(event) => setForm((current) => ({ ...current, creditLimitAmount: Number(event.target.value) }))} className={inputClass} />
                <span className="mt-1 block text-xs text-slate-500">Maximum credit amount authorized for this vendor.</span>
              </label>
              {form.category === "Other" && (
                <div className="sm:col-span-2 lg:col-span-3">
                  <label htmlFor="custom-vendor-category" className="mb-1 block text-xs font-semibold">Custom Category *</label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input id="custom-vendor-category" required maxLength={80} value={customCategory} onChange={(event) => setCustomCategory(event.target.value)} placeholder="Type a category name" className={inputClass} />
                    <button type="button" onClick={() => void addCustomCategory()} disabled={savingCategory || !customCategory.trim()} className="shrink-0 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                      {savingCategory ? "Saving..." : "Save Category"}
                    </button>
                  </div>
                </div>
              )}
              <div className="sm:col-span-2 lg:col-span-3">
                <span className="mb-1 block text-xs font-semibold">Service Rating *</span>
                <div className="flex items-center gap-1" role="group" aria-label="Vendor rating">
                  {[1, 2, 3, 4, 5].map((rating) => (
                    <button key={rating} type="button" aria-label={`${rating} star${rating === 1 ? "" : "s"}`} aria-pressed={form.rating === rating} onClick={() => setForm((current) => ({ ...current, rating }))} className={`rounded px-1 text-3xl leading-none transition ${rating <= form.rating ? "text-amber-500" : "text-slate-300 hover:text-amber-300"}`}>★</button>
                  ))}
                  <span className="ml-2 text-sm text-slate-600">{form.rating} out of 5</span>
                </div>
              </div>
              <label className="sm:col-span-2 lg:col-span-3">
                <span className="mb-1 block text-xs font-semibold">Complete Address</span>
                <textarea rows={2} value={form.address} onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))} className={inputClass} />
              </label>
              <label>
                <span className="mb-1 block text-xs font-semibold">City</span>
                <input value={form.city} onChange={(event) => setForm((current) => ({ ...current, city: event.target.value }))} className={inputClass} />
              </label>
              <label>
                <span className="mb-1 block text-xs font-semibold">State</span>
                <input value={form.state} onChange={(event) => setForm((current) => ({ ...current, state: event.target.value }))} className={inputClass} />
              </label>
              <label className="flex items-center gap-2 self-end pb-3 text-sm font-medium">
                <input type="checkbox" checked={form.active} onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))} />
                Active vendor
              </label>
              <label className="sm:col-span-2 lg:col-span-3">
                <span className="mb-1 block text-xs font-semibold">Remarks / Performance Feedback</span>
                <textarea rows={4} value={form.remarks} onChange={(event) => setForm((current) => ({ ...current, remarks: event.target.value }))} placeholder="Record service quality, reliability, or follow-up notes..." className={inputClass} />
              </label>
            </div>
            <footer className="flex justify-end gap-3 border-t border-slate-200 p-4">
              <button type="button" onClick={() => setShowForm(false)} disabled={saving} className="rounded border border-slate-300 px-4 py-2 text-sm disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={saving || savingCategory} className="rounded bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving..." : editingId === null ? "Save Vendor" : "Update Vendor"}</button>
            </footer>
          </form>
        </div>
      )}
    </main>
  );
}
