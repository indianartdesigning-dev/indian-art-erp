"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import {
  APPROVAL_STATUSES,
  COMPLETION_STATUSES,
  INSTALLATION_STATUSES,
  PAYMENT_STATUSES,
  SURVEY_STATUSES,
  SURVEY_CERTIFICATE_STATUSES,
  type TrackingDashboardData,
  type TrackingRecord,
} from "@/lib/types/tracking";

type TrackingForm = Omit<TrackingRecord,
  | "id"
  | "clientId"
  | "clientName"
  | "quotationId"
  | "invoiceId"
  | "invoiceNumber"
  | "finalWorkRecordId"
  | "finalWorkRecordNumber"
  | "manualOverrides"
  | "projectId"
  | "projectTitle"
  | "createdAt"
  | "updatedAt"
> & {
  clientId: string;
  quotationId: string;
};
type Filter = "all" | "pending" | "overdue" | "payment";
type Tone = "neutral" | "amber" | "green" | "red" | "blue";

const emptyData: TrackingDashboardData = { records: [], clients: [], surveys: [], quotations: [] };
const inputClass = "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15";
const labelClass = "block text-xs font-semibold uppercase tracking-wide text-slate-600";
const stageTitles = ["Survey", "Quotation", "Quotation approval", "Design & approval", "Printing", "Work order", "Installation", "Invoice & payment"] as const;

function emptyForm(): TrackingForm {
  return {
    clientId: "",
    workName: "",
    quotationId: "",
    surveyId: "",
    surveyStatus: "Pending",
    surveyCertificateStatus: "Pending",
    surveyCertificateRemarks: "",
    quotationNumber: "",
    approvalStatus: "Pending",
    designApprovalStatus: "Pending",
    printingStatus: "Pending",
    workOrderStatus: "Pending",
    designApprovedBy: "",
    designProofUrl: "",
    designFilePath: "",
    printingVendorName: "",
    printingSpecs: "",
    workOrderAttachmentUrl: "",
    workOrderRemarks: "",
    scheduledExecutionDate: "",
    stageDueDate: "",
    installationStatus: "Not Started",
    installationCertificateStatus: "Pending",
    installationCertificateRemarks: "",
    invoiceStatus: "Pending",
    paymentStatus: "Pending",
    paymentPendingReason: "",
  };
}

function formForRecord(record: TrackingRecord): TrackingForm {
  return {
    clientId: String(record.clientId),
    workName: record.workName || record.projectTitle || "",
    quotationId: record.quotationId === null ? "" : String(record.quotationId),
    surveyId: record.surveyId,
    surveyStatus: record.surveyStatus,
    surveyCertificateStatus: record.surveyCertificateStatus,
    surveyCertificateRemarks: record.surveyCertificateRemarks,
    quotationNumber: record.quotationNumber,
    approvalStatus: record.approvalStatus,
    designApprovalStatus: record.designApprovalStatus
      ?? (record.designApprovedBy && record.designProofUrl ? "Approved" : "Pending"),
    printingStatus: record.printingStatus ?? "Pending",
    workOrderStatus: record.workOrderStatus ?? "Pending",
    designApprovedBy: record.designApprovedBy,
    designProofUrl: record.designProofUrl,
    designFilePath: record.designFilePath,
    printingVendorName: record.printingVendorName,
    printingSpecs: record.printingSpecs,
    workOrderAttachmentUrl: record.workOrderAttachmentUrl,
    workOrderRemarks: record.workOrderRemarks,
    scheduledExecutionDate: record.scheduledExecutionDate,
    stageDueDate: record.stageDueDate,
    installationStatus: record.installationStatus,
    installationCertificateStatus: record.installationCertificateStatus,
    installationCertificateRemarks: record.installationCertificateRemarks,
    invoiceStatus: record.invoiceStatus,
    paymentStatus: record.paymentStatus,
    paymentPendingReason: record.paymentPendingReason,
  };
}

function dateLabel(value: string): string {
  if (!value) return "Not scheduled";
  return new Date(`${value}T00:00:00.000Z`).toLocaleDateString("en-IN", { timeZone: "UTC" });
}

