export function nextDocumentNumber(savedNumbers: readonly string[], prefix: string, year: number) {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${escapedPrefix}-${year}-(\\d+)$`, "i");
  const highest = savedNumbers.reduce((currentHighest, number) => {
    const match = number.match(pattern);
    if (!match) return currentHighest;
    const sequence = Number(match[1]);
    return Number.isSafeInteger(sequence) ? Math.max(currentHighest, sequence) : currentHighest;
  }, 0);

  return `${prefix}-${year}-${String(highest + 1).padStart(4, "0")}`;
}
