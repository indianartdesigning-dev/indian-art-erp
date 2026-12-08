export type ItemSizeSource = {
  size?: string;
  width?: string | number;
  height?: string | number;
  sizeUnit?: string;
  pieces?: string | number;
  piecesExplicit?: boolean;
  unit?: string;
};

export type ItemSizeValues = {
  width: string;
  height: string;
  sizeUnit: "Ft" | "Inch" | "mm";
  pieces: number;
};

export type ItemSizeField = "width" | "height" | "sizeUnit" | "pieces" | "piecesExplicit";

function parseLegacyItemSize(value: string | undefined) {
  const size = value?.trim() ?? "";
  const match = size.match(/^\s*(\d+(?:\.\d+)?)\s*(?:x|×)\s*(\d+(?:\.\d+)?)(?:\s*(ft|feet|foot|inch|inches|in|mm|millimeters?|millimetres?))?(?:\s*\(\s*(\d+(?:\.\d+)?)\s*pcs?\s*\))?\s*$/i);
  if (!match) return null;
  const unit = match[3]?.toLowerCase();
  return {
    width: match[1],
    height: match[2],
    sizeUnit: unit && /^(?:in|inch|inches)$/.test(unit)
      ? "Inch" as const
      : unit && /^(?:mm|millimeters?|millimetres?)$/.test(unit)
        ? "mm" as const
        : "Ft" as const,
    pieces: Math.max(1, Number(match[4]) || 1),
  };
}

export function itemSizeValues(item: ItemSizeSource): ItemSizeValues {
  const legacy = parseLegacyItemSize(item.size);
  const width = String(item.width ?? "").trim() || legacy?.width || "";
  const height = String(item.height ?? "").trim() || legacy?.height || "";
  const unit = item.sizeUnit === "Ft" || item.sizeUnit === "Inch" || item.sizeUnit === "mm"
    ? item.sizeUnit
    : legacy?.sizeUnit ?? "Ft";
  const pieces = Math.max(1, Number(item.pieces) || legacy?.pieces || 1);
  return { width, height, sizeUnit: unit, pieces };
}

export function calculateSquareFeetFromSize(item: ItemSizeSource) {
  const { width: widthText, height: heightText, sizeUnit, pieces } = itemSizeValues(item);
  const width = Number(widthText);
  const height = Number(heightText);
  if (!Number.isFinite(width) || width <= 0) return null;
  const itemUnit = item.unit?.trim().toLowerCase();
  let quantity: number;
  if (itemUnit === "running ft") {
    const linearFeet = sizeUnit === "Ft" ? width : sizeUnit === "Inch" ? width / 12 : width / 304.8;
    quantity = linearFeet * pieces;
  } else if (itemUnit === "per inch") {
    const inchesPerUnit = sizeUnit === "Ft" ? 12 : sizeUnit === "mm" ? 1 / 25.4 : 1;
    const widthInches = width * inchesPerUnit;
    const heightInches = height > 0 ? height * inchesPerUnit : 0;
    quantity = (heightInches > 0 ? widthInches * heightInches : widthInches) * pieces;
  } else if (itemUnit === "mm" || itemUnit === "sq.mm") {
    quantity = (height > 0 ? width * height : width) * pieces;
  } else if (sizeUnit === "Inch") {
    quantity = (height > 0 ? width * height / 144 : width / 12) * pieces;
  } else if (sizeUnit === "mm") {
    quantity = (height > 0 ? width * height / 92903.04 : width / 304.8) * pieces;
  } else {
    quantity = (height > 0 ? width * height : width) * pieces;
  }
  return Number(quantity.toFixed(2));
}

export function formatItemSizeLabel(item: ItemSizeSource) {
  const { width, height, sizeUnit, pieces } = itemSizeValues(item);
  const showPieces = pieces > 1 || Boolean(item.piecesExplicit);
  const numericWidth = Number(width);
  const sizeValue = formatItemSizeValue(item);
  if (!Number.isFinite(numericWidth) || numericWidth <= 0) {
    if (sizeValue) return showPieces ? `${sizeValue} · Qty: ${pieces} Pcs` : sizeValue;
    return showPieces ? `Qty: ${pieces} Pcs` : "";
  }
  const numericHeight = Number(height);
  const dimensions = Number.isFinite(numericHeight) && numericHeight > 0 ? `${width} x ${height}` : width;
  return `${dimensions} ${sizeUnit}${showPieces ? ` (${pieces} Pcs)` : ""}`;
}

export function formatItemSizeValue(item: ItemSizeSource) {
  const { width, height, sizeUnit } = itemSizeValues(item);
  const numericWidth = Number(width);
  if (!Number.isFinite(numericWidth) || numericWidth <= 0) return item.size?.trim() ?? "";
  const numericHeight = Number(height);
  const dimensions = Number.isFinite(numericHeight) && numericHeight > 0 ? `${width} x ${height}` : width;
  return `${dimensions} ${sizeUnit}`;
}
