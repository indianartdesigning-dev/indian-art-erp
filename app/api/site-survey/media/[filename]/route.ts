import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerCanAccessRecord, workerModuleAccessError } from "@/lib/worker-access";
import type { SiteSurveyRecord } from "@/lib/types/site-survey";

const DATA_DIR = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");
const MEDIA_DIR = path.join(DATA_DIR, "site-survey-media");
const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

function referencesMedia(record: unknown, url: string): boolean {
  if (typeof record !== "object" || record === null) return false;
  const hasUrl = (value: unknown) => typeof value === "object" && value !== null && "url" in value && value.url === url;
  const hasEvidenceUrl = (value: unknown) => typeof value === "object" && value !== null && "evidenceUrl" in value && value.evidenceUrl === url;
  return ("photos" in record && Array.isArray(record.photos) && record.photos.some(hasUrl))
    || ("surveyor" in record && typeof record.surveyor === "object" && record.surveyor !== null
      && "selfiePhoto" in record.surveyor && hasUrl(record.surveyor.selfiePhoto))
    || ("surveyor" in record && typeof record.surveyor === "object" && record.surveyor !== null
      && "aadhaarCardPhoto" in record.surveyor && hasUrl(record.surveyor.aadhaarCardPhoto))
    || ("archivedPdfUrl" in record && record.archivedPdfUrl === url)
    || ("signedCertificate" in record && hasUrl(record.signedCertificate))
    || ("auditHistory" in record && Array.isArray(record.auditHistory) && record.auditHistory.some(hasEvidenceUrl));
}

export async function GET(
  request: Request,
  context: { params: Promise<{ filename: string }> },
): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "Sign in with an active PIN to view survey photos." }, { status: 401 });
  }
  if (session.role === "gsb_worker") return NextResponse.json({ error: "GSB workers cannot view site survey files." }, { status: 403 });
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "site-survey");
    if (accessError) return accessError;
  }
  const { filename } = await context.params;
  if (!/^(?:SUR-\d{4}-\d{4,}|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})(?:-[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})?\.(jpg|png|webp|pdf)$/i.test(filename)) {
    return NextResponse.json({ error: "Survey photo not found." }, { status: 404 });
  }

  const contentType = CONTENT_TYPES[path.extname(filename).toLowerCase()];
  const filePath = path.join(MEDIA_DIR, filename);
  const surveyFile = path.join(DATA_DIR, "site-surveys.json");
  let referencedRecord: SiteSurveyRecord | undefined;
  if (fs.existsSync(surveyFile)) {
    const records: unknown = JSON.parse(fs.readFileSync(surveyFile, "utf-8"));
    if (!Array.isArray(records)) throw new Error("Site survey store must contain a JSON array.");
    referencedRecord = records.find((record) => referencesMedia(record, `/api/site-survey/media/${filename}`)) as SiteSurveyRecord | undefined;
  }
  if (!contentType || !referencedRecord || !fs.existsSync(filePath)) {
    return NextResponse.json({ error: "Survey photo not found." }, { status: 404 });
  }
  if (session.role === "worker" && !workerCanAccessRecord(
    session,
    "site-survey",
    referencedRecord.createdBy?.id,
    branchKeyForRecord("site-survey", referencedRecord),
  )) return NextResponse.json({ error: "This survey file is outside your assigned data scope." }, { status: 403 });
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new Response(fs.readFileSync(filePath), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
