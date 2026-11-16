import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { inventorySnapshot } from "@/lib/inventory";
import { amountInDateRange, buildItems, calculateTax, financialYearForDate, roundMoney, taxModeForStates } from "@/lib/accounting-math";
import type { Payment, Purchase, PurchaseOrder, PurchaseReturn, Supplier, TransactionStatus, TaxMode } from "@/lib/accounting-types";
import { snapshotCompany } from "@/lib/company-types";

type PurchaseInput = Partial<Purchase> & { items?: unknown };

function normalizePurchase(data: PurchaseInput, id: number, purchaseNumber: string, companyId: number, companySnapshot: Purchase["companySnapshot"], supplier: Supplier, paymentMade: number, returnAmount: number, purchaseOrderId: number | null = null): Purchase {
  const items = buildItems(data.items);
  const taxMode: TaxMode = data.taxMode === "interstate" ? "interstate" : "local";
  const totals = calculateTax(items, taxMode);
  const outstanding = Math.round(Math.max(0, totals.total - paymentMade - returnAmount + Number.EPSILON) * 100) / 100;
  const requestedStatus = data.status as TransactionStatus | "Received" | undefined;
  const billDate = String(data.billDate ?? "");
  const dueDate = String(data.dueDate ?? "");
  const status = requestedStatus === "Cancelled" ? "Cancelled" : outstanding <= 0 ? "Paid" : paymentMade > 0 ? "Partially Paid" : dueDate && dueDate < new Date().toISOString().slice(0, 10) ? "Overdue" : "Unpaid";
  return {
    id,
    purchaseNumber,
    purchaseOrderId,
    billNumber: String(data.billNumber ?? "").trim(),
    billDate,
    dueDate,
    companyId,
    companySnapshot,
    supplierId: supplier.id,
    supplierSnapshot: supplier,
    items,
    taxMode,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    taxableAmount: totals.taxableAmount,
    cgst: totals.cgst,
    sgst: totals.sgst,
    igst: totals.igst,
    total: totals.total,
    paymentMade,
    returnAmount,
    payable: status === "Cancelled" ? 0 : outstanding,
    status,
    notes: String(data.notes ?? "").trim(),
    financialYear: financialYearForDate(billDate),
  };
}

function validate(data: PurchaseInput) {
  if (!Number(data.companyId)) return "Select a company.";
  if (!Number(data.supplierId)) return "Select a supplier.";
  if (!String(data.billDate ?? "")) return "Bill date is required.";
  if (!Array.isArray(data.items) || data.items.length === 0) return "Add at least one purchase item.";
  if ((data.items as Array<{ productName?: string; quantity?: number; rate?: number; discountPercent?: number; gstRate?: number }>).some((item) => !String(item.productName ?? "").trim() || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || !Number.isFinite(Number(item.rate)) || Number(item.rate) < 0 || !Number.isFinite(Number(item.discountPercent)) || Number(item.discountPercent) < 0 || Number(item.discountPercent) > 100 || !Number.isFinite(Number(item.gstRate)) || Number(item.gstRate) < 0 || Number(item.gstRate) > 100)) return "Check each item quantity, rate, discount, and GST.";
  return null;
}

