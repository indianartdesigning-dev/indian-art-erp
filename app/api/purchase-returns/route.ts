import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { buildItems, calculateTax, financialYearForDate, roundMoney } from "@/lib/accounting-math";
import { inventorySnapshot } from "@/lib/inventory";
import type { AccountingItem, Purchase, PurchaseReturn } from "@/lib/accounting-types";

type ReturnInput = {
  id?: unknown;
  companyId?: unknown;
  purchaseId?: unknown;
  returnDate?: unknown;
  reason?: unknown;
  items?: unknown;
  idempotencyKey?: unknown;
};
type ReturnItemInput = { purchaseItemId?: unknown; productId?: unknown; quantity?: unknown };

function quantityByPurchaseLine(records: PurchaseReturn[], purchaseId: number) {
  const quantities = new Map<number, number>();
  for (const record of records) {
    if (record.purchaseId !== purchaseId || record.status === "Cancelled") continue;
    for (const item of record.items) {
      if (Number.isInteger(item.purchaseItemId)) {
        const id = Number(item.purchaseItemId);
        quantities.set(id, (quantities.get(id) ?? 0) + item.quantity);
      } else if (item.productId !== null) {
        quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
      }
    }
  }
  return quantities;
}

function returnFingerprint(returnDate: string, reason: string, input: unknown) {
  const items = Array.isArray(input) ? input as ReturnItemInput[] : [];
  return JSON.stringify({
    returnDate,
    reason: reason.trim(),
    items: items.map((item) => ({ purchaseItemId: Number(item.purchaseItemId), productId: Number(item.productId) || null, quantity: roundMoney(Number(item.quantity)) }))
      .sort((left, right) => left.purchaseItemId - right.purchaseItemId),
  });
}

function makeReturnItems(input: unknown, purchase: Purchase, existing: PurchaseReturn[], excludedId?: number) {
  if (!Array.isArray(input) || input.length === 0) return { error: "Add at least one returned purchase item." as const };
  const activeRecords = existing.filter((record) => record.id !== excludedId && record.status !== "Cancelled");
  const returned = quantityByPurchaseLine(activeRecords, purchase.id);
  const products = readRecords<{ id: number; stockTracked?: boolean }>("products.json");
  const trackedProductIds = new Set(products.filter((product) => product.stockTracked === true).map((product) => product.id));
  const availableStock = new Map(inventorySnapshot(purchase.companyId).balances.map((balance) => [balance.productId, balance.onHand]));
  const existingReturnQuantities = new Map<number, number>();
  if (excludedId) {
    for (const record of existing.filter((entry) => entry.id === excludedId && entry.status !== "Cancelled")) {
      for (const item of record.items) {
        if (item.productId) existingReturnQuantities.set(item.productId, (existingReturnQuantities.get(item.productId) ?? 0) + item.quantity);
      }
    }
  }
  const seen = new Set<number>();
  const items: Array<AccountingItem & { purchaseItemId: number }> = [];
  for (const candidate of input as ReturnItemInput[]) {
    const quantity = Number(candidate.quantity);
    const requestedLineId = Number(candidate.purchaseItemId);
    const purchaseItem = Number.isInteger(requestedLineId)
      ? purchase.items.find((item) => item.id === requestedLineId)
      : purchase.items.find((item) => item.productId === Number(candidate.productId));
    if (!purchaseItem || !Number.isFinite(quantity) || quantity <= 0) return { error: "Each returned item must match the purchase bill and have a positive quantity." as const };
    if (seen.has(purchaseItem.id)) return { error: "A purchase bill line can appear only once in a return." as const };
    seen.add(purchaseItem.id);
    const returnKey = Number.isInteger(requestedLineId) ? purchaseItem.id : (purchaseItem.productId ?? purchaseItem.id);
    const previousQuantity = returned.get(returnKey) ?? 0;
    const siblingPurchaseQuantity = Number.isInteger(requestedLineId)
      ? purchaseItem.quantity
      : purchase.items.filter((item) => item.productId === purchaseItem.productId).reduce((sum, item) => sum + item.quantity, 0);
    if (previousQuantity + quantity > siblingPurchaseQuantity + 0.000001) {
      return { error: `Return quantity exceeds purchased quantity for ${purchaseItem.productName}.` as const };
    }
    if (purchaseItem.productId && trackedProductIds.has(purchaseItem.productId)) {
      const onHand = (availableStock.get(purchaseItem.productId) ?? 0) + (existingReturnQuantities.get(purchaseItem.productId) ?? 0);
      if (quantity > onHand + 0.000001) {
        return { error: `Return quantity exceeds available stock (${onHand}) for ${purchaseItem.productName}.` as const };
      }
      availableStock.set(purchaseItem.productId, onHand - quantity);
    }
    items.push({ ...buildItems([{ ...purchaseItem, quantity }])[0], id: purchaseItem.id, purchaseItemId: purchaseItem.id });
    returned.set(returnKey, previousQuantity + quantity);
  }
  return { items };
}

