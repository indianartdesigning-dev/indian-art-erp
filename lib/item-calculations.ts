export function isSquareFootUnit(unit: string) {
  return ["sq.ft", "sqft", "sq ft"].includes((unit ?? "").trim().toLowerCase());
}

export function roundItemAmount(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function grossItemAmount(quantity: number, rate: number) {
  return roundItemAmount(quantity * rate);
}

export function allocateDiscountAmounts(grossAmounts: number[], discountPercent: number) {
  const roundedGrossAmounts = grossAmounts.map((amount) => roundItemAmount(Math.max(0, Number(amount) || 0)));
  const subtotal = roundItemAmount(roundedGrossAmounts.reduce((sum, amount) => sum + amount, 0));
  const percent = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const totalDiscount = roundItemAmount(subtotal * percent / 100);
  const rawDiscounts = roundedGrossAmounts.map((amount) => subtotal ? totalDiscount * amount / subtotal : 0);
  const discountCents = rawDiscounts.map((amount) => Math.floor(amount * 100 + Number.EPSILON));
  let remainingCents = Math.round(totalDiscount * 100) - discountCents.reduce((sum, cents) => sum + cents, 0);
  const largestRemainders = rawDiscounts
    .map((amount, index) => ({ index, remainder: amount * 100 - discountCents[index] }))
    .sort((left, right) => right.remainder - left.remainder || left.index - right.index);

  for (let index = 0; remainingCents > 0 && index < largestRemainders.length; index += 1) {
    discountCents[largestRemainders[index].index] += 1;
    remainingCents -= 1;
  }

  return discountCents.map((cents) => cents / 100);
}
