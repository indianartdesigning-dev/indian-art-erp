import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { sessionFromRequest } from "@/lib/installation-auth";
import { randomUUID } from "crypto";
import { BANK_CONTACT_ROLES, CRM_SALES_CATEGORIES, CRM_SALES_SECTIONS, type BankContact, type CallingRemark, type CrmSalesCategory, type CrmSalesRecord } from "@/lib/crm-sales-types";

type CrmSalesInput = {
  id?: unknown;
  category?: unknown;
  values?: unknown;
  remarks?: unknown;
  newRemark?: unknown;
  contacts?: unknown;
  action?: unknown;
  contactId?: unknown;
};

const legacyBankFields = ["contactPerson", "designation", "phone", "email", "decisionRole", "relationshipStatus", "notes"];

function isBankContactRole(value: unknown): value is BankContact["role"] {
  return typeof value === "string" && BANK_CONTACT_ROLES.includes(value as BankContact["role"]);
}

function normalizeContacts(value: unknown): BankContact[] | string {
  if (!Array.isArray(value)) return "Contacts must be provided as a list.";
  const contacts: BankContact[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return "Enter valid contact details.";
    const raw = entry as Record<string, unknown>;
    if (!isBankContactRole(raw.role)) return "Choose a valid contact role.";
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    const phone = typeof raw.phone === "string" ? raw.phone.trim() : "";
    const email = typeof raw.email === "string" ? raw.email.trim() : "";
    const customRoleLabel = typeof raw.customRoleLabel === "string" ? raw.customRoleLabel.trim() : "";
    if (!name && !phone) return "Each contact must include a name or mobile number.";
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid contact email.";
    if (raw.role === "Custom" && !customRoleLabel) return "Enter the custom contact role.";
    if (raw.status !== "current" && raw.status !== "transferred") return "Choose Current or Transferred for each contact.";
    const updatedAt = typeof raw.updatedAt === "string" && !Number.isNaN(Date.parse(raw.updatedAt))
      ? new Date(raw.updatedAt).toISOString()
      : new Date().toISOString();
    contacts.push({
      id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : randomUUID(),
      role: raw.role,
      ...(raw.role === "Custom" ? { customRoleLabel } : {}),
      name,
      phone,
      ...(email ? { email } : {}),
      status: raw.status,
      ...(typeof raw.transferNote === "string" && raw.transferNote.trim() ? { transferNote: raw.transferNote.trim() } : {}),
      updatedAt,
    });
  }
  return contacts;
}

function legacyBankContacts(values: Record<string, unknown>, recordId: string = randomUUID(), updatedAt = new Date().toISOString()): BankContact[] {
  const name = typeof values.contactPerson === "string" ? values.contactPerson.trim() : "";
  const phone = typeof values.phone === "string" ? values.phone.trim() : "";
  if (!name && !phone) return [];
  const designation = typeof values.designation === "string" ? values.designation.trim() : "";
  const role = BANK_CONTACT_ROLES.find((candidate) => candidate.toLowerCase() === designation.toLowerCase());
  const email = typeof values.email === "string" ? values.email.trim() : "";
  return [{
    id: `legacy-${recordId}`,
    role: role ?? "Custom",
    ...(!role && designation ? { customRoleLabel: designation } : !role ? { customRoleLabel: "Contact" } : {}),
    name,
    phone,
    ...(email ? { email } : {}),
    status: "current",
    updatedAt,
  }];
}

function normalizeStoredBankRecord(record: CrmSalesRecord): CrmSalesRecord {
  if (record.category !== "bank-contacts") return record;
  const oldValues = record.values as Record<string, unknown>;
  const values = Object.fromEntries(CRM_SALES_SECTIONS["bank-contacts"].fields.map((field) => [
    field.key,
    typeof oldValues[field.key] === "string" ? oldValues[field.key] as string : "",
  ]));
  const existingContacts = Array.isArray(record.contacts)
    ? record.contacts
    : legacyBankContacts(oldValues, String(record.id), record.updatedAt || record.createdAt);
  return { ...record, values, contacts: existingContacts };
}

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

function normalizeRemarks(value: unknown): CallingRemark[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const remark = entry as Record<string, unknown>;
    if (typeof remark.text !== "string" || !remark.text.trim()) return [];
    if (typeof remark.at !== "string" || typeof remark.callerName !== "string") return [];
    return [{
      id: typeof remark.id === "string" && remark.id ? remark.id : randomUUID(),
      at: remark.at,
      callerName: remark.callerName.trim() || "Staff",
      text: remark.text.trim(),
    }];
  }).sort((a, b) => a.at.localeCompare(b.at));
}

function validateInput(input: CrmSalesInput): { category: CrmSalesCategory; values: Record<string, string>; contacts?: BankContact[] } | string {
  if (!isCategory(input.category)) return "Choose a valid CRM & Sales section.";
  if (!input.values || typeof input.values !== "object" || Array.isArray(input.values)) return "Enter valid record details.";

  const section = CRM_SALES_SECTIONS[input.category];
  const incoming = input.values as Record<string, unknown>;
  const allowedFields = new Set(section.fields.map((field) => field.key));
  if (input.category === "bank-contacts") legacyBankFields.forEach((key) => allowedFields.add(key));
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

  if (input.category === "tenders" && values.publishDate && values.submissionDeadline && values.submissionDeadline < values.publishDate) {
    return "Submission deadline cannot be before the publish date.";
  }
  if (input.category === "partners" && Number(values.commissionPaid || 0) > Number(values.commissionEarned || 0)) {
    return "Commission paid cannot exceed commission earned.";
  }
  if (input.category === "tenders" && values.orderStatus === "Converted" && !values.orderReference) {
    return "Enter the sales order reference for a converted tender.";
  }

  if (input.category === "bank-contacts") {
    const contacts = input.contacts === undefined ? legacyBankContacts(incoming) : normalizeContacts(input.contacts);
    if (typeof contacts === "string") return contacts;
    return { category: input.category, values, contacts };
  }
  return { category: input.category, values };
}

function normalizedKey(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function syncCallingContacts(): { records: CrmSalesRecord[]; addedBranches: number; addedContacts: number } {
  const records = readRecords<CrmSalesRecord>("crm-sales-records.json").map(normalizeStoredBankRecord);
  const bankRecords = records.filter((record) => record.category === "bank-contacts");
  let addedBranches = 0;
  let addedContacts = 0;
  let changed = false;
  const now = new Date().toISOString();

  for (const callingRecord of records.filter((record) => record.category === "leads")) {
    const bankName = callingRecord.values.clientName?.trim() ?? "";
    const branchName = callingRecord.values.branch?.trim() ?? "";
    if (!bankName || !branchName) continue;

    let branch = bankRecords.find((record) =>
      normalizedKey(record.values.bankName ?? "") === normalizedKey(bankName)
      && normalizedKey(record.values.branchName ?? "") === normalizedKey(branchName)
      && (!record.values.city || !callingRecord.values.cityDistrict
        || normalizedKey(record.values.city) === normalizedKey(callingRecord.values.cityDistrict)),
    );
    let branchChanged = false;
    if (!branch) {
      branch = {
        id: Math.max(0, ...records.map((record) => record.id)) + 1,
        category: "bank-contacts",
        values: {
          bankName,
          state: callingRecord.values.state ?? "",
          city: callingRecord.values.cityDistrict ?? "",
          branchName,
          branchCode: "",
          address: "",
        },
        contacts: [],
        createdAt: now,
        updatedAt: now,
      };
      records.unshift(branch);
      bankRecords.push(branch);
      addedBranches += 1;
      changed = true;
      branchChanged = true;
    } else {
      if (!branch.values.state && callingRecord.values.state) {
        branch.values.state = callingRecord.values.state;
        changed = true;
        branchChanged = true;
      }
      if (!branch.values.city && callingRecord.values.cityDistrict) {
        branch.values.city = callingRecord.values.cityDistrict;
        changed = true;
        branchChanged = true;
      }
    }

    const candidates: Array<{ role: BankContact["role"]; name: string; phone: string }> = [
      { role: "Landlord", name: callingRecord.values.landlordName ?? "", phone: callingRecord.values.landlordPhone ?? "" },
      { role: "Branch Manager", name: callingRecord.values.bmName ?? "", phone: callingRecord.values.bmPhone ?? "" },
    ];
    for (const candidate of candidates) {
      const name = candidate.name.trim();
      const phone = candidate.phone.trim();
      if (!name && !phone) continue;
      const currentContacts = branch.contacts ?? [];
      const phoneKey = phone.replace(/\D/g, "");
      const duplicate = currentContacts.some((contact) =>
        contact.role === candidate.role
        && (phoneKey
          ? contact.phone.replace(/\D/g, "") === phoneKey
          : Boolean(name) && normalizedKey(contact.name) === normalizedKey(name)),
      );
      if (duplicate) continue;
      currentContacts.push({
        id: randomUUID(),
        role: candidate.role,
        name,
        phone,
        status: "current",
        updatedAt: now,
      });
      branch.contacts = currentContacts;
      addedContacts += 1;
      changed = true;
      branchChanged = true;
    }
    if (branchChanged) branch.updatedAt = now;
  }

  if (changed) {
    writeRecords("crm-sales-records.json", records);
    return { records: bankRecords, addedBranches, addedContacts };
  }
  return { records: bankRecords, addedBranches, addedContacts };
}

export async function GET() {
  try {
    return NextResponse.json(readRecords<CrmSalesRecord>("crm-sales-records.json").map(normalizeStoredBankRecord));
  } catch (error) {
    console.error("CRM & Sales GET error:", error);
    return NextResponse.json({ error: "CRM & Sales records could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    if (!isInput(body)) return NextResponse.json({ error: "Enter a valid CRM & Sales record." }, { status: 400 });
    if (body.action === "sync-calling") {
      const result = syncCallingContacts();
      return NextResponse.json(result);
    }
    const validated = validateInput(body);
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });

    const records = readRecords<CrmSalesRecord>("crm-sales-records.json");
    const now = new Date().toISOString();
    const session = sessionFromRequest(request);
    const callerName = session?.name?.trim() || "Staff";
    const remarks = normalizeRemarks(body.remarks);
    if (typeof body.newRemark === "string" && body.newRemark.trim()) {
      remarks.push({ id: randomUUID(), at: now, callerName, text: body.newRemark.trim() });
    }
    const record: CrmSalesRecord = {
      id: records.reduce((highest, entry) => Math.max(highest, entry.id), 0) + 1,
      ...validated,
      ...(validated.category === "leads" ? { remarks } : {}),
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
    if (body.action === "mark-transferred") {
      if (typeof body.contactId !== "string" || !body.contactId) return NextResponse.json({ error: "A valid contact ID is required." }, { status: 400 });
      const records = readRecords<CrmSalesRecord>("crm-sales-records.json").map(normalizeStoredBankRecord);
      const record = records.find((entry) => entry.id === id && entry.category === "bank-contacts");
      if (!record) return NextResponse.json({ error: "Bank branch was not found." }, { status: 404 });
      const contact = record.contacts?.find((entry) => entry.id === body.contactId);
      if (!contact) return NextResponse.json({ error: "Branch contact was not found." }, { status: 404 });
      const now = new Date();
      contact.status = "transferred";
      contact.transferNote ||= `Transferred ${now.toLocaleDateString("en-GB", { month: "short", year: "numeric" })}`;
      contact.updatedAt = now.toISOString();
      record.updatedAt = now.toISOString();
      writeRecords("crm-sales-records.json", records);
      return NextResponse.json(record);
    }
    const validated = validateInput(body);
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });

    const records = readRecords<CrmSalesRecord>("crm-sales-records.json");
    const index = records.findIndex((entry) => entry.id === id);
    if (index < 0) return NextResponse.json({ error: "CRM & Sales record was not found." }, { status: 404 });
    const now = new Date().toISOString();
    const session = sessionFromRequest(request);
    const callerName = session?.name?.trim() || "Staff";
    const remarks = normalizeRemarks(body.remarks ?? records[index].remarks);
    if (typeof body.newRemark === "string" && body.newRemark.trim()) {
      remarks.push({ id: randomUUID(), at: now, callerName, text: body.newRemark.trim() });
    }
    records[index] = {
      ...records[index],
      ...validated,
      ...(validated.category === "leads" ? { remarks: remarks.sort((a, b) => a.at.localeCompare(b.at)) } : {}),
      updatedAt: now,
    };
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
