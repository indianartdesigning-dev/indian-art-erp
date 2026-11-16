import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import type { AmcRecord, AmcYearEntry, ScreenAmcRecord } from "@/lib/types/amc";

export const dynamic = "force-dynamic";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "amc-records.json");
const YEAR_STATUSES = ["Upcoming", "Due / Pending", "Billed", "Paid"];

function yearEntry(dueDate: string, status: AmcYearEntry["status"] = "Upcoming", invoiceNo = "", base = 0): AmcYearEntry {
  return {
    due_date: dueDate,
    status,
    manual_invoice_no: invoiceNo,
    billed_date: "",
    billed_amount_base: base,
    billed_amount_with_gst: Math.round(base * 1.18 * 100) / 100,
  };
}

function sampleRecord(
  id: string,
  branchName: string,
  contact: string,
  sanctionDate: string,
  sectionNo: string,
  billNo: string,
  screenAmount: number,
  invoiceAmount: number,
  warrantyStart: string,
  tenure: string,
  year2Status: AmcYearEntry["status"],
  year2Invoice: string,
  year2Due: string,
  year2Base: number,
  year3Due: string,
  year3Status: AmcYearEntry["status"] = "Upcoming",
): ScreenAmcRecord {
  const base = screenAmount * 0.1;
  return {
    id,
    bank_name: "Central Bank of India",
    branch_name: branchName,
    screen_location: "Branch",
    contact_no: contact,
    email: "",
    second_contact_no: "",
    sanction_date: sanctionDate,
    sanction_gem_no: "",
    bank_section_no: sectionNo,
    original_bill_no: billNo,
    screen_amount_without_gst: screenAmount,
    original_invoice_amount: invoiceAmount,
    warranty_start_date: warrantyStart,
    amc_tenure: tenure,
    amc_base_10_percent: base,
    amc_total_with_gst: Math.round(base * 1.18 * 100) / 100,
    year_2: yearEntry(year2Due, year2Status, year2Invoice, year2Base),
    year_3: yearEntry(year3Due, year3Status),
    year_4: yearEntry(branchName === "ASHOKA GARDEN" ? "2028-10-05" : branchName === "ARERA COLONY" ? "2027-05-06" : "2028-09-26"),
    year_5: yearEntry(branchName === "ASHOKA GARDEN" ? "2029-10-05" : branchName === "ARERA COLONY" ? "2028-05-06" : "2029-09-26"),
    pixel_pitch_size: "",
    access_type: "Front Magnetic",
    controller_model_sn: "",
    receiving_card_model_sn: "",
    smps_power_supply_details: "",
    led_module_batch_no: "",
    on_site_spares_available: "",
    replacement_logs: [],
  };
}

const sampleRecords: ScreenAmcRecord[] = [
  sampleRecord("AMC-2026-001", "ASHOKA GARDEN", "7000048612", "2024-10-05", "RO:BPLC:OPS:2594:2023", "253", 675000, 983180, "2025-10-05", "4 year AMC", "Billed", "1", "2026-10-05", 67500, "2027-10-05"),
  sampleRecord("AMC-2026-002", "GHARIGHAT", "7208492202", "2024-09-26", "ROJAB/84172/2024", "245", 450000, 626150, "2025-09-26", "5 year AMC", "Billed", "2", "2026-09-26", 45000, "2027-09-26"),
  sampleRecord("AMC-2026-003", "WRIGHT TOWN", "7208492202", "2024-09-26", "ROJAB/84172/2024", "246", 450000, 626150, "2025-09-26", "5 year AMC", "Billed", "3", "2026-09-26", 45000, "2027-09-26"),
  sampleRecord("AMC-2026-004", "SIDHI", "8226012521", "2024-11-16", "ROREWA/OPRN/3212", "316", 487500, 779144, "2025-11-16", "5 year AMC", "Billed", "4", "2026-11-16", 48750, "2027-11-16"),
  sampleRecord("AMC-2026-005", "ARERA COLONY", "", "2023-05-06", "RO:BPLC:OPS:1620:2023", "", 558750, 0, "2024-05-06", "5 year AMC", "Billed", "416 amc bill 1st year", "2025-05-06", 55875, "2026-05-06", "Due / Pending"),
];

