"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { BANK_CONTACT_ROLES, CRM_SALES_CATEGORIES, CRM_SALES_SECTIONS, type BankContact, type BankContactRole, type CrmSalesCategory, type CrmSalesField, type CrmSalesRecord } from "@/lib/crm-sales-types";

type Draft = Record<string, string>;
type ReplacementDraft = { name: string; phone: string; email: string };

function newBankContact(): BankContact {
  return {
    id: crypto.randomUUID(),
    role: "Branch Manager",
    name: "",
    phone: "",
    status: "current",
    updatedAt: new Date().toISOString(),
  };
}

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

function fieldList(names: string[]) {
  return (
    <datalist id="calling-client-options">
      {names.map((name) => <option key={name} value={name} />)}
    </datalist>
  );
}

function formatRemarkStamp(value: string, callerName: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return `· ${callerName}`;
  return `${date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}, ${date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })} · ${callerName}`;
}

function cleanPhone(phone: string) {
  return phone.replace(/[^\d+]/g, "").replace(/^\+/, "");
}

function chronologicalRemarks(record: CrmSalesRecord) {
  return [...(record.remarks ?? [])].sort((a, b) => a.at.localeCompare(b.at));
}

function exportRemarkStamp(value: string, callerName: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return callerName;
  const dateTime = `${date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })} ${date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`;
  return `${dateTime} - ${callerName}`;
}

function statusBadgeClass(status: string) {
  if (status === "Converted to Order" || status === "Interested / Approved") return "bg-emerald-100 text-emerald-800";
  if (status === "Rejected") return "bg-rose-100 text-rose-800";
  if (status === "Not Answering" || status === "Landlord NOC Pending" || status === "Pending with BM") return "bg-amber-100 text-amber-800";
  return "bg-blue-100 text-blue-800";
}

