import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import type { PaymentFollowUp, PaymentFollowUpRemark } from "@/lib/accounting-types";

type PaymentFollowUpInput = {
  clientName?: unknown;
  contactNumber?: unknown;
  invoiceNumber?: unknown;
  totalAmount?: unknown;
  dueDate?: unknown;
  status?: unknown;
  paidDate?: unknown;
  paymentMode?: unknown;
  paymentReference?: unknown;
  remarks?: unknown;
  newRemark?: unknown;
};

type LegacyPaymentFollowUp = PaymentFollowUp & {
  contactNumber?: unknown;
  remarks?: unknown;
  remarksHistory?: unknown;
};

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validContactNumber(value: unknown): value is string {
  return typeof value === "string" && /^[+()\d\s.-]{5,30}$/.test(value.trim());
}

function normalizeFollowUp(entry: LegacyPaymentFollowUp): PaymentFollowUp {
  const createdAt = typeof entry.createdAt === "string" && !Number.isNaN(Date.parse(entry.createdAt))
    ? entry.createdAt
    : new Date().toISOString();
  const remarksHistory: PaymentFollowUpRemark[] = Array.isArray(entry.remarksHistory)
    ? entry.remarksHistory.flatMap((remark) => {
      if (typeof remark !== "object" || remark === null || !("text" in remark) || typeof remark.text !== "string" || !remark.text.trim()) return [];
      const timestamp = "createdAt" in remark && typeof remark.createdAt === "string" && !Number.isNaN(Date.parse(remark.createdAt))
        ? remark.createdAt
        : createdAt;
      return [{ text: remark.text, createdAt: timestamp }];
    })
    : [];
  if (typeof entry.remarks === "string" && entry.remarks.trim() && !remarksHistory.some((remark) => remark.text === entry.remarks)) {
    remarksHistory.unshift({ text: entry.remarks.trim(), createdAt });
  }
  return {
    id: entry.id,
    clientName: entry.clientName,
    contactNumber: typeof entry.contactNumber === "string" ? entry.contactNumber : "",
    invoiceNumber: entry.invoiceNumber,
    totalAmount: entry.totalAmount,
    dueDate: entry.dueDate,
    status: entry.status,
    ...(typeof entry.paidDate === "string" && isValidDate(entry.paidDate) ? { paidDate: entry.paidDate } : {}),
    ...(typeof entry.paymentMode === "string" && entry.paymentMode.trim() ? { paymentMode: entry.paymentMode } : {}),
    ...(typeof entry.paymentReference === "string" && entry.paymentReference ? { paymentReference: entry.paymentReference } : {}),
    remarksHistory,
    createdAt,
  };
}

function validatePaymentDetails(data: PaymentFollowUpInput) {
  if (data.paidDate !== undefined && data.paidDate !== "" && (typeof data.paidDate !== "string" || !isValidDate(data.paidDate))) {
    return "Enter a valid payment received date.";
  }
  if (data.paymentMode !== undefined && data.paymentMode !== "" && (typeof data.paymentMode !== "string" || data.paymentMode.length > 80)) {
    return "Choose a valid payment mode.";
  }
  if (data.paymentReference !== undefined && (typeof data.paymentReference !== "string" || data.paymentReference.length > 500)) {
    return "Payment details must be 500 characters or fewer.";
  }
  return null;
}

