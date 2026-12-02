import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerCanAccessRecord, workerCanCreateRecord, workerModuleAccessError } from "@/lib/worker-access";
import { appendSignedCertificate, createArchivedSiteSurveyPdf } from "@/lib/site-survey-archive-pdf";
import { hasAadhaarNumberFormat } from "@/lib/aadhaar";
import {
  BRANDING_MATERIALS,
  FLOOR_LEVELS,
  INFRASTRUCTURE_CHECKS,
  MOUNTING_TYPES,
  REPAIR_CATEGORIES,
  SCREEN_PLACEMENTS,
  SCREEN_TYPES,
  SURVEY_SIZES,
  formatGsbAvailableSize,
  type SiteSurveyPhoto,
  type SiteSurveyRecord,
  type SurveyItem,
  type SurveyorAadhaarCardPhoto,
  type SurveyorSelfiePhoto,
} from "@/lib/types/site-survey";

const DATA_DIR = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "site-surveys.json");
const MEDIA_DIR = path.join(DATA_DIR, "site-survey-media");
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const MAX_REQUEST_SIZE = 40 * 1024 * 1024;
const MAX_SELFIE_SIZE = 8 * 1024 * 1024;
const MAX_AADHAAR_CARD_SIZE = 8 * 1024 * 1024;
const SURVEY_ID_PATTERN = /^(?:SUR-\d{4}-\d{4,}|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i;
const MEDIA_TYPES = {
  "image/jpeg": { extension: ".jpg", contentType: "image/jpeg" },
  "image/png": { extension: ".png", contentType: "image/png" },
  "image/webp": { extension: ".webp", contentType: "image/webp" },
} as const;

class InvalidSurveyRequest extends Error {}

type Upload = { photo: SiteSurveyPhoto; file: File };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function ensureStorage(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, "[]", "utf-8");
}

type StoredSurveyor = SiteSurveyRecord["surveyor"] & { aadhaarNumberEncrypted?: string };
type StoredSiteSurveyRecord = Omit<SiteSurveyRecord, "surveyor"> & { surveyor: StoredSurveyor };

function aadhaarEncryptionKey(): Buffer | null {
  const configured = process.env.SITE_SURVEY_AADHAAR_KEY ?? "";
  return /^[\da-f]{64}$/i.test(configured) ? Buffer.from(configured, "hex") : null;
}

function encryptAadhaarNumber(value: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1:${iv.toString("hex")}:${cipher.getAuthTag().toString("hex")}:${ciphertext.toString("hex")}`;
}

function decryptAadhaarNumber(value: string, key: Buffer): string {
  const match = /^v1:([\da-f]{24}):([\da-f]{32}):([\da-f]+)$/i.exec(value);
  if (!match) throw new Error("Stored surveyor Aadhaar ciphertext is malformed.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(match[1], "hex"));
  decipher.setAuthTag(Buffer.from(match[2], "hex"));
  return Buffer.concat([decipher.update(Buffer.from(match[3], "hex")), decipher.final()]).toString("utf8");
}

function recordsForStorage(records: SiteSurveyRecord[]): Array<Record<string, unknown>> {
  const key = aadhaarEncryptionKey();
  return records.map((record) => {
    const surveyor: StoredSurveyor = { ...record.surveyor };
    const aadhaarNumber = typeof surveyor.aadhaarNumber === "string" ? surveyor.aadhaarNumber : "";
    const encryptedAadhaarNumber = surveyor.aadhaarNumberEncrypted;
    delete surveyor.aadhaarNumber;
    delete surveyor.aadhaarNumberEncrypted;
    if (aadhaarNumber) {
      if (key) surveyor.aadhaarNumberEncrypted = encryptAadhaarNumber(aadhaarNumber, key);
      else surveyor.aadhaarNumber = aadhaarNumber;
    } else if (encryptedAadhaarNumber && !key) {
      surveyor.aadhaarNumberEncrypted = encryptedAadhaarNumber;
    }
    return { ...record, surveyor };
  });
}

function readRecords(): StoredSiteSurveyRecord[] {
  ensureStorage();
  const parsed: unknown = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  if (!Array.isArray(parsed)) throw new Error("Site survey store must contain a JSON array.");
  const key = aadhaarEncryptionKey();
  let containsPlaintextAadhaar = false;
  const records = parsed.map((entry) => {
    if (!isObject(entry) || !isObject(entry.surveyor)) return entry as SiteSurveyRecord;
    const surveyor: StoredSurveyor = { ...entry.surveyor } as StoredSurveyor;
    const aadhaarNumberEncrypted = surveyor.aadhaarNumberEncrypted;
    let aadhaarNumber = typeof surveyor.aadhaarNumber === "string" ? surveyor.aadhaarNumber : undefined;
    if (!aadhaarNumber && typeof aadhaarNumberEncrypted === "string" && key) {
      aadhaarNumber = decryptAadhaarNumber(aadhaarNumberEncrypted, key);
    }
    if (aadhaarNumber) {
      delete surveyor.aadhaarNumberEncrypted;
    }
    if (typeof surveyor.aadhaarNumber === "string" && surveyor.aadhaarNumber) {
      containsPlaintextAadhaar = true;
    }
    return {
      ...entry,
      surveyor: { ...surveyor, ...(aadhaarNumber ? { aadhaarNumber } : {}) },
    } as StoredSiteSurveyRecord;
  });
  if (containsPlaintextAadhaar) writeRecords(records);
  return records;
}

function writeRecords(records: SiteSurveyRecord[]): void {
  ensureStorage();
  const temporaryFile = `${DATA_FILE}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporaryFile, JSON.stringify(recordsForStorage(records), null, 2), "utf-8");
    fs.renameSync(temporaryFile, DATA_FILE);
  } catch (error) {
    if (fs.existsSync(temporaryFile)) fs.unlinkSync(temporaryFile);
    throw error;
  }
}

