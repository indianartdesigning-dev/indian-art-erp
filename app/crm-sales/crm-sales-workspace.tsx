"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CRM_SALES_CATEGORIES, CRM_SALES_SECTIONS, type CrmSalesCategory, type CrmSalesField, type CrmSalesRecord } from "@/lib/crm-sales-types";

type Draft = Record<string, string>;

function isCrmSalesRecord(value: unknown): value is CrmSalesRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return Number.isInteger(record.id)
    && typeof record.id === "number"
    && record.id > 0
    && typeof record.category === "string"
    && CRM_SALES_CATEGORIES.includes(record.category as CrmSalesCategory)
    && typeof record.values === "object"
    && record.values !== null
    && Object.values(record.values).every((entry) => typeof entry === "string")
    && typeof record.createdAt === "string"
    && typeof record.updatedAt === "string";
}

function blankDraft(category: CrmSalesCategory): Draft {
  return Object.fromEntries(CRM_SALES_SECTIONS[category].fields.map((field) => [field.key, ""]));
}

function displayValue(field: CrmSalesField | undefined, value: string | undefined) {
  if (!value) return "—";
  if (field?.type === "number" && ["estimatedValue", "commissionEarned", "commissionPaid"].includes(field.key)) {
    return `₹${Number(value).toLocaleString("en-IN")}`;
  }
  if (field?.key === "commissionRate" || field?.key === "probability") return `${value}%`;
  return value;
}

