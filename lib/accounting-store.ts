import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { invalidateJsonReadCache } from "@/lib/json-read-cache";

const dataDir = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");
const allowedFiles = new Set([
  "invoices.json",
  "quotations.json",
  "boss-meetings.json",
  "suppliers.json",
  "vendors.json",
  "vendor-categories.json",
  "purchases.json",
  "purchase-orders.json",
  "purchase-returns.json",
  "expenses.json",
  "payments.json",
  "payment-followups.json",
  "credit-notes.json",
  "sales-returns.json",
  "gst-opening-itc.json",
  "gst-return-filings.json",
  "gst-itc-matches.json",
  "stock-adjustments.json",
  "products.json",
  "clients.json",
  "final-work-records.json",
  "hrm-records.json",
  "crm-sales-records.json",
  "service-tickets.json",
  "amc-records.json",
  "gsb-amc-records.json",
  "new-installations.json",
  "work-management-tasks.json",
  "work-management-checklist.json",
  "work-management-activities.json",
  "work-management-attachments.json",
  "work-management-notifications.json",
  "staff-work-chat.json",
  "work-management-groups.json",
  "tracking-records.json",
  "site-surveys.json",
  "site-survey-id-sequences.json",
  "jarvis-audit.json",
  "jarvis-pending.json",
  "jarvis-threads.json",
]);

function resolveFile(fileName: string, createDirectory = true) {
  if (!allowedFiles.has(fileName)) throw new Error("Unsupported accounting data file.");
  if (createDirectory && !fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  return path.join(dataDir, fileName);
}

export function readExistingRecords<T>(fileName: string): T[] {
  const file = resolveFile(fileName, false);
  if (!fs.existsSync(file)) return [];
  const contents = fs.readFileSync(file, "utf-8");
  if (!contents.trim()) return [];
  const records: unknown = JSON.parse(contents);
  if (!Array.isArray(records)) throw new Error(`${fileName} must contain a JSON array.`);
  return records as T[];
}

export function readRecords<T>(fileName: string): T[] {
  const file = resolveFile(fileName);
  if (!fs.existsSync(file)) fs.writeFileSync(file, "[]", "utf-8");
  const contents = fs.readFileSync(file, "utf-8");
  if (!contents.trim()) return [];
  const records: unknown = JSON.parse(contents);
  if (!Array.isArray(records)) throw new Error(`${fileName} must contain a JSON array.`);
  return records as T[];
}

export function writeRecords<T>(fileName: string, records: T[]) {
  const file = resolveFile(fileName);
  const temporaryFile = `${file}.${process.pid}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(records, null, 2), "utf-8");
  fs.renameSync(temporaryFile, file);
  if (fileName === "quotations.json") invalidateJsonReadCache("api:quotations");
  if (fileName === "invoices.json") invalidateJsonReadCache("api:invoices");
}
