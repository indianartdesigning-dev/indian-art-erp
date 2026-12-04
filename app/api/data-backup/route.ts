import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import {
  readCompanies,
  readExistingCompanies,
  writeCompanies,
  type CompanyProfile,
} from "@/lib/company-data";
import { readExistingRecords, writeRecords } from "@/lib/accounting-store";
import { DATA_BACKUP_MODULES, type DataBackupModuleId } from "@/lib/data-backup-modules";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";

type StoreDescriptor = {
  key: string;
  fileName: string;
  keyFields: readonly string[];
  scopeFields?: readonly string[];
  storage?: "companies" | "direct";
  allowStrings?: boolean;
};

const directDataDirectory = path.join(process.cwd(), "data");
const storesByModule: Record<DataBackupModuleId, readonly StoreDescriptor[]> = {
  companies: [
    { key: "companies", fileName: "companies.json", keyFields: ["code", "id"], storage: "companies" },
  ],
  clients: [
    { key: "clients", fileName: "clients.json", keyFields: ["clientCode", "id"] },
  ],
  products: [
    { key: "products", fileName: "products.json", keyFields: ["productCode", "sku", "id"] },
  ],
  inventory: [
    { key: "companies", fileName: "companies.json", keyFields: ["code", "id"], storage: "companies" },
    { key: "products", fileName: "products.json", keyFields: ["productCode", "sku", "id"] },
    { key: "purchases", fileName: "purchases.json", keyFields: ["purchaseNumber", "billNumber", "id"], scopeFields: ["companyId", "supplierId"] },
    { key: "purchaseReturns", fileName: "purchase-returns.json", keyFields: ["returnNumber", "id"], scopeFields: ["companyId", "supplierId"] },
    { key: "stockAdjustments", fileName: "stock-adjustments.json", keyFields: ["id", "adjustmentNumber"] },
  ],
  quotations: [
    { key: "quotations", fileName: "quotations.json", keyFields: ["quotationNumber", "quoteNumber", "documentNumber", "id"], scopeFields: ["companyId"] },
  ],
  invoices: [
    { key: "invoices", fileName: "invoices.json", keyFields: ["invoiceNumber", "documentNumber", "id"], scopeFields: ["companyId"] },
  ],
  purchases: [
    { key: "purchases", fileName: "purchases.json", keyFields: ["purchaseNumber", "billNumber", "id"], scopeFields: ["companyId", "supplierId"] },
  ],
  "purchase-orders": [
    { key: "purchaseOrders", fileName: "purchase-orders.json", keyFields: ["orderNumber", "purchaseOrderNumber", "id"], scopeFields: ["companyId", "supplierId"] },
  ],
  "purchase-returns": [
    { key: "purchaseReturns", fileName: "purchase-returns.json", keyFields: ["returnNumber", "id"], scopeFields: ["companyId", "supplierId"] },
  ],
  vendors: [
    { key: "vendors", fileName: "vendors.json", keyFields: ["vendorCode", "id"] },
    { key: "vendorCategories", fileName: "vendor-categories.json", keyFields: [], allowStrings: true },
  ],
  suppliers: [
    { key: "suppliers", fileName: "suppliers.json", keyFields: ["supplierCode", "id"] },
  ],
  expenses: [
    { key: "expenses", fileName: "expenses.json", keyFields: ["id", "expenseNumber"], scopeFields: ["companyId"] },
  ],
  payments: [
    { key: "payments", fileName: "payments.json", keyFields: ["id", "paymentNumber"], scopeFields: ["companyId"] },
    { key: "paymentFollowups", fileName: "payment-followups.json", keyFields: ["id", "followupNumber"] },
  ],
  hrm: [
    { key: "hrmRecords", fileName: "hrm-records.json", keyFields: ["id", "employeeId"] },
  ],
  operations: [
    { key: "bossMeetings", fileName: "boss-meetings.json", keyFields: ["id", "meetingNumber"] },
    { key: "finalWorkRecords", fileName: "final-work-records.json", keyFields: ["workOrderNumber", "recordNumber", "id"], scopeFields: ["companyId"] },
    { key: "trackingRecords", fileName: "tracking-records.json", keyFields: ["id", "trackingNumber"] },
    { key: "siteSurveys", fileName: "site-surveys.json", keyFields: ["id", "surveyId"] },
    { key: "installations", fileName: "new-installations.json", keyFields: ["id", "installationNumber"] },
  ],
  "final-work-records": [
    { key: "finalWorkRecords", fileName: "final-work-records.json", keyFields: ["workOrderNumber", "recordNumber", "id"], scopeFields: ["companyId"] },
  ],
  tracking: [
    { key: "trackingRecords", fileName: "tracking-records.json", keyFields: ["id", "trackingNumber"] },
  ],
  "site-survey": [
    { key: "siteSurveys", fileName: "site-surveys.json", keyFields: ["id", "surveyId"] },
  ],
  installations: [
    { key: "installations", fileName: "new-installations.json", keyFields: ["id", "installationNumber"] },
  ],
  "work-management": [
    { key: "tasks", fileName: "work-management-tasks.json", keyFields: ["id", "taskNumber"] },
    { key: "checklist", fileName: "work-management-checklist.json", keyFields: ["id"] },
    { key: "activities", fileName: "work-management-activities.json", keyFields: ["id"] },
    { key: "attachments", fileName: "work-management-attachments.json", keyFields: ["id"] },
    { key: "notifications", fileName: "work-management-notifications.json", keyFields: ["id"] },
    { key: "staffWorkChat", fileName: "staff-work-chat.json", keyFields: ["id"] },
    { key: "groups", fileName: "work-management-groups.json", keyFields: ["id"] },
  ],
  "service-management": [
    { key: "serviceTickets", fileName: "service-tickets.json", keyFields: ["ticketNumber", "id"] },
    { key: "amcRecords", fileName: "amc-records.json", keyFields: ["contractNumber", "id"] },
    { key: "gsbAmcRecords", fileName: "gsb-amc-records.json", keyFields: ["contractNumber", "id"] },
    { key: "installations", fileName: "new-installations.json", keyFields: ["id", "installationNumber"] },
    { key: "amcProposals", fileName: "amc-proposals.json", keyFields: ["proposalNumber", "id"], storage: "direct" },
  ],
  amc: [
    { key: "amcRecords", fileName: "amc-records.json", keyFields: ["contractNumber", "id"] },
  ],
  "amc-management": [
    { key: "amcRecords", fileName: "amc-records.json", keyFields: ["contractNumber", "id"] },
    { key: "gsbAmcRecords", fileName: "gsb-amc-records.json", keyFields: ["contractNumber", "id"] },
  ],
  "gsb-amc": [
    { key: "gsbAmcRecords", fileName: "gsb-amc-records.json", keyFields: ["contractNumber", "id"] },
  ],
  "crm-sales": [
    { key: "crmSalesRecords", fileName: "crm-sales-records.json", keyFields: ["id", "leadNumber"] },
  ],
  gst: [
    { key: "openingItc", fileName: "gst-opening-itc.json", keyFields: ["id", "gstin"] },
    { key: "returnFilings", fileName: "gst-return-filings.json", keyFields: ["id", "returnNumber"] },
    { key: "itcMatches", fileName: "gst-itc-matches.json", keyFields: ["id", "matchId"] },
  ],
  oplis: [
    { key: "officers", fileName: "oplis-officers.json", keyFields: ["officer_id", "id"], storage: "direct" },
  ],
  "accounts-finance": [
    { key: "quotations", fileName: "quotations.json", keyFields: ["quotationNumber", "quoteNumber", "documentNumber", "id"], scopeFields: ["companyId"] },
    { key: "invoices", fileName: "invoices.json", keyFields: ["invoiceNumber", "documentNumber", "id"], scopeFields: ["companyId"] },
    { key: "purchases", fileName: "purchases.json", keyFields: ["purchaseNumber", "billNumber", "id"], scopeFields: ["companyId", "supplierId"] },
    { key: "purchaseOrders", fileName: "purchase-orders.json", keyFields: ["orderNumber", "purchaseOrderNumber", "id"], scopeFields: ["companyId", "supplierId"] },
    { key: "purchaseReturns", fileName: "purchase-returns.json", keyFields: ["returnNumber", "id"], scopeFields: ["companyId", "supplierId"] },
    { key: "expenses", fileName: "expenses.json", keyFields: ["id", "expenseNumber"], scopeFields: ["companyId"] },
    { key: "payments", fileName: "payments.json", keyFields: ["id", "paymentNumber"], scopeFields: ["companyId"] },
    { key: "paymentFollowups", fileName: "payment-followups.json", keyFields: ["id", "followupNumber"] },
    { key: "creditNotes", fileName: "credit-notes.json", keyFields: ["id", "creditNoteNumber"], scopeFields: ["companyId"] },
    { key: "salesReturns", fileName: "sales-returns.json", keyFields: ["id", "returnNumber"], scopeFields: ["companyId"] },
    { key: "suppliers", fileName: "suppliers.json", keyFields: ["supplierCode", "id", "name"] },
  ],
};