function canOpenLink(value: string): boolean {
  if (value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function dayDifference(start: string, end: string): number {
  return Math.floor((Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / 86_400_000);
}

function currentStage(record: TrackingRecord): string {
  if (record.surveyStatus !== "Completed" && record.surveyStatus !== "Not required"
    && record.surveyCertificateStatus !== "Yes") return "Survey";
  if (!record.quotationNumber) return "Quotation";
  if (record.approvalStatus !== "Approved") return "Quotation approval";
  if (record.designApprovalStatus !== "Approved") return "Design & approval";
  if (record.printingStatus !== "Done") return "Printing";
  if (record.workOrderStatus !== "Done") return "Work order";
  if (record.installationStatus !== "Completed") return "Installation";
  if (record.invoiceStatus !== "Done" || record.paymentStatus !== "Done") return "Invoice & payment";
  return "Complete";
}

function stageIndex(record: TrackingRecord): number {
  const stage = currentStage(record);
  if (stage === "Complete") return stageTitles.length - 1;
  return Math.max(0, stageTitles.findIndex((title) => title === stage));
}

function formStageSummary(form: TrackingForm, index: number): { label: string; tone: Tone } {
  switch (index) {
    case 0:
      return form.surveyStatus === "Not required"
        ? { label: "Not required", tone: "neutral" }
        : form.surveyCertificateStatus === "Yes"
          ? { label: "Certificate received", tone: "green" }
          : form.surveyStatus === "Completed"
            ? { label: "Survey completed", tone: "green" }
            : form.surveyCertificateStatus === "No"
              ? { label: "Not received", tone: "red" }
              : { label: "Pending", tone: "amber" };
    case 1:
      return form.quotationNumber.trim()
        ? { label: "Quotation added", tone: "green" }
        : { label: "Pending", tone: "amber" };
    case 2:
      return { label: form.approvalStatus, tone: form.approvalStatus === "Approved" ? "green" : form.approvalStatus === "Rejected" ? "red" : "amber" };
    case 3:
      return form.designApprovalStatus === "Rejected"
        ? { label: "Rejected", tone: "red" }
        : form.designApprovalStatus === "Approved"
          ? { label: "Approved", tone: "green" }
          : { label: "Pending", tone: "amber" };
    case 4:
      return form.printingStatus === "Done"
        ? { label: "Completed", tone: "green" }
        : { label: "Pending", tone: "amber" };
    case 5:
      return form.workOrderStatus === "Done"
        ? { label: "Completed", tone: "green" }
        : { label: "Pending", tone: "amber" };
    case 6:
      return form.installationStatus === "Completed"
        ? { label: "Completed", tone: "green" }
        : { label: form.installationStatus, tone: form.installationStatus === "On Hold" ? "red" : "amber" };
    default:
      if (form.invoiceStatus === "Done" && form.paymentStatus === "Done") return { label: "Complete", tone: "green" };
      if (form.paymentStatus === "Partially paid") return { label: "Partially paid", tone: "amber" };
      if (form.paymentStatus === "Pending") return { label: "Payment pending", tone: "amber" };
      return { label: form.invoiceStatus === "Done" ? "Invoice created" : "Invoice pending", tone: "amber" };
  }
}

function isOverdue(record: TrackingRecord, today: string): boolean {
  if (currentStage(record) === "Complete") return false;
  return Boolean(record.stageDueDate && record.stageDueDate < today)
    || Boolean(record.scheduledExecutionDate && record.scheduledExecutionDate < today && record.installationStatus !== "Completed");
}

function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  const toneClass = {
    neutral: "bg-slate-100 text-slate-700",
    amber: "bg-amber-100 text-amber-800",
    green: "bg-emerald-100 text-emerald-800",
    red: "bg-rose-100 text-rose-800",
    blue: "bg-blue-100 text-blue-800",
  }[tone];
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${toneClass}`}>{children}</span>;
}

function StagePanel({
  index,
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  index: number;
  title: string;
  summary: { label: string; tone: Tone };
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const panelId = `tracking-stage-${index}`;
  return (
    <section className={`overflow-hidden rounded-xl border ${open ? "border-amber-300 bg-white shadow-sm" : "border-slate-200 bg-white"}`}>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={panelId} onClick={onToggle} className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-slate-50">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${open ? "bg-amber-500 text-slate-950" : "bg-slate-100 text-slate-600"}`}>{index + 1}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-900">{title}</span>
          <Badge tone={summary.tone}>{summary.label}</Badge>
          <span aria-hidden="true" className={`text-xs text-slate-500 transition-transform ${open ? "rotate-180" : ""}`}>▼</span>
        </button>
      </h3>
      {open && <div id={panelId} className="border-t border-slate-100 px-4 py-4">{children}</div>}
    </section>
  );
}

