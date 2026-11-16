import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { isSameOriginRequest, readInstallationUsers, sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerCanAccessRecord, workerModuleAccessError } from "@/lib/worker-access";
import type { AmcYearStatus, GsbBillingEntry, GsbFieldWorkAudit, GsbMaintenanceRecord } from "@/lib/types/amc";

export const dynamic = "force-dynamic";

const DATA_DIR = process.env.TRUST_CORE_DATA_DIR ? path.resolve(process.env.TRUST_CORE_DATA_DIR) : path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "gsb-amc-records.json");
const LEGACY_DATA_FILE = path.join(DATA_DIR, "amc-records.json");
const VALID_STATUSES: AmcYearStatus[] = ["Upcoming", "Due / Pending", "Billed", "Paid"];

function writeJsonFile(filePath: string, records: unknown[]): void {
  const temporaryFile = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(records, null, 2), "utf-8");
  fs.renameSync(temporaryFile, filePath);
}

function isBillingEntry(value: unknown, kind: GsbBillingEntry["kind"]): value is GsbBillingEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Partial<GsbBillingEntry>;
  return typeof entry.id === "string"
    && entry.id.trim().length > 0
    && entry.kind === kind
    && typeof entry.due_date === "string"
    && VALID_STATUSES.includes(entry.status as AmcYearStatus)
    && typeof entry.manual_invoice_no === "string"
    && typeof entry.billed_date === "string"
    && Number.isFinite(entry.billed_amount_base)
    && Number.isFinite(entry.billed_amount_with_gst)
    && (entry.field_status === undefined || entry.field_status === "Pending" || entry.field_status === "Completed")
    && (entry.field_repair_checks === undefined || (Array.isArray(entry.field_repair_checks)
      && entry.field_repair_checks.every((check) => typeof check === "string" && check.length <= 80)));
}

function isGsbRecord(value: unknown): value is GsbMaintenanceRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<GsbMaintenanceRecord>;
  return record.record_type === "gsb"
    && typeof record.id === "string"
    && record.id.trim().length > 0
    && typeof record.bank_name === "string"
    && typeof record.branch_name === "string"
    && (record.branch_code === undefined || (typeof record.branch_code === "string" && record.branch_code.length <= 80))
    && (record.branch_address === undefined || (typeof record.branch_address === "string" && record.branch_address.length <= 1000))
    && typeof record.screen_location === "string"
    && typeof record.contact_no === "string"
    && (record.assigned_worker_ids === undefined || (Array.isArray(record.assigned_worker_ids)
      && record.assigned_worker_ids.length <= 1000
      && record.assigned_worker_ids.every((id) => typeof id === "string")))
    && typeof record.bank_section_no === "string"
    && typeof record.sanction_gem_no === "string"
    && typeof record.contract_start_date === "string"
    && typeof record.contract_end_date === "string"
    && Number.isFinite(record.board_area_sq_ft)
    && Array.isArray(record.monthly_cleaning_cycles)
    && record.monthly_cleaning_cycles.every((entry) => isBillingEntry(entry, "Monthly Cleaning"))
    && Array.isArray(record.quarterly_amc_cycles)
    && record.quarterly_amc_cycles.every((entry) => isBillingEntry(entry, "Quarterly AMC"))
    && Array.isArray(record.service_visit_reports)
    && (record.field_work_audit === undefined || (Array.isArray(record.field_work_audit)
      && record.field_work_audit.every(isFieldWorkAudit)));
}

function validWorkerAssignments(record: GsbMaintenanceRecord): boolean {
  const assignments = record.assigned_worker_ids ?? [];
  const workers = new Set(readInstallationUsers().filter((user) => user.role === "gsb_worker").map((user) => user.id));
  return assignments.every((workerId) => workers.has(workerId));
}

function isFieldWorkAudit(value: unknown): value is GsbFieldWorkAudit {
  if (typeof value !== "object" || value === null) return false;
  const event = value as Partial<GsbFieldWorkAudit>;
  return typeof event.id === "string"
    && typeof event.record_id === "string"
    && typeof event.cycle_id === "string"
    && (event.cycle_kind === "Monthly Cleaning" || event.cycle_kind === "Quarterly AMC")
    && typeof event.worker_id === "string"
    && typeof event.worker_name === "string"
    && (event.action === "submitted" || event.action === "updated")
    && typeof event.latitude === "string"
    && typeof event.longitude === "string"
    && typeof event.occurred_at === "string"
    && (event.evidence_urls === undefined || (Array.isArray(event.evidence_urls)
      && event.evidence_urls.every((url) => typeof url === "string")));
}

function ensureDataFile(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

  let legacyRecords: unknown[] = [];
  const fileExists = fs.existsSync(DATA_FILE);
  if (fileExists) {
    const existing: unknown = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
    if (!Array.isArray(existing)) throw new Error("GSB AMC data file must contain a JSON array.");
    if (existing.length > 0) return;
  }
  if (fs.existsSync(LEGACY_DATA_FILE)) {
    const contents: unknown = JSON.parse(fs.readFileSync(LEGACY_DATA_FILE, "utf-8"));
    if (!Array.isArray(contents)) throw new Error("Legacy AMC data file must contain a JSON array.");
    legacyRecords = contents;
  }

  const migratedRecords = legacyRecords.filter(isGsbRecord);
  if (migratedRecords.length > 0) {
    writeJsonFile(DATA_FILE, migratedRecords);
    writeJsonFile(LEGACY_DATA_FILE, legacyRecords.filter((record) => !isGsbRecord(record)));
  } else if (!fileExists) {
    writeJsonFile(DATA_FILE, []);
  }
}