function ContactCell({
  label,
  name,
  phone,
  cleanPhone: normalizedPhone,
}: {
  label: string;
  name?: string;
  phone?: string;
  cleanPhone: string;
}) {
  return (
    <div className="min-w-0 break-words py-1.5 first:pt-0">
      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="font-medium">{name || "—"}</p>
      {phone && <p className="break-all text-[11px] text-slate-600">{phone}</p>}
      {normalizedPhone && (
        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-[10px] font-bold xl:text-[11px]">
          <a className="text-blue-700 hover:underline" href={`tel:${normalizedPhone}`}>Call</a>
          <a className="text-emerald-700 hover:underline" href={`https://wa.me/${normalizedPhone}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
        </div>
      )}
    </div>
  );
}

function BankContactCard({
  contact,
  onSaveReplacement,
}: {
  contact: BankContact;
  onSaveReplacement?: (contact: BankContact, replacement: ReplacementDraft) => Promise<boolean>;
}) {
  const [replacement, setReplacement] = useState<ReplacementDraft>({ name: "", phone: "", email: "" });
  const [showReplacement, setShowReplacement] = useState(false);
  const [savingReplacement, setSavingReplacement] = useState(false);
  const phone = cleanPhone(contact.phone);
  const role = contact.role === "Custom" ? contact.customRoleLabel || "Custom" : contact.role;
  const saveReplacement = async () => {
    if (!onSaveReplacement || !replacement.name.trim() || !replacement.phone.trim()) return;
    setSavingReplacement(true);
    try {
      if (await onSaveReplacement(contact, replacement)) {
        setReplacement({ name: "", phone: "", email: "" });
        setShowReplacement(false);
      }
    } finally {
      setSavingReplacement(false);
    }
  };
  return (
    <div className={`rounded-lg border p-2.5 ${contact.status === "transferred" ? "border-slate-200 bg-slate-50 text-slate-500" : "border-emerald-100 bg-white text-slate-800"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{role}</p>
          <p className="break-words text-sm font-semibold">{contact.name || "Name not recorded"}</p>
          {contact.phone && <p className="break-all text-xs">{contact.phone}</p>}
          {contact.email && <p className="break-all text-xs">{contact.email}</p>}
          {contact.status === "transferred" && contact.transferNote && <p className="mt-1 text-[11px] italic">{contact.transferNote}</p>}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${contact.status === "current" ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}`}>
          {contact.status === "current" ? "Current" : "Transferred / Old"}
        </span>
      </div>
      {(phone || (contact.status === "current" && onSaveReplacement)) && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-bold">
          {phone && <a className="text-blue-700 hover:underline" href={`tel:${phone}`}>Call</a>}
          {phone && <a className="text-emerald-700 hover:underline" href={`https://wa.me/${phone}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
          {contact.status === "current" && onSaveReplacement && (
            <button type="button" onClick={() => setShowReplacement(true)} className="text-slate-600 hover:text-slate-900">Mark Transferred</button>
          )}
        </div>
      )}
      {showReplacement && contact.status === "current" && onSaveReplacement && (
        <div className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3">
          <p className="text-xs font-bold text-emerald-900">New Replacement Contact (Current)</p>
          <p className="mt-0.5 text-[10px] text-emerald-800">Role: {role}</p>
          <div className="mt-2 space-y-2">
            <input required aria-label="New Person Name" value={replacement.name} onChange={(event) => setReplacement((current) => ({ ...current, name: event.target.value }))} placeholder="New Person Name" className="w-full rounded-md border border-emerald-200 bg-white px-2.5 py-2 text-xs" />
            <input required type="tel" aria-label="New Mobile Number" value={replacement.phone} onChange={(event) => setReplacement((current) => ({ ...current, phone: event.target.value }))} placeholder="New Mobile Number" className="w-full rounded-md border border-emerald-200 bg-white px-2.5 py-2 text-xs" />
            <input type="email" aria-label="New Email (optional)" value={replacement.email} onChange={(event) => setReplacement((current) => ({ ...current, email: event.target.value }))} placeholder="New Email (optional)" className="w-full rounded-md border border-emerald-200 bg-white px-2.5 py-2 text-xs" />
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={savingReplacement || !replacement.name.trim() || !replacement.phone.trim()} onClick={() => void saveReplacement()} className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">{savingReplacement ? "Saving…" : "Save Replacement"}</button>
            <button type="button" disabled={savingReplacement} onClick={() => setShowReplacement(false)} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

function bankContactGroups(contacts: BankContact[]) {
  const groups: Array<{ label: string; contacts: BankContact[] }> = BANK_CONTACT_ROLES.filter((role) => role !== "Custom").flatMap((role) => {
    const roleContacts = contacts.filter((contact) => contact.role === role);
    return roleContacts.length ? [{ label: role, contacts: roleContacts }] : [];
  });
  const customRoles = [...new Set(contacts.filter((contact) => contact.role === "Custom").map((contact) => contact.customRoleLabel || "Custom"))];
  for (const roleLabel of customRoles) {
    groups.push({
      label: roleLabel,
      contacts: contacts.filter((contact) => contact.role === "Custom" && (contact.customRoleLabel || "Custom") === roleLabel),
    });
  }
  return groups;
}

function addReplacementContacts(contacts: BankContact[], replacements: Record<string, ReplacementDraft>) {
  const savedAt = new Date().toISOString();
  return contacts.flatMap((contact) => {
    const replacement = replacements[contact.id];
    if (contact.status !== "transferred" || !replacement?.name.trim() || !replacement.phone.trim()) return [contact];
    return [
      contact,
      {
        id: crypto.randomUUID(),
        role: contact.role,
        ...(contact.role === "Custom" ? { customRoleLabel: contact.customRoleLabel } : {}),
        name: replacement.name.trim(),
        phone: replacement.phone.trim(),
        ...(replacement.email.trim() ? { email: replacement.email.trim() } : {}),
        status: "current" as const,
        updatedAt: savedAt,
      },
    ];
  });
}

export default function CrmSalesWorkspace({ workflow }: { workflow?: CrmSalesCategory }) {
  const [records, setRecords] = useState<CrmSalesRecord[]>([]);
  const activeCategory = workflow ?? "leads";
  const [draft, setDraft] = useState<Draft>(() => blankDraft("leads"));
  const [remarkDraft, setRemarkDraft] = useState("");
  const [contactsDraft, setContactsDraft] = useState<BankContact[]>([]);
  const [replacementDrafts, setReplacementDrafts] = useState<Record<string, ReplacementDraft>>({});
  const [clientNames, setClientNames] = useState<string[]>([]);
  const [currentCaller, setCurrentCaller] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [bankFilter, setBankFilter] = useState("");
  const [syncingCalling, setSyncingCalling] = useState(false);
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

  useEffect(() => {
    void fetch("/api/clients", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : [])
      .then((data: unknown) => {
        if (!Array.isArray(data)) return;
        const names = data.flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const client = entry as Record<string, unknown>;
          const name = typeof client.name === "string" ? client.name : typeof client.companyName === "string" ? client.companyName : "";
          return name.trim() ? [name.trim()] : [];
        });
        setClientNames([...new Set(names)].sort((a, b) => a.localeCompare(b)));
      })
      .catch(() => setClientNames([]));
    void fetch("/api/auth", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((data: unknown) => {
        if (!data || typeof data !== "object" || !("user" in data)) return;
        const user = data.user;
        if (user && typeof user === "object" && "name" in user && typeof user.name === "string") setCurrentCaller(user.name);
      })
      .catch(() => setCurrentCaller(""));
  }, []);

  const section = CRM_SALES_SECTIONS[activeCategory];
  const sectionRecords = useMemo(
    () => records.filter((record) => record.category === activeCategory),
    [records, activeCategory],
  );
  const bankCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const record of sectionRecords) {
      const bankName = record.values.bankName?.trim();
      if (bankName) counts.set(bankName, (counts.get(bankName) ?? 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [sectionRecords]);
  const filteredRecords = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matches = sectionRecords.filter((record) => {
      const searchable = [
        ...Object.values(record.values),
        ...(record.remarks ?? []).flatMap((remark) => [remark.text, remark.callerName]),
        ...(record.contacts ?? []).flatMap((contact) => [
          contact.name,
          contact.role,
          contact.customRoleLabel ?? "",
          contact.phone,
          contact.email ?? "",
          contact.transferNote ?? "",
        ]),
      ].join(" ").toLowerCase();
      if (term && !searchable.includes(term)) return false;
      if (activeCategory === "leads" && cityFilter && record.values.cityDistrict !== cityFilter) return false;
      if (activeCategory === "leads" && statusFilter && record.values.resultStatus !== statusFilter) return false;
      if (activeCategory === "bank-contacts" && bankFilter && record.values.bankName !== bankFilter) return false;
      return true;
    });
    if (activeCategory === "bank-contacts") {
      return matches.sort((a, b) =>
        (a.values.bankName ?? "").localeCompare(b.values.bankName ?? "")
        || (a.values.city ?? "").localeCompare(b.values.city ?? "")
        || (a.values.branchName ?? "").localeCompare(b.values.branchName ?? ""),
      );
    }
    return matches;
  }, [sectionRecords, search, cityFilter, statusFilter, bankFilter, activeCategory]);

  const followUpsDue = records.filter((record) =>
    record.category === "leads"
    && record.values.nextFollowUp
    && record.values.nextFollowUp <= new Date().toISOString().slice(0, 10)
    && record.values.resultStatus !== "Converted to Order"
    && record.values.resultStatus !== "Rejected",
  ).length;
  const activeOpportunities = records.filter((record) =>
    record.category === "pipeline" && !["Won", "Lost"].includes(record.values.stage),
  );
  const pipelineValue = activeOpportunities.reduce((total, record) => total + Number(record.values.estimatedValue || 0), 0);
  const openTenders = records.filter((record) =>
    record.category === "tenders" && !["Awarded", "Lost", "Cancelled"].includes(record.values.tenderStage),
  ).length;

  const startCreate = () => {
    setEditingId(null);
    setDraft(blankDraft(activeCategory));
    setRemarkDraft("");
    setContactsDraft([]);
    setReplacementDrafts({});
    setShowForm(true);
    setError("");
    setNotice("");
  };

  const startEdit = (record: CrmSalesRecord) => {
    setEditingId(record.id);
    setDraft({ ...blankDraft(activeCategory), ...record.values });
    setRemarkDraft("");
    setContactsDraft((record.contacts ?? []).map((contact) => ({ ...contact })));
    setReplacementDrafts({});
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
        body: JSON.stringify({
          ...(recordId === null ? {} : { id: recordId }),
          category: activeCategory,
          values: draft,
          ...(activeCategory === "leads" ? {
            remarks: recordId === null ? [] : records.find((record) => record.id === recordId)?.remarks ?? [],
            newRemark: remarkDraft.trim(),
          } : {}),
          ...(activeCategory === "bank-contacts" ? { contacts: addReplacementContacts(contactsDraft, replacementDrafts) } : {}),
        }),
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

  const saveReplacementContact = async (record: CrmSalesRecord, contact: BankContact, replacement: ReplacementDraft) => {
    setError("");
    setNotice("");
    try {
      const now = new Date();
      const updatedContact: BankContact = {
        ...contact,
        status: "transferred",
        transferNote: contact.transferNote || `Transferred ${now.toLocaleDateString("en-GB", { month: "short", year: "numeric" })}`,
        updatedAt: now.toISOString(),
      };
      const contacts = addReplacementContacts(
        (record.contacts ?? []).map((entry) => entry.id === contact.id ? updatedContact : entry),
        { [contact.id]: replacement },
      );
      const response = await fetch("/api/crm-sales", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: record.id, category: "bank-contacts", values: record.values, contacts }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = data && typeof data === "object" && "error" in data ? String(data.error) : "Replacement contact could not be saved.";
        throw new Error(message);
      }
      if (!isCrmSalesRecord(data)) throw new Error("CRM & Sales API returned an invalid branch record.");
      setRecords((current) => current.map((entry) => entry.id === data.id ? data : entry));
      setNotice(`${contact.name || "Contact"} marked as transferred and replacement saved.`);
      return true;
    } catch (transferError) {
      setError(transferError instanceof Error ? transferError.message : "Replacement contact could not be saved.");
      return false;
    }
  };

  const syncCallingSheet = async () => {
    setSyncingCalling(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/crm-sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync-calling" }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const message = data && typeof data === "object" && "error" in data ? String(data.error) : "Calling Sheet contacts could not be synced.";
        throw new Error(message);
      }
      if (!data || typeof data !== "object" || !("records" in data) || !Array.isArray(data.records)
        || !data.records.every(isCrmSalesRecord)) throw new Error("CRM & Sales API returned an invalid sync response.");
      const bankRecords = data.records;
      setRecords((current) => [...current.filter((record) => record.category !== "bank-contacts"), ...bankRecords]);
      const branchesAdded = "addedBranches" in data && typeof data.addedBranches === "number" ? data.addedBranches : 0;
      const contactsAdded = "addedContacts" in data && typeof data.addedContacts === "number" ? data.addedContacts : 0;
      setNotice(`Calling Sheet sync complete: ${branchesAdded} branches and ${contactsAdded} contacts added.`);
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : "Calling Sheet contacts could not be synced.");
    } finally {
      setSyncingCalling(false);
    }
  };

  const downloadBankDirectory = (format: "csv" | "xls") => {
    const headers = ["Bank Name", "State", "City", "Branch Name", "Branch Code", "Address", "Role", "Contact Name", "Mobile Number", "Email", "Status", "Transfer Note", "Last Updated"];
    const rows = filteredRecords.flatMap((record) => {
      const contacts = record.contacts?.length ? record.contacts : [null];
      return contacts.map((contact) => [
        record.values.bankName ?? "",
        record.values.state ?? "",
        record.values.city ?? "",
        record.values.branchName ?? "",
        record.values.branchCode ?? "",
        record.values.address ?? "",
        contact ? contact.role === "Custom" ? contact.customRoleLabel ?? "Custom" : contact.role : "",
        contact?.name ?? "",
        contact?.phone ?? "",
        contact?.email ?? "",
        contact ? contact.status === "current" ? "Current" : "Transferred / Old" : "",
        contact?.transferNote ?? "",
        contact?.updatedAt ?? "",
      ]);
    });
    const filename = `bank-contacts-${new Date().toISOString().slice(0, 10)}`;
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
    const html = `<table border="1"><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const url = URL.createObjectURL(new Blob([`\ufeff<html><body>${html}</body></html>`], { type: "application/vnd.ms-excel;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${filename}.xls`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const markDraftContactTransferred = (contact: BankContact) => {
    const now = new Date();
    setContactsDraft((current) => current.map((entry) => entry.id === contact.id ? {
      ...entry,
      status: "transferred",
      transferNote: entry.transferNote || `Transferred ${now.toLocaleDateString("en-GB", { month: "short", year: "numeric" })}`,
      updatedAt: now.toISOString(),
    } : entry));
    setReplacementDrafts((current) => ({
      ...current,
      [contact.id]: current[contact.id] ?? { name: "", phone: "", email: "" },
    }));
  };

  const patchContactDraft = (contactId: string, patch: Partial<BankContact>) => {
    const existing = contactsDraft.find((contact) => contact.id === contactId);
    const changingToTransferred = patch.status === "transferred" && existing?.status !== "transferred";
    const normalizedPatch = changingToTransferred
      ? {
          ...patch,
          transferNote: patch.transferNote || `Transferred ${new Date().toLocaleDateString("en-GB", { month: "short", year: "numeric" })}`,
        }
      : patch;
    setContactsDraft((current) => current.map((contact) => contact.id === contactId
      ? { ...contact, ...normalizedPatch, updatedAt: new Date().toISOString() }
      : contact));
    if (changingToTransferred) {
      setReplacementDrafts((current) => ({
        ...current,
        [contactId]: current[contactId] ?? { name: "", phone: "", email: "" },
      }));
    } else if (patch.status === "current") {
      setReplacementDrafts((current) => {
        const next = { ...current };
        delete next[contactId];
        return next;
      });
    }
  };

  const downloadCallingSheet = (format: "csv" | "xls") => {
    const remarksCount = Math.max(0, ...filteredRecords.map((record) => record.remarks?.length ?? 0));
    const headers = [
      "Sr. No.", "Client Name", "Work / Subject", "State", "City / District", "Branch",
      "Landlord Name", "Landlord Mobile", "BM Name", "BM Mobile",
      "Landlord Discussion / NOC Status", "Next Follow-up Date", "Result / Status",
      "All Remarks (Date & Caller History)",
      ...Array.from({ length: remarksCount }, (_unused, index) => `Remark ${index + 1}`),
    ];
    const rows = filteredRecords.map((record, index) => {
      const remarks = chronologicalRemarks(record);
      const formattedRemarks = remarks.map((remark) => `[${exportRemarkStamp(remark.at, remark.callerName)}]: ${remark.text}`);
      return [
        String(index + 1),
        record.values.clientName ?? "",
        record.values.workSubject ?? "",
        record.values.state ?? "",
        record.values.cityDistrict ?? "",
        record.values.branch ?? "",
        record.values.landlordName ?? "",
        record.values.landlordPhone ?? "",
        record.values.bmName ?? "",
        record.values.bmPhone ?? "",
        record.values.nocStatus ?? "",
        record.values.nextFollowUp ?? "",
        record.values.resultStatus ?? "",
        formattedRemarks.join("\n"),
        ...Array.from({ length: remarksCount }, (_unused, remarkIndex) => formattedRemarks[remarkIndex] ?? ""),
      ];
    });

    if (format === "csv") {
      const csv = [headers, ...rows]
        .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, "\"\"")}"`).join(","))
        .join("\r\n");
      const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `calling-followups-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      return;
    }

    const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const table = `<table border="1"><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td style="white-space:pre-wrap">${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const blob = new Blob([`\ufeff<html><body>${table}</body></html>`], { type: "application/vnd.ms-excel;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `calling-followups-${new Date().toISOString().slice(0, 10)}.xls`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div>
            {!workflow && <Link href="/" className="text-xs font-semibold text-amber-700 hover:text-amber-800">← Dashboard</Link>}
            <h1 className="mt-2 text-2xl font-bold md:text-3xl">{workflow ? section.title : "CRM & Sales"}</h1>
            <p className="mt-1 text-sm text-slate-500">
              {workflow ? section.description : "Build relationships, progress opportunities, and convert prospects into orders."}
            </p>
          </div>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800">
            {workflow ? "Sales workflow" : "Sales workspace"}
          </span>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-6 p-5 md:p-8">
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="CRM and sales overview">
          {[
            { label: "Calling records", value: String(records.filter((record) => record.category === "leads").length), detail: "Bank / branch entries" },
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

        {!workflow && <section aria-labelledby="crm-sections-title">
          <div className="mb-3">
            <h2 id="crm-sections-title" className="text-lg font-bold">Sales workflows</h2>
            <p className="mt-1 text-sm text-slate-500">Select a workflow to view and manage its records.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {CRM_SALES_CATEGORIES.map((category) => {
              const card = CRM_SALES_SECTIONS[category];
              return (
                <Link
                  href={`/crm-sales/${category}`}
                  key={category}
                  className="rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-lg font-bold text-slate-700" aria-hidden="true">{card.icon}</span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{records.filter((record) => record.category === category).length}</span>
                  </div>
                  <h3 className="mt-3 font-bold">{card.title}</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">{card.description}</p>
                </Link>
              );
            })}
          </div>
        </section>}

        {workflow && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-labelledby="crm-records-title">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-200 p-5 md:flex-row md:items-center md:px-6">
            <div>
              <h2 id="crm-records-title" className="text-lg font-bold">{section.title}</h2>
              <p className="mt-1 text-sm text-slate-500">{section.description}</p>
            </div>
            {activeCategory === "bank-contacts" ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void syncCallingSheet()} disabled={syncingCalling} className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-60">
                  {syncingCalling ? "Syncing…" : "Sync from Calling Sheet"}
                </button>
                <button type="button" onClick={() => downloadBankDirectory("xls")} className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-sm font-bold text-emerald-800 hover:bg-emerald-100">Download Excel</button>
                <button type="button" onClick={() => downloadBankDirectory("csv")} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">Download CSV</button>
                <button type="button" onClick={startCreate} className="rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800">+ Add Branch</button>
              </div>
            ) : (
              <button type="button" onClick={startCreate} className="rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800">+ Add record</button>
            )}
          </div>

          {error && <div role="alert" className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 md:mx-6">{error}</div>}
          {notice && <div role="status" className="mx-5 mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 md:mx-6">{notice}</div>}

          {showForm && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
              <form
                onSubmit={saveRecord}
                role="dialog"
                aria-modal="true"
                aria-labelledby="crm-record-form-title"
                className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl md:p-7"
              >
                <div className="mb-4 flex items-center justify-between gap-3">
                  <h3 id="crm-record-form-title" className="font-bold">
                    {activeCategory === "bank-contacts"
                      ? editingId === null ? "Add Branch" : "Edit Branch"
                      : editingId === null ? "Create record" : "Edit record"}
                  </h3>
                  <button type="button" onClick={() => setShowForm(false)} className="text-sm font-semibold text-slate-500 hover:text-slate-800">Cancel</button>
                </div>
                {activeCategory === "bank-contacts" ? (
                  <div className="space-y-5">
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {section.fields.map((field) => (
                        <label key={field.key} className={`block text-sm font-medium text-slate-700 ${field.type === "textarea" ? "sm:col-span-2 lg:col-span-3" : ""}`}>
                          {field.label}{field.required && <span className="ml-1 text-red-600" aria-hidden="true">*</span>}
                          {field.type === "textarea" ? (
                            <textarea required={field.required} value={draft[field.key] ?? ""} onChange={(event) => setDraft((current) => ({ ...current, [field.key]: event.target.value }))} rows={3} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-blue-500" />
                          ) : (
                            <input required={field.required} type="text" value={draft[field.key] ?? ""} onChange={(event) => setDraft((current) => ({ ...current, [field.key]: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-blue-500" />
                          )}
                        </label>
                      ))}
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h4 className="font-bold">Branch contacts</h4>
                          <p className="mt-1 text-xs text-slate-500">Keep current and transferred contacts together to preserve the branch history.</p>
                        </div>
                        <button type="button" onClick={() => setContactsDraft((current) => [...current, newBankContact()])} className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-bold text-white hover:bg-blue-800">+ Add Contact</button>
                      </div>
                      {contactsDraft.length === 0 ? (
                        <p className="mt-4 rounded-lg border border-dashed border-slate-300 bg-white p-4 text-center text-sm text-slate-500">No contacts added yet.</p>
                      ) : (
                        <div className="mt-4 space-y-3">
                          {contactsDraft.map((contact, index) => (
                            <div key={contact.id} className="rounded-xl border border-slate-200 bg-white p-4">
                              <div className="mb-3 flex items-center justify-between gap-3">
                                <p className="text-sm font-bold">Contact {index + 1}</p>
                                <button type="button" onClick={() => setContactsDraft((current) => current.filter((entry) => entry.id !== contact.id))} className="text-xs font-bold text-rose-700 hover:underline">Remove</button>
                              </div>
                              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                <label className="text-xs font-semibold text-slate-600">Role / Category
                                  <select value={contact.role} onChange={(event) => patchContactDraft(contact.id, { role: event.target.value as BankContactRole, customRoleLabel: event.target.value === "Custom" ? contact.customRoleLabel : undefined })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800">
                                    {BANK_CONTACT_ROLES.map((role) => <option key={role} value={role}>{role}</option>)}
                                  </select>
                                </label>
                                {contact.role === "Custom" && <label className="text-xs font-semibold text-slate-600">Custom designation
                                  <input required value={contact.customRoleLabel ?? ""} onChange={(event) => patchContactDraft(contact.id, { customRoleLabel: event.target.value })} placeholder="Regional Officer, IT Head…" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800" />
                                </label>}
                                <label className="text-xs font-semibold text-slate-600">Name
                                  <input value={contact.name} onChange={(event) => patchContactDraft(contact.id, { name: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800" />
                                </label>
                                <label className="text-xs font-semibold text-slate-600">Mobile Number
                                  <input type="tel" value={contact.phone} onChange={(event) => patchContactDraft(contact.id, { phone: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800" />
                                </label>
                                <label className="text-xs font-semibold text-slate-600">Email (optional)
                                  <input type="email" value={contact.email ?? ""} onChange={(event) => patchContactDraft(contact.id, { email: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800" />
                                </label>
                                <label className="text-xs font-semibold text-slate-600">Contact Status
                                  <select value={contact.status} onChange={(event) => patchContactDraft(contact.id, { status: event.target.value as BankContact["status"] })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800">
                                    <option value="current">Current / Active</option>
                                    <option value="transferred">Transferred / Old</option>
                                  </select>
                                </label>
                                {contact.status === "transferred" && <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Transfer note / date
                                  <input value={contact.transferNote ?? ""} onChange={(event) => patchContactDraft(contact.id, { transferNote: event.target.value })} placeholder="Transferred Dec 2026" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-800" />
                                </label>}
                              </div>
                              {contact.status === "transferred" && replacementDrafts[contact.id] && (
                                <div className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3">
                                  <p className="text-xs font-bold text-emerald-900">New Replacement Contact (Current)</p>
                                  <p className="mt-0.5 text-[10px] text-emerald-800">Role: {contact.role === "Custom" ? contact.customRoleLabel || "Custom" : contact.role}</p>
                                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                                    <input required value={replacementDrafts[contact.id].name} onChange={(event) => setReplacementDrafts((current) => ({ ...current, [contact.id]: { ...current[contact.id], name: event.target.value } }))} aria-label="New Person Name" placeholder="New Person Name" className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm" />
                                    <input required type="tel" value={replacementDrafts[contact.id].phone} onChange={(event) => setReplacementDrafts((current) => ({ ...current, [contact.id]: { ...current[contact.id], phone: event.target.value } }))} aria-label="New Mobile Number" placeholder="New Mobile Number" className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm" />
                                    <input type="email" value={replacementDrafts[contact.id].email} onChange={(event) => setReplacementDrafts((current) => ({ ...current, [contact.id]: { ...current[contact.id], email: event.target.value } }))} aria-label="New Email (optional)" placeholder="New Email (optional)" className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm" />
                                  </div>
                                </div>
                              )}
                              {contact.status === "current" && <button type="button" onClick={() => markDraftContactTransferred(contact)} className="mt-3 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">Mark Transferred</button>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : activeCategory === "leads" ? (
                  <div className="space-y-5">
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
                              <option value="">Select status</option>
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
                              list={field.key === "clientName" ? "calling-client-options" : undefined}
                              value={draft[field.key] ?? ""}
                              onChange={(event) => setDraft((current) => ({ ...current, [field.key]: event.target.value }))}
                              placeholder={field.placeholder}
                              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                            />
                          )}
                        </label>
                      ))}
                    </div>
                    {fieldList(clientNames)}
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <h4 className="text-sm font-bold">Calling / follow-up remarks</h4>
                        {editingId !== null && (
                          <span className="rounded-full bg-blue-100 px-2.5 py-1 text-xs font-bold text-blue-800">
                            {(records.find((record) => record.id === editingId)?.remarks?.length ?? 0) + (remarkDraft.trim() ? 1 : 0)} remarks
                          </span>
                        )}
                      </div>
                      {editingId !== null && (records.find((record) => record.id === editingId)?.remarks?.length ?? 0) > 0 && (
                        <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">
                          {[...(records.find((record) => record.id === editingId)?.remarks ?? [])].reverse().map((remark) => (
                            <div key={remark.id} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
                              <p className="font-medium text-slate-800">{remark.text}</p>
                              <p className="mt-1 text-xs text-slate-500">{formatRemarkStamp(remark.at, remark.callerName)}</p>
                            </div>
                          ))}
                        </div>
                      )}
                      <label className="mt-3 block text-sm font-medium text-slate-700">
                        Add dated remark
                        <textarea
                          value={remarkDraft}
                          onChange={(event) => setRemarkDraft(event.target.value)}
                          rows={3}
                          placeholder="Example: Photos shared for design"
                          className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                        />
                      </label>
                      {currentCaller && <p className="mt-2 text-xs text-slate-500">New remarks will be stamped as {currentCaller} with the current date and time.</p>}
                    </div>
                  </div>
                ) : (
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
                )}
                <div className="mt-5 flex justify-end">
                  <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
                    {saving ? "Saving…" : editingId === null ? "Save record" : "Update record"}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="flex flex-col gap-3 p-5 md:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-500">{filteredRecords.length} of {sectionRecords.length} {sectionRecords.length === 1 ? "record" : "records"}</p>
              {activeCategory === "leads" && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => downloadCallingSheet("xls")} className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800 hover:bg-emerald-100">Download Excel</button>
                  <button type="button" onClick={() => downloadCallingSheet("csv")} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">Download CSV</button>
                </div>
              )}
            </div>
            {activeCategory === "bank-contacts" && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter bank contacts by bank">
                <button type="button" onClick={() => setBankFilter("")} aria-pressed={!bankFilter} className={`rounded-full border px-3 py-1.5 text-xs font-bold ${!bankFilter ? "border-blue-700 bg-blue-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
                  All Banks ({sectionRecords.length})
                </button>
                {bankCounts.map(([bankName, count]) => (
                  <button key={bankName} type="button" onClick={() => setBankFilter(bankName)} aria-pressed={bankFilter === bankName} className={`rounded-full border px-3 py-1.5 text-xs font-bold ${bankFilter === bankName ? "border-blue-700 bg-blue-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
                    {bankName} ({count})
                  </button>
                ))}
              </div>
            )}
            <div className={activeCategory === "leads" ? "grid gap-2 md:grid-cols-[minmax(220px,1fr)_180px_220px]" : "grid gap-2"}>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={activeCategory === "bank-contacts" ? "Search bank, state, city, branch/code, person, role or mobile…" : "Search client, city, branch, subject, phone, caller or status…"}
                aria-label={`Search ${section.title.toLowerCase()}`}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
              />
              {activeCategory === "leads" ? (
                <>
                  <select value={cityFilter} onChange={(event) => setCityFilter(event.target.value)} aria-label="Filter by city or district" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                    <option value="">All cities</option>
                    {[...new Set(sectionRecords.map((record) => record.values.cityDistrict).filter(Boolean))].sort().map((city) => <option key={city} value={city}>{city}</option>)}
                  </select>
                  <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by result status" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                    <option value="">All statuses</option>
                    {section.fields.find((field) => field.key === "resultStatus")?.options?.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </>
              ) : null}
            </div>
          </div>

          {activeCategory === "leads" ? (
            <div className="p-3 sm:p-5 md:px-6">
              {loading ? (
                <p className="py-12 text-center text-sm text-slate-500">Loading Calling &amp; Follow-ups…</p>
              ) : filteredRecords.length === 0 ? (
                <p className="py-12 text-center text-sm text-slate-500">{search || cityFilter || statusFilter ? "No records match your filters." : "No calling records yet. Add a record to start."}</p>
              ) : (
                <>
                  <div className="space-y-3 lg:hidden">
                    {filteredRecords.map((record, index) => {
                      const landlordPhone = cleanPhone(record.values.landlordPhone ?? "");
                      const bmPhone = cleanPhone(record.values.bmPhone ?? "");
                      const remarks = chronologicalRemarks(record);
                      const status = record.values.resultStatus || "Pending";
                      return (
                        <article key={record.id} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
                          <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                            <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Sr.</p><p className="mt-1 font-bold">{index + 1}</p></div>
                            <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Client &amp; Location</p><p className="mt-1 font-bold">{record.values.clientName || "—"}</p><p className="break-words text-xs text-slate-600">{[record.values.state, record.values.cityDistrict, record.values.branch].filter(Boolean).join(" · ") || "—"}</p></div>
                            <div className="col-span-2"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Work / Subject</p><p className="mt-1 break-words">{record.values.workSubject || "—"}</p></div>
                            <div className="col-span-2"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Landlord &amp; BM Contacts</p>
                              <div className="mt-1 grid grid-cols-2 gap-3">
                                <ContactCell label="Landlord" name={record.values.landlordName} phone={record.values.landlordPhone} cleanPhone={landlordPhone} />
                                <ContactCell label="BM" name={record.values.bmName} phone={record.values.bmPhone} cleanPhone={bmPhone} />
                              </div>
                            </div>
                            <div className="col-span-2"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Landlord / NOC &amp; Calling Remarks</p>
                              <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{record.values.nocStatus || "No landlord NOC note"}</p>
                              <div className="mt-2 space-y-2">
                                {remarks.length ? remarks.map((remark) => (
                                  <p key={remark.id} className="whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 text-xs text-slate-700">
                                    <span className="font-semibold">[{formatRemarkStamp(remark.at, remark.callerName)}]:</span> {remark.text}
                                  </p>
                                )) : <p className="text-xs text-slate-400">No calling remarks yet.</p>}
                              </div>
                              <button type="button" onClick={() => startEdit(record)} className="mt-2 rounded-lg border border-blue-200 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50">+ Add Remark</button>
                            </div>
                            <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                              <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Next Follow-up</p><p className="mt-1 text-sm">{record.values.nextFollowUp || "—"}</p></div>
                              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusBadgeClass(status)}`}>{status}</span>
                            </div>
                            <div className="col-span-2 flex justify-end gap-3 border-t border-slate-100 pt-3">
                              <button type="button" onClick={() => startEdit(record)} className="rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-bold text-blue-700">Edit</button>
                              <button type="button" onClick={() => void deleteRecord(record)} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700">Delete</button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  <div className="hidden lg:block">
                    <table className="w-full table-fixed border-collapse text-left text-xs xl:text-sm">
                      <colgroup>
                        <col style={{ width: "4%" }} /><col style={{ width: "15%" }} /><col style={{ width: "11%" }} />
                        <col style={{ width: "20%" }} /><col style={{ width: "29%" }} /><col style={{ width: "12%" }} /><col style={{ width: "9%" }} />
                      </colgroup>
                      <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 xl:text-xs">
                        <tr>
                          {["Sr.", "Client & Location", "Work / Subject", "Landlord & BM Contacts", "Landlord / NOC & Calling Remarks", "Next Follow-up & Result", "Actions"].map((label) => (
                            <th key={label} scope="col" className="break-words px-2 py-2 font-semibold">{label}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredRecords.map((record, index) => {
                          const status = record.values.resultStatus || "Pending";
                          return (
                            <tr key={record.id} className="align-top hover:bg-slate-50">
                              <td className="break-words px-2 py-3 text-center font-bold text-slate-500">{index + 1}</td>
                              <td className="break-words px-2 py-3"><p className="font-bold">{record.values.clientName || "—"}</p><p className="mt-1 text-[11px] text-slate-600 xl:text-xs">{[record.values.state, record.values.cityDistrict, record.values.branch].filter(Boolean).join(" · ") || "—"}</p></td>
                              <td className="whitespace-pre-wrap break-words px-2 py-3">{record.values.workSubject || "—"}</td>
                              <td className="break-words px-2 py-3">
                                <ContactCell label="Landlord" name={record.values.landlordName} phone={record.values.landlordPhone} cleanPhone={cleanPhone(record.values.landlordPhone ?? "")} />
                                <ContactCell label="BM" name={record.values.bmName} phone={record.values.bmPhone} cleanPhone={cleanPhone(record.values.bmPhone ?? "")} />
                              </td>
                              <td className="whitespace-pre-wrap break-words px-2 py-3">
                                <p className="text-slate-700">{record.values.nocStatus || <span className="text-slate-400">No landlord NOC note</span>}</p>
                                <div className="mt-2 space-y-1.5">
                                  {chronologicalRemarks(record).length ? chronologicalRemarks(record).map((remark) => (
                                    <p key={remark.id} className="whitespace-pre-wrap break-words rounded bg-slate-50 p-1.5 text-[11px] leading-4 text-slate-700 xl:text-xs">
                                      <span className="font-semibold">[{formatRemarkStamp(remark.at, remark.callerName)}]:</span> {remark.text}
                                    </p>
                                  )) : <p className="text-[11px] text-slate-400">No calling remarks yet.</p>}
                                </div>
                                <button type="button" onClick={() => startEdit(record)} className="mt-2 rounded border border-blue-200 px-2 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-50 xl:text-xs">+ Add Remark</button>
                              </td>
                              <td className="break-words px-2 py-3"><p>{record.values.nextFollowUp || "—"}</p><span className={`mt-2 inline-block max-w-full break-words rounded-full px-2 py-1 text-[10px] font-bold xl:text-xs ${statusBadgeClass(status)}`}>{status}</span></td>
                              <td className="px-2 py-3"><div className="flex flex-col items-start gap-2"><button type="button" onClick={() => startEdit(record)} className="rounded border border-blue-200 px-2 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-50 xl:text-xs">Edit</button><button type="button" onClick={() => void deleteRecord(record)} className="rounded border border-rose-200 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-50 xl:text-xs">Delete</button></div></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          ) : activeCategory === "bank-contacts" ? (
            <div className="space-y-3 p-4 sm:p-5 md:px-6">
              {loading ? (
                <p className="py-12 text-center text-sm text-slate-500">Loading bank branches…</p>
              ) : filteredRecords.length === 0 ? (
                <p className="py-12 text-center text-sm text-slate-500">{search || bankFilter ? "No branches match this bank or search." : "No bank branches yet. Add a branch or sync from the Calling Sheet."}</p>
              ) : filteredRecords.map((record) => {
                const contacts = record.contacts ?? [];
                const groups = bankContactGroups(contacts);
                return (
                  <article key={record.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="min-w-0">
                        <span className="inline-flex max-w-full rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800">{record.values.bankName || "Bank not specified"}</span>
                        <h3 className="mt-2 break-words text-lg font-bold text-slate-900">{record.values.branchName || "Unnamed branch"}{record.values.branchCode ? <span className="ml-2 text-sm font-medium text-slate-500">({record.values.branchCode})</span> : null}</h3>
                        <p className="mt-1 break-words text-sm text-slate-600">{[record.values.state, record.values.city, record.values.address].filter(Boolean).join(" · ") || "Location not recorded"}</p>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <button type="button" onClick={() => startEdit(record)} className="rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50">Edit</button>
                        <button type="button" onClick={() => void deleteRecord(record)} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50">Delete</button>
                      </div>
                    </div>
                    {groups.length === 0 ? (
                      <p className="py-4 text-sm text-slate-500">No contacts saved for this branch.</p>
                    ) : (
                      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {groups.map((group) => {
                          const current = group.contacts.filter((contact) => contact.status === "current");
                          const previous = group.contacts.filter((contact) => contact.status === "transferred");
                          return (
                            <section key={group.label} className="min-w-0 rounded-lg border border-slate-100 bg-slate-50 p-3" aria-label={`${group.label} contacts`}>
                              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">{group.label}</h4>
                              <div className="space-y-2">
                                {current.map((contact) => <BankContactCard key={contact.id} contact={contact} onSaveReplacement={(selected, replacement) => saveReplacementContact(record, selected, replacement)} />)}
                                {previous.length > 0 && (
                                  <div className="space-y-2 border-t border-slate-200 pt-2">
                                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Previous / Transferred (Old)</p>
                                    {previous.map((contact) => <BankContactCard key={contact.id} contact={contact} />)}
                                  </div>
                                )}
                              </div>
                            </section>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>{section.tableFields.map((key) => {
                  const field = section.fields.find((item) => item.key === key);
                  return <th key={key} scope="col" className="px-4 py-3 font-semibold first:pl-6">{field?.label ?? key}</th>;
                })}<th scope="col" className="px-4 py-3 text-right font-semibold">Actions</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? <tr><td colSpan={section.tableFields.length + 1} className="px-6 py-12 text-center text-slate-500">Loading records…</td></tr>
                    : filteredRecords.length === 0 ? <tr><td colSpan={section.tableFields.length + 1} className="px-6 py-12 text-center text-slate-500">No records yet.</td></tr>
                      : filteredRecords.map((record) => <tr key={record.id} className="hover:bg-slate-50">
                        {section.tableFields.map((key) => <td key={key} className="max-w-64 px-4 py-3 text-slate-700 first:pl-6">{displayValue(section.fields.find((field) => field.key === key), record.values[key])}</td>)}
                        <td className="px-4 py-3 text-right"><div className="inline-flex items-center gap-3"><button type="button" onClick={() => startEdit(record)} className="font-semibold text-blue-700 hover:text-blue-900">Edit</button><button type="button" onClick={() => void deleteRecord(record)} className="font-semibold text-red-700 hover:text-red-900">Delete</button></div></td>
                      </tr>)}
                </tbody>
              </table>
            </div>
          )}
          <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-400 md:px-6">Changes are saved to the CRM &amp; Sales records store.</div>
        </section>}
      </div>
    </main>
  );
}
