export const documentUnitOptions = [
  "Sq.ft",
  "Per Sq.ft",
  "Nos",
  "Running Ft",
  "Sq.mtr",
  "Inch",
  "Per Inch",
  "Sq.inch",
  "mm",
  "Kg",
  "Meter",
  "Month",
  "Day",
  "Job",
  "Service",
] as const;

export const customUnitOptionValue = "__custom_unit__";

const presetUnits = new Set<string>(documentUnitOptions);

export function isCustomDocumentUnit(unit: string) {
  return Boolean(unit.trim()) && !presetUnits.has(unit);
}

export function documentUnitSelectValue(unit: string) {
  if (!unit) return "";
  return presetUnits.has(unit) ? unit : customUnitOptionValue;
}

export function documentUnitFromSelection(currentUnit: string, selectedValue: string) {
  if (selectedValue !== customUnitOptionValue) return selectedValue;
  return isCustomDocumentUnit(currentUnit) ? currentUnit : "";
}
