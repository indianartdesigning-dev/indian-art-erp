import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { financialYearForDate, roundMoney } from "@/lib/accounting-math";
import type { Expense, PaymentMode } from "@/lib/accounting-types";
import { snapshotCompany } from "@/lib/company-types";

type ExpenseInput = Partial<Expense>;
const paymentModes: PaymentMode[] = ["Cash", "Bank Transfer", "UPI", "Cheque", "Card", "Other"];

function normalizeExpense(data: ExpenseInput, id: number, companyId: number, companySnapshot: Expense["companySnapshot"]): Expense {
  const taxableAmount = Math.max(0, roundMoney(Number(data.taxableAmount ?? data.amount) || 0));
  const gstRate = Math.max(0, Number(data.gstRate) || 0);
  const gstAmount = roundMoney(taxableAmount * gstRate / 100);
  const taxMode = data.taxMode === "interstate" ? "interstate" : "local";
  const paidAmount = Math.min(roundMoney(taxableAmount + gstAmount), roundMoney(Number(data.paidAmount) || 0));
  const outstanding = roundMoney(Math.max(0, taxableAmount + gstAmount - paidAmount));
  const dueDate = String(data.dueDate ?? "");
  const paymentStatus = outstanding <= 0 && taxableAmount + gstAmount > 0
    ? "Paid"
    : dueDate && dueDate < new Date().toISOString().slice(0, 10) && outstanding > 0
      ? "Overdue"
      : paidAmount > 0 ? "Partially Paid" : "Unpaid";
  return {
    id,
    expenseNumber: String(data.expenseNumber ?? ""),
    companyId,
    companySnapshot,
    expenseDate: String(data.expenseDate ?? ""),
    dueDate,
    category: String(data.category ?? "Miscellaneous").trim() || "Miscellaneous",
    description: String(data.description ?? "").trim(),
    vendor: String(data.vendor ?? "").trim(),
    amount: roundMoney(taxableAmount + gstAmount),
    taxableAmount,
    gstRate,
    gstAmount,
    taxMode,
    cgst: taxMode === "local" ? roundMoney(gstAmount / 2) : 0,
    sgst: taxMode === "local" ? roundMoney(gstAmount - roundMoney(gstAmount / 2)) : 0,
    igst: taxMode === "interstate" ? gstAmount : 0,
    inputGstEligible: data.inputGstEligible === true,
    paymentMode: paymentModes.includes(data.paymentMode as PaymentMode) ? data.paymentMode as PaymentMode : "Other",
    referenceNumber: String(data.referenceNumber ?? "").trim(),
    notes: String(data.notes ?? "").trim(),
    attachmentName: String(data.attachmentName ?? ""),
    attachmentData: String(data.attachmentData ?? ""),
    financialYear: financialYearForDate(String(data.expenseDate ?? "")),
    status: "Recorded",
    paidAmount,
    outstanding,
    paymentStatus,
  };
}

