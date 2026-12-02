import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { financialYearForDate, roundMoney } from "@/lib/accounting-math";
import type { Expense, Payment, Purchase } from "@/lib/accounting-types";
import { snapshotCompany } from "@/lib/company-types";
import { synchronizeTrackingAfterInvoice } from "@/lib/tracking-sync";

type InvoiceRecord = {
  id: number;
  invoiceNumber: string;
  companyId: number;
  companySnapshot: ReturnType<typeof snapshotCompany>;
  clientId: number;
  billTo: { name: string };
  grandTotal: number;
  paymentReceived: number;
  balanceDue: number;
  dueDate: string;
  status: "Draft" | "Sent" | "Paid" | "Partially Paid" | "Overdue" | "Cancelled";
};
type PaymentInput = Partial<Payment> & { idempotencyKey?: string };
const modes: Payment["paymentMode"][] = ["Cash", "Bank Transfer", "UPI", "Cheque", "Card", "Other"];

function activePayment(payment: Payment) {
  return payment.status !== "Cancelled";
}

function updateInvoicePayment(invoices: InvoiceRecord[], companyId: number, id: number, delta: number) {
  const index = invoices.findIndex((invoice) => invoice.id === id && invoice.companyId === companyId);
  if (index < 0) return { error: "Invoice was not found for this company." };
  const invoice = invoices[index];
  if (invoice.status === "Cancelled") return { error: "A cancelled invoice cannot receive a payment." };
  const paymentReceived = roundMoney(invoice.paymentReceived + delta);
  if (paymentReceived < -0.001 || paymentReceived > invoice.grandTotal + 0.001) return { error: "Payment would exceed the invoice balance or reverse more than has been received." };
  invoice.paymentReceived = roundMoney(Math.max(0, paymentReceived));
  invoice.balanceDue = roundMoney(Math.max(0, invoice.grandTotal - invoice.paymentReceived));
  invoice.status = invoice.balanceDue <= 0 ? "Paid" : invoice.paymentReceived > 0 ? "Partially Paid" : "Sent";
  invoices[index] = invoice;
  return { invoice };
}

function updatePurchasePayment(purchases: Purchase[], companyId: number, id: number, delta: number) {
  const index = purchases.findIndex((purchase) => purchase.id === id && purchase.companyId === companyId);
  if (index < 0) return { error: "Purchase was not found for this company." };
  const purchase = purchases[index];
  if (purchase.status === "Cancelled") return { error: "A cancelled purchase bill cannot receive a payment." };
  const paymentMade = roundMoney(purchase.paymentMade + delta);
  if (paymentMade < -0.001 || paymentMade + purchase.returnAmount > purchase.total + 0.001) return { error: "Payment would exceed the purchase payable or reverse more than has been paid." };
  purchase.paymentMade = roundMoney(Math.max(0, paymentMade));
  purchase.payable = roundMoney(Math.max(0, purchase.total - purchase.paymentMade - purchase.returnAmount));
  purchase.status = purchase.payable <= 0 ? "Paid" : purchase.paymentMade > 0 ? "Partially Paid" : purchase.dueDate && purchase.dueDate < new Date().toISOString().slice(0, 10) ? "Overdue" : "Unpaid";
  purchases[index] = purchase;
  return { purchase };
}

function updateExpensePayment(expenses: Expense[], companyId: number, id: number, delta: number) {
  const index = expenses.findIndex((expense) => expense.id === id && expense.companyId === companyId);
  if (index < 0) return { error: "Expense was not found for this company." };
  const expense = expenses[index];
  if (expense.status === "Cancelled") return { error: "A cancelled expense cannot receive a payment." };
  const paidAmount = roundMoney(Number(expense.paidAmount ?? 0) + delta);
  if (paidAmount < -0.001 || paidAmount > expense.amount + 0.001) return { error: "Payment would exceed the expense balance or reverse more than has been paid." };
  expense.paidAmount = roundMoney(Math.max(0, paidAmount));
  expense.outstanding = roundMoney(Math.max(0, expense.amount - expense.paidAmount));
  expense.paymentStatus = expense.outstanding <= 0
    ? "Paid"
    : expense.dueDate && expense.dueDate < new Date().toISOString().slice(0, 10)
      ? "Overdue"
      : expense.paidAmount > 0 ? "Partially Paid" : "Unpaid";
  expenses[index] = expense;
  return { expense };
}