type BackupEnvelope = {
  format: "indian-art-erp-backup";
  version: 1;
  module: DataBackupModuleId;
  exportedAt: string;
  recordCount: number;
  stores: Record<string, unknown[]>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function directStorePath(fileName: string): string {
  return path.join(directDataDirectory, fileName);
}

function readDirectRecords(fileName: string): unknown[] {
  const file = directStorePath(fileName);
  if (!fs.existsSync(file)) return [];
  const contents = fs.readFileSync(file, "utf-8");
  if (!contents.trim()) return [];
  const parsed: unknown = JSON.parse(contents);
  if (!Array.isArray(parsed)) throw new Error(`${fileName} must contain a JSON array.`);
  return parsed;
}

function writeDirectRecords(fileName: string, records: unknown[]): void {
  if (!fs.existsSync(directDataDirectory)) fs.mkdirSync(directDataDirectory, { recursive: true });
  const file = directStorePath(fileName);
  const temporaryFile = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporaryFile, JSON.stringify(records, null, 2), "utf-8");
    fs.renameSync(temporaryFile, file);
  } catch (error) {
    if (fs.existsSync(temporaryFile)) fs.unlinkSync(temporaryFile);
    throw error;
  }
}

function readStore(store: StoreDescriptor, initializeCompanyDefaults = false): unknown[] {
  if (store.storage === "companies") return initializeCompanyDefaults ? readCompanies() : readExistingCompanies();
  if (store.storage === "direct") return readDirectRecords(store.fileName);
  return readExistingRecords<unknown>(store.fileName);
}

