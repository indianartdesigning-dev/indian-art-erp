import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { buildItems, calculateTax, financialYearForDate, taxModeForStates } from "@/lib/accounting-math";
import type { Purchase, PurchaseOrder, Supplier, TaxMode } from "@/lib/accounting-types";
import { snapshotCompany } from "@/lib/company-types";

type PurchaseOrderInput = Partial<PurchaseOrder> & { taxMode?: TaxMode; items?: unknown };

function normalize(data: PurchaseOrderInput, id: number, number: string, company: ReturnType<typeof snapshotCompany>, supplier: Supplier, status: PurchaseOrder["status"], statusHistory: NonNullable<PurchaseOrder["statusHistory"]>): PurchaseOrder {
  const items = buildItems(data.items).map((item, index) => ({ ...item, id: index + 1, receivedQuantity: 0 }));
  const total = calculateTax(items, data.taxMode === "interstate" ? "interstate" : "local").total;
  const date = String(data.date ?? "");
  const taxMode: TaxMode = data.taxMode === "interstate" ? "interstate" : "local";
  return {
    id,
    orderNumber: number,
    date,
    companyId: company.id,
    companySnapshot: company,
    supplierId: supplier.id,
    supplierSnapshot: supplier,
    items,
    taxMode,
    total,
    status,
    statusHistory,
    expectedDeliveryDate: String(data.expectedDeliveryDate ?? ""),
    deliveryLocation: String(data.deliveryLocation ?? "").trim(),
    deliveryInstructions: String(data.deliveryInstructions ?? "").trim(),
    terms: String(data.terms ?? "").trim(),
    notes: String(data.notes ?? "").trim(),
    financialYear: financialYearForDate(date),
  };
}

function receivedQuantity(order: PurchaseOrder, item: PurchaseOrder["items"][number]) {
  if (Number.isFinite(item.receivedQuantity)) return Math.min(item.quantity, Math.max(0, Number(item.receivedQuantity)));
  return order.purchaseId ? item.quantity : 0;
}

function receiptStatus(order: PurchaseOrder, items = order.items): PurchaseOrder["status"] {
  if (order.status === "Cancelled") return "Cancelled";
  const received = items.map((item) => receivedQuantity(order, item));
  if (received.length && received.every((quantity, index) => quantity >= items[index].quantity - 0.000001)) return "Completed/Received";
  if (received.some((quantity) => quantity > 0)) return "Partially Received";
  return order.status;
}

function withReceiptState(order: PurchaseOrder): PurchaseOrder {
  const items = order.items.map((item) => ({ ...item, receivedQuantity: receivedQuantity(order, item) }));
  return { ...order, items, status: receiptStatus(order, items) };
}

function nextNumber(orders: PurchaseOrder[], code: string, date: string) {
  const fy = financialYearForDate(date).replace("FY ", "");
  const prefix = `${code}-PO-${fy}`;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  const max = orders.reduce((value, order) => { const match = order.orderNumber.match(pattern); return match ? Math.max(value, Number(match[1])) : value; }, 0);
  return `${prefix}-${String(max + 1).padStart(4, "0")}`;
}

