import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerCanAccessRecord, workerModuleAccessError } from "@/lib/worker-access";
import type { GsbBillingEntry, GsbMaintenanceRecord } from "@/lib/types/amc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATA_DIR = process.env.TRUST_CORE_DATA_DIR ? path.resolve(process.env.TRUST_CORE_DATA_DIR) : path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "gsb-amc-records.json");
const MEDIA_DIR = path.join(DATA_DIR, "gsb-amc-media");
const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

function entryReferencesFile(entry: GsbBillingEntry, url: string): boolean {
  return [entry.field_before_photo, entry.field_action_photo, entry.field_after_photo, entry.field_signed_certificate]
    .some((media) => media?.url === url);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ filename: string }> },
): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to view GSB field evidence." }, { status: 401 });
  if (session.role !== "admin" && session.role !== "gsb_worker" && session.role !== "worker") {
    return NextResponse.json({ error: "GSB worker access is required to view field evidence." }, { status: 403 });
  }
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "gsb-amc");
    if (accessError) return accessError;
  }
  const { filename } = await context.params;
  if (!/^[\da-f-]{36}\.(jpg|png|webp|pdf)$/i.test(filename)) {
    return NextResponse.json({ error: "GSB field evidence was not found." }, { status: 404 });
  }
  if (!fs.existsSync(DATA_FILE)) return NextResponse.json({ error: "GSB field evidence was not found." }, { status: 404 });
  const records: unknown = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  if (!Array.isArray(records)) throw new Error("GSB AMC data file must contain a JSON array.");
  const url = `/api/gsb-amc/media/${filename}`;
  const allowed = (records as GsbMaintenanceRecord[]).some((record) => {
    if (session.role === "gsb_worker" && !record.assigned_worker_ids?.includes(session.userId)) return false;
    if (session.role === "worker" && !workerCanAccessRecord(session, "gsb-amc", undefined, branchKeyForRecord("gsb-amc", record))) return false;
    const cycles = [...(record.monthly_cleaning_cycles ?? []), ...(record.quarterly_amc_cycles ?? [])];
    return cycles.some((cycle) => entryReferencesFile(cycle, url))
      || (record.field_work_audit ?? []).some((event) => event.evidence_urls?.includes(url));
  });
  const contentType = CONTENT_TYPES[path.extname(filename).toLowerCase()];
  const filePath = path.join(MEDIA_DIR, filename);
  if (!allowed || !contentType || !fs.existsSync(filePath)) {
    return NextResponse.json({ error: "GSB field evidence was not found." }, { status: 404 });
  }
  return new Response(fs.readFileSync(filePath), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
