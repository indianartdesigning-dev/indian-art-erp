import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { buildItems, calculateTax, financialYearForDate, roundMoney } from "@/lib/accounting-math";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import type { Purchase, PurchaseOrder, PurchaseOrderReceipt, PurchaseOrderReceiptLine } from "@/lib/accounting-types";

type ReceiptInput = {
  companyId?: unknown;
  purchaseOrderId?: unknown;
  receiptDate?: unknown;
  idempotencyKey?: unknown;
  items?: unknown;
};

type ReceiptLineInput = { purchaseOrderItemId?: unknown; quantity?: unknown };
type RequestedLine = { purchaseOrderItemId: number; quantity: number };

function receivedQuantity(order: PurchaseOrder, item: PurchaseOrder["items"][number]) {
  if (Number.isFinite(item.receivedQuantity)) return Math.min(item.quantity, Math.max(0, Number(item.receivedQuantity)));
  return order.purchaseId ? item.quantity : 0;
}

function fingerprint(receiptDate: string, lines: RequestedLine[]) {
  return JSON.stringify({
    receiptDate,
    items: [...lines].sort((left, right) => left.purchaseOrderItemId - right.purchaseOrderItemId),
  });
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function applyReceipt(
  order: PurchaseOrder,
  purchase: Purchase,
  key: string,
  requestFingerprint: string,
  receiptDate: string,
  lines: PurchaseOrderReceiptLine[],
) {
  const receivedByItem = new Map(lines.map((line) => [line.purchaseOrderItemId, line.previouslyReceivedQuantity + line.receivedQuantity]));
  const items = order.items.map((item) => ({
    ...item,
    receivedQuantity: receivedByItem.get(item.id) ?? receivedQuantity(order, item),
  }));
  const fullyReceived = items.every((item) => item.receivedQuantity! >= item.quantity - 0.000001);
  const nextStatus = fullyReceived ? "Completed/Received" : "Partially Received";
  const receipt: PurchaseOrderReceipt = {
    idempotencyKey: key,
    fingerprint: requestFingerprint,
    receiptDate,
    purchaseId: purchase.id,
    purchaseNumber: purchase.purchaseNumber,
    items: lines,
  };
  const updatedOrder: PurchaseOrder = {
    ...order,
    items,
    status: nextStatus,
    statusHistory: [...(order.statusHistory ?? []), {
      date: new Date().toISOString(),
      from: order.status,
      to: nextStatus,
      notes: `Receipt ${purchase.purchaseNumber} recorded`,
    }],
    purchaseId: fullyReceived ? purchase.id : order.purchaseId ?? null,
    purchaseIds: [...new Set([...(order.purchaseIds ?? []), purchase.id])],
    receipts: [...(order.receipts ?? []), receipt],
  };
  return updatedOrder;
}

function duplicateResponse(order: PurchaseOrder, key: string, requestFingerprint: string, purchases: Purchase[]) {
  const receipt = order.receipts?.find((entry) => entry.idempotencyKey === key);
  if (receipt) {
    if (receipt.fingerprint !== requestFingerprint) return NextResponse.json({ error: "This receipt request key was already used for different quantities or a different date." }, { status: 409 });
    const purchase = purchases.find((entry) => entry.id === receipt.purchaseId && entry.companyId === order.companyId);
    if (!purchase) return NextResponse.json({ error: "The purchase bill for this receipt is missing; contact an administrator before retrying." }, { status: 409 });
    return NextResponse.json({ receipt, purchase, order: { ...order, status: order.status } });
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as ReceiptInput;
    const companyId = Number(data.companyId);
    const orderId = Number(data.purchaseOrderId);
    const receiptDate = String(data.receiptDate ?? "");
    const key = String(data.idempotencyKey ?? "").trim();
    if (!Number.isInteger(companyId) || companyId <= 0 || !Number.isInteger(orderId) || orderId <= 0 || !validDate(receiptDate)) {
      return NextResponse.json({ error: "A valid company, purchase order, and receipt date are required." }, { status: 400 });
    }
    if (!key || key.length > 128) return NextResponse.json({ error: "A receipt request key is required and must be 128 characters or fewer." }, { status: 400 });
    if (!Array.isArray(data.items) || data.items.length === 0) return NextResponse.json({ error: "Enter a positive quantity for at least one order item." }, { status: 400 });

    const orders = readRecords<PurchaseOrder>("purchase-orders.json");
    const orderIndex = orders.findIndex((entry) => entry.id === orderId && entry.companyId === companyId);
    if (orderIndex < 0) return NextResponse.json({ error: "Purchase order was not found for this company." }, { status: 404 });
    const order = orders[orderIndex];
    if (order.status === "Cancelled") return NextResponse.json({ error: "A cancelled purchase order cannot receive items." }, { status: 409 });
    if (!["Approved", "Sent to Supplier", "Pending", "Partially Received"].includes(order.status)) {
      return NextResponse.json({ error: "Approve or send the purchase order before receiving items." }, { status: 409 });
    }

    const requestedLines: RequestedLine[] = [];
    const seen = new Set<number>();
    for (const candidate of data.items as ReceiptLineInput[]) {
      const itemId = Number(candidate.purchaseOrderItemId);
      const quantity = Number(candidate.quantity);
      if (!Number.isInteger(itemId) || !Number.isFinite(quantity) || quantity <= 0 || seen.has(itemId)) {
        return NextResponse.json({ error: "Each receipt line must have a unique order item and a positive quantity." }, { status: 400 });
      }
      if (!order.items.some((item) => item.id === itemId)) return NextResponse.json({ error: "A receipt item does not belong to this purchase order." }, { status: 400 });
      seen.add(itemId);
      requestedLines.push({ purchaseOrderItemId: itemId, quantity: roundMoney(quantity) });
    }
    const requestFingerprint = fingerprint(receiptDate, requestedLines);
    const purchases = readRecords<Purchase>("purchases.json");
    const duplicate = duplicateResponse(order, key, requestFingerprint, purchases);
    if (duplicate) return duplicate;

    const recoveredPurchase = purchases.find((entry) =>
      entry.companyId === companyId
      && entry.purchaseOrderId === orderId
      && entry.purchaseOrderReceiptKey === key);
    if (recoveredPurchase) {
      if (recoveredPurchase.purchaseOrderReceiptFingerprint !== requestFingerprint || !recoveredPurchase.purchaseOrderReceiptLines?.length) {
        return NextResponse.json({ error: "This receipt request key was already used for a different or incomplete receipt." }, { status: 409 });
      }
      const recoveredOrder = applyReceipt(order, recoveredPurchase, key, requestFingerprint, receiptDate, recoveredPurchase.purchaseOrderReceiptLines);
      orders[orderIndex] = recoveredOrder;
      writeRecords("purchase-orders.json", orders);
      return NextResponse.json({ receipt: recoveredOrder.receipts!.at(-1), purchase: recoveredPurchase, order: recoveredOrder });
    }

    const receiptLines: PurchaseOrderReceiptLine[] = [];
    const billItems = [];
    for (const requested of requestedLines) {
      const orderItem = order.items.find((item) => item.id === requested.purchaseOrderItemId)!;
      const previouslyReceivedQuantity = receivedQuantity(order, orderItem);
      const remainingQuantity = roundMoney(orderItem.quantity - previouslyReceivedQuantity);
      if (requested.quantity > remainingQuantity + 0.000001) {
        return NextResponse.json({ error: `Received quantity exceeds the remaining ${remainingQuantity} for ${orderItem.productName}.` }, { status: 400 });
      }
      receiptLines.push({
        purchaseOrderItemId: orderItem.id,
        orderedQuantity: orderItem.quantity,
        previouslyReceivedQuantity,
        receivedQuantity: requested.quantity,
        remainingQuantity: roundMoney(remainingQuantity - requested.quantity),
      });
      billItems.push({ ...orderItem, quantity: requested.quantity });
    }

    const company = readCompanies().find((entry) => entry.id === companyId && entry.active);
    if (!company) return NextResponse.json({ error: "The purchase order company is unavailable." }, { status: 400 });
    const companyPurchases = purchases.filter((entry) => entry.companyId === companyId);
    const financialYear = financialYearForDate(receiptDate);
    const prefix = `${company.code}-PUR-${financialYear.replace("FY ", "")}`;
    const pattern = new RegExp(`^${prefix}-(\\d+)$`);
    const sequence = companyPurchases.reduce((max, entry) => {
      const match = entry.purchaseNumber.match(pattern);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;
    const items = buildItems(billItems);
    const totals = calculateTax(items, order.taxMode);
    const purchase: Purchase = {
      id: purchases.reduce((max, entry) => Math.max(max, entry.id), 0) + 1,
      purchaseNumber: `${prefix}-${String(sequence).padStart(4, "0")}`,
      purchaseOrderId: order.id,
      billNumber: "",
      billDate: receiptDate,
      dueDate: "",
      companyId,
      companySnapshot: order.companySnapshot,
      supplierId: order.supplierId,
      supplierSnapshot: order.supplierSnapshot,
      items,
      taxMode: order.taxMode,
      ...totals,
      paymentMade: 0,
      returnAmount: 0,
      payable: totals.total,
      status: "Unpaid",
      notes: `Received against Purchase Order ${order.orderNumber}.`,
      financialYear,
      purchaseOrderReceiptKey: key,
      purchaseOrderReceiptFingerprint: requestFingerprint,
      purchaseOrderReceiptLines: receiptLines,
    };

    purchases.unshift(purchase);
    writeRecords("purchases.json", purchases);
    const updatedOrder = applyReceipt(order, purchase, key, requestFingerprint, receiptDate, receiptLines);
    orders[orderIndex] = updatedOrder;
    writeRecords("purchase-orders.json", orders);
    return NextResponse.json({ receipt: updatedOrder.receipts!.at(-1), purchase, order: updatedOrder }, { status: 201 });
  } catch (error) {
    console.error("Purchase order receipt POST error:", error);
    return NextResponse.json({ error: "Purchase order receipt could not be saved." }, { status: 500 });
  }
}