function duplicatePayment(payments: Payment[], data: PaymentInput, amount: number, excludingId?: number) {
  const key = String(data.idempotencyKey ?? "").trim();
  return payments.find((payment) => {
    if (payment.id === excludingId || !activePayment(payment)) return false;
    if (key && payment.idempotencyKey === key) return true;
    return payment.companyId === Number(data.companyId)
      && payment.documentType === data.documentType
      && payment.documentId === Number(data.documentId)
      && payment.direction === data.direction
      && payment.paymentDate === data.paymentDate
      && payment.amount === amount
      && payment.paymentMode === data.paymentMode
      && payment.referenceNumber === String(data.referenceNumber ?? "").trim();
  });
}

function samePaymentRequest(payment: Payment, data: PaymentInput, amount: number) {
  return payment.companyId === Number(data.companyId)
    && payment.documentType === data.documentType
    && payment.documentId === Number(data.documentId)
    && payment.direction === data.direction
    && payment.paymentDate === data.paymentDate
    && payment.amount === amount
    && payment.paymentMode === data.paymentMode
    && payment.referenceNumber === String(data.referenceNumber ?? "").trim()
    && payment.notes === String(data.notes ?? "").trim();
}

function validate(data: PaymentInput) {
  const companyId = Number(data.companyId);
  const documentId = Number(data.documentId);
  const amount = Number(data.amount);
  if (!Number.isInteger(companyId) || companyId <= 0 || !Number.isInteger(documentId) || documentId <= 0 || !Number.isFinite(amount) || amount <= 0) {
    return "Company, document, and a positive payment amount are required.";
  }
  if (!data.paymentDate || Number.isNaN(Date.parse(`${data.paymentDate}T00:00:00`)) || !modes.includes(data.paymentMode as Payment["paymentMode"])) {
    return "Enter a valid payment date and payment mode.";
  }
  if (!((data.documentType === "invoice" && data.direction === "received") || ((data.documentType === "purchase" || data.documentType === "expense") && data.direction === "made"))) {
    return "Customer receipts must be linked to invoices; supplier and expense payments must be linked to their payable records.";
  }
  return null;
}

function applyDelta(payment: Payment, delta: number) {
  if (payment.documentType === "invoice") {
    const invoices = readRecords<InvoiceRecord>("invoices.json");
    const result = updateInvoicePayment(invoices, payment.companyId, payment.documentId, delta);
    if (result.error) return { error: result.error };
    writeRecords("invoices.json", invoices);
    synchronizeTrackingAfterInvoice();
    return { documentNumber: result.invoice!.invoiceNumber, partyName: result.invoice!.billTo.name };
  }
  if (payment.documentType === "expense") {
    const expenses = readRecords<Expense>("expenses.json");
    const result = updateExpensePayment(expenses, payment.companyId, payment.documentId, delta);
    if (result.error) return { error: result.error };
    writeRecords("expenses.json", expenses);
    const expense = result.expense!;
    return { documentNumber: expense.expenseNumber || `Expense ${expense.id}`, partyName: expense.vendor || expense.category };
  }
  const purchases = readRecords<Purchase>("purchases.json");
  const result = updatePurchasePayment(purchases, payment.companyId, payment.documentId, delta);
  if (result.error) return { error: result.error };
  writeRecords("purchases.json", purchases);
  return { documentNumber: result.purchase!.purchaseNumber, partyName: result.purchase!.supplierSnapshot.name };
}

