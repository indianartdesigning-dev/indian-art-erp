import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

import { readCompanies } from "@/lib/company-data";
import { amountInDateRange, financialYearRange, roundMoney } from "@/lib/accounting-math";
import { readRecords } from "@/lib/accounting-store";
import { inventorySnapshot } from "@/lib/inventory";
import { publicWorkDocument } from "@/lib/work-record-documents";
import type { Expense, FinalWorkRecord, Payment, Purchase, PurchaseOrder, PurchaseReturn, SalesAdjustment, Supplier } from "@/lib/accounting-types";

type Invoice = {
  id: number; invoiceNumber: string; invoiceDate: string; dueDate: string; companyId: number; companySnapshot: { companyName: string; gstin: string };
  clientId: number; billTo: { name: string; companyName: string; gstin: string }; subtotal: number; discountAmount: number; taxableAmount: number;
  cgst: number; sgst: number; igst: number; grandTotal: number; paymentReceived: number; balanceDue: number; status: string; items: Array<{ productName: string; quantity: number; unit: string; rate: number; gstRate: number; taxableAmount: number }>;
};
type Quotation = { id: number; quotationNumber: string; quotationDate: string; companyId?: number; companySnapshot?: { companyName?: string }; clientId?: number; clientName: string; grandTotal: number; status: string; convertedInvoiceNumber?: string };

