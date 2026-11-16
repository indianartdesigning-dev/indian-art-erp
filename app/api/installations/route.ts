import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import {
  INSTALLATION_MEDIA_FIELDS,
  type InstallationConnectivity,
  type InstallationMedia,
  type InstallationMediaField,
  type InstallationOperationalStatus,
  type InstallationPixelPitch,
  type InstallationScreenType,
  type InstallationServiceAccess,
  type ScreenInstallationRecord,
} from "@/lib/types/installation";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerCanAccessRecord, workerCanCreateRecord, workerModuleAccessError } from "@/lib/worker-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATA_DIR = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "new-installations.json");
const MEDIA_DIR = path.join(DATA_DIR, "new-installations-media");
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const MAX_REQUEST_SIZE = 36 * 1024 * 1024;

const mediaTypes: Record<string, { extension: string; contentType: string }> = {
  "image/jpeg": { extension: ".jpg", contentType: "image/jpeg" },
  "image/png": { extension: ".png", contentType: "image/png" },
  "image/webp": { extension: ".webp", contentType: "image/webp" },
  "application/pdf": { extension: ".pdf", contentType: "application/pdf" },
};

class InvalidInstallationRequest extends Error {}

type InstallationInput = Partial<ScreenInstallationRecord> & Pick<ScreenInstallationRecord, "id">;
type ParsedPayload = { record: InstallationInput; files: Map<InstallationMediaField, File> };

function ensureStorage(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(MEDIA_DIR)) fs.mkdirSync(MEDIA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, "[]", "utf-8");
}

function readRecords(): ScreenInstallationRecord[] {
  ensureStorage();
  const data: unknown = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  if (!Array.isArray(data)) throw new Error("Installation data file must contain a JSON array.");
  return data as ScreenInstallationRecord[];
}