function validate(data: PurchaseOrderInput) {
  const date = String(data.date ?? "");
  if (!Number.isInteger(Number(data.companyId)) || Number(data.companyId) <= 0 || !Number.isInteger(Number(data.supplierId)) || Number(data.supplierId) <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00`))) return "Company, supplier, and a valid order date are required.";
  if (!Array.isArray(data.items) || !data.items.length) return "Add at least one purchase order item.";
  if ((data.items as Array<{ productName?: string; quantity?: unknown; rate?: unknown; discountPercent?: unknown; gstRate?: unknown }>).some((item) =>
    !String(item.productName ?? "").trim()
    || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0
    || !Number.isFinite(Number(item.rate)) || Number(item.rate) < 0
    || !Number.isFinite(Number(item.discountPercent)) || Number(item.discountPercent) < 0 || Number(item.discountPercent) > 100
    || !Number.isFinite(Number(item.gstRate)) || Number(item.gstRate) < 0 || Number(item.gstRate) > 100
  )) return "Check each item quantity, rate, discount, and GST.";
  return null;
}

export async function GET(request: Request) {
  try {
    const companyId = Number(new URL(request.url).searchParams.get("companyId"));
    const purchases = readRecords<Purchase>("purchases.json");
    let orders = readRecords<PurchaseOrder>("purchase-orders.json").map(withReceiptState);
    if (companyId) orders = orders.filter((order) => order.companyId === companyId);
    orders = orders.map((order) => ({
      ...order,
      receipts: order.receipts?.length ? order.receipts : (order.purchaseId
        ? purchases.filter((purchase) => purchase.id === order.purchaseId && purchase.companyId === order.companyId).map((purchase) => ({
          idempotencyKey: `legacy:${purchase.id}`,
          fingerprint: "",
          receiptDate: purchase.billDate,
          purchaseId: purchase.id,
          purchaseNumber: purchase.purchaseNumber,
          items: order.items.map((item) => ({
            purchaseOrderItemId: item.id,
            orderedQuantity: item.quantity,
            previouslyReceivedQuantity: 0,
            receivedQuantity: item.quantity,
            remainingQuantity: 0,
          })),
        }))
        : []),
    }));
    return NextResponse.json(orders);
  } catch (error) { console.error("Purchase orders GET error:", error); return NextResponse.json({ error: "Purchase orders could not be loaded." }, { status: 500 }); }
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as PurchaseOrderInput;
    const error = validate(data);
    if (error) return NextResponse.json({ error }, { status: 400 });
    const company = readCompanies().find((entry) => entry.id === Number(data.companyId) && entry.active);
    const supplier = readRecords<Supplier>("suppliers.json").find((entry) => entry.id === Number(data.supplierId) && entry.companyId === Number(data.companyId) && entry.active);
    if (!company || !supplier) return NextResponse.json({ error: "Select an active company supplier pair." }, { status: 400 });
    const orders = readRecords<PurchaseOrder>("purchase-orders.json");
    const id = orders.reduce((max, order) => Math.max(max, order.id), 0) + 1;
    const status = data.status === "Pending Approval" ? "Pending Approval" : "Draft";
    const taxMode = taxModeForStates(company.state, supplier.state, data.taxMode === "interstate" ? "interstate" : "local");
    const order = normalize({ ...data, taxMode }, id, nextNumber(orders, company.code, String(data.date)), snapshotCompany(company), supplier, status, [{ date: new Date().toISOString(), to: status, notes: "Purchase order created" }]);
    orders.unshift(order); writeRecords("purchase-orders.json", orders);
    return NextResponse.json(order, { status: 201 });
  } catch (error) { console.error("Purchase orders POST error:", error); return NextResponse.json({ error: "Purchase order could not be saved." }, { status: 500 }); }
}

export async function PUT(request: Request) {
  try {
    const data = await request.json() as PurchaseOrderInput;
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid purchase order ID is required." }, { status: 400 });
    const error = validate(data); if (error) return NextResponse.json({ error }, { status: 400 });
    const orders = readRecords<PurchaseOrder>("purchase-orders.json");
    const index = orders.findIndex((order) => order.id === id);
    if (index < 0) return NextResponse.json({ error: "Purchase order was not found." }, { status: 404 });
    const existing = orders[index];
    if (Number(data.companyId) !== existing.companyId) return NextResponse.json({ error: "Purchase order company cannot be changed." }, { status: 400 });
    if (!["Draft", "Pending Approval", "Pending"].includes(existing.status)) return NextResponse.json({ error: "Only draft or pending-approval purchase orders can be edited." }, { status: 409 });
    if (withReceiptState(existing).items.some((item) => receivedQuantity(existing, item) > 0)) return NextResponse.json({ error: "A purchase order with receipts can no longer be edited." }, { status: 409 });
    const supplier = readRecords<Supplier>("suppliers.json").find((entry) => entry.id === Number(data.supplierId) && entry.companyId === existing.companyId);
    if (!supplier) return NextResponse.json({ error: "Supplier not found for this company." }, { status: 400 });
    const taxMode = taxModeForStates(existing.companySnapshot.state, supplier.state, data.taxMode === "interstate" ? "interstate" : "local");
    const updated = normalize({ ...data, taxMode }, id, existing.orderNumber, existing.companySnapshot, supplier, existing.status, existing.statusHistory ?? []);
    orders[index] = { ...updated, purchaseId: existing.purchaseId ?? null, purchaseIds: existing.purchaseIds ?? [], receipts: existing.receipts ?? [] };
    writeRecords("purchase-orders.json", orders);
    return NextResponse.json(orders[index]);
  } catch (error) { console.error("Purchase orders PUT error:", error); return NextResponse.json({ error: "Purchase order could not be updated." }, { status: 500 }); }
}

export async function PATCH(request: Request) {
  try {
    const data = await request.json() as { id?: unknown; status?: unknown; notes?: unknown };
    const id = Number(data.id);
    const nextStatus = String(data.status ?? "") as PurchaseOrder["status"];
    const orders = readRecords<PurchaseOrder>("purchase-orders.json");
    const index = orders.findIndex((order) => order.id === id);
    if (index < 0) return NextResponse.json({ error: "Purchase order was not found." }, { status: 404 });
    const order = orders[index];
    const transitions: Record<string, string[]> = {
      Draft: ["Pending Approval", "Cancelled"],
      "Pending Approval": ["Draft", "Approved", "Cancelled"],
      Approved: ["Sent to Supplier", "Cancelled"],
      "Sent to Supplier": ["Cancelled"],
      Pending: ["Cancelled"],
    };
    if (!transitions[order.status]?.includes(nextStatus)) {
      return NextResponse.json({ error: `Status cannot change from ${order.status} to ${nextStatus}.` }, { status: 409 });
    }
    if (nextStatus === "Cancelled" && order.items.some((item) => receivedQuantity(order, item) > 0)) {
      return NextResponse.json({ error: "An order with received quantities cannot be cancelled." }, { status: 409 });
    }
    const history = order.statusHistory ?? [];
    orders[index] = {
      ...order,
      status: nextStatus,
      statusHistory: [...history, { date: new Date().toISOString(), from: order.status, to: nextStatus, notes: String(data.notes ?? "").trim().slice(0, 500) }],
    };
    writeRecords("purchase-orders.json", orders);
    return NextResponse.json(orders[index]);
  } catch (error) {
    console.error("Purchase order status error:", error);
    return NextResponse.json({ error: "Purchase order status could not be changed." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const data = await request.json() as { id?: unknown };
    const id = Number(data.id);
    const orders = readRecords<PurchaseOrder>("purchase-orders.json");
    const index = orders.findIndex((order) => order.id === id);
    if (index < 0) return NextResponse.json({ error: "Purchase order was not found." }, { status: 404 });
    if (orders[index].status === "Cancelled") return NextResponse.json({ error: "Purchase order is already cancelled." }, { status: 409 });
    if (orders[index].items.some((item) => receivedQuantity(orders[index], item) > 0)) return NextResponse.json({ error: "An order with received quantities cannot be cancelled." }, { status: 409 });
    orders[index] = {
      ...orders[index],
      status: "Cancelled",
      statusHistory: [...(orders[index].statusHistory ?? []), { date: new Date().toISOString(), from: orders[index].status, to: "Cancelled", notes: "Cancelled" }],
    };
    writeRecords("purchase-orders.json", orders);
    return NextResponse.json({ success: true, order: orders[index] });
  } catch (error) { console.error("Purchase orders DELETE error:", error); return NextResponse.json({ error: "Purchase order could not be cancelled." }, { status: 500 }); }
}
