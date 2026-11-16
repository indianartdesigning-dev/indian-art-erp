import { NextResponse } from "next/server";
import { readRecords } from "@/lib/accounting-store";
import { readWorkDocument } from "@/lib/work-record-documents";
import { sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerCanAccessRecord, workerModuleAccessError } from "@/lib/worker-access";
import type { FinalWorkRecord } from "@/lib/accounting-types";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string; documentId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active account to access work documents." }, { status: 401 });
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "final-work-records");
    if (accessError) return accessError;
  } else if (session.role !== "admin") {
    return NextResponse.json({ error: "Administrator or authorized worker access is required." }, { status: 403 });
  }
  try {
    const { id, documentId } = await params;
    const record = readRecords<FinalWorkRecord>("final-work-records.json").find((entry) => entry.id === Number(id));
    if (session.role === "worker" && record && !workerCanAccessRecord(
      session,
      "final-work-records",
      record.createdBy?.id,
      branchKeyForRecord("final-work-records", record),
    )) return NextResponse.json({ error: "This final work record is outside your assigned data scope." }, { status: 403 });
    const document = record?.documents.find((entry) => entry.id === documentId);
    if (!document) return NextResponse.json({ error: "Document was not found." }, { status: 404 });
    const contents = await readWorkDocument(document.storageKey);
    if (!contents) return NextResponse.json({ error: "The stored document is missing." }, { status: 404 });
    const dispositionName = encodeURIComponent(document.fileName).replaceAll("%20", "_");
    return new Response(new Uint8Array(contents), {
      headers: {
        "Content-Type": document.mediaType,
        "Content-Length": String(contents.byteLength),
        "Content-Disposition": `inline; filename*=UTF-8''${dispositionName}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Final work document download error:", error);
    return NextResponse.json({ error: "The document could not be opened." }, { status: 500 });
  }
}