'use client';

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import type { AmcDocument, AmcYearEntry, HardwareReplacementLog, ScreenAmcRecord } from "@/lib/types/amc";

type YearKey = "year_2" | "year_3" | "year_4" | "year_5";
type TextFieldKey =
  | "bank_name"
  | "branch_name"
  | "screen_location"
  | "contact_no"
  | "email"
  | "second_contact_no"
  | "sanction_date"
  | "sanction_gem_no"
  | "bank_section_no"
  | "original_bill_no"
  | "warranty_start_date"
  | "amc_tenure"
  | "pixel_pitch_size"
  | "controller_model_sn"
  | "receiving_card_model_sn"
  | "smps_power_supply_details"
  | "led_module_batch_no"
  | "on_site_spares_available";
type EditableYear = { recordId: string; yearKey: YearKey };

const YEAR_KEYS: YearKey[] = ["year_2", "year_3", "year_4", "year_5"];
const YEAR_LABELS: Record<YearKey, string> = {
  year_2: "2nd Year",
  year_3: "3rd Year",
  year_4: "4th Year",
  year_5: "5th Year",
};
const emptyYear = (dueDate = ""): AmcYearEntry => ({
  due_date: dueDate,
  status: "Upcoming",
  manual_invoice_no: "",
  billed_date: "",
  billed_amount_base: 0,
  billed_amount_with_gst: 0,
});

function blankRecord(): ScreenAmcRecord {
  return {
    id: "",
    record_type: "screen",
    bank_name: "",
    branch_name: "",
    screen_location: "",
    contact_no: "",
    email: "",
    second_contact_no: "",
    sanction_date: "",
    sanction_gem_no: "",
    bank_section_no: "",
    original_bill_no: "",
    screen_amount_without_gst: 0,
    original_invoice_amount: 0,
    warranty_start_date: "",
    amc_tenure: "",
    amc_base_10_percent: 0,
    amc_total_with_gst: 0,
    year_2: emptyYear(),
    year_3: emptyYear(),
    year_4: emptyYear(),
    year_5: emptyYear(),
    pixel_pitch_size: "",
    access_type: "Front Magnetic",
    controller_model_sn: "",
    receiving_card_model_sn: "",
    smps_power_supply_details: "",
    led_module_batch_no: "",
    receiving_card_serials: [],
    smps_batch_no: "",
    module_lot_number: "",
    on_site_spares: [],
    on_site_spares_available: "",
    replacement_logs: [],
  };
}

