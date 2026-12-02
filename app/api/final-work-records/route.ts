import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { financialYearForDate } from "@/lib/accounting-math";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { snapshotCompany } from "@/lib/company-types";
import type { FinalWorkRecord, FinalWorkStatus } from "@/lib/accounting-types";
import { publicWorkDocument, removeWorkDocument, storeWorkDocument, workDocumentValidationError } from "@/lib/work-record-documents";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerCanAccessRecord, workerCanCreateRecord, workerModuleAccessError } from "@/lib/worker-access";

type RecordInput = Partial<FinalWorkRecord>;
type AttachmentSpec = { kind: FinalWorkRecord["documents"][number]["kind"]; photoPhase?: "before" | "after" };
type RecordPayload = { data: RecordInput; attachments: Array<{ file: File; spec: AttachmentSpec }>; removeDocumentIds: string[] };
const statuses: FinalWorkStatus[] = ["Planned", "In Progress", "Completed", "Pending Certificate", "Submitted", "Approved", "Closed"];

async function parseRecordPayload(request: Request): Promise<RecordPayload> {
  if (!request.headers.get("content-type")?.includes("multipart/form-data")) {
    return { data: await request.json() as RecordInput, attachments: [], removeDocumentIds: [] };
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 35 * 1024 * 1024) throw new Error("The record submission including files must be 35 MB or smaller.");
  const formData = await request.formData();
  let data: RecordInput;
  let specs: AttachmentSpec[];
  let removeDocumentIds: string[];
  try {
    data = JSON.parse(String(formData.get("record") ?? "{}")) as RecordInput;
    specs = JSON.parse(String(formData.get("attachmentSpecs") ?? "[]")) as AttachmentSpec[];
    removeDocumentIds = JSON.parse(String(formData.get("removeDocumentIds") ?? "[]")) as string[];
  } catch {
    throw new Error("The record or attachment metadata is malformed.");
  }
  const files = formData.getAll("attachment");
  if (!Array.isArray(specs) || !Array.isArray(removeDocumentIds) || specs.length !== files.length || files.some((file) => !(file instanceof File))) {
    throw new Error("Attachment files and metadata do not match.");
  }
  if (files.length > 30 || files.reduce((total, file) => total + (file instanceof File ? file.size : 0), 0) > 30 * 1024 * 1024) {
    throw new Error("A record may include at most 30 files and 30 MB of uploads in one save.");
  }
  return {
    data,
    attachments: files.map((file, index) => ({ file: file as File, spec: specs[index] })),
    removeDocumentIds: removeDocumentIds.filter((id): id is string => typeof id === "string"),
  };
}

function validateAttachments(attachments: RecordPayload["attachments"]) {
  for (const { file, spec } of attachments) {
    const error = workDocumentValidationError(file, spec.kind, spec.photoPhase);
    if (error) return error;
  }
  return null;
}

async function storeAttachments(attachments: RecordPayload["attachments"]) {
  const stored: FinalWorkRecord["documents"] = [];
  try {
    for (const { file, spec } of attachments) stored.push(await storeWorkDocument(file, spec.kind, spec.photoPhase));
    return stored;
  } catch (error) {
    await Promise.allSettled(stored.map((document) => removeWorkDocument(document.storageKey)));
    throw error;
  }
}

function validDate(value: string) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validate(data: RecordInput) {
  if (!Number.isInteger(Number(data.companyId)) || Number(data.companyId) <= 0) return "Select a company.";
  if (!String(data.workName ?? "").trim() || !String(data.workForName ?? "").trim()) return "Work name and department/client/company are required.";
  if (!validDate(String(data.workOrderDate ?? "")) || !validDate(String(data.workStartDate ?? "")) || !validDate(String(data.completionDate ?? ""))) return "Enter valid work dates.";
  if (data.workStartDate && data.completionDate && String(data.workStartDate) > String(data.completionDate)) return "Completion date cannot be before the start date.";
  if (!Number.isFinite(Number(data.workValue ?? 0)) || Number(data.workValue ?? 0) < 0) return "Work value must be a non-negative amount.";
  if (data.status && !statuses.includes(data.status)) return "Choose a supported work status.";
  return null;
}

