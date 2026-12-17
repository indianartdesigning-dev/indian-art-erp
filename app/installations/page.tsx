"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import { clearReferenceFetchCache } from "@/lib/reference-fetch-cache";
import {
  INSTALLATION_MEDIA_FIELDS,
  type InstallationConnectivity,
  type InstallationMedia,
  type InstallationMediaField,
  type InstallationOperationalStatus,
  type InstallationPixelPitch,
  type InstallationScreenType,
  type InstallationServiceAccess,
  type ScreenInstallationRecord,
} from "@/lib/types/installation";
import type { PublicInstallationUser, InstallationRole } from "@/lib/types/installation-user";
import type { WorkerModuleId } from "@/lib/types/worker-access";
import { downloadInstallationPdf } from "@/lib/installation-pdf";

type Draft = Omit<ScreenInstallationRecord, "id" | "createdAt" | "updatedAt" | InstallationMediaField>;
type RecordSubmission = Omit<ScreenInstallationRecord, InstallationMediaField> & Record<InstallationMediaField, InstallationMedia | null>;

const mediaLabels: Record<InstallationMediaField, string> = {
  dayViewPhoto: "Day View Photo",
  nightViewPhoto: "Night View Photo",
  wiringSmpsBoxPhoto: "Internal Wiring & SMPS Box Photo",
  signedHandoverCertificate: "Signed Handover Certificate",
};

const screenTypes: InstallationScreenType[] = ["Outdoor Waterproof", "Indoor", "Standee Kiosk"];
const pixelPitches: InstallationPixelPitch[] = ["P2", "P2.5", "P3", "P4", "P5", "P10"];
const serviceAccessTypes: InstallationServiceAccess[] = ["Front Serviceable (Magnetic)", "Rear Serviceable"];
const connectivityTypes: InstallationConnectivity[] = ["4G SIM", "Wi-Fi"];
const inputClass = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";
const labelClass = "block text-sm font-medium text-slate-700";

function blankDraft(): Draft {
  return {
    screenUniqueId: "",
    bankClientName: "",
    branchName: "",
    installationLocation: "",
    contactPersonName: "",
    contactPersonDesignation: "",
    contactPersonMobile: "",
    googleMapsLink: "",
    screenType: "Outdoor Waterproof",
    pixelPitch: "P4",
    dimensionsHeight: "",
    dimensionsWidth: "",
    cabinetCount: 0,
    totalModulesCount: 0,
    smpsMakeModel: "",
    totalSmpsCount: 0,
    loadMappingDetails: "",
    mainAcMcbRating: "",
    earthNeutralVoltage: "",
    sendingCardCloudPlayerModel: "",
    receivingCardsModel: "",
    receivingCardsCount: 0,
    cloudTerminalIdIp: "",
    connectivityType: "4G SIM",
    connectivityDetails: "",
    serviceAccessType: "Front Serviceable (Magnetic)",
    mountingHeight: "",
    lockKeyLocation: "",
    ledModuleBatchLotNumber: "",
    onSiteSparesSummary: "",
    scheduledDate: "",
    assignedEngineer: "",
    operationalStatus: "Planned",
  };
}

function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`${labelClass}${wide ? " sm:col-span-2" : ""}`}><span>{label}</span>{children}</label>;
}

function TextField({ value, onChange, required = false, type = "text", placeholder }: {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  type?: string;
  placeholder?: string;
}) {
  return <input className={inputClass} value={value} onChange={(event) => onChange(event.target.value)} required={required} type={type} placeholder={placeholder} />;
}

function SelectField<T extends string>({ value, options, onChange }: { value: T; options: readonly T[]; onChange: (value: T) => void }) {
  return <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value as T)}>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select>;
}

function MediaLink({ media, title }: { media?: InstallationMedia; title: string }) {
  if (!media) return <div className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-400">{title}: Not uploaded</div>;
  return (
    <a href={media.url} target="_blank" rel="noreferrer" className="group block overflow-hidden rounded-lg border border-slate-200 bg-white">
      {media.contentType.startsWith("image/") ? <Image src={media.url} alt={title} width={640} height={360} unoptimized className="h-40 w-full bg-slate-100 object-cover transition group-hover:opacity-90" /> : <div className="flex h-40 items-center justify-center bg-slate-50 text-4xl">📄</div>}
      <div className="p-3"><p className="truncate text-sm font-semibold text-indigo-800">{title}</p><p className="mt-1 truncate text-xs text-slate-500">{media.fileName}</p></div>
    </a>
  );
}