function within(value: string, start: string, end: string, fiscalYear: string) {
  if (start || end) return amountInDateRange(value, start || undefined, end || undefined);
  if (fiscalYear) {
    const range = financialYearRange(fiscalYear);
    return range ? amountInDateRange(value, range.start, range.end) : false;
  }
  return true;
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = Number(params.get("companyId"));
    const fiscalYear = params.get("financialYear") ?? "";
    const start = params.get("start") ?? "";
    const end = params.get("end") ?? "";
    const companies = readCompanies();
    const company = companies.find((entry) => entry.id === companyId);
    const matchesCompany = (record: { companyId?: number }) => !companyId || record.companyId === companyId;
    const allInvoices = readRecords<Invoice>("invoices.json").filter(matchesCompany);
    const allPurchases = readRecords<Purchase>("purchases.json").filter(matchesCompany);
    const allExpenses = readRecords<Expense>("expenses.json").filter(matchesCompany);
    const invoices = allInvoices.filter((record) => within(record.invoiceDate, start, end, fiscalYear));
    const purchases = allPurchases.filter((record) => within(record.billDate, start, end, fiscalYear));
    const purchaseReturns = readRecords<PurchaseReturn>("purchase-returns.json").filter((record) => matchesCompany(record) && record.status !== "Cancelled" && within(record.returnDate, start, end, fiscalYear));
    const expenses = allExpenses.filter((record) => record.status !== "Cancelled" && within(record.expenseDate, start, end, fiscalYear));
    const purchaseOrders = readRecords<PurchaseOrder>("purchase-orders.json").filter((record) => matchesCompany(record) && within(record.date, start, end, fiscalYear));
    const allPayments = readRecords<Payment>("payments.json").filter((record) => matchesCompany(record) && record.status !== "Cancelled");
    const invoiceIds = new Set(allInvoices.filter((invoice) => invoice.status !== "Cancelled").map((invoice) => invoice.id));
    const purchaseIds = new Set(allPurchases.filter((purchase) => purchase.status !== "Cancelled").map((purchase) => purchase.id));
    const expenseIds = new Set(allExpenses.filter((expense) => expense.status !== "Cancelled").map((expense) => expense.id));
    const payments = allPayments.filter((record) => within(record.paymentDate, start, end, fiscalYear)
      && (record.documentType === "invoice" ? invoiceIds.has(record.documentId) : record.documentType === "purchase" ? purchaseIds.has(record.documentId) : expenseIds.has(record.documentId)));
    const creditNotes = readRecords<SalesAdjustment>("credit-notes.json").filter((record) => matchesCompany(record) && within(record.date, start, end, fiscalYear));
    const salesReturns = readRecords<SalesAdjustment>("sales-returns.json").filter((record) => matchesCompany(record) && within(record.date, start, end, fiscalYear));
    const quotations = readRecords<Quotation>("quotations.json").filter((record) => matchesCompany(record) && within(record.quotationDate, start, end, fiscalYear));
    const finalWorkRecords = readRecords<FinalWorkRecord>("final-work-records.json")
      .filter((record) => matchesCompany(record) && !record.archived && within(record.workStartDate || record.workOrderDate, start, end, fiscalYear))
      .map((record) => ({ ...record, documents: record.documents.map(publicWorkDocument) }));
    const stockAsOf = end || (!start ? financialYearRange(fiscalYear)?.end : undefined);
    const inventorySnapshots = (companyId ? [companyId] : companies.map((entry) => entry.id)).map((id) => inventorySnapshot(id, stockAsOf));
    const inventoryBalances = inventorySnapshots.flatMap((snapshot) => snapshot.balances);
    const inventoryMovements = inventorySnapshots.flatMap((snapshot) => snapshot.movements).filter((movement) => within(movement.date, start, end, fiscalYear));

    const grossSales = roundMoney(invoices.filter((invoice) => invoice.status !== "Cancelled").reduce((sum, invoice) => sum + invoice.subtotal, 0));
    const invoiceDiscounts = roundMoney(invoices.filter((invoice) => invoice.status !== "Cancelled").reduce((sum, invoice) => sum + invoice.discountAmount, 0));
    const adjustments = [...creditNotes, ...salesReturns];
    const salesReturnTaxable = roundMoney(adjustments.reduce((sum, record) => sum + record.taxableAmount, 0));
    const netSales = roundMoney(invoices.filter((invoice) => invoice.status !== "Cancelled").reduce((sum, invoice) => sum + invoice.taxableAmount, 0) - salesReturnTaxable);
    const outputGst = roundMoney(invoices.filter((invoice) => invoice.status !== "Cancelled").reduce((sum, invoice) => sum + invoice.cgst + invoice.sgst + invoice.igst, 0) - adjustments.reduce((sum, record) => sum + record.cgst + record.sgst + record.igst, 0));
    const purchaseGross = roundMoney(purchases.filter((purchase) => purchase.status !== "Cancelled").reduce((sum, purchase) => sum + purchase.total, 0));
    const purchaseReturnTotal = roundMoney(purchaseReturns.reduce((sum, record) => sum + record.total, 0));
    const netPurchases = roundMoney(purchases.filter((purchase) => purchase.status !== "Cancelled").reduce((sum, purchase) => sum + purchase.taxableAmount, 0) - purchaseReturns.reduce((sum, record) => sum + record.taxableAmount, 0));
    const inputGst = roundMoney(purchases.filter((purchase) => purchase.status !== "Cancelled").reduce((sum, purchase) => sum + purchase.cgst + purchase.sgst + purchase.igst, 0) - purchaseReturns.reduce((sum, record) => sum + record.cgst + record.sgst + record.igst, 0) + expenses.filter((expense) => expense.inputGstEligible === true).reduce((sum, expense) => sum + expense.gstAmount, 0));
    const expenseTotal = roundMoney(expenses.reduce((sum, expense) => sum + expense.amount, 0));
    const directCategories = new Set(["Transport", "Printing", "Advertising"]);
    const directExpenses = roundMoney(expenses.filter((expense) => directCategories.has(expense.category)).reduce((sum, expense) => sum + expense.amount, 0));
    const indirectExpenses = roundMoney(expenseTotal - directExpenses);
    const grossProfit = roundMoney(netSales - netPurchases);
    const netProfit = roundMoney(grossProfit - expenseTotal);
    const today = new Date().toISOString().slice(0, 10);
    const receivable = roundMoney(invoices.filter((invoice) => invoice.status !== "Cancelled").reduce((sum, invoice) => sum + invoice.balanceDue, 0));
    const overdue = roundMoney(invoices.filter((invoice) => invoice.status !== "Cancelled" && invoice.status !== "Paid" && invoice.dueDate && invoice.dueDate < today && invoice.balanceDue > 0).reduce((sum, invoice) => sum + invoice.balanceDue, 0));
    const suppliers = readRecords<Supplier>("suppliers.json").filter(matchesCompany);
    const payable = roundMoney(purchases.filter((purchase) => purchase.status !== "Cancelled").reduce((sum, purchase) => sum + purchase.payable, 0)
      + suppliers.reduce((sum, supplier) => sum + (supplier.openingBalanceType === "advance" ? -Math.abs(supplier.openingBalance) : Math.abs(supplier.openingBalance)), 0));
    const receivedPayments = roundMoney(payments.filter((payment) => payment.direction === "received").reduce((sum, payment) => sum + payment.amount, 0));
    const madePayments = roundMoney(payments.filter((payment) => payment.direction === "made").reduce((sum, payment) => sum + payment.amount, 0));
    const expenseOutstanding = roundMoney(expenses.reduce((sum, expense) => sum + (expense.outstanding ?? Math.max(0, expense.amount - (expense.paidAmount ?? 0))), 0));
    const cashBankSummary = [...payments.reduce((balances, payment) => {
      const balance = balances.get(payment.paymentMode) ?? { paymentMode: payment.paymentMode, received: 0, paid: 0 };
      if (payment.direction === "received") balance.received = roundMoney(balance.received + payment.amount);
      else balance.paid = roundMoney(balance.paid + payment.amount);
      balances.set(payment.paymentMode, balance);
      return balances;
    }, new Map<string, { paymentMode: string; received: number; paid: number }>()).values()];
    const clientsWithActivity = new Set([
      ...invoices.map((invoice) => invoice.clientId),
      ...quotations.map((quotation) => quotation.clientId ?? 0),
    ].filter((clientId) => clientId > 0)).size;

    const months = new Map<string, { month: string; sales: number; purchases: number; expenses: number; profit: number }>();
    const addMonth = (date: string, field: "sales" | "purchases" | "expenses", amount: number) => {
      const month = date.slice(0, 7);
      if (!month) return;
      const entry = months.get(month) ?? { month, sales: 0, purchases: 0, expenses: 0, profit: 0 };
      entry[field] = roundMoney(entry[field] + amount);
      months.set(month, entry);
    };
    invoices.filter((invoice) => invoice.status !== "Cancelled").forEach((invoice) => addMonth(invoice.invoiceDate, "sales", invoice.taxableAmount));
    purchases.filter((purchase) => purchase.status !== "Cancelled").forEach((purchase) => addMonth(purchase.billDate, "purchases", purchase.taxableAmount));
    purchaseReturns.forEach((record) => addMonth(record.returnDate, "purchases", -record.taxableAmount));
    adjustments.forEach((record) => addMonth(record.date, "sales", -record.taxableAmount));
    expenses.forEach((expense) => addMonth(expense.expenseDate, "expenses", expense.amount));
    const monthly = [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map((entry) => ({ ...entry, profit: roundMoney(entry.sales - entry.purchases - entry.expenses) }));

    const customerLedgers = new Map<number, Array<{ date: string; documentNumber: string; description: string; debit: number; credit: number }>>();
    const ledgerFor = (map: typeof customerLedgers, id: number) => { const ledger = map.get(id) ?? []; map.set(id, ledger); return ledger; };
    invoices.filter((invoice) => invoice.status !== "Cancelled").forEach((invoice) => ledgerFor(customerLedgers, invoice.clientId).push({ date: invoice.invoiceDate, documentNumber: invoice.invoiceNumber, description: "Sales Invoice", debit: invoice.grandTotal, credit: 0 }));
    const clientByInvoiceId = new Map(allInvoices.map((invoice) => [invoice.id, invoice.clientId]));
    payments.filter((payment) => payment.direction === "received").forEach((payment) => {
      const clientId = clientByInvoiceId.get(payment.documentId);
      if (clientId) ledgerFor(customerLedgers, clientId).push({ date: payment.paymentDate, documentNumber: payment.documentNumber, description: `Payment ${payment.paymentMode}`, debit: 0, credit: payment.amount });
    });
    adjustments.forEach((record) => ledgerFor(customerLedgers, record.clientId).push({ date: record.date, documentNumber: record.number, description: record.documentType === "credit-note" ? "Credit Note" : "Sales Return", debit: 0, credit: record.total }));
    const customerLedger = [...customerLedgers.entries()].map(([clientId, rows]) => {
      let balance = 0;
      const entries = rows.sort((a, b) => a.date.localeCompare(b.date)).map((row) => { balance = roundMoney(balance + row.debit - row.credit); return { ...row, balance }; });
      return { clientId, entries, balance };
    });

    const supplierLedgers = new Map<number, Array<{ date: string; documentNumber: string; description: string; debit: number; credit: number }>>();
    const supplierLedgerFor = (id: number) => { const ledger = supplierLedgers.get(id) ?? []; supplierLedgers.set(id, ledger); return ledger; };
    purchases.filter((purchase) => purchase.status !== "Cancelled").forEach((purchase) => supplierLedgerFor(purchase.supplierId).push({ date: purchase.billDate, documentNumber: purchase.purchaseNumber, description: "Purchase Bill", debit: 0, credit: purchase.total }));
    const supplierByPurchaseId = new Map(allPurchases.map((purchase) => [purchase.id, purchase.supplierId]));
    payments.filter((payment) => payment.direction === "made" && payment.documentType === "purchase").forEach((payment) => {
      const supplierId = supplierByPurchaseId.get(payment.documentId);
      if (supplierId) supplierLedgerFor(supplierId).push({ date: payment.paymentDate, documentNumber: payment.documentNumber, description: `Payment ${payment.paymentMode}`, debit: payment.amount, credit: 0 });
    });
    purchaseReturns.forEach((record) => supplierLedgerFor(record.supplierId).push({ date: record.returnDate, documentNumber: record.returnNumber, description: "Purchase Return", debit: record.total, credit: 0 }));
    suppliers.filter((supplier) => supplier.openingBalance !== 0).forEach((supplier) => {
      const openingBalance = Math.abs(supplier.openingBalance);
      const isAdvance = supplier.openingBalanceType === "advance";
      supplierLedgerFor(supplier.id).push({
        date: start || financialYearRange(fiscalYear)?.start || "0000-01-01",
        documentNumber: "Opening Balance",
        description: isAdvance ? "Opening Advance" : "Opening Payable",
        debit: isAdvance ? openingBalance : 0,
        credit: isAdvance ? 0 : openingBalance,
      });
    });
    const supplierLedger = [...supplierLedgers.entries()].map(([supplierId, rows]) => { let balance = 0; const entries = rows.sort((a, b) => a.date.localeCompare(b.date)).map((row) => { balance = roundMoney(balance + row.credit - row.debit); return { ...row, balance }; }); return { supplierId, entries, balance }; });

    return NextResponse.json({
      company: company ?? null,
      financialYear: fiscalYear || "Custom",
      period: { start: start || financialYearRange(fiscalYear)?.start || "", end: end || financialYearRange(fiscalYear)?.end || "" },
      summary: {
        grossSales, invoiceDiscounts, netSales, outputGst, invoiceCount: invoices.length, receivable, receivedPayments, overdue,
        purchaseGross, purchaseReturnTotal, netPurchases, inputGst, purchaseCount: purchases.length, payable, madePayments,
        expenseOutstanding, purchaseOrderCount: purchaseOrders.length,
        stockValue: roundMoney(inventoryBalances.reduce((sum, balance) => sum + balance.stockValue, 0)),
        lowStockCount: inventoryBalances.filter((balance) => balance.lowStock).length,
        finalWorkRecordCount: finalWorkRecords.length,
        expenseTotal, directExpenses, indirectExpenses, grossProfit, netProfit, netLoss: Math.max(0, -netProfit),
        quotationCount: quotations.length, clientsWithActivity, creditNoteCount: creditNotes.length, salesReturnCount: salesReturns.length, purchaseReturnCount: purchaseReturns.length,
      },
      monthly,
      registers: { invoices, quotations, purchases, purchaseReturns, purchaseOrders, expenses, payments, creditNotes, salesReturns, inventoryBalances, inventoryMovements, finalWorkRecords },
      cashBankSummary,
      customerLedger,
      supplierLedger,
    });
  } catch (error) {
    console.error("Accounting report GET error:", error);
    return NextResponse.json({ error: "Accounting report could not be generated." }, { status: 500 });
  }
}