function nextVoucherNumber(payments: Payment[], companyCode: string, date: string, direction: Payment["direction"]) {
  const financialYear = financialYearForDate(date).replace("FY ", "");
  const prefix = `${companyCode}-${direction === "received" ? "RCP" : "PAY"}-${financialYear}`;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  const highest = payments.reduce((max, payment) => {
    const match = payment.voucherNumber?.match(pattern);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = Number(params.get("companyId"));
    const direction = params.get("direction");
    let payments = readRecords<Payment>("payments.json");
    if (companyId) payments = payments.filter((payment) => payment.companyId === companyId);
    if (direction === "received" || direction === "made") payments = payments.filter((payment) => payment.direction === direction);
    return NextResponse.json(payments);
  } catch (error) {
    console.error("Payments GET error:", error);
    return NextResponse.json({ error: "Payments could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as PaymentInput;
    const validationError = validate(data);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
    const companyId = Number(data.companyId);
    const documentId = Number(data.documentId);
    const amount = roundMoney(Number(data.amount));
    const payments = readRecords<Payment>("payments.json");
    const duplicate = duplicatePayment(payments, data, amount);
    if (duplicate) {
      if (data.idempotencyKey && duplicate.idempotencyKey === data.idempotencyKey.trim() && samePaymentRequest(duplicate, data, amount)) return NextResponse.json(duplicate);
      return NextResponse.json({ error: "An identical payment is already recorded for this document." }, { status: 409 });
    }
    const company = readCompanies().find((entry) => entry.id === companyId);
    if (!company) return NextResponse.json({ error: "Company was not found." }, { status: 404 });
    const payment: Payment = {
      id: payments.reduce((max, existing) => Math.max(max, existing.id), 0) + 1,
      companyId,
      companySnapshot: snapshotCompany(company),
      direction: data.direction!,
      documentType: data.documentType!,
      documentId,
      documentNumber: "",
      voucherNumber: nextVoucherNumber(payments, company.code, String(data.paymentDate), data.direction!),
      partyName: "",
      paymentDate: String(data.paymentDate),
      amount,
      paymentMode: data.paymentMode!,
      referenceNumber: String(data.referenceNumber ?? "").trim(),
      notes: String(data.notes ?? "").trim(),
      financialYear: financialYearForDate(String(data.paymentDate)),
      idempotencyKey: String(data.idempotencyKey ?? "").trim() || undefined,
      status: "Recorded",
    };
    const result = applyDelta(payment, amount);
    if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
    payment.documentNumber = result.documentNumber!;
    payment.partyName = result.partyName!;
    payments.unshift(payment);
    writeRecords("payments.json", payments);
    return NextResponse.json(payment, { status: 201 });
  } catch (error) {
    console.error("Payments POST error:", error);
    return NextResponse.json({ error: "Payment could not be recorded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const data = await request.json() as PaymentInput;
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid payment ID is required." }, { status: 400 });
    const payments = readRecords<Payment>("payments.json");
    const index = payments.findIndex((payment) => payment.id === id);
    if (index < 0) return NextResponse.json({ error: "Payment was not found." }, { status: 404 });
    const existing = payments[index];
    if (!activePayment(existing)) return NextResponse.json({ error: "A cancelled payment cannot be edited." }, { status: 409 });
    const candidate: PaymentInput = { ...existing, ...data, companyId: existing.companyId, documentId: existing.documentId, documentType: existing.documentType, direction: existing.direction };
    const validationError = validate(candidate);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
    const amount = roundMoney(Number(candidate.amount));
    const duplicate = duplicatePayment(payments, candidate, amount, id);
    if (duplicate) return NextResponse.json({ error: "An identical payment is already recorded for this document." }, { status: 409 });
    const difference = roundMoney(amount - existing.amount);
    const result = applyDelta(existing, difference);
    if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
    payments[index] = {
      ...existing,
      paymentDate: String(candidate.paymentDate),
      amount,
      paymentMode: candidate.paymentMode!,
      referenceNumber: String(candidate.referenceNumber ?? "").trim(),
      notes: String(candidate.notes ?? "").trim(),
      financialYear: financialYearForDate(String(candidate.paymentDate)),
    };
    writeRecords("payments.json", payments);
    return NextResponse.json(payments[index]);
  } catch (error) {
    console.error("Payments PUT error:", error);
    return NextResponse.json({ error: "Payment could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const data = await request.json() as { id?: unknown };
    const id = Number(data.id);
    const payments = readRecords<Payment>("payments.json");
    const index = payments.findIndex((payment) => payment.id === id);
    if (index < 0) return NextResponse.json({ error: "Payment was not found." }, { status: 404 });
    if (!activePayment(payments[index])) return NextResponse.json({ error: "Payment is already cancelled." }, { status: 409 });
    const reversal = applyDelta(payments[index], -payments[index].amount);
    if (reversal.error) return NextResponse.json({ error: reversal.error }, { status: 409 });
    payments[index] = { ...payments[index], status: "Cancelled" };
    writeRecords("payments.json", payments);
    return NextResponse.json({ success: true, payment: payments[index] });
  } catch (error) {
    console.error("Payments DELETE error:", error);
    return NextResponse.json({ error: "Payment could not be cancelled." }, { status: 500 });
  }
}
