import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";

const dataDir = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");
const allowedFiles = new Set([
  "invoices.json",
  "quotations.json",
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
  "final-work-records.json",
  "hrm-records.json",
  "crm-sales-records.json",
  "service-tickets.json",
]);

function resolveFile(fileName: string) {
  if (!allowedFiles.has(fileName)) throw new Error("Unsupported accounting data file.");
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  return path.join(dataDir, fileName);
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
}