function paymentRemark(data: PaymentFollowUpInput) {
  if (typeof data.paidDate !== "string" || !isValidDate(data.paidDate) || typeof data.paymentMode !== "string" || !data.paymentMode.trim()) return null;
  const paidDate = new Date(`${data.paidDate}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const reference = typeof data.paymentReference === "string" && data.paymentReference.trim()
    ? ` (Reference: ${data.paymentReference.trim()})`
    : "";
  return `Marked Paid on ${paidDate} via ${data.paymentMode.trim()}${reference}`;
}

function validateNewFollowUp(data: PaymentFollowUpInput) {
  if (typeof data.clientName !== "string" || !data.clientName.trim() || data.clientName.length > 160) return "Enter a client name of 160 characters or fewer.";
  if (!validContactNumber(data.contactNumber)) return "Enter a valid client contact number.";
  if (typeof data.invoiceNumber !== "string" || !data.invoiceNumber.trim() || data.invoiceNumber.length > 80) return "Enter an invoice number of 80 characters or fewer.";
  const totalAmount = Number(data.totalAmount);
  if (!Number.isFinite(totalAmount) || Math.round(totalAmount * 100) / 100 <= 0) return "Enter a positive total amount.";
  if (typeof data.dueDate !== "string" || !isValidDate(data.dueDate)) return "Enter a valid due date.";
  if (data.status !== "Paid" && data.status !== "Unpaid") return "Choose Paid or Unpaid as the payment status.";
  if (data.remarks !== undefined && typeof data.remarks !== "string") return "Remarks must be text.";
  if (typeof data.remarks === "string" && data.remarks.length > 2000) return "Remarks must be 2000 characters or fewer.";
  return validatePaymentDetails(data);
}

export async function GET() {
  try {
    const followUps = readRecords<LegacyPaymentFollowUp>("payment-followups.json").map(normalizeFollowUp);
    return NextResponse.json(followUps);
  } catch (error) {
    console.error("Payment follow-ups GET error:", error);
    return NextResponse.json({ error: "Payment follow-ups could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "A payment follow-up record is required." }, { status: 400 });
    }
    const data = body as PaymentFollowUpInput;
    const validationError = validateNewFollowUp(data);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });

    const followUps = readRecords<PaymentFollowUp>("payment-followups.json");
    const followUp: PaymentFollowUp = {
      id: followUps.reduce((max, entry) => Math.max(max, entry.id), 0) + 1,
      clientName: (data.clientName as string).trim(),
      contactNumber: (data.contactNumber as string).trim(),
      invoiceNumber: (data.invoiceNumber as string).trim(),
      totalAmount: Math.round(Number(data.totalAmount) * 100) / 100,
      dueDate: data.dueDate as string,
      status: data.status as PaymentFollowUp["status"],
      ...(typeof data.paidDate === "string" && data.paidDate ? { paidDate: data.paidDate } : {}),
      ...(typeof data.paymentMode === "string" && data.paymentMode.trim() ? { paymentMode: data.paymentMode.trim() } : {}),
      ...(typeof data.paymentReference === "string" && data.paymentReference.trim() ? { paymentReference: data.paymentReference.trim() } : {}),
      remarksHistory: [],
      createdAt: new Date().toISOString(),
    };
    if (typeof data.remarks === "string" && data.remarks.trim()) {
      followUp.remarksHistory.push({ text: data.remarks.trim(), createdAt: followUp.createdAt });
    }
    if (followUp.status === "Paid") {
      const remark = paymentRemark(data);
      if (remark) followUp.remarksHistory.push({ text: remark, createdAt: followUp.createdAt });
    }
    followUps.unshift(followUp);
    writeRecords("payment-followups.json", followUps);
    return NextResponse.json(followUp, { status: 201 });
  } catch (error) {
    console.error("Payment follow-ups POST error:", error);
    return NextResponse.json({ error: "Payment follow-up could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "A payment follow-up update is required." }, { status: 400 });
    }
    const data = body as PaymentFollowUpInput & { id?: unknown };
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid follow-up ID is required." }, { status: 400 });
    const validationError = validateNewFollowUp(data);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });

    const followUps = readRecords<LegacyPaymentFollowUp>("payment-followups.json").map(normalizeFollowUp);
    const index = followUps.findIndex((entry) => entry.id === id);
    if (index < 0) return NextResponse.json({ error: "Payment follow-up was not found." }, { status: 404 });
    const wasPaid = followUps[index].status === "Paid";
    followUps[index] = {
      ...followUps[index],
      clientName: (data.clientName as string).trim(),
      contactNumber: (data.contactNumber as string).trim(),
      invoiceNumber: (data.invoiceNumber as string).trim(),
      totalAmount: Math.round(Number(data.totalAmount) * 100) / 100,
      dueDate: data.dueDate as string,
      status: data.status as PaymentFollowUp["status"],
      ...(typeof data.paidDate === "string" && data.paidDate ? { paidDate: data.paidDate } : {}),
      ...(typeof data.paymentMode === "string" && data.paymentMode.trim() ? { paymentMode: data.paymentMode.trim() } : {}),
      ...(typeof data.paymentReference === "string" ? { paymentReference: data.paymentReference.trim() } : {}),
    };
    if (!wasPaid && followUps[index].status === "Paid") {
      const remark = paymentRemark(data);
      if (remark) followUps[index].remarksHistory.push({ text: remark, createdAt: new Date().toISOString() });
    }
    writeRecords("payment-followups.json", followUps);
    return NextResponse.json(followUps[index]);
  } catch (error) {
    console.error("Payment follow-ups PUT error:", error);
    return NextResponse.json({ error: "Payment follow-up could not be updated." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "A payment follow-up update is required." }, { status: 400 });
    }
    const data = body as PaymentFollowUpInput & { id?: unknown };
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid follow-up ID is required." }, { status: 400 });
    if (data.status !== undefined && data.status !== "Paid" && data.status !== "Unpaid") {
      return NextResponse.json({ error: "Choose Paid or Unpaid as the payment status." }, { status: 400 });
    }
    const paymentDetailsError = validatePaymentDetails(data);
    if (paymentDetailsError) return NextResponse.json({ error: paymentDetailsError }, { status: 400 });
    if (data.contactNumber !== undefined && !validContactNumber(data.contactNumber)) {
      return NextResponse.json({ error: "Enter a valid client contact number." }, { status: 400 });
    }
    if (data.newRemark !== undefined && typeof data.newRemark !== "string") {
      return NextResponse.json({ error: "Remarks must be text." }, { status: 400 });
    }
    if (typeof data.newRemark === "string" && data.newRemark.length > 2000) {
      return NextResponse.json({ error: "Remarks must be 2000 characters or fewer." }, { status: 400 });
    }
    if (typeof data.newRemark === "string" && !data.newRemark.trim()) {
      return NextResponse.json({ error: "Enter a remark before adding it to the history." }, { status: 400 });
    }
    if (data.status === undefined && data.contactNumber === undefined && data.newRemark === undefined && data.paidDate === undefined && data.paymentMode === undefined && data.paymentReference === undefined) {
      return NextResponse.json({ error: "Provide a contact number, payment details, payment status, or new remark." }, { status: 400 });
    }

    const followUps = readRecords<LegacyPaymentFollowUp>("payment-followups.json").map(normalizeFollowUp);
    const index = followUps.findIndex((entry) => entry.id === id);
    if (index < 0) return NextResponse.json({ error: "Payment follow-up was not found." }, { status: 404 });
    const wasPaid = followUps[index].status === "Paid";
    if (data.status === "Paid" || data.status === "Unpaid") followUps[index].status = data.status;
    if (typeof data.contactNumber === "string") followUps[index].contactNumber = data.contactNumber.trim();
    if (typeof data.paidDate === "string" && data.paidDate) followUps[index].paidDate = data.paidDate;
    if (typeof data.paymentMode === "string" && data.paymentMode.trim()) followUps[index].paymentMode = data.paymentMode.trim();
    if (typeof data.paymentReference === "string") {
      const reference = data.paymentReference.trim();
      if (reference) followUps[index].paymentReference = reference;
      else delete followUps[index].paymentReference;
    }
    if (typeof data.newRemark === "string") {
      followUps[index].remarksHistory.push({ text: data.newRemark.trim(), createdAt: new Date().toISOString() });
    }
    if (!wasPaid && followUps[index].status === "Paid") {
      const remark = paymentRemark(data);
      if (remark) followUps[index].remarksHistory.push({ text: remark, createdAt: new Date().toISOString() });
    }
    writeRecords("payment-followups.json", followUps);
    return NextResponse.json(followUps[index]);
  } catch (error) {
    console.error("Payment follow-ups PATCH error:", error);
    return NextResponse.json({ error: "Payment follow-up could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "A payment follow-up ID is required." }, { status: 400 });
    }
    const id = Number("id" in body ? body.id : NaN);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid follow-up ID is required." }, { status: 400 });

    const followUps = readRecords<LegacyPaymentFollowUp>("payment-followups.json").map(normalizeFollowUp);
    const updatedFollowUps = followUps.filter((entry) => entry.id !== id);
    if (updatedFollowUps.length === followUps.length) return NextResponse.json({ error: "Payment follow-up was not found." }, { status: 404 });
    writeRecords("payment-followups.json", updatedFollowUps);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Payment follow-ups DELETE error:", error);
    return NextResponse.json({ error: "Payment follow-up could not be deleted." }, { status: 500 });
  }
}
