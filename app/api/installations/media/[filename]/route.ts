import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import { sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerCanAccessRecord, workerModuleAccessError } from "@/lib/worker-access";
import { INSTALLATION_MEDIA_FIELDS, type ScreenInstallationRecord } from "@/lib/types/installation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATA_DIR = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");
const MEDIA_DIR = path.join(DATA_DIR, "new-installations-media");

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }): Promise<Response> {
  const session = sessionFromRequest(_request);
  if (!session) return Response.json({ error: "Sign in with an active PIN to view installation media." }, { status: 401 });
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(_request, "installations");
    if (accessError) return accessError;
  } else if (session.role !== "admin" && session.role !== "field_technician") {
    return Response.json({ error: "Installation media access is not available to this account." }, { status: 403 });
  }
  const { filename } = await params;
  if (!/^[\da-f-]{36}\.(jpg|png|webp|pdf)$/i.test(filename)) {
    return Response.json({ error: "Installation media not found." }, { status: 404 });
  }
  const contentType = filename.endsWith(".pdf")
    ? "application/pdf"
    : filename.endsWith(".png")
      ? "image/png"
      : filename.endsWith(".webp")
        ? "image/webp"
        : "image/jpeg";
  try {
    const recordsFile = path.join(DATA_DIR, "new-installations.json");
    if (!fsSync.existsSync(recordsFile)) return Response.json({ error: "Installation media not found." }, { status: 404 });
    const records: unknown = JSON.parse(fsSync.readFileSync(recordsFile, "utf-8"));
    if (!Array.isArray(records)) throw new Error("Installation data file must contain a JSON array.");
    const mediaUrl = `/api/installations/media/${filename}`;
    const record = (records as ScreenInstallationRecord[]).find((item) =>
      INSTALLATION_MEDIA_FIELDS.some((field) => item[field]?.url === mediaUrl));
    if (!record) return Response.json({ error: "Installation media not found." }, { status: 404 });
    if (session.role === "worker" && !workerCanAccessRecord(
      session,
      "installations",
      record.createdBy?.id,
      branchKeyForRecord("installations", record),
    )) return Response.json({ error: "This installation media is outside your assigned data scope." }, { status: 403 });
    const bytes = await fs.readFile(path.join(MEDIA_DIR, filename));
    return new Response(bytes, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": "inline",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return Response.json({ error: "Installation media not found." }, { status: 404 });
    }
    console.error("Installation media read error:", error);
    return Response.json({ error: "Installation media could not be loaded." }, { status: 500 });
  }
}
