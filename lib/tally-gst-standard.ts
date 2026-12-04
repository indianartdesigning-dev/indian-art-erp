import { roundMoney } from "@/lib/accounting-math";
import type { DocumentItemValues, DocumentTaxMode } from "@/lib/document-columns";

export type TallyGSTBreakdownRow = {
  hsn: string;
  gstRate: number;
  taxableValue: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
};

function finiteAmount(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

export function tallyGSTBreakdown(
  items: DocumentItemValues[],
  taxMode: DocumentTaxMode,
): TallyGSTBreakdownRow[] {
  const groups = new Map<string, {
    hsn: string;
    gstRate: number;
    taxableValue: number;
    totalTax: number;
  }>();

  for (const item of items) {
    const hsn = item.hsn?.trim() || "-";
    const gstRate = Math.max(0, finiteAmount(item.gstRate));
    const taxableValue = roundMoney(finiteAmount(
      item.taxableAmount ?? item.amount ?? finiteAmount(item.quantity) * finiteAmount(item.rate),
    ));
    const totalTax = taxMode === "without-gst"
      ? 0
      : roundMoney(finiteAmount(item.taxAmount ?? taxableValue * gstRate / 100));
    const key = JSON.stringify([hsn, gstRate]);
    const group = groups.get(key) ?? { hsn, gstRate, taxableValue: 0, totalTax: 0 };
    group.taxableValue = roundMoney(group.taxableValue + taxableValue);
    group.totalTax = roundMoney(group.totalTax + totalTax);
    groups.set(key, group);
  }

  const groupedItems = [...groups.values()];
  const totalTax = roundMoney(groupedItems.reduce((sum, item) => sum + item.totalTax, 0));
  let assignedCgst = 0;

  return groupedItems.map((item, index) => {
    const lastGroup = index === groupedItems.length - 1;
    const cgstAmount = taxMode === "local"
      ? roundMoney(lastGroup
        ? totalTax / 2 - assignedCgst
        : item.totalTax / 2)
      : 0;
    assignedCgst = roundMoney(assignedCgst + cgstAmount);
    const sgstAmount = taxMode === "local"
      ? roundMoney(item.totalTax - cgstAmount)
      : 0;
    const igstAmount = taxMode === "interstate" ? item.totalTax : 0;

    return {
      ...item,
      cgstRate: taxMode === "local" ? item.gstRate / 2 : 0,
      cgstAmount,
      sgstRate: taxMode === "local" ? item.gstRate / 2 : 0,
      sgstAmount,
      igstAmount,
    };
  });
}

const ones = [
  "", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen",
];
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function wordsBelowHundred(value: number): string {
  if (value < 20) return ones[value];
  const remainder = value % 10;
  return `${tens[Math.floor(value / 10)]}${remainder ? `-${ones[remainder]}` : ""}`;
}

function wordsBelowThousand(value: number): string {
  const hundreds = Math.floor(value / 100);
  const remainder = value % 100;
  return [
    hundreds ? `${ones[hundreds]} hundred` : "",
    remainder ? wordsBelowHundred(remainder) : "",
  ].filter(Boolean).join(" ");
}

function integerInIndianWords(value: number): string {
  if (value < 1000) return wordsBelowThousand(value);
  if (value < 100_000) {
    const thousands = Math.floor(value / 1000);
    const remainder = value % 1000;
    return `${wordsBelowThousand(thousands)} thousand${remainder ? ` ${integerInIndianWords(remainder)}` : ""}`;
  }
  if (value < 10_000_000) {
    const lakhs = Math.floor(value / 100_000);
    const remainder = value % 100_000;
    return `${wordsBelowThousand(lakhs)} lakh${remainder ? ` ${integerInIndianWords(remainder)}` : ""}`;
  }
  const crores = Math.floor(value / 10_000_000);
  const remainder = value % 10_000_000;
  return `${integerInIndianWords(crores)} crore${remainder ? ` ${integerInIndianWords(remainder)}` : ""}`;
}

export function amountInIndianWords(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "Amount unavailable.";
  const paiseTotal = Math.round((value + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(paiseTotal)) return "Amount unavailable.";
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;
  const rupeeWords = rupees === 0 ? "zero" : integerInIndianWords(rupees);
  const paiseWords = paise ? ` and ${integerInIndianWords(paise)} paise` : "";
  const currencyName = rupees === 1 ? "rupee" : "rupees";
  return `${rupeeWords[0].toUpperCase()}${rupeeWords.slice(1)} ${currencyName}${paiseWords} only.`;
}
