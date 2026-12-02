"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { defaultCompanyDocumentSettings, type CompanyProfile } from "@/lib/company-types";
import type { FinalWorkDocument, FinalWorkRecord, FinalWorkStatus } from "@/lib/accounting-types";
import type { WorkDocumentKind, WorkPhotoPhase } from "@/lib/work-record-documents";
import { downloadFinalWorkRecordPdf } from "@/lib/final-work-pdf";

type ClientOption = { id: number; name: string; companyName?: string; active?: boolean };
type RecordForm = Omit<FinalWorkRecord, "id" | "recordNumber" | "companySnapshot" | "documents" | "financialYear" | "archived" | "idempotencyKey" | "createdAt" | "updatedAt">;
type PendingAttachment = { file: File; kind: WorkDocumentKind; photoPhase?: WorkPhotoPhase };
type DocumentPreview = { url: string; fileName: string; mediaType: string; revokeOnClose: boolean };
const statuses: FinalWorkStatus[] = ["Planned", "In Progress", "Completed", "Pending Certificate", "Submitted", "Approved", "Closed"];
const kinds: Array<{ value: WorkDocumentKind; label: string }> = [
  { value: "certificate", label: "Implementation / Completion Certificate" },
  { value: "seal-signature", label: "Seal & Signature Document" },
  { value: "supporting", label: "Supporting Document" },
  { value: "work-photo", label: "Work Photo" },
];
const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500";
const money = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatFileSize = (size: number) => size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / (1024 * 1024)).toFixed(2)} MB`;
const blankForm = (companyId = ""): RecordForm => ({ companyId: Number(companyId), workName: "", workForName: "", workOrderNumber: "", workOrderDate: "", workLocation: "", workValue: 0, workStartDate: "", completionDate: "", status: "Planned", clientId: null, clientName: "", quotationReference: "", invoiceReference: "", purchaseOrderReference: "", certificateOfficerName: "", certificateOfficerDesignation: "", remarks: "" });

async function preparePdfImage(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  try {
    const maxDimension = 1600;
    const scale = Math.min(1, maxDimension / bitmap.width, maxDimension / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("An uploaded image could not be prepared for the PDF.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.84);
  } finally {
    bitmap.close();
  }
}

function PendingFileThumbnail({ file, onPreview }: { file: File; onPreview: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.addEventListener("load", () => setUrl(typeof reader.result === "string" ? reader.result : ""));
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);
  return file.type.startsWith("image/") && url
    ? <button type="button" onClick={onPreview} aria-label={`Preview ${file.name}`} className="shrink-0"><Image src={url} alt={file.name} width={80} height={64} unoptimized className="h-16 w-20 rounded border border-slate-200 object-cover" /></button>
    : null;
}

export default function FinalWorkRecordsPage() {
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [records, setRecords] = useState<FinalWorkRecord[]>([]);
  const [companyId, setCompanyId] = useState("all");
  const [clientId, setClientId] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [form, setForm] = useState<RecordForm>(blankForm());
  const [editingId, setEditingId] = useState<number | null>(null);
  const [recordRequestKey, setRecordRequestKey] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [removedDocumentIds, setRemovedDocumentIds] = useState<string[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<FinalWorkRecord | null>(null);
  const [uploadKind, setUploadKind] = useState<WorkDocumentKind>("certificate");
  const [uploadPhotoPhase, setUploadPhotoPhase] = useState<WorkPhotoPhase>("before");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [previewTarget, setPreviewTarget] = useState<DocumentPreview | null>(null);
  const [documentPreviews, setDocumentPreviews] = useState<Record<string, string>>({});
  const documentPreviewUrls = useRef<Record<string, string>>({});
  const [loadingPreviews, setLoadingPreviews] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pdfGeneratingId, setPdfGeneratingId] = useState<number | null>(null);
  const [deletingRecordId, setDeletingRecordId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const pageSize = 25;

  useEffect(() => () => {
    if (previewTarget?.revokeOnClose) URL.revokeObjectURL(previewTarget.url);
  }, [previewTarget]);
  useEffect(() => () => {
    Object.values(documentPreviewUrls.current).forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const loadRecords = async (selectedCompanyId: string) => {
    const query = selectedCompanyId && selectedCompanyId !== "all" ? `?companyId=${selectedCompanyId}` : "";
    const response = await fetch(`/api/final-work-records${query}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Final work records could not be loaded.");
    setRecords(Array.isArray(data) ? data as FinalWorkRecord[] : []);
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [sessionResponse, recordsResponse] = await Promise.all([
          fetch("/api/auth", { cache: "no-store" }),
          fetch("/api/final-work-records", { cache: "no-store" }),
        ]);
        const [sessionData, recordsData]: [unknown, unknown] = await Promise.all([sessionResponse.json(), recordsResponse.json()]);
        if (!sessionResponse.ok || typeof sessionData !== "object" || sessionData === null
          || !("user" in sessionData) || typeof sessionData.user !== "object" || sessionData.user === null
          || !("role" in sessionData.user)) throw new Error("Your session could not be verified.");
        if (!recordsResponse.ok) throw new Error(typeof recordsData === "object" && recordsData !== null && "error" in recordsData && typeof recordsData.error === "string" ? recordsData.error : "Final work records could not be loaded.");
        if (!Array.isArray(recordsData)) throw new Error("Final work records API returned an invalid response.");
        const visibleRecords = recordsData as FinalWorkRecord[];
        if (!active) return;
        if (sessionData.user.role === "worker") {
          setRecords(visibleRecords);
          const uniqueCompanies = new Map(visibleRecords.map((record) => [
            record.companyId,
            { ...defaultCompanyDocumentSettings(), ...record.companySnapshot, active: true },
          ]));
          setCompanies([...uniqueCompanies.values()]);
          const uniqueClients = new Map(visibleRecords.filter((record) => record.clientId).map((record) => [
            record.clientId!,
            { id: record.clientId!, name: record.clientName, companyName: record.companySnapshot.companyName, active: true },
          ]));
          setClients([...uniqueClients.values()]);
        } else {
          const [companyResponse, clientResponse] = await Promise.all([
            fetch("/api/companies", { cache: "no-store" }),
            fetch("/api/clients", { cache: "no-store" }),
          ]);
          const [companyData, clientData]: [unknown, unknown] = await Promise.all([companyResponse.json(), clientResponse.json()]);
          if (!companyResponse.ok || !clientResponse.ok) throw new Error("Company and client options could not be loaded.");
          if (!Array.isArray(companyData) || !Array.isArray(clientData)) throw new Error("Company and client APIs returned invalid data.");
          setCompanies(companyData as CompanyProfile[]);
          setClients((clientData as ClientOption[]).filter((client) => client.active !== false));
          setRecords(visibleRecords);
        }
        setCompanyId("all");
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Final work records could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => records.filter((record) =>
    (statusFilter === "all" || record.status === statusFilter)
    && (clientId === "all" || record.clientId === Number(clientId))
    && (!startDate || (record.workStartDate || record.workOrderDate) >= startDate)
    && (!endDate || (record.completionDate || record.workStartDate || record.workOrderDate) <= endDate)
    && (!search.trim() || `${record.recordNumber} ${record.workName} ${record.workForName} ${record.workOrderNumber} ${record.workLocation} ${record.clientName}`.toLowerCase().includes(search.trim().toLowerCase()))
  ).sort((left, right) => right.recordNumber.localeCompare(left.recordNumber)), [records, statusFilter, clientId, startDate, endDate, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageRecords = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const clearDocumentPreviews = () => {
    Object.values(documentPreviewUrls.current).forEach((url) => URL.revokeObjectURL(url));
    documentPreviewUrls.current = {};
    setDocumentPreviews({});
  };

  const openAdd = () => { clearDocumentPreviews(); const selected = companyId !== "all" ? companyId : String(companies.find((company) => company.active)?.id ?? companies[0]?.id ?? ""); setEditingId(null); setRecordRequestKey(crypto.randomUUID()); setPendingAttachments([]); setRemovedDocumentIds([]); setForm(blankForm(selected)); setError(""); setSuccess(""); setShowForm(true); };
  const openEdit = (record: FinalWorkRecord) => {
    clearDocumentPreviews();
    setEditingId(record.id);
    setRecordRequestKey("");
    setPendingAttachments([]);
    setRemovedDocumentIds([]);
    setError("");
    setSuccess("");
    const { companyId: selectedCompanyId, ...values } = record;
    setForm({ ...values, companyId: selectedCompanyId });
    setShowForm(true);
  };

  const addFiles = (files: FileList | null, kind: WorkDocumentKind, photoPhase?: WorkPhotoPhase) => {
    const selectedFiles = Array.from(files ?? []);
    if (selectedFiles.length === 0) return;
    const invalid = selectedFiles.find((file) => !["application/pdf", "image/jpeg", "image/png"].includes(file.type) || (kind === "work-photo" && file.type === "application/pdf") || file.size <= 0 || file.size > 10 * 1024 * 1024);
    if (invalid) { setError(`${invalid.name}: choose a non-empty ${kind === "work-photo" ? "JPG, JPEG or PNG image" : "PDF, JPG, JPEG or PNG file"} no larger than 10 MB.`); return; }
    const totalPendingBytes = pendingAttachments.reduce((total, attachment) => total + attachment.file.size, 0);
    const addingBytes = selectedFiles.reduce((total, file) => total + file.size, 0);
    const replacingBytes = kind === "certificate" || kind === "seal-signature"
      ? pendingAttachments.filter((attachment) => attachment.kind === kind).reduce((total, attachment) => total + attachment.file.size, 0)
      : 0;
    if (totalPendingBytes - replacingBytes + addingBytes > 30 * 1024 * 1024) { setError("Selected uploads must total 30 MB or less."); return; }
    if (kind === "certificate" || kind === "seal-signature") {
      const replaceIds = records.find((record) => record.id === editingId)?.documents.filter((document) => document.kind === kind).map((document) => document.id) ?? [];
      setRemovedDocumentIds((current) => [...new Set([...current, ...replaceIds])]);
      setPendingAttachments((current) => [...current.filter((entry) => entry.kind !== kind), ...selectedFiles.slice(-1).map((file) => ({ file, kind, photoPhase }))]);
    } else {
      setPendingAttachments((current) => [...current, ...selectedFiles.map((file) => ({ file, kind, photoPhase }))]);
    }
    setError("");
  };

  const toggleRemoveDocument = (documentId: string) => setRemovedDocumentIds((current) => current.includes(documentId) ? current.filter((id) => id !== documentId) : [...current, documentId]);
  const removePendingAttachment = (index: number) => {
    const removed = pendingAttachments[index];
    setPendingAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index));
    if (removed && (removed.kind === "certificate" || removed.kind === "seal-signature")) {
      const existingIds = editingRecord?.documents.filter((document) => document.kind === removed.kind).map((document) => document.id) ?? [];
      setRemovedDocumentIds((current) => current.filter((id) => !existingIds.includes(id)));
    }
  };

  const saveRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      setSaving(true);
      setError("");
      setSuccess("");
      const body = new FormData();
      body.set("record", JSON.stringify({ ...form, id: editingId, idempotencyKey: editingId === null ? recordRequestKey : undefined, companyId: Number(form.companyId), workValue: Number(form.workValue) }));
      body.set("attachmentSpecs", JSON.stringify(pendingAttachments.map(({ kind, photoPhase }) => ({ kind, photoPhase }))));
      body.set("removeDocumentIds", JSON.stringify(removedDocumentIds));
      pendingAttachments.forEach(({ file }) => body.append("attachment", file, file.name));
      const response = await fetch("/api/final-work-records", { method: editingId === null ? "POST" : "PUT", body });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Final work record could not be saved.");
      setShowForm(false);
      setEditingId(null);
      setRecordRequestKey("");
      setPendingAttachments([]);
      setRemovedDocumentIds([]);
      const savedRecord = data as FinalWorkRecord;
      const savedCompanyId = String(savedRecord.companyId);
      setCompanyId(savedCompanyId);
      setClientId("all");
      setStatusFilter("all");
      setStartDate("");
      setEndDate("");
      setSearch("");
      setPage(0);
      setSuccess(`${savedRecord.recordNumber} saved successfully.`);
      try {
        await loadRecords(savedCompanyId);
      } catch (loadError) {
        setError(`Record saved, but the list could not be refreshed: ${loadError instanceof Error ? loadError.message : "refresh failed"}`);
      }
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Final work record could not be saved."); }
    finally { setSaving(false); }
  };

  const deleteRecord = async (record: FinalWorkRecord) => {
    if (!window.confirm(`Permanently delete ${record.recordNumber} and all linked documents? This cannot be undone.`)) return;
    setDeletingRecordId(record.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/final-work-records", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: record.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Final work record could not be deleted.");
      setRecords((current) => current.filter((entry) => entry.id !== record.id));
      setPage(0);
      setSelectedRecord(null);
      setSuccess(`${record.recordNumber} deleted successfully.`);
      if (typeof data.warning === "string") setError(data.warning);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Final work record could not be deleted.");
    } finally {
      setDeletingRecordId(null);
    }
  };

  const uploadDocument = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedRecord || !uploadFile) { setError("Choose a record and a file to upload."); return; }
    const uploadError = !["application/pdf", "image/jpeg", "image/png"].includes(uploadFile.type) || uploadFile.size <= 0 || uploadFile.size > 10 * 1024 * 1024
      ? "Choose a non-empty PDF, JPG, JPEG or PNG file no larger than 10 MB."
      : uploadKind === "work-photo" && uploadPhotoPhase !== "before" && uploadPhotoPhase !== "after"
        ? "Choose whether the work photo is before or after completion."
        : "";
    if (uploadError) { setError(uploadError); return; }
    const body = new FormData();
    body.set("file", uploadFile);
    body.set("kind", uploadKind);
    if (uploadKind === "work-photo") body.set("photoPhase", uploadPhotoPhase);
    try {
      setUploading(true);
      setError("");
      const response = await fetch(`/api/final-work-records/${selectedRecord.id}/documents`, { method: "POST", body });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Document upload failed.");
      setUploadFile(null);
      await loadRecords(companyId);
      const query = companyId !== "all" ? `?companyId=${companyId}` : "";
      const refreshedResponse = await fetch(`/api/final-work-records${query}`, { cache: "no-store" });
      const refreshedRecords = await refreshedResponse.json() as FinalWorkRecord[];
      if (!refreshedResponse.ok) throw new Error("Document uploaded, but the register could not be refreshed.");
      const updated = refreshedRecords.find((record) => record.id === selectedRecord.id);
      if (updated) setSelectedRecord(updated);
    } catch (uploadError) { setError(uploadError instanceof Error ? uploadError.message : "Document upload failed."); }
    finally { setUploading(false); }
  };

  const openDocument = async (recordId: number, documentId: string, fileName: string) => {
    try {
      const response = await fetch(`/api/final-work-records/${recordId}/documents/${documentId}`);
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || "Document could not be opened."); }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (documentError) { setError(documentError instanceof Error ? documentError.message : "Document could not be opened."); }
  };

  const fetchDocumentBlob = async (recordId: number, documentId: string) => {
    const response = await fetch(`/api/final-work-records/${recordId}/documents/${documentId}`);
    if (!response.ok) {
      const data = await response.json() as { error?: string };
      throw new Error(data.error || "Document could not be opened.");
    }
    return response.blob();
  };

  const downloadRecordPdf = async (record: FinalWorkRecord) => {
    setPdfGeneratingId(record.id);
    setError("");
    try {
      const imageDataByDocumentId: Record<string, string> = {};
      for (const attachment of record.documents.filter((document) => document.mediaType.startsWith("image/"))) {
        const blob = await fetchDocumentBlob(record.id, attachment.id);
        imageDataByDocumentId[attachment.id] = await preparePdfImage(blob);
      }
      downloadFinalWorkRecordPdf(record, imageDataByDocumentId);
    } catch (pdfError) {
      setError(pdfError instanceof Error ? pdfError.message : "The Final Work Record PDF could not be generated.");
    } finally {
      setPdfGeneratingId(null);
    }
  };

  const previewDocument = async (recordId: number, attachment: FinalWorkDocument) => {
    try {
      setError("");
      const blob = await fetchDocumentBlob(recordId, attachment.id);
      setPreviewTarget({ url: URL.createObjectURL(blob), fileName: attachment.fileName, mediaType: attachment.mediaType, revokeOnClose: true });
    } catch (documentError) {
      setError(documentError instanceof Error ? documentError.message : "Document could not be opened.");
    }
  };

  const previewPendingFile = (file: File) => {
    setPreviewTarget({ url: URL.createObjectURL(file), fileName: file.name, mediaType: file.type, revokeOnClose: true });
  };

  const loadImageThumbnails = async (record: FinalWorkRecord) => {
    const imageDocuments = record.documents.filter((attachment) => attachment.mediaType.startsWith("image/"));
    if (imageDocuments.length === 0) return;
    const urls: Record<string, string> = {};
    try {
      setLoadingPreviews(true);
      setError("");
      for (const attachment of imageDocuments) {
        if (documentPreviews[attachment.id]) continue;
        urls[attachment.id] = URL.createObjectURL(await fetchDocumentBlob(record.id, attachment.id));
      }
      documentPreviewUrls.current = { ...documentPreviewUrls.current, ...urls };
      setDocumentPreviews((current) => ({ ...current, ...urls }));
    } catch (previewError) {
      Object.values(urls).forEach((url) => URL.revokeObjectURL(url));
      setError(previewError instanceof Error ? previewError.message : "Image previews could not be loaded.");
    } finally {
      setLoadingPreviews(false);
    }
  };

  const selectClient = (value: string) => {
    const client = clients.find((entry) => String(entry.id) === value);
    setForm((current) => ({ ...current, clientId: client?.id ?? null, clientName: client?.name ?? "" }));
  };

  const attachmentLabel = (attachment: Pick<FinalWorkDocument, "kind" | "photoPhase">) => attachment.kind === "work-photo"
    ? `Work Photo (${attachment.photoPhase || "unclassified"})`
    : kinds.find((kind) => kind.value === attachment.kind)?.label ?? "Supporting Document";
  const editingRecord = records.find((record) => record.id === editingId);
  const fileInput = (label: string, kind: WorkDocumentKind, photoPhase?: WorkPhotoPhase, multiple = false) => <label className="block rounded-md border border-slate-200 p-3"><span className="mb-2 block text-xs font-semibold">{label}</span><input type="file" accept={kind === "work-photo" ? ".jpg,.jpeg,.png,image/jpeg,image/png" : ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"} multiple={multiple} onChange={(event) => { addFiles(event.target.files, kind, photoPhase); event.target.value = ""; }} className="block w-full text-sm file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1" /><span className="mt-1 block text-xs text-slate-500">{kind === "work-photo" ? "JPG, JPEG or PNG - max 10 MB each" : "PDF, JPG, JPEG or PNG - max 10 MB each"}</span></label>;

  return <main className="min-h-screen bg-slate-100 text-slate-900">
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5 md:px-8"><div><h1 className="text-2xl font-bold">Final Work Records</h1><p className="mt-1 text-sm text-slate-500">Project completion register</p></div><div className="flex gap-2"><Link href="/" className="rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold">Dashboard</Link><button type="button" onClick={openAdd} className="rounded-md bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950">+ New Record</button></div></header>
    <section className="space-y-4 p-5 md:p-8">
      {error && !showForm && <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {success && <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}
      <div className="grid gap-3 rounded-md border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-6">
        <label className="xl:col-span-2"><span className="mb-1 block text-xs font-semibold">Company</span><select value={companyId} onChange={(event) => { const id = event.target.value; setCompanyId(id); setPage(0); setLoading(true); void loadRecords(id).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Records could not be loaded.")).finally(() => setLoading(false)); }} className={inputClass}><option value="all">All companies</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label>
        <label><span className="mb-1 block text-xs font-semibold">Client</span><select value={clientId} onChange={(event) => { setClientId(event.target.value); setPage(0); }} className={inputClass}><option value="all">All clients</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
        <label><span className="mb-1 block text-xs font-semibold">Status</span><select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(0); }} className={inputClass}><option value="all">All statuses</option>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
        <label><span className="mb-1 block text-xs font-semibold">From</span><input type="date" value={startDate} onChange={(event) => { setStartDate(event.target.value); setPage(0); }} className={inputClass} /></label>
        <label><span className="mb-1 block text-xs font-semibold">To</span><input type="date" value={endDate} onChange={(event) => { setEndDate(event.target.value); setPage(0); }} className={inputClass} /></label>
        <input type="search" aria-label="Search final work records" placeholder="Search record, work order, location" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} className={`${inputClass} sm:col-span-2 xl:col-span-3`} />
      </div>
      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white"><table className="w-full min-w-[1450px]"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-3 py-3">Record No.</th><th className="px-3 py-3">Work / Project</th><th className="px-3 py-3">Department / Client / Company</th><th className="px-3 py-3">Work Order</th><th className="px-3 py-3">Location</th><th className="px-3 py-3 text-right">Value</th><th className="px-3 py-3">Dates</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Certificate</th><th className="px-3 py-3">Authorized Officer</th><th className="px-3 py-3">Documents</th><th className="px-3 py-3">Actions</th></tr></thead><tbody>
        {loading ? <tr><td colSpan={12} className="p-10 text-center text-sm text-slate-500">Loading records...</td></tr> : pageRecords.length ? pageRecords.map((record) => (
          <tr key={record.id} className="border-t border-slate-100">
            <td className="px-3 py-3 font-mono text-xs">{record.recordNumber}</td>
            <td className="px-3 py-3 text-sm font-semibold">{record.workName}</td>
            <td className="px-3 py-3 text-sm">{record.workForName}{record.clientName && <span className="block text-xs text-slate-500">{record.clientName}</span>}</td>
            <td className="px-3 py-3 text-sm">{record.workOrderNumber || "-"}<span className="block text-xs text-slate-500">{record.workOrderDate || ""}</span></td>
            <td className="px-3 py-3 text-sm">{record.workLocation || "-"}</td>
            <td className="px-3 py-3 text-right">{money(record.workValue)}</td>
            <td className="px-3 py-3 text-xs">{record.workStartDate || "-"}<span className="block">{record.completionDate || "No completion date"}</span></td>
            <td className="px-3 py-3 text-sm">{record.status}</td>
            <td className="px-3 py-3 text-sm">{record.documents.some((document) => document.kind === "certificate") ? "Available" : "Not uploaded"}</td>
            <td className="px-3 py-3 text-sm">{record.certificateOfficerName || "-"}<span className="block text-xs text-slate-500">{record.certificateOfficerDesignation}</span></td>
            <td className="px-3 py-3 text-sm">{record.documents.length} file{record.documents.length === 1 ? "" : "s"}</td>
            <td className="px-3 py-3 whitespace-nowrap">
              <button type="button" onClick={() => { setSelectedRecord(record); setError(""); }} className="mr-1 rounded border px-2 py-1 text-xs">View</button>
              <button type="button" onClick={() => openEdit(record)} className="mr-1 rounded border px-2 py-1 text-xs">Edit</button>
              <button type="button" onClick={() => void downloadRecordPdf(record)} disabled={pdfGeneratingId === record.id} className="mr-1 rounded border px-2 py-1 text-xs disabled:opacity-50">{pdfGeneratingId === record.id ? "Preparing..." : "PDF"}</button>
              <button type="button" onClick={() => void deleteRecord(record)} disabled={deletingRecordId === record.id} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700 disabled:opacity-50">{deletingRecordId === record.id ? "Deleting..." : "Delete"}</button>
            </td>
          </tr>
        )) : <tr><td colSpan={12} className="p-10 text-center text-sm text-slate-500">No final work records match these filters.</td></tr>}
      </tbody></table></div>
      <div className="flex items-center justify-between text-sm text-slate-600"><span>{filtered.length ? `${page * pageSize + 1}-${Math.min((page + 1) * pageSize, filtered.length)} of ${filtered.length}` : "0 records"}</span><div className="flex gap-2"><button type="button" disabled={page === 0} onClick={() => setPage((current) => Math.max(0, current - 1))} className="rounded border border-slate-300 px-3 py-1.5 disabled:opacity-40">Previous</button><span className="px-2 py-1.5">Page {page + 1} of {pageCount}</span><button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))} className="rounded border border-slate-300 px-3 py-1.5 disabled:opacity-40">Next</button></div></div>
    </section>
    {showForm && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"><form onSubmit={saveRecord} className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-white shadow-xl"><header className="border-b border-slate-200 p-5"><h2 className="text-lg font-bold">{editingId === null ? "New Final Work Record" : "Edit Final Work Record"}</h2></header>{error && <div role="alert" className="mx-5 mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}<div className="grid gap-3 overflow-y-auto p-5 sm:grid-cols-2 lg:grid-cols-3">
      <label className="lg:col-span-3"><span className="mb-1 block text-xs font-semibold">Work / Project Name *</span><input required maxLength={240} value={form.workName} onChange={(event) => setForm((current) => ({ ...current, workName: event.target.value }))} className={inputClass} /></label>
      <label className="lg:col-span-2"><span className="mb-1 block text-xs font-semibold">Department / Client / Company Name *</span><input required maxLength={240} value={form.workForName} onChange={(event) => setForm((current) => ({ ...current, workForName: event.target.value }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Link Client Master</span><select value={form.clientId ?? ""} onChange={(event) => selectClient(event.target.value)} className={inputClass}><option value="">No linked client</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
      <label><span className="mb-1 block text-xs font-semibold">Work Order Number</span><input maxLength={120} value={form.workOrderNumber} onChange={(event) => setForm((current) => ({ ...current, workOrderNumber: event.target.value }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Work Order Date</span><input type="date" value={form.workOrderDate} onChange={(event) => setForm((current) => ({ ...current, workOrderDate: event.target.value }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Company *</span><select required disabled={editingId !== null} value={String(form.companyId)} onChange={(event) => setForm((current) => ({ ...current, companyId: Number(event.target.value) }))} className={inputClass}>{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label>
      <label className="lg:col-span-2"><span className="mb-1 block text-xs font-semibold">Work Location</span><input maxLength={300} value={form.workLocation} onChange={(event) => setForm((current) => ({ ...current, workLocation: event.target.value }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Work Value (₹)</span><input type="number" min="0" step="0.01" value={form.workValue} onChange={(event) => setForm((current) => ({ ...current, workValue: Number(event.target.value) || 0 }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Work Start Date</span><input type="date" value={form.workStartDate} onChange={(event) => setForm((current) => ({ ...current, workStartDate: event.target.value }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Completion Date</span><input type="date" value={form.completionDate} onChange={(event) => setForm((current) => ({ ...current, completionDate: event.target.value }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Work Status</span><select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as FinalWorkStatus }))} className={inputClass}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
      <label><span className="mb-1 block text-xs font-semibold">Quotation Reference</span><input maxLength={120} value={form.quotationReference} onChange={(event) => setForm((current) => ({ ...current, quotationReference: event.target.value }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Invoice Reference</span><input maxLength={120} value={form.invoiceReference} onChange={(event) => setForm((current) => ({ ...current, invoiceReference: event.target.value }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Purchase Order Reference</span><input maxLength={120} value={form.purchaseOrderReference} onChange={(event) => setForm((current) => ({ ...current, purchaseOrderReference: event.target.value }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Authorized Officer Name</span><input maxLength={160} value={form.certificateOfficerName} onChange={(event) => setForm((current) => ({ ...current, certificateOfficerName: event.target.value }))} className={inputClass} /></label>
      <label><span className="mb-1 block text-xs font-semibold">Officer Designation</span><input maxLength={160} value={form.certificateOfficerDesignation} onChange={(event) => setForm((current) => ({ ...current, certificateOfficerDesignation: event.target.value }))} className={inputClass} /></label>
      <label className="sm:col-span-2 lg:col-span-3"><span className="mb-1 block text-xs font-semibold">Remarks</span><textarea rows={3} maxLength={4000} value={form.remarks} onChange={(event) => setForm((current) => ({ ...current, remarks: event.target.value }))} className={inputClass} /></label>
      <div className="sm:col-span-2 lg:col-span-3"><h3 className="mb-2 font-semibold">Documents &amp; Work Photos</h3><div className="grid gap-3 sm:grid-cols-2">{fileInput("Implementation / Completion Certificate", "certificate")}{fileInput("Seal & Signature Document", "seal-signature")}{fileInput("Supporting Documents", "supporting", undefined, true)}{fileInput("Before Work Photos", "work-photo", "before", true)}{fileInput("After Work Photos", "work-photo", "after", true)}</div></div>
      
      {pendingAttachments.length > 0 && <div className="sm:col-span-2 lg:col-span-3 rounded-md border border-slate-200 p-3"><h4 className="mb-2 text-sm font-semibold">Selected for upload</h4><ul className="divide-y divide-slate-100">{pendingAttachments.map((attachment, index) => <li key={attachment.file.name + index} className="flex flex-wrap items-center gap-3 py-3 text-sm"><PendingFileThumbnail file={attachment.file} onPreview={() => previewPendingFile(attachment.file)} /><div className="min-w-0 flex-1"><p className="break-all font-medium">{attachment.file.name}</p><p className="text-xs text-slate-500">{attachmentLabel(attachment)} | {attachment.file.type || "Unknown file type"} ? {formatFileSize(attachment.file.size)}</p></div><button type="button" onClick={() => previewPendingFile(attachment.file)} className="rounded border border-slate-300 px-2 py-1 text-xs">Preview</button><button type="button" onClick={() => removePendingAttachment(index)} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700">Remove</button></li>)}</ul></div>}
      {editingRecord && editingRecord.documents.length > 0 && <div className="sm:col-span-2 lg:col-span-3 rounded-md border border-slate-200 p-3"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">Saved Attachments</h4><button type="button" onClick={() => void loadImageThumbnails(editingRecord)} disabled={loadingPreviews} className="rounded border border-slate-300 px-2 py-1 text-xs disabled:opacity-50">{loadingPreviews ? "Loading previews..." : "Load image thumbnails"}</button></div><ul className="divide-y divide-slate-100">{editingRecord.documents.map((attachment) => { const removed = removedDocumentIds.includes(attachment.id); const thumbnailUrl = documentPreviews[attachment.id]; return <li key={attachment.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">{thumbnailUrl && !removed && <button type="button" onClick={() => setPreviewTarget({ url: thumbnailUrl, fileName: attachment.fileName, mediaType: attachment.mediaType, revokeOnClose: false })} aria-label={"Preview " + attachment.fileName}><Image src={thumbnailUrl} alt={attachment.fileName} width={80} height={64} unoptimized className="h-16 w-20 rounded border border-slate-200 object-cover" /></button>}<div className={"min-w-0 flex-1 " + (removed ? "text-slate-400 line-through" : "")}><p className="break-all font-medium">{attachment.fileName}</p><p className="text-xs text-slate-500">{attachmentLabel(attachment)} | {attachment.mediaType} ? {formatFileSize(attachment.size)} | {new Date(attachment.uploadedAt).toLocaleDateString("en-IN")}</p></div><div className="flex gap-2"><button type="button" disabled={removed} onClick={() => void previewDocument(editingRecord.id, attachment)} className="rounded border border-slate-300 px-2 py-1 text-xs disabled:opacity-40">Preview</button><button type="button" disabled={removed} onClick={() => void openDocument(editingRecord.id, attachment.id, attachment.fileName)} className="rounded border border-slate-300 px-2 py-1 text-xs disabled:opacity-40">Download</button><button type="button" onClick={() => toggleRemoveDocument(attachment.id)} className="rounded border border-slate-300 px-2 py-1 text-xs">{removed ? "Keep" : "Remove"}</button></div></li>; })}</ul></div>}
    </div><footer className="flex justify-end gap-2 border-t border-slate-200 p-4"><button type="button" onClick={() => setShowForm(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving..." : "Save Record"}</button></footer></form></div>}
    {selectedRecord && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedRecord(null); }}><article className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-lg bg-white p-5 shadow-xl"><header className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4"><div><p className="font-mono text-xs text-slate-500">{selectedRecord.recordNumber}</p><h2 className="text-xl font-bold">{selectedRecord.workName}</h2><p className="text-sm text-slate-500">{selectedRecord.companySnapshot.companyName} · {selectedRecord.status}</p></div><button type="button" aria-label="Close record details" onClick={() => setSelectedRecord(null)} className="rounded border px-3 py-1.5 text-sm">Close</button></header>
      <div className="grid gap-x-6 gap-y-3 py-4 sm:grid-cols-2">{[["Department / Client / Company", selectedRecord.workForName], ["Work Order", `${selectedRecord.workOrderNumber || "-"} ${selectedRecord.workOrderDate || ""}`], ["Location", selectedRecord.workLocation || "-"], ["Value", money(selectedRecord.workValue)], ["Start", selectedRecord.workStartDate || "-"], ["Completion", selectedRecord.completionDate || "-"], ["Officer", selectedRecord.certificateOfficerName || "-"], ["Designation", selectedRecord.certificateOfficerDesignation || "-"], ["Quotation", selectedRecord.quotationReference || "-"], ["Invoice", selectedRecord.invoiceReference || "-"], ["Purchase Order", selectedRecord.purchaseOrderReference || "-"]].map(([label, value]) => <div key={label}><p className="text-xs font-semibold uppercase text-slate-500">{label}</p><p className="mt-1 text-sm">{value}</p></div>)}</div>
      <div className="border-t border-slate-200 py-4"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Documents</h3><span className="text-xs text-slate-500">Private files are available to authorized users.</span></div>
        {error && <p role="alert" className="mb-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-700">{error}</p>}{selectedRecord.documents.length > 0 && selectedRecord.documents.some((attachment) => attachment.mediaType.startsWith("image/")) && <button type="button" onClick={() => void loadImageThumbnails(selectedRecord)} disabled={loadingPreviews} className="mb-3 rounded border border-slate-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-50">{loadingPreviews ? "Loading thumbnails..." : "Load image thumbnails"}</button>}{selectedRecord.documents.length ? <ul className="mb-4 divide-y divide-slate-100">{selectedRecord.documents.map((attachment) => { const thumbnailUrl = documentPreviews[attachment.id]; return <li key={attachment.id} className="flex flex-wrap items-center gap-3 py-3">{thumbnailUrl && <button type="button" onClick={() => setPreviewTarget({ url: thumbnailUrl, fileName: attachment.fileName, mediaType: attachment.mediaType, revokeOnClose: false })} aria-label={"Open " + attachment.fileName + " preview"}><Image src={thumbnailUrl} alt={attachment.fileName} width={96} height={80} unoptimized className="h-20 w-24 rounded border border-slate-200 object-cover" /></button>}<div className="min-w-0 flex-1"><p className="break-all text-sm font-medium">{attachment.fileName}</p><p className="text-xs text-slate-500">{attachmentLabel(attachment)} ? {attachment.mediaType} ? {formatFileSize(attachment.size)} | Uploaded {new Date(attachment.uploadedAt).toLocaleDateString("en-IN")}</p></div><div className="flex gap-2"><button type="button" onClick={() => void previewDocument(selectedRecord.id, attachment)} className="rounded border border-slate-300 px-3 py-1.5 text-xs font-semibold">Preview</button><button type="button" onClick={() => void openDocument(selectedRecord.id, attachment.id, attachment.fileName)} className="rounded border border-slate-300 px-3 py-1.5 text-xs font-semibold">Download</button></div></li>; })}</ul> : <p className="mb-4 text-sm text-slate-500">No documents attached.</p>}
        <form onSubmit={uploadDocument} className="grid gap-2 sm:grid-cols-[1fr_1fr_1.5fr_auto]"><select aria-label="Document type" value={uploadKind} onChange={(event) => setUploadKind(event.target.value as WorkDocumentKind)} className={inputClass}>{kinds.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}</select>{uploadKind === "work-photo" && <select aria-label="Photo phase" value={uploadPhotoPhase} onChange={(event) => setUploadPhotoPhase(event.target.value as WorkPhotoPhase)} className={inputClass}><option value="before">Before</option><option value="after">After</option></select>}<input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => { setUploadFile(event.target.files?.[0] ?? null); event.target.value = ""; }} className={inputClass + " file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1"} /><button type="submit" disabled={uploading || !uploadFile} className="rounded-md bg-slate-950 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">{uploading ? "Uploading..." : "Add Document"}</button></form>{uploadFile && <div className="mt-3 flex flex-wrap items-center gap-3 rounded border border-slate-200 p-3"><PendingFileThumbnail file={uploadFile} onPreview={() => previewPendingFile(uploadFile)} /><div className="min-w-0 flex-1"><p className="break-all text-sm font-medium">{uploadFile.name}</p><p className="text-xs text-slate-500">{uploadFile.type || "Unknown file type"} ? {formatFileSize(uploadFile.size)}</p></div><button type="button" onClick={() => previewPendingFile(uploadFile)} className="rounded border border-slate-300 px-2 py-1 text-xs">Preview</button><button type="button" onClick={() => setUploadFile(null)} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700">Remove</button></div>}
      </div>
      {selectedRecord.remarks && <div className="border-t border-slate-200 py-4"><p className="text-xs font-semibold uppercase text-slate-500">Remarks</p><p className="mt-1 whitespace-pre-wrap text-sm">{selectedRecord.remarks}</p></div>}
      <div className="flex justify-end gap-2 border-t border-slate-200 pt-4"><button type="button" onClick={() => void downloadRecordPdf(selectedRecord)} disabled={pdfGeneratingId === selectedRecord.id} className="rounded border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50">{pdfGeneratingId === selectedRecord.id ? "Preparing PDF..." : "Download Summary PDF"}</button></div>
    </article></div>}
    {previewTarget && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewTarget(null); }}><section role="dialog" aria-modal="true" aria-label={`Preview ${previewTarget.fileName}`} className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-white shadow-xl"><header className="flex items-center justify-between gap-3 border-b border-slate-200 p-3"><div className="min-w-0"><h2 className="truncate text-sm font-semibold">{previewTarget.fileName}</h2><p className="text-xs text-slate-500">{previewTarget.mediaType}</p></div><button type="button" onClick={() => setPreviewTarget(null)} className="rounded border border-slate-300 px-3 py-1.5 text-sm">Close preview</button></header><div className="min-h-0 overflow-auto bg-slate-100 p-3">{previewTarget.mediaType.startsWith("image/") ? <Image src={previewTarget.url} alt={previewTarget.fileName} width={1600} height={1200} unoptimized className="mx-auto max-h-[78vh] max-w-full object-contain" /> : <iframe src={previewTarget.url} title={`PDF preview: ${previewTarget.fileName}`} className="h-[78vh] w-full rounded border border-slate-300 bg-white" />}</div></section></div>}
  </main>;
}