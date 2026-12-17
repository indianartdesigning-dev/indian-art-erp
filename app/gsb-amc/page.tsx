"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import { clearReferenceFetchCache } from "@/lib/reference-fetch-cache";
import {
  GSB_SLA_RESPONSE_MATRIX,
  type AmcYearStatus,
  type GsbBillingEntry,
  type GsbBillingKind,
  type GsbMaintenanceRecord,
} from "@/lib/types/amc";
import type { AmcDocument } from "@/lib/types/amc";
import type { InstallationRole, PublicInstallationUser } from "@/lib/types/installation-user";

const inputClass = "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-900";
const statusValues: AmcYearStatus[] = ["Upcoming", "Due / Pending", "Billed", "Paid"];

function formatDate(value: string): string {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

function formatMoney(value: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value || 0);
}

function getEffectiveStatus(cycle: GsbBillingEntry): AmcYearStatus {
  if (cycle.status !== "Upcoming" || !cycle.due_date) return cycle.status;
  const due = new Date(`${cycle.due_date}T00:00:00.000Z`).getTime();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due <= today.getTime() + 30 * 86_400_000 ? "Due / Pending" : "Upcoming";
}

function statusLabel(cycle: GsbBillingEntry): string {
  const status = getEffectiveStatus(cycle);
  if (status === "Billed") return `🟢 Billed${cycle.manual_invoice_no ? ` · Inv ${cycle.manual_invoice_no}` : ""}`;
  if (status === "Paid") return "🔵 Paid";
  if (status === "Due / Pending") {
    const due = new Date(`${cycle.due_date}T00:00:00.000Z`).getTime();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return due < today.getTime() ? "🔴 Overdue" : "🟡 Upcoming";
  }
  return "⚪ Upcoming";
}

function statusClass(cycle: GsbBillingEntry): string {
  const status = getEffectiveStatus(cycle);
  if (status === "Billed") return "border-emerald-800 bg-emerald-950/60 text-emerald-200";
  if (status === "Paid") return "border-sky-800 bg-sky-950/60 text-sky-200";
  if (status === "Due / Pending") {
    return statusLabel(cycle).includes("Overdue")
      ? "border-rose-800 bg-rose-950/60 text-rose-200"
      : "border-amber-800 bg-amber-950/60 text-amber-200";
  }
  return "border-slate-700 bg-slate-950/70 text-slate-300";
}

function emptyRecord(): GsbMaintenanceRecord {
  return {
    id: "",
    record_type: "gsb",
    bank_name: "Canara Bank",
    branch_name: "",
    branch_code: "",
    branch_address: "",
    assigned_worker_ids: [],
    screen_location: "",
    contact_no: "",
    bank_section_no: "",
    sanction_gem_no: "",
    contract_start_date: "",
    contract_end_date: "",
    board_area_sq_ft: 0,
    sla_response_matrix: GSB_SLA_RESPONSE_MATRIX,
    monthly_cleaning_cycles: [],
    quarterly_amc_cycles: [],
    service_visit_reports: [],
    field_work_audit: [],
  };
}

function addMonths(value: string, months: number): string {
  if (!value) return "";
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

function createCycles(start: string, end: string, kind: GsbBillingKind): GsbBillingEntry[] {
  const interval = kind === "Monthly Cleaning" ? 1 : 3;
  const rate = kind === "Monthly Cleaning" ? 15 : 10;
  const cycles: GsbBillingEntry[] = [];
  for (let index = 0; index < 120; index += 1) {
    const dueDate = addMonths(start, index * interval);
    if (!dueDate || dueDate >= end) break;
    cycles.push({
      id: `${kind === "Monthly Cleaning" ? "clean" : "amc"}-${dueDate}`,
      kind,
      due_date: dueDate,
      status: "Upcoming",
      manual_invoice_no: "",
      billed_date: "",
      billed_amount_base: 0,
      billed_amount_with_gst: 0,
      remarks: `Rate estimate: ${formatMoney(rate)} × area`,
    });
  }
  return cycles;
}

function errorMessage(value: unknown, fallback: string): string {
  if (typeof value === "object" && value !== null && "error" in value && typeof value.error === "string") return value.error;
  return fallback;
}

function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`block space-y-1.5 ${className}`}><span className="text-xs font-semibold text-slate-300">{label}</span>{children}</label>;
}

function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/80 p-3 backdrop-blur-sm sm:p-6"><section role="dialog" aria-modal="true" aria-label={title} className="my-auto max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl"><div className="mb-4 flex items-center justify-between border-b border-slate-700 pb-3"><h2 className="text-lg font-bold">{title}</h2><button type="button" onClick={onClose} aria-label="Close" className="rounded-lg px-3 py-1.5 text-slate-400 hover:bg-slate-800">✕</button></div>{children}</section></div>;
}

type WorkerTaskCycle = Pick<
  GsbBillingEntry,
  | "id" | "kind" | "due_date" | "field_status" | "field_worker_name" | "field_completed_at"
  | "field_latitude" | "field_longitude" | "field_accuracy_meters" | "field_before_photo"
  | "field_action_photo" | "field_after_photo" | "field_signed_certificate" | "field_repair_checks"
>;
type WorkerTaskBranch = Pick<
  GsbMaintenanceRecord,
  "id" | "bank_name" | "branch_name" | "branch_code" | "branch_address" | "screen_location" | "contact_no" | "board_area_sq_ft"
> & { monthly_cleaning_cycles: WorkerTaskCycle[]; quarterly_amc_cycles: WorkerTaskCycle[] };
type WorkerTask = { record: WorkerTaskBranch; kind: GsbBillingKind; cycle: WorkerTaskCycle };

function stampFieldPhoto(file: File, stamp: string): Promise<File> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Field photo could not be prepared for upload.");
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const height = Math.max(42, Math.round(canvas.width / 24));
        context.fillStyle = "rgba(2, 6, 23, 0.84)";
        context.fillRect(0, canvas.height - height, canvas.width, height);
        context.fillStyle = "#fff";
        context.font = `600 ${Math.max(14, Math.round(canvas.width / 75))}px Arial`;
        context.textBaseline = "middle";
        context.fillText(stamp, 14, canvas.height - height / 2, canvas.width - 28);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          if (!blob) {
            reject(new Error("Field photo could not be stamped."));
            return;
          }
          resolve(new File([blob], `${file.name.replace(/\.[^.]+$/, "")}-gps.jpg`, { type: "image/jpeg" }));
        }, "image/jpeg", 0.88);
      } catch (error) {
        URL.revokeObjectURL(url);
        reject(error);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The selected field photo could not be read."));
    };
    image.src = url;
  });
}

