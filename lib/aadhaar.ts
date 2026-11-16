export function normalizeAadhaarNumber(value: string): string {
  return value.replace(/\D/g, "");
}

export function formatAadhaarNumber(value: string): string {
  return normalizeAadhaarNumber(value).replace(/(\d{4})(?=\d)/g, "$1 ");
}

export function hasAadhaarNumberFormat(value: string): boolean {
  return /^\d{12}$/.test(normalizeAadhaarNumber(value));
}