function nextRecordNumber(records: FinalWorkRecord[], code: string, date: string) {
  const year = financialYearForDate(date || new Date()).replace("FY ", "");
  const prefix = `${code}-FWR-${year}`;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  const sequence = records.reduce((max, record) => {
    const match = record.recordNumber.match(pattern);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0) + 1;
  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

function matchesCreateRequest(record: FinalWorkRecord, data: RecordInput) {
  return record.companyId === Number(data.companyId)
    && record.workName === String(data.workName ?? "").trim()
    && record.workForName === String(data.workForName ?? "").trim()
    && record.workOrderNumber === String(data.workOrderNumber ?? "").trim()
    && record.workOrderDate === String(data.workOrderDate ?? "")
    && record.workLocation === String(data.workLocation ?? "").trim()
    && record.workValue === Number(data.workValue ?? 0)
    && record.workStartDate === String(data.workStartDate ?? "")
    && record.completionDate === String(data.completionDate ?? "")
    && record.status === (data.status && statuses.includes(data.status) ? data.status : "Planned")
    && record.clientId === (Number(data.clientId) || null)
    && record.clientName === String(data.clientName ?? "").trim()
    && record.quotationReference === String(data.quotationReference ?? "").trim()
    && record.invoiceReference === String(data.invoiceReference ?? "").trim()
    && record.purchaseOrderReference === String(data.purchaseOrderReference ?? "").trim()
    && record.certificateOfficerName === String(data.certificateOfficerName ?? "").trim()
    && record.certificateOfficerDesignation === String(data.certificateOfficerDesignation ?? "").trim()
    && record.remarks === String(data.remarks ?? "").trim();
}

export async function GET(request: Request) {
  try {
    const session = sessionFromRequest(request);
    if (!session) return NextResponse.json({ error: "Sign in with an active account to view final work records." }, { status: 401 });
    if (session.role === "worker") {
      const accessError = workerModuleAccessError(request, "final-work-records");
      if (accessError) return accessError;
    } else if (session.role !== "admin") {
      return NextResponse.json({ error: "Administrator or authorized worker access is required." }, { status: 403 });
    }
    const params = new URL(request.url).searchParams;
    const companyId = Number(params.get("companyId"));
    const clientId = Number(params.get("clientId"));
    const status = params.get("status") ?? "";
    const start = params.get("start") ?? "";
    const end = params.get("end") ?? "";
    const search = (params.get("search") ?? "").trim().toLowerCase();
    const records = readRecords<FinalWorkRecord>("final-work-records.json")
      .filter((record) => !record.archived)
      .filter((record) => session.role !== "worker" || workerCanAccessRecord(session, "final-work-records", record.createdBy?.id, branchKeyForRecord("final-work-records", record)))
      .filter((record) => !companyId || record.companyId === companyId)
      .filter((record) => !clientId || record.clientId === clientId)
      .filter((record) => !status || record.status === status)
      .filter((record) => (!start || (record.workStartDate || record.workOrderDate) >= start) && (!end || (record.completionDate || record.workStartDate || record.workOrderDate) <= end))
      .filter((record) => !search || `${record.recordNumber} ${record.workName} ${record.workForName} ${record.workOrderNumber} ${record.workLocation} ${record.clientName}`.toLowerCase().includes(search))
      .map((record) => ({ ...record, documents: (record.documents ?? []).map(publicWorkDocument) }));
    return NextResponse.json(records);
  } catch (error) {
    console.error("Final work records GET error:", error);
    return NextResponse.json({ error: "Final work records could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = sessionFromRequest(request);
    if (!session) return NextResponse.json({ error: "Sign in with an active account to create final work records." }, { status: 401 });
    if (session.role === "worker") {
      const accessError = workerModuleAccessError(request, "final-work-records");
      if (accessError) return accessError;
    } else if (session.role !== "admin") {
      return NextResponse.json({ error: "Administrator or authorized worker access is required." }, { status: 403 });
    }
    if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Record changes must come from this application." }, { status: 403 });
    let payload: RecordPayload;
    try {
      payload = await parseRecordPayload(request);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "The submitted record is malformed." }, { status: 400 });
    }
    const { data, attachments } = payload;
    if (session.role === "worker" && !workerCanCreateRecord(session, "final-work-records", branchKeyForRecord("final-work-records", data))) {
      return NextResponse.json({ error: "Your worker account is not assigned to this branch." }, { status: 403 });
    }
    const validationError = validate(data);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
    const attachmentError = validateAttachments(attachments);
    if (attachmentError) return NextResponse.json({ error: attachmentError }, { status: 400 });
    const company = readCompanies().find((entry) => entry.id === Number(data.companyId) && entry.active);
    if (!company) return NextResponse.json({ error: "Select an active company." }, { status: 400 });
    const records = readRecords<FinalWorkRecord>("final-work-records.json");
    const idempotencyKey = String(data.idempotencyKey ?? "").trim();
    if (!idempotencyKey || idempotencyKey.length > 128) return NextResponse.json({ error: "A valid creation request key is required." }, { status: 400 });
    const duplicate = records.find((record) => record.idempotencyKey === idempotencyKey);
    const sameAttachments = duplicate
      && attachments.length === duplicate.documents.length
      && attachments.every(({ file, spec }, index) => duplicate.documents[index]?.kind === spec.kind
        && duplicate.documents[index]?.photoPhase === spec.photoPhase
        && duplicate.documents[index]?.size === file.size);
    if (duplicate) return matchesCreateRequest(duplicate, data) && sameAttachments
      ? NextResponse.json({ ...duplicate, documents: duplicate.documents.map(publicWorkDocument) })
      : NextResponse.json({ error: "This request key was already used for a different work record." }, { status: 409 });
    if (attachments.length > 30) return NextResponse.json({ error: "A record may contain at most 30 documents." }, { status: 400 });
    const storedDocuments = await storeAttachments(attachments);
    const id = records.reduce((max, record) => Math.max(max, record.id), 0) + 1;
    const now = new Date().toISOString();
    const workStartDate = String(data.workStartDate ?? "");
    const record: FinalWorkRecord = {
      id,
      ...(session.role === "worker" ? { createdBy: { id: session.userId, name: session.name } } : {}),
      recordNumber: nextRecordNumber(records, company.code, workStartDate || String(data.workOrderDate ?? "")),
      companyId: company.id,
      companySnapshot: snapshotCompany(company),
      workName: String(data.workName ?? "").trim(),
      workForName: String(data.workForName ?? "").trim(),
      workOrderNumber: String(data.workOrderNumber ?? "").trim(),
      workOrderDate: String(data.workOrderDate ?? ""),
      workLocation: String(data.workLocation ?? "").trim(),
      workValue: Number(data.workValue ?? 0),
      workStartDate,
      completionDate: String(data.completionDate ?? ""),
      status: data.status && statuses.includes(data.status) ? data.status : "Planned",
      clientId: Number(data.clientId) || null,
      clientName: String(data.clientName ?? "").trim(),
      quotationReference: String(data.quotationReference ?? "").trim(),
      invoiceReference: String(data.invoiceReference ?? "").trim(),
      purchaseOrderReference: String(data.purchaseOrderReference ?? "").trim(),
      certificateOfficerName: String(data.certificateOfficerName ?? "").trim(),
      certificateOfficerDesignation: String(data.certificateOfficerDesignation ?? "").trim(),
      documents: storedDocuments,
      remarks: String(data.remarks ?? "").trim(),
      financialYear: financialYearForDate(workStartDate || String(data.workOrderDate ?? now.slice(0, 10))),
      archived: false,
      idempotencyKey,
      createdAt: now,
      updatedAt: now,
    };
    records.unshift(record);
    try {
      writeRecords("final-work-records.json", records);
    } catch (error) {
      await Promise.allSettled(storedDocuments.map((document) => removeWorkDocument(document.storageKey)));
      throw error;
    }
    return NextResponse.json({ ...record, documents: record.documents.map(publicWorkDocument) }, { status: 201 });
  } catch (error) {
    console.error("Final work record POST error:", error);
    return NextResponse.json({ error: "Final work record could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const session = sessionFromRequest(request);
    if (!session) return NextResponse.json({ error: "Sign in with an active account to update final work records." }, { status: 401 });
    if (session.role === "worker") {
      const accessError = workerModuleAccessError(request, "final-work-records");
      if (accessError) return accessError;
    } else if (session.role !== "admin") {
      return NextResponse.json({ error: "Administrator or authorized worker access is required." }, { status: 403 });
    }
    if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Record changes must come from this application." }, { status: 403 });
    let payload: RecordPayload;
    try {
      payload = await parseRecordPayload(request);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "The submitted record is malformed." }, { status: 400 });
    }
    const { data, attachments, removeDocumentIds } = payload;
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid record ID is required." }, { status: 400 });
    const validationError = validate(data);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
    const attachmentError = validateAttachments(attachments);
    if (attachmentError) return NextResponse.json({ error: attachmentError }, { status: 400 });
    const records = readRecords<FinalWorkRecord>("final-work-records.json");
    const index = records.findIndex((record) => record.id === id && !record.archived);
    if (index < 0) return NextResponse.json({ error: "Final work record was not found." }, { status: 404 });
    const existing = records[index];
    if (session.role === "worker" && !workerCanAccessRecord(session, "final-work-records", existing.createdBy?.id, branchKeyForRecord("final-work-records", existing))) {
      return NextResponse.json({ error: "This final work record is outside your assigned data scope." }, { status: 403 });
    }
    if (Number(data.companyId) !== existing.companyId) return NextResponse.json({ error: "Company cannot be changed after a work record is created." }, { status: 400 });
    const existingDocuments = existing.documents ?? [];
    const removeIds = new Set(removeDocumentIds);
    if (removeIds.size !== removeDocumentIds.length || removeDocumentIds.some((documentId) => !existingDocuments.some((document) => document.id === documentId))) {
      return NextResponse.json({ error: "One or more selected attachments do not belong to this record." }, { status: 400 });
    }
    const removedDocuments = existingDocuments.filter((document) => removeIds.has(document.id));
    const keptDocuments = existingDocuments.filter((document) => !removeIds.has(document.id));
    if (keptDocuments.length + attachments.length > 30) return NextResponse.json({ error: "A record may contain at most 30 documents." }, { status: 400 });
    const storedDocuments = await storeAttachments(attachments);
    const workStartDate = String(data.workStartDate ?? "");
    records[index] = {
      ...existing,
      ...(session.role === "worker" ? {
        createdBy: existing.createdBy ?? { id: session.userId, name: session.name },
        ...(session.workerScopes?.["final-work-records"]?.mode === "assigned" ? { workLocation: existing.workLocation } : {}),
      } : {}),
      workName: String(data.workName ?? "").trim(),
      workForName: String(data.workForName ?? "").trim(),
      workOrderNumber: String(data.workOrderNumber ?? "").trim(),
      workOrderDate: String(data.workOrderDate ?? ""),
      workLocation: String(data.workLocation ?? "").trim(),
      workValue: Number(data.workValue ?? 0),
      workStartDate,
      completionDate: String(data.completionDate ?? ""),
      status: data.status && statuses.includes(data.status) ? data.status : existing.status,
      clientId: Number(data.clientId) || null,
      clientName: String(data.clientName ?? "").trim(),
      quotationReference: String(data.quotationReference ?? "").trim(),
      invoiceReference: String(data.invoiceReference ?? "").trim(),
      purchaseOrderReference: String(data.purchaseOrderReference ?? "").trim(),
      certificateOfficerName: String(data.certificateOfficerName ?? "").trim(),
      certificateOfficerDesignation: String(data.certificateOfficerDesignation ?? "").trim(),
      documents: [...keptDocuments, ...storedDocuments],
      remarks: String(data.remarks ?? "").trim(),
      financialYear: financialYearForDate(workStartDate || String(data.workOrderDate ?? new Date().toISOString().slice(0, 10))),
      updatedAt: new Date().toISOString(),
    };
    try {
      writeRecords("final-work-records.json", records);
    } catch (error) {
      await Promise.allSettled(storedDocuments.map((document) => removeWorkDocument(document.storageKey)));
      throw error;
    }
    await Promise.allSettled(removedDocuments.map((document) => removeWorkDocument(document.storageKey)));
    return NextResponse.json({ ...records[index], documents: records[index].documents.map(publicWorkDocument) });
  } catch (error) {
    console.error("Final work record PUT error:", error);
    return NextResponse.json({ error: "Final work record could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const session = sessionFromRequest(request);
    if (!session) return NextResponse.json({ error: "Sign in with an active account to delete final work records." }, { status: 401 });
    if (session.role === "worker") {
      const accessError = workerModuleAccessError(request, "final-work-records");
      if (accessError) return accessError;
    } else if (session.role !== "admin") {
      return NextResponse.json({ error: "Administrator or authorized worker access is required." }, { status: 403 });
    }
    if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Record changes must come from this application." }, { status: 403 });
    const data = await request.json() as { id?: unknown };
    const id = Number(data.id);
    const records = readRecords<FinalWorkRecord>("final-work-records.json");
    const index = records.findIndex((record) => record.id === id && !record.archived);
    if (index < 0) return NextResponse.json({ error: "Final work record was not found." }, { status: 404 });
    if (session.role === "worker" && !workerCanAccessRecord(session, "final-work-records", records[index].createdBy?.id, branchKeyForRecord("final-work-records", records[index]))) {
      return NextResponse.json({ error: "This final work record is outside your assigned data scope." }, { status: 403 });
    }
    const documents = records[index].documents ?? [];
    const remainingRecords = records.filter((record) => record.id !== id);
    writeRecords("final-work-records.json", remainingRecords);
    const retainedStorageKeys = new Set(remainingRecords.flatMap((record) =>
      (record.documents ?? []).map((document) => document.storageKey)
    ));
    const storageKeysToRemove = [...new Set(documents.map((document) => document.storageKey))]
      .filter((storageKey) => !retainedStorageKeys.has(storageKey));
    const cleanupResults = await Promise.allSettled(storageKeysToRemove.map(removeWorkDocument));
    const cleanupFailures = cleanupResults.filter((result) => result.status === "rejected");
    if (cleanupFailures.length > 0) {
      console.error("Final work record deleted, but linked document cleanup failed:", cleanupFailures);
      return NextResponse.json({
        success: true,
        warning: "The record was deleted, but one or more linked files could not be removed.",
      });
    }
    return NextResponse.json({ success: true, deleted: true });
  } catch (error) {
    console.error("Final work record DELETE error:", error);
    return NextResponse.json({ error: "Final work record could not be deleted." }, { status: 500 });
  }
}