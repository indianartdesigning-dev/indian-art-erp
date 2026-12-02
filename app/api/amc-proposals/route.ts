import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import type {
  AmcProposal,
  GsbProposalRate,
  GsbProposalValues,
  LedProposalScheduleRow,
  LedProposalValues,
} from "@/lib/types/amc-proposal";

const dataDirectory = path.join(process.cwd(), "data");
const dataFile = path.join(dataDirectory, "amc-proposals.json");
const maxRateRows = 50;

class ProposalValidationError extends Error {}
type NormalizedProposalInput =
  | { companyId: number; templateId: "gsb"; values: GsbProposalValues }
  | { companyId: number; templateId: "digital-led"; values: LedProposalValues };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requiredText(value: unknown, label: string, maxLength = 4000): string {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new ProposalValidationError(`${label} is required and must be ${maxLength} characters or fewer.`);
  }
  return value.trim();
}

function optionalText(value: unknown, label: string, maxLength = 4000): string {
  if (typeof value !== "string" || value.length > maxLength) {
    throw new ProposalValidationError(`${label} must be ${maxLength} characters or fewer.`);
  }
  return value.trim();
}

function normalizeGsbValues(value: unknown): GsbProposalValues {
  if (!isRecord(value) || !Array.isArray(value.rates) || value.rates.length < 1 || value.rates.length > maxRateRows) {
    throw new ProposalValidationError(`The GSB proposal must include between 1 and ${maxRateRows} rate rows.`);
  }
  const rates: GsbProposalRate[] = value.rates.map((item, index) => {
    if (!isRecord(item)) throw new ProposalValidationError(`Rate row ${index + 1} is invalid.`);
    return {
      id: optionalText(item.id, `Rate row ${index + 1} ID`, 100) || randomUUID(),
      srNo: requiredText(item.srNo, `Rate row ${index + 1} number`, 50),
      description: requiredText(item.description, `Rate row ${index + 1} description`),
      unit: requiredText(item.unit, `Rate row ${index + 1} unit`, 100),
      rate: requiredText(item.rate, `Rate row ${index + 1} rate`, 100),
    };
  });
  return {
    issuerAddress: requiredText(value.issuerAddress, "Issuing office", 500),
    bankName: requiredText(value.bankName, "Bank / client name", 200),
    officeAddress: requiredText(value.officeAddress, "Office / circle address", 500),
    date: requiredText(value.date, "Proposal date", 100),
    earlierCircle: requiredText(value.earlierCircle, "Earlier work order reference", 500),
    earlierOrderDate: requiredText(value.earlierOrderDate, "Earlier work order date", 100),
    rates,
  };
}

function normalizeLedValues(value: unknown): LedProposalValues {
  if (!isRecord(value) || !Array.isArray(value.schedule) || value.schedule.length < 1 || value.schedule.length > maxRateRows) {
    throw new ProposalValidationError(`The LED proposal must include between 1 and ${maxRateRows} schedule rows.`);
  }
  const schedule: LedProposalScheduleRow[] = value.schedule.map((item, index) => {
    if (!isRecord(item)) throw new ProposalValidationError(`Schedule row ${index + 1} is invalid.`);
    return {
      id: optionalText(item.id, `Schedule row ${index + 1} ID`, 100) || randomUUID(),
      year: requiredText(item.year, `Schedule row ${index + 1} year`, 100),
      rate: requiredText(item.rate, `Schedule row ${index + 1} rate`, 100),
      charge: requiredText(item.charge, `Schedule row ${index + 1} charge`, 100),
    };
  });
  return {
    issuerAddress: requiredText(value.issuerAddress, "Issuing office", 500),
    refNo: requiredText(value.refNo, "Reference number", 100),
    date: requiredText(value.date, "Proposal date", 100),
    recipientDesignation: requiredText(value.recipientDesignation, "Recipient designation", 300),
    bankName: requiredText(value.bankName, "Bank / client name", 200),
    officeBranch: requiredText(value.officeBranch, "Office / branch", 300),
    screenTitle: requiredText(value.screenTitle, "Screen title", 300),
    subject: requiredText(value.subject, "Subject", 1000),
    originalRef: requiredText(value.originalRef, "Original quotation reference", 100),
    originalDate: requiredText(value.originalDate, "Original quotation date", 100),
    schedule,
  };
}

function normalizeProposalInput(value: unknown): NormalizedProposalInput {
  if (!isRecord(value)) throw new ProposalValidationError("Enter a valid AMC proposal.");
  const companyId = Number(value.companyId);
  if (!Number.isInteger(companyId) || companyId <= 0) throw new ProposalValidationError("Choose a valid company profile.");
  if (value.templateId === "gsb") {
    return { companyId, templateId: "gsb", values: normalizeGsbValues(value.values) };
  }
  if (value.templateId === "digital-led") {
    return { companyId, templateId: "digital-led", values: normalizeLedValues(value.values) };
  }
  throw new ProposalValidationError("Choose a valid AMC proposal template.");
}

function isSavedProposal(value: unknown): value is AmcProposal {
  if (!isRecord(value)
    || typeof value.id !== "string"
    || !value.id.trim()
    || typeof value.createdAt !== "string"
    || Number.isNaN(Date.parse(value.createdAt))
    || typeof value.updatedAt !== "string"
    || Number.isNaN(Date.parse(value.updatedAt))) return false;
  try {
    normalizeProposalInput(value);
    return true;
  } catch {
    return false;
  }
}

function readProposals(): AmcProposal[] {
  if (!fs.existsSync(dataDirectory)) fs.mkdirSync(dataDirectory, { recursive: true });
  if (!fs.existsSync(dataFile)) fs.writeFileSync(dataFile, "[]\n", "utf-8");
  const parsed: unknown = JSON.parse(fs.readFileSync(dataFile, "utf-8"));
  if (!Array.isArray(parsed)) throw new Error("AMC proposal data must contain an array.");
  if (!parsed.every(isSavedProposal)) throw new Error("AMC proposal data contains an invalid saved proposal.");
  return parsed;
}

function writeProposals(proposals: AmcProposal[]) {
  if (!fs.existsSync(dataDirectory)) fs.mkdirSync(dataDirectory, { recursive: true });
  const temporaryFile = `${dataFile}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, `${JSON.stringify(proposals, null, 2)}\n`, "utf-8");
  fs.renameSync(temporaryFile, dataFile);
}

export async function GET() {
  try {
    return NextResponse.json(readProposals());
  } catch (error) {
    console.error("AMC proposals GET error:", error);
    return NextResponse.json({ error: "Saved AMC proposals could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const normalized = normalizeProposalInput(body);
    const now = new Date().toISOString();
    const proposal: AmcProposal = {
      ...normalized,
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    const proposals = readProposals();
    proposals.unshift(proposal);
    writeProposals(proposals);
    return NextResponse.json(proposal, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    if (error instanceof ProposalValidationError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("AMC proposals POST error:", error);
    return NextResponse.json({ error: "AMC proposal could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const body: unknown = await request.json();
    if (!isRecord(body) || typeof body.id !== "string" || !body.id.trim()) {
      return NextResponse.json({ error: "A saved AMC proposal ID is required." }, { status: 400 });
    }
    const normalized = normalizeProposalInput(body);
    const proposals = readProposals();
    const existing = proposals.find((proposal) => proposal.id === body.id);
    if (!existing) return NextResponse.json({ error: "Saved AMC proposal was not found." }, { status: 404 });
    const updated: AmcProposal = {
      ...normalized,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    writeProposals(proposals.map((proposal) => proposal.id === updated.id ? updated : proposal));
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof ProposalValidationError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    console.error("AMC proposals PUT error:", error);
    return NextResponse.json({ error: "AMC proposal could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const id = new URL(request.url).searchParams.get("id")?.trim();
    if (!id) return NextResponse.json({ error: "A saved AMC proposal ID is required." }, { status: 400 });
    const proposals = readProposals();
    const remaining = proposals.filter((proposal) => proposal.id !== id);
    if (remaining.length === proposals.length) return NextResponse.json({ error: "Saved AMC proposal was not found." }, { status: 404 });
    writeProposals(remaining);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("AMC proposals DELETE error:", error);
    return NextResponse.json({ error: "Saved AMC proposal could not be deleted." }, { status: 500 });
  }
}