function ensureDataFile(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify(sampleRecords, null, 2), "utf-8");
}

function readRecords(): AmcRecord[] {
  ensureDataFile();
  const contents = fs.readFileSync(DATA_FILE, "utf-8");
  const data: unknown = JSON.parse(contents);
  if (!Array.isArray(data)) throw new Error("AMC data file must contain a JSON array.");
  return data as AmcRecord[];
}

function writeRecords(records: AmcRecord[]): void {
  ensureDataFile();
  const temporaryFile = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(records, null, 2), "utf-8");
  fs.renameSync(temporaryFile, DATA_FILE);
}

function isScreenRecord(value: unknown): value is ScreenAmcRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<ScreenAmcRecord>;
  return (record.record_type === undefined || record.record_type === "screen")
    && typeof record.id === "string"
    && record.id.trim().length > 0
    && typeof record.bank_name === "string"
    && typeof record.branch_name === "string"
    && Number.isFinite(record.screen_amount_without_gst)
    && Number.isFinite(record.original_invoice_amount)
    && Number.isFinite(record.amc_base_10_percent)
    && Number.isFinite(record.amc_total_with_gst)
    && ["year_2", "year_3", "year_4", "year_5"].every((key) => {
      const year = record[key as keyof ScreenAmcRecord] as AmcYearEntry | undefined;
      return typeof year === "object"
        && year !== undefined
        && typeof year.due_date === "string"
        && YEAR_STATUSES.includes(year.status)
        && typeof year.manual_invoice_no === "string"
        && typeof year.billed_date === "string"
        && Number.isFinite(year.billed_amount_base)
        && Number.isFinite(year.billed_amount_with_gst);
    })
    && Array.isArray(record.replacement_logs);
}

export async function GET(): Promise<Response> {
  try {
    return NextResponse.json(readRecords().filter((record) => isScreenRecord(record)));
  } catch (error) {
    console.error("AMC GET error:", error);
    return NextResponse.json({ error: "AMC records could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const body: unknown = await request.json();
    if (!isScreenRecord(body)) return NextResponse.json({ error: "A complete, valid screen AMC record is required." }, { status: 400 });
    const records = readRecords();
    if (records.some((record) => record.id === body.id)) {
      return NextResponse.json({ error: "A record with this ID already exists." }, { status: 409 });
    }
    records.unshift(body);
    writeRecords(records);
    return NextResponse.json(body, { status: 201 });
  } catch (error) {
    console.error("AMC POST error:", error);
    return NextResponse.json({ error: "AMC record could not be created." }, { status: 500 });
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const body: unknown = await request.json();
    if (!isScreenRecord(body)) return NextResponse.json({ error: "A complete, valid screen AMC record is required." }, { status: 400 });
    const records = readRecords();
    const index = records.findIndex((record) => record.id === body.id);
    if (index < 0 || !isScreenRecord(records[index])) return NextResponse.json({ error: "Screen AMC record not found." }, { status: 404 });
    records[index] = body;
    writeRecords(records);
    return NextResponse.json(body);
  } catch (error) {
    console.error("AMC PUT error:", error);
    return NextResponse.json({ error: "AMC record could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const id = new URL(request.url).searchParams.get("id")?.trim();
    if (!id) return NextResponse.json({ error: "A record ID is required." }, { status: 400 });
    const records = readRecords();
    const target = records.find((record) => record.id === id);
    if (target && !isScreenRecord(target)) return NextResponse.json({ error: "Screen AMC record not found." }, { status: 404 });
    const filteredRecords = records.filter((record) => record.id !== id);
    if (filteredRecords.length === records.length) return NextResponse.json({ error: "AMC record not found." }, { status: 404 });
    writeRecords(filteredRecords);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("AMC DELETE error:", error);
    return NextResponse.json({ error: "AMC record could not be deleted." }, { status: 500 });
  }
}
