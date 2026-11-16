import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { CRM_SALES_CATEGORIES, CRM_SALES_SECTIONS, type CrmSalesCategory, type CrmSalesRecord } from "@/lib/crm-sales-types";

type CrmSalesInput = {
  id?: unknown;
  category?: unknown;
  values?: unknown;
};

function isInput(value: unknown): value is CrmSalesInput {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isCategory(value: unknown): value is CrmSalesCategory {
  return typeof value === "string" && CRM_SALES_CATEGORIES.includes(value as CrmSalesCategory);
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateInput(input: CrmSalesInput): { category: CrmSalesCategory; values: Record<string, string> } | string {
  if (!isCategory(input.category)) return "Choose a valid CRM & Sales section.";
  if (!input.values || typeof input.values !== "object" || Array.isArray(input.values)) return "Enter valid record details.";

  const section = CRM_SALES_SECTIONS[input.category];
  const incoming = input.values as Record<string, unknown>;
  const allowedFields = new Set(section.fields.map((field) => field.key));
  if (Object.keys(incoming).some((key) => !allowedFields.has(key))) return "The record contains unsupported fields.";
  const values: Record<string, string> = {};

  for (const field of section.fields) {
    const rawValue = incoming[field.key];
    if (rawValue !== undefined && typeof rawValue !== "string" && typeof rawValue !== "number") {
      return `${field.label} must be text.`;
    }
    const value = rawValue === undefined ? "" : String(rawValue).trim();
    if (field.required && !value) return `${field.label} is required.`;
    if (field.type === "select" && value && !field.options?.includes(value)) return `Choose a valid ${field.label.toLowerCase()}.`;
    if (field.type === "date" && value && !isValidDate(value)) return `Enter a valid ${field.label.toLowerCase()}.`;
    if (field.type === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `Enter a valid ${field.label.toLowerCase()}.`;
    if (field.type === "number" && value && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
      return `${field.label} must be a non-negative number.`;
    }
    if (field.key === "probability" && value && Number(value) > 100) return "Win probability cannot exceed 100 percent.";
    if (field.key === "commissionRate" && value && Number(value) > 100) return "Commission rate cannot exceed 100 percent.";
    values[field.key] = value;
  }

  if (input.category === "leads" && values.lastContactDate && values.nextFollowUp && values.nextFollowUp < values.lastContactDate) {
    return "Next follow-up cannot be before the last contact date.";
  }
  if (input.category === "tenders" && values.publishDate && values.submissionDeadline && values.submissionDeadline < values.publishDate) {
    return "Submission deadline cannot be before the publish date.";
  }
  if (input.category === "partners" && Number(values.commissionPaid || 0) > Number(values.commissionEarned || 0)) {
    return "Commission paid cannot exceed commission earned.";
  }
  if (input.category === "tenders" && values.orderStatus === "Converted" && !values.orderReference) {
    return "Enter the sales order reference for a converted tender.";
  }

  return { category: input.category, values };
}

export async function GET() {
  try {
    return NextResponse.json(readRecords<CrmSalesRecord>("crm-sales-records.json"));
  } catch (error) {
    console.error("CRM & Sales GET error:", error);
    return NextResponse.json({ error: "CRM & Sales records could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    if (!isInput(body)) return NextResponse.json({ error: "Enter a valid CRM & Sales record." }, { status: 400 });
    const validated = validateInput(body);
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });

    const records = readRecords<CrmSalesRecord>("crm-sales-records.json");
    const now = new Date().toISOString();
    const record: CrmSalesRecord = {
      id: records.reduce((highest, entry) => Math.max(highest, entry.id), 0) + 1,
      ...validated,
      createdAt: now,
      updatedAt: now,
    };
    records.unshift(record);
    writeRecords("crm-sales-records.json", records);
    return NextResponse.json(record, { status: 201 });
  } catch (error) {
    console.error("CRM & Sales POST error:", error);
    return NextResponse.json({ error: "CRM & Sales record could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const body: unknown = await request.json();
    if (!isInput(body)) return NextResponse.json({ error: "Enter a valid CRM & Sales record." }, { status: 400 });
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid CRM & Sales record ID is required." }, { status: 400 });
    const validated = validateInput(body);
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });

    const records = readRecords<CrmSalesRecord>("crm-sales-records.json");
    const index = records.findIndex((entry) => entry.id === id);
    if (index < 0) return NextResponse.json({ error: "CRM & Sales record was not found." }, { status: 404 });
    records[index] = { ...records[index], ...validated, updatedAt: new Date().toISOString() };
    writeRecords("crm-sales-records.json", records);
    return NextResponse.json(records[index]);
  } catch (error) {
    console.error("CRM & Sales PUT error:", error);
    return NextResponse.json({ error: "CRM & Sales record could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const body: unknown = await request.json();
    if (!isInput(body)) return NextResponse.json({ error: "Enter a valid CRM & Sales record ID." }, { status: 400 });
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid CRM & Sales record ID is required." }, { status: 400 });
    const records = readRecords<CrmSalesRecord>("crm-sales-records.json");
    const updatedRecords = records.filter((entry) => entry.id !== id);
    if (updatedRecords.length === records.length) return NextResponse.json({ error: "CRM & Sales record was not found." }, { status: 404 });
    writeRecords("crm-sales-records.json", updatedRecords);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("CRM & Sales DELETE error:", error);
    return NextResponse.json({ error: "CRM & Sales record could not be deleted." }, { status: 500 });
  }
}