function readRecords(): GsbMaintenanceRecord[] {
  ensureDataFile();
  const contents: unknown = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  if (!Array.isArray(contents) || !contents.every(isGsbRecord)) {
    throw new Error("GSB AMC data file contains invalid records.");
  }
  return contents;
}

function administratorRequired(request: Request): Response | null {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active PIN to access GSB maintenance." }, { status: 401 });
  if (session.role !== "admin") return NextResponse.json({ error: "Administrator access is required for this GSB operation." }, { status: 403 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "GSB changes must come from this application." }, { status: 403 });
  return null;
}

function workerCycleView(cycle: GsbBillingEntry) {
  return {
    id: cycle.id,
    kind: cycle.kind,
    due_date: cycle.due_date,
    field_status: cycle.field_status,
    field_worker_name: cycle.field_worker_name,
    field_completed_at: cycle.field_completed_at,
    field_latitude: cycle.field_latitude,
    field_longitude: cycle.field_longitude,
    field_accuracy_meters: cycle.field_accuracy_meters,
    field_before_photo: cycle.field_before_photo,
    field_action_photo: cycle.field_action_photo,
    field_after_photo: cycle.field_after_photo,
    field_signed_certificate: cycle.field_signed_certificate,
    field_repair_checks: cycle.field_repair_checks,
  };
}

export async function GET(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active PIN to view GSB maintenance." }, { status: 401 });
  if (session.role !== "admin" && session.role !== "gsb_worker" && session.role !== "worker") {
    return NextResponse.json({ error: "GSB worker or administrator access is required." }, { status: 403 });
  }
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "gsb-amc");
    if (accessError) return accessError;
  }
  try {
    const records = readRecords();
    if (session.role === "gsb_worker" || session.role === "worker") {
      const visible = records.filter((record) => session.role === "gsb_worker"
        ? record.assigned_worker_ids?.includes(session.userId)
        : workerCanAccessRecord(session, "gsb-amc", undefined, branchKeyForRecord("gsb-amc", record))).map((record) => ({
        id: record.id,
        bank_name: record.bank_name,
        branch_name: record.branch_name,
        branch_code: record.branch_code,
        branch_address: record.branch_address,
        screen_location: record.screen_location,
        contact_no: record.contact_no,
        board_area_sq_ft: record.board_area_sq_ft,
        monthly_cleaning_cycles: record.monthly_cleaning_cycles.map(workerCycleView),
        quarterly_amc_cycles: record.quarterly_amc_cycles.map(workerCycleView),
      }));
      return NextResponse.json(visible, { headers: { "Cache-Control": "private, no-store" } });
    }
    const visible = records;
    return NextResponse.json(visible, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("GSB AMC GET error:", error);
    return NextResponse.json({ error: "GSB AMC records could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  const accessError = administratorRequired(request);
  if (accessError) return accessError;
  try {
    const body: unknown = await request.json();
    if (!isGsbRecord(body)) return NextResponse.json({ error: "A complete, valid GSB contract is required." }, { status: 400 });
    if (!validWorkerAssignments(body)) return NextResponse.json({ error: "Assign only existing GSB worker accounts to this branch." }, { status: 400 });
    const records = readRecords();
    if (records.some((record) => record.id === body.id)) {
      return NextResponse.json({ error: "A GSB contract with this ID already exists." }, { status: 409 });
    }
    records.unshift({ ...body, field_work_audit: [] });
    writeJsonFile(DATA_FILE, records);
    return NextResponse.json(records[0], { status: 201 });
  } catch (error) {
    console.error("GSB AMC POST error:", error);
    return NextResponse.json({ error: "GSB contract could not be created." }, { status: 500 });
  }
}

export async function PUT(request: Request): Promise<Response> {
  const accessError = administratorRequired(request);
  if (accessError) return accessError;
  try {
    const body: unknown = await request.json();
    if (!isGsbRecord(body)) return NextResponse.json({ error: "A complete, valid GSB contract is required." }, { status: 400 });
    if (!validWorkerAssignments(body)) return NextResponse.json({ error: "Assign only existing GSB worker accounts to this branch." }, { status: 400 });
    const records = readRecords();
    const index = records.findIndex((record) => record.id === body.id);
    if (index < 0) return NextResponse.json({ error: "GSB contract not found." }, { status: 404 });
    records[index] = { ...body, field_work_audit: records[index].field_work_audit ?? [] };
    writeJsonFile(DATA_FILE, records);
    return NextResponse.json(body);
  } catch (error) {
    console.error("GSB AMC PUT error:", error);
    return NextResponse.json({ error: "GSB contract could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const accessError = administratorRequired(request);
  if (accessError) return accessError;
  try {
    const id = new URL(request.url).searchParams.get("id")?.trim();
    if (!id) return NextResponse.json({ error: "A GSB contract ID is required." }, { status: 400 });
    const records = readRecords();
    const remaining = records.filter((record) => record.id !== id);
    if (remaining.length === records.length) return NextResponse.json({ error: "GSB contract not found." }, { status: 404 });
    writeJsonFile(DATA_FILE, remaining);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("GSB AMC DELETE error:", error);
    return NextResponse.json({ error: "GSB contract could not be deleted." }, { status: 500 });
  }
}