function writeStore(store: StoreDescriptor, records: unknown[]): void {
  if (store.storage === "companies") {
    writeCompanies(records as CompanyProfile[]);
    return;
  }
  if (store.storage === "direct") {
    writeDirectRecords(store.fileName, records);
    return;
  }
  writeRecords(store.fileName, records);
}

function recordIdentities(value: unknown, store: StoreDescriptor): string[] {
  if (typeof value === "string" && store.allowStrings && value.trim()) {
    return [`value:${value.trim().toLowerCase()}`];
  }
  if (!isRecord(value)) return [];

  const scope = (store.scopeFields ?? [])
    .map((field) => value[field])
    .filter((field) => typeof field === "string" || typeof field === "number")
    .map((field) => String(field).trim().toLowerCase())
    .join("|");
  const identities: string[] = [];
  for (const field of store.keyFields) {
    const candidate = value[field];
    if ((typeof candidate === "string" && candidate.trim())
      || (typeof candidate === "number" && Number.isFinite(candidate))) {
      identities.push(`${field === "id" ? "" : scope}:${field}:${String(candidate).trim().toLowerCase()}`);
    }
  }
  return identities;
}

function moduleId(value: unknown): DataBackupModuleId | null {
  return typeof value === "string" && DATA_BACKUP_MODULES.some((module) => module.id === value)
    ? value as DataBackupModuleId
    : null;
}

function validateEnvelope(value: unknown, expectedModule: DataBackupModuleId): BackupEnvelope {
  if (!isRecord(value) || value.format !== "indian-art-erp-backup" || value.version !== 1
    || value.module !== expectedModule || typeof value.exportedAt !== "string"
    || !Number.isInteger(value.recordCount) || !isRecord(value.stores)) {
    throw new Error("The backup file is invalid or belongs to a different module.");
  }

  const backupStores = value.stores;
  const descriptors = storesByModule[expectedModule];
  const storeKeys = Object.keys(backupStores);
  if (storeKeys.length !== descriptors.length || descriptors.some((store) => !Array.isArray(backupStores[store.key]))) {
    throw new Error("The backup file is missing required module records or contains unsupported data.");
  }

  let actualCount = 0;
  for (const store of descriptors) {
    const records = backupStores[store.key] as unknown[];
    actualCount += records.length;
    for (const record of records) {
      if (recordIdentities(record, store).length === 0) {
        throw new Error(`A record in ${store.key} has no supported unique ID or document number.`);
      }
      if (store.storage === "companies"
        && (!isRecord(record) || !Number.isFinite(record.id)
          || typeof record.companyName !== "string" || typeof record.code !== "string")) {
        throw new Error("The backup contains an invalid company profile.");
      }
    }
  }
  if (actualCount !== value.recordCount) throw new Error("The backup record count does not match its contents.");
  return { ...value, stores: backupStores } as BackupEnvelope;
}