function nextExpenseNumber(expenses: Expense[], companyCode: string, date: string) {
  const financialYear = financialYearForDate(date).replace("FY ", "");
  const prefix = `${companyCode}-EXP-${financialYear}`;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  const highest = expenses.reduce((max, expense) => {
    const match = expense.expenseNumber?.match(pattern);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
}

function validate(data: ExpenseInput) {
  if (!Number(data.companyId)) return "Select a company.";
  if (!String(data.expenseDate ?? "") || Number.isNaN(Date.parse(`${data.expenseDate}T00:00:00`))) return "A valid expense date is required.";
  if (!String(data.category ?? "").trim()) return "Expense category is required.";
  if (!Number.isFinite(Number(data.taxableAmount ?? data.amount)) || Number(data.taxableAmount ?? data.amount) <= 0) return "Enter a positive expense amount.";
  if (!Number.isFinite(Number(data.gstRate)) || Number(data.gstRate ?? 0) < 0 || Number(data.gstRate ?? 0) > 100) return "GST rate must be between 0 and 100 percent.";
  if (data.attachmentData && String(data.attachmentData).length > 5_500_000) return "Receipt attachment must be smaller than 4 MB.";
  if (data.dueDate && Number.isNaN(Date.parse(`${data.dueDate}T00:00:00`))) return "Enter a valid expense due date.";
  if (data.taxMode !== undefined && data.taxMode !== "local" && data.taxMode !== "interstate") return "Choose a valid tax mode.";
  return null;
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = Number(params.get("companyId"));
    const financialYear = params.get("financialYear") ?? "";
    let expenses = readRecords<Expense>("expenses.json");
    if (companyId) expenses = expenses.filter((expense) => expense.companyId === companyId);
    if (financialYear) expenses = expenses.filter((expense) => expense.financialYear === financialYear);
    return NextResponse.json(expenses);
  } catch (error) {
    console.error("Expenses GET error:", error);
    return NextResponse.json({ error: "Expenses could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as ExpenseInput;
    const error = validate(data);
    if (error) return NextResponse.json({ error }, { status: 400 });
    const company = readCompanies().find((entry) => entry.id === Number(data.companyId) && entry.active);
    if (!company) return NextResponse.json({ error: "Select an active company." }, { status: 400 });
    const expenses = readRecords<Expense>("expenses.json");
    const expense = normalizeExpense({ ...data, expenseNumber: nextExpenseNumber(expenses, company.code, String(data.expenseDate)) }, expenses.reduce((max, entry) => Math.max(max, entry.id), 0) + 1, company.id, snapshotCompany(company));
    expenses.unshift(expense);
    writeRecords("expenses.json", expenses);
    return NextResponse.json(expense, { status: 201 });
  } catch (error) {
    console.error("Expenses POST error:", error);
    return NextResponse.json({ error: "Expense could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const data = await request.json() as ExpenseInput;
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid expense ID is required." }, { status: 400 });
    const error = validate(data);
    if (error) return NextResponse.json({ error }, { status: 400 });
    const expenses = readRecords<Expense>("expenses.json");
    const index = expenses.findIndex((expense) => expense.id === id);
    if (index < 0) return NextResponse.json({ error: "Expense was not found." }, { status: 404 });
    if (expenses[index].status === "Cancelled") return NextResponse.json({ error: "A cancelled expense cannot be edited." }, { status: 409 });
    if (Number(data.companyId) !== expenses[index].companyId) return NextResponse.json({ error: "Expense company cannot change after creation." }, { status: 400 });
    const existing = expenses[index];
    if (data.status === "Cancelled") {
      if (Number(existing.paidAmount) > 0 || readRecords<import("@/lib/accounting-types").Payment>("payments.json").some((payment) =>
        payment.documentType === "expense" && payment.documentId === id && payment.status !== "Cancelled")) {
        return NextResponse.json({ error: "An expense with recorded payments must have those payments reversed before cancellation." }, { status: 409 });
      }
      expenses[index] = { ...existing, status: "Cancelled" };
      writeRecords("expenses.json", expenses);
      return NextResponse.json({ success: true, expense: expenses[index] });
    }
    const nextTotal = roundMoney(Number(data.taxableAmount ?? data.amount) * (1 + Number(data.gstRate ?? 0) / 100));
    if (nextTotal + 0.001 < Number(existing.paidAmount ?? 0)) return NextResponse.json({ error: "Expense total cannot be reduced below payments already recorded." }, { status: 400 });
    expenses[index] = normalizeExpense({ ...data, expenseNumber: existing.expenseNumber, paidAmount: existing.paidAmount }, id, existing.companyId, existing.companySnapshot);
    writeRecords("expenses.json", expenses);
    return NextResponse.json(expenses[index]);
  } catch (error) {
    console.error("Expenses PUT error:", error);
    return NextResponse.json({ error: "Expense could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const data = await request.json() as { id?: unknown };
    const id = Number(data.id);
    const expenses = readRecords<Expense>("expenses.json");
    const index = expenses.findIndex((expense) => expense.id === id);
    if (index < 0) return NextResponse.json({ error: "Expense was not found." }, { status: 404 });
    if (Number(expenses[index].paidAmount) > 0 || readRecords<import("@/lib/accounting-types").Payment>("payments.json").some((payment) => payment.documentType === "expense" && payment.documentId === id && payment.status !== "Cancelled")) {
      return NextResponse.json({ error: "An expense with recorded payments cannot be deleted. Reverse those payments first." }, { status: 409 });
    }
    writeRecords("expenses.json", expenses.filter((expense) => expense.id !== id));
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Expenses DELETE error:", error);
    return NextResponse.json({ error: "Expense could not be deleted." }, { status: 500 });
  }
}