function nextPurchaseNumber(purchases: Purchase[], companyCode: string, billDate: string) {
  const financialYear = financialYearForDate(billDate).replace("FY ", "");
  const prefix = `${companyCode}-PUR-${financialYear}`;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  const highest = purchases.reduce((max, purchase) => {
    const match = purchase.purchaseNumber.match(pattern);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
}

function purchaseCancellationError(purchase: Purchase) {
  if (purchase.purchaseOrderId) return "A purchase bill linked to a purchase order cannot be cancelled; preserve the receipt and use a return or correction.";
  const available = new Map(inventorySnapshot(purchase.companyId).balances.map((balance) => [balance.productId, balance.onHand]));
  const trackedIds = new Set(readRecords<{ id: number; stockTracked?: boolean }>("products.json").filter((product) => product.stockTracked === true).map((product) => product.id));
  for (const item of purchase.items) {
    if (!item.productId || !trackedIds.has(item.productId)) continue;
    const remaining = available.get(item.productId) ?? 0;
    if (item.quantity > remaining + 0.000001) return `Cannot cancel: only ${remaining} ${item.unit} of ${item.productName} remains available in stock.`;
    available.set(item.productId, remaining - item.quantity);
  }
  return null;
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = Number(params.get("companyId"));
    const financialYear = params.get("financialYear") ?? "";
    const start = params.get("start") ?? "";
    const end = params.get("end") ?? "";
    let purchases = readRecords<Purchase>("purchases.json");
    if (companyId) purchases = purchases.filter((purchase) => purchase.companyId === companyId);
    if (financialYear) purchases = purchases.filter((purchase) => purchase.financialYear === financialYear);
    if (start || end) purchases = purchases.filter((purchase) => amountInDateRange(purchase.billDate, start, end));
    return NextResponse.json(purchases);
  } catch (error) {
    console.error("Purchases GET error:", error);
    return NextResponse.json({ error: "Purchases could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as PurchaseInput;
    const error = validate(data);
    if (error) return NextResponse.json({ error }, { status: 400 });
    const company = readCompanies().find((entry) => entry.id === Number(data.companyId) && entry.active);
    if (!company) return NextResponse.json({ error: "Select an active company." }, { status: 400 });
    const supplier = readRecords<Supplier>("suppliers.json").find((entry) => entry.id === Number(data.supplierId) && entry.companyId === company.id);
    if (!supplier) return NextResponse.json({ error: "Supplier does not belong to the selected company." }, { status: 400 });
    const purchaseOrderId = Number(data.purchaseOrderId) || null;
    let purchaseOrders: PurchaseOrder[] | null = null;
    let orderIndex = -1;
    if (purchaseOrderId) {
      purchaseOrders = readRecords<PurchaseOrder>("purchase-orders.json");
      orderIndex = purchaseOrders.findIndex((order) => order.id === purchaseOrderId && order.companyId === company.id);
      if (orderIndex < 0) return NextResponse.json({ error: "Purchase order was not found for this company." }, { status: 404 });
      const order = purchaseOrders[orderIndex];
      if (order.status === "Cancelled") return NextResponse.json({ error: "This purchase order is cancelled." }, { status: 409 });
      if (order.receipts?.length || order.purchaseIds?.length) {
        const linkedId = order.purchaseId ?? order.purchaseIds?.[order.purchaseIds.length - 1];
        if (["Completed/Received", "Fully Received"].includes(order.status) && linkedId) {
          const linkedPurchase = readRecords<Purchase>("purchases.json").find((purchase) => purchase.id === linkedId && purchase.companyId === company.id);
          if (linkedPurchase) return NextResponse.json(linkedPurchase);
        }
        return NextResponse.json({ error: "This order has staged receipts. Receive its remaining quantities through the purchase order receipt workflow." }, { status: 409 });
      }
      if (order.purchaseId) {
        const linkedPurchase = readRecords<Purchase>("purchases.json").find((purchase) => purchase.id === order.purchaseId && purchase.companyId === company.id);
        if (linkedPurchase) return NextResponse.json(linkedPurchase);
        return NextResponse.json({ error: "The purchase order references a missing bill; contact an administrator before retrying." }, { status: 409 });
      }
      if (order.supplierId !== supplier.id) return NextResponse.json({ error: "Purchase bill supplier must match the purchase order." }, { status: 400 });
    }
    const purchases = readRecords<Purchase>("purchases.json");
    const id = purchases.reduce((max, purchase) => Math.max(max, purchase.id), 0) + 1;
    const billNumber = String(data.billNumber ?? "").trim();
    if (billNumber && purchases.some((purchase) => purchase.companyId === company.id && purchase.supplierId === supplier.id && purchase.billNumber.toLowerCase() === billNumber.toLowerCase() && purchase.status !== "Cancelled")) {
      return NextResponse.json({ error: "This supplier bill number already exists for the selected company." }, { status: 409 });
    }
    const taxMode = taxModeForStates(company.state, supplier.state, data.taxMode === "interstate" ? "interstate" : "local");
    const purchase = normalizePurchase({ ...data, taxMode }, id, nextPurchaseNumber(purchases, company.code, String(data.billDate)), company.id, snapshotCompany(company), supplier, 0, 0, purchaseOrderId);
    purchases.unshift(purchase);
    writeRecords("purchases.json", purchases);
    if (purchaseOrders && orderIndex >= 0) {
      const order = purchaseOrders[orderIndex];
      const receiptLines = order.items.map((item) => ({
        purchaseOrderItemId: item.id,
        orderedQuantity: item.quantity,
        previouslyReceivedQuantity: 0,
        receivedQuantity: item.quantity,
        remainingQuantity: 0,
      }));
      purchaseOrders[orderIndex] = {
        ...order,
        items: order.items.map((item) => ({ ...item, receivedQuantity: item.quantity })),
        status: "Fully Received",
        purchaseId: purchase.id,
        purchaseIds: [...new Set([...(order.purchaseIds ?? []), purchase.id])],
        receipts: [...(order.receipts ?? []), {
          idempotencyKey: `legacy:${purchase.id}`,
          fingerprint: "",
          receiptDate: purchase.billDate,
          purchaseId: purchase.id,
          purchaseNumber: purchase.purchaseNumber,
          items: receiptLines,
        }],
      };
      writeRecords("purchase-orders.json", purchaseOrders);
    }
    return NextResponse.json(purchase, { status: 201 });
  } catch (error) {
    console.error("Purchases POST error:", error);
    return NextResponse.json({ error: "Purchase could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const data = await request.json() as PurchaseInput;
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid purchase ID is required." }, { status: 400 });
    const error = validate(data);
    if (error) return NextResponse.json({ error }, { status: 400 });
    const purchases = readRecords<Purchase>("purchases.json");
    const index = purchases.findIndex((purchase) => purchase.id === id);
    if (index < 0) return NextResponse.json({ error: "Purchase was not found." }, { status: 404 });
    const existing = purchases[index];
    if (Number(data.companyId) !== existing.companyId) return NextResponse.json({ error: "Purchase company cannot change after creation." }, { status: 400 });
    const supplier = readRecords<Supplier>("suppliers.json").find((entry) => entry.id === Number(data.supplierId) && entry.companyId === existing.companyId);
    if (!supplier) return NextResponse.json({ error: "Supplier does not belong to the selected company." }, { status: 400 });
    const billNumber = String(data.billNumber ?? "").trim();
    if (billNumber && purchases.some((purchase) => purchase.id !== id && purchase.companyId === existing.companyId && purchase.supplierId === supplier.id && purchase.billNumber.toLowerCase() === billNumber.toLowerCase() && purchase.status !== "Cancelled")) {
      return NextResponse.json({ error: "This supplier bill number already exists for the selected company." }, { status: 409 });
    }
    const returns = readRecords<import("@/lib/accounting-types").PurchaseReturn>("purchase-returns.json");
    const activeReturns = returns.filter((record) => record.purchaseId === id && record.status !== "Cancelled");
    const activeReturnTotal = activeReturns.reduce((sum, record) => sum + record.total, 0);
    const linkedReturnAmount = roundMoney(Math.max(0, existing.returnAmount - activeReturnTotal) + activeReturnTotal);
    const payments = readRecords<Payment>("payments.json");
    const linkedPayments = payments.filter((payment) => payment.documentType === "purchase" && payment.documentId === id && payment.status !== "Cancelled");
    const activePaymentTotal = linkedPayments.reduce((sum, payment) => sum + payment.amount, 0);
    const paymentMade = roundMoney(Math.max(0, existing.paymentMade - activePaymentTotal) + activePaymentTotal);
    const nextItems = buildItems(data.items);
    const returnedByLine = new Map<number, number>();
    const returnedByProduct = new Map<number, number>();
    for (const record of activeReturns) {
      for (const item of record.items) {
        if (Number.isInteger(item.purchaseItemId)) {
          const lineId = Number(item.purchaseItemId);
          returnedByLine.set(lineId, (returnedByLine.get(lineId) ?? 0) + item.quantity);
        } else if (item.productId !== null) {
          returnedByProduct.set(item.productId, (returnedByProduct.get(item.productId) ?? 0) + item.quantity);
        }
      }
    }
    for (const [lineId, quantity] of returnedByLine) {
      const previousItem = existing.items.find((item) => item.id === lineId);
      const nextItem = nextItems.find((item) => item.id === lineId);
      if (!previousItem || !nextItem || nextItem.productId !== previousItem.productId || nextItem.quantity + 0.000001 < quantity) {
        return NextResponse.json({ error: "A purchase line referenced by an active return cannot be removed, changed or reduced below its returned quantity." }, { status: 400 });
      }
    }
    for (const [productId, quantity] of returnedByProduct) {
      const nextQuantity = nextItems.filter((item) => item.productId === productId).reduce((sum, item) => sum + item.quantity, 0);
      if (nextQuantity + 0.000001 < quantity) return NextResponse.json({ error: "Purchase quantity cannot be reduced below the quantity already returned for a product." }, { status: 400 });
    }
    const nextTotal = calculateTax(nextItems, data.taxMode === "interstate" ? "interstate" : "local").total;
    if (nextTotal + 0.001 < paymentMade + linkedReturnAmount) return NextResponse.json({ error: "Bill total cannot be reduced below its recorded payments and active returns." }, { status: 400 });
    if (data.status === "Cancelled" && (paymentMade > 0 || linkedReturnAmount > 0)) return NextResponse.json({ error: "A bill with recorded payments or returns cannot be cancelled. Reverse those entries first." }, { status: 409 });
    if (data.status === "Cancelled") {
      const cancellationError = purchaseCancellationError(existing);
      if (cancellationError) return NextResponse.json({ error: cancellationError }, { status: 409 });
    }
    const taxMode = taxModeForStates(existing.companySnapshot.state, supplier.state, data.taxMode === "interstate" ? "interstate" : "local");
    purchases[index] = normalizePurchase({ ...data, taxMode }, id, existing.purchaseNumber, existing.companyId, existing.companySnapshot, supplier, paymentMade, linkedReturnAmount, existing.purchaseOrderId ?? null);
    writeRecords("purchases.json", purchases);
    return NextResponse.json(purchases[index]);
  } catch (error) {
    console.error("Purchases PUT error:", error);
    return NextResponse.json({ error: "Purchase could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const data = await request.json() as { id?: unknown };
    const id = Number(data.id);
    const purchases = readRecords<Purchase>("purchases.json");
    const index = purchases.findIndex((purchase) => purchase.id === id);
    if (index < 0) return NextResponse.json({ error: "Purchase was not found." }, { status: 404 });
    const purchase = purchases[index];
    const activePayments = readRecords<Payment>("payments.json").some((payment) => payment.documentType === "purchase" && payment.documentId === id && payment.status !== "Cancelled");
    const activeReturns = readRecords<PurchaseReturn>("purchase-returns.json").some((record) => record.purchaseId === id && record.status !== "Cancelled");
    if (purchase.paymentMade > 0 || purchase.returnAmount > 0 || activePayments || activeReturns) return NextResponse.json({ error: "A bill with recorded payments or returns cannot be cancelled. Reverse those entries first." }, { status: 409 });
    const cancellationError = purchaseCancellationError(purchase);
    if (cancellationError) return NextResponse.json({ error: cancellationError }, { status: 409 });
    purchases[index] = { ...purchases[index], status: "Cancelled", payable: 0 };
    writeRecords("purchases.json", purchases);
    return NextResponse.json({ success: true, purchase: purchases[index] });
  } catch (error) {
    console.error("Purchases DELETE error:", error);
    return NextResponse.json({ error: "Purchase could not be cancelled." }, { status: 500 });
  }
}