function requireAdmin(request: Request) {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to access data backups." }, { status: 401 });
  if (session.role !== "admin") return NextResponse.json({ error: "Only an administrator can access data backups." }, { status: 403 });
  return null;
}

export async function GET(request: Request) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const requestedModule = moduleId(new URL(request.url).searchParams.get("module"));
  if (!requestedModule) return NextResponse.json({ error: "Choose a valid ERP module." }, { status: 400 });

  try {
    const stores: Record<string, unknown[]> = {};
    for (const store of storesByModule[requestedModule]) stores[store.key] = readStore(store);
    const recordCount = Object.values(stores).reduce((total, records) => total + records.length, 0);
    const envelope: BackupEnvelope = {
      format: "indian-art-erp-backup",
      version: 1,
      module: requestedModule,
      exportedAt: new Date().toISOString(),
      recordCount,
      stores,
    };
    const date = envelope.exportedAt.slice(0, 10);
    return NextResponse.json(envelope, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="indian-art-${requestedModule}-${date}.json"`,
      },
    });
  } catch (error) {
    console.error("ERP data export failed:", error);
    return NextResponse.json({ error: "The selected module data could not be exported." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const authError = requireAdmin(request);
  if (authError) return authError;
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Import requests must come from this application." }, { status: 403 });
  }
  let requestBody: unknown;
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("multipart/form-data")) {
    try {
      const formData = await request.formData();
      const file = formData.get("file");
      if (typeof File === "undefined" || !(file instanceof File)) {
        return NextResponse.json({ error: "Upload a JSON backup file." }, { status: 400 });
      }
      requestBody = { module: formData.get("module"), backup: JSON.parse(await file.text()) as unknown };
    } catch {
      return NextResponse.json({ error: "The uploaded backup is not valid JSON." }, { status: 400 });
    }
  } else if (contentType.includes("application/json")) {
    try {
      requestBody = await request.json();
    } catch {
      return NextResponse.json({ error: "The import request is not valid JSON." }, { status: 400 });
    }
  } else {
    return NextResponse.json({ error: "Upload a JSON backup file." }, { status: 415 });
  }
  if (!isRecord(requestBody)) return NextResponse.json({ error: "The import request is invalid." }, { status: 400 });

  const requestedModule = moduleId(requestBody.module);
  if (!requestedModule) return NextResponse.json({ error: "Choose a valid ERP module." }, { status: 400 });

  let backup: BackupEnvelope;
  try {
    backup = validateEnvelope(requestBody.backup, requestedModule);
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "The backup file is invalid.",
    }, { status: 400 });
  }

  try {
    const descriptors = storesByModule[requestedModule];
    const plans = descriptors.map((store) => {
      const current = readStore(store, true);
      const identities = new Set(current.flatMap((record) => recordIdentities(record, store)));
      const additions: unknown[] = [];
      for (const record of backup.stores[store.key]) {
        const recordKeys = recordIdentities(record, store);
        if (recordKeys.some((identity) => identities.has(identity))) continue;
        recordKeys.forEach((identity) => identities.add(identity));
        additions.push(record);
      }
      return { store, current, additions, merged: [...current, ...additions] };
    });

    const importedCount = plans.reduce((total, plan) => total + plan.additions.length, 0);
    for (const plan of plans) {
      if (plan.additions.length > 0) writeStore(plan.store, plan.merged);
    }
    return NextResponse.json({
      importedCount,
      preservedCount: backup.recordCount - importedCount,
      recordCount: backup.recordCount,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("ERP data import failed:", error);
    return NextResponse.json({
      error: "The selected module data could not be imported.",
    }, { status: 500 });
  }
}