function StatusBadge({ value }: { value: string }) {
  const tone = value === "Done" || value === "Yes" || value === "Approved" || value === "Completed"
    ? "green"
    : value === "No" || value === "Rejected" || value === "On Hold"
      ? "red"
      : value === "Pending" || value === "Scheduled" || value === "In Progress" || value === "Partially paid"
        ? "amber"
        : "neutral";
  return <Badge tone={tone}>{value}</Badge>;
}

function MetricCard({ label, value, tone = "text-slate-950" }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-2 text-2xl font-bold ${tone}`}>{value}</p>
    </div>
  );
}

function TextField({
  label, value, onChange, placeholder, type = "text", required = false, multiline = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  required?: boolean;
  multiline?: boolean;
}) {
  return (
    <label className={labelClass}>
      {label}
      {multiline
        ? <textarea className={`${inputClass} min-h-20 resize-y`} required={required} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={2000} />
        : <input className={inputClass} type={type} required={required} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />}
    </label>
  );
}

function SelectField({
  label, value, options, onChange, required = false,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <label className={labelClass}>
      {label}
      <select className={inputClass} value={value} required={required} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  );
}

function StatusControl({
  label,
  value,
  options,
  labels = {},
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  labels?: Record<string, string>;
  onChange: (value: string) => void;
}) {
  const optionStyle = (option: string, selected: boolean) => {
    const tone = ["Yes", "Approved", "Done"].includes(option)
      ? "green"
      : ["No", "Rejected"].includes(option)
        ? "red"
        : "amber";
    const selectedClass = {
      green: "border-emerald-500 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-500/20",
      red: "border-rose-500 bg-rose-50 text-rose-800 ring-1 ring-rose-500/20",
      amber: "border-amber-500 bg-amber-50 text-amber-900 ring-1 ring-amber-500/20",
    }[tone];
    return selected ? selectedClass : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50";
  };
  return (
    <div>
      <span className={labelClass}>{label}</span>
      <div role="group" aria-label={label} className="mt-1.5 flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${optionStyle(option, value === option)}`}
          >
            <span aria-hidden="true" className="text-sm font-bold">{["Yes", "Approved", "Done"].includes(option) ? "✓" : ["No", "Rejected"].includes(option) ? "×" : "○"}</span>
            {labels[option] ?? option}
          </button>
        ))}
      </div>
    </div>
  );
}

async function fetchTrackingData(): Promise<TrackingDashboardData> {
  const response = await fetch("/api/tracking", { cache: "no-store" });
  const result: unknown = await response.json();
  if (!response.ok) {
    const reason = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
      ? result.error
      : "Tracking records could not be loaded.";
    throw new Error(reason);
  }
  if (typeof result !== "object" || result === null || !("records" in result) || !Array.isArray(result.records)
    || !("clients" in result) || !Array.isArray(result.clients)
    || !("surveys" in result) || !Array.isArray(result.surveys)
    || !("quotations" in result) || !Array.isArray(result.quotations)) {
    throw new Error("Tracking service returned invalid data.");
  }
  return result as TrackingDashboardData;
}