export default function CrmSalesWorkspace() {
  const [records, setRecords] = useState<CrmSalesRecord[]>([]);
  const [activeCategory, setActiveCategory] = useState<CrmSalesCategory>("leads");
  const [draft, setDraft] = useState<Draft>(() => blankDraft("leads"));
  const [editingId, setEditingId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    fetch("/api/crm-sales", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) {
          const message = data && typeof data === "object" && "error" in data ? String(data.error) : "CRM & Sales records could not be loaded.";
          throw new Error(message);
        }
        if (!Array.isArray(data)) throw new Error("CRM & Sales API returned an invalid response.");
        return data as CrmSalesRecord[];
      })
      .then((data) => {
        if (!cancelled) setRecords(data);
      })
      .catch((loadError: unknown) => {
        if (!cancelled && !(loadError instanceof DOMException && loadError.name === "AbortError")) {
          setError(loadError instanceof Error ? loadError.message : "CRM & Sales records could not be loaded.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const section = CRM_SALES_SECTIONS[activeCategory];
  const sectionRecords = useMemo(
    () => records.filter((record) => record.category === activeCategory),
    [records, activeCategory],
  );
  const filteredRecords = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return sectionRecords;
    return sectionRecords.filter((record) =>
      Object.values(record.values).some((value) => value.toLowerCase().includes(term)),
    );
  }, [sectionRecords, search]);

  const followUpsDue = records.filter((record) =>
    record.category === "leads"
    && record.values.nextFollowUp
    && record.values.nextFollowUp <= new Date().toISOString().slice(0, 10)
    && !["Won", "Lost"].includes(record.values.leadStage),
  ).length;
  const activeOpportunities = records.filter((record) =>
    record.category === "pipeline" && !["Won", "Lost"].includes(record.values.stage),
  );
  const pipelineValue = activeOpportunities.reduce((total, record) => total + Number(record.values.estimatedValue || 0), 0);
  const openTenders = records.filter((record) =>
    record.category === "tenders" && !["Awarded", "Lost", "Cancelled"].includes(record.values.tenderStage),
  ).length;

  const selectCategory = (category: CrmSalesCategory) => {
    setActiveCategory(category);
    setSearch("");
    setShowForm(false);
    setEditingId(null);
    setDraft(blankDraft(category));
    setError("");
    setNotice("");
  };

  const startCreate = () => {
    setEditingId(null);
    setDraft(blankDraft(activeCategory));
    setShowForm(true);
    setError("");
    setNotice("");
  };

  const startEdit = (record: CrmSalesRecord) => {
    setEditingId(record.id);
    setDraft({ ...blankDraft(activeCategory), ...record.values });
    setShowForm(true);
    setError("");
    setNotice("");
  };

  const saveRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const recordId = editingId;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/crm-sales", {
        method: recordId === null ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(recordId === null ? {} : { id: recordId }), category: activeCategory, values: draft }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = data && typeof data === "object" && "error" in data ? String(data.error) : "CRM & Sales record could not be saved.";
        throw new Error(message);
      }
      if (!isCrmSalesRecord(data)) throw new Error("CRM & Sales API returned an invalid saved record.");
      setRecords((current) => recordId === null
        ? [data, ...current.filter((record) => record.id !== data.id)]
        : current.map((record) => record.id === data.id ? data : record));
      setShowForm(false);
      setEditingId(null);
      setDraft(blankDraft(activeCategory));
      setNotice(recordId === null ? "Record created successfully." : "Record updated successfully.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "CRM & Sales record could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const deleteRecord = async (record: CrmSalesRecord) => {
    if (!window.confirm(`Delete this ${section.title.toLowerCase()} record? This cannot be undone.`)) return;
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/crm-sales", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: record.id }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = data && typeof data === "object" && "error" in data ? String(data.error) : "CRM & Sales record could not be deleted.";
        throw new Error(message);
      }
      setRecords((current) => current.filter((entry) => entry.id !== record.id));
      setNotice("Record deleted.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "CRM & Sales record could not be deleted.");
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/" className="text-xs font-semibold text-amber-700 hover:text-amber-800">← Dashboard</Link>
            <h1 className="mt-2 text-2xl font-bold md:text-3xl">CRM &amp; Sales</h1>
            <p className="mt-1 text-sm text-slate-500">Build relationships, progress opportunities, and convert prospects into orders.</p>
          </div>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800">Sales workspace</span>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-6 p-5 md:p-8">
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="CRM and sales overview">
          {[
            { label: "Total leads", value: String(records.filter((record) => record.category === "leads").length), detail: "Prospects in the system" },
            { label: "Follow-ups due", value: String(followUpsDue), detail: "Due today or earlier" },
            { label: "Active pipeline", value: String(activeOpportunities.length), detail: `₹${pipelineValue.toLocaleString("en-IN")} potential value` },
            { label: "Open tenders", value: String(openTenders), detail: "In progress or under review" },
          ].map((metric) => (
            <div key={metric.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{metric.label}</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{metric.value}</p>
              <p className="mt-1 text-xs text-slate-500">{metric.detail}</p>
            </div>
          ))}
        </section>

        <section aria-labelledby="crm-sections-title">
          <div className="mb-3">
            <h2 id="crm-sections-title" className="text-lg font-bold">Sales workflows</h2>
            <p className="mt-1 text-sm text-slate-500">Select a workflow to view and manage its records.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {CRM_SALES_CATEGORIES.map((category) => {
              const card = CRM_SALES_SECTIONS[category];
              const active = activeCategory === category;
              return (
                <button
                  type="button"
                  key={category}
                  aria-pressed={active}
                  onClick={() => selectCategory(category)}
                  className={`rounded-xl border p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md ${active ? "border-blue-400 bg-blue-50 shadow-sm" : "border-slate-200 bg-white hover:border-slate-300"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-lg font-bold text-slate-700" aria-hidden="true">{card.icon}</span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{records.filter((record) => record.category === category).length}</span>
                  </div>
                  <h3 className="mt-3 font-bold">{card.title}</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">{card.description}</p>
                </button>
              );
            })}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-labelledby="crm-records-title">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-200 p-5 md:flex-row md:items-center md:px-6">
            <div>
              <h2 id="crm-records-title" className="text-lg font-bold">{section.title}</h2>
              <p className="mt-1 text-sm text-slate-500">{section.description}</p>
            </div>
            <button type="button" onClick={startCreate} className="rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800">
              + Add record
            </button>
          </div>

          {error && <div role="alert" className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 md:mx-6">{error}</div>}
          {notice && <div role="status" className="mx-5 mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 md:mx-6">{notice}</div>}

          {showForm && (
            <form onSubmit={saveRecord} className="border-b border-slate-200 bg-slate-50 p-5 md:px-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h3 className="font-bold">{editingId === null ? "Create record" : "Edit record"}</h3>
                <button type="button" onClick={() => setShowForm(false)} className="text-sm font-semibold text-slate-500 hover:text-slate-800">Cancel</button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {section.fields.map((field) => (
                  <label key={field.key} className={`block text-sm font-medium text-slate-700 ${field.type === "textarea" ? "sm:col-span-2 lg:col-span-3" : ""}`}>
                    {field.label}{field.required && <span className="ml-1 text-red-600" aria-hidden="true">*</span>}
                    {field.type === "select" ? (
                      <select
                        required={field.required}
                        value={draft[field.key] ?? ""}
                        onChange={(event) => setDraft((current) => ({ ...current, [field.key]: event.target.value }))}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      >
                        <option value="">Select {field.label.toLowerCase()}</option>
                        {field.options?.map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    ) : field.type === "textarea" ? (
                      <textarea
                        required={field.required}
                        value={draft[field.key] ?? ""}
                        onChange={(event) => setDraft((current) => ({ ...current, [field.key]: event.target.value }))}
                        placeholder={field.placeholder}
                        rows={3}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                    ) : (
                      <input
                        required={field.required}
                        type={field.type}
                        min={field.type === "number" ? "0" : undefined}
                        max={["probability", "commissionRate"].includes(field.key) ? "100" : undefined}
                        step={field.type === "number" ? "0.01" : undefined}
                        value={draft[field.key] ?? ""}
                        onChange={(event) => setDraft((current) => ({ ...current, [field.key]: event.target.value }))}
                        placeholder={field.placeholder}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                    )}
                  </label>
                ))}
              </div>
              <div className="mt-5 flex justify-end">
                <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
                  {saving ? "Saving…" : editingId === null ? "Save record" : "Update record"}
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-col gap-3 p-5 md:flex-row md:items-center md:justify-between md:px-6">
            <p className="text-sm text-slate-500">{sectionRecords.length} {sectionRecords.length === 1 ? "record" : "records"}</p>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search records…"
              aria-label={`Search ${section.title.toLowerCase()}`}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500 sm:max-w-xs"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  {section.tableFields.map((key) => {
                    const field = section.fields.find((item) => item.key === key);
                    return <th key={key} scope="col" className="px-4 py-3 font-semibold first:pl-6">{field?.label ?? key}</th>;
                  })}
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={section.tableFields.length + 1} className="px-6 py-12 text-center text-slate-500">Loading CRM &amp; Sales records…</td></tr>
                ) : filteredRecords.length === 0 ? (
                  <tr><td colSpan={section.tableFields.length + 1} className="px-6 py-12 text-center text-slate-500">{search ? "No records match your search." : "No records yet. Add a record to start this workflow."}</td></tr>
                ) : filteredRecords.map((record) => (
                  <tr key={record.id} className="hover:bg-slate-50">
                    {section.tableFields.map((key) => (
                      <td key={key} className="max-w-64 px-4 py-3 text-slate-700 first:pl-6">
                        {displayValue(section.fields.find((field) => field.key === key), record.values[key])}
                      </td>
                    ))}
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-3">
                        <button type="button" onClick={() => startEdit(record)} className="font-semibold text-blue-700 hover:text-blue-900">Edit</button>
                        <button type="button" onClick={() => void deleteRecord(record)} className="font-semibold text-red-700 hover:text-red-900">Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-400 md:px-6">Changes are saved to the CRM &amp; Sales records store.</div>
        </section>
      </div>
    </main>
  );
}