function WorkerTaskForm({
  task, saving, onSave, onCancel,
}: { task: WorkerTask; saving: boolean; onSave: (formData: FormData) => Promise<void>; onCancel: () => void }) {
  const [gps, setGps] = useState<{ latitude: string; longitude: string; accuracy: number } | null>(null);
  const [gpsError, setGpsError] = useState("");
  const [gpsLoading, setGpsLoading] = useState(false);
  const completed = task.cycle.field_status === "Completed";
  const repairChecks = ["Facia change", "LED module change", "Wiring check"];
  const inputStyle = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 file:mr-3 file:rounded-md file:border-0 file:bg-slate-800 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-slate-200";

  const captureGps = () => {
    setGpsError("");
    if (!navigator.geolocation) {
      setGpsError("GPS is not supported on this device.");
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setGps({ latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6), accuracy: Math.round(coords.accuracy) });
        setGpsLoading(false);
      },
      (error) => {
        setGpsError(error.code === error.PERMISSION_DENIED
          ? "Location permission was denied. Allow location access and retry."
          : "Current location could not be read. Move outdoors and retry.");
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setGpsError("");
    if (!gps) {
      setGpsError("Capture a fresh GPS location before submitting field work.");
      return;
    }
    const formElement = event.currentTarget;
    const formData = new FormData(formElement);
    const repairValues = formData.getAll("repairCheck").filter((value): value is string => typeof value === "string");
    const occurredAt = new Date().toISOString();
    const stamp = `${new Date(occurredAt).toLocaleString("en-IN")}  |  GPS ${gps.latitude}, ${gps.longitude}`;
    for (const key of ["before", "after", "action"] as const) {
      const file = formData.get(key);
      if (file instanceof File && file.size > 0) formData.set(key, await stampFieldPhoto(file, stamp));
      else formData.delete(key);
    }
    const certificate = formData.get("certificate");
    if (!(certificate instanceof File) || certificate.size === 0) formData.delete("certificate");
    formData.set("task", JSON.stringify({
      recordId: task.record.id,
      cycleId: task.cycle.id,
      kind: task.kind,
      latitude: gps.latitude,
      longitude: gps.longitude,
      accuracyMeters: gps.accuracy,
      repairChecks: repairValues,
    }));
    await onSave(formData);
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-5">
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
        <p className="font-semibold text-white">{task.record.branch_name} · {task.kind}</p>
        <p className="mt-1 text-xs text-slate-400">Due {formatDate(task.cycle.due_date)} · {completed ? "Edit submitted evidence" : "Pending field work"}</p>
        <button type="button" disabled={gpsLoading} onClick={captureGps} className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-bold text-emerald-200 disabled:opacity-50">{gpsLoading ? "Capturing GPS…" : gps ? `GPS captured · ±${gps.accuracy} m` : "◎ Capture live GPS"}</button>
        {gps && <p className="mt-2 text-xs text-slate-400">{gps.latitude}, {gps.longitude}</p>}
        {gpsError && <p role="alert" className="mt-2 text-xs text-rose-300">{gpsError}</p>}
      </div>
      {task.kind === "Monthly Cleaning" ? <>
        <div className="grid gap-3 sm:grid-cols-2">
          {([
            ["before", "Before-cleaning photo"],
            ["action", "Cleaning in progress photo"],
            ["after", "After-cleaning photo"],
          ] as const).map(([field, label]) => {
            const previous = field === "before" ? task.cycle.field_before_photo : field === "after" ? task.cycle.field_after_photo : task.cycle.field_action_photo;
            return <label key={field} className="block text-xs font-semibold text-slate-300">{label}{!completed && " *"}
              <input className={inputStyle} type="file" name={field} accept="image/jpeg,image/png,image/webp" capture="environment" required={!completed} />
              {previous && <a className="mt-1 inline-block text-emerald-300 underline" href={previous.url} target="_blank" rel="noreferrer">View previous photo</a>}
            </label>;
          })}
        </div>
      </> : <>
        <div className="grid gap-2 sm:grid-cols-3">
          {repairChecks.map((check) => <label key={check} className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/40 p-3 text-xs text-slate-300">
            <input type="checkbox" name="repairCheck" value={check} defaultChecked={task.cycle.field_repair_checks?.includes(check)} className="accent-emerald-400" />{check}
          </label>)}
        </div>
        <label className="block text-xs font-semibold text-slate-300">Maintenance action photo{!completed && " *"}
          <input className={inputStyle} type="file" name="action" accept="image/jpeg,image/png,image/webp" capture="environment" required={!completed} />
          {task.cycle.field_action_photo && <a className="mt-1 inline-block text-emerald-300 underline" href={task.cycle.field_action_photo.url} target="_blank" rel="noreferrer">View previous action photo</a>}
        </label>
      </>}
      <label className="block text-xs font-semibold text-slate-300">Signed & sealed certificate{!completed && " *"}
        <input className={inputStyle} type="file" name="certificate" accept="application/pdf,image/jpeg,image/png,image/webp" required={!completed} />
        {task.cycle.field_signed_certificate && <a className="mt-1 inline-block text-emerald-300 underline" href={task.cycle.field_signed_certificate.url} target="_blank" rel="noreferrer">View previous signed certificate</a>}
      </label>
      {task.kind === "Monthly Cleaning" && <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/20 p-3 text-xs leading-5 text-emerald-100/80">Before, cleaning-in-progress, and after photos are stamped with captured GPS coordinates and the submission time.</div>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-300">Cancel</button>
        <button type="submit" disabled={saving || !gps} className="rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50">{saving ? "Uploading evidence…" : completed ? "Save task updates" : "Submit completed task"}</button>
      </div>
    </form>
  );
}

function WorkerFieldPortal({
  records, workerName, workerPhone, loading, onReload,
}: { records: WorkerTaskBranch[]; workerName: string; workerPhone: string; loading: boolean; onReload: () => Promise<void> }) {
  const router = useRouter();
  const [selectedTask, setSelectedTask] = useState<WorkerTask | null>(null);
  const [savingTask, setSavingTask] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const visibleRecords = records.filter((record) => `${record.branch_name} ${record.branch_code ?? ""} ${record.branch_address ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const allCycles = records.flatMap((record) => [
    ...record.monthly_cleaning_cycles,
    ...record.quarterly_amc_cycles,
  ]);
  const completed = allCycles.filter((cycle) => cycle.field_status === "Completed").length;

  const saveTask = async (formData: FormData) => {
    if (!selectedTask) return;
    setSavingTask(true);
    setError("");
    try {
      const response = await fetch(`/api/gsb-amc/tasks?kind=${encodeURIComponent(selectedTask.kind)}`, { method: "POST", body: formData });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(result, "Field task could not be saved."));
      setSelectedTask(null);
      await onReload();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Field task could not be saved.");
    } finally {
      setSavingTask(false);
    }
  };

  const signOut = async () => {
    setError("");
    clearReferenceFetchCache();
    try {
      const response = await fetch("/api/auth", { method: "DELETE" });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(result, "Sign out could not be completed."));
      router.replace("/login");
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : "Sign out could not be completed.");
    }
  };

  return (
    <main className="min-h-screen bg-[#070b12] px-4 py-6 text-slate-100 sm:px-7">
      <div className="mx-auto max-w-7xl">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div><p className="text-[10px] font-bold uppercase tracking-[0.22em] text-emerald-300">Indian Art ERP · GSB Field Portal</p><h1 className="mt-2 text-2xl font-bold text-white">My branch tasks</h1><p className="mt-1 text-sm text-slate-400">{workerName}{workerPhone ? ` · ${workerPhone}` : ""} · Assigned GSB maintenance</p></div>
          <button type="button" onClick={() => void signOut()} className="rounded-lg border border-slate-700 px-3 py-2 text-sm font-semibold text-slate-300 hover:bg-slate-800">Sign out</button>
        </header>
        {error && <div role="alert" className="mb-5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</div>}
        <section className="mb-5 grid gap-3 sm:grid-cols-3">
          <SummaryCard label="Assigned branches" value={String(records.length)} detail="Visible to this staff account only" />
          <SummaryCard label="Scheduled tasks" value={String(allCycles.length)} detail="Monthly cleaning + quarterly maintenance" />
          <SummaryCard label="Completed tasks" value={String(completed)} detail={`${allCycles.length - completed} pending`} />
        </section>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search assigned branch, code or address" className="min-w-60 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500" />
          {loading && <span className="text-xs text-slate-500">Loading tasks…</span>}
        </div>
        {visibleRecords.length === 0
          ? <div className="rounded-xl border border-dashed border-slate-700 p-10 text-center text-sm text-slate-400">{loading ? "Loading assigned branches…" : records.length ? "No branches match the search." : "No branches have been assigned. Contact your administrator."}</div>
          : <div className="space-y-4">{visibleRecords.map((record) => {
            const branchCycles = [
              ...record.monthly_cleaning_cycles.map((cycle) => ({ kind: "Monthly Cleaning" as const, cycle })),
              ...record.quarterly_amc_cycles.map((cycle) => ({ kind: "Quarterly AMC" as const, cycle })),
            ].sort((a, b) => a.cycle.due_date.localeCompare(b.cycle.due_date));
            const branchDone = branchCycles.filter(({ cycle }) => cycle.field_status === "Completed").length;
            return <article key={record.id} className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
              <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 bg-slate-900 px-5 py-4">
                <div><p className="text-xs font-bold uppercase tracking-wider text-emerald-300">{record.bank_name} · {record.branch_code || "Branch code not set"}</p><h2 className="mt-1 text-lg font-bold text-white">{record.branch_name}</h2><p className="mt-1 text-sm text-slate-400">{record.branch_address || record.screen_location || "Address not recorded"}</p><p className="mt-1 text-xs text-slate-500">Branch contact: {record.contact_no || "—"} · GSB {record.board_area_sq_ft.toLocaleString("en-IN")} sq. ft.</p></div>
                <span className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs font-semibold text-slate-300">{branchDone}/{branchCycles.length} tasks complete</span>
              </header>
              <div className="grid gap-4 p-5 xl:grid-cols-2">
                {(["Monthly Cleaning", "Quarterly AMC"] as const).map((kind) => {
                  const cycles = kind === "Monthly Cleaning" ? record.monthly_cleaning_cycles : record.quarterly_amc_cycles;
                  return <section key={kind} className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
                    <h3 className="mb-3 text-sm font-bold text-slate-200">{kind === "Monthly Cleaning" ? "Monthly GSB cleaning" : "Quarterly repairing & maintenance"}</h3>
                    <div className="space-y-2">
                      {cycles.map((cycle) => <div key={cycle.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2.5">
                        <div><p className="text-sm font-semibold text-slate-200">{formatDate(cycle.due_date)}</p><p className={`mt-0.5 text-xs ${cycle.field_status === "Completed" ? "text-emerald-300" : "text-amber-300"}`}>{cycle.field_status ?? "Pending"}{cycle.field_worker_name ? ` · ${cycle.field_worker_name}` : ""}</p></div>
                        <button type="button" onClick={() => setSelectedTask({ record, kind, cycle })} className={`rounded-lg px-3 py-2 text-xs font-bold ${cycle.field_status === "Completed" ? "border border-slate-700 text-slate-300 hover:bg-slate-800" : "bg-emerald-400 text-slate-950 hover:bg-emerald-300"}`}>{cycle.field_status === "Completed" ? "Edit evidence" : "Complete task"}</button>
                      </div>)}
                      {cycles.length === 0 && <p className="text-xs text-slate-500">No cycles scheduled.</p>}
                    </div>
                  </section>;
                })}
              </div>
            </article>;
          })}</div>}
      </div>
      {selectedTask && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/80 p-3 backdrop-blur-sm sm:p-6">
        <section role="dialog" aria-modal="true" aria-label={`${selectedTask.kind} field evidence`} className="my-auto w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl sm:p-7">
          <div className="mb-5 flex items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-emerald-300">Field task evidence</p><h2 className="mt-1 text-lg font-bold text-white">{selectedTask.record.branch_name}</h2></div><button type="button" onClick={() => setSelectedTask(null)} className="rounded-lg px-3 py-2 text-slate-400 hover:bg-slate-800" aria-label="Close">✕</button></div>
          <WorkerTaskForm task={selectedTask} saving={savingTask} onSave={saveTask} onCancel={() => setSelectedTask(null)} />
        </section>
      </div>}
    </main>
  );
}

export default function GsbAmcPage() {
  const [records, setRecords] = useState<GsbMaintenanceRecord[]>([]);
  const [workerRecords, setWorkerRecords] = useState<WorkerTaskBranch[]>([]);
  const [role, setRole] = useState<InstallationRole | null>(null);
  const [currentUser, setCurrentUser] = useState("");
  const [currentUserPhone, setCurrentUserPhone] = useState("");
  const [workers, setWorkers] = useState<PublicInstallationUser[]>([]);
  const [workerName, setWorkerName] = useState("");
  const [workerPhone, setWorkerPhone] = useState("");
  const [newWorkerPin, setNewWorkerPin] = useState("");
  const [workerAction, setWorkerAction] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [draft, setDraft] = useState<GsbMaintenanceRecord | null>(null);
  const [editing, setEditing] = useState(false);
  const [billing, setBilling] = useState<{ recordId: string; kind: GsbBillingKind; cycleId: string; draft: GsbBillingEntry } | null>(null);
  const [documentsRecordId, setDocumentsRecordId] = useState<string | null>(null);

  const loadWorkers = useCallback(async () => {
    const response = await fetch("/api/auth/users", { cache: "no-store" });
    const data: unknown = await response.json();
    if (!response.ok) throw new Error(errorMessage(data, "GSB staff accounts could not be loaded."));
    if (!Array.isArray(data)) throw new Error("Staff account API returned an invalid response.");
    setWorkers(data as PublicInstallationUser[]);
  }, []);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/gsb-amc", { cache: "no-store" });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(data, "GSB AMC records could not be loaded."));
      if (!Array.isArray(data)) throw new Error("GSB AMC API returned an invalid response.");
      if (role === "gsb_worker" || role === "worker") setWorkerRecords(data as WorkerTaskBranch[]);
      else setRecords(data as GsbMaintenanceRecord[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "GSB AMC records could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [role]);

  const createWorker = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setWorkerAction(true);
    setError("");
    setNewWorkerPin("");
    try {
      const response = await fetch("/api/auth/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: workerName, phone: workerPhone, role: "gsb_worker", assignedBranchIds: [] }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(data, "GSB staff account could not be created."));
      if (typeof data !== "object" || data === null || !("pin" in data) || typeof data.pin !== "string") {
        throw new Error("Staff account API returned an invalid PIN response.");
      }
      setNewWorkerPin(data.pin);
      setWorkerName("");
      setWorkerPhone("");
      await loadWorkers();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "GSB staff account could not be created.");
    } finally {
      setWorkerAction(false);
    }
  };

  const toggleWorker = async (worker: PublicInstallationUser) => {
    setWorkerAction(true);
    setError("");
    try {
      const response = await fetch("/api/auth/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: worker.id, active: !worker.active }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(data, "GSB staff account could not be updated."));
      await loadWorkers();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "GSB staff account could not be updated.");
    } finally {
      setWorkerAction(false);
    }
  };

  useEffect(() => {
    let active = true;
    const loadInitialRecords = async () => {
      try {
        const [response, sessionResponse] = await Promise.all([
          fetch("/api/gsb-amc", { cache: "no-store" }),
          fetch("/api/auth", { cache: "no-store" }),
        ]);
        const [data, sessionData]: [unknown, unknown] = await Promise.all([response.json(), sessionResponse.json()]);
        if (!response.ok) throw new Error(errorMessage(data, "GSB AMC records could not be loaded."));
        if (!Array.isArray(data)) throw new Error("GSB AMC API returned an invalid response.");
        if (!sessionResponse.ok || typeof sessionData !== "object" || sessionData === null || !("user" in sessionData)
          || typeof sessionData.user !== "object" || sessionData.user === null
          || !("role" in sessionData.user) || !("name" in sessionData.user)) throw new Error("A valid field account is required.");
        const signedInRole = sessionData.user.role;
        if (signedInRole !== "admin" && signedInRole !== "gsb_worker" && signedInRole !== "worker") throw new Error("This account cannot access GSB maintenance.");
        if (active) {
          if (signedInRole === "gsb_worker" || signedInRole === "worker") setWorkerRecords(data as WorkerTaskBranch[]);
          else setRecords(data as GsbMaintenanceRecord[]);
          setRole(signedInRole);
          setCurrentUser(String(sessionData.user.name));
          if ("phone" in sessionData.user && typeof sessionData.user.phone === "string") setCurrentUserPhone(sessionData.user.phone);
        }
        if (signedInRole === "admin") await loadWorkers();
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "GSB AMC records could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadInitialRecords();
    return () => { active = false; };
  }, [loadWorkers]);

  const pendingIds = useMemo(() => new Set(records.filter((record) =>
    [...record.monthly_cleaning_cycles, ...record.quarterly_amc_cycles].some((cycle) => getEffectiveStatus(cycle) === "Due / Pending"),
  ).map((record) => record.id)), [records]);
  const fieldTaskStats = useMemo(() => records.reduce((stats, record) => {
    for (const cycle of [...record.monthly_cleaning_cycles, ...record.quarterly_amc_cycles]) {
      if (cycle.field_status === "Completed") stats.completed += 1;
      else stats.pending += 1;
    }
    return stats;
  }, { completed: 0, pending: 0 }), [records]);

  const visibleRecords = useMemo(() => {
    const query = search.trim().toLowerCase();
    return records.filter((record) => (!pendingOnly || pendingIds.has(record.id))
      && (!query || [record.bank_name, record.branch_name, record.branch_code ?? "", record.branch_address ?? "", record.screen_location, record.bank_section_no, record.sanction_gem_no]
        .some((value) => value.toLowerCase().includes(query))));
  }, [pendingIds, pendingOnly, records, search]);

  const openCreate = () => {
    setEditing(false);
    setDraft({ ...emptyRecord(), id: `GSB-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}` });
  };

  const saveRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    if (draft.contract_end_date < draft.contract_start_date) {
      setError("Contract end date must be on or after the contract start date.");
      return;
    }
    const record: GsbMaintenanceRecord = {
      ...draft,
      sla_response_matrix: GSB_SLA_RESPONSE_MATRIX,
      monthly_cleaning_cycles: draft.monthly_cleaning_cycles.length
        ? draft.monthly_cleaning_cycles
        : createCycles(draft.contract_start_date, draft.contract_end_date, "Monthly Cleaning"),
      quarterly_amc_cycles: draft.quarterly_amc_cycles.length
        ? draft.quarterly_amc_cycles
        : createCycles(draft.contract_start_date, draft.contract_end_date, "Quarterly AMC"),
    };
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/gsb-amc", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(data, "GSB contract could not be saved."));
      setDraft(null);
      await loadRecords();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "GSB contract could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const updateRecord = async (record: GsbMaintenanceRecord) => {
    const response = await fetch("/api/gsb-amc", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record),
    });
    const data: unknown = await response.json();
    if (!response.ok) throw new Error(errorMessage(data, "GSB contract could not be updated."));
    await loadRecords();
  };

  const deleteRecord = async (record: GsbMaintenanceRecord) => {
    if (!window.confirm(`Delete the GSB contract for ${record.branch_name}?`)) return;
    setError("");
    try {
      const response = await fetch(`/api/gsb-amc?id=${encodeURIComponent(record.id)}`, { method: "DELETE" });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(data, "GSB contract could not be deleted."));
      await loadRecords();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "GSB contract could not be deleted.");
    }
  };

  const openCycle = (record: GsbMaintenanceRecord, kind: GsbBillingKind, cycle: GsbBillingEntry) => {
    const rate = kind === "Monthly Cleaning" ? 15 : 10;
    const base = record.board_area_sq_ft * rate;
    setBilling({
      recordId: record.id,
      kind,
      cycleId: cycle.id,
      draft: {
        ...cycle,
        status: cycle.status === "Upcoming" ? "Due / Pending" : cycle.status,
        billed_amount_base: cycle.billed_amount_base || base,
        billed_amount_with_gst: cycle.billed_amount_with_gst || Math.round(base * 1.18 * 100) / 100,
      },
    });
  };

  const saveCycle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!billing) return;
    if (billing.draft.status === "Billed" && (!billing.draft.manual_invoice_no.trim() || !billing.draft.billed_date)) {
      setError("Enter the manual invoice number and billed date before marking this cycle as billed.");
      return;
    }
    const record = records.find((item) => item.id === billing.recordId);
    if (!record) return;
    const key = billing.kind === "Monthly Cleaning" ? "monthly_cleaning_cycles" : "quarterly_amc_cycles";
    const updatedCycles = record[key].map((cycle) => cycle.id === billing.cycleId
      ? {
        ...billing.draft,
        payment_received_date: billing.draft.status === "Paid"
          ? billing.draft.payment_received_date || new Date().toISOString().slice(0, 10)
          : "",
      }
      : cycle);
    setSaving(true);
    setError("");
    try {
      await updateRecord({ ...record, [key]: updatedCycles });
      setBilling(null);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Billing cycle could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const uploadDocument = async (event: ChangeEvent<HTMLInputElement>, key: "work_order_file" | "sanction_note_file" | "service_visit_reports") => {
    const file = event.target.files?.[0];
    const record = records.find((item) => item.id === documentsRecordId);
    if (!file || !record) return;
    if (!file.type.startsWith("image/") && file.type !== "application/pdf") {
      setError("Choose a PDF or image document.");
      event.target.value = "";
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError("Each document must be 4 MB or smaller for local JSON storage.");
      event.target.value = "";
      return;
    }
    setUploading(true);
    setError("");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("The selected document could not be read."));
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("The selected document could not be converted."));
        reader.readAsDataURL(file);
      });
      const document: AmcDocument = { name: file.name, dataUrl, uploadedAt: new Date().toISOString() };
      await updateRecord(key === "service_visit_reports"
        ? { ...record, service_visit_reports: [...record.service_visit_reports, document] }
        : { ...record, [key]: document });
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Document upload failed.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  const documentsRecord = records.find((record) => record.id === documentsRecordId);

  if (loading && !role) {
    return <main className="grid min-h-screen place-items-center bg-[#070b12] text-slate-300">Loading GSB field workspace…</main>;
  }
  if (role === "gsb_worker" || role === "worker") {
    return <WorkerFieldPortal records={workerRecords} workerName={currentUser} workerPhone={currentUserPhone} loading={loading} onReload={loadRecords} />;
  }
  if (role !== "admin") {
    return <main className="min-h-screen bg-[#070b12] px-4 py-10 text-slate-100"><p role="alert" className="mx-auto max-w-xl rounded-xl border border-rose-900 bg-rose-950/40 p-4 text-rose-200">{error || "An active administrator account is required to manage GSB maintenance."}</p></main>;
  }

  return (
    <main className="min-h-screen bg-[#070b12] px-3 py-5 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1800px] space-y-5">
        <header className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <div>
            <Link href="/" className="mb-2 inline-flex text-sm font-semibold text-emerald-300 hover:text-emerald-200">← Back to Dashboard</Link>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">💡 GSB Sign Board AMC &amp; Proposal</h1>
            <p className="mt-1 text-sm text-slate-400">Canara Bank Glow Sign Board contracts, monthly cleaning and quarterly AMC billing.</p>
          </div>
          <button onClick={openCreate} className="rounded-lg bg-emerald-400 px-4 py-2.5 text-sm font-bold text-slate-950 shadow hover:bg-emerald-300">＋ Add GSB Proposal / Contract</button>
        </header>

        {error && <div role="alert" className="flex items-center justify-between rounded-xl border border-rose-900 bg-rose-950/40 px-4 py-3 text-sm text-rose-200"><span>{error}</span><button onClick={() => setError("")} className="ml-3 font-bold">Dismiss</button></div>}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <SummaryCard label="GSB Contracts" value={String(records.length)} detail="Proposals and active maintenance agreements" />
          <SummaryCard label="Branches with Bills Due" value={String(pendingIds.size)} detail="Overdue or within 30 days" />
          <SummaryCard label="Scheduled Cycles" value={String(records.reduce((total, record) => total + record.monthly_cleaning_cycles.length + record.quarterly_amc_cycles.length, 0))} detail="Monthly cleaning and quarterly AMC" />
          <SummaryCard label="Field Tasks Pending" value={String(fieldTaskStats.pending)} detail="Monthly cleaning and quarterly maintenance" />
          <SummaryCard label="Field Tasks Completed" value={String(fieldTaskStats.completed)} detail="Evidence submitted by assigned staff" />
        </section>

        <section className="rounded-xl border border-amber-900/60 bg-amber-950/20 p-4">
          <h2 className="font-bold text-amber-200">GSB Service SLA Response Matrix</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {GSB_SLA_RESPONSE_MATRIX.map((sla) => <div key={sla.priority} className="rounded-lg border border-amber-900/60 bg-slate-900 p-3"><p className="font-semibold text-slate-100">{sla.priority === "Critical" ? "Critical / Emergency" : "Standard Service Request"}</p><p className="mt-1 text-sm text-amber-200">Response within <strong>{sla.response_hours} hours</strong></p></div>)}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-4">
            <h2 className="text-lg font-bold">GSB Staff Access</h2>
            <p className="mt-1 text-sm text-slate-400">Create field PIN accounts and deactivate access immediately. Assign staff to branches in each branch contract.</p>
          </div>
          <form onSubmit={(event) => void createWorker(event)} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <input required maxLength={80} value={workerName} onChange={(event) => setWorkerName(event.target.value)} placeholder="Staff name" aria-label="Staff name" className={inputClass} />
            <input maxLength={40} value={workerPhone} onChange={(event) => setWorkerPhone(event.target.value)} placeholder="Contact number" aria-label="Staff contact number" className={inputClass} />
            <button type="submit" disabled={workerAction} className="rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">{workerAction ? "Saving…" : "＋ Create staff account"}</button>
          </form>
          {newWorkerPin && <p role="status" className="mt-3 rounded-lg border border-emerald-800 bg-emerald-950/40 p-3 text-sm text-emerald-200">Staff PIN created: <strong className="font-mono text-lg tracking-widest">{newWorkerPin}</strong> · Share it securely now; it is shown only once.</p>}
          <div className="mt-4 grid gap-2 lg:grid-cols-2">
            {workers.filter((worker) => worker.role === "gsb_worker").map((worker) => {
              const assignedBranches = records.filter((record) => record.assigned_worker_ids?.includes(worker.id));
              return <div key={worker.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                <div><p className="font-semibold">{worker.name} <span className="ml-1 text-xs text-slate-400">{worker.phone || "No phone set"}</span></p><p className="mt-1 text-xs text-slate-400">{assignedBranches.length} assigned branch{assignedBranches.length === 1 ? "" : "es"}{assignedBranches.length > 0 ? ` · ${assignedBranches.map((record) => record.branch_name).join(", ")}` : ""}</p></div>
                <button type="button" disabled={workerAction} onClick={() => void toggleWorker(worker)} className={`rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${worker.active ? "border-rose-900 bg-rose-950/40 text-rose-200" : "border-emerald-900 bg-emerald-950/40 text-emerald-200"}`}>{worker.active ? "Deactivate" : "Activate"}</button>
              </div>;
            })}
            {!workers.some((worker) => worker.role === "gsb_worker") && <p className="text-sm text-slate-500">No staff accounts created yet.</p>}
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3 shadow-sm md:flex-row md:items-center md:justify-between">
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search branch, section number or GeM reference…" className={`${inputClass} max-w-2xl`} />
          <button onClick={() => setPendingOnly((value) => !value)} aria-pressed={pendingOnly} className={`rounded-lg border px-4 py-2 text-sm font-bold ${pendingOnly ? "border-rose-700 bg-rose-800 text-white" : "border-rose-900 bg-rose-950/40 text-rose-200 hover:bg-rose-950/70"}`}>
            {pendingOnly ? "Show All GSB Contracts" : "Show Pending Bills Only"} ({pendingIds.size})
          </button>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3"><div><h2 className="font-bold">Canara Bank Bhubaneswar Circle GSB Register</h2><p className="text-xs text-slate-400">{visibleRecords.length} of {records.length} proposals / contracts · manual bills only</p></div>{loading && <span className="text-xs text-slate-400">Loading…</span>}</div>
          <div className="overflow-x-auto">
            <table className="min-w-[1500px] border-collapse text-left text-xs">
              <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wide text-slate-400"><tr>{["Branch / Contract", "Area", "Monthly Cleaning · ₹15 / sq. ft.", "Quarterly AMC · ₹10 / sq. ft.", "Field Evidence", "Documents & Reports", "Actions"].map((heading) => <th key={heading} className="border-b border-slate-800 px-3 py-3 font-bold">{heading}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-800">
                {visibleRecords.map((record) => <tr key={record.id} className="align-top hover:bg-slate-800/30">
                  <td className="px-3 py-3"><p className="font-bold">{record.branch_name} <span className="text-xs text-slate-400">{record.branch_code || ""}</span></p><p className="text-slate-400">{record.bank_name} · {record.screen_location || "GSB"}</p><p className="mt-1 text-slate-400">{record.branch_address || "Address not recorded"}</p><p className="mt-1 text-slate-400">Section: {record.bank_section_no || "—"} · GeM: {record.sanction_gem_no || "—"}</p><p className="mt-1">{formatDate(record.contract_start_date)} – {formatDate(record.contract_end_date)}</p><p className="mt-1 text-xs text-emerald-300">Staff: {workers.filter((worker) => record.assigned_worker_ids?.includes(worker.id)).map((worker) => worker.name).join(", ") || "Unassigned"}</p></td>
                  <td className="px-3 py-3 whitespace-nowrap">{record.board_area_sq_ft.toLocaleString("en-IN")} sq. ft.</td>
                  {([
                    { kind: "Monthly Cleaning" as const, cycles: record.monthly_cleaning_cycles },
                    { kind: "Quarterly AMC" as const, cycles: record.quarterly_amc_cycles },
                  ]).map(({ kind, cycles }) => <td key={kind} className="max-w-[430px] px-3 py-3"><div className="flex flex-wrap gap-1.5">
                    {cycles.map((cycle) => <button key={cycle.id} onClick={() => openCycle(record, kind, cycle)} title={`Update ${kind} billing`} className={`flex flex-col items-start rounded-lg border px-2 py-1.5 text-left ${statusClass(cycle)}`}><span className="font-bold">{formatDate(cycle.due_date)}</span><span>{statusLabel(cycle)}</span>{cycle.manual_invoice_no && <span>Invoice: {cycle.manual_invoice_no}</span>}</button>)}
                    {!cycles.length && <span className="text-slate-400">No scheduled cycles</span>}
                  </div></td>)}
                  <td className="px-3 py-3">
                    {(() => {
                      const cycles = [...record.monthly_cleaning_cycles, ...record.quarterly_amc_cycles];
                      const done = cycles.filter((cycle) => cycle.field_status === "Completed");
                      return <details>
                        <summary className="cursor-pointer rounded-lg border border-slate-700 bg-slate-950/50 px-2.5 py-2 font-semibold text-slate-200">{done.length}/{cycles.length} complete</summary>
                        <div className="mt-2 max-h-56 space-y-2 overflow-y-auto">
                          {done.map((cycle) => <div key={cycle.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <p className="font-semibold text-emerald-300">{cycle.kind} · {formatDate(cycle.due_date)}</p>
                            <p className="mt-0.5 text-slate-400">{cycle.field_worker_name || "Worker"} · {cycle.field_completed_at ? new Date(cycle.field_completed_at).toLocaleString("en-IN") : "Completion time unavailable"}</p>
                            <div className="mt-1 flex flex-wrap gap-2">
                              {cycle.field_signed_certificate && <a className="text-indigo-300 underline" href={cycle.field_signed_certificate.url} target="_blank" rel="noreferrer">Signed certificate</a>}
                              {cycle.field_before_photo && <a className="text-indigo-300 underline" href={cycle.field_before_photo.url} target="_blank" rel="noreferrer">Before</a>}
                              {cycle.field_action_photo && <a className="text-indigo-300 underline" href={cycle.field_action_photo.url} target="_blank" rel="noreferrer">Action</a>}
                              {cycle.field_after_photo && <a className="text-indigo-300 underline" href={cycle.field_after_photo.url} target="_blank" rel="noreferrer">After</a>}
                            </div>
                          </div>)}
                          {done.length === 0 && <p className="text-slate-500">No completed field tasks.</p>}
                          {record.field_work_audit && record.field_work_audit.length > 0 && <div className="border-t border-slate-800 pt-2">
                            <p className="mb-2 font-semibold text-slate-300">Submission history</p>
                            <div className="space-y-2">
                              {[...record.field_work_audit].reverse().map((event) => <div key={event.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                                <p className="font-semibold text-slate-200">{event.worker_name} · {event.action} {event.cycle_kind}</p>
                                <p className="mt-0.5 text-slate-400">{new Date(event.occurred_at).toLocaleString("en-IN")} · GPS {event.latitude}, {event.longitude}{event.accuracy_meters ? ` · ±${event.accuracy_meters} m` : ""}</p>
                                <div className="mt-1 flex flex-wrap gap-2">{event.evidence_urls?.map((url, index) => <a key={`${event.id}-${url}`} href={url} target="_blank" rel="noreferrer" className="text-indigo-300 underline">Evidence {index + 1}</a>)}</div>
                              </div>)}
                            </div>
                          </div>}
                        </div>
                      </details>;
                    })()}
                  </td>
                  <td className="px-3 py-3"><button onClick={() => setDocumentsRecordId(record.id)} className="rounded-md border border-indigo-800 bg-indigo-950/40 px-2.5 py-1.5 font-semibold text-indigo-200 hover:bg-indigo-900/50">📁 Documents</button><p className="mt-1 text-slate-400">{(record.work_order_file ? 1 : 0) + (record.sanction_note_file ? 1 : 0) + record.service_visit_reports.length} files</p></td>
                  <td className="px-3 py-3"><button onClick={() => { setEditing(true); setDraft({ ...record }); }} className="font-semibold text-indigo-300 hover:underline">Edit</button><button onClick={() => void deleteRecord(record)} className="mt-1 block font-semibold text-rose-300 hover:underline">Delete</button></td>
                </tr>)}
                {!loading && visibleRecords.length === 0 && <tr><td colSpan={7} className="px-4 py-14 text-center text-slate-400">{records.length ? "No contracts match these filters." : "No GSB proposals yet. Add a proposal to schedule billing cycles."}</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

      </div>

      {draft && <Modal title={editing ? "Edit GSB Proposal / Contract" : "New GSB Proposal / Contract"} onClose={() => setDraft(null)}>
        <form onSubmit={saveRecord} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Bank"><input required value={draft.bank_name} onChange={(event) => setDraft({ ...draft, bank_name: event.target.value })} className={inputClass} /></Field>
            <Field label="Branch"><input required value={draft.branch_name} onChange={(event) => setDraft({ ...draft, branch_name: event.target.value })} className={inputClass} /></Field>
            <Field label="Branch Code"><input maxLength={80} value={draft.branch_code ?? ""} onChange={(event) => setDraft({ ...draft, branch_code: event.target.value })} className={inputClass} /></Field>
            <Field label="Branch Address"><textarea rows={2} maxLength={1000} value={draft.branch_address ?? ""} onChange={(event) => setDraft({ ...draft, branch_address: event.target.value })} className={inputClass} /></Field>
            <Field label="GSB Location"><input value={draft.screen_location} onChange={(event) => setDraft({ ...draft, screen_location: event.target.value })} className={inputClass} /></Field>
            <Field label="Contact No"><input value={draft.contact_no} onChange={(event) => setDraft({ ...draft, contact_no: event.target.value })} className={inputClass} /></Field>
            <Field label="Bank Section No"><input value={draft.bank_section_no} onChange={(event) => setDraft({ ...draft, bank_section_no: event.target.value })} className={inputClass} /></Field>
            <Field label="Sanction GeM No"><input value={draft.sanction_gem_no} onChange={(event) => setDraft({ ...draft, sanction_gem_no: event.target.value })} className={inputClass} /></Field>
            <Field label="Contract / Proposal Start"><input required type="date" value={draft.contract_start_date} onChange={(event) => setDraft({ ...draft, contract_start_date: event.target.value })} className={inputClass} /></Field>
            <Field label="Contract End"><input required type="date" min={draft.contract_start_date} value={draft.contract_end_date} onChange={(event) => setDraft({ ...draft, contract_end_date: event.target.value })} className={inputClass} /></Field>
            <Field label="Backlit Board Area (Sq. Ft.)"><input required type="number" min="0.01" step="0.01" value={draft.board_area_sq_ft || ""} onChange={(event) => setDraft({ ...draft, board_area_sq_ft: Number(event.target.value) || 0 })} className={inputClass} /></Field>
          </div>
          <fieldset className="rounded-xl border border-slate-700 p-3">
            <legend className="px-1 text-sm font-bold text-slate-200">Assigned field staff</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {workers.filter((worker) => worker.role === "gsb_worker").map((worker) => {
                const assigned = (draft.assigned_worker_ids ?? []).includes(worker.id);
                return <label key={worker.id} className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/50 p-2 text-sm text-slate-300">
                <input type="checkbox" checked={assigned} disabled={!worker.active && !assigned} onChange={(event) => {
                  const assignments = new Set(draft.assigned_worker_ids ?? []);
                  if (event.target.checked) assignments.add(worker.id);
                  else assignments.delete(worker.id);
                  setDraft({ ...draft, assigned_worker_ids: [...assignments] });
                }} className="accent-emerald-400" />{worker.name}{worker.phone ? ` · ${worker.phone}` : ""}{!worker.active ? " · inactive (unassign only)" : ""}
              </label>;
              })}
              {!workers.some((worker) => worker.role === "gsb_worker" && worker.active) && <p className="text-sm text-slate-500">Create and activate a staff account to assign this branch.</p>}
            </div>
          </fieldset>
          <div className="rounded-xl border border-emerald-900/60 bg-emerald-950/20 p-3 text-sm text-emerald-100"><p>Monthly cleaning estimate: <strong>{formatMoney(draft.board_area_sq_ft * 15)}</strong></p><p>Quarterly AMC estimate: <strong>{formatMoney(draft.board_area_sq_ft * 10)}</strong></p><p className="mt-1 text-xs text-emerald-200/80">Billing cycles are generated for the service period. Invoice references and billing dates are entered manually.</p></div>
          <div className="rounded-xl border border-slate-700 p-3"><h3 className="font-bold">SLA Response Matrix</h3><p className="mt-1 text-sm text-slate-400">Critical: 24 hours · Standard: 48 hours</p></div>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDraft(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-300">Cancel</button><button disabled={saving} className="rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">{saving ? "Saving…" : "Save Contract"}</button></div>
        </form>
      </Modal>}

      {billing && (() => {
        const record = records.find((item) => item.id === billing.recordId);
        if (!record) return null;
        const rate = billing.kind === "Monthly Cleaning" ? 15 : 10;
        return <Modal title={`Update ${billing.kind} Bill`} onClose={() => setBilling(null)}>
          <form onSubmit={saveCycle} className="space-y-4">
            <p className="text-sm font-semibold">{record.branch_name} · Due {formatDate(billing.draft.due_date)}</p>
            <div className="grid gap-2 rounded-xl border border-slate-700 bg-slate-950/60 p-3 text-sm sm:grid-cols-2"><p>Area: <strong>{record.board_area_sq_ft} sq. ft.</strong></p><p>Rate: <strong>{formatMoney(rate)} / sq. ft.</strong></p><p>Base: <strong>{formatMoney(billing.draft.billed_amount_base)}</strong></p><p>Suggested total with 18% GST: <strong>{formatMoney(Math.round(billing.draft.billed_amount_base * 1.18 * 100) / 100)}</strong></p></div>
            <Field label="Status"><select value={billing.draft.status === "Upcoming" ? "Due / Pending" : billing.draft.status} onChange={(event) => setBilling({ ...billing, draft: { ...billing.draft, status: event.target.value as AmcYearStatus } })} className={inputClass}>{statusValues.filter((status) => status !== "Upcoming").map((status) => <option key={status} value={status}>{status === "Billed" ? "Billed (Manual Invoice)" : status}</option>)}</select></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Manual Invoice No"><input required={billing.draft.status === "Billed"} value={billing.draft.manual_invoice_no} onChange={(event) => setBilling({ ...billing, draft: { ...billing.draft, manual_invoice_no: event.target.value } })} className={inputClass} /></Field>
              <Field label="Billed Date"><input required={billing.draft.status === "Billed"} type="date" value={billing.draft.billed_date} onChange={(event) => setBilling({ ...billing, draft: { ...billing.draft, billed_date: event.target.value } })} className={inputClass} /></Field>
              <Field label="Billed Amount with GST"><input type="number" min="0" step="0.01" value={billing.draft.billed_amount_with_gst} onChange={(event) => setBilling({ ...billing, draft: { ...billing.draft, billed_amount_with_gst: Number(event.target.value) || 0 } })} className={inputClass} /></Field>
              {billing.draft.status === "Paid" && <Field label="Payment Received Date"><input type="date" value={billing.draft.payment_received_date ?? ""} onChange={(event) => setBilling({ ...billing, draft: { ...billing.draft, payment_received_date: event.target.value } })} className={inputClass} /></Field>}
            </div>
            <Field label="Remarks"><textarea rows={2} value={billing.draft.remarks ?? ""} onChange={(event) => setBilling({ ...billing, draft: { ...billing.draft, remarks: event.target.value } })} className={inputClass} /></Field>
            <p className="text-xs text-slate-400">Manual billing tracker only; no accounting invoice is generated.</p>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setBilling(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-300">Cancel</button><button disabled={saving} className="rounded-lg bg-emerald-400 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">{saving ? "Saving…" : "Save Bill Status"}</button></div>
          </form>
        </Modal>;
      })()}

      {documentsRecord && <Modal title="GSB Work Orders & Service Visit Reports" onClose={() => setDocumentsRecordId(null)}>
        <p className="mb-4 text-sm text-slate-400">{documentsRecord.branch_name} · Retain service reports for bank clearance.</p>
        <div className="space-y-3">
          <DocumentRow title="GSB Work Order" document={documentsRecord.work_order_file} id="gsb-order" uploading={uploading} onUpload={(event) => void uploadDocument(event, "work_order_file")} />
          <DocumentRow title="Sanction Note" document={documentsRecord.sanction_note_file} id="gsb-sanction" uploading={uploading} onUpload={(event) => void uploadDocument(event, "sanction_note_file")} />
          <div className="rounded-xl border border-slate-700 p-3"><p className="font-semibold">Service Visit Reports ({documentsRecord.service_visit_reports.length})</p>
            <div className="my-2 space-y-2">{documentsRecord.service_visit_reports.map((document, index) => <a key={`${document.uploadedAt}-${index}`} href={document.dataUrl} target="_blank" rel="noreferrer" className="block truncate text-sm text-indigo-300 underline">{document.name} · {formatDate(document.uploadedAt.slice(0, 10))}</a>)}</div>
            <label htmlFor="gsb-report-upload" className="cursor-pointer rounded-md bg-slate-800 px-3 py-2 text-xs font-bold text-white">Upload Service Visit Report</label><input id="gsb-report-upload" type="file" accept="application/pdf,image/*" onChange={(event) => void uploadDocument(event, "service_visit_reports")} className="sr-only" />
          </div>
        </div>
      </Modal>}
    </main>
  );
}

function SummaryCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm"><p className="text-sm font-semibold text-slate-300">{label}</p><p className="mt-1 text-3xl font-black text-white">{value}</p><p className="mt-1 text-xs text-slate-400">{detail}</p></div>;
}

function DocumentRow({ title, document, id, uploading, onUpload }: { title: string; document?: AmcDocument; id: string; uploading: boolean; onUpload: (event: ChangeEvent<HTMLInputElement>) => void }) {
  return <div className="flex flex-col gap-3 rounded-xl border border-slate-700 p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold">{title}</p><p className="max-w-64 truncate text-xs text-slate-400">{document?.name ?? "No file uploaded"}</p></div><div className="flex flex-wrap gap-2">{document && <a href={document.dataUrl} download={document.name} target="_blank" rel="noreferrer" className="rounded-md border border-indigo-800 bg-indigo-950/40 px-3 py-2 text-xs font-bold text-indigo-200">View / Download</a>}<label htmlFor={id} className="cursor-pointer rounded-md bg-slate-800 px-3 py-2 text-xs font-bold text-white">{uploading ? "Uploading…" : "Upload PDF / Image"}</label><input id={id} type="file" accept="application/pdf,image/*" onChange={onUpload} className="sr-only" /></div></div>;
}