export default function InstallationsPage() {
  const router = useRouter();
  const [records, setRecords] = useState<ScreenInstallationRecord[]>([]);
  const [role, setRole] = useState<InstallationRole | null>(null);
  const [workerPermissions, setWorkerPermissions] = useState<WorkerModuleId[]>([]);
  const [currentUser, setCurrentUser] = useState("");
  const [superOwner, setSuperOwner] = useState(false);
  const [users, setUsers] = useState<PublicInstallationUser[]>([]);
  const [technicianName, setTechnicianName] = useState("");
  const [newPin, setNewPin] = useState("");
  const [userAction, setUserAction] = useState(false);
  const [adminPin, setAdminPin] = useState("");
  const [confirmAdminPin, setConfirmAdminPin] = useState("");
  const [adminPinAction, setAdminPinAction] = useState(false);
  const [pdfId, setPdfId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ScreenInstallationRecord | null>(null);
  const [selected, setSelected] = useState<ScreenInstallationRecord | null>(null);
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [files, setFiles] = useState<Partial<Record<InstallationMediaField, File>>>({});
  const [removedMedia, setRemovedMedia] = useState<Set<InstallationMediaField>>(new Set());

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/installations", { cache: "no-store" });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "Installation records could not be loaded.");
      if (!Array.isArray(data)) throw new Error("Installation API returned an invalid response.");
      setRecords(data as ScreenInstallationRecord[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Installation records could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    const response = await fetch("/api/auth/users", { cache: "no-store" });
    const data: unknown = await response.json();
    if (!response.ok) throw new Error(typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "PIN accounts could not be loaded.");
    if (!Array.isArray(data)) throw new Error("PIN account API returned an invalid response.");
    setUsers(data as PublicInstallationUser[]);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const sessionResponse = await fetch("/api/auth", { cache: "no-store" });
        const sessionData: unknown = await sessionResponse.json();
        if (!sessionResponse.ok || typeof sessionData !== "object" || sessionData === null || !("user" in sessionData)
          || typeof sessionData.user !== "object" || sessionData.user === null
          || !("role" in sessionData.user) || !("name" in sessionData.user)) throw new Error("An active installation PIN is required.");
        const activeRole = sessionData.user.role;
        if (activeRole !== "admin" && activeRole !== "field_technician" && activeRole !== "worker") throw new Error("The active account has no installation access role.");
        if (active) {
          setRole(activeRole);
          setCurrentUser(String(sessionData.user.name));
          setSuperOwner("superOwner" in sessionData.user && sessionData.user.superOwner === true);
          if (activeRole === "worker" && "permissions" in sessionData.user && Array.isArray(sessionData.user.permissions)) {
            setWorkerPermissions(sessionData.user.permissions.filter((permission): permission is WorkerModuleId => typeof permission === "string"));
          }
        }
        const recordsResponse = await fetch("/api/installations", { cache: "no-store" });
        const recordsData: unknown = await recordsResponse.json();
        if (!recordsResponse.ok) throw new Error(typeof recordsData === "object" && recordsData !== null && "error" in recordsData && typeof recordsData.error === "string" ? recordsData.error : "Installation records could not be loaded.");
        if (!Array.isArray(recordsData)) throw new Error("Installation API returned an invalid response.");
        if (active) setRecords(recordsData as ScreenInstallationRecord[]);
        if (activeRole === "admin") await loadUsers();
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Installation records could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [loadUsers]);

  const filteredRecords = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return records;
    return records.filter((record) => `${record.screenUniqueId} ${record.bankClientName} ${record.branchName} ${record.installationLocation} ${record.contactPersonName} ${record.pixelPitch}`.toLowerCase().includes(search));
  }, [query, records]);

  const updateDraft = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));

  const openCreate = () => {
    setEditing(null);
    setDraft(blankDraft());
    setFiles({});
    setRemovedMedia(new Set());
    setError("");
    setNotice("");
    setModalOpen(true);
  };

  const openEdit = (record: ScreenInstallationRecord) => {
    const excludedFields = ["id", "createdAt", "updatedAt", ...INSTALLATION_MEDIA_FIELDS];
    const recordDraft = { ...blankDraft(), ...Object.fromEntries(Object.entries(record).filter(([key]) => !excludedFields.includes(key))) } as Draft;
    setEditing(record);
    setDraft(recordDraft);
    setFiles({});
    setRemovedMedia(new Set());
    setError("");
    setNotice("");
    setModalOpen(true);
  };

  const onFileChange = (field: InstallationMediaField, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError(`${mediaLabels[field]} must be 8 MB or smaller.`);
      event.target.value = "";
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type)) {
      setError(`${mediaLabels[field]} must be a JPG, PNG, WebP or PDF file.`);
      event.target.value = "";
      return;
    }
    setError("");
    setFiles((current) => ({ ...current, [field]: file }));
    setRemovedMedia((current) => {
      const next = new Set(current);
      next.delete(field);
      return next;
    });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const editingRecord = editing;
    setSaving(true);
    setError("");
    setNotice("");
    const media: Record<InstallationMediaField, InstallationMedia | null> = Object.fromEntries(
      INSTALLATION_MEDIA_FIELDS.map((field) => [field, removedMedia.has(field) ? null : editing?.[field] ?? null]),
    ) as Record<InstallationMediaField, InstallationMedia | null>;
    const record: RecordSubmission = {
      ...draft,
      id: editing?.id ?? crypto.randomUUID(),
      createdAt: editing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...media,
    };
    const formData = new FormData();
    formData.set("record", JSON.stringify(record));
    for (const [field, file] of Object.entries(files)) {
      if (file) formData.set(field, file);
    }
    try {
      const response = await fetch("/api/installations", {
        method: editingRecord ? "PUT" : "POST",
        body: formData,
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "Installation could not be saved.");
      if (!data || typeof data !== "object" || !("id" in data) || typeof data.id !== "string"
        || !("screenUniqueId" in data) || typeof data.screenUniqueId !== "string"
        || !("createdAt" in data) || typeof data.createdAt !== "string"
        || !("updatedAt" in data) || typeof data.updatedAt !== "string") {
        throw new Error("Installation API returned an invalid saved record.");
      }
      const savedRecord = data as ScreenInstallationRecord;
      setRecords((current) => editingRecord
        ? current.map((item) => item.id === savedRecord.id ? savedRecord : item)
        : [savedRecord, ...current.filter((item) => item.id !== savedRecord.id)]);
      setSelected((current) => current?.id === savedRecord.id ? savedRecord : current);
      setModalOpen(false);
      setEditing(null);
      setDraft(blankDraft());
      setFiles({});
      setRemovedMedia(new Set());
      setNotice(editingRecord ? "Installation record updated." : "Installation record created.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Installation could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const deleteRecord = async (record: ScreenInstallationRecord) => {
    if (!window.confirm(`Delete installation ${record.screenUniqueId} at ${record.branchName}? This also removes its uploaded media.`)) return;
    setError("");
    try {
      const response = await fetch(`/api/installations?id=${encodeURIComponent(record.id)}`, { method: "DELETE" });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "Installation could not be deleted.");
      if (selected?.id === record.id) setSelected(null);
      await loadRecords();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Installation could not be deleted.");
    }
  };

  const downloadPdf = async (record: ScreenInstallationRecord) => {
    setPdfId(record.id);
    setError("");
    try {
      await downloadInstallationPdf(record);
    } catch (pdfError) {
      setError(pdfError instanceof Error ? pdfError.message : "Installation report could not be generated.");
    } finally {
      setPdfId("");
    }
  };

  const createTechnicianPin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUserAction(true);
    setError("");
    setNewPin("");
    try {
      const response = await fetch("/api/auth/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: technicianName }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "Technician PIN could not be created.");
      if (typeof data !== "object" || data === null || !("pin" in data) || typeof data.pin !== "string" || !("user" in data)) throw new Error("PIN account API returned an invalid response.");
      setNewPin(data.pin);
      setTechnicianName("");
      await loadUsers();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Technician PIN could not be created.");
    } finally {
      setUserAction(false);
    }
  };

  const toggleTechnician = async (user: PublicInstallationUser) => {
    setUserAction(true);
    setError("");
    try {
      const response = await fetch("/api/auth/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: user.id, active: !user.active }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "PIN account could not be updated.");
      await loadUsers();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "PIN account could not be updated.");
    } finally {
      setUserAction(false);
    }
  };

  const deleteTechnician = async (user: PublicInstallationUser) => {
    if (!window.confirm(`Permanently delete the PIN account for ${user.name}?`)) return;
    setUserAction(true);
    setError("");
    try {
      const response = await fetch(`/api/auth/users?id=${encodeURIComponent(user.id)}`, { method: "DELETE" });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "PIN account could not be deleted.");
      await loadUsers();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "PIN account could not be deleted.");
    } finally {
      setUserAction(false);
    }
  };

  const resetAdminPin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (adminPin !== confirmAdminPin) {
      setError("The Admin PIN entries do not match.");
      return;
    }
    setAdminPinAction(true);
    try {
      const response = await fetch("/api/auth/admin-credentials", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: adminPin }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        throw new Error(typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
          ? data.error
          : "The regular Admin PIN could not be reset.");
      }
      setAdminPin("");
      setConfirmAdminPin("");
      setNotice("Regular Admin PIN updated. The Master Owner session remains active.");
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "The regular Admin PIN could not be reset.");
    } finally {
      setAdminPinAction(false);
    }
  };

  const signOut = async () => {
    clearReferenceFetchCache();
    try {
      const response = await fetch("/api/auth", { method: "DELETE" });
      if (!response.ok) throw new Error("Could not sign out.");
      router.replace("/login");
    } catch (logoutError) {
      setError(logoutError instanceof Error ? logoutError.message : "Could not sign out.");
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-5 md:px-8">
          <div>
            {role === "admin" && <Link href="/" className="text-sm font-medium text-indigo-700 hover:underline">← Dashboard</Link>}
            <h1 className="mt-2 text-2xl font-bold md:text-3xl">New Screen Installations</h1>
            <p className="mt-1 text-sm text-slate-500">Installation register, technical checklist and permanent media vault</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-right"><p className="text-sm font-semibold">{currentUser || "Signed in"}</p><p className="text-xs text-slate-500">{role === "admin" ? "Administrator" : role === "worker" ? "Authorized Worker" : "Field Technician"}</p></div>
            {(role !== "worker" || workerPermissions.includes("site-survey")) && <Link href="/site-survey/new" className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-emerald-600">＋ New Site Survey</Link>}
            <button onClick={() => void signOut()} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-50">Sign Out</button>
            {(role === "admin" || role === "worker") && <button onClick={openCreate} className="rounded-lg bg-indigo-700 px-5 py-3 text-sm font-bold text-white shadow hover:bg-indigo-600">＋ Add New Screen Installation</button>}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-7 md:px-8">
        {error && !modalOpen && <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
        {notice && !modalOpen && <div role="status" className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
        {role === "admin" && superOwner && <section className="mb-6 rounded-2xl border border-amber-300 bg-amber-50 p-5 shadow-sm">
          <h2 className="font-bold text-amber-950">Admin Settings · Emergency PIN Reset</h2>
          <p className="mt-1 text-sm text-amber-900">Master Owner access is active. Set a new regular 8-20 digit Admin PIN without the previous PIN.</p>
          <form onSubmit={resetAdminPin} className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">
              New Admin PIN
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{8,20}"
                minLength={8}
                maxLength={20}
                required
                autoComplete="new-password"
                value={adminPin}
                onChange={(event) => setAdminPin(event.target.value.replace(/\D/g, "").slice(0, 20))}
                className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2.5 text-sm tracking-widest outline-none focus:border-amber-600"
                placeholder="8-20 digits"
              />
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Confirm Admin PIN
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]{8,20}"
                minLength={8}
                maxLength={20}
                required
                autoComplete="new-password"
                value={confirmAdminPin}
                onChange={(event) => setConfirmAdminPin(event.target.value.replace(/\D/g, "").slice(0, 20))}
                className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2.5 text-sm tracking-widest outline-none focus:border-amber-600"
                placeholder="Enter PIN again"
              />
            </label>
            <button type="submit" disabled={adminPinAction} className="rounded-lg bg-amber-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-900 disabled:opacity-50 sm:col-span-2 sm:justify-self-start">
              {adminPinAction ? "Updating…" : "Set / Reset Regular Admin PIN"}
            </button>
          </form>
        </section>}
        {role === "admin" && <section className="mb-6 rounded-2xl border border-violet-200 bg-white p-5 shadow-sm">
          <div><h2 className="font-bold">Field Technician PIN Access</h2><p className="mt-1 text-xs text-slate-500">Create PINs for read-only installation access and site-survey submissions. A PIN is displayed only once.</p></div>
          <form onSubmit={createTechnicianPin} className="mt-4 flex flex-wrap gap-2">
            <input value={technicianName} onChange={(event) => setTechnicianName(event.target.value)} maxLength={80} required placeholder="Technician name" aria-label="Technician name" className="min-w-52 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-violet-500" />
            <button type="submit" disabled={userAction} className="rounded-lg bg-violet-700 px-4 py-2 text-sm font-bold text-white hover:bg-violet-600 disabled:opacity-60">{userAction ? "Working…" : "Generate Technician PIN"}</button>
          </form>
          {newPin && <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-900">Copy and securely share this PIN now. It will not be shown again.</p><p className="mt-1 select-all font-mono text-xl font-bold tracking-widest">{newPin}</p></div>}
          <div className="mt-4 divide-y divide-slate-100">
            {users.filter((user) => user.role === "field_technician").length === 0
              ? <p className="py-3 text-sm text-slate-500">No technician PINs have been created.</p>
              : users.filter((user) => user.role === "field_technician").map((user) => <div key={user.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div><p className="text-sm font-semibold">{user.name}</p><p className="text-xs text-slate-500">{user.active ? "Active" : "Deactivated"} · Created {new Date(user.createdAt).toLocaleDateString("en-IN")}</p></div>
                <div className="flex gap-2">
                  <button disabled={userAction} onClick={() => void toggleTechnician(user)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50">{user.active ? "Deactivate" : "Reactivate"}</button>
                  <button disabled={userAction} onClick={() => void deleteTechnician(user)} className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50">Delete PIN</button>
                </div>
              </div>)}
          </div>
        </section>}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <div><p className="font-semibold">Installation Register</p><p className="text-xs text-slate-500">{records.length} screen{records.length === 1 ? "" : "s"} recorded</p></div>
          <input aria-label="Search installations" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search screen, bank, branch or location" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 sm:w-80" />
        </div>

        {loading ? <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading installation records…</div>
          : filteredRecords.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center"><p className="font-semibold">{query ? "No matching installations" : "No screen installations recorded"}</p><p className="mt-1 text-sm text-slate-500">{query ? "Try another search." : "Add the first screen to start its technical register."}</p></div>
            : <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">{filteredRecords.map((record) => (
              <article key={record.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 bg-slate-50 px-5 py-4">
                  <div className="flex items-start justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">{record.screenUniqueId}</p><h2 className="mt-1 text-lg font-bold">{record.branchName}</h2><p className="text-sm text-slate-600">{record.bankClientName}</p></div><span className="rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-bold text-indigo-800">{record.pixelPitch}</span></div>
                </div>
                <div className="space-y-3 p-5 text-sm">
                  <p><span className="text-slate-500">Location:</span> <span className="font-medium">{record.installationLocation}</span></p>
                  <p><span className="text-slate-500">Display:</span> {record.screenType} · {record.dimensionsHeight} × {record.dimensionsWidth} · {record.cabinetCount} cabinets</p>
                  <p><span className="text-slate-500">Modules:</span> {record.totalModulesCount} <span className="text-slate-300">|</span> <span className="text-slate-500">SMPS:</span> {record.totalSmpsCount}</p>
                  <p><span className="text-slate-500">Contact:</span> {record.contactPersonName} · {record.contactPersonMobile}</p>
                  <p><span className="text-slate-500">Schedule:</span> {record.scheduledDate || "Not scheduled"} <span className="text-slate-300">·</span> <span className="text-slate-500">Engineer:</span> {record.assignedEngineer || "Unassigned"}</p>
                  <p><span className="text-slate-500">Project status:</span> <span className="font-medium">{record.operationalStatus || "Planned"}</span></p>
                  <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                    <button onClick={() => setSelected(record)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold hover:bg-slate-50">View Technical Details</button>
                    <button disabled={pdfId === record.id} onClick={() => void downloadPdf(record)} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50">{pdfId === record.id ? "Preparing PDF…" : "⬇ Download PDF"}</button>
                    {(role === "admin" || role === "worker") && <>
                      <button onClick={() => openEdit(record)} className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100">✏️ Edit</button>
                      <button onClick={() => void deleteRecord(record)} className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100">Delete</button>
                    </>}
                  </div>
                </div>
              </article>
            ))}</div>}
      </div>

      {modalOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="installation-form-title">
        <form onSubmit={submit} className="flex max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-7">
            <div><h2 id="installation-form-title" className="text-xl font-bold">{editing ? "Edit Screen Installation" : "Add New Screen Installation"}</h2><p className="text-xs text-slate-500">Complete the technical checklist and upload site records</p></div>
            <button type="button" onClick={() => setModalOpen(false)} aria-label="Close form" className="rounded-lg px-3 py-2 text-xl text-slate-500 hover:bg-slate-100">×</button>
          </div>
          <div className="overflow-y-auto px-5 py-5 sm:px-7">
            {error && <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
            <section className="mb-7">
              <h3 className="mb-3 border-b pb-2 font-bold">1. Site Identification</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Screen Unique ID *"><TextField value={draft.screenUniqueId} onChange={(value) => updateDraft("screenUniqueId", value)} required /></Field>
                <Field label="Bank / Client Name *"><TextField value={draft.bankClientName} onChange={(value) => updateDraft("bankClientName", value)} required /></Field>
                <Field label="Branch *"><TextField value={draft.branchName} onChange={(value) => updateDraft("branchName", value)} required /></Field>
                <Field label="Exact Installation Location *"><TextField value={draft.installationLocation} onChange={(value) => updateDraft("installationLocation", value)} required /></Field>
                <Field label="Contact Person Name *"><TextField value={draft.contactPersonName} onChange={(value) => updateDraft("contactPersonName", value)} required /></Field>
                <Field label="Contact Person Designation"><TextField value={draft.contactPersonDesignation} onChange={(value) => updateDraft("contactPersonDesignation", value)} /></Field>
                <Field label="Direct Mobile *"><TextField value={draft.contactPersonMobile} onChange={(value) => updateDraft("contactPersonMobile", value)} required type="tel" /></Field>
                <Field label="Google Maps GPS Pin Link" wide><TextField value={draft.googleMapsLink} onChange={(value) => updateDraft("googleMapsLink", value)} type="url" placeholder="https://maps.google.com/…" /></Field>
              </div>
            </section>
            <section className="mb-7">
              <h3 className="mb-3 border-b pb-2 font-bold">2. Schedule &amp; Field Assignment</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Scheduled Installation Date"><TextField value={draft.scheduledDate ?? ""} onChange={(value) => updateDraft("scheduledDate", value)} type="date" /></Field>
                <Field label="Assigned Engineer / Technician"><TextField value={draft.assignedEngineer ?? ""} onChange={(value) => updateDraft("assignedEngineer", value)} placeholder="Engineer or field technician" /></Field>
                <Field label="Project Status">
                  <SelectField
                    value={draft.operationalStatus ?? "Planned"}
                    options={["Planned", "Scheduled", "In Progress", "Commissioned", "Handed Over"] satisfies InstallationOperationalStatus[]}
                    onChange={(value) => updateDraft("operationalStatus", value)}
                  />
                </Field>
              </div>
            </section>
            <section className="mb-7">
              <h3 className="mb-3 border-b pb-2 font-bold">3. Display Hardware</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Screen Type"><SelectField value={draft.screenType} options={screenTypes} onChange={(value) => updateDraft("screenType", value)} /></Field>
                <Field label="Pixel Pitch"><SelectField value={draft.pixelPitch} options={pixelPitches} onChange={(value) => updateDraft("pixelPitch", value)} /></Field>
                <Field label="Height"><TextField value={draft.dimensionsHeight} onChange={(value) => updateDraft("dimensionsHeight", value)} placeholder="e.g. 6 ft" /></Field>
                <Field label="Width"><TextField value={draft.dimensionsWidth} onChange={(value) => updateDraft("dimensionsWidth", value)} placeholder="e.g. 10 ft" /></Field>
                <Field label="Cabinets Count"><TextField value={String(draft.cabinetCount)} onChange={(value) => updateDraft("cabinetCount", Number(value))} type="number" /></Field>
                <Field label="Total Modules Count"><TextField value={String(draft.totalModulesCount)} onChange={(value) => updateDraft("totalModulesCount", Number(value))} type="number" /></Field>
              </div>
            </section>
            <section className="mb-7">
              <h3 className="mb-3 border-b pb-2 font-bold">4. Power & Electrical</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="SMPS Make & Model"><TextField value={draft.smpsMakeModel} onChange={(value) => updateDraft("smpsMakeModel", value)} /></Field>
                <Field label="Total SMPS Count"><TextField value={String(draft.totalSmpsCount)} onChange={(value) => updateDraft("totalSmpsCount", Number(value))} type="number" /></Field>
                <Field label="Load Mapping Details" wide><textarea className={inputClass} rows={2} value={draft.loadMappingDetails} onChange={(event) => updateDraft("loadMappingDetails", event.target.value)} /></Field>
                <Field label="Main AC MCB Rating"><TextField value={draft.mainAcMcbRating} onChange={(value) => updateDraft("mainAcMcbRating", value)} placeholder="e.g. 32A" /></Field>
                <Field label="Earth-to-Neutral (E-N) Voltage"><TextField value={draft.earthNeutralVoltage} onChange={(value) => updateDraft("earthNeutralVoltage", value)} placeholder="e.g. 0.8 V" /></Field>
              </div>
            </section>
            <section className="mb-7">
              <h3 className="mb-3 border-b pb-2 font-bold">5. Controller & Networking</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Sending Card / Cloud Player Model"><TextField value={draft.sendingCardCloudPlayerModel} onChange={(value) => updateDraft("sendingCardCloudPlayerModel", value)} /></Field>
                <Field label="Receiving Cards Model"><TextField value={draft.receivingCardsModel} onChange={(value) => updateDraft("receivingCardsModel", value)} /></Field>
                <Field label="Receiving Cards Count"><TextField value={String(draft.receivingCardsCount)} onChange={(value) => updateDraft("receivingCardsCount", Number(value))} type="number" /></Field>
                <Field label="Cloud Terminal ID / IP Address"><TextField value={draft.cloudTerminalIdIp} onChange={(value) => updateDraft("cloudTerminalIdIp", value)} /></Field>
                <Field label="Connectivity Type"><SelectField value={draft.connectivityType} options={connectivityTypes} onChange={(value) => updateDraft("connectivityType", value)} /></Field>
                <Field label="4G SIM / Wi-Fi Details"><TextField value={draft.connectivityDetails} onChange={(value) => updateDraft("connectivityDetails", value)} /></Field>
              </div>
            </section>
            <section className="mb-7">
              <h3 className="mb-3 border-b pb-2 font-bold">6. Structure & Access</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Service Access Type"><SelectField value={draft.serviceAccessType} options={serviceAccessTypes} onChange={(value) => updateDraft("serviceAccessType", value)} /></Field>
                <Field label="Mounting Height"><TextField value={draft.mountingHeight} onChange={(value) => updateDraft("mountingHeight", value)} placeholder="e.g. 12 ft" /></Field>
                <Field label="Lock & Key Location" wide><TextField value={draft.lockKeyLocation} onChange={(value) => updateDraft("lockKeyLocation", value)} /></Field>
              </div>
            </section>
            <section className="mb-7">
              <h3 className="mb-3 border-b pb-2 font-bold">7. Batch & Spares</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="LED Module Batch / Lot Number"><TextField value={draft.ledModuleBatchLotNumber} onChange={(value) => updateDraft("ledModuleBatchLotNumber", value)} /></Field>
                <Field label="On-Site Spares Available" wide><textarea className={inputClass} rows={2} value={draft.onSiteSparesSummary} onChange={(event) => updateDraft("onSiteSparesSummary", event.target.value)} /></Field>
              </div>
            </section>
            <section>
              <h3 className="mb-3 border-b pb-2 font-bold">8. Media Vault</h3>
              <p className="mb-3 text-xs text-slate-500">JPG, PNG, WebP or PDF · 8 MB maximum per file · saved on the server</p>
              <div className="grid gap-4 sm:grid-cols-2">
                {INSTALLATION_MEDIA_FIELDS.map((field) => {
                  const existing = editing?.[field];
                  return <div key={field} className="rounded-lg border border-slate-200 p-3">
                    <label className={labelClass}>{mediaLabels[field]}<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => onFileChange(field, event)} className="mt-2 block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:font-semibold file:text-indigo-800" /></label>
                    {files[field] && <p className="mt-2 truncate text-xs text-emerald-700">Selected: {files[field]?.name}</p>}
                    {existing && !removedMedia.has(field) && !files[field] && <div className="mt-2 flex items-center justify-between gap-2 text-xs"><a className="truncate text-indigo-700 underline" href={existing.url} target="_blank" rel="noreferrer">Current: {existing.fileName}</a><button type="button" onClick={() => setRemovedMedia((current) => new Set(current).add(field))} className="shrink-0 text-red-700 hover:underline">Remove</button></div>}
                    {existing && removedMedia.has(field) && <button type="button" onClick={() => setRemovedMedia((current) => { const next = new Set(current); next.delete(field); return next; })} className="mt-2 text-xs text-slate-600 underline">Keep existing file</button>}
                  </div>;
                })}
              </div>
            </section>
          </div>
          <div className="flex justify-end gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-7">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-white">Cancel</button>
            <button type="submit" disabled={saving} className="rounded-lg bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-60">{saving ? "Saving…" : editing ? "Save Changes" : "Create Installation"}</button>
          </div>
        </form>
      </div>}

      {selected && <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50" role="dialog" aria-modal="true" aria-labelledby="installation-details-title">
        <section className="flex h-full w-full max-w-3xl flex-col bg-slate-50 shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4 sm:px-7">
            <div><p className="text-xs font-bold uppercase tracking-wide text-indigo-700">{selected.screenUniqueId}</p><h2 id="installation-details-title" className="text-xl font-bold">{selected.branchName} · Technical Details</h2></div>
            <button onClick={() => setSelected(null)} aria-label="Close details" className="rounded-lg px-3 py-2 text-xl text-slate-500 hover:bg-slate-100">×</button>
          </div>
          <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-7">
            <DetailSection title="Site Identification" values={[
              ["Bank / Client", selected.bankClientName], ["Branch", selected.branchName], ["Location", selected.installationLocation],
              ["Contact", `${selected.contactPersonName} · ${selected.contactPersonDesignation} · ${selected.contactPersonMobile}`],
              ["Google Maps", selected.googleMapsLink],
            ]} />
            <DetailSection title="Schedule & Field Assignment" values={[
              ["Scheduled Installation", selected.scheduledDate ?? ""],
              ["Assigned Engineer / Technician", selected.assignedEngineer ?? ""],
              ["Project Status", selected.operationalStatus ?? "Planned"],
            ]} />
            {selected.googleMapsLink && <a href={selected.googleMapsLink} target="_blank" rel="noreferrer" className="inline-flex rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800">Open GPS Pin ↗</a>}
            <DetailSection title="Display Hardware" values={[
              ["Screen Type", selected.screenType], ["Pixel Pitch", selected.pixelPitch], ["Dimensions (H × W)", `${selected.dimensionsHeight} × ${selected.dimensionsWidth}`],
              ["Cabinets", String(selected.cabinetCount)], ["Total Modules", String(selected.totalModulesCount)],
            ]} />
            <DetailSection title="Power & Electrical" values={[
              ["SMPS Make / Model", selected.smpsMakeModel], ["Total SMPS", String(selected.totalSmpsCount)], ["Load Mapping", selected.loadMappingDetails],
              ["Main AC MCB", selected.mainAcMcbRating], ["Earth-to-Neutral Voltage", selected.earthNeutralVoltage],
            ]} />
            <DetailSection title="Controller & Networking" values={[
              ["Sending Card / Cloud Player", selected.sendingCardCloudPlayerModel], ["Receiving Cards", `${selected.receivingCardsModel} · ${selected.receivingCardsCount}`],
              ["Cloud Terminal ID / IP", selected.cloudTerminalIdIp], ["Connectivity", `${selected.connectivityType} · ${selected.connectivityDetails}`],
            ]} />
            <DetailSection title="Structure, Access & Spares" values={[
              ["Service Access", selected.serviceAccessType], ["Mounting Height", selected.mountingHeight], ["Lock & Key Location", selected.lockKeyLocation],
              ["Module Batch / Lot", selected.ledModuleBatchLotNumber], ["On-Site Spares", selected.onSiteSparesSummary],
            ]} />
            <section><h3 className="mb-3 font-bold">Media Vault</h3><div className="grid gap-3 sm:grid-cols-2">{INSTALLATION_MEDIA_FIELDS.map((field) => <MediaLink key={field} media={selected[field]} title={mediaLabels[field]} />)}</div></section>
          </div>
          <div className="flex justify-end gap-3 border-t border-slate-200 bg-white p-4">
            <button disabled={pdfId === selected.id} onClick={() => void downloadPdf(selected)} className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50">{pdfId === selected.id ? "Preparing PDF…" : "⬇ Download Installation Report (PDF)"}</button>
            {(role === "admin" || role === "worker") && <button onClick={() => { setSelected(null); openEdit(selected); }} className="rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-600">✏️ Edit Installation</button>}
            <button onClick={() => setSelected(null)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50">Close</button>
          </div>
        </section>
      </div>}
    </main>
  );
}

function DetailSection({ title, values }: { title: string; values: Array<[string, string]> }) {
  return <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="mb-3 font-bold">{title}</h3><dl className="grid gap-3 sm:grid-cols-2">{values.map(([label, value]) => <div key={label}><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</dt><dd className="mt-0.5 break-words text-sm text-slate-800">{value || "—"}</dd></div>)}</dl></section>;
}
