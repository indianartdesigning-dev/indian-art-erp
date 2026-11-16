import { readRecords } from "@/lib/accounting-store";
import { roundMoney } from "@/lib/accounting-math";
import type { InventoryBalance, InventoryMovement, Purchase, PurchaseReturn } from "@/lib/accounting-types";

type InventoryProduct = {
  id: number;
  name: string;
  category: string;
  unit: string;
  active: boolean;
  stockTracked?: boolean;
  reorderLevel?: number;
};

type MovementRow = Omit<InventoryMovement, "id" | "sourceType" | "sourceId" | "idempotencyKey"> & {
  id: string;
  sourceType: "purchase" | "purchase-return" | "manual";
  sourceId: number;
  idempotencyKey: string;
};

export type InventorySnapshot = {
  balances: InventoryBalance[];
  movements: Array<MovementRow & { runningQuantity: number; runningValue: number }>;
};

export function inventorySnapshot(companyId?: number, asOfDate?: string): InventorySnapshot {
  const products = readRecords<InventoryProduct>("products.json").filter((product) => product.stockTracked === true);
  const trackedProducts = new Map(products.map((product) => [product.id, product]));
  const movements: MovementRow[] = [];

  for (const purchase of readRecords<Purchase>("purchases.json")) {
    if (purchase.status === "Cancelled" || (companyId && purchase.companyId !== companyId)) continue;
    for (const item of purchase.items) {
      if (!item.productId || !trackedProducts.has(item.productId)) continue;
      movements.push({
        id: `purchase-${purchase.id}-${item.id}`,
        movementReference: `${purchase.purchaseNumber}-${item.id}`,
        date: purchase.billDate,
        companyId: purchase.companyId,
        productId: item.productId,
        productName: item.productName,
        unit: item.unit,
        movementType: "Purchase Receipt",
        quantityIn: item.quantity,
        quantityOut: 0,
        unitCost: item.quantity ? item.taxableAmount / item.quantity : 0,
        totalValue: item.taxableAmount,
        sourceType: "purchase",
        sourceId: purchase.id,
        location: "",
        remarks: purchase.purchaseOrderId ? `Purchase order receipt ${purchase.purchaseNumber}` : "Purchase bill",
        idempotencyKey: `purchase:${purchase.id}:${item.id}`,
      });
    }
  }

  for (const record of readRecords<PurchaseReturn>("purchase-returns.json")) {
    if (record.status === "Cancelled" || (companyId && record.companyId !== companyId)) continue;
    for (const item of record.items) {
      if (!item.productId || !trackedProducts.has(item.productId)) continue;
      movements.push({
        id: `return-${record.id}-${item.purchaseItemId ?? item.id}`,
        movementReference: `${record.returnNumber}-${item.purchaseItemId ?? item.id}`,
        date: record.returnDate,
        companyId: record.companyId,
        productId: item.productId,
        productName: item.productName,
        unit: item.unit,
        movementType: "Supplier Return",
        quantityIn: 0,
        quantityOut: item.quantity,
        unitCost: 0,
        totalValue: 0,
        sourceType: "purchase-return",
        sourceId: record.id,
        location: "",
        remarks: `Return against ${record.purchaseNumber}`,
        idempotencyKey: `return:${record.id}:${item.purchaseItemId ?? item.id}`,
      });
    }
  }

  for (const adjustment of readRecords<InventoryMovement>("stock-adjustments.json")) {
    if (companyId && adjustment.companyId !== companyId) continue;
    movements.push({ ...adjustment, id: `manual-${adjustment.id}`, sourceType: "manual", sourceId: adjustment.id });
  }

  const eligibleMovements = movements
    .filter((movement) => !asOfDate || movement.date <= asOfDate)
    .sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id));
  const states = new Map<string, { quantityIn: number; quantityOut: number; onHand: number; stockValue: number }>();
  const rows = eligibleMovements.map((movement) => {
    const key = `${movement.companyId}:${movement.productId}`;
    const state = states.get(key) ?? { quantityIn: 0, quantityOut: 0, onHand: 0, stockValue: 0 };
    const averageCost = state.onHand > 0 ? state.stockValue / state.onHand : movement.unitCost;
    const valueIn = movement.quantityIn > 0 ? roundMoney(movement.quantityIn * movement.unitCost) : 0;
    const valueOut = movement.quantityOut > 0 ? roundMoney(movement.quantityOut * averageCost) : 0;
    state.quantityIn = roundMoney(state.quantityIn + movement.quantityIn);
    state.quantityOut = roundMoney(state.quantityOut + movement.quantityOut);
    state.onHand = roundMoney(state.onHand + movement.quantityIn - movement.quantityOut);
    state.stockValue = roundMoney(Math.max(0, state.stockValue + valueIn - valueOut));
    states.set(key, state);
    return {
      ...movement,
      unitCost: movement.quantityOut > 0 ? roundMoney(averageCost) : movement.unitCost,
      totalValue: movement.quantityOut > 0 ? valueOut : valueIn,
      runningQuantity: state.onHand,
      runningValue: state.stockValue,
    };
  });

  const balances = products.flatMap((product) => {
    const companyIds = companyId
      ? [companyId]
      : [...new Set(eligibleMovements.filter((movement) => movement.productId === product.id).map((movement) => movement.companyId))];
    return companyIds.map((id) => {
      const state = states.get(`${id}:${product.id}`) ?? { quantityIn: 0, quantityOut: 0, onHand: 0, stockValue: 0 };
      const reorderLevel = Math.max(0, Number(product.reorderLevel) || 0);
      return {
        companyId: id,
        productId: product.id,
        productName: product.name,
        category: product.category,
        unit: product.unit,
        quantityIn: state.quantityIn,
        quantityOut: state.quantityOut,
        onHand: state.onHand,
        averageUnitCost: state.onHand > 0 ? roundMoney(state.stockValue / state.onHand) : 0,
        stockValue: state.stockValue,
        reorderLevel,
        lowStock: reorderLevel > 0 && state.onHand <= reorderLevel,
      };
    });
  });

  return { balances, movements: rows };
}