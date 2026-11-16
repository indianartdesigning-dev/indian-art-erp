import type { AccountingItem, TaxMode } from "./accounting-types";

export function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function financialYearForDate(value: string | Date) {
  const date = value instanceof Date ? value : new Date(`${value}T00:00:00`);
  const year = date.getFullYear();
  const start = date.getMonth() >= 3 ? year : year - 1;
  return `FY ${start}-${String(start + 1).slice(-2)}`;
}

export function financialYearRange(financialYear: string) {
  const match = financialYear.match(/^(?:FY\s*)?(\d{4})-(\d{2}|\d{4})$/i);
  if (!match) return null;
  const startYear = Number(match[1]);
  const endYear = match[2].length === 2 ? Number(`${String(startYear).slice(0, 2)}${match[2]}`) : Number(match[2]);
  return { start: `${startYear}-04-01`, end: `${endYear}-03-31` };
}

export function buildItems(input: unknown): AccountingItem[] {
  if (!Array.isArray(input)) return [];
  return input.map((value, index) => {
    const item = value as Partial<AccountingItem>;
    const quantity = Number(item.quantity) || 0;
    const rate = Number(item.rate) || 0;
    const grossAmount = roundMoney(quantity * rate);
    const discountPercent = Math.min(100, Math.max(0, Number(item.discountPercent) || 0));
    const discountAmount = roundMoney(grossAmount * discountPercent / 100);
    const taxableAmount = roundMoney(grossAmount - discountAmount);
    const gstRate = Math.max(0, Number(item.gstRate) || 0);
    const taxAmount = roundMoney(taxableAmount * gstRate / 100);
    return {
      id: Number(item.id) || index + 1,
      productId: Number(item.productId) || null,
      productName: String(item.productName ?? "").trim(),
      description: String(item.description ?? "").trim(),
      hsn: String(item.hsn ?? "").trim(),
      unit: String(item.unit ?? "").trim(),
      quantity,
      rate,
      discountPercent,
      discountAmount,
      gstRate,
      grossAmount,
      taxableAmount,
      taxAmount,
      amount: taxableAmount,
    };
  });
}

export function calculateTax(items: AccountingItem[], taxMode: TaxMode) {
  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.grossAmount, 0));
  const discountAmount = roundMoney(items.reduce((sum, item) => sum + item.discountAmount, 0));
  const taxableAmount = roundMoney(items.reduce((sum, item) => sum + item.taxableAmount, 0));
  const tax = roundMoney(items.reduce((sum, item) => sum + item.taxAmount, 0));
  const cgst = taxMode === "local" ? roundMoney(tax / 2) : 0;
  const sgst = taxMode === "local" ? roundMoney(tax - cgst) : 0;
  const igst = taxMode === "interstate" ? tax : 0;
  return {
    subtotal,
    discountAmount,
    taxableAmount,
    cgst,
    sgst,
    igst,
    total: roundMoney(taxableAmount + cgst + sgst + igst),
  };
}

export function taxModeForStates(companyState: string, supplierState: string, fallback: TaxMode): TaxMode {
  const normalizedCompanyState = companyState.trim().toLowerCase();
  const normalizedSupplierState = supplierState.trim().toLowerCase();
  if (!normalizedCompanyState || !normalizedSupplierState) return fallback;
  return normalizedCompanyState === normalizedSupplierState ? "local" : "interstate";
}

export function amountInDateRange(value: string, start?: string, end?: string) {
  return (!start || value >= start) && (!end || value <= end);
}
