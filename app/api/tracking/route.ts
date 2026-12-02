import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import type { SiteSurveyRecord } from "@/lib/types/site-survey";
import {
  manualOverridesAfterEdit,
  synchronizeTrackingRecords,
} from "@/lib/tracking-sync";
import {
  APPROVAL_STATUSES,
  COMPLETION_STATUSES,
  INSTALLATION_STATUSES,
  PAYMENT_STATUSES,
  SURVEY_STATUSES,
  SURVEY_CERTIFICATE_STATUSES,
  type TrackingClientOption,
  type TrackingDashboardData,
  type TrackingQuotationOption,
  type TrackingRecord,
  type TrackingSurveyOption,
} from "@/lib/types/tracking";

type ClientRecord = {
  id: number;
  name?: string;
  companyName?: string;
  active?: boolean;
};

type QuotationRecord = {
  id: number;
  quotationNumber: string;
  clientId: number;
  clientName: string;
  status: string;
  description?: string;
  workName?: string;
  surveyId?: string;
  siteSurveyId?: string;
  items?: Array<{ productName?: string }>;
  convertedInvoiceId?: number | null;
  convertedInvoiceNumber?: string;
};

type TrackingInput = Record<string, unknown>;

const editableFields = [
  "clientId",
  "workName",
  "quotationId",
  "surveyId",
  "surveyStatus",
  "surveyCertificateStatus",
  "surveyCertificateRemarks",
  "quotationNumber",
  "approvalStatus",
  "designApprovalStatus",
  "printingStatus",
  "workOrderStatus",
  "designApprovedBy",
  "designProofUrl",
  "designFilePath",
  "printingVendorName",
  "printingSpecs",
  "workOrderAttachmentUrl",
  "workOrderRemarks",
  "scheduledExecutionDate",
  "stageDueDate",
  "installationStatus",
  "installationCertificateStatus",
  "installationCertificateRemarks",
  "invoiceStatus",
  "paymentStatus",
  "paymentPendingReason",
] as const;