function writeRecords(records: ScreenInstallationRecord[]): void {
  ensureStorage();
  const temporaryFile = `${DATA_FILE}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporaryFile, JSON.stringify(records, null, 2), "utf-8");
    fs.renameSync(temporaryFile, DATA_FILE);
  } catch (error) {
    if (fs.existsSync(temporaryFile)) fs.unlinkSync(temporaryFile);
    throw error;
  }
}

async function parsePayload(request: Request): Promise<ParsedPayload> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_SIZE) {
    throw new InvalidInstallationRequest("The installation record including files must be 36 MB or smaller.");
  }
  if (!request.headers.get("content-type")?.includes("multipart/form-data")) {
    let record: unknown;
    try {
      record = await request.json();
    } catch {
      throw new InvalidInstallationRequest("Installation record JSON is malformed.");
    }
    if (typeof record !== "object" || record === null || !("id" in record) || typeof record.id !== "string") {
      throw new InvalidInstallationRequest("A valid installation record is required.");
    }
    return { record: record as InstallationInput, files: new Map() };
  }

  const formData = await request.formData();
  let record: unknown;
  try {
    record = JSON.parse(String(formData.get("record") ?? "{}"));
  } catch {
    throw new InvalidInstallationRequest("Installation record JSON is malformed.");
  }
  if (typeof record !== "object" || record === null || !("id" in record) || typeof record.id !== "string") {
    throw new InvalidInstallationRequest("A valid installation record is required.");
  }

  const files = new Map<InstallationMediaField, File>();
  for (const field of INSTALLATION_MEDIA_FIELDS) {
    const value = formData.get(field);
    if (value === null) continue;
    if (!(value instanceof File)) throw new InvalidInstallationRequest(`Invalid upload for ${field}.`);
    files.set(field, value);
  }
  if ([...files.values()].reduce((total, file) => total + file.size, 0) > MAX_REQUEST_SIZE - 1024 * 1024) {
    throw new InvalidInstallationRequest("Installation media uploads must total 35 MB or less.");
  }
  return { record: record as InstallationInput, files };
}

function isValidRecord(record: InstallationInput): record is ScreenInstallationRecord {
  const requiredText: Array<keyof ScreenInstallationRecord> = [
    "id",
    "screenUniqueId",
    "bankClientName",
    "branchName",
    "installationLocation",
    "contactPersonName",
    "contactPersonDesignation",
    "contactPersonMobile",
    "googleMapsLink",
    "dimensionsHeight",
    "dimensionsWidth",
    "smpsMakeModel",
    "loadMappingDetails",
    "mainAcMcbRating",
    "earthNeutralVoltage",
    "sendingCardCloudPlayerModel",
    "receivingCardsModel",
    "cloudTerminalIdIp",
    "connectivityDetails",
    "mountingHeight",
    "lockKeyLocation",
    "ledModuleBatchLotNumber",
    "onSiteSparesSummary",
  ];
  if (requiredText.some((key) => typeof record[key] !== "string")) return false;
  const requiredValues = [record.screenUniqueId, record.bankClientName, record.branchName, record.installationLocation, record.contactPersonName, record.contactPersonMobile];
  if (requiredValues.some((value) => typeof value !== "string" || !value.trim())) return false;
  const screenTypes: InstallationScreenType[] = ["Outdoor Waterproof", "Indoor", "Standee Kiosk"];
  const pixelPitches: InstallationPixelPitch[] = ["P2", "P2.5", "P3", "P4", "P5", "P10"];
  const serviceAccess: InstallationServiceAccess[] = ["Front Serviceable (Magnetic)", "Rear Serviceable"];
  const connectivity: InstallationConnectivity[] = ["4G SIM", "Wi-Fi"];
  if (!screenTypes.includes(record.screenType as InstallationScreenType)
    || !pixelPitches.includes(record.pixelPitch as InstallationPixelPitch)
    || !serviceAccess.includes(record.serviceAccessType as InstallationServiceAccess)
    || !connectivity.includes(record.connectivityType as InstallationConnectivity)) return false;
  if ([record.cabinetCount, record.totalModulesCount, record.totalSmpsCount, record.receivingCardsCount]
    .some((value) => typeof value !== "number" || !Number.isInteger(value) || value < 0)) return false;
  if (record.scheduledDate !== undefined && (typeof record.scheduledDate !== "string"
    || !/^\d{4}-\d{2}-\d{2}$/.test(record.scheduledDate)
    || Number.isNaN(Date.parse(`${record.scheduledDate}T00:00:00.000Z`))
    || new Date(`${record.scheduledDate}T00:00:00.000Z`).toISOString().slice(0, 10) !== record.scheduledDate)) return false;
  if (record.assignedEngineer !== undefined && (typeof record.assignedEngineer !== "string" || record.assignedEngineer.length > 160)) return false;
  const operationalStatuses: InstallationOperationalStatus[] = ["Planned", "Scheduled", "In Progress", "Commissioned", "Handed Over"];
  if (record.operationalStatus !== undefined && !operationalStatuses.includes(record.operationalStatus)) return false;
  return INSTALLATION_MEDIA_FIELDS.every((field) => record[field] == null
    || (typeof record[field] === "object"
      && typeof record[field]?.fileName === "string"
      && typeof record[field]?.url === "string"
      && typeof record[field]?.contentType === "string"
      && typeof record[field]?.uploadedAt === "string"));
}

function fileSignatureMatches(contentType: string, bytes: Buffer): boolean {
  if (contentType === "application/pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  if (contentType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === "image/webp") return bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  return false;
}

async function saveUploads(files: Map<InstallationMediaField, File>): Promise<Map<InstallationMediaField, InstallationMedia>> {
  ensureStorage();
  const uploaded = new Map<InstallationMediaField, InstallationMedia>();
  try {
    for (const [field, file] of files) {
      const type = mediaTypes[file.type];
      if (!type) throw new InvalidInstallationRequest("Use a JPG, PNG, WebP or PDF file for installation media.");
      if (file.size <= 0 || file.size > MAX_FILE_SIZE) throw new InvalidInstallationRequest("Each installation media file must be 8 MB or smaller.");
      const bytes = Buffer.from(await file.arrayBuffer());
      if (!fileSignatureMatches(type.contentType, bytes)) throw new InvalidInstallationRequest(`The selected file for ${field} does not match its file type.`);
      const storageName = `${randomUUID()}${type.extension}`;
      fs.writeFileSync(path.join(MEDIA_DIR, storageName), bytes, { flag: "wx" });
      uploaded.set(field, {
        fileName: path.basename(file.name) || `installation-media${type.extension}`,
        url: `/api/installations/media/${storageName}`,
        contentType: type.contentType,
        uploadedAt: new Date().toISOString(),
      });
    }
    return uploaded;
  } catch (error) {
    for (const media of uploaded.values()) {
      try { removeMedia(media); } catch (cleanupError) { console.error("Failed to clean up an incomplete installation media upload:", cleanupError); }
    }
    throw error;
  }
}

function storageName(media?: InstallationMedia): string | null {
  if (!media) return null;
  const name = path.basename(media.url);
  return /^[\da-f-]{36}\.(jpg|png|webp|pdf)$/i.test(name) ? name : null;
}

function removeMedia(media?: InstallationMedia): void {
  const name = storageName(media);
  if (!name) return;
  const filePath = path.join(MEDIA_DIR, name);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
}

function removeOrphanedMedia(previous: ScreenInstallationRecord, next: ScreenInstallationRecord): void {
  for (const field of INSTALLATION_MEDIA_FIELDS) {
    const oldName = storageName(previous[field]);
    const newName = storageName(next[field]);
    if (oldName && oldName !== newName) removeMedia(previous[field]);
  }
}

export async function GET(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active PIN to view installation records." }, { status: 401 });
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "installations");
    if (accessError) return accessError;
  }
  try {
    const records = readRecords();
    return NextResponse.json(session.role === "worker"
      ? records.filter((record) => workerCanAccessRecord(session, "installations", record.createdBy?.id, branchKeyForRecord("installations", record)))
      : records);
  } catch (error) {
    console.error("Installations GET error:", error);
    return NextResponse.json({ error: "Installation records could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active account to create installations." }, { status: 401 });
  if (session.role !== "admin" && session.role !== "worker") return NextResponse.json({ error: "Administrator or authorized worker access is required to create installations." }, { status: 403 });
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "installations");
    if (accessError) return accessError;
  }
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Installation changes must come from this application." }, { status: 403 });
  let uploaded = new Map<InstallationMediaField, InstallationMedia>();
  try {
    const payload = await parsePayload(request);
    if (session.role === "worker" && !workerCanCreateRecord(session, "installations", branchKeyForRecord("installations", payload.record))) {
      return NextResponse.json({ error: "Your worker account is not assigned to this branch." }, { status: 403 });
    }
    uploaded = await saveUploads(payload.files);
    const record = { ...payload.record, ...Object.fromEntries(uploaded) } as InstallationInput;
    if (session.role === "worker") record.createdBy = { id: session.userId, name: session.name };
    const now = new Date().toISOString();
    record.createdAt = now;
    record.updatedAt = now;
    if (!isValidRecord(record)) {
      for (const media of uploaded.values()) removeMedia(media);
      return NextResponse.json({ error: "A complete, valid installation record is required." }, { status: 400 });
    }
    const records = readRecords();
    if (records.some((item) => item.id === record.id || item.screenUniqueId.toLowerCase() === record.screenUniqueId.trim().toLowerCase())) {
      for (const media of uploaded.values()) removeMedia(media);
      return NextResponse.json({ error: "An installation with this record ID or Screen Unique ID already exists." }, { status: 409 });
    }
    records.unshift(record);
    writeRecords(records);
    return NextResponse.json(record, { status: 201 });
  } catch (error) {
    for (const media of uploaded.values()) {
      try { removeMedia(media); } catch (cleanupError) { console.error("Failed to clean up installation media after create failure:", cleanupError); }
    }
    console.error("Installations POST error:", error);
    return NextResponse.json({ error: error instanceof InvalidInstallationRequest ? error.message : "Installation could not be created." }, { status: error instanceof InvalidInstallationRequest ? 400 : 500 });
  }
}

async function updateRecord(request: Request, partial: boolean): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active account to edit installations." }, { status: 401 });
  if (session.role !== "admin" && session.role !== "worker") return NextResponse.json({ error: "Administrator or authorized worker access is required to edit installations." }, { status: 403 });
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "installations");
    if (accessError) return accessError;
  }
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Installation changes must come from this application." }, { status: 403 });
  let uploaded = new Map<InstallationMediaField, InstallationMedia>();
  try {
    const payload = await parsePayload(request);
    const records = readRecords();
    const index = records.findIndex((record) => record.id === payload.record.id);
    if (index < 0) return NextResponse.json({ error: "Installation record not found." }, { status: 404 });
    if (session.role === "worker" && !workerCanAccessRecord(
      session,
      "installations",
      records[index].createdBy?.id,
      branchKeyForRecord("installations", records[index]),
    )) return NextResponse.json({ error: "This installation is outside your assigned data scope." }, { status: 403 });
    uploaded = await saveUploads(payload.files);
    const merged = {
      ...(partial ? records[index] : payload.record),
      ...payload.record,
      ...Object.fromEntries(uploaded),
      id: records[index].id,
      createdAt: records[index].createdAt,
      updatedAt: new Date().toISOString(),
      ...(session.role === "worker" ? {
        createdBy: records[index].createdBy ?? { id: session.userId, name: session.name },
        ...(session.workerScopes?.installations?.mode === "assigned" ? {
          bankClientName: records[index].bankClientName,
          branchName: records[index].branchName,
        } : {}),
      } : {}),
    } as ScreenInstallationRecord;
    if (!isValidRecord(merged)) {
      for (const media of uploaded.values()) removeMedia(media);
      return NextResponse.json({ error: "A complete, valid installation record is required." }, { status: 400 });
    }
    if (records.some((item, recordIndex) => recordIndex !== index
      && item.screenUniqueId.toLowerCase() === merged.screenUniqueId.trim().toLowerCase())) {
      for (const media of uploaded.values()) removeMedia(media);
      return NextResponse.json({ error: "Another installation already uses this Screen Unique ID." }, { status: 409 });
    }
    const previous = records[index];
    records[index] = merged;
    writeRecords(records);
    try {
      removeOrphanedMedia(previous, merged);
    } catch (cleanupError) {
      console.error("Installation update succeeded, but replaced media could not be cleaned up:", cleanupError);
    }
    return NextResponse.json(merged);
  } catch (error) {
    for (const media of uploaded.values()) {
      try { removeMedia(media); } catch (cleanupError) { console.error("Failed to clean up installation media after update failure:", cleanupError); }
    }
    console.error(`Installations ${partial ? "PATCH" : "PUT"} error:`, error);
    return NextResponse.json({ error: error instanceof InvalidInstallationRequest ? error.message : "Installation could not be updated." }, { status: error instanceof InvalidInstallationRequest ? 400 : 500 });
  }
}

export async function PUT(request: Request): Promise<Response> {
  return updateRecord(request, false);
}

export async function PATCH(request: Request): Promise<Response> {
  return updateRecord(request, true);
}

export async function DELETE(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active account to delete installations." }, { status: 401 });
  if (session.role !== "admin" && session.role !== "worker") return NextResponse.json({ error: "Administrator or authorized worker access is required to delete installations." }, { status: 403 });
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "installations");
    if (accessError) return accessError;
  }
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Installation changes must come from this application." }, { status: 403 });
  try {
    const id = new URL(request.url).searchParams.get("id")?.trim();
    if (!id) return NextResponse.json({ error: "An installation record ID is required." }, { status: 400 });
    const records = readRecords();
    const deleted = records.find((record) => record.id === id);
    if (!deleted) return NextResponse.json({ error: "Installation record not found." }, { status: 404 });
    if (session.role === "worker" && !workerCanAccessRecord(session, "installations", deleted.createdBy?.id, branchKeyForRecord("installations", deleted))) {
      return NextResponse.json({ error: "This installation is outside your assigned data scope." }, { status: 403 });
    }
    writeRecords(records.filter((record) => record.id !== id));
    for (const field of INSTALLATION_MEDIA_FIELDS) removeMedia(deleted[field]);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Installations DELETE error:", error);
    return NextResponse.json({ error: "Installation could not be deleted." }, { status: 500 });
  }
}