function refreshPurchaseBalance(purchases: Purchase[], purchaseId: number, returns: PurchaseReturn[]) {
  const index = purchases.findIndex((purchase) => purchase.id === purchaseId);
  if (index < 0) return;
  const purchase = purchases[index];
  const purchaseReturns = returns.filter((record) => record.purchaseId === purchaseId);
  const activeReturns = purchaseReturns.filter((record) => record.status !== "Cancelled");
  const returnAmount = purchaseReturns.length
    ? roundMoney(activeReturns.reduce((sum, record) => sum + record.total, 0))
    : purchase.returnAmount;
  const payable = roundMoney(Math.max(0, purchase.total - purchase.paymentMade - returnAmount));
  purchases[index] = {
    ...purchase,
    returnAmount,
    payable: purchase.status === "Cancelled" ? 0 : payable,
    status: purchase.status === "Cancelled" ? "Cancelled" : payable <= 0 ? "Paid" : purchase.paymentMade > 0 ? "Partially Paid" : purchase.dueDate && purchase.dueDate < new Date().toISOString().slice(0, 10) ? "Overdue" : "Unpaid",
  };
}

export async function GET(request: Request) {
  try {
    const companyId = Number(new URL(request.url).searchParams.get("companyId"));
    let returns = readRecords<PurchaseReturn>("purchase-returns.json");
    if (companyId) returns = returns.filter((record) => record.companyId === companyId);
    return NextResponse.json(returns);
  } catch (error) {
    console.error("Purchase returns GET error:", error);
    return NextResponse.json({ error: "Purchase returns could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as ReturnInput;
    const companyId = Number(data.companyId);
    const purchaseId = Number(data.purchaseId);
    const returnDate = String(data.returnDate ?? "");
    if (!Number.isInteger(companyId) || companyId <= 0 || !Number.isInteger(purchaseId) || purchaseId <= 0 || !returnDate || Number.isNaN(Date.parse(`${returnDate}T00:00:00`))) {
      return NextResponse.json({ error: "Company, purchase bill, and a valid return date are required." }, { status: 400 });
    }
    if (!readCompanies().some((company) => company.id === companyId)) return NextResponse.json({ error: "Company was not found." }, { status: 404 });
    const purchases = readRecords<Purchase>("purchases.json");
    const purchase = purchases.find((entry) => entry.id === purchaseId && entry.companyId === companyId && entry.status !== "Cancelled");
    if (!purchase) return NextResponse.json({ error: "An active purchase bill was not found for this company." }, { status: 404 });
    if (returnDate < purchase.billDate) return NextResponse.json({ error: "Return date cannot be before the original purchase bill." }, { status: 400 });
    const records = readRecords<PurchaseReturn>("purchase-returns.json");
    const idempotencyKey = String(data.idempotencyKey ?? "").trim();
    const requestFingerprint = returnFingerprint(returnDate, String(data.reason ?? ""), data.items);
    if (idempotencyKey) {
      const duplicate = records.find((record) => record.purchaseId === purchaseId && record.status !== "Cancelled" && record.idempotencyKey === idempotencyKey);
      if (duplicate) return duplicate.idempotencyFingerprint === requestFingerprint
        ? NextResponse.json(duplicate)
        : NextResponse.json({ error: "This return request key was already used for different details." }, { status: 409 });
    }
    const result = makeReturnItems(data.items, purchase, records);
    if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
    const items = result.items;
    const totals = calculateTax(items, purchase.taxMode);
    const financialYear = financialYearForDate(returnDate);
    const prefix = `${purchase.companySnapshot.code}-PR-${financialYear.replace("FY ", "")}`;
    const pattern = new RegExp(`^${prefix}-(\\d+)$`);
    const sequence = records.reduce((max, record) => { const match = record.returnNumber.match(pattern); return match ? Math.max(max, Number(match[1])) : max; }, 0) + 1;
    const record: PurchaseReturn = {
      id: records.reduce((max, existing) => Math.max(max, existing.id), 0) + 1,
      returnNumber: `${prefix}-${String(sequence).padStart(4, "0")}`,
      purchaseId,
      purchaseNumber: purchase.purchaseNumber,
      returnDate,
      companyId,
      companySnapshot: purchase.companySnapshot,
      supplierId: purchase.supplierId,
      supplierName: purchase.supplierSnapshot.name,
      items,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      taxableAmount: totals.taxableAmount,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      total: totals.total,
      reason: String(data.reason ?? "").trim(),
      financialYear,
      idempotencyKey: idempotencyKey || undefined,
      idempotencyFingerprint: idempotencyKey ? requestFingerprint : undefined,
      status: "Recorded",
    };
    records.unshift(record);
    refreshPurchaseBalance(purchases, purchaseId, records);
    writeRecords("purchases.json", purchases);
    writeRecords("purchase-returns.json", records);
    return NextResponse.json(record, { status: 201 });
  } catch (error) {
    console.error("Purchase returns POST error:", error);
    return NextResponse.json({ error: "Purchase return could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const data = await request.json() as ReturnInput;
    const id = Number(data.id);
    const purchaseId = Number(data.purchaseId);
    const returnDate = String(data.returnDate ?? "");
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(purchaseId) || purchaseId <= 0 || !returnDate || Number.isNaN(Date.parse(`${returnDate}T00:00:00`))) {
      return NextResponse.json({ error: "A valid return, purchase bill, and return date are required." }, { status: 400 });
    }
    const records = readRecords<PurchaseReturn>("purchase-returns.json");
    const index = records.findIndex((record) => record.id === id);
    if (index < 0) return NextResponse.json({ error: "Purchase return was not found." }, { status: 404 });
    const existing = records[index];
    if (existing.status === "Cancelled") return NextResponse.json({ error: "A cancelled return cannot be edited." }, { status: 409 });
    if (existing.purchaseId !== purchaseId || existing.companyId !== Number(data.companyId)) return NextResponse.json({ error: "A return cannot be moved to another purchase bill or company." }, { status: 400 });
    const purchases = readRecords<Purchase>("purchases.json");
    const purchase = purchases.find((entry) => entry.id === purchaseId && entry.companyId === existing.companyId);
    if (!purchase) return NextResponse.json({ error: "Original purchase bill was not found." }, { status: 404 });
    if (returnDate < purchase.billDate) return NextResponse.json({ error: "Return date cannot be before the original purchase bill." }, { status: 400 });
    const result = makeReturnItems(data.items, purchase, records, id);
    if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
    const totals = calculateTax(result.items, purchase.taxMode);
    records[index] = {
      ...existing,
      items: result.items,
      returnDate,
      reason: String(data.reason ?? "").trim(),
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      taxableAmount: totals.taxableAmount,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      total: totals.total,
      financialYear: financialYearForDate(returnDate),
    };
    refreshPurchaseBalance(purchases, purchaseId, records);
    writeRecords("purchases.json", purchases);
    writeRecords("purchase-returns.json", records);
    return NextResponse.json(records[index]);
  } catch (error) {
    console.error("Purchase returns PUT error:", error);
    return NextResponse.json({ error: "Purchase return could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const data = await request.json() as { id?: unknown };
    const id = Number(data.id);
    const records = readRecords<PurchaseReturn>("purchase-returns.json");
    const index = records.findIndex((record) => record.id === id);
    if (index < 0) return NextResponse.json({ error: "Purchase return was not found." }, { status: 404 });
    if (records[index].status === "Cancelled") return NextResponse.json({ error: "Purchase return is already cancelled." }, { status: 409 });
    records[index] = { ...records[index], status: "Cancelled" };
    const purchases = readRecords<Purchase>("purchases.json");
    refreshPurchaseBalance(purchases, records[index].purchaseId, records);
    writeRecords("purchases.json", purchases);
    writeRecords("purchase-returns.json", records);
    return NextResponse.json({ success: true, record: records[index] });
  } catch (error) {
    console.error("Purchase returns DELETE error:", error);
    return NextResponse.json({ error: "Purchase return could not be cancelled." }, { status: 500 });
  }
}
