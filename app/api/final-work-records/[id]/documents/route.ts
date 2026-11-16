import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { publicWorkDocument, removeWorkDocument, storeWorkDocument } from "@/lib/work-record-documents";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import { branchKeyForRecord, workerCanAccessRecord, workerModuleAccessError } from "@/lib/worker-access";
import type { FinalWorkDocument, FinalWorkRecord } from "@/lib/accounting-types";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active account to upload work documents." }, { status: 401 });
  if (session.role === "worker") {
    const accessError = workerModuleAccessError(request, "final-work-records");
    if (accessError) return accessError;
  } else if (session.role !== "admin") {
    return NextResponse.json({ error: "Administrator or authorized worker access is required." }, { status: 403 });
  }
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Document uploads must come from this application." }, { status: 403 });
  try {
    const { id: recordId } = await params;
    const id = Number(recordId);
    const formData = await request.formData();
    const file = formData.get("file");
    const kind = String(formData.get("kind") ?? "") as FinalWorkDocument["kind"];
    const photoPhase = String(formData.get("photoPhase") ?? "") as FinalWorkDocument["photoPhase"];
    if (!Number.isInteger(id) || id <= 0 || !(file instanceof File) || !["certificate", "seal-signature", "supporting", "work-photo"].includes(kind)) {
      return NextResponse.json({ error: "Select a valid record, document type and file." }, { status: 400 });
    }
    if (kind === "work-photo" && photoPhase !== "before" && photoPhase !== "after") return NextResponse.json({ error: "Choose whether the work photo is before or after completion." }, { status: 400 });

    const records = readRecords<FinalWorkRecord>("final-work-records.json");
    const index = records.findIndex((record) => record.id === id && !record.archived);
    if (index < 0) return NextResponse.json({ error: "An active final work record was not found." }, { status: 404 });
    if (session.role === "worker" && !workerCanAccessRecord(session, "final-work-records", records[index].createdBy?.id, branchKeyForRecord("final-work-records", records[index]))) {
      return NextResponse.json({ error: "This final work record is outside your assigned data scope." }, { status: 403 });
    }
    if (records[index].documents.length >= 30) return NextResponse.json({ error: "A record may contain at most 30 documents." }, { status: 400 });
    let document: FinalWorkDocument;
    try {
      document = await storeWorkDocument(file, kind, photoPhase === "before" || photoPhase === "after" ? photoPhase : undefined);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "The file could not be validated." }, { status: 400 });
    }
    try {
      records[index] = { ...records[index], documents: [...records[index].documents, document], updatedAt: new Date().toISOString() };
      writeRecords("final-work-records.json", records);
    } catch (error) {
      await removeWorkDocument(document.storageKey);
      throw error;
    }
    return NextResponse.json(publicWorkDocument(document), { status: 201 });
  } catch (error) {
    console.error("Final work document upload error:", error);
    return NextResponse.json({ error: "The document could not be stored." }, { status: 500 });
  }
}
