import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { amountInDateRange, financialYearForDate, roundMoney } from "@/lib/accounting-math";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { inventorySnapshot } from "@/lib/inventory";
import type { InventoryMovement, InventoryMovementType } from "@/lib/accounting-types";

type Product = { id: number; name: string; unit: string; stockTracked?: boolean };
type AdjustmentInput = {
  companyId?: unknown;
  productId?: unknown;
  date?: unknown;
  movementType?: unknown;
  quantity?: unknown;
  unitCost?: unknown;
  location?: unknown;
  remarks?: unknown;
  idempotencyKey?: unknown;
};

const adjustmentTypes: InventoryMovementType[] = ["Opening Stock", "Adjustment In", "Adjustment Out"];

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = Number(params.get("companyId")) || undefined;
    const productId = Number(params.get("productId")) || undefined;
    const start = params.get("start") ?? "";
    const end = params.get("end") ?? "";
    const location = params.get("location") ?? "";
    const companyIds = companyId ? [companyId] : readCompanies().map((company) => company.id);
    const snapshots = companyIds.map((id) => inventorySnapshot(id, end || undefined));
    const movements = snapshots.flatMap((snapshot) => snapshot.movements).filter((movement) =>
      (!productId || movement.productId === productId)
      && (!location || movement.location === location)
      && amountInDateRange(movement.date, start || undefined, end || undefined));
    const balances = snapshots.flatMap((snapshot) => snapshot.balances).filter((balance) => !productId || balance.productId === productId);
    return NextResponse.json({ balances, movements });
  } catch (error) {
    console.error("Inventory GET error:", error);
    return NextResponse.json({ error: "Inventory could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as AdjustmentInput;
    const companyId = Number(data.companyId);
    const productId = Number(data.productId);
    const date = String(data.date ?? "");
    const movementType = data.movementType as InventoryMovementType;
    const quantity = Number(data.quantity);
    const unitCost = Number(data.unitCost ?? 0);
    const key = String(data.idempotencyKey ?? "").trim();
    const remarks = String(data.remarks ?? "").trim();
    if (!Number.isInteger(companyId) || companyId <= 0 || !Number.isInteger(productId) || productId <= 0 || !validDate(date)) {
      return NextResponse.json({ error: "Choose a company, product, and valid movement date." }, { status: 400 });
    }
    if (!adjustmentTypes.includes(movementType) || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitCost) || unitCost < 0) {
      return NextResponse.json({ error: "Choose a supported stock adjustment and enter valid quantity and unit cost." }, { status: 400 });
    }
    if (!remarks || remarks.length > 1000 || !key || key.length > 128) {
      return NextResponse.json({ error: "A reason and unique request key are required." }, { status: 400 });
    }
    const company = readCompanies().find((entry) => entry.id === companyId && entry.active);
    if (!company) return NextResponse.json({ error: "Select an active company." }, { status: 400 });
    const product = readRecords<Product>("products.json").find((entry) => entry.id === productId && entry.stockTracked === true);
    if (!product) return NextResponse.json({ error: "The selected product is not configured for stock tracking." }, { status: 400 });

    const isInbound = movementType === "Opening Stock" || movementType === "Adjustment In";
    const adjustments = readRecords<InventoryMovement>("stock-adjustments.json");
    const duplicate = adjustments.find((entry) => entry.idempotencyKey === key);
    if (duplicate) {
      const sameRequest = duplicate.companyId === companyId
        && duplicate.productId === productId
        && duplicate.date === date
        && duplicate.movementType === movementType
        && duplicate.quantityIn + duplicate.quantityOut === roundMoney(quantity)
        && (!isInbound || duplicate.unitCost === roundMoney(unitCost))
        && duplicate.location === String(data.location ?? "").trim().slice(0, 120)
        && duplicate.remarks === remarks;
      return sameRequest
        ? NextResponse.json(duplicate)
        : NextResponse.json({ error: "This request key was already used for a different stock movement." }, { status: 409 });
    }
    if (movementType === "Opening Stock" && adjustments.some((entry) => entry.companyId === companyId && entry.productId === productId && entry.movementType === "Opening Stock")) {
      return NextResponse.json({ error: "Opening stock is already recorded for this product and company. Use a reasoned adjustment instead." }, { status: 409 });
    }

    const balance = inventorySnapshot(companyId).balances.find((entry) => entry.productId === productId);
    if (movementType === "Opening Stock" && ((balance?.quantityIn ?? 0) > 0 || (balance?.quantityOut ?? 0) > 0)) {
      return NextResponse.json({ error: "This product already has recorded stock movements. Use a reasoned adjustment instead of opening stock." }, { status: 409 });
    }
    if (!isInbound && quantity > (balance?.onHand ?? 0) + 0.000001) {
      return NextResponse.json({ error: `Adjustment exceeds available stock (${balance?.onHand ?? 0} ${product.unit}).` }, { status: 400 });
    }
    const appliedUnitCost = isInbound ? unitCost : balance?.averageUnitCost ?? 0;
    const financialYear = financialYearForDate(date).replace("FY ", "");
    const prefix = `${company.code}-STK-${financialYear}`;
    const pattern = new RegExp(`^${prefix}-(\\d+)$`);
    const sequence = adjustments.reduce((max, entry) => {
      const match = entry.movementReference.match(pattern);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;
    const movement: InventoryMovement = {
      id: adjustments.reduce((max, entry) => Math.max(max, entry.id), 0) + 1,
      movementReference: `${prefix}-${String(sequence).padStart(4, "0")}`,
      date,
      companyId,
      productId,
      productName: product.name,
      unit: product.unit,
      movementType,
      quantityIn: isInbound ? roundMoney(quantity) : 0,
      quantityOut: isInbound ? 0 : roundMoney(quantity),
      unitCost: roundMoney(appliedUnitCost),
      totalValue: roundMoney(quantity * appliedUnitCost),
      sourceType: "manual",
      sourceId: null,
      location: String(data.location ?? "").trim().slice(0, 120),
      remarks,
      idempotencyKey: key || randomUUID(),
    };
    adjustments.unshift(movement);
    writeRecords("stock-adjustments.json", adjustments);
    return NextResponse.json(movement, { status: 201 });
  } catch (error) {
    console.error("Inventory POST error:", error);
    return NextResponse.json({ error: "Stock adjustment could not be saved." }, { status: 500 });
  }
}