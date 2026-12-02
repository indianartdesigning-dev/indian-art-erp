import { randomUUID } from "crypto";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import type { FinalWorkRecord } from "@/lib/accounting-types";
import type { SiteSurveyRecord } from "@/lib/types/site-survey";
import type { WorkTask } from "@/lib/types/work-management";
import {
  TRACKING_STAGE_FIELDS,
  type TrackingRecord,
  type TrackingStageField,
} from "@/lib/types/tracking";

type QuotationSource = {
  id: number;
  quotationNumber: string;
  clientId: number;
  clientName: string;
  status: string;
  description?: string;
  workName?: string;
  surveyId?: string;
  siteSurveyId?: string;
  convertedInvoiceId?: number | null;
  convertedInvoiceNumber?: string;
  items?: Array<{ productName?: string }>;
};

type InvoiceSource = {
  id: number;
  quotationId?: number | null;
  quotationNumber?: string;
  clientId: number;
  invoiceNumber: string;
  status: string;
  paymentReceived: number;
  balanceDue: number;
};

type ClientSource = { id: number; name?: string; companyName?: string };

type SyncSources = {
  clients: ClientSource[];
  quotations: QuotationSource[];
  invoices: InvoiceSource[];
  surveys: SiteSurveyRecord[];
  tasks: WorkTask[];
  finalWorkRecords: FinalWorkRecord[];
};

const defaultStages: Pick<TrackingRecord, TrackingStageField> = {
  surveyStatus: "Pending",
  surveyCertificateStatus: "Pending",
  approvalStatus: "Pending",
  designApprovalStatus: "Pending",
  printingStatus: "Pending",
  workOrderStatus: "Pending",
  installationStatus: "Not Started",
  installationCertificateStatus: "Pending",
  invoiceStatus: "Pending",
  paymentStatus: "Pending",
};

function readSources(): SyncSources {
  return {
    clients: readRecords<ClientSource>("clients.json"),
    quotations: readRecords<QuotationSource>("quotations.json"),
    invoices: readRecords<InvoiceSource>("invoices.json"),
    surveys: readRecords<SiteSurveyRecord>("site-surveys.json"),
    tasks: readRecords<WorkTask>("work-management-tasks.json"),
    finalWorkRecords: readRecords<FinalWorkRecord>("final-work-records.json"),
  };
}

function resolveWorkName(quotation?: QuotationSource | null): string {
  if (!quotation) return "";
  const explicit = String(quotation.workName ?? "").trim();
  if (explicit) return explicit;
  const description = String(quotation.description ?? "").trim();
  if (description) return description;
  return (quotation.items ?? [])
    .map((item) => String(item.productName ?? "").trim())
    .filter(Boolean)
    .join(", ");
}

function normalizeText(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}

function namesMatch(left: string, right: string): boolean {
  const normalizedLeft = normalizeText(left);
  const normalizedRight = normalizeText(right);
  return Boolean(normalizedLeft && normalizedRight && (
    normalizedLeft === normalizedRight
    || (Math.min(normalizedLeft.length, normalizedRight.length) >= 4
      && (normalizedLeft.includes(normalizedRight) || normalizedRight.includes(normalizedLeft)))
  ));
}

export function trackingManualOverrides(record: TrackingRecord): TrackingStageField[] {
  if (Array.isArray(record.manualOverrides)) {
    return record.manualOverrides.filter((field): field is TrackingStageField =>
      TRACKING_STAGE_FIELDS.includes(field as TrackingStageField));
  }
  return TRACKING_STAGE_FIELDS.filter((field) => (
    (record[field] ?? defaultStages[field]) !== defaultStages[field]
  ));
}

export function manualOverridesAfterEdit(
  existing: TrackingRecord | null,
  updated: Pick<TrackingRecord, TrackingStageField>,
): TrackingStageField[] {
  const inherited = existing ? trackingManualOverrides(existing) : [];
  const changed = TRACKING_STAGE_FIELDS.filter((field) => existing
    ? (existing[field] ?? defaultStages[field]) !== updated[field]
    : updated[field] !== defaultStages[field]);
  return [...new Set([...inherited, ...changed])];
}

function findQuotation(record: TrackingRecord, sources: SyncSources): QuotationSource | undefined {
  return sources.quotations.find((quotation) => (
    (record.quotationId !== null && quotation.id === record.quotationId)
    || (record.quotationNumber.trim()
      && quotation.clientId === record.clientId
      && quotation.quotationNumber.toLocaleLowerCase() === record.quotationNumber.trim().toLocaleLowerCase())
  ));
}