function archivePdf(record: SiteSurveyRecord): string {
  ensureStorage();
  const fileName = `${record.id}-${randomUUID()}.pdf`;
  const targetPath = path.join(MEDIA_DIR, fileName);
  const temporaryPath = `${targetPath}.tmp`;
  record.archivedPdfUrl = `/api/site-survey/media/${fileName}`;
  try {
    fs.writeFileSync(temporaryPath, createArchivedSiteSurveyPdf(record, MEDIA_DIR), { flag: "wx" });
    fs.renameSync(temporaryPath, targetPath);
    return targetPath;
  } catch (error) {
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    throw error;
  }
}

function storedMediaPath(url: string | undefined): string {
  if (!url) return "";
  const match = /^\/api\/site-survey\/media\/([\da-f-]{36}(?:-[\da-f-]{36})?\.(?:pdf|jpg|png|webp))$/i.exec(url);
  return match ? path.join(MEDIA_DIR, match[1]) : "";
}

async function mergeSignedCertificate(record: SiteSurveyRecord, pdfPath: string): Promise<void> {
  const certificate = record.signedCertificate;
  if (!certificate) return;
  const certificatePath = storedMediaPath(certificate.url);
  if (!certificatePath) {
    throw new Error("The stored signed certificate file is missing.");
  }
  const mergedPdf = await appendSignedCertificate(
    fs.readFileSync(pdfPath),
    certificatePath,
    certificate.contentType,
  );
  fs.writeFileSync(pdfPath, mergedPdf);
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function text(value: unknown, maxLength: number, required = false): value is string {
  return typeof value === "string" && value.length <= maxLength && (!required || Boolean(value.trim()));
}

function enumValue<const T extends readonly string[]>(value: unknown, options: T): value is T[number] {
  return typeof value === "string" && options.some((option) => option === value);
}

function isSurveyorSelfiePhoto(value: unknown): value is SurveyorSelfiePhoto {
  return isObject(value)
    && text(value.fileName, 255, true)
    && (value.contentType === "image/jpeg" || value.contentType === "image/png")
    && text(value.url, 100, true)
    && /^\/api\/site-survey\/media\/[\da-f-]{36}\.(jpg|png)$/i.test(value.url);
}

function isSurveyorAadhaarCardPhoto(value: unknown): value is SurveyorAadhaarCardPhoto {
  return isObject(value)
    && text(value.fileName, 255, true)
    && (value.contentType === "image/jpeg" || value.contentType === "image/png")
    && text(value.url, 100, true)
    && /^\/api\/site-survey\/media\/[\da-f-]{36}\.(jpg|png)$/i.test(value.url);
}

function validCoordinates(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  const coordinate = Number(value);
  return Number.isFinite(coordinate) && coordinate >= -180 && coordinate <= 180;
}

function validateCondition(value: unknown): boolean {
  if (!isObject(value)) return false;
  return enumValue(value.availableSize, SURVEY_SIZES)
    && enumValue(value.proposedSize, SURVEY_SIZES)
    && enumValue(value.mountingType, MOUNTING_TYPES)
    && enumValue(value.floorLevel, FLOOR_LEVELS)
    && typeof value.electricalReady === "boolean"
    && typeof value.scaffoldingRequired === "boolean";
}

function validateScreen(value: unknown): boolean {
  if (!isObject(value)) return false;
  return enumValue(value.screenType, SCREEN_TYPES)
    && enumValue(value.proposedPlacement, SCREEN_PLACEMENTS)
    && Array.isArray(value.infrastructureChecks)
    && value.infrastructureChecks.every((item) => enumValue(item, INFRASTRUCTURE_CHECKS))
    && Array.isArray(value.repairCategories)
    && value.repairCategories.every((item) => enumValue(item, REPAIR_CATEGORIES));
}

function validateSurveyItem(value: unknown): value is SurveyItem {
  if (!isObject(value)
    || !text(value.id, 36, true)
    || !/^[\da-f-]{36}$/i.test(value.id)
    || !text(value.label, 120, true)
    || !text(value.width, 20)
    || !text(value.height, 20)
    || !enumValue(value.unit, ["Feet", "Inches", "MM"])
    || !enumValue(value.groundLevel, FLOOR_LEVELS)
    || !text(value.electricalPoints, 500)
    || typeof value.scaffoldingRequired !== "boolean") return false;
  if (value.category === "gsb") {
    return enumValue(value.condition, ["New", "Old"])
      && text(value.availableSize, 50)
      && (value.maximumPossibleSize === undefined || text(value.maximumPossibleSize, 50))
      && (value.scaffoldingSize === undefined || text(value.scaffoldingSize, 50))
      && enumValue(value.mountingType, MOUNTING_TYPES);
  }
  if (value.category === "branding") return enumValue(value.material, BRANDING_MATERIALS);
  if (value.category === "screen") {
    return enumValue(value.condition, ["New", "Old"])
      && enumValue(value.screenType, SCREEN_TYPES)
      && enumValue(value.proposedPlacement, SCREEN_PLACEMENTS)
      && Array.isArray(value.infrastructureChecks)
      && value.infrastructureChecks.every((item) => enumValue(item, INFRASTRUCTURE_CHECKS))
      && Array.isArray(value.repairCategories)
      && value.repairCategories.every((item) => enumValue(item, REPAIR_CATEGORIES));
  }
  return false;
}

function validateSurvey(value: unknown): value is Omit<SiteSurveyRecord, "id" | "createdAt" | "updatedAt"> & { id?: string } {
  if (!isObject(value) || (value.id !== undefined
    && (typeof value.id !== "string" || !SURVEY_ID_PATTERN.test(value.id)))
    || !validDate(value.surveyDate)
    || !isObject(value.surveyor)
    || !text(value.surveyor.name, 120, true)
    || !text(value.surveyor.companyName, 200)
    || !text(value.surveyor.address, 500)
    || !text(value.surveyor.contactNumber, 40, true)
    || (value.surveyor.aadhaarNumber !== undefined && value.surveyor.aadhaarNumber !== ""
      && (!text(value.surveyor.aadhaarNumber, 12, true)
        || !hasAadhaarNumberFormat(value.surveyor.aadhaarNumber)))
    || (value.surveyor.selfiePhoto !== undefined && value.surveyor.selfiePhoto !== null
      && !isSurveyorSelfiePhoto(value.surveyor.selfiePhoto))
    || (value.surveyor.aadhaarCardPhoto !== undefined && value.surveyor.aadhaarCardPhoto !== null
      && !isSurveyorAadhaarCardPhoto(value.surveyor.aadhaarCardPhoto))
    || !text(value.bankClientName, 200, true)
    || !text(value.branchName, 200, true)
    || !text(value.branchCode, 80)
    || !isObject(value.location)
    || (value.location.mode !== "auto" && value.location.mode !== "manual")
    || !validCoordinates(value.location.latitude)
    || !validCoordinates(value.location.longitude)
    || Number(value.location.latitude) < -90 || Number(value.location.latitude) > 90
    || !isObject(value.siteIncharge)
    || !text(value.siteIncharge.name, 120, true)
    || !text(value.siteIncharge.phone, 40, true)
    || !text(value.siteIncharge.email, 160)
    || !isObject(value.gsb)
    || !validateCondition(value.gsb.new)
    || !validateCondition(value.gsb.old)
    || !isObject(value.branding)
    || !text(value.branding.width, 20)
    || !text(value.branding.height, 20)
    || !enumValue(value.branding.unit, ["Feet", "Inches", "MM"])
    || !enumValue(value.branding.material, BRANDING_MATERIALS)
    || !isObject(value.screens)
    || !validateScreen(value.screens.new)
    || !validateScreen(value.screens.old)
    || (value.items !== undefined && (!Array.isArray(value.items) || value.items.length > 200
      || !value.items.every(validateSurveyItem)
      || new Set(value.items.map((item) => item.id)).size !== value.items.length))
    || !Array.isArray(value.photos)
    || value.photos.length > 12) return false;

  const photoIds = new Set<string>();
  return value.photos.every((photo) => {
    if (!isObject(photo)
      || !text(photo.id, 36, true)
      || !/^[\da-f-]{36}$/i.test(photo.id)
      || photoIds.has(photo.id)
      || !text(photo.caption, 200)
      || typeof photo.capturedAt !== "string"
      || Number.isNaN(Date.parse(photo.capturedAt))
      || !validCoordinates(photo.latitude)
      || !validCoordinates(photo.longitude)
      || Number(photo.latitude) < -90 || Number(photo.latitude) > 90
      || (photo.itemId !== undefined && (!text(photo.itemId, 36, true)
        || !Array.isArray(value.items)
        || !value.items.some((item) => isObject(item) && item.id === photo.itemId)))) return false;
    photoIds.add(photo.id);
    return true;
  });
}

function sanitizeSurvey(value: Omit<SiteSurveyRecord, "id" | "createdAt" | "updatedAt">): Omit<SiteSurveyRecord, "id" | "createdAt" | "updatedAt"> {
  const condition = (item: typeof value.gsb.new) => ({
    availableSize: item.availableSize,
    proposedSize: item.proposedSize,
    mountingType: item.mountingType,
    floorLevel: item.floorLevel,
    electricalReady: item.electricalReady,
    scaffoldingRequired: item.scaffoldingRequired,
  });
  const screen = (item: typeof value.screens.new) => ({
    screenType: item.screenType,
    proposedPlacement: item.proposedPlacement,
    infrastructureChecks: [...item.infrastructureChecks],
    repairCategories: [...item.repairCategories],
  });
  return {
    surveyDate: value.surveyDate,
    surveyor: {
      name: value.surveyor.name.trim(),
      companyName: value.surveyor.companyName.trim(),
      address: value.surveyor.address.trim(),
      contactNumber: value.surveyor.contactNumber.trim(),
      ...(typeof value.surveyor.aadhaarNumber === "string" && value.surveyor.aadhaarNumber
        ? { aadhaarNumber: value.surveyor.aadhaarNumber.trim() }
        : {}),
      ...(value.surveyor.selfiePhoto === null
        ? { selfiePhoto: null }
        : isSurveyorSelfiePhoto(value.surveyor.selfiePhoto)
          ? { selfiePhoto: value.surveyor.selfiePhoto }
          : {}),
      ...(value.surveyor.aadhaarCardPhoto === null
        ? { aadhaarCardPhoto: null }
        : isSurveyorAadhaarCardPhoto(value.surveyor.aadhaarCardPhoto)
          ? { aadhaarCardPhoto: value.surveyor.aadhaarCardPhoto }
          : {}),
    },
    bankClientName: value.bankClientName.trim(),
    branchName: value.branchName.trim(),
    branchCode: value.branchCode.trim(),
    location: {
      mode: value.location.mode,
      latitude: value.location.latitude.trim(),
      longitude: value.location.longitude.trim(),
    },
    siteIncharge: {
      name: value.siteIncharge.name.trim(),
      phone: value.siteIncharge.phone.trim(),
      email: value.siteIncharge.email.trim(),
    },
    gsb: { new: condition(value.gsb.new), old: condition(value.gsb.old) },
    branding: {
      width: value.branding.width.trim(),
      height: value.branding.height.trim(),
      unit: value.branding.unit,
      material: value.branding.material,
    },
    screens: { new: screen(value.screens.new), old: screen(value.screens.old) },
    ...(value.items ? {
      items: value.items.map((item) => {
        if (item.category !== "gsb") return { ...item };
        const hasDimensions = Boolean(item.width.trim() || item.height.trim());
        return {
          id: item.id,
          label: item.label,
          width: item.width,
          height: item.height,
          unit: item.unit,
          groundLevel: item.groundLevel,
          electricalPoints: item.electricalPoints,
          scaffoldingRequired: item.scaffoldingRequired,
          category: item.category,
          condition: item.condition,
          availableSize: hasDimensions
            ? formatGsbAvailableSize(item.width, item.height, item.unit)
            : item.availableSize,
          maximumPossibleSize: item.maximumPossibleSize?.trim() ?? "",
          scaffoldingSize: item.scaffoldingRequired ? item.scaffoldingSize?.trim() ?? "" : "",
          mountingType: item.mountingType,
        };
      }),
    } : {}),
    photos: value.photos.map((photo) => ({
      id: photo.id,
      caption: photo.caption.trim(),
      capturedAt: photo.capturedAt,
      latitude: photo.latitude.trim(),
      longitude: photo.longitude.trim(),
      ...(photo.itemId ? { itemId: photo.itemId } : {}),
    })),
  };
}

function fileSignatureMatches(contentType: string, bytes: Buffer): boolean {
  if (contentType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === "image/webp") return bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  return false;
}

async function parseRequest(
  request: Request,
  requirePhotoUploads = true,
): Promise<{
  surveyId?: string;
  survey: Omit<SiteSurveyRecord, "id" | "createdAt" | "updatedAt">;
  uploads: Upload[];
  selfieFile: File | null;
  aadhaarCardFile: File | null;
}> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_SIZE) {
    throw new InvalidSurveyRequest("Survey submission including photos must be 40 MB or smaller.");
  }
  if (!request.headers.get("content-type")?.includes("multipart/form-data")) {
    throw new InvalidSurveyRequest("Submit the survey as multipart form data so photos can be securely stored.");
  }
  const formData = await request.formData();
  let survey: unknown;
  try {
    survey = JSON.parse(String(formData.get("survey") ?? ""));
  } catch {
    throw new InvalidSurveyRequest("Survey details are malformed.");
  }
  if (!validateSurvey(survey)) throw new InvalidSurveyRequest("Complete the required site details and provide valid GPS coordinates.");
  const surveyId = typeof survey.id === "string" ? survey.id : undefined;

  const uploads: Upload[] = [];
  for (const photo of survey.photos) {
    const file = formData.get(`photo:${photo.id}`);
    if (file instanceof File) uploads.push({ photo, file });
    else if (requirePhotoUploads) throw new InvalidSurveyRequest("Each survey photo must be uploaded with its survey details.");
  }
  const selfieValues = formData.getAll("selfie");
  if (selfieValues.length > 1 || (selfieValues.length === 1 && !(selfieValues[0] instanceof File))) {
    throw new InvalidSurveyRequest("Upload one valid JPG or PNG surveyor selfie.");
  }
  const selfieFile = selfieValues[0] instanceof File ? selfieValues[0] : null;
  const aadhaarCardValues = formData.getAll("aadhaar-card");
  if (aadhaarCardValues.length > 1 || (aadhaarCardValues.length === 1 && !(aadhaarCardValues[0] instanceof File))) {
    throw new InvalidSurveyRequest("Upload one valid JPG or PNG Aadhaar card photo.");
  }
  const aadhaarCardFile = aadhaarCardValues[0] instanceof File ? aadhaarCardValues[0] : null;
  if (formData.getAll("photo").length || uploads.length > 12
    || uploads.some(({ file }) => file.size <= 0 || file.size > MAX_FILE_SIZE)
    || (selfieFile && (selfieFile.size <= 0 || selfieFile.size > MAX_SELFIE_SIZE))
    || (aadhaarCardFile && (aadhaarCardFile.size <= 0 || aadhaarCardFile.size > MAX_AADHAAR_CARD_SIZE))
    || uploads.reduce((size, { file }) => size + file.size, (selfieFile?.size ?? 0) + (aadhaarCardFile?.size ?? 0)) > MAX_REQUEST_SIZE - 1024 * 1024) {
    throw new InvalidSurveyRequest("Upload up to 12 JPG, PNG, or WebP site photos, one JPG or PNG selfie, and one JPG or PNG Aadhaar card photo, each no larger than 8 MB (40 MB total).");
  }
  const expectedKeys = new Set(uploads.map(({ photo }) => `photo:${photo.id}`));
  const seenKeys = new Set<string>();
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("photo:")) {
      if (!expectedKeys.has(key) || seenKeys.has(key) || !(value instanceof File)) {
        throw new InvalidSurveyRequest("Survey photo metadata and uploaded files do not match.");
      }
      seenKeys.add(key);
    } else if (key === "selfie" && !(value instanceof File)) {
      throw new InvalidSurveyRequest("Upload one valid JPG or PNG surveyor selfie.");
    } else if (key === "aadhaar-card" && !(value instanceof File)) {
      throw new InvalidSurveyRequest("Upload one valid JPG or PNG Aadhaar card photo.");
    }
  }
  return { surveyId, survey: sanitizeSurvey(survey), uploads, selfieFile, aadhaarCardFile };
}

async function saveUploads(uploads: Upload[]): Promise<SiteSurveyPhoto[]> {
  ensureStorage();
  const saved: SiteSurveyPhoto[] = [];
  try {
    for (const { photo, file } of uploads) {
      const type = MEDIA_TYPES[file.type as keyof typeof MEDIA_TYPES];
      if (!type) throw new InvalidSurveyRequest("Use a JPG, PNG, or WebP image for survey photos.");
      const bytes = Buffer.from(await file.arrayBuffer());
      if (!fileSignatureMatches(type.contentType, bytes)) {
        throw new InvalidSurveyRequest("A survey photo does not match its declared image type.");
      }
      const storageName = `${randomUUID()}${type.extension}`;
      fs.writeFileSync(path.join(MEDIA_DIR, storageName), bytes, { flag: "wx" });
      saved.push({
        ...photo,
        fileName: path.basename(file.name) || `survey-photo${type.extension}`,
        contentType: type.contentType,
        url: `/api/site-survey/media/${storageName}`,
      });
    }
    return saved;
  } catch (error) {
    for (const photo of saved) {
      const name = photo.url ? path.basename(photo.url) : "";
      if (name && fs.existsSync(path.join(MEDIA_DIR, name))) fs.unlinkSync(path.join(MEDIA_DIR, name));
    }
    throw error;
  }
}

