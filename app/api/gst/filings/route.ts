import { NextResponse } from "next/server";
import { financialYearRange } from "@/lib/accounting-math";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { readCompanies } from "@/lib/company-data";

type ReturnType = "GSTR-1" | "GSTR-2B" | "GSTR-3B";
type FilingStatus = "Not Filed" | "Filed" | "Not Reconciled" | "Reconciled";
type FilingRecord = {
  id: number;
  companyId: number;
  financialYear: string;
  month: number;
  returnType: ReturnType;
  status: FilingStatus;
  arn: string;
  filedAt: string;
  receiptName: string;
  receiptType: string;
  receiptData: string;
  receiptUploadedAt: string;
  updatedAt: string;
};

type FilingScope = {
  companyId: number;
  financialYear: string;
  month: number;
  returnType: ReturnType;
};

const returnTypes: ReturnType[] = ["GSTR-1", "GSTR-2B", "GSTR-3B"];
const allowedReceiptTypes = new Set(["application/pdf", "image/jpeg", "image/png"]);
const maxReceiptSize = 3_000_000;

function isReturnType(value: unknown): value is ReturnType {
  return typeof value === "string" && returnTypes.includes(value as ReturnType);
}

function validScope(input: { companyId?: unknown; financialYear?: unknown; month?: unknown; returnType?: unknown }): FilingScope | null {
  const companyId = Number(input.companyId);
  const financialYear = String(input.financialYear ?? "").trim();
  const month = Number(input.month);
  if (!Number.isInteger(companyId) || companyId <= 0 || !financialYearRange(financialYear) || !Number.isInteger(month) || month < 1 || month > 12 || !isReturnType(input.returnType)) {
    return null;
  }
  return { companyId, financialYear, month, returnType: input.returnType };
}

function upsertRecord(records: FilingRecord[], scope: FilingScope, changes: Partial<FilingRecord>) {
  const index = records.findIndex((record) =>
    record.companyId === scope.companyId
    && record.financialYear === scope.financialYear
    && record.month === scope.month
    && record.returnType === scope.returnType,
  );
  const existing = index >= 0 ? records[index] : null;
  const status = existing?.status ?? (scope.returnType === "GSTR-2B" ? "Not Reconciled" : "Not Filed");
  const saved: FilingRecord = {
    id: existing?.id ?? Math.max(0, ...records.map((record) => record.id)) + 1,
    companyId: scope.companyId,
    financialYear: scope.financialYear,
    month: scope.month,
    returnType: scope.returnType,
    status,
    arn: "",
    filedAt: "",
    receiptName: "",
    receiptType: "",
    receiptData: "",
    receiptUploadedAt: "",
    updatedAt: new Date().toISOString(),
    ...existing,
    ...changes,
  };
  if (index >= 0) records[index] = saved;
  else records.unshift(saved);
  return saved;
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const financialYear = params.get("financialYear") ?? "";
    if (!financialYearRange(financialYear)) {
      return NextResponse.json({ error: "A valid financial year is required." }, { status: 400 });
    }
    const requestedCompanyId = params.get("companyId");
    const companyId = requestedCompanyId ? Number(requestedCompanyId) : null;
    if (requestedCompanyId && (!Number.isInteger(companyId) || Number(companyId) <= 0)) {
      return NextResponse.json({ error: "Company ID must be a positive integer." }, { status: 400 });
    }

    const records = readRecords<FilingRecord>("gst-return-filings.json")
      .filter((record) => record.financialYear === financialYear && (companyId === null || record.companyId === companyId))
      .map((record) => ({ ...record, receiptData: undefined }));
    return NextResponse.json(records);
  } catch (error) {
    console.error("GST filings GET error:", error);
    return NextResponse.json({ error: "GST return filing records could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") ?? "";
    const isMultipart = contentType.includes("multipart/form-data");
    const contentLength = Number(request.headers.get("content-length"));
    if (isMultipart && Number.isFinite(contentLength) && contentLength > maxReceiptSize + 64_000) {
      return NextResponse.json({ error: "Receipt uploads must be 3 MB or smaller." }, { status: 413 });
    }
    let input: { companyId?: unknown; financialYear?: unknown; month?: unknown; returnType?: unknown };
    let changes: Partial<FilingRecord> = {};

    if (isMultipart) {
      const formData = await request.formData();
      input = {
        companyId: formData.get("companyId"),
        financialYear: formData.get("financialYear"),
        month: formData.get("month"),
        returnType: formData.get("returnType"),
      };
      const arn = String(formData.get("arn") ?? "").trim();
      if (arn.length > 100) return NextResponse.json({ error: "ARN must be 100 characters or fewer." }, { status: 400 });
      changes = { arn };
      const receipt = formData.get("receipt");
      if (receipt !== null) {
        if (!(receipt instanceof File) || receipt.size === 0) {
          return NextResponse.json({ error: "Choose a valid receipt file." }, { status: 400 });
        }
        if (receipt.size > maxReceiptSize) {
          return NextResponse.json({ error: "Receipt files must be 3 MB or smaller." }, { status: 413 });
        }
        if (!allowedReceiptTypes.has(receipt.type)) {
          return NextResponse.json({ error: "Receipt must be a PDF, PNG, or JPEG file." }, { status: 400 });
        }
        const safeName = receipt.name.replace(/[^\w.-]/g, "_").slice(0, 120) || "gst-receipt";
        changes = {
          ...changes,
          receiptName: safeName,
          receiptType: receipt.type,
          receiptData: Buffer.from(await receipt.arrayBuffer()).toString("base64"),
          receiptUploadedAt: new Date().toISOString(),
        };
      }
    } else {
      const data: unknown = await request.json();
      if (typeof data !== "object" || data === null) {
        return NextResponse.json({ error: "Return filing details are required." }, { status: 400 });
      }
      const body = data as Record<string, unknown>;
      input = body;
      if (typeof body.arn === "string" && body.arn.trim().length > 100) {
        return NextResponse.json({ error: "ARN must be 100 characters or fewer." }, { status: 400 });
      }
      const status = body.status;
      const allowedStatuses = input.returnType === "GSTR-2B" ? ["Not Reconciled", "Reconciled"] : ["Not Filed", "Filed"];
      if (typeof status !== "string" || !allowedStatuses.includes(status)) {
        return NextResponse.json({ error: "Select a valid return status." }, { status: 400 });
      }
      changes = {
        status: status as FilingStatus,
        ...(typeof body.arn === "string" ? { arn: body.arn.trim() } : {}),
        ...(status === "Filed" ? { filedAt: new Date().toISOString() } : status === "Not Filed" ? { filedAt: "" } : {}),
      };
    }

    const scope = validScope(input);
    if (!scope) return NextResponse.json({ error: "Company, financial year, month, and return type are required." }, { status: 400 });
    if (!readCompanies().some((company) => company.id === scope.companyId)) {
      return NextResponse.json({ error: "The selected company was not found." }, { status: 404 });
    }

    if (isMultipart && (changes.receiptData || changes.arn)) {
      changes.status = scope.returnType === "GSTR-2B" ? "Reconciled" : "Filed";
      if (changes.status === "Filed") changes.filedAt = new Date().toISOString();
    }

    const records = readRecords<FilingRecord>("gst-return-filings.json");
    const saved = upsertRecord(records, scope, changes);
    writeRecords("gst-return-filings.json", records);
    return NextResponse.json({ ...saved, receiptData: undefined });
  } catch (error) {
    console.error("GST filing POST error:", error);
    return NextResponse.json({ error: "GST return filing details could not be saved." }, { status: 500 });
  }
}