export default function TrackingPage() {
  const [data, setData] = useState<TrackingDashboardData>(emptyData);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [recordsPage, setRecordsPage] = useState(1);
  const [showAllLongTermRecords, setShowAllLongTermRecords] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [form, setForm] = useState<TrackingForm>(emptyForm);
  const [openStage, setOpenStage] = useState(0);
  const [pathCopied, setPathCopied] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await fetchTrackingData());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Tracking records could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchTrackingData()
      .then((result) => {
        if (active) {
          setData(result);
          setError("");
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Tracking records could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const today = new Date().toISOString().slice(0, 10);
  const overdueRecords = useMemo(
    () => data.records.filter((record) => isOverdue(record, today)),
    [data.records, today],
  );
  const paymentPendingRecords = useMemo(
    () => data.records.filter((record) => record.paymentStatus !== "Done"),
    [data.records],
  );
  const pendingRecords = useMemo(
    () => data.records.filter((record) => currentStage(record) !== "Complete"),
    [data.records],
  );
  const longTermRecords = useMemo(() => data.records.filter((record) => (
    currentStage(record) !== "Complete"
    && Boolean(record.scheduledExecutionDate)
    && dayDifference(record.createdAt.slice(0, 10), record.scheduledExecutionDate) >= 30
  )), [data.records]);

  const visibleRecords = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return data.records.filter((record) => {
      const matchesFilter = filter === "all"
        || (filter === "pending" && currentStage(record) !== "Complete")
        || (filter === "overdue" && overdueRecords.some((item) => item.id === record.id))
        || (filter === "payment" && record.paymentStatus !== "Done");
      const searchable = [
        record.surveyId,
        record.clientName,
        record.workName,
        record.quotationNumber,
        record.printingVendorName,
      ].join(" ").toLocaleLowerCase();
      return matchesFilter && (!normalizedQuery || searchable.includes(normalizedQuery));
    });
  }, [data.records, filter, overdueRecords, query]);
  const recordPageSize = 50;
  const recordPageCount = Math.max(1, Math.ceil(visibleRecords.length / recordPageSize));
  const visibleRecordPage = Math.min(recordsPage, recordPageCount);
  const pagedRecords = visibleRecords.slice(
    (visibleRecordPage - 1) * recordPageSize,
    visibleRecordPage * recordPageSize
  );

  const openNewRecord = () => {
    setEditingId("");
    setForm(emptyForm());
    setOpenStage(0);
    setPathCopied(false);
    setError("");
    setMessage("");
    setDrawerOpen(true);
  };

  const refreshRecords = () => {
    void loadData();
  };

  const openRecord = (record: TrackingRecord) => {
    setEditingId(record.id);
    setForm(formForRecord(record));
    setOpenStage(stageIndex(record));
    setPathCopied(false);
    setError("");
    setMessage("");
    setDrawerOpen(true);
  };

  const updateField = <K extends keyof TrackingForm,>(key: K, value: TrackingForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const selectClient = (clientId: string) => {
    setForm((current) => {
      const selectedQuotation = data.quotations.find((quotation) => quotation.id === Number(current.quotationId));
      const selectedSurvey = data.surveys.find((survey) => survey.id === current.surveyId);
      const clearQuotation = Boolean(selectedQuotation && String(selectedQuotation.clientId) !== clientId);
      const clearSurvey = Boolean(selectedSurvey?.clientId && String(selectedSurvey.clientId) !== clientId);
      return {
        ...current,
        clientId,
        quotationId: clearQuotation ? "" : current.quotationId,
        quotationNumber: clearQuotation ? "" : current.quotationNumber,
        surveyId: clearSurvey ? "" : current.surveyId,
      };
    });
  };

  const selectQuotation = (quotationNumber: string) => {
    setForm((current) => {
      const normalizedNumber = quotationNumber.trim().toLocaleLowerCase();
      const matchingQuotations = data.quotations.filter((quotation) =>
        quotation.quotationNumber.toLocaleLowerCase() === normalizedNumber);
      const quotation = matchingQuotations.find((entry) => entry.clientId === Number(current.clientId))
        ?? matchingQuotations[0];
      if (!quotation) return { ...current, quotationId: "", quotationNumber };

      const relatedSurveys = data.surveys.filter((survey) => (
        survey.clientId === quotation.clientId && !survey.archived
      ));
      const existingSurvey = data.surveys.find((survey) => survey.id === current.surveyId);
      const surveyId = quotation.surveyId
        || (relatedSurveys.length === 1 ? relatedSurveys[0].id : "")
        || (existingSurvey?.clientId === quotation.clientId ? existingSurvey.id : "");
      return {
        ...current,
        quotationId: String(quotation.id),
        quotationNumber: quotation.quotationNumber,
        clientId: String(quotation.clientId),
        workName: current.workName.trim() ? current.workName : quotation.workName,
        surveyId,
      };
    });
  };

  const selectSurvey = (surveyId: string) => {
    const survey = data.surveys.find((entry) => entry.id === surveyId);
    setForm((current) => {
      const selectedQuotation = data.quotations.find((quotation) => quotation.id === Number(current.quotationId));
      const clientId = survey?.clientId ? String(survey.clientId) : current.clientId;
      const clearQuotation = Boolean(selectedQuotation && String(selectedQuotation.clientId) !== clientId);
      return {
        ...current,
        surveyId,
        clientId,
        quotationId: clearQuotation ? "" : current.quotationId,
        quotationNumber: clearQuotation ? "" : current.quotationNumber,
      };
    });
  };

  const copyDesignPath = async () => {
    if (!form.designFilePath.trim()) {
      setError("Enter the exact design file path before copying it.");
      return;
    }
    if (!navigator.clipboard) {
      setError("Clipboard access is unavailable. Select the path and copy it manually.");
      return;
    }
    try {
      await navigator.clipboard.writeText(form.designFilePath);
      setPathCopied(true);
      window.setTimeout(() => setPathCopied(false), 1800);
    } catch {
      setError("The design file path could not be copied. Select it and copy it manually.");
    }
  };

  const renderStageFields = (index: number): ReactNode => {
    switch (index) {
      case 0:
        return (
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Survey status"
              value={form.surveyStatus}
              options={SURVEY_STATUSES}
              onChange={(value) => updateField("surveyStatus", value as TrackingForm["surveyStatus"])}
            />
            <div>
              <StatusControl
                label="Survey certificate"
                value={form.surveyCertificateStatus}
                options={SURVEY_CERTIFICATE_STATUSES}
                labels={{ Yes: "Received", No: "Not received" }}
                onChange={(value) => updateField("surveyCertificateStatus", value as TrackingForm["surveyCertificateStatus"])}
              />
            </div>
            <div className="sm:col-span-2">
              <TextField
                label={form.surveyCertificateStatus === "No" ? "Reason certificate is not received" : "Survey certificate remarks"}
                value={form.surveyCertificateRemarks}
                onChange={(value) => updateField("surveyCertificateRemarks", value)}
                multiline
                required={form.surveyCertificateStatus === "No"}
              />
            </div>
          </div>
        );
      case 1:
        return (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
            <span className="font-semibold text-slate-600">Linked quotation:</span>{" "}
            <span className="font-mono font-bold text-slate-900">{form.quotationNumber || "Not linked"}</span>
          </div>
        );
      case 2:
        return (
          <StatusControl
            label="Quotation approval"
            value={form.approvalStatus}
            options={APPROVAL_STATUSES}
            labels={{ Approved: "Approve", Rejected: "Reject" }}
            onChange={(value) => updateField("approvalStatus", value as TrackingForm["approvalStatus"])}
          />
        );
      case 3:
        return (
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <SelectField label="Design approval" value={form.designApprovalStatus} options={APPROVAL_STATUSES} onChange={(value) => updateField("designApprovalStatus", value as TrackingForm["designApprovalStatus"])} />
            </div>
            <TextField label="Approved by" value={form.designApprovedBy} onChange={(value) => updateField("designApprovedBy", value)} />
            <div>
              <TextField label="Proof attachment URL" value={form.designProofUrl} onChange={(value) => updateField("designProofUrl", value)} placeholder="https://… or /files/…" />
              {form.designProofUrl && canOpenLink(form.designProofUrl) && <a href={form.designProofUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-block text-xs font-semibold text-blue-700 underline">Open proof attachment</a>}
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="design-file-path" className={labelClass}>Exact file path / folder location</label>
              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                <input id="design-file-path" className={`${inputClass} mt-0 min-w-0 flex-1 font-mono text-xs`} value={form.designFilePath} onChange={(event) => updateField("designFilePath", event.target.value)} placeholder="D:/Designs/Client_Name/file.cdr" />
                <button type="button" onClick={() => void copyDesignPath()} className="shrink-0 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">{pathCopied ? "Copied ✓" : "Copy path"}</button>
              </div>
            </div>
          </div>
        );
      case 4:
        return (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <SelectField label="Printing status" value={form.printingStatus} options={COMPLETION_STATUSES} onChange={(value) => updateField("printingStatus", value as TrackingForm["printingStatus"])} />
            </div>
            <TextField label="Printing vendor" value={form.printingVendorName} onChange={(value) => updateField("printingVendorName", value)} />
            <TextField label="Printing specifications" value={form.printingSpecs} onChange={(value) => updateField("printingSpecs", value)} placeholder="Material, size, resolution, finish…" />
          </div>
        );
      case 5:
        return (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <SelectField label="Work order status" value={form.workOrderStatus} options={COMPLETION_STATUSES} onChange={(value) => updateField("workOrderStatus", value as TrackingForm["workOrderStatus"])} />
            </div>
            <div>
              <TextField label="Work order attachment URL" value={form.workOrderAttachmentUrl} onChange={(value) => updateField("workOrderAttachmentUrl", value)} placeholder="https://… or /files/…" />
              {form.workOrderAttachmentUrl && canOpenLink(form.workOrderAttachmentUrl) && <a href={form.workOrderAttachmentUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-block text-xs font-semibold text-blue-700 underline">Open work order attachment</a>}
            </div>
            <TextField label="Work order remarks" value={form.workOrderRemarks} onChange={(value) => updateField("workOrderRemarks", value)} />
          </div>
        );
      case 6:
        return (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Scheduled execution date" type="date" value={form.scheduledExecutionDate} onChange={(value) => updateField("scheduledExecutionDate", value)} />
            <TextField label="Next stage due date" type="date" value={form.stageDueDate} onChange={(value) => updateField("stageDueDate", value)} />
            <SelectField label="Installation status" value={form.installationStatus} options={INSTALLATION_STATUSES} onChange={(value) => updateField("installationStatus", value as TrackingForm["installationStatus"])} />
            <StatusControl
              label="Installation certificate"
              value={form.installationCertificateStatus}
              options={SURVEY_CERTIFICATE_STATUSES}
              labels={{ Yes: "Received", No: "Not received" }}
              onChange={(value) => updateField("installationCertificateStatus", value as TrackingForm["installationCertificateStatus"])}
            />
            <div className="sm:col-span-2">
              <TextField
                label={form.installationCertificateStatus === "No" ? "Reason certificate is not received" : "Installation certificate remarks"}
                value={form.installationCertificateRemarks}
                onChange={(value) => updateField("installationCertificateRemarks", value)}
                multiline
                required={form.installationCertificateStatus === "No"}
              />
            </div>
          </div>
        );
      default:
        return (
          <div className="grid gap-5 sm:grid-cols-2">
            <StatusControl
              label="Invoice status"
              value={form.invoiceStatus}
              options={COMPLETION_STATUSES}
              onChange={(value) => updateField("invoiceStatus", value as TrackingForm["invoiceStatus"])}
            />
            <StatusControl
              label="Payment status"
              value={form.paymentStatus}
              options={PAYMENT_STATUSES}
              labels={{ Done: "Paid / done" }}
              onChange={(value) => updateField("paymentStatus", value as TrackingForm["paymentStatus"])}
            />
            {form.paymentStatus === "Pending" && <div className="sm:col-span-2"><TextField label="Pending payment reason" value={form.paymentPendingReason} onChange={(value) => updateField("paymentPendingReason", value)} multiline /></div>}
          </div>
        );
    }
  };

  const saveRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const body = editingId ? { id: editingId, ...form } : form;
    try {
      const response = await fetch("/api/tracking", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const reason = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error
          : "The tracking record could not be saved.";
        throw new Error(reason);
      }
      setDrawerOpen(false);
      setMessage(editingId ? "Tracking record updated." : "Tracking record created.");
      await loadData();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The tracking record could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const deleteRecord = async (record: TrackingRecord) => {
    const workLabel = record.workName ? ` (${record.workName})` : "";
    if (!window.confirm(
      `Permanently delete the tracking record for ${record.clientName}${workLabel}? Its linked Site Survey, Quotation, and Invoice will not be deleted.`,
    )) return;

    setDeletingId(record.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/tracking", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: record.id }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const reason = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error
          : "The tracking record could not be deleted.";
        throw new Error(reason);
      }
      setData((current) => ({
        ...current,
        records: current.records.filter((item) => item.id !== record.id),
      }));
      setMessage("Tracking record deleted. Linked ERP records were not changed.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "The tracking record could not be deleted.");
    } finally {
      setDeletingId("");
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link href="/" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-slate-600 hover:text-slate-950">← Dashboard</Link>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-700">Production control</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">Signage Tracking</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-600">Follow each signage work from survey or quotation through installation, invoicing, and payment.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={refreshRecords} disabled={loading} className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Refresh</button>
            <button type="button" onClick={openNewRecord} className="rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400">New tracking record</button>
          </div>
        </header>

        {error && !drawerOpen && <div role="alert" className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
        {message && !drawerOpen && <div role="status" className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</div>}

        <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Tracking summary">
          <MetricCard label="Total tracked" value={data.records.length} />
          <MetricCard label="Pending works" value={pendingRecords.length} tone="text-amber-700" />
          <MetricCard label="Overdue stages" value={overdueRecords.length} tone="text-rose-700" />
          <MetricCard label="Payments pending" value={paymentPendingRecords.length} tone="text-blue-700" />
        </section>

        {longTermRecords.length > 0 && (
          <section aria-label="Long-term order reminders" className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-bold text-amber-950">Long-term order reminders</h2>
                <p className="mt-1 text-sm text-amber-800">These open orders were booked at least 30 days before their scheduled execution date.</p>
              </div>
              <Badge tone="amber">{longTermRecords.length} reminder{longTermRecords.length === 1 ? "" : "s"}</Badge>
            </div>
            <ul className="mt-3 grid gap-2 md:grid-cols-2">
              {(showAllLongTermRecords ? longTermRecords : longTermRecords.slice(0, 8)).map((record) => (
                <li key={record.id}>
                  <button type="button" onClick={() => openRecord(record)} className="w-full rounded-lg border border-amber-200 bg-white/70 px-3 py-2 text-left text-sm hover:bg-white">
                    <span className="font-semibold text-slate-900">{record.clientName} · {record.workName || record.surveyId || record.quotationNumber}</span>
                    <span className="mt-1 block text-xs text-amber-800">Execution scheduled {dateLabel(record.scheduledExecutionDate)} · Next stage: {currentStage(record)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {longTermRecords.length > 8 && (
              <button type="button" onClick={() => setShowAllLongTermRecords((shown) => !shown)} className="mt-3 text-sm font-semibold text-amber-900 underline">
                {showAllLongTermRecords ? "Show fewer reminders" : `Show all ${longTermRecords.length} reminders`}
              </button>
            )}
          </section>
        )}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <div>
              <h2 className="font-bold">Tracked signage work</h2>
              <p className="mt-1 text-xs text-slate-500">{loading ? "Loading saved records…" : `${visibleRecords.length} of ${data.records.length} records`}</p>
            </div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search survey, client, work name, quotation…"
                aria-label="Search tracking records"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm sm:w-72 sm:flex-none"
              />
              <select aria-label="Filter tracking records" value={filter} onChange={(event) => setFilter(event.target.value as Filter)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                <option value="all">All records</option>
                <option value="pending">Pending works</option>
                <option value="overdue">Overdue stages</option>
                <option value="payment">Payment pending</option>
              </select>
            </div>
          </div>

          {loading && data.records.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">Loading tracking records…</p>
          ) : visibleRecords.length === 0 ? (
            <div className="p-8 text-center">
              <p className="font-semibold text-slate-700">{data.records.length ? "No records match these filters." : "No signage tracking records yet."}</p>
              <p className="mt-1 text-sm text-slate-500">{data.records.length ? "Change your search or filter." : "Create a record to start tracking signage work through production."}</p>
              {!data.records.length && <button type="button" onClick={openNewRecord} className="mt-4 rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400">Create tracking record</button>}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] table-fixed text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="w-[19%] px-4 py-3">Survey / client</th>
                    <th scope="col" className="w-[14%] px-4 py-3">WORK NAME</th>
                    <th scope="col" className="w-[17%] px-4 py-3">Current stage</th>
                    <th scope="col" className="w-[12%] px-4 py-3">Execution</th>
                    <th scope="col" className="w-[12%] px-4 py-3">Installation</th>
                    <th scope="col" className="w-[12%] px-4 py-3">Payment</th>
                    <th scope="col" className="w-[14%] px-4 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedRecords.map((record) => (
                    <tr key={record.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3.5">
                        <p className="font-mono text-xs font-bold text-amber-800">{record.surveyId || "No survey linked"}</p>
                        <p className="mt-1 max-w-[220px] truncate font-semibold text-slate-900" title={record.clientName}>{record.clientName}</p>
                      </td>
                      <td className="px-4 py-3.5 text-slate-700"><span className="block max-w-[180px] truncate" title={record.workName || "No work name"}>{record.workName || "—"}</span></td>
                      <td className="px-4 py-3.5"><Badge tone={currentStage(record) === "Complete" ? "green" : "amber"}>{currentStage(record)}</Badge></td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-slate-700">{dateLabel(record.scheduledExecutionDate)}</td>
                      <td className="px-4 py-3.5"><StatusBadge value={record.installationStatus} /></td>
                      <td className="px-4 py-3.5">
                        <StatusBadge value={record.paymentStatus} />
                        {record.paymentPendingReason && <p className="mt-1 max-w-48 truncate text-xs text-slate-500" title={record.paymentPendingReason}>{record.paymentPendingReason}</p>}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex justify-end gap-2 whitespace-nowrap">
                        <button type="button" onClick={() => openRecord(record)} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-white">Details</button>
                        <button
                          type="button"
                          onClick={() => void deleteRecord(record)}
                          disabled={Boolean(deletingId)}
                          className="rounded-md border border-rose-300 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {deletingId === record.id ? "Deleting…" : "Delete"}
                        </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {visibleRecords.length > recordPageSize && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
              <span>Showing {(visibleRecordPage - 1) * recordPageSize + 1}–{Math.min(visibleRecordPage * recordPageSize, visibleRecords.length)} of {visibleRecords.length}</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setRecordsPage((page) => Math.max(1, page - 1))} disabled={visibleRecordPage <= 1} className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">Previous</button>
                <span className="self-center">Page {visibleRecordPage} of {recordPageCount}</span>
                <button type="button" onClick={() => setRecordsPage((page) => Math.min(recordPageCount, page + 1))} disabled={visibleRecordPage >= recordPageCount} className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40">Next</button>
              </div>
            </div>
          )}
        </section>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button type="button" aria-label="Close tracking details" onClick={() => setDrawerOpen(false)} className="absolute inset-0 cursor-default bg-slate-950/45" />
          <aside role="dialog" aria-modal="true" aria-labelledby="tracking-drawer-title" className="relative flex h-full w-full max-w-3xl flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-amber-700">{editingId ? "Tracking details" : "New signage workflow"}</p>
                <h2 id="tracking-drawer-title" className="mt-1 text-xl font-bold">{editingId ? form.workName || form.surveyId || form.quotationNumber : "Create tracking record"}</h2>
              </div>
              <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close" className="rounded-lg border border-slate-300 px-3 py-1.5 text-lg leading-none text-slate-600 hover:bg-slate-50">×</button>
            </div>
            <form onSubmit={saveRecord} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
                {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</div>}
                <section aria-labelledby="record-links-heading" className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 id="record-links-heading" className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-600">Linked records</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className={labelClass}>
                      Client *
                      <select className={inputClass} required value={form.clientId} onChange={(event) => selectClient(event.target.value)}>
                        <option value="">Select a saved client</option>
                        {data.clients.map((client) => <option key={client.id} value={client.id} disabled={!client.active && client.id !== Number(form.clientId)}>{client.name}{client.active ? "" : " (Inactive)"}</option>)}
                      </select>
                    </label>
                    <label className={labelClass}>
                      WORK NAME
                      <input className={inputClass} value={form.workName} onChange={(event) => updateField("workName", event.target.value)} placeholder="Enter signage work name" maxLength={200} />
                    </label>
                    <label className={labelClass}>
                      Quotation Number
                      <input
                        className={inputClass}
                        list="tracking-quotation-options"
                        value={form.quotationNumber}
                        onChange={(event) => selectQuotation(event.target.value)}
                        placeholder="Search or enter a quotation number"
                        maxLength={120}
                      />
                      <datalist id="tracking-quotation-options">
                        {data.quotations
                          .filter((quotation) => !form.clientId || quotation.clientId === Number(form.clientId))
                          .map((quotation) => <option key={quotation.id} value={quotation.quotationNumber}>{quotation.workName || quotation.status}</option>)}
                      </datalist>
                    </label>
                    <label className={labelClass}>
                      Site Survey (optional)
                      <select className={inputClass} value={form.surveyId} onChange={(event) => selectSurvey(event.target.value)}>
                        <option value="">No survey linked</option>
                        {data.surveys
                          .filter((survey) => !form.clientId || survey.clientId === null || survey.clientId === Number(form.clientId))
                          .map((survey) => <option key={survey.id} value={survey.id} disabled={survey.archived && survey.id !== form.surveyId}>{survey.id} · {survey.clientName} · {survey.branchName} · {dateLabel(survey.surveyDate)}{survey.archived ? " (Archived)" : ""}</option>)}
                      </select>
                    </label>
                    {editingId && (() => {
                      const linkedRecord = data.records.find((record) => record.id === editingId);
                      if (!linkedRecord) return null;
                      return (
                        <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3 text-xs sm:col-span-2 sm:grid-cols-2">
                          <p><span className="font-bold text-slate-600">Linked invoice:</span> {linkedRecord.invoiceNumber || "Not linked"}</p>
                          <p><span className="font-bold text-slate-600">Final work record:</span> {linkedRecord.finalWorkRecordNumber || "Not linked"}</p>
                        </div>
                      );
                    })()}
                  </div>
                </section>
                <div className="space-y-2.5">
                  {stageTitles.map((title, index) => (
                    <StagePanel
                      key={title}
                      index={index}
                      title={title}
                      summary={formStageSummary(form, index)}
                      open={openStage === index}
                      onToggle={() => setOpenStage((current) => current === index ? -1 : index)}
                    >
                      {renderStageFields(index)}
                    </StagePanel>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-4">
                <button type="button" onClick={() => setDrawerOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-60">
                  {saving ? "Saving…" : editingId ? "Save changes" : "Create tracking record"}
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </main>
  );
}