async function saveSurveyorImage(
  file: File,
  label: string,
  maxSize: number,
  defaultFileName: string,
  keepOriginalFileName = true,
): Promise<SurveyorSelfiePhoto> {
  const supported = {
    "image/jpeg": { extension: ".jpg", contentType: "image/jpeg" },
    "image/png": { extension: ".png", contentType: "image/png" },
  } as const;
  const type = supported[file.type as keyof typeof supported];
  if (!type) throw new InvalidSurveyRequest(`Use a JPG or PNG image for the ${label}.`);
  if (file.size <= 0 || file.size > maxSize) {
    throw new InvalidSurveyRequest(`The ${label} must be no larger than 8 MB.`);
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!fileSignatureMatches(type.contentType, bytes)) {
    throw new InvalidSurveyRequest(`The ${label} does not match its declared image type.`);
  }
  ensureStorage();
  const storageName = `${randomUUID()}${type.extension}`;
  fs.writeFileSync(path.join(MEDIA_DIR, storageName), bytes, { flag: "wx" });
  return {
    fileName: keepOriginalFileName
      ? path.basename(file.name).slice(0, 255) || `${defaultFileName}${type.extension}`
      : `${defaultFileName}${type.extension}`,
    contentType: type.contentType,
    url: `/api/site-survey/media/${storageName}`,
  };
}