function datePlusYears(dateValue: string, years: number): string {
  if (!dateValue) return "";
  const date = new Date(`${dateValue}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return "";
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.toISOString().slice(0, 10);
}

function formatDate(value: string): string {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

function formatMoney(value: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value || 0);
}

function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function hardwareExportText(record: ScreenAmcRecord): string {
  return [
    record.controller_model_sn && `Controller: ${record.controller_model_sn}`,
    record.receiving_card_model_sn && `Receiving card: ${record.receiving_card_model_sn}`,
    record.receiving_card_serials?.length && `Card serials: ${record.receiving_card_serials.join(", ")}`,
    record.smps_power_supply_details && `SMPS: ${record.smps_power_supply_details}`,
    record.smps_batch_no && `SMPS batch: ${record.smps_batch_no}`,
    record.led_module_batch_no && `LED module batch: ${record.led_module_batch_no}`,
    record.module_lot_number && `Module lot: ${record.module_lot_number}`,
    record.on_site_spares_available && `On-site spares: ${record.on_site_spares_available}`,
  ].filter(Boolean).join(" | ");
}

function effectiveStatus(year: AmcYearEntry): AmcYearEntry["status"] {
  if (year.status !== "Upcoming" || !year.due_date) return year.status;
  const due = new Date(`${year.due_date}T00:00:00.000Z`).getTime();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due <= today.getTime() + 30 * 24 * 60 * 60 * 1000 ? "Due / Pending" : "Upcoming";
}

function statusClass(status: AmcYearEntry["status"]): string {
  if (status === "Billed") return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (status === "Paid") return "border-sky-200 bg-sky-50 text-sky-800";
  if (status === "Due / Pending") return "border-rose-200 bg-rose-50 text-rose-800";
  return "border-slate-200 bg-slate-100 text-slate-600";
}

function billingStatusClass(year: AmcYearEntry): string {
  const status = effectiveStatus(year);
  if (status !== "Due / Pending") return statusClass(status);
  const today = new Date();
  const todayDate = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const dueDate = new Date(`${year.due_date}T00:00:00.000Z`).getTime();
  return dueDate < todayDate
    ? "border-rose-200 bg-rose-50 text-rose-800"
    : "border-amber-200 bg-amber-50 text-amber-900";
}

function statusText(year: AmcYearEntry): string {
  const status = effectiveStatus(year);
  if (status === "Billed") return `🟢 Billed${year.manual_invoice_no ? ` (Inv: #${year.manual_invoice_no})` : ""}`;
  if (status === "Paid") return "🔵 Paid";
  if (status === "Due / Pending") {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(`${year.due_date}T00:00:00.000Z`);
    return due.getTime() < Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
      ? "🔴 Overdue"
      : "🟡 Upcoming";
  }
  return "⚪ Upcoming";
}

function errorMessage(value: unknown, fallback: string): string {
  if (typeof value === "object" && value !== null && "error" in value && typeof value.error === "string") return value.error;
  return fallback;
}

function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <span className="text-xs font-semibold text-slate-600">{label}</span>
      {children}
    </label>
  );
}

const inputClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

export default function AmcDashboardPage() {
  const [records, setRecords] = useState<ScreenAmcRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [draft, setDraft] = useState<ScreenAmcRecord | null>(null);
  const [editingExisting, setEditingExisting] = useState(false);
  const [selectedYear, setSelectedYear] = useState<EditableYear | null>(null);
  const [billDraft, setBillDraft] = useState<AmcYearEntry | null>(null);
  const [documentRecordId, setDocumentRecordId] = useState<string | null>(null);
  const [hardwareRecordId, setHardwareRecordId] = useState<string | null>(null);
  const [viewRecordId, setViewRecordId] = useState<string | null>(null);
  const [registerPdfGenerating, setRegisterPdfGenerating] = useState(false);
  const [screenPdfGeneratingId, setScreenPdfGeneratingId] = useState<string | null>(null);
  const [uploadingDocument, setUploadingDocument] = useState(false);
  const [replacementDraft, setReplacementDraft] = useState<HardwareReplacementLog>({
    date: new Date().toISOString().slice(0, 10),
    technician: "",
    part_replaced: "",
    old_sn: "",
    new_sn: "",
  });

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/amc", { cache: "no-store" });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(data, "AMC records could not be loaded."));
      if (!Array.isArray(data)) throw new Error("AMC API returned an invalid response.");
      setRecords(data as ScreenAmcRecord[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "AMC records could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const fetchInitialRecords = async () => {
      try {
        const response = await fetch("/api/amc", { cache: "no-store" });
        const data: unknown = await response.json();
        if (!response.ok) throw new Error(errorMessage(data, "AMC records could not be loaded."));
        if (!Array.isArray(data)) throw new Error("AMC API returned an invalid response.");
        if (active) {
          setRecords(data as ScreenAmcRecord[]);
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "AMC records could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void fetchInitialRecords();
    return () => {
      active = false;
    };
  }, []);

  const pendingRecordIds = useMemo(() => {
    const ids = new Set<string>();
    records.forEach((record: ScreenAmcRecord) => {
      if (YEAR_KEYS.some((yearKey: YearKey) => {
        const year = record[yearKey];
        const status = effectiveStatus(year);
        return status === "Due / Pending";
      })) ids.add(record.id);
    });
    return ids;
  }, [records]);

  const billedCycleEntries = useMemo(() => {
    const now = new Date();
    const rangeStart = new Date(now);
    rangeStart.setDate(rangeStart.getDate() - 30);
    const rangeEnd = new Date(now);
    rangeEnd.setDate(rangeEnd.getDate() + 30);
    return records.flatMap((record: ScreenAmcRecord) => YEAR_KEYS.map((yearKey: YearKey) => {
      const year = record[yearKey];
      const dueDate = new Date(`${year.due_date}T00:00:00.000Z`);
      return { year, dueDate };
    }).filter((entry) => entry.year.status === "Billed"
      && entry.year.due_date !== ""
      && entry.dueDate >= new Date(Date.UTC(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate()))
      && entry.dueDate <= new Date(Date.UTC(rangeEnd.getFullYear(), rangeEnd.getMonth(), rangeEnd.getDate()))));
  }, [records]);

  const visibleRecords = useMemo(() => {
    const query = search.trim().toLowerCase();
    return records.filter((record: ScreenAmcRecord) => {
      if (pendingOnly && !pendingRecordIds.has(record.id)) return false;
      if (!query) return true;
      const searchableValues = [
        record.branch_name,
        record.bank_section_no,
        record.sanction_gem_no,
        record.controller_model_sn,
        record.receiving_card_model_sn,
        record.smps_power_supply_details,
        record.led_module_batch_no,
        ...record.replacement_logs.flatMap((log: HardwareReplacementLog) => [log.old_sn, log.new_sn]),
      ];
      return searchableValues.some((value: string) => value.toLowerCase().includes(query));
    });
  }, [pendingOnly, pendingRecordIds, records, search]);

  const showCreateModal = () => {
    setEditingExisting(false);
    setDraft({ ...blankRecord(), id: `AMC-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}` });
  };

  const showEditModal = (record: ScreenAmcRecord) => {
    setEditingExisting(true);
    setDraft({ ...record });
  };

  const changeTextField = (key: TextFieldKey, value: string) => {
    setDraft((current) => current ? Object.assign({}, current, { [key]: value }) : current);
  };

  const changeScreenAmount = (value: string) => {
    const amount = Number(value);
    setDraft((current) => {
      if (!current) return current;
      const base = Number.isFinite(amount) ? amount * 0.1 : 0;
      return {
        ...current,
        screen_amount_without_gst: Number.isFinite(amount) ? amount : 0,
        amc_base_10_percent: base,
        amc_total_with_gst: Math.round(base * 1.18 * 100) / 100,
      };
    });
  };

  const changeWarrantyStart = (value: string) => {
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        warranty_start_date: value,
        year_2: { ...current.year_2, due_date: datePlusYears(value, 1) },
        year_3: { ...current.year_3, due_date: datePlusYears(value, 2) },
        year_4: { ...current.year_4, due_date: datePlusYears(value, 3) },
        year_5: { ...current.year_5, due_date: datePlusYears(value, 4) },
      };
    });
  };

  const saveRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/amc", {
        method: editingExisting ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(data, "AMC record could not be saved."));
      setDraft(null);
      await loadRecords();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "AMC record could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const deleteRecord = async (record: ScreenAmcRecord) => {
    if (!window.confirm(`Delete the screen record for ${record.branch_name}?`)) return;
    setError("");
    try {
      const response = await fetch(`/api/amc?id=${encodeURIComponent(record.id)}`, { method: "DELETE" });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(data, "AMC record could not be deleted."));
      await loadRecords();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "AMC record could not be deleted.");
    }
  };

  const openBillModal = (record: ScreenAmcRecord, yearKey: YearKey) => {
    setSelectedYear({ recordId: record.id, yearKey });
    setBillDraft({ ...record[yearKey] });
  };

  const saveBillStatus = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedYear || !billDraft) return;
    if (billDraft.status === "Billed" && (!billDraft.manual_invoice_no.trim() || !billDraft.billed_date)) {
      setError("Enter the manual invoice number and billed date before marking this cycle as billed.");
      return;
    }
    const record = records.find((item: ScreenAmcRecord) => item.id === selectedYear.recordId);
    if (!record) return;
    const updatedRecord: ScreenAmcRecord = {
      ...record,
      [selectedYear.yearKey]: {
        ...billDraft,
        billed_amount_base: record.amc_base_10_percent,
        payment_received_date: billDraft.status === "Paid" ? billDraft.payment_received_date || new Date().toISOString().slice(0, 10) : "",
      },
    };
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/amc", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updatedRecord),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(data, "Bill status could not be saved."));
      setSelectedYear(null);
      setBillDraft(null);
      await loadRecords();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Bill status could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const updateRecord = async (recordId: string, changes: Partial<ScreenAmcRecord>) => {
    const record = records.find((item: ScreenAmcRecord) => item.id === recordId);
    if (!record) return;
    const updated: ScreenAmcRecord = { ...record, ...changes };
    const response = await fetch("/api/amc", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updated),
    });
    const data: unknown = await response.json();
    if (!response.ok) throw new Error(errorMessage(data, "Screen record could not be updated."));
    await loadRecords();
  };

  const handleDocumentUpload = async (event: ChangeEvent<HTMLInputElement>, key: "work_order_file" | "sanction_letter_file" | "installation_report_file") => {
    const file = event.target.files?.[0];
    if (!file || !documentRecordId) return;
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
    setUploadingDocument(true);
    setError("");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("The selected document could not be read."));
        reader.onload = () => typeof reader.result === "string"
          ? resolve(reader.result)
          : reject(new Error("The selected document could not be converted."));
        reader.readAsDataURL(file);
      });
      const uploaded: AmcDocument = { name: file.name, dataUrl, uploadedAt: new Date().toISOString() };
      await updateRecord(documentRecordId, { [key]: uploaded });
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Document upload failed.");
    } finally {
      setUploadingDocument(false);
      event.target.value = "";
    }
  };

  const addReplacementLog = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hardwareRecordId) return;
    const record = records.find((item: ScreenAmcRecord) => item.id === hardwareRecordId);
    if (!record) return;
    try {
      await updateRecord(hardwareRecordId, {
        replacement_logs: [{ ...replacementDraft }, ...record.replacement_logs],
      });
      setReplacementDraft({ date: new Date().toISOString().slice(0, 10), technician: "", part_replaced: "", old_sn: "", new_sn: "" });
    } catch (replacementError) {
      setError(replacementError instanceof Error ? replacementError.message : "Replacement log could not be saved.");
    }
  };

  const openedDocumentRecord = records.find((record: ScreenAmcRecord) => record.id === documentRecordId);
  const hardwareRecord = records.find((record: ScreenAmcRecord) => record.id === hardwareRecordId);
  const viewRecord = records.find((record: ScreenAmcRecord) => record.id === viewRecordId);

  const downloadRegisterCsv = () => {
    const headers = [
      "Sr. No.",
      "Bank / Client Name",
      "Branch / Location",
      "Contact Number",
      "Sanction Date",
      "Section / RO No.",
      "GeM No.",
      "Screen Amount (No GST)",
      "Invoice Amount",
      "Bill / Invoice No.",
      "Warranty Start Date",
      "AMC Tenure",
      "Year 2 Date & Status",
      "Year 3 Date & Status",
      "Year 4 Date & Status",
      "Year 5 Date & Status",
      "AMC Base (10%)",
      "AMC Total (+18% GST)",
      "Hardware / Controller Serial Info",
    ];
    const rows = visibleRecords.map((record, index) => [
      index + 1,
      record.bank_name,
      [record.branch_name, record.screen_location].filter(Boolean).join(" · "),
      [record.contact_no, record.second_contact_no].filter(Boolean).join(" / "),
      record.sanction_date,
      record.bank_section_no,
      record.sanction_gem_no,
      record.screen_amount_without_gst,
      record.original_invoice_amount,
      record.original_bill_no,
      record.warranty_start_date,
      record.amc_tenure,
      ...YEAR_KEYS.map((key) => {
        const year = record[key];
        return [
          formatDate(year.due_date),
          statusText(year),
          year.billed_date ? `Billed ${formatDate(year.billed_date)}` : "",
          year.billed_amount_with_gst ? `Amount ${formatMoney(year.billed_amount_with_gst)}` : "",
        ].filter(Boolean).join(" · ");
      }),
      record.amc_base_10_percent,
      record.amc_total_with_gst,
      hardwareExportText(record),
    ]);
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const file = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `LED-Screen-AMC-Register-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadRegisterPdf = async () => {
    setRegisterPdfGenerating(true);
    setError("");
    try {
      const { downloadAmcRegisterPdf } = await import("@/lib/amc-register-pdf");
      downloadAmcRegisterPdf(visibleRecords);
    } catch (pdfError) {
      setError(pdfError instanceof Error ? pdfError.message : "AMC register PDF could not be generated.");
    } finally {
      setRegisterPdfGenerating(false);
    }
  };

  const downloadScreenPdf = async (record: ScreenAmcRecord) => {
    setScreenPdfGeneratingId(record.id);
    setError("");
    try {
      const { downloadScreenAmcPdf } = await import("@/lib/amc-register-pdf");
      downloadScreenAmcPdf(record);
    } catch (pdfError) {
      setError(pdfError instanceof Error ? pdfError.message : "Screen AMC PDF could not be generated.");
    } finally {
      setScreenPdfGeneratingId(null);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 px-3 py-5 text-slate-900 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1800px] space-y-5">
        <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <div>
            <Link href="/" className="mb-2 inline-flex items-center text-sm font-semibold text-indigo-700 hover:text-indigo-900">← Back to Dashboard</Link>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">🖥️ LED Screen AMC &amp; Warranty Tracker</h1>
            <p className="mt-1 text-sm text-slate-500">Digital LED screen installations, Year 2–5 renewals, manual billing, work orders and hardware.</p>
          </div>
          <button onClick={showCreateModal} className="rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-indigo-800">＋ Add Screen Record</button>
        </header>

        {error && <div role="alert" className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button onClick={() => setError("")} className="ml-3 font-bold">Dismiss</button></div>}

        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SummaryCard label="Total Installed Screens" value={String(records.length)} detail="Registered LED screen installations" accent="slate" />
          <SummaryCard
            label="🟢 Billed This Cycle"
            value={String(billedCycleEntries.length)}
            detail={`${formatMoney(billedCycleEntries.reduce((total, entry) => total + entry.year.billed_amount_with_gst, 0))} total billed with GST`}
            accent="emerald"
          />
          <SummaryCard label="🔴 Pending / Due for Billing" value={String(pendingRecordIds.size)} detail="Screen AMC renewals due now or within 30 days" accent="rose" />
        </section>

        <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <span aria-hidden="true">⌕</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search branch, section no, GeM no or serial number…" className={`${inputClass} max-w-2xl`} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPendingOnly((current) => !current)}
              aria-pressed={pendingOnly}
              className={`rounded-lg border px-4 py-2 text-sm font-bold ${pendingOnly ? "border-rose-700 bg-rose-700 text-white" : "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100"}`}
            >
              {pendingOnly ? "Show All Screens" : "Show Pending Bills Only"} ({pendingRecordIds.size})
            </button>
            <button type="button" onClick={downloadRegisterCsv} disabled={loading || visibleRecords.length === 0} className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-bold text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50">Download Excel / CSV</button>
            <button type="button" onClick={() => void downloadRegisterPdf()} disabled={loading || registerPdfGenerating || visibleRecords.length === 0} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50">{registerPdfGenerating ? "Preparing PDF…" : "Download PDF"}</button>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div><h2 className="font-bold">Screen AMC Register</h2><p className="text-xs text-slate-500">{visibleRecords.length} of {records.length} records</p></div>
            {loading && <span className="text-xs font-medium text-slate-500">Loading…</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-[1900px] border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-600">
                <tr>
                  {["Branch & Location", "Contact", "Sanction & Section No", "Screen Amount (No GST)", "Invoice Amount", "Warranty Start", "AMC Tenure", "Year 2", "Year 3", "Year 4", "Year 5", "AMC 10% + GST Reference", "Documents", "Hardware Info", "Actions"].map((heading: string) => <th key={heading} className="border-b px-3 py-3 font-bold">{heading}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRecords.map((record: ScreenAmcRecord) => (
                  <tr key={record.id} className="align-top hover:bg-slate-50/70">
                    <td className="px-3 py-3"><div className="font-bold text-slate-900">{record.branch_name || "Unnamed branch"}</div><div className="mt-1 text-slate-500">{record.bank_name}</div><div className="text-slate-500">{record.screen_location || "—"}</div></td>
                    <td className="px-3 py-3 whitespace-nowrap"><div>{record.contact_no || "—"}</div><div className="mt-1 text-slate-500">{record.email}</div>{record.second_contact_no && <div className="text-slate-500">{record.second_contact_no}</div>}</td>
                    <td className="max-w-52 px-3 py-3"><div>{formatDate(record.sanction_date)}</div><div className="mt-1 break-words font-medium text-slate-700">{record.bank_section_no || "—"}</div><div className="mt-1 text-slate-500">GeM: {record.sanction_gem_no || "—"}</div></td>
                    <td className="px-3 py-3 whitespace-nowrap">{formatMoney(record.screen_amount_without_gst)}</td>
                    <td className="px-3 py-3 whitespace-nowrap">{formatMoney(record.original_invoice_amount)}<div className="mt-1 text-slate-500">Bill #{record.original_bill_no || "—"}</div></td>
                    <td className="px-3 py-3 whitespace-nowrap">{formatDate(record.warranty_start_date)}</td>
                    <td className="px-3 py-3">{record.amc_tenure || "—"}</td>
                    {YEAR_KEYS.map((yearKey: YearKey) => {
                      const year = record[yearKey];
                      return (
                        <td key={yearKey} className="min-w-40 px-2 py-2">
                          <button onClick={() => openBillModal(record, yearKey)} className="flex w-full flex-col items-start gap-1 rounded-lg p-1.5 text-left hover:bg-indigo-50" title={`Update ${YEAR_LABELS[yearKey]} billing status`}>
                            <span className="font-semibold text-slate-700">{formatDate(year.due_date)}</span>
                            <span className={`rounded-full border px-2 py-1 text-[10px] font-bold ${billingStatusClass(year)}`}>{statusText(year)}</span>
                            <span className="text-[10px] text-indigo-700">📝 Update status</span>
                          </button>
                        </td>
                      );
                    })}
                    <td className="px-3 py-3 whitespace-nowrap"><div className="font-bold">{formatMoney(record.amc_base_10_percent)} base</div><div className="text-slate-500">+18% GST</div><div className="font-semibold text-indigo-800">{formatMoney(record.amc_total_with_gst)}</div></td>
                    <td className="px-3 py-3"><button onClick={() => setDocumentRecordId(record.id)} className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-100">📁 Work Orders</button><div className="mt-1 text-slate-500">{[record.work_order_file, record.sanction_letter_file, record.installation_report_file].filter(Boolean).length} files</div></td>
                    <td className="px-3 py-3"><button onClick={() => setHardwareRecordId(record.id)} className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-900 hover:bg-amber-100">🛠️ Parts &amp; Serials</button><div className="mt-1 max-w-36 truncate text-slate-500">{record.controller_model_sn || "No controller SN"}</div></td>
                    <td className="px-3 py-3"><div className="flex flex-col items-start gap-1.5"><button type="button" onClick={() => setViewRecordId(record.id)} className="font-semibold text-slate-700 hover:underline">View</button><button type="button" onClick={() => showEditModal(record)} className="font-semibold text-indigo-700 hover:underline">Edit record</button><button type="button" onClick={() => void deleteRecord(record)} className="font-semibold text-rose-700 hover:underline">Delete</button></div></td>
                  </tr>
                ))}
                {!loading && visibleRecords.length === 0 && <tr><td colSpan={15} className="px-4 py-14 text-center text-slate-500">{records.length === 0 ? "No screen records yet. Add a record to begin." : "No records match these filters."}</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {viewRecord && (
        <Modal title={`Screen AMC Details · ${viewRecord.branch_name}`} onClose={() => setViewRecordId(null)} wide>
          <div className="screen-amc-print-area space-y-5">
            <header className="border-b-2 border-amber-500 pb-3">
              <p className="text-xs font-black uppercase tracking-[0.16em] text-amber-700">Indian Art</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">LED Screen AMC &amp; Warranty Details</h2>
              <p className="mt-1 text-sm text-slate-600">{viewRecord.bank_name} · {viewRecord.branch_name}{viewRecord.screen_location ? ` · ${viewRecord.screen_location}` : ""}</p>
              <p className="mt-1 text-xs text-slate-500">Record ID: {viewRecord.id}</p>
            </header>

            <section>
              <h3 className="mb-2 text-sm font-bold text-slate-900">Branch &amp; Contact Details</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <HardwareInfo label="Bank / Client" value={viewRecord.bank_name || "—"} />
                <HardwareInfo label="Branch" value={viewRecord.branch_name || "—"} />
                <HardwareInfo label="Screen Location" value={viewRecord.screen_location || "—"} />
                <HardwareInfo label="Contact Number(s)" value={[viewRecord.contact_no, viewRecord.second_contact_no].filter(Boolean).join(" · ") || "—"} />
                <HardwareInfo label="Email" value={viewRecord.email || "—"} />
              </div>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-bold text-slate-900">Sanction, GeM &amp; Financial Summary</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <HardwareInfo label="Sanction Date" value={formatDate(viewRecord.sanction_date)} />
                <HardwareInfo label="Section / RO No." value={viewRecord.bank_section_no || "—"} />
                <HardwareInfo label="GeM No." value={viewRecord.sanction_gem_no || "—"} />
                <HardwareInfo label="Bill / Invoice No." value={viewRecord.original_bill_no || "—"} />
                <HardwareInfo label="Screen Amount (No GST)" value={formatMoney(viewRecord.screen_amount_without_gst)} />
                <HardwareInfo label="Invoice Amount" value={formatMoney(viewRecord.original_invoice_amount)} />
                <HardwareInfo label="AMC Base (10%)" value={formatMoney(viewRecord.amc_base_10_percent)} />
                <HardwareInfo label="AMC Total (+18% GST)" value={formatMoney(viewRecord.amc_total_with_gst)} />
                <HardwareInfo label="Warranty Start Date" value={formatDate(viewRecord.warranty_start_date)} />
                <HardwareInfo label="AMC Tenure" value={viewRecord.amc_tenure || "—"} />
              </div>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-bold text-slate-900">Year 2–5 Renewal &amp; Billing Timeline</h3>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-3 py-2">Renewal</th><th className="px-3 py-2">Due Date</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Invoice / Billing</th><th className="px-3 py-2">Billed Amount</th><th className="px-3 py-2">Remarks</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {YEAR_KEYS.map((yearKey) => {
                      const year = viewRecord[yearKey];
                      return <tr key={yearKey}><th scope="row" className="px-3 py-2 font-semibold">{YEAR_LABELS[yearKey]}</th><td className="px-3 py-2">{formatDate(year.due_date)}</td><td className="px-3 py-2"><span className={`inline-flex rounded-full border px-2 py-1 text-xs font-bold ${billingStatusClass(year)}`}>{statusText(year)}</span></td><td className="px-3 py-2">{[year.manual_invoice_no ? `Invoice ${year.manual_invoice_no}` : "", year.billed_date ? `Billed ${formatDate(year.billed_date)}` : "", year.payment_received_date ? `Paid ${formatDate(year.payment_received_date)}` : ""].filter(Boolean).join(" · ") || "—"}</td><td className="px-3 py-2">{year.billed_amount_with_gst ? formatMoney(year.billed_amount_with_gst) : "—"}</td><td className="px-3 py-2 whitespace-pre-wrap">{year.remarks || "—"}</td></tr>;
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-bold text-slate-900">Hardware &amp; Serial Information</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <HardwareInfo label="Pixel Pitch / Screen Size" value={viewRecord.pixel_pitch_size || "—"} />
                <HardwareInfo label="Access Type" value={viewRecord.access_type} />
                <HardwareInfo label="Controller Model / Serial" value={viewRecord.controller_model_sn || "—"} />
                <HardwareInfo label="Receiving Card Model / Serial" value={viewRecord.receiving_card_model_sn || "—"} />
                <HardwareInfo label="Receiving Card Serial Numbers" value={viewRecord.receiving_card_serials?.join(", ") || "—"} />
                <HardwareInfo label="SMPS / Power Supply" value={viewRecord.smps_power_supply_details || "—"} />
                <HardwareInfo label="SMPS Batch No." value={viewRecord.smps_batch_no || "—"} />
                <HardwareInfo label="LED Module Batch No." value={viewRecord.led_module_batch_no || "—"} />
                <HardwareInfo label="Module Lot Number" value={viewRecord.module_lot_number || "—"} />
                <HardwareInfo label="On-site Spares" value={viewRecord.on_site_spares_available || viewRecord.on_site_spares?.map((spare) => `${spare.part_name} ×${spare.quantity}${spare.serial_or_batch_no ? ` · ${spare.serial_or_batch_no}` : ""}`).join("\n") || "—"} />
              </div>
              {viewRecord.replacement_logs.length > 0 && (
                <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{["Replacement Date", "Technician", "Part", "Old Serial", "New Serial"].map((heading) => <th key={heading} className="px-3 py-2">{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{viewRecord.replacement_logs.map((log, index) => <tr key={`${log.date}-${index}`}><td className="px-3 py-2">{formatDate(log.date)}</td><td className="px-3 py-2">{log.technician || "—"}</td><td className="px-3 py-2">{log.part_replaced || "—"}</td><td className="px-3 py-2 font-mono">{log.old_sn || "—"}</td><td className="px-3 py-2 font-mono">{log.new_sn || "—"}</td></tr>)}</tbody></table>
                </div>
              )}
            </section>

            <section>
              <h3 className="mb-2 text-sm font-bold text-slate-900">Attached Work Order Files</h3>
              <div className="space-y-2">
                {([
                  ["Original Work Order", viewRecord.work_order_file],
                  ["GeM Sanction Copy", viewRecord.sanction_letter_file],
                  ["Installation Report", viewRecord.installation_report_file],
                ] as Array<[string, AmcDocument | undefined]>).map(([label, document]) => (
                  <div key={label} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3">
                    <div><p className="text-sm font-semibold">{label}</p><p className="text-xs text-slate-500">{document ? `${document.name} · Uploaded ${formatDate(document.uploadedAt.slice(0, 10))}` : "No file attached"}</p></div>
                    {document && <a href={document.dataUrl} download={document.name} target="_blank" rel="noreferrer" className="screen-amc-print-actions rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100">View / Download</a>}
                  </div>
                ))}
              </div>
            </section>
          </div>

          {error && <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</div>}
          <div className="screen-amc-print-actions mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => void downloadScreenPdf(viewRecord)} disabled={screenPdfGeneratingId === viewRecord.id} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{screenPdfGeneratingId === viewRecord.id ? "Preparing PDF…" : "Download Screen PDF"}</button>
            <button type="button" onClick={() => window.print()} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Print</button>
            <button type="button" onClick={() => setViewRecordId(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Close</button>
          </div>
          <style jsx global>{`
            @page { size: A4 portrait; margin: 10mm; }
            @media print {
              body * { visibility: hidden !important; }
              .screen-amc-print-area, .screen-amc-print-area * { visibility: visible !important; }
              .screen-amc-print-area { position: fixed !important; inset: 0 !important; width: 100% !important; max-height: none !important; overflow: visible !important; padding: 10mm !important; background: white !important; }
              .screen-amc-print-actions { display: none !important; }
            }
          `}</style>
        </Modal>
      )}

      {draft && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6">
          <form onSubmit={saveRecord} className="mx-auto my-3 max-w-5xl rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between rounded-t-2xl border-b bg-white/95 px-5 py-4 backdrop-blur">
              <div><h2 className="text-xl font-bold">{editingExisting ? "Edit Screen Record" : "Add Screen Record"}</h2><p className="text-xs text-slate-500">Record ID: {draft.id}</p></div>
              <button type="button" onClick={() => setDraft(null)} aria-label="Close" className="rounded-lg px-3 py-2 text-slate-500 hover:bg-slate-100">✕</button>
            </div>
            <div className="space-y-6 p-5">
              <FormSection title="Bank & Branch Details">
                <Field label="Bank Name"><input required value={draft.bank_name} onChange={(event) => changeTextField("bank_name", event.target.value)} className={inputClass} /></Field>
                <Field label="Branch Name"><input required value={draft.branch_name} onChange={(event) => changeTextField("branch_name", event.target.value)} className={inputClass} /></Field>
                <Field label="Screen Location"><input value={draft.screen_location} onChange={(event) => changeTextField("screen_location", event.target.value)} placeholder="Branch / ATM / CO / Floor" className={inputClass} /></Field>
                <Field label="Contact No"><input value={draft.contact_no} onChange={(event) => changeTextField("contact_no", event.target.value)} className={inputClass} /></Field>
                <Field label="Email"><input type="email" value={draft.email} onChange={(event) => changeTextField("email", event.target.value)} className={inputClass} /></Field>
                <Field label="Second Contact No"><input value={draft.second_contact_no} onChange={(event) => changeTextField("second_contact_no", event.target.value)} className={inputClass} /></Field>
              </FormSection>
              <FormSection title="Order & Sanction Reference">
                <Field label="Sanction Date"><input type="date" value={draft.sanction_date} onChange={(event) => changeTextField("sanction_date", event.target.value)} className={inputClass} /></Field>
                <Field label="GeM Contract No"><input value={draft.sanction_gem_no} onChange={(event) => changeTextField("sanction_gem_no", event.target.value)} className={inputClass} /></Field>
                <Field label="Bank Section No"><input value={draft.bank_section_no} onChange={(event) => changeTextField("bank_section_no", event.target.value)} className={inputClass} /></Field>
                <Field label="Original Bill No"><input value={draft.original_bill_no} onChange={(event) => changeTextField("original_bill_no", event.target.value)} className={inputClass} /></Field>
                <Field label="Screen Amount (Without GST)"><input required type="number" min="0" step="0.01" value={draft.screen_amount_without_gst} onChange={(event) => changeScreenAmount(event.target.value)} className={inputClass} /></Field>
                <Field label="Original Invoice Amount"><input type="number" min="0" step="0.01" value={draft.original_invoice_amount} onChange={(event) => setDraft((current) => current ? { ...current, original_invoice_amount: Number(event.target.value) || 0 } : current)} className={inputClass} /></Field>
                <Field label="Warranty Start Date"><input type="date" required value={draft.warranty_start_date} onChange={(event) => changeWarrantyStart(event.target.value)} className={inputClass} /></Field>
                <Field label="AMC Tenure"><input value={draft.amc_tenure} onChange={(event) => changeTextField("amc_tenure", event.target.value)} placeholder="e.g. 4 year AMC" className={inputClass} /></Field>
              </FormSection>
              <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-4">
                <h3 className="font-bold text-indigo-950">Calculated AMC Reference</h3>
                <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3"><p>Screen amount: <strong>{formatMoney(draft.screen_amount_without_gst)}</strong></p><p>10% AMC base: <strong>{formatMoney(draft.amc_base_10_percent)}</strong></p><p>Total with 18% GST: <strong>{formatMoney(draft.amc_total_with_gst)}</strong></p></div>
              </div>
              <FormSection title="Year-wise Due Dates (auto-calculated from warranty start)">
                {YEAR_KEYS.map((yearKey: YearKey) => <Field key={yearKey} label={YEAR_LABELS[yearKey]}><input type="date" value={draft[yearKey].due_date} onChange={(event) => setDraft((current) => current ? { ...current, [yearKey]: { ...current[yearKey], due_date: event.target.value } } : current)} className={inputClass} /></Field>)}
              </FormSection>
              <FormSection title="Hardware & Spare Parts">
                <Field label="Pixel Pitch / Screen Size"><input value={draft.pixel_pitch_size} onChange={(event) => changeTextField("pixel_pitch_size", event.target.value)} placeholder="P4 Outdoor 8x4 ft" className={inputClass} /></Field>
                <Field label="Access Type"><select value={draft.access_type} onChange={(event) => setDraft((current) => current ? { ...current, access_type: event.target.value as ScreenAmcRecord["access_type"] } : current)} className={inputClass}><option>Front Magnetic</option><option>Rear Door</option></select></Field>
                <Field label="Controller Model / Serial"><input value={draft.controller_model_sn} onChange={(event) => changeTextField("controller_model_sn", event.target.value)} className={inputClass} /></Field>
                <Field label="Receiving Card Model / Serial"><input value={draft.receiving_card_model_sn} onChange={(event) => changeTextField("receiving_card_model_sn", event.target.value)} className={inputClass} /></Field>
                <Field label="SMPS / Power Supply"><input value={draft.smps_power_supply_details} onChange={(event) => changeTextField("smps_power_supply_details", event.target.value)} className={inputClass} /></Field>
                <Field label="LED Module Batch No"><input value={draft.led_module_batch_no} onChange={(event) => changeTextField("led_module_batch_no", event.target.value)} className={inputClass} /></Field>
                <Field label="Receiving Card Serial Numbers"><textarea rows={2} value={(draft.receiving_card_serials ?? []).join(", ")} onChange={(event) => setDraft((current) => current ? { ...current, receiving_card_serials: event.target.value.split(/[\n,]/).map((serial) => serial.trim()).filter(Boolean) } : current)} className={inputClass} /></Field>
                <Field label="SMPS Batch No"><input value={draft.smps_batch_no ?? ""} onChange={(event) => setDraft((current) => current ? { ...current, smps_batch_no: event.target.value } : current)} className={inputClass} /></Field>
                <Field label="Module Lot Number"><input value={draft.module_lot_number ?? ""} onChange={(event) => setDraft((current) => current ? { ...current, module_lot_number: event.target.value } : current)} className={inputClass} /></Field>
                <Field label="On-site Spares" className="sm:col-span-2"><textarea rows={2} value={draft.on_site_spares_available} onChange={(event) => changeTextField("on_site_spares_available", event.target.value)} className={inputClass} /></Field>
              </FormSection>
            </div>
            <div className="sticky bottom-0 flex justify-end gap-2 rounded-b-2xl border-t bg-white px-5 py-4">
              <button type="button" onClick={() => setDraft(null)} className="rounded-lg border px-4 py-2 text-sm font-semibold">Cancel</button>
              <button disabled={saving} className="rounded-lg bg-indigo-700 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? "Saving…" : "Save Screen Record"}</button>
            </div>
          </form>
        </div>
      )}

      {selectedYear && billDraft && (() => {
        const record = records.find((item: ScreenAmcRecord) => item.id === selectedYear.recordId);
        if (!record) return null;
        const gst = Math.round(record.amc_base_10_percent * 0.18 * 100) / 100;
        return (
          <Modal title="📝 Update Bill Status" onClose={() => { setSelectedYear(null); setBillDraft(null); }}>
            <form onSubmit={saveBillStatus} className="space-y-4">
              <p className="text-sm font-semibold text-slate-700">{record.branch_name} · {YEAR_LABELS[selectedYear.yearKey]} · Due {formatDate(billDraft.due_date)}</p>
              <div className="grid gap-2 rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-sm sm:grid-cols-2">
                <p>Screen Amount (Without GST): <strong>{formatMoney(record.screen_amount_without_gst)}</strong></p>
                <p>10% AMC Base Amount: <strong>{formatMoney(record.amc_base_10_percent)}</strong></p>
                <p>+ 18% GST: <strong>{formatMoney(gst)}</strong></p>
                <p>Suggested Total Bill Amount: <strong>{formatMoney(record.amc_total_with_gst)}</strong></p>
              </div>
              <Field label="Status"><select value={billDraft.status === "Upcoming" ? "Due / Pending" : billDraft.status} onChange={(event) => setBillDraft({ ...billDraft, status: event.target.value as AmcYearEntry["status"] })} className={inputClass}><option value="Due / Pending">Due / Pending</option><option value="Billed">Billed (Bill Lag Chuka Hai)</option><option value="Paid">Paid</option></select></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Manual Invoice Number"><input required={billDraft.status === "Billed"} value={billDraft.manual_invoice_no} onChange={(event) => setBillDraft({ ...billDraft, manual_invoice_no: event.target.value })} placeholder="Enter manually; no invoice is generated" className={inputClass} /></Field>
                <Field label="Billing Date"><input required={billDraft.status === "Billed"} type="date" value={billDraft.billed_date} onChange={(event) => setBillDraft({ ...billDraft, billed_date: event.target.value })} className={inputClass} /></Field>
                <Field label="Final Billed Amount (with GST)"><input type="number" min="0" step="0.01" value={billDraft.billed_amount_with_gst} onChange={(event) => setBillDraft({ ...billDraft, billed_amount_with_gst: Number(event.target.value) || 0 })} className={inputClass} /></Field>
                {billDraft.status === "Paid" && <Field label="Payment Received Date"><input type="date" value={billDraft.payment_received_date ?? ""} onChange={(event) => setBillDraft({ ...billDraft, payment_received_date: event.target.value })} className={inputClass} /></Field>}
              </div>
              <Field label="Remarks"><textarea rows={3} value={billDraft.remarks ?? ""} onChange={(event) => setBillDraft({ ...billDraft, remarks: event.target.value })} className={inputClass} /></Field>
              <p className="text-xs text-slate-500">This tracks manually issued bills only. No invoice or accounting entry is created.</p>
              <div className="flex justify-end gap-2"><button type="button" onClick={() => { setSelectedYear(null); setBillDraft(null); }} className="rounded-lg border px-4 py-2 text-sm font-semibold">Cancel</button><button disabled={saving} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? "Saving…" : "Save Status"}</button></div>
            </form>
          </Modal>
        );
      })()}

      {openedDocumentRecord && (
        <Modal title="📁 Work Orders & Documents" onClose={() => setDocumentRecordId(null)}>
          <p className="mb-4 text-sm text-slate-600">{openedDocumentRecord.branch_name} · Attach PDF or image copies for quick retrieval. Files are stored as base64 in the local JSON record (4 MB maximum each).</p>
          <div className="space-y-3">
            <DocumentUpload title="Original Work Order" document={openedDocumentRecord.work_order_file} inputId="work-order-upload" onUpload={(event) => void handleDocumentUpload(event, "work_order_file")} uploading={uploadingDocument} />
            <DocumentUpload title="GeM Sanction Copy" document={openedDocumentRecord.sanction_letter_file} inputId="sanction-upload" onUpload={(event) => void handleDocumentUpload(event, "sanction_letter_file")} uploading={uploadingDocument} />
            <DocumentUpload title="Installation Report" document={openedDocumentRecord.installation_report_file} inputId="installation-upload" onUpload={(event) => void handleDocumentUpload(event, "installation_report_file")} uploading={uploadingDocument} />
          </div>
        </Modal>
      )}

      {hardwareRecord && (
        <Modal title="🛠️ Parts & Serials" onClose={() => setHardwareRecordId(null)} wide>
          <div className="mb-5 grid gap-3 sm:grid-cols-2">
            <HardwareInfo label="Branch / Location" value={`${hardwareRecord.branch_name} · ${hardwareRecord.screen_location || "Location not set"}`} />
            <HardwareInfo label="Pixel Pitch / Access" value={`${hardwareRecord.pixel_pitch_size || "—"} · ${hardwareRecord.access_type}`} />
            <HardwareInfo label="Controller Model / SN" value={hardwareRecord.controller_model_sn || "—"} />
            <HardwareInfo label="Receiving Card Model / SN" value={hardwareRecord.receiving_card_model_sn || "—"} />
            <HardwareInfo label="Receiving Card Serial Numbers" value={hardwareRecord.receiving_card_serials?.join(", ") || "—"} />
            <HardwareInfo label="SMPS / Power Supply" value={hardwareRecord.smps_power_supply_details || "—"} />
            <HardwareInfo label="SMPS Batch No" value={hardwareRecord.smps_batch_no || "—"} />
            <HardwareInfo label="LED Module Batch No" value={hardwareRecord.led_module_batch_no || "—"} />
            <HardwareInfo label="Module Lot Number" value={hardwareRecord.module_lot_number || "—"} />
            <HardwareInfo label="On-site Spares" value={hardwareRecord.on_site_spares_available || "—"} />
          </div>
          <form onSubmit={(event) => void addReplacementLog(event)} className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h3 className="font-bold text-amber-950">Log a Part Replacement</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Field label="Date"><input required type="date" value={replacementDraft.date} onChange={(event) => setReplacementDraft({ ...replacementDraft, date: event.target.value })} className={inputClass} /></Field>
              <Field label="Technician"><input required value={replacementDraft.technician} onChange={(event) => setReplacementDraft({ ...replacementDraft, technician: event.target.value })} className={inputClass} /></Field>
              <Field label="Part Replaced"><input required value={replacementDraft.part_replaced} onChange={(event) => setReplacementDraft({ ...replacementDraft, part_replaced: event.target.value })} className={inputClass} /></Field>
              <Field label="Old Serial No"><input value={replacementDraft.old_sn} onChange={(event) => setReplacementDraft({ ...replacementDraft, old_sn: event.target.value })} className={inputClass} /></Field>
              <Field label="New Serial No"><input value={replacementDraft.new_sn} onChange={(event) => setReplacementDraft({ ...replacementDraft, new_sn: event.target.value })} className={inputClass} /></Field>
            </div>
            <button className="mt-3 rounded-lg bg-amber-800 px-4 py-2 text-sm font-bold text-white hover:bg-amber-900">＋ Add Replacement Log</button>
          </form>
          <h3 className="mb-2 font-bold">Replacement History ({hardwareRecord.replacement_logs.length})</h3>
          {hardwareRecord.replacement_logs.length === 0 ? <p className="rounded-lg border border-dashed p-5 text-center text-sm text-slate-500">No replacements recorded.</p> : (
            <div className="overflow-x-auto rounded-lg border"><table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{["Date", "Technician", "Part", "Old Serial No", "New Serial No"].map((column: string) => <th key={column} className="px-3 py-2">{column}</th>)}</tr></thead><tbody className="divide-y">{hardwareRecord.replacement_logs.map((log: HardwareReplacementLog, index: number) => <tr key={`${log.date}-${index}`}><td className="px-3 py-2">{formatDate(log.date)}</td><td className="px-3 py-2">{log.technician}</td><td className="px-3 py-2">{log.part_replaced}</td><td className="px-3 py-2 font-mono">{log.old_sn || "—"}</td><td className="px-3 py-2 font-mono">{log.new_sn || "—"}</td></tr>)}</tbody></table></div>
          )}
        </Modal>
      )}
    </main>
  );
}

function SummaryCard({ label, value, detail, accent }: { label: string; value: string; detail: string; accent: "slate" | "emerald" | "rose" }) {
  const accents = {
    slate: "border-slate-200 bg-white text-slate-900",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-950",
    rose: "border-rose-200 bg-rose-50 text-rose-950",
  };
  return <div className={`rounded-xl border p-4 shadow-sm ${accents[accent]}`}><p className="text-sm font-semibold">{label}</p><p className="mt-1 text-3xl font-black tracking-tight">{value}</p><p className="mt-1 text-xs opacity-75">{detail}</p></div>;
}

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return <section><h3 className="mb-3 border-b pb-2 text-sm font-bold uppercase tracking-wide text-slate-700">{title}</h3><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div></section>;
}

function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"><section role="dialog" aria-modal="true" aria-label={title} className={`my-auto max-h-[94vh] w-full overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl ${wide ? "max-w-5xl" : "max-w-xl"}`}><div className="mb-4 flex items-center justify-between border-b pb-3"><h2 className="text-lg font-bold">{title}</h2><button onClick={onClose} aria-label="Close" className="rounded-lg px-3 py-1.5 text-slate-500 hover:bg-slate-100">✕</button></div>{children}</section></div>;
}

function DocumentUpload({ title, document, inputId, onUpload, uploading }: { title: string; document?: AmcDocument; inputId: string; onUpload: (event: ChangeEvent<HTMLInputElement>) => void; uploading: boolean }) {
  return <div className="flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold">{title}</p><p className="max-w-64 truncate text-xs text-slate-500">{document ? `${document.name} · ${formatDate(document.uploadedAt.slice(0, 10))}` : "No file uploaded"}</p></div><div className="flex flex-wrap items-center gap-2">{document && <a href={document.dataUrl} download={document.name} target="_blank" rel="noreferrer" className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800">👁️ View / Download</a>}<label htmlFor={inputId} className="cursor-pointer rounded-md bg-slate-800 px-3 py-2 text-xs font-bold text-white">{uploading ? "Uploading…" : "Upload PDF / Image"}</label><input id={inputId} type="file" accept="application/pdf,image/*" onChange={onUpload} className="sr-only" /></div></div>;
}

function HardwareInfo({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border bg-slate-50 p-3"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm font-semibold text-slate-900">{value}</p></div>;
}