function isObject(value: unknown): value is TrackingInput {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isOptionalDate(value: unknown): value is string {
  return typeof value === "string" && (value === "" || isDate(value));
}

function text(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength;
}

function isSafeUrl(value: string): boolean {
  if (!value) return true;
  if (value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function readSources() {
  const clients = readRecords<ClientRecord>("clients.json");
  const surveys = readRecords<SiteSurveyRecord>("site-surveys.json");
  const quotations = readRecords<QuotationRecord>("quotations.json");
  return { clients, surveys, quotations };
}

function validateInput(
  input: TrackingInput,
  sources: ReturnType<typeof readSources>,
  existing?: TrackingRecord,
): Omit<TrackingRecord, "id" | "createdAt" | "updatedAt"> | string {
  if (Object.keys(input).some((key) => !editableFields.includes(key as (typeof editableFields)[number]))) {
    return "The tracking record contains unsupported fields.";
  }

  const requestedClientId = Number(input.clientId);
  const requestedQuotationId = input.quotationId === null || input.quotationId === "" || input.quotationId === undefined
    ? null
    : Number(input.quotationId);
  if (requestedQuotationId !== null && (!Number.isInteger(requestedQuotationId) || requestedQuotationId <= 0)) {
    return "Select a valid quotation.";
  }
  const requestedQuotationNumber = typeof input.quotationNumber === "string" ? input.quotationNumber.trim() : "";
  const quotationById = requestedQuotationId === null
    ? undefined
    : sources.quotations.find((item) => item.id === requestedQuotationId);
  if (requestedQuotationId !== null && !quotationById) return "The selected quotation was not found.";
  const quotation = quotationById ?? sources.quotations.find((item) => (
    requestedQuotationNumber
    && item.quotationNumber.toLocaleLowerCase() === requestedQuotationNumber.toLocaleLowerCase()
    && (!Number.isInteger(requestedClientId) || requestedClientId <= 0 || item.clientId === requestedClientId)
  ));
  const clientId = quotation?.clientId ?? requestedClientId;
  const client = sources.clients.find((item) => item.id === clientId);
  if (!Number.isInteger(clientId) || !client || (client.active === false
    && client.id !== existing?.clientId && client.id !== quotation?.clientId)) {
    return "Select an active client.";
  }

  const workName = typeof input.workName === "string" ? input.workName.trim() : "";
  if (workName.length > 200) return "Work Name must be 200 characters or fewer.";

  const requestedSurveyId = typeof input.surveyId === "string" ? input.surveyId.trim() : "";
  const quotationSurveyId = String(quotation?.surveyId ?? quotation?.siteSurveyId ?? "");
  const surveyId = requestedSurveyId || quotationSurveyId;
  const survey = surveyId ? sources.surveys.find((item) => item.id === surveyId) : undefined;
  if (requestedSurveyId && (!survey || (survey.archivedAt
    && survey.id !== existing?.surveyId && survey.id !== quotationSurveyId))) {
    return "Select an active site survey.";
  }

  const surveyStatus = input.surveyStatus ?? "Pending";
  if (typeof surveyStatus !== "string" || !SURVEY_STATUSES.includes(surveyStatus as (typeof SURVEY_STATUSES)[number])) {
    return "Choose a valid survey status.";
  }
  const surveyCertificateStatus = input.surveyCertificateStatus ?? "Pending";
  if (typeof surveyCertificateStatus !== "string"
    || !SURVEY_CERTIFICATE_STATUSES.includes(surveyCertificateStatus as (typeof SURVEY_CERTIFICATE_STATUSES)[number])) {
    return "Choose a valid survey certificate status.";
  }
  if (typeof input.approvalStatus !== "string"
    || !APPROVAL_STATUSES.includes(input.approvalStatus as (typeof APPROVAL_STATUSES)[number])) {
    return "Choose a valid quotation approval status.";
  }
  if (typeof input.designApprovalStatus !== "string"
    || !APPROVAL_STATUSES.includes(input.designApprovalStatus as (typeof APPROVAL_STATUSES)[number])) {
    return "Choose a valid design approval status.";
  }
  if (typeof input.printingStatus !== "string"
    || !COMPLETION_STATUSES.includes(input.printingStatus as (typeof COMPLETION_STATUSES)[number])) {
    return "Choose a valid printing status.";
  }
  if (typeof input.workOrderStatus !== "string"
    || !COMPLETION_STATUSES.includes(input.workOrderStatus as (typeof COMPLETION_STATUSES)[number])) {
    return "Choose a valid work order status.";
  }
  if (typeof input.installationStatus !== "string"
    || !INSTALLATION_STATUSES.includes(input.installationStatus as (typeof INSTALLATION_STATUSES)[number])) {
    return "Choose a valid installation status.";
  }
  if (typeof input.installationCertificateStatus !== "string"
    || !SURVEY_CERTIFICATE_STATUSES.includes(input.installationCertificateStatus as (typeof SURVEY_CERTIFICATE_STATUSES)[number])) {
    return "Choose a valid installation certificate status.";
  }
  if (typeof input.invoiceStatus !== "string"
    || !COMPLETION_STATUSES.includes(input.invoiceStatus as (typeof COMPLETION_STATUSES)[number])) {
    return "Choose a valid invoice status.";
  }
  if (typeof input.paymentStatus !== "string"
    || !PAYMENT_STATUSES.includes(input.paymentStatus as (typeof PAYMENT_STATUSES)[number])) {
    return "Choose a valid payment status.";
  }

  const fields: Array<[keyof TrackingRecord, unknown, number]> = [
    ["workName", workName, 200],
    ["surveyCertificateRemarks", input.surveyCertificateRemarks, 2000],
    ["quotationNumber", requestedQuotationNumber, 120],
    ["designApprovedBy", input.designApprovedBy, 160],
    ["designProofUrl", input.designProofUrl, 2048],
    ["designFilePath", input.designFilePath, 1000],
    ["printingVendorName", input.printingVendorName, 200],
    ["printingSpecs", input.printingSpecs, 1000],
    ["workOrderAttachmentUrl", input.workOrderAttachmentUrl, 2048],
    ["workOrderRemarks", input.workOrderRemarks, 2000],
    ["installationCertificateRemarks", input.installationCertificateRemarks, 2000],
    ["paymentPendingReason", input.paymentPendingReason, 2000],
  ];
  if (fields.some(([, value, maxLength]) => !text(value, maxLength))) {
    return "One or more text fields exceed their allowed length or are invalid.";
  }
  if (!isSafeUrl(input.designProofUrl as string) || !isSafeUrl(input.workOrderAttachmentUrl as string)) {
    return "Design proof and work order attachments must use an HTTP(S) or same-site URL.";
  }
  if (!isOptionalDate(input.scheduledExecutionDate) || !isOptionalDate(input.stageDueDate)) {
    return "Enter valid execution and next-stage due dates.";
  }
  if (surveyCertificateStatus === "No" && !(input.surveyCertificateRemarks as string).trim()) {
    return "Add a reason when the survey certificate status is No.";
  }
  if (input.installationCertificateStatus === "No" && !(input.installationCertificateRemarks as string).trim()) {
    return "Add a reason when the installation certificate status is No.";
  }
  return {
    clientId,
    workName: workName || String(quotation?.workName ?? quotation?.description ?? ""),
    quotationId: quotation?.id ?? null,
    surveyId: survey?.id ?? surveyId,
    invoiceId: null,
    invoiceNumber: "",
    finalWorkRecordId: null,
    finalWorkRecordNumber: "",
    clientName: String(client.name ?? client.companyName ?? ""),
    surveyStatus: surveyStatus as TrackingRecord["surveyStatus"],
    surveyCertificateStatus: surveyCertificateStatus as TrackingRecord["surveyCertificateStatus"],
    surveyCertificateRemarks: (input.surveyCertificateRemarks as string).trim(),
    quotationNumber: quotation?.quotationNumber ?? requestedQuotationNumber,
    approvalStatus: input.approvalStatus as TrackingRecord["approvalStatus"],
    designApprovalStatus: input.designApprovalStatus as TrackingRecord["designApprovalStatus"],
    printingStatus: input.printingStatus as TrackingRecord["printingStatus"],
    workOrderStatus: input.workOrderStatus as TrackingRecord["workOrderStatus"],
    designApprovedBy: (input.designApprovedBy as string).trim(),
    designProofUrl: (input.designProofUrl as string).trim(),
    designFilePath: input.designFilePath as string,
    printingVendorName: (input.printingVendorName as string).trim(),
    printingSpecs: (input.printingSpecs as string).trim(),
    workOrderAttachmentUrl: (input.workOrderAttachmentUrl as string).trim(),
    workOrderRemarks: (input.workOrderRemarks as string).trim(),
    scheduledExecutionDate: input.scheduledExecutionDate,
    stageDueDate: input.stageDueDate,
    installationStatus: input.installationStatus as TrackingRecord["installationStatus"],
    installationCertificateStatus: input.installationCertificateStatus as TrackingRecord["installationCertificateStatus"],
    installationCertificateRemarks: (input.installationCertificateRemarks as string).trim(),
    invoiceStatus: input.invoiceStatus as TrackingRecord["invoiceStatus"],
    paymentStatus: input.paymentStatus as TrackingRecord["paymentStatus"],
    paymentPendingReason: (input.paymentPendingReason as string).trim(),
    manualOverrides: [],
  };
}

function requireAdmin(request: Request): Response | null {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to access tracking." }, { status: 401 });
  if (session.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required to access tracking." }, { status: 403 });
  }
  return null;
}

function normalizedName(value: string) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}

function quotationWorkName(quotation: QuotationRecord) {
  const explicit = String(quotation.workName ?? "").trim();
  if (explicit) return explicit;
  const description = String(quotation.description ?? "").trim();
  if (description) return description;
  return (quotation.items ?? []).map((item) => String(item.productName ?? "").trim()).filter(Boolean).join(", ");
}

export async function GET(request: Request) {
  const authError = requireAdmin(request);
  if (authError) return authError;
  try {
    const sources = readSources();
    const data: TrackingDashboardData = {
      records: synchronizeTrackingRecords()
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
      clients: sources.clients
        .map((client): TrackingClientOption => ({
          id: client.id,
          name: String(client.name ?? client.companyName ?? ""),
          active: client.active !== false,
        }))
        .filter((client) => client.name),
      surveys: sources.surveys.map((survey): TrackingSurveyOption => ({
        id: survey.id,
        surveyDate: survey.surveyDate,
        clientName: survey.bankClientName,
        branchName: survey.branchName,
        clientId: sources.clients.find((client) => {
          const clientName = normalizedName(String(client.name ?? client.companyName ?? ""));
          const surveyName = normalizedName(survey.bankClientName);
          return Boolean(clientName && surveyName
            && (clientName === surveyName || clientName.includes(surveyName) || surveyName.includes(clientName)));
        })?.id ?? null,
        archived: Boolean(survey.archivedAt),
      })),
      quotations: sources.quotations.map((quotation): TrackingQuotationOption => ({
        id: quotation.id,
        quotationNumber: quotation.quotationNumber,
        clientId: quotation.clientId,
        status: quotation.status,
        workName: quotationWorkName(quotation),
        surveyId: quotation.surveyId || quotation.siteSurveyId || "",
      })),
    };
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Tracking GET error:", error);
    return NextResponse.json({ error: "Tracking records could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const authError = requireAdmin(request);
  if (authError) return authError;
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Tracking changes must come from this application." }, { status: 403 });
  }
  try {
    const body: unknown = await request.json();
    if (!isObject(body)) return NextResponse.json({ error: "Enter valid tracking details." }, { status: 400 });
    const validated = validateInput(body, readSources());
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });
    const records = synchronizeTrackingRecords();
    if (validated.quotationId !== null && records.some((record) => record.quotationId === validated.quotationId)) {
      return NextResponse.json({ error: "A tracking record already exists for this quotation." }, { status: 409 });
    }
    const now = new Date().toISOString();
    const record: TrackingRecord = {
      id: randomUUID(),
      ...validated,
      manualOverrides: manualOverridesAfterEdit(null, validated),
      createdAt: now,
      updatedAt: now,
    };
    records.unshift(record);
    writeRecords("tracking-records.json", records);
    const synchronized = synchronizeTrackingRecords().find((entry) => entry.id === record.id) ?? record;
    return NextResponse.json(synchronized, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Tracking POST error:", error);
    return NextResponse.json({ error: "The tracking record could not be created." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const authError = requireAdmin(request);
  if (authError) return authError;
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Tracking changes must come from this application." }, { status: 403 });
  }
  try {
    const body: unknown = await request.json();
    if (!isObject(body) || typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "A valid tracking ID is required." }, { status: 400 });
    }
    const { id, ...input } = body;
    const records = readRecords<TrackingRecord>("tracking-records.json");
    const index = records.findIndex((record) => record.id === id);
    if (index < 0) return NextResponse.json({ error: "Tracking record was not found." }, { status: 404 });
    const validated = validateInput(input, readSources(), records[index]);
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });
    const updated: TrackingRecord = {
      ...records[index],
      ...validated,
      manualOverrides: manualOverridesAfterEdit(records[index], validated),
      updatedAt: new Date().toISOString(),
    };
    records[index] = updated;
    writeRecords("tracking-records.json", records);
    const synchronized = synchronizeTrackingRecords().find((entry) => entry.id === updated.id) ?? updated;
    return NextResponse.json(synchronized, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Tracking PATCH error:", error);
    return NextResponse.json({ error: "The tracking record could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const authError = requireAdmin(request);
  if (authError) return authError;
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Tracking changes must come from this application." }, { status: 403 });
  }
  try {
    const body: unknown = await request.json();
    if (!isObject(body) || typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "A valid tracking ID is required." }, { status: 400 });
    }

    const records = readRecords<TrackingRecord>("tracking-records.json");
    const index = records.findIndex((record) => record.id === body.id);
    if (index < 0) return NextResponse.json({ error: "Tracking record was not found." }, { status: 404 });

    records.splice(index, 1);
    writeRecords("tracking-records.json", records);
    return NextResponse.json({ id: body.id, deleted: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Tracking DELETE error:", error);
    return NextResponse.json({ error: "The tracking record could not be deleted." }, { status: 500 });
  }
}