function saveSurveyorSelfie(file: File): Promise<SurveyorSelfiePhoto> {
  return saveSurveyorImage(file, "surveyor selfie", MAX_SELFIE_SIZE, "surveyor-selfie");
}

function saveSurveyorAadhaarCardPhoto(file: File): Promise<SurveyorAadhaarCardPhoto> {
  return saveSurveyorImage(file, "Aadhaar card photo", MAX_AADHAAR_CARD_SIZE, "aadhaar-card", false);
}

function publicSurveyRecord(record: SiteSurveyRecord): Omit<SiteSurveyRecord, "surveyor"> & {
  surveyor: Omit<SiteSurveyRecord["surveyor"], "aadhaarNumber">;
} {
  const surveyor: StoredSurveyor = { ...record.surveyor };
  delete surveyor.aadhaarNumber;
  delete surveyor.aadhaarNumberEncrypted;
  return { ...record, surveyor };
}

export async function GET(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active PIN to view site surveys." }, { status: 401 });
  if (session.role === "gsb_worker") return NextResponse.json({ error: "GSB workers cannot view site survey records." }, { status: 403 });
  try {
    const includeArchived = session.role === "admin"
      && new URL(request.url).searchParams.get("includeArchived") === "1";
    const records = readRecords().filter((record) => includeArchived || !record.archivedAt);
    if (session.role === "worker") {
      const accessError = workerModuleAccessError(request, "site-survey");
      if (accessError) return accessError;
      return NextResponse.json(records.filter((record) => workerCanAccessRecord(
        session,
        "site-survey",
        record.createdBy?.id,
        branchKeyForRecord("site-survey", record),
      )).map(publicSurveyRecord), { headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json(records.map(publicSurveyRecord), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Site surveys GET error:", error);
    return NextResponse.json({ error: "Site surveys could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active PIN to save site surveys." }, { status: 401 });
  if (session.role === "gsb_worker") return NextResponse.json({ error: "GSB workers cannot create site surveys." }, { status: 403 });
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "site-survey");
    if (accessError) return accessError;
  }
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Survey submissions must come from this application." }, { status: 403 });

  let savedPhotos: SiteSurveyPhoto[] = [];
  let savedSelfie: SurveyorSelfiePhoto | null = null;
  let savedAadhaarCardPhoto: SurveyorAadhaarCardPhoto | null = null;
  let generatedPdfPath = "";
  try {
    const { surveyId, survey, uploads, selfieFile, aadhaarCardFile } = await parseRequest(request);
    if (survey.surveyor.selfiePhoto && !selfieFile) {
      throw new InvalidSurveyRequest("A new surveyor selfie must be uploaded with the survey.");
    }
    if (survey.surveyor.aadhaarCardPhoto && !aadhaarCardFile) {
      throw new InvalidSurveyRequest("A new Aadhaar card photo must be uploaded with the survey.");
    }
    if (session.role === "worker" && !workerCanCreateRecord(
      session,
      "site-survey",
      branchKeyForRecord("site-survey", survey),
    )) {
      return NextResponse.json({ error: "Your worker account is not assigned to this branch." }, { status: 403 });
    }
    const records = readRecords();
    if (surveyId && records.some((record) => record.id === surveyId)) {
      throw new InvalidSurveyRequest("This Survey ID is already in use. Start a new survey session and try again.");
    }
    savedPhotos = await saveUploads(uploads);
    if (selfieFile) savedSelfie = await saveSurveyorSelfie(selfieFile);
    if (aadhaarCardFile) savedAadhaarCardPhoto = await saveSurveyorAadhaarCardPhoto(aadhaarCardFile);
    const now = new Date().toISOString();
    const record: SiteSurveyRecord = {
      ...survey,
      surveyor: {
        ...survey.surveyor,
        selfiePhoto: savedSelfie,
        aadhaarCardPhoto: savedAadhaarCardPhoto,
      },
      id: surveyId ?? randomUUID(),
      createdAt: now,
      updatedAt: now,
      photos: savedPhotos,
      createdBy: { id: session.userId, name: session.name },
      auditHistory: [{ actorId: session.userId, actorName: session.name, action: "Survey created", at: now }],
    };
    generatedPdfPath = archivePdf(record);
    records.unshift(record);
    writeRecords(records);
    return NextResponse.json(publicSurveyRecord(record), { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (generatedPdfPath && fs.existsSync(generatedPdfPath)) {
      try {
        fs.unlinkSync(generatedPdfPath);
      } catch (cleanupError) {
        console.error("Failed to remove an archived survey PDF after save failure:", cleanupError);
      }
    }
    for (const photo of savedPhotos) {
      const name = photo.url ? path.basename(photo.url) : "";
      if (name && fs.existsSync(path.join(MEDIA_DIR, name))) {
        try {
          fs.unlinkSync(path.join(MEDIA_DIR, name));
        } catch (cleanupError) {
          console.error("Failed to remove a survey photo after save failure:", cleanupError);
        }
      }
    }
    if (savedSelfie?.url) {
      const name = path.basename(savedSelfie.url);
      if (fs.existsSync(path.join(MEDIA_DIR, name))) {
        try {
          fs.unlinkSync(path.join(MEDIA_DIR, name));
        } catch (cleanupError) {
          console.error("Failed to remove a surveyor selfie after save failure:", cleanupError);
        }
      }
    }
    if (savedAadhaarCardPhoto?.url) {
      const name = path.basename(savedAadhaarCardPhoto.url);
      if (fs.existsSync(path.join(MEDIA_DIR, name))) {
        try {
          fs.unlinkSync(path.join(MEDIA_DIR, name));
        } catch (cleanupError) {
          console.error("Failed to remove an Aadhaar card photo after save failure:", cleanupError);
        }
      }
    }
    if (error instanceof InvalidSurveyRequest) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("Site survey POST error:", error);
    return NextResponse.json({ error: "Site survey could not be saved." }, { status: 500 });
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active account to edit site surveys." }, { status: 401 });
  if (session.role !== "admin" && session.role !== "worker") {
    return NextResponse.json({ error: "Administrator or authorized worker access is required to edit site surveys." }, { status: 403 });
  }
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "site-survey");
    if (accessError) return accessError;
  }
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Survey changes must come from this application." }, { status: 403 });

  let generatedPdfPath = "";
  let savedSelfie: SurveyorSelfiePhoto | null = null;
  let savedAadhaarCardPhoto: SurveyorAadhaarCardPhoto | null = null;
  let existingSelfiePath = "";
  let existingAadhaarCardPhotoPath = "";
  try {
    let body: unknown;
    let selfieFile: File | null = null;
    let aadhaarCardFile: File | null = null;
    let uploads: Upload[] = [];
    if (request.headers.get("content-type")?.includes("multipart/form-data")) {
      const parsed = await parseRequest(request, false);
      body = parsed.survey;
      selfieFile = parsed.selfieFile;
      aadhaarCardFile = parsed.aadhaarCardFile;
      uploads = parsed.uploads;
    } else {
      try {
        body = await request.json();
      } catch {
        return NextResponse.json({ error: "Survey details are malformed." }, { status: 400 });
      }
    }
    if (!validateSurvey(body)) return NextResponse.json({ error: "Complete the required site details and provide valid GPS coordinates." }, { status: 400 });
    if (uploads.length) return NextResponse.json({ error: "Existing survey photos cannot be replaced during a survey edit." }, { status: 400 });
    const surveyId = new URL(request.url).searchParams.get("id")?.trim() ?? "";
    if (!SURVEY_ID_PATTERN.test(surveyId)) return NextResponse.json({ error: "A valid survey ID is required." }, { status: 400 });
    const records = readRecords();
    const index = records.findIndex((record) => record.id === surveyId && !record.archivedAt);
    if (index < 0) return NextResponse.json({ error: "Site survey was not found." }, { status: 404 });
    const existing = records[index];
    if (session.role === "worker" && !workerCanAccessRecord(
      session,
      "site-survey",
      existing.createdBy?.id,
      branchKeyForRecord("site-survey", existing),
    )) return NextResponse.json({ error: "This site survey is outside your assigned data scope." }, { status: 403 });

    const sanitized = sanitizeSurvey(body);
    const hasSelfieField = isObject(body.surveyor) && Object.hasOwn(body.surveyor, "selfiePhoto");
    const hasAadhaarCardPhotoField = isObject(body.surveyor) && Object.hasOwn(body.surveyor, "aadhaarCardPhoto");
    if (sanitized.surveyor.selfiePhoto && sanitized.surveyor.selfiePhoto.url !== existing.surveyor.selfiePhoto?.url) {
      return NextResponse.json({ error: "A survey edit cannot attach an unverified selfie file." }, { status: 400 });
    }
    if (sanitized.surveyor.aadhaarCardPhoto
      && sanitized.surveyor.aadhaarCardPhoto.url !== existing.surveyor.aadhaarCardPhoto?.url) {
      return NextResponse.json({ error: "A survey edit cannot attach an unverified Aadhaar card photo." }, { status: 400 });
    }
    const nextSelfiePhoto = hasSelfieField ? sanitized.surveyor.selfiePhoto ?? null : existing.surveyor.selfiePhoto ?? null;
    const nextAadhaarCardPhoto = hasAadhaarCardPhotoField
      ? sanitized.surveyor.aadhaarCardPhoto ?? null
      : existing.surveyor.aadhaarCardPhoto ?? null;
    const nextAadhaarNumber = sanitized.surveyor.aadhaarNumber || existing.surveyor.aadhaarNumber;
    const existingPhotos = new Map(existing.photos.map((photo) => [photo.id, photo]));
    if (sanitized.photos.some((photo) => !existingPhotos.has(photo.id))) {
      return NextResponse.json({ error: "A survey edit cannot attach unverified photo files." }, { status: 400 });
    }
    if (selfieFile) savedSelfie = await saveSurveyorSelfie(selfieFile);
    if (aadhaarCardFile) savedAadhaarCardPhoto = await saveSurveyorAadhaarCardPhoto(aadhaarCardFile);
    const now = new Date().toISOString();
    const updated: SiteSurveyRecord = {
      ...existing,
      ...sanitized,
      surveyor: {
        ...sanitized.surveyor,
        ...(nextAadhaarNumber ? { aadhaarNumber: nextAadhaarNumber } : {}),
        ...(!nextAadhaarNumber && existing.surveyor.aadhaarNumberEncrypted
          ? { aadhaarNumberEncrypted: existing.surveyor.aadhaarNumberEncrypted }
          : {}),
        selfiePhoto: savedSelfie ?? nextSelfiePhoto,
        aadhaarCardPhoto: savedAadhaarCardPhoto ?? nextAadhaarCardPhoto,
      },
      ...(session.role === "worker" && session.workerScopes?.["site-survey"]?.mode === "assigned" ? {
        bankClientName: existing.bankClientName,
        branchName: existing.branchName,
        branchCode: existing.branchCode,
      } : {}),
      photos: sanitized.photos.map((photo) => ({ ...existingPhotos.get(photo.id)!, ...photo })),
      updatedAt: now,
      auditHistory: [
        ...(existing.auditHistory ?? []),
        { actorId: session.userId, actorName: session.name, action: "Survey updated", at: now },
      ],
    };
    existingSelfiePath = existing.surveyor.selfiePhoto?.url
      && existing.surveyor.selfiePhoto.url !== updated.surveyor.selfiePhoto?.url
      ? path.join(MEDIA_DIR, path.basename(existing.surveyor.selfiePhoto.url))
      : "";
    existingAadhaarCardPhotoPath = existing.surveyor.aadhaarCardPhoto?.url
      && existing.surveyor.aadhaarCardPhoto.url !== updated.surveyor.aadhaarCardPhoto?.url
      ? path.join(MEDIA_DIR, path.basename(existing.surveyor.aadhaarCardPhoto.url))
      : "";
    const previousPdfPath = existing.archivedPdfUrl
      ? path.join(MEDIA_DIR, path.basename(existing.archivedPdfUrl))
      : "";
    generatedPdfPath = archivePdf(updated);
    await mergeSignedCertificate(updated, generatedPdfPath);
    records[index] = updated;
    writeRecords(records);
    if (previousPdfPath && previousPdfPath !== generatedPdfPath && fs.existsSync(previousPdfPath)) {
      try {
        fs.unlinkSync(previousPdfPath);
      } catch (cleanupError) {
        console.error("Failed to remove an outdated archived survey PDF:", cleanupError);
      }
    }
    if (existingSelfiePath) {
      try {
        fs.unlinkSync(existingSelfiePath);
      } catch (cleanupError) {
        if (!(cleanupError instanceof Error && "code" in cleanupError && cleanupError.code === "ENOENT")) {
          console.error("Failed to remove an outdated surveyor selfie:", cleanupError);
        }
      }
    }
    if (existingAadhaarCardPhotoPath) {
      try {
        fs.unlinkSync(existingAadhaarCardPhotoPath);
      } catch (cleanupError) {
        if (!(cleanupError instanceof Error && "code" in cleanupError && cleanupError.code === "ENOENT")) {
          console.error("Failed to remove an outdated Aadhaar card photo:", cleanupError);
        }
      }
    }
    return NextResponse.json(publicSurveyRecord(updated), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (savedSelfie?.url) {
      const savedPath = path.join(MEDIA_DIR, path.basename(savedSelfie.url));
      if (fs.existsSync(savedPath)) {
        try {
          fs.unlinkSync(savedPath);
        } catch (cleanupError) {
          console.error("Failed to remove a surveyor selfie after update failure:", cleanupError);
        }
      }
    }
    if (savedAadhaarCardPhoto?.url) {
      const savedPath = path.join(MEDIA_DIR, path.basename(savedAadhaarCardPhoto.url));
      if (fs.existsSync(savedPath)) {
        try {
          fs.unlinkSync(savedPath);
        } catch (cleanupError) {
          console.error("Failed to remove an Aadhaar card photo after update failure:", cleanupError);
        }
      }
    }
    if (generatedPdfPath && fs.existsSync(generatedPdfPath)) {
      try {
        fs.unlinkSync(generatedPdfPath);
      } catch (cleanupError) {
        console.error("Failed to remove an archived survey PDF after update failure:", cleanupError);
      }
    }
    if (error instanceof InvalidSurveyRequest) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("Site survey PATCH error:", error);
    return NextResponse.json({ error: "Site survey could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active account to delete site surveys." }, { status: 401 });
  if (session.role !== "admin" && session.role !== "worker") {
    return NextResponse.json({ error: "Administrator or authorized worker access is required to delete site surveys." }, { status: 403 });
  }
  const searchParams = new URL(request.url).searchParams;
  const permanentlyDelete = searchParams.get("permanent") === "1";
  if (permanentlyDelete && session.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required to permanently delete site surveys." }, { status: 403 });
  }
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "site-survey");
    if (accessError) return accessError;
  }
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Survey changes must come from this application." }, { status: 403 });
  try {
    const surveyId = searchParams.get("id")?.trim() ?? "";
    if (!SURVEY_ID_PATTERN.test(surveyId)) return NextResponse.json({ error: "A valid survey ID is required." }, { status: 400 });
    const records = readRecords();
    const index = records.findIndex((record) => record.id === surveyId && (permanentlyDelete || !record.archivedAt));
    if (index < 0) return NextResponse.json({ error: "Site survey was not found." }, { status: 404 });
    const existing = records[index];
    if (permanentlyDelete) {
      const mediaPaths = new Set<string>();
      const addMedia = (url: string | undefined) => {
        const filePath = storedMediaPath(url);
        if (filePath) mediaPaths.add(filePath);
      };
      addMedia(existing.archivedPdfUrl);
      addMedia(existing.surveyor?.selfiePhoto?.url);
      addMedia(existing.surveyor?.aadhaarCardPhoto?.url);
      addMedia(existing.signedCertificate?.url);
      existing.photos?.forEach((photo) => addMedia(photo.url));
      existing.auditHistory?.forEach((event) => addMedia(event.evidenceUrl));
      records.splice(index, 1);
      writeRecords(records);
      for (const mediaPath of mediaPaths) {
        try {
          fs.unlinkSync(mediaPath);
        } catch (cleanupError) {
          if (!(cleanupError instanceof Error && "code" in cleanupError && cleanupError.code === "ENOENT")) {
            console.error("Failed to remove site survey media after permanent deletion:", cleanupError);
          }
        }
      }
      return NextResponse.json({ success: true, deleted: true });
    }
    if (session.role === "worker" && !workerCanAccessRecord(
      session,
      "site-survey",
      existing.createdBy?.id,
      branchKeyForRecord("site-survey", existing),
    )) return NextResponse.json({ error: "This site survey is outside your assigned data scope." }, { status: 403 });
    const now = new Date().toISOString();
    records[index] = {
      ...existing,
      archivedAt: now,
      updatedAt: now,
      auditHistory: [
        ...(existing.auditHistory ?? []),
        { actorId: session.userId, actorName: session.name, action: "Survey archived", at: now },
      ],
    };
    writeRecords(records);
    return NextResponse.json({ success: true, archived: true });
  } catch (error) {
    console.error("Site survey DELETE error:", error);
    return NextResponse.json({ error: "Site survey could not be deleted." }, { status: 500 });
  }
}

export async function PUT(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active PIN to upload a signed certificate." }, { status: 401 });
  if (session.role !== "admin") return NextResponse.json({ error: "Administrator access is required to attach a signed certificate." }, { status: 403 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Certificate uploads must come from this application." }, { status: 403 });

  const surveyId = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!SURVEY_ID_PATTERN.test(surveyId)) return NextResponse.json({ error: "A valid survey ID is required." }, { status: 400 });
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 13 * 1024 * 1024) {
    return NextResponse.json({ error: "The signed certificate must be 12 MB or smaller." }, { status: 413 });
  }

  let storedPath = "";
  let generatedPdfPath = "";
  try {
    if (!request.headers.get("content-type")?.includes("multipart/form-data")) {
      return NextResponse.json({ error: "Upload the signed certificate as multipart form data." }, { status: 400 });
    }
    const formData = await request.formData();
    const file = formData.get("certificate");
    if (!(file instanceof File) || file.size <= 0 || file.size > 12 * 1024 * 1024) {
      return NextResponse.json({ error: "Choose a signed certificate up to 12 MB." }, { status: 400 });
    }
    const supported = {
      "application/pdf": { extension: ".pdf", contentType: "application/pdf" },
      "image/jpeg": { extension: ".jpg", contentType: "image/jpeg" },
      "image/png": { extension: ".png", contentType: "image/png" },
      "image/webp": { extension: ".webp", contentType: "image/webp" },
    } as const;
    const type = supported[file.type as keyof typeof supported];
    if (!type) return NextResponse.json({ error: "Use a PDF, JPG, PNG, or WebP signed certificate." }, { status: 400 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const signatureMatches = type.contentType === "application/pdf"
      ? bytes.subarray(0, 5).toString("ascii") === "%PDF-"
      : fileSignatureMatches(type.contentType, bytes);
    if (!signatureMatches) return NextResponse.json({ error: "The signed certificate does not match its declared file type." }, { status: 400 });

    ensureStorage();
    const storedName = `${randomUUID()}${type.extension}`;
    storedPath = path.join(MEDIA_DIR, storedName);
    fs.writeFileSync(storedPath, bytes, { flag: "wx" });
    const records = readRecords();
    const index = records.findIndex((record) => record.id === surveyId);
    if (index < 0) {
      fs.unlinkSync(storedPath);
      storedPath = "";
      return NextResponse.json({ error: "Site survey was not found." }, { status: 404 });
    }
    const now = new Date().toISOString();
    const certificateUrl = `/api/site-survey/media/${storedName}`;
    const updated: SiteSurveyRecord = {
      ...records[index],
      updatedAt: now,
      signedCertificate: {
        fileName: path.basename(file.name) || `signed-certificate${type.extension}`,
        contentType: type.contentType,
        uploadedAt: now,
        uploadedBy: session.name,
        url: certificateUrl,
      },
      auditHistory: [
        ...(records[index].auditHistory ?? []),
        { actorId: session.userId, actorName: session.name, action: "Signed and sealed certificate uploaded", at: now, evidenceUrl: certificateUrl },
      ],
    };
    const previousPdfPath = storedMediaPath(records[index].archivedPdfUrl);
    generatedPdfPath = archivePdf(updated);
    await mergeSignedCertificate(updated, generatedPdfPath);
    records[index] = updated;
    writeRecords(records);
    storedPath = "";
    if (previousPdfPath && previousPdfPath !== generatedPdfPath) {
      try {
        fs.unlinkSync(previousPdfPath);
      } catch (cleanupError) {
        if (!(cleanupError instanceof Error && "code" in cleanupError && cleanupError.code === "ENOENT")) {
          console.error("Failed to remove an outdated archived survey PDF:", cleanupError);
        }
      }
    }
    generatedPdfPath = "";
    return NextResponse.json(publicSurveyRecord(updated), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (storedPath && fs.existsSync(storedPath)) {
      try {
        fs.unlinkSync(storedPath);
      } catch (cleanupError) {
        console.error("Failed to remove a signed survey certificate after upload failure:", cleanupError);
      }
    }
    if (generatedPdfPath && fs.existsSync(generatedPdfPath)) {
      try {
        fs.unlinkSync(generatedPdfPath);
      } catch (cleanupError) {
        console.error("Failed to remove an archived survey PDF after certificate upload failure:", cleanupError);
      }
    }
    console.error("Site survey certificate PUT error:", error);
    return NextResponse.json({ error: "Signed certificate could not be uploaded." }, { status: 500 });
  }
}
