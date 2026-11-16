import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { HRM_CATEGORIES, HRM_SECTIONS, type HrmCategory, type HrmRecord } from "@/lib/hrm-types";

type HrmInput = {
  id?: unknown;
  category?: unknown;
  values?: unknown;
};

function isHrmInput(value: unknown): value is HrmInput {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isCategory(value: unknown): value is HrmCategory {
  return typeof value === "string" && HRM_CATEGORIES.includes(value as HrmCategory);
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validateInput(input: HrmInput): { category: HrmCategory; values: Record<string, string> } | string {
  if (!isCategory(input.category)) return "Choose a valid HRM section.";
  if (!input.values || typeof input.values !== "object" || Array.isArray(input.values)) return "Enter valid record details.";

  const section = HRM_SECTIONS[input.category];
  const values: Record<string, string> = {};
  const incoming = input.values as Record<string, unknown>;
  const allowedFields = new Set(section.fields.map((field) => field.key));
  if (Object.keys(incoming).some((key) => !allowedFields.has(key))) return "The record contains unsupported fields.";

  for (const field of section.fields) {
    const rawValue = incoming[field.key];
    if (rawValue !== undefined && typeof rawValue !== "string" && typeof rawValue !== "number") {
      return `${field.label} must be text.`;
    }
    const value = rawValue === undefined ? "" : String(rawValue).trim();
    if (field.required && !value) return `${field.label} is required.`;
    if (field.type === "select" && value && !field.options?.includes(value)) return `Choose a valid ${field.label.toLowerCase()}.`;
    if (field.type === "number" && value && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
      return `${field.label} must be a non-negative number.`;
    }
    if (field.type === "date" && value && !isValidDate(value)) return `Enter a valid ${field.label.toLowerCase()}.`;
    if (field.type === "month" && value && !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
      return `Enter a valid ${field.label.toLowerCase()}.`;
    }
    values[field.key] = value;
  }

  if (input.category === "attendance" && values.leaveFrom && values.leaveTo && values.leaveFrom > values.leaveTo) {
    return "Leave end date cannot be before leave start date.";
  }
  if (input.category === "hiring" && values.joiningDate && values.exitDate && values.exitDate < values.joiningDate) {
    return "Exit date cannot be before the joining date.";
  }

  return { category: input.category, values };
}

function hasDuplicateEmployeeId(records: HrmRecord[], category: HrmCategory, values: Record<string, string>, excludedId?: number) {
  if (category !== "employees") return false;
  const employeeId = values.employeeId.toLowerCase();
  return records.some((record) =>
    record.category === "employees"
    && record.id !== excludedId
    && record.values.employeeId.toLowerCase() === employeeId,
  );
}

export async function GET() {
  try {
    return NextResponse.json(readRecords<HrmRecord>("hrm-records.json"));
  } catch (error) {
    console.error("HRM GET error:", error);
    return NextResponse.json({ error: "HRM records could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    if (!isHrmInput(body)) return NextResponse.json({ error: "Enter a valid HRM record." }, { status: 400 });
    const input = body;
    const validated = validateInput(input);
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });

    const records = readRecords<HrmRecord>("hrm-records.json");
    if (hasDuplicateEmployeeId(records, validated.category, validated.values)) {
      return NextResponse.json({ error: "Employee ID is already in use." }, { status: 409 });
    }
    const now = new Date().toISOString();
    const record: HrmRecord = {
      id: records.reduce((highest, entry) => Math.max(highest, entry.id), 0) + 1,
      ...validated,
      createdAt: now,
      updatedAt: now,
    };
    records.unshift(record);
    writeRecords("hrm-records.json", records);
    return NextResponse.json(record, { status: 201 });
  } catch (error) {
    console.error("HRM POST error:", error);
    return NextResponse.json({ error: "HRM record could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const body: unknown = await request.json();
    if (!isHrmInput(body)) return NextResponse.json({ error: "Enter a valid HRM record." }, { status: 400 });
    const input = body;
    const id = Number(input.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid HRM record ID is required." }, { status: 400 });
    const validated = validateInput(input);
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });

    const records = readRecords<HrmRecord>("hrm-records.json");
    const index = records.findIndex((entry) => entry.id === id);
    if (index < 0) return NextResponse.json({ error: "HRM record was not found." }, { status: 404 });
    if (hasDuplicateEmployeeId(records, validated.category, validated.values, id)) {
      return NextResponse.json({ error: "Employee ID is already in use." }, { status: 409 });
    }
    const existing = records[index];
    records[index] = { ...existing, ...validated, updatedAt: new Date().toISOString() };
    writeRecords("hrm-records.json", records);
    return NextResponse.json(records[index]);
  } catch (error) {
    console.error("HRM PUT error:", error);
    return NextResponse.json({ error: "HRM record could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const body: unknown = await request.json();
    if (!isHrmInput(body)) return NextResponse.json({ error: "Enter a valid HRM record ID." }, { status: 400 });
    const input = body;
    const id = Number(input.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid HRM record ID is required." }, { status: 400 });
    const records = readRecords<HrmRecord>("hrm-records.json");
    const updatedRecords = records.filter((entry) => entry.id !== id);
    if (updatedRecords.length === records.length) return NextResponse.json({ error: "HRM record was not found." }, { status: 404 });
    writeRecords("hrm-records.json", updatedRecords);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("HRM DELETE error:", error);
    return NextResponse.json({ error: "HRM record could not be deleted." }, { status: 500 });
  }
}
