import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import {
  SERVICE_CATEGORIES,
  SERVICE_PRIORITIES,
  SERVICE_STATUSES,
  type ServiceCategory,
  type ServicePriority,
  type ServiceStatus,
  type ServiceTicket,
} from "@/lib/types/service-ticket";

type TicketInput = Partial<ServiceTicket>;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function adminOnly(request: Request, write = false) {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to access service tickets." }, { status: 401 });
  if (session.role !== "admin") return NextResponse.json({ error: "Administrator access is required to manage service tickets." }, { status: 403 });
  if (write && !isSameOriginRequest(request)) return NextResponse.json({ error: "Service ticket changes must come from this application." }, { status: 403 });
  return null;
}

function validate(input: TicketInput): Omit<ServiceTicket, "id" | "ticketNumber" | "createdAt" | "updatedAt"> | string {
  if (!SERVICE_CATEGORIES.includes(input.category as ServiceCategory)) return "Choose a valid service category.";
  if (!SERVICE_PRIORITIES.includes(input.priority as ServicePriority)) return "Choose a valid priority.";
  if (!SERVICE_STATUSES.includes(input.status as ServiceStatus)) return "Choose a valid ticket status.";

  const textFields = [
    "customerName", "bankName", "branchName", "assetId", "contactName",
    "contactPhone", "contactEmail", "issueDescription", "assignedTechnician",
    "resolvedAt", "resolutionNotes", "sparePart", "oldSerialNumber", "replacementSerialNumber",
  ] as const;
  for (const key of textFields) {
    const value = input[key];
    if (value !== undefined && typeof value !== "string") return "Ticket details must be text.";
    if ((value ?? "").length > (key === "issueDescription" || key === "resolutionNotes" ? 5000 : 240)) {
      return "One or more ticket fields exceed the allowed length.";
    }
  }
  for (const key of ["openedAt"] as const) {
    if (typeof input[key] !== "string" || !isDate(input[key])) return "Enter a valid ticket date.";
  }
  if (!String(input.customerName ?? "").trim()) return "Customer or organization name is required.";
  if (!String(input.contactName ?? "").trim()) return "Customer contact name is required.";
  if (!String(input.contactPhone ?? "").trim()) return "Customer contact phone is required.";
  if (!String(input.issueDescription ?? "").trim()) return "Issue description is required.";
  if (input.resolvedAt && !isDate(input.resolvedAt)) return "Enter a valid resolution date.";
  if (input.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.contactEmail)) return "Enter a valid customer email address.";
  if (input.warrantyStatus !== "Unknown" && input.warrantyStatus !== "In Warranty" && input.warrantyStatus !== "Out of Warranty") {
    return "Choose a valid warranty status.";
  }
  if (input.status === "Resolved" && !String(input.resolutionNotes ?? "").trim()) return "Add resolution notes before resolving a ticket.";
  if (input.category === "Spare Replacement" && !String(input.sparePart ?? "").trim()) return "Specify the spare or component being replaced.";

  const openedAt = input.openedAt as string;
  const targetResponseAt = new Date(`${openedAt}T00:00:00.000Z`);
  targetResponseAt.setUTCHours(targetResponseAt.getUTCHours() + (input.priority === "Critical" ? 24 : 48));
  const resolvedAt = String(input.resolvedAt ?? "");

  return {
    category: input.category as ServiceCategory,
    priority: input.priority as ServicePriority,
    status: input.status as ServiceStatus,
    customerName: String(input.customerName ?? "").trim(),
    bankName: String(input.bankName ?? "").trim(),
    branchName: String(input.branchName ?? "").trim(),
    assetId: String(input.assetId ?? "").trim(),
    contactName: String(input.contactName ?? "").trim(),
    contactPhone: String(input.contactPhone ?? "").trim(),
    contactEmail: String(input.contactEmail ?? "").trim(),
    issueDescription: String(input.issueDescription ?? "").trim(),
    assignedTechnician: String(input.assignedTechnician ?? "").trim(),
    openedAt,
    targetResponseAt: targetResponseAt.toISOString(),
    resolvedAt,
    resolutionNotes: String(input.resolutionNotes ?? "").trim(),
    sparePart: String(input.sparePart ?? "").trim(),
    oldSerialNumber: String(input.oldSerialNumber ?? "").trim(),
    replacementSerialNumber: String(input.replacementSerialNumber ?? "").trim(),
    warrantyStatus: input.warrantyStatus as ServiceTicket["warrantyStatus"],
  };
}

export async function GET(request: Request) {
  const accessError = adminOnly(request);
  if (accessError) return accessError;
  try {
    return NextResponse.json(readRecords<ServiceTicket>("service-tickets.json"));
  } catch (error) {
    console.error("Service tickets GET error:", error);
    return NextResponse.json({ error: "Service tickets could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const accessError = adminOnly(request, true);
  if (accessError) return accessError;
  try {
    const body: unknown = await request.json();
    if (!isObject(body)) return NextResponse.json({ error: "Enter a valid service ticket." }, { status: 400 });
    const validated = validate(body as TicketInput);
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });
    const tickets = readRecords<ServiceTicket>("service-tickets.json");
    const datePart = validated.openedAt.slice(2, 4);
    const serial = tickets.reduce((highest, ticket) => {
      const match = ticket.ticketNumber.match(new RegExp(`^SRV-${datePart}-(\\d+)$`));
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0) + 1;
    const now = new Date().toISOString();
    const ticket: ServiceTicket = {
      id: randomUUID(),
      ticketNumber: `SRV-${datePart}-${String(serial).padStart(4, "0")}`,
      ...validated,
      createdAt: now,
      updatedAt: now,
    };
    tickets.unshift(ticket);
    writeRecords("service-tickets.json", tickets);
    return NextResponse.json(ticket, { status: 201 });
  } catch (error) {
    console.error("Service tickets POST error:", error);
    return NextResponse.json({ error: "Service ticket could not be created." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const accessError = adminOnly(request, true);
  if (accessError) return accessError;
  try {
    const body: unknown = await request.json();
    if (!isObject(body) || typeof body.id !== "string") return NextResponse.json({ error: "A valid service ticket ID is required." }, { status: 400 });
    const validated = validate(body as TicketInput);
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });
    const tickets = readRecords<ServiceTicket>("service-tickets.json");
    const index = tickets.findIndex((ticket) => ticket.id === body.id);
    if (index < 0) return NextResponse.json({ error: "Service ticket was not found." }, { status: 404 });
    tickets[index] = { ...tickets[index], ...validated, updatedAt: new Date().toISOString() };
    writeRecords("service-tickets.json", tickets);
    return NextResponse.json(tickets[index]);
  } catch (error) {
    console.error("Service tickets PUT error:", error);
    return NextResponse.json({ error: "Service ticket could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const accessError = adminOnly(request, true);
  if (accessError) return accessError;
  try {
    const body: unknown = await request.json();
    if (!isObject(body) || typeof body.id !== "string" || !body.id) return NextResponse.json({ error: "A valid service ticket ID is required." }, { status: 400 });
    const tickets = readRecords<ServiceTicket>("service-tickets.json");
    const remaining = tickets.filter((ticket) => ticket.id !== body.id);
    if (remaining.length === tickets.length) return NextResponse.json({ error: "Service ticket was not found." }, { status: 404 });
    writeRecords("service-tickets.json", remaining);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Service tickets DELETE error:", error);
    return NextResponse.json({ error: "Service ticket could not be deleted." }, { status: 500 });
  }
}