function findSurvey(
  record: TrackingRecord,
  quotation: QuotationSource | undefined,
  sources: SyncSources,
): SiteSurveyRecord | undefined {
  const linkedId = quotation?.surveyId || quotation?.siteSurveyId || record.surveyId;
  if (linkedId) {
    const linked = sources.surveys.find((survey) => survey.id === linkedId);
    if (linked) return linked;
  }

  const clientName = sources.clients.find((client) => client.id === (quotation?.clientId ?? record.clientId));
  const clientLabel = String(clientName?.name ?? clientName?.companyName ?? quotation?.clientName ?? record.clientName);
  if (!normalizeText(clientLabel)) return undefined;
  const clientSurveys = sources.surveys.filter((survey) => (
    !survey.archivedAt && namesMatch(survey.bankClientName, clientLabel)
  ));
  if (clientSurveys.length === 1) return clientSurveys[0];

  const workName = normalizeText(record.workName || resolveWorkName(quotation));
  if (!workName) return undefined;
  const matching = clientSurveys.filter((survey) => (
    namesMatch(survey.branchName, record.workName || resolveWorkName(quotation))
  ));
  return matching.length === 1 ? matching[0] : undefined;
}

function findFinalWorkRecord(
  record: TrackingRecord,
  quotation: QuotationSource | undefined,
  sources: SyncSources,
): FinalWorkRecord | undefined {
  const previouslyLinked = sources.finalWorkRecords.find((entry) => entry.id === record.finalWorkRecordId);
  if (previouslyLinked) return previouslyLinked;
  const quotationNumber = quotation?.quotationNumber || record.quotationNumber;
  const normalizedQuotation = quotationNumber ? normalizeText(quotationNumber) : "";
  const workName = normalizeText(record.workName || resolveWorkName(quotation));
  return sources.finalWorkRecords.find((finalRecord) => {
    if (quotationNumber && normalizeText(finalRecord.quotationReference).includes(normalizedQuotation)) return true;
    if (finalRecord.clientId !== (quotation?.clientId ?? record.clientId) || !workName) return false;
    return namesMatch(finalRecord.workName, record.workName || resolveWorkName(quotation));
  });
}

function findInvoice(
  record: TrackingRecord,
  quotation: QuotationSource | undefined,
  sources: SyncSources,
): InvoiceSource | undefined {
  return sources.invoices.find((invoice) => (
    (quotation?.convertedInvoiceId && invoice.id === quotation.convertedInvoiceId)
    || (quotation && Number(invoice.quotationId) === quotation.id)
    || (record.invoiceId !== null && invoice.id === record.invoiceId)
    || Boolean(quotation?.quotationNumber
      && invoice.quotationNumber?.toLocaleLowerCase() === quotation.quotationNumber.toLocaleLowerCase())
  ));
}

function findRelatedTasks(
  record: TrackingRecord,
  quotation: QuotationSource | undefined,
  finalWorkRecord: FinalWorkRecord | undefined,
  sources: SyncSources,
): WorkTask[] {
  const keys = [
    quotation?.quotationNumber ?? record.quotationNumber,
    ...(record.workName || resolveWorkName(quotation)).split(/[,\n;|]+/),
  ]
    .map((value) => normalizeText(value))
    .filter((value) => value.length >= 4);
  return sources.tasks.filter((task) => {
    if (task.clientId !== (quotation?.clientId ?? record.clientId)) return false;
    if (finalWorkRecord && task.projectId === finalWorkRecord.id) return true;
    const searchable = normalizeText(`${task.title} ${task.description} ${task.projectName}`);
    return keys.some((key) => searchable.includes(key));
  });
}

function isCompleted(status: string): boolean {
  return status.toLocaleLowerCase() === "completed";
}

function synchronizedRecord(record: TrackingRecord, sources: SyncSources): TrackingRecord {
  const quotation = findQuotation(record, sources);
  const survey = findSurvey(record, quotation, sources);
  const finalWorkRecord = findFinalWorkRecord(record, quotation, sources);
  const invoice = findInvoice(record, quotation, sources);
  const tasks = findRelatedTasks(record, quotation, finalWorkRecord, sources);
  const overrides = new Set(trackingManualOverrides(record));
  const result: TrackingRecord = {
    ...record,
    manualOverrides: [...overrides],
  };
  const setAutomatically = <K extends TrackingStageField>(field: K, value: TrackingRecord[K]) => {
    if (!overrides.has(field)) result[field] = value;
  };

  if (quotation) {
    result.quotationId = quotation.id;
    result.quotationNumber = quotation.quotationNumber;
    result.clientId = quotation.clientId;
    result.clientName = quotation.clientName || result.clientName;
    if (!result.workName.trim()) result.workName = resolveWorkName(quotation);
  }
  result.surveyId = survey?.id ?? "";

  const hasSurveyMedia = Boolean(survey && (
    survey.signedCertificate || survey.archivedPdfUrl || (Array.isArray(survey.photos) && survey.photos.length > 0)
  ));
  setAutomatically("surveyStatus", survey ? "Completed" : quotation ? "Not required" : "Pending");
  setAutomatically("surveyCertificateStatus", hasSurveyMedia ? "Yes" : "Pending");
  const quotationStatus = quotation?.status.toLocaleLowerCase();
  setAutomatically(
    "approvalStatus",
    quotationStatus === "accepted" || quotationStatus === "converted"
      ? "Approved"
      : quotationStatus === "rejected" ? "Rejected" : "Pending",
  );

  const completedTasks = tasks.filter((task) => isCompleted(task.status));
  const designCompleted = completedTasks.some((task) => task.category === "Design");
  const printingCompleted = completedTasks.some((task) => task.category === "Printing");
  const installationTask = tasks.find((task) => task.category === "Installation");
  setAutomatically("designApprovalStatus", designCompleted ? "Approved" : "Pending");
  setAutomatically("printingStatus", printingCompleted ? "Done" : "Pending");

  const workOrderTaskCompleted = completedTasks.some((task) => (
    /work[\s-]*order/i.test(`${task.title} ${task.description} ${task.projectName}`)
  ));
  const finalStatus = finalWorkRecord?.status;
  const finalCompleted = finalStatus === "Completed" || finalStatus === "Submitted"
    || finalStatus === "Approved" || finalStatus === "Closed" || finalStatus === "Pending Certificate";
  const finalWorkOrderExists = Boolean(finalWorkRecord && (
    finalWorkRecord.workOrderNumber || finalCompleted || finalStatus === "In Progress"
  ));
  setAutomatically(
    "workOrderStatus",
    finalWorkOrderExists || workOrderTaskCompleted ? "Done" : "Pending",
  );
  const installationStatus = finalCompleted
    ? "Completed"
    : finalStatus === "In Progress" || installationTask?.status === "In Progress"
      ? "In Progress"
      : finalStatus === "Planned" && finalWorkRecord?.workStartDate
        ? "Scheduled"
        : installationTask?.status === "Completed" ? "Completed" : "Not Started";
  setAutomatically("installationStatus", installationStatus);
  setAutomatically(
    "installationCertificateStatus",
    finalWorkRecord && Array.isArray(finalWorkRecord.documents)
      && finalWorkRecord.documents.some((document) => document.kind === "certificate")
      ? "Yes"
      : "Pending",
  );

  const hasLinkedInvoice = Boolean(invoice || quotation?.convertedInvoiceId || quotation?.convertedInvoiceNumber);
  result.invoiceId = invoice?.id ?? quotation?.convertedInvoiceId ?? null;
  result.invoiceNumber = invoice?.invoiceNumber ?? quotation?.convertedInvoiceNumber ?? "";
  result.finalWorkRecordId = finalWorkRecord?.id ?? null;
  result.finalWorkRecordNumber = finalWorkRecord?.recordNumber ?? "";
  setAutomatically("invoiceStatus", hasLinkedInvoice ? "Done" : "Pending");
  const balanceDue = Number(invoice?.balanceDue);
  const amountPaid = Number(invoice?.paymentReceived);
  const paid = Boolean(invoice && (invoice.status === "Paid" || (Number.isFinite(balanceDue) && balanceDue <= 0)));
  const partiallyPaid = Boolean(invoice && !paid && (
    invoice.status === "Partially Paid" || (Number.isFinite(amountPaid) && amountPaid > 0)
  ));
  setAutomatically("paymentStatus", paid ? "Done" : partiallyPaid ? "Partially paid" : "Pending");

  const changedFields = [
    "workName",
    "quotationId",
    "quotationNumber",
    "clientId",
    "clientName",
    "surveyId",
    "surveyStatus",
    "surveyCertificateStatus",
    "approvalStatus",
    "designApprovalStatus",
    "printingStatus",
    "workOrderStatus",
    "installationStatus",
    "installationCertificateStatus",
    "invoiceId",
    "invoiceNumber",
    "finalWorkRecordId",
    "finalWorkRecordNumber",
    "manualOverrides",
  ] as const;
  const changed = changedFields.some((field) => JSON.stringify(record[field] ?? null) !== JSON.stringify(result[field] ?? null));
  if (changed) result.updatedAt = new Date().toISOString();
  return result;
}

function normalizeRecord(record: TrackingRecord): TrackingRecord {
  const legacy = record as TrackingRecord & { projectTitle?: string };
  const designApprovalStatus = record.designApprovalStatus
    ?? (record.designApprovedBy && record.designProofUrl ? "Approved" : "Pending");
  const manualOverrides = trackingManualOverrides({ ...record, designApprovalStatus });
  return {
    ...record,
    workName: String(record.workName ?? legacy.projectTitle ?? ""),
    quotationId: Number(record.quotationId) || null,
    surveyId: String(record.surveyId ?? ""),
    invoiceId: Number(record.invoiceId) || null,
    invoiceNumber: String(record.invoiceNumber ?? ""),
    finalWorkRecordId: Number(record.finalWorkRecordId) || null,
    finalWorkRecordNumber: String(record.finalWorkRecordNumber ?? ""),
    surveyStatus: record.surveyStatus ?? defaultStages.surveyStatus,
    surveyCertificateStatus: record.surveyCertificateStatus ?? defaultStages.surveyCertificateStatus,
    designApprovalStatus,
    printingStatus: record.printingStatus ?? defaultStages.printingStatus,
    workOrderStatus: record.workOrderStatus ?? defaultStages.workOrderStatus,
    manualOverrides,
  };
}

export function synchronizeTrackingRecords(): TrackingRecord[] {
  const rawRecords = readRecords<TrackingRecord>("tracking-records.json");
  const sources = readSources();
  const records = rawRecords.map((record) => synchronizedRecord(normalizeRecord(record), sources));
  if (JSON.stringify(rawRecords) !== JSON.stringify(records)) {
    writeRecords("tracking-records.json", records);
  }
  return records;
}

export function synchronizeTrackingAfterQuotation(
  quotation: QuotationSource,
  previousQuotation?: QuotationSource,
): void {
  const records = readRecords<TrackingRecord>("tracking-records.json").map(normalizeRecord);
  const quoteNumbers = [quotation.quotationNumber, previousQuotation?.quotationNumber]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.toLocaleLowerCase());
  const existingIndex = records.findIndex((record) => (
    record.quotationId === quotation.id
    || ([quotation.clientId, previousQuotation?.clientId].includes(record.clientId)
      && quoteNumbers.includes(record.quotationNumber.toLocaleLowerCase()))
  ));
  const now = new Date().toISOString();
  const base: TrackingRecord = existingIndex >= 0 ? records[existingIndex] : {
    ...defaultStages,
    id: randomUUID(),
    clientId: quotation.clientId,
    workName: "",
    quotationId: quotation.id,
    surveyId: "",
    invoiceId: null,
    invoiceNumber: "",
    finalWorkRecordId: null,
    finalWorkRecordNumber: "",
    clientName: quotation.clientName,
    surveyCertificateRemarks: "",
    quotationNumber: quotation.quotationNumber,
    designApprovedBy: "",
    designProofUrl: "",
    designFilePath: "",
    printingVendorName: "",
    printingSpecs: "",
    workOrderAttachmentUrl: "",
    workOrderRemarks: "",
    scheduledExecutionDate: "",
    stageDueDate: "",
    installationCertificateRemarks: "",
    paymentPendingReason: "",
    manualOverrides: [],
    createdAt: now,
    updatedAt: now,
  };
  const updated: TrackingRecord = {
    ...base,
    quotationId: quotation.id,
    quotationNumber: quotation.quotationNumber,
    clientId: quotation.clientId,
    clientName: quotation.clientName,
    workName: !base.workName.trim() || (
      previousQuotation && base.workName.trim() === resolveWorkName(previousQuotation)
    ) ? resolveWorkName(quotation) : base.workName,
    updatedAt: now,
  };
  if (existingIndex >= 0) records[existingIndex] = updated;
  else records.unshift(updated);
  writeRecords("tracking-records.json", records);
  synchronizeTrackingRecords();
}

export function synchronizeTrackingAfterInvoice(): void {
  synchronizeTrackingRecords();
}
