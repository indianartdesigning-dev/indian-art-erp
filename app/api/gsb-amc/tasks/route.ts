import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerCanAccessRecord, workerModuleAccessError } from "@/lib/worker-access";
import type { GsbBillingEntry, GsbBillingKind, GsbFieldWorkAudit, GsbMaintenanceRecord, GsbMediaFile } from "@/lib/types/amc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATA_DIR = process.env.TRUST_CORE_DATA_DIR ? path.resolve(process.env.TRUST_CORE_DATA_DIR) : path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "gsb-amc-records.json");
const MEDIA_DIR = path.join(DATA_DIR, "gsb-amc-media");
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const MAX_REQUEST_SIZE = 40 * 1024 * 1024;
const MEDIA_TYPES = {
  "image/jpeg": { extension: ".jpg", contentType: "image/jpeg" },
  "image/png": { extension: ".png", contentType: "image/png" },
  "image/webp": { extension: ".webp", contentType: "image/webp" },
  "application/pdf": { extension: ".pdf", contentType: "application/pdf" },
} as const;
const REPAIR_CHECKS = ["Facia change", "LED module change", "Wiring check"] as const;
const EXPECTED_FILES = ["before", "after", "action", "certificate"] as const;

class InvalidFieldWorkRequest extends Error {}

type FieldWorkPayload = {
  recordId: string;
  cycleId: string;
  kind: GsbBillingKind;
  latitude: string;
  longitude: string;
  accuracyMeters: number;
  repairChecks: string[];
  files: Partial<Record<(typeof EXPECTED_FILES)[number], File>>;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function coordinates(value: unknown, minimum: number, maximum: number): value is string {
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))
    && Number(value) >= minimum && Number(value) <= maximum;
}

