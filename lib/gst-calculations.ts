import { roundMoney } from "@/lib/accounting-math";

export type GstTaxHeads = {
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
};

export type GstUtilization = {
  payableByHead: GstTaxHeads;
  appliedByHead: GstTaxHeads;
  itcReversalByHead: GstTaxHeads;
  unutilizedItc: GstTaxHeads;
  cashPayable: number;
};

export type AggregateOpeningItcUtilization = {
  applied: number;
  unutilized: number;
  netLiability: number;
};

export type PurchaseRequirementProjection = {
  remainingLiability: number;
  additionalItcRequired: number;
  weightedEligibleGstRate: number | null;
  gstRate: number;
  estimatedTaxablePurchase: number;
};

function taxAmount(value: number): number {
  return Number.isFinite(value) ? roundMoney(value) : 0;
}

export function calculatePurchaseRequirement(
  netLiability: number,
  eligibleTaxablePurchases: number,
  eligibleItc: number,
  fallbackGstRate = 18,
): PurchaseRequirementProjection {
  const remainingLiability = Math.max(0, taxAmount(netLiability));
  const taxablePurchases = Math.max(0, taxAmount(eligibleTaxablePurchases));
  const matchedItc = Math.max(0, taxAmount(eligibleItc));
  const weightedEligibleGstRate = taxablePurchases > 0 && matchedItc > 0
    ? matchedItc / taxablePurchases * 100
    : null;
  const gstRate = weightedEligibleGstRate
    ?? (Number.isFinite(fallbackGstRate) && fallbackGstRate > 0 ? fallbackGstRate : 18);

  return {
    remainingLiability,
    additionalItcRequired: remainingLiability,
    weightedEligibleGstRate,
    gstRate,
    estimatedTaxablePurchase: roundMoney(remainingLiability / (gstRate / 100)),
  };
}

export function applyAggregateOpeningItc(remainingLiability: number, openingItc: number): AggregateOpeningItcUtilization {
  const liability = Math.max(0, taxAmount(remainingLiability));
  const availableOpeningItc = Math.max(0, taxAmount(openingItc));
  const applied = roundMoney(Math.min(liability, availableOpeningItc));
  return {
    applied,
    unutilized: roundMoney(availableOpeningItc - applied),
    netLiability: roundMoney(liability - applied),
  };
}

export function calculateGstUtilization(outputTax: GstTaxHeads, eligibleItc: GstTaxHeads): GstUtilization {
  const payableByHead: GstTaxHeads = {
    igst: Math.max(0, taxAmount(outputTax.igst)),
    cgst: Math.max(0, taxAmount(outputTax.cgst)),
    sgst: Math.max(0, taxAmount(outputTax.sgst)),
    cess: Math.max(0, taxAmount(outputTax.cess)),
  };
  const appliedByHead: GstTaxHeads = { igst: 0, cgst: 0, sgst: 0, cess: 0 };
  const itcReversalByHead: GstTaxHeads = { igst: 0, cgst: 0, sgst: 0, cess: 0 };
  const availableItc: GstTaxHeads = { igst: 0, cgst: 0, sgst: 0, cess: 0 };

  for (const head of ["igst", "cgst", "sgst", "cess"] as const) {
    const balance = taxAmount(eligibleItc[head]);
    if (balance < 0) {
      itcReversalByHead[head] = roundMoney(-balance);
      payableByHead[head] = roundMoney(payableByHead[head] + itcReversalByHead[head]);
    }
    else availableItc[head] = balance;
  }

  const applyCredit = (creditHead: keyof GstTaxHeads, liabilityHeads: Array<keyof GstTaxHeads>) => {
    for (const liabilityHead of liabilityHeads) {
      const applied = roundMoney(Math.min(availableItc[creditHead], payableByHead[liabilityHead]));
      if (applied <= 0) continue;
      availableItc[creditHead] = roundMoney(availableItc[creditHead] - applied);
      payableByHead[liabilityHead] = roundMoney(payableByHead[liabilityHead] - applied);
      appliedByHead[liabilityHead] = roundMoney(appliedByHead[liabilityHead] + applied);
    }
  };

  applyCredit("igst", ["igst", "cgst", "sgst"]);
  applyCredit("cgst", ["cgst", "igst"]);
  applyCredit("sgst", ["sgst", "igst"]);
  applyCredit("cess", ["cess"]);

  return {
    payableByHead,
    appliedByHead,
    itcReversalByHead,
    unutilizedItc: availableItc,
    cashPayable: roundMoney(Object.values(payableByHead).reduce((sum, value) => sum + value, 0)),
  };
}
