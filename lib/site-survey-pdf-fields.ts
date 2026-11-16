import {
  formatGsbAvailableSize,
  type SiteSurveyPhoto,
  type SiteSurveyRecord,
  type SurveyItem,
} from "@/lib/types/site-survey";

const generatedLabelPatterns = {
  gsb: /^GSB (?:signboard|signboards) \d+(?: copy)?$/i,
  branding: /^Branch Branding \d+(?: copy)?$/i,
  screen: /^Digital Screens? \d+(?: copy)?$/i,
} as const;

export function surveyItemPdfFields(item: SurveyItem, index: number): Array<[string, string]> {
  const fields: Array<[string, string]> = [];
  const add = (label: string, value: string | undefined) => {
    const trimmed = value?.trim();
    if (trimmed) fields.push([label, trimmed]);
  };
  const label = item.label.trim();
  const hasCustomLabel = Boolean(label) && !generatedLabelPatterns[item.category].test(label);

  if (item.width.trim() && item.height.trim()) {
    add("Measured size (W × H)", `${item.width} × ${item.height} ${item.unit}`);
  } else {
    add("Width", item.width);
    add("Height", item.height);
  }
  if (item.groundLevel !== "Ground") add("Ground / floor level", item.groundLevel);
  add("Electrical points", item.electricalPoints);

  if (item.scaffoldingRequired) {
    fields.push(["Scaffolding", "Required"]);
    if (item.category === "gsb") add("Scaffolding size", item.scaffoldingSize);
  }

  if (item.category === "gsb") {
    if (item.condition !== "New") add("GSB status", item.condition);
    add("Available size", formatGsbAvailableSize(item.width, item.height, item.unit) || item.availableSize);
    add("Maximum possible size", item.maximumPossibleSize);
    if (item.mountingType !== "Wall") add("Mounting type", item.mountingType);
  } else if (item.category === "branding") {
    if (item.material !== "Sandwich") add("Material", item.material);
  } else {
    if (item.condition !== "New") add("Screen status", item.condition);
    if (item.screenType !== "Indoor LED") add("Screen type", item.screenType);
    if (item.proposedPlacement !== "Entrance") add("Placement", item.proposedPlacement);
    add("Infrastructure", item.infrastructureChecks.join(", "));
    add("Repair categories", item.repairCategories.join(", "));
  }

  if (fields.length === 0 && !hasCustomLabel) return [];
  fields.unshift(["Item", label || `Item ${index + 1}`]);
  return fields;
}

export function surveyPhotoDimensions(
  record: SiteSurveyRecord,
  photo: SiteSurveyPhoto,
  imageWidth: number,
  imageHeight: number,
): string {
  const linkedItem = record.items?.find((item) => item.id === photo.itemId);
  const unit = linkedItem?.unit === "Feet" ? "ft" : linkedItem?.unit === "Inches" ? "in" : "mm";
  const siteDimensions = linkedItem && (linkedItem.width.trim() || linkedItem.height.trim())
    ? `Survey dimensions${linkedItem.label.trim() ? ` (${linkedItem.label.trim()})` : ""}: ${linkedItem.width.trim() || "—"} × ${linkedItem.height.trim() || "—"} ${unit}`
    : "";
  const imageDimensions = `Image resolution: ${Math.round(imageWidth)} × ${Math.round(imageHeight)} px`;
  return [siteDimensions, imageDimensions].filter(Boolean).join(" · ");
}