function readRecords(): GsbMaintenanceRecord[] {
  if (!fs.existsSync(DATA_FILE)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  if (!Array.isArray(parsed)) throw new Error("GSB AMC data file must contain a JSON array.");
  return parsed as GsbMaintenanceRecord[];
}

function writeRecords(records: GsbMaintenanceRecord[]): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tempFile = `${DATA_FILE}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tempFile, JSON.stringify(records, null, 2), "utf-8");
    fs.renameSync(tempFile, DATA_FILE);
  } catch (error) {
    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    throw error;
  }
}

function fileSignatureMatches(contentType: string, bytes: Buffer): boolean {
  if (contentType === "application/pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  if (contentType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === "image/webp") return bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  return false;
}

async function parsePayload(request: Request, kind: GsbBillingKind): Promise<FieldWorkPayload> {
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_REQUEST_SIZE) throw new InvalidFieldWorkRequest("Field submission including evidence must be 40 MB or smaller.");
  if (!request.headers.get("content-type")?.includes("multipart/form-data")) throw new InvalidFieldWorkRequest("Submit task evidence as multipart form data.");
  const formData = await request.formData();
  const metadataValue = formData.get("task");
  if (typeof metadataValue !== "string") throw new InvalidFieldWorkRequest("Field task details are missing.");
  let metadata: unknown;
  try {
    metadata = JSON.parse(metadataValue);
  } catch {
    throw new InvalidFieldWorkRequest("Field task details are malformed.");
  }
  if (!isObject(metadata)
    || typeof metadata.recordId !== "string" || !metadata.recordId.trim()
    || typeof metadata.cycleId !== "string" || !metadata.cycleId.trim()
    || !coordinates(metadata.latitude, -90, 90)
    || !coordinates(metadata.longitude, -180, 180)
    || typeof metadata.accuracyMeters !== "number" || !Number.isFinite(metadata.accuracyMeters)
    || metadata.accuracyMeters < 0 || metadata.accuracyMeters > 100_000
    || !Array.isArray(metadata.repairChecks)
    || !metadata.repairChecks.every((item) => typeof item === "string" && (REPAIR_CHECKS as readonly string[]).includes(item))) {
    throw new InvalidFieldWorkRequest("Enter a valid branch task, GPS location, and repair checklist.");
  }
  const files: FieldWorkPayload["files"] = {};
  let totalSize = 0;
  for (const key of EXPECTED_FILES) {
    const value = formData.get(key);
    if (value === null) continue;
    if (!(value instanceof File)) throw new InvalidFieldWorkRequest(`Invalid ${key} evidence file.`);
    if (value.size <= 0 || value.size > MAX_FILE_SIZE) throw new InvalidFieldWorkRequest("Each photo or certificate must be 8 MB or smaller.");
    files[key] = value;
    totalSize += value.size;
  }
  const actualKeys = formData.getAll("before").length + formData.getAll("after").length
    + formData.getAll("action").length + formData.getAll("certificate").length;
  if (actualKeys !== Object.keys(files).length || totalSize > MAX_REQUEST_SIZE - 1024 * 1024) {
    throw new InvalidFieldWorkRequest("Task evidence contains duplicate or oversized files.");
  }
  const submittedKind = metadata.kind;
  if (submittedKind !== kind) throw new InvalidFieldWorkRequest("Task type did not match the submission.");
  if (kind === "Quarterly AMC" && metadata.repairChecks.length === 0) {
    throw new InvalidFieldWorkRequest("Select at least one quarterly maintenance activity.");
  }
  return {
    recordId: metadata.recordId,
    cycleId: metadata.cycleId,
    kind,
    latitude: metadata.latitude,
    longitude: metadata.longitude,
    accuracyMeters: metadata.accuracyMeters,
    repairChecks: metadata.repairChecks as string[],
    files,
  };
}

async function saveUploads(files: FieldWorkPayload["files"]): Promise<Partial<Record<(typeof EXPECTED_FILES)[number], GsbMediaFile>>> {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const saved: Partial<Record<(typeof EXPECTED_FILES)[number], GsbMediaFile>> = {};
  try {
    for (const key of EXPECTED_FILES) {
      const file = files[key];
      if (!file) continue;
      const type = MEDIA_TYPES[file.type as keyof typeof MEDIA_TYPES];
      if (!type) throw new InvalidFieldWorkRequest("Use JPG, PNG, or WebP field photos and PDF or image certificates.");
      if (key !== "certificate" && !type.contentType.startsWith("image/")) {
        throw new InvalidFieldWorkRequest("Before, action, and after evidence must be photos.");
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      if (!fileSignatureMatches(type.contentType, bytes)) throw new InvalidFieldWorkRequest(`The selected ${key} evidence does not match its file type.`);
      const storageName = `${randomUUID()}${type.extension}`;
      fs.writeFileSync(path.join(MEDIA_DIR, storageName), bytes, { flag: "wx" });
      saved[key] = {
        file_name: path.basename(file.name) || `gsb-${key}${type.extension}`,
        content_type: type.contentType,
        uploaded_at: new Date().toISOString(),
        url: `/api/gsb-amc/media/${storageName}`,
      };
    }
    return saved;
  } catch (error) {
    for (const media of Object.values(saved)) {
      if (!media) continue;
      const name = path.basename(media.url);
      if (fs.existsSync(path.join(MEDIA_DIR, name))) fs.unlinkSync(path.join(MEDIA_DIR, name));
    }
    throw error;
  }
}

function cycleKey(kind: GsbBillingKind): "monthly_cleaning_cycles" | "quarterly_amc_cycles" {
  return kind === "Monthly Cleaning" ? "monthly_cleaning_cycles" : "quarterly_amc_cycles";
}

export async function POST(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to submit GSB field work." }, { status: 401 });
  if (session.role !== "admin" && session.role !== "gsb_worker" && session.role !== "worker") {
    return NextResponse.json({ error: "GSB worker access is required to submit field work." }, { status: 403 });
  }
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "gsb-amc");
    if (accessError) return accessError;
  }
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Field work must be submitted from this application." }, { status: 403 });

  let saved: Partial<Record<(typeof EXPECTED_FILES)[number], GsbMediaFile>> = {};
  try {
    const kind = new URL(request.url).searchParams.get("kind");
    if (kind !== "Monthly Cleaning" && kind !== "Quarterly AMC") throw new InvalidFieldWorkRequest("Choose a monthly cleaning or quarterly maintenance task.");
    const payload = await parsePayload(request, kind);
    const records = readRecords();
    const recordIndex = records.findIndex((record) => record.id === payload.recordId);
    if (recordIndex < 0) return NextResponse.json({ error: "Assigned branch was not found." }, { status: 404 });
    const branch = records[recordIndex];
    if (session.role === "gsb_worker" && !branch.assigned_worker_ids?.includes(session.userId)) {
      return NextResponse.json({ error: "This branch is not assigned to your worker account." }, { status: 403 });
    }
    if (session.role === "worker" && !workerCanAccessRecord(session, "gsb-amc", undefined, branchKeyForRecord("gsb-amc", branch))) {
      return NextResponse.json({ error: "This GSB branch is outside your assigned data scope." }, { status: 403 });
    }
    const key = cycleKey(kind);
    const cycleIndex = branch[key].findIndex((cycle) => cycle.id === payload.cycleId);
    if (cycleIndex < 0) return NextResponse.json({ error: "Scheduled maintenance task was not found." }, { status: 404 });

    saved = await saveUploads(payload.files);
    const cycle = branch[key][cycleIndex];
    const needs: Array<keyof FieldWorkPayload["files"]> = kind === "Monthly Cleaning"
      ? ["before", "after", "action", "certificate"]
      : ["action", "certificate"];
    const previousFiles: Partial<Record<(typeof EXPECTED_FILES)[number], GsbMediaFile | undefined>> = {
      before: cycle.field_before_photo,
      after: cycle.field_after_photo,
      action: cycle.field_action_photo,
      certificate: cycle.field_signed_certificate,
    };
    if (needs.some((field) => !saved[field] && !previousFiles[field])) {
      for (const media of Object.values(saved)) {
        if (!media) continue;
        const name = path.basename(media.url);
        if (fs.existsSync(path.join(MEDIA_DIR, name))) fs.unlinkSync(path.join(MEDIA_DIR, name));
      }
      saved = {};
      return NextResponse.json({ error: kind === "Monthly Cleaning"
        ? "Monthly cleaning requires before, action, after, and signed certificate uploads."
        : "Quarterly maintenance requires an action photo and signed certificate upload." }, { status: 400 });
    }

    const now = new Date().toISOString();
    const updatedCycle: GsbBillingEntry = {
      ...cycle,
      field_status: "Completed",
      field_worker_id: session.userId,
      field_worker_name: session.name,
      field_completed_at: now,
      field_latitude: payload.latitude,
      field_longitude: payload.longitude,
      field_accuracy_meters: payload.accuracyMeters,
      field_before_photo: saved.before ?? cycle.field_before_photo,
      field_after_photo: saved.after ?? cycle.field_after_photo,
      field_action_photo: saved.action ?? cycle.field_action_photo,
      field_signed_certificate: saved.certificate ?? cycle.field_signed_certificate,
      ...(kind === "Quarterly AMC" ? { field_repair_checks: payload.repairChecks } : {}),
    };
    const auditEvent: GsbFieldWorkAudit = {
      id: randomUUID(),
      record_id: branch.id,
      cycle_id: cycle.id,
      cycle_kind: kind,
      worker_id: session.userId,
      worker_name: session.name,
      action: cycle.field_status === "Completed" ? "updated" : "submitted",
      latitude: payload.latitude,
      longitude: payload.longitude,
      accuracy_meters: payload.accuracyMeters,
      occurred_at: now,
      evidence_urls: [
        updatedCycle.field_before_photo?.url,
        updatedCycle.field_action_photo?.url,
        updatedCycle.field_after_photo?.url,
        updatedCycle.field_signed_certificate?.url,
      ].filter((url): url is string => Boolean(url)),
    };
    const updatedBranch: GsbMaintenanceRecord = {
      ...branch,
      [key]: branch[key].map((entry, index) => index === cycleIndex ? updatedCycle : entry),
      field_work_audit: [...(branch.field_work_audit ?? []), auditEvent],
    };
    records[recordIndex] = updatedBranch;
    writeRecords(records);
    return NextResponse.json({
      success: true,
      field_status: updatedCycle.field_status,
      field_completed_at: updatedCycle.field_completed_at,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    for (const media of Object.values(saved)) {
      if (!media) continue;
      const name = path.basename(media.url);
      if (fs.existsSync(path.join(MEDIA_DIR, name))) {
        try {
          fs.unlinkSync(path.join(MEDIA_DIR, name));
        } catch (cleanupError) {
          console.error("Failed to remove a GSB work file after save failure:", cleanupError);
        }
      }
    }
    if (error instanceof InvalidFieldWorkRequest) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("GSB field work POST error:", error);
    return NextResponse.json({ error: "GSB field work could not be saved." }, { status: 500 });
  }
}
