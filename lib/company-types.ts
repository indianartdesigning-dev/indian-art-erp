export type CompanyProfile = {
  id: number;
  code: string;
  companyName: string;
  legalName: string;
  logo: string;
  logoUrl?: string;
  sealUrl?: string;
  stampUrl?: string;
  signatureUrl?: string;
  companySealSignature?: string;
  letterheadImage: string;
  letterheadTopMarginMm: number;
  continuationTopMarginMm?: number;
  letterheadBottomMarginMm: number;
  letterheadLeftPaddingMm: number;
  letterheadRightPaddingMm: number;
  letterheadContentScalePercent: number;
  showSealOnLetterhead?: boolean;
  letterheadSealPosition?: "bottom-left" | "bottom-right";
  contentScalePercent?: number;
  tableHeaderBgColor?: string;
  tableHeaderTextColor?: string;
  documentTextColor?: string;
  partyNameColor?: string;
  businessType: string;
  taglineBusinessType: string;
  officeAddress: string;
  country: string;
  city: string;
  state: string;
  pincode: string;
  mobile: string;
  alternateMobile: string;
  email: string;
  website: string;
  gstin: string;
  pan: string;
  cin: string;
  invoicePrefix: string;
  quotationPrefix: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
  branch: string;
  upi: string;
  termsAndConditions: string;
  authorisedSignatoryName: string;
  authorisedSignatoryDesignation: string;
  active: boolean;
};

export type CompanyDocumentSettings = Pick<
  CompanyProfile,
  | "letterheadImage"
  | "letterheadTopMarginMm"
  | "continuationTopMarginMm"
  | "letterheadBottomMarginMm"
  | "letterheadLeftPaddingMm"
  | "letterheadRightPaddingMm"
  | "letterheadContentScalePercent"
  | "showSealOnLetterhead"
  | "letterheadSealPosition"
  | "contentScalePercent"
  | "tableHeaderBgColor"
  | "tableHeaderTextColor"
  | "documentTextColor"
  | "partyNameColor"
>;
export type DocumentLetterheadSettings = CompanyDocumentSettings;
export type DocumentPartyRepeatSettings = {
  repeatPartyOnAllPages?: boolean;
  showPageNumbers?: boolean;
  internalRemark?: string;
  tableHeaderBgColor?: string;
  tableHeaderTextColor?: string;
};
export type QuotationTemplateFields = {
  isTemplate?: boolean;
  templateName?: string;
  templateCategory?: string;
};
export type QuotationAnnexurePhoto = {
  id: string;
  imageUrl: string;
  title?: string;
  sizeText?: string;
  description?: string;
};
export type QuotationAnnexureFields = {
  annexurePhotos?: QuotationAnnexurePhoto[];
  useLetterheadOnAnnexure?: boolean;
};
export type InvoiceAnnexureFields = QuotationAnnexureFields;
export type DocumentRoundOffFields = {
  enableRoundOff?: boolean;
  roundOff?: number;
};
export type DocumentShipToLabelFields = {
  shipToLabel?: string;
};

export type DocumentFontFamily =
  | "Times New Roman"
  | "Comic Sans MS"
  | "Arial"
  | "Helvetica"
  | "Georgia"
  | "Verdana"
  | "system-ui";

export type DocumentFontSettings = {
  header: DocumentFontFamily;
  billTo: DocumentFontFamily;
  shipTo: DocumentFontFamily;
  table: DocumentFontFamily;
  totalsNotes: DocumentFontFamily;
  fullDocument: DocumentFontFamily;
};

export type DocumentFontFields = {
  fontSettings?: DocumentFontSettings;
};

export const documentFontChoices: Array<{ label: string; value: DocumentFontFamily }> = [
  { label: "Times New Roman", value: "Times New Roman" },
  { label: "Comic Sans MS", value: "Comic Sans MS" },
  { label: "Arial", value: "Arial" },
  { label: "Helvetica", value: "Helvetica" },
  { label: "Georgia", value: "Georgia" },
  { label: "Verdana", value: "Verdana" },
  { label: "Clean System", value: "system-ui" },
];

export function defaultDocumentFontSettings(): DocumentFontSettings {
  return {
    header: "Arial",
    billTo: "Arial",
    shipTo: "Arial",
    table: "Arial",
    totalsNotes: "Arial",
    fullDocument: "Arial",
  };
}

export function normalizeDocumentFontSettings(value: unknown): DocumentFontSettings {
  const defaults = defaultDocumentFontSettings();
  if (!value || typeof value !== "object") return defaults;
  const candidate = value as Partial<DocumentFontSettings>;
  const allowed = new Set<DocumentFontFamily>(documentFontChoices.map((choice) => choice.value));
  const normalize = (font: unknown, fallback: DocumentFontFamily) =>
    typeof font === "string" && allowed.has(font as DocumentFontFamily)
      ? font as DocumentFontFamily
      : fallback;
  return {
    header: normalize(candidate.header, defaults.header),
    billTo: normalize(candidate.billTo, defaults.billTo),
    shipTo: normalize(candidate.shipTo, defaults.shipTo),
    table: normalize(candidate.table, defaults.table),
    totalsNotes: normalize(candidate.totalsNotes, defaults.totalsNotes),
    fullDocument: normalize(candidate.fullDocument, defaults.fullDocument),
  };
}

export function calculateDocumentRoundOff(unroundedGrandTotal: number, enableRoundOff = true) {
  const unrounded = Number.isFinite(unroundedGrandTotal) ? unroundedGrandTotal : 0;
  const roundedGrandTotal = enableRoundOff !== false ? Math.round(unrounded) : unrounded;
  return {
    roundedGrandTotal,
    roundOff: Number((roundedGrandTotal - unrounded).toFixed(2)),
  };
}
export type CompanySnapshot = Omit<CompanyProfile, "active" | keyof CompanyDocumentSettings | "companySealSignature">;
export type QuoteTemplateRecord<TItem = Record<string, unknown>> = {
  id: number;
  isTemplate: true;
  templateName: string;
  templateCategory: string;
  sourceQuotationId: number;
  companyId: number;
  companyName?: string;
  templateId: import("./quotation-templates").QuotationTemplateId;
  letterheadSettings?: DocumentLetterheadSettings;
  items: TItem[];
  discountPercent: number;
  taxMode: "local" | "interstate" | "without-gst";
  description: string;
  notes: string;
  terms: string;
  termsFontSize?: number;
  defaultTotal: number;
  showGstInPrint?: boolean;
  repeatPartyOnAllPages?: boolean;
  showPageNumbers?: boolean;
  tableHeaderBgColor?: string;
  tableHeaderTextColor?: string;
  annexurePhotos?: QuotationAnnexurePhoto[];
  useLetterheadOnAnnexure?: boolean;
};

export type QuotationSettings = {
  defaultCompanyId: number;
  defaultTemplateId: import("./quotation-templates").QuotationTemplateId;
};

export const DEFAULT_TABLE_HEADER_BG_COLOR = "#e2e8f0";
export const DEFAULT_TABLE_HEADER_TEXT_COLOR = "#0f172a";
export const DEFAULT_DOCUMENT_TEXT_COLOR = "#000000";

export function isDocumentColor(value: unknown): value is string {
  return typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
}

export function normalizeDocumentTextColor(value: unknown): string {
  return isDocumentColor(value) ? value : DEFAULT_DOCUMENT_TEXT_COLOR;
}

export function normalizeOptionalDocumentTextColor(value: unknown): string | undefined {
  return isDocumentColor(value) ? value : undefined;
}

export function contrastingTableHeaderTextColor(backgroundColor: string): string {
  if (!isDocumentColor(backgroundColor)) return DEFAULT_TABLE_HEADER_TEXT_COLOR;
  const luminance = (color: string) => {
    const channels = [1, 3, 5].map((offset) => {
      const channel = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  const backgroundLuminance = luminance(backgroundColor);
  const darkTextLuminance = luminance("#0f172a");
  const contrastRatio = (first: number, second: number) => (
    Math.max(first, second) + 0.05
  ) / (Math.min(first, second) + 0.05);
  return contrastRatio(backgroundLuminance, 1) >= contrastRatio(backgroundLuminance, darkTextLuminance)
    ? DEFAULT_TABLE_HEADER_TEXT_COLOR
    : "#0f172a";
}

export function normalizeTableHeaderBgColor(value: unknown): string {
  return isDocumentColor(value) ? value : DEFAULT_TABLE_HEADER_BG_COLOR;
}

export function normalizeTableHeaderTextColor(value: unknown, backgroundColor: string): string {
  return isDocumentColor(value) ? value : contrastingTableHeaderTextColor(backgroundColor);
}

export function calibratedContentScale(scalePercent: number) {
  const requestedScale = Math.max(60, Math.min(150, Number(scalePercent) || 100)) / 100;
  return requestedScale;
}

export function calibratedTableScale(scalePercent: number | undefined) {
  const requestedScale = Math.max(50, Math.min(115, Number(scalePercent) || 100)) / 100;
  return requestedScale;
}

export function defaultCompanyDocumentSettings(): CompanyDocumentSettings {
  return {
    letterheadImage: "",
    letterheadTopMarginMm: 0,
    continuationTopMarginMm: 44,
    letterheadBottomMarginMm: 0,
    letterheadLeftPaddingMm: 15,
    letterheadRightPaddingMm: 15,
    letterheadContentScalePercent: 100,
    showSealOnLetterhead: false,
    letterheadSealPosition: "bottom-right",
    contentScalePercent: 100,
    tableHeaderBgColor: DEFAULT_TABLE_HEADER_BG_COLOR,
    tableHeaderTextColor: DEFAULT_TABLE_HEADER_TEXT_COLOR,
    documentTextColor: DEFAULT_DOCUMENT_TEXT_COLOR,
    partyNameColor: undefined,
  };
}

export function defaultDocumentLetterheadSettings(
  settings: Partial<CompanyDocumentSettings> = {},
): DocumentLetterheadSettings {
  const topMarginMm = Number(settings.letterheadTopMarginMm ?? 0);
  const continuationTopMarginMm = Number(settings.continuationTopMarginMm);
  const defaultContinuationTopMarginMm = Math.min(
    90,
    Math.max(Number.isFinite(topMarginMm) ? topMarginMm : 0, 44),
  );
  return {
    ...defaultCompanyDocumentSettings(),
    ...settings,
    tableHeaderBgColor: normalizeTableHeaderBgColor(settings.tableHeaderBgColor),
    tableHeaderTextColor: normalizeTableHeaderTextColor(
      settings.tableHeaderTextColor,
      normalizeTableHeaderBgColor(settings.tableHeaderBgColor),
    ),
    documentTextColor: normalizeDocumentTextColor(settings.documentTextColor),
    partyNameColor: normalizeOptionalDocumentTextColor(settings.partyNameColor),
    continuationTopMarginMm: settings.continuationTopMarginMm !== undefined
      && Number.isFinite(continuationTopMarginMm)
      && continuationTopMarginMm >= 44
      && continuationTopMarginMm <= 90
      ? continuationTopMarginMm
      : defaultContinuationTopMarginMm,
    letterheadBottomMarginMm: settings.letterheadBottomMarginMm
      ?? (settings.letterheadImage ? 45 : 15),
    showSealOnLetterhead: settings.showSealOnLetterhead === true,
    letterheadSealPosition: settings.letterheadSealPosition === "bottom-left"
      ? "bottom-left"
      : "bottom-right",
  };
}

export function customLetterheadDocumentSettings(
  settings: Partial<CompanyDocumentSettings> = {},
): DocumentLetterheadSettings {
  const defaults = defaultDocumentLetterheadSettings(settings);
  const topMargin = Number(settings.letterheadTopMarginMm);
  const bottomMargin = Number(settings.letterheadBottomMarginMm);
  return {
    ...defaults,
    letterheadTopMarginMm: settings.letterheadTopMarginMm !== undefined
      && Number.isFinite(topMargin) && topMargin >= 0 ? topMargin : 38,
    letterheadBottomMarginMm: settings.letterheadBottomMarginMm !== undefined
      && Number.isFinite(bottomMargin) && bottomMargin >= 0 ? bottomMargin : 15,
    continuationTopMarginMm: defaults.continuationTopMarginMm
      ?? Math.min(90, Math.max(topMargin, 44)),
  };
}

export function isSupportedLetterheadImageReference(value: string) {
  if (/^data:image\/(png|jpeg);base64,/i.test(value)) return value.length <= 4_000_000;
  if (/^\/(?:api\/)?uploads\/[^?#]+(?:[?#].*)?$/i.test(value)) return true;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function validateDocumentLetterheadSettings(value: unknown, required = false): string | null {
  if (!value || typeof value !== "object") {
    return required ? "Upload a letterhead image and set valid margins." : null;
  }
  const settings = value as Partial<DocumentLetterheadSettings>;
  if (settings.tableHeaderBgColor !== undefined && !isDocumentColor(settings.tableHeaderBgColor)) {
    return "Table header background color must be a valid hex color.";
  }
  if (settings.tableHeaderTextColor !== undefined && !isDocumentColor(settings.tableHeaderTextColor)) {
    return "Table header text color must be a valid hex color.";
  }
  if (settings.documentTextColor !== undefined && !isDocumentColor(settings.documentTextColor)) {
    return "Document text color must be a valid hex color.";
  }
  if (settings.partyNameColor !== undefined && !isDocumentColor(settings.partyNameColor)) {
    return "Party name color must be a valid hex color.";
  }
  const image = typeof settings.letterheadImage === "string" ? settings.letterheadImage : "";
  if (required && !image) return "Upload a letterhead image for the Custom Letterhead Overlay template.";
  if (image && (!isSupportedLetterheadImageReference(image)
    || (/^data:image\//i.test(image) && image.length > 3_800_000))) {
    return "Letterhead image must be a PNG or JPEG smaller than 2.8 MB.";
  }
  const marginRanges: Array<[keyof DocumentLetterheadSettings, number, number]> = [
    ["letterheadTopMarginMm", 0, 90],
    ["letterheadBottomMarginMm", 0, 90],
    ["letterheadLeftPaddingMm", 5, 35],
    ["letterheadRightPaddingMm", 5, 35],
    ["letterheadContentScalePercent", 60, 150],
  ];
  for (const [key, min, max] of marginRanges) {
    const margin = Number(settings[key]);
    if (!Number.isFinite(margin) || margin < min || margin > max) {
      return "Letterhead margins and content scale are outside the allowed range.";
    }
    if (settings.continuationTopMarginMm !== undefined) {
      const continuationTopMarginMm = Number(settings.continuationTopMarginMm);
      if (!Number.isFinite(continuationTopMarginMm) || continuationTopMarginMm < 44 || continuationTopMarginMm > 90) {
        return "Page 2+ top margin must be between 44 and 90 mm.";
      }
    }
    if (settings.showSealOnLetterhead !== undefined && typeof settings.showSealOnLetterhead !== "boolean") {
      return "Company seal visibility must be Yes or No.";
    }
    if (settings.letterheadSealPosition !== undefined
      && settings.letterheadSealPosition !== "bottom-left"
      && settings.letterheadSealPosition !== "bottom-right") {
      return "Company seal position must be Bottom Left or Bottom Right.";
    }
  }
  const contentScalePercent = Number(settings.contentScalePercent ?? 100);
  if (!Number.isFinite(contentScalePercent) || contentScalePercent < 50 || contentScalePercent > 115) {
    return "Table and font scale must be between 50% and 115%.";
  }
  return null;
}

export function snapshotCompany(company: CompanyProfile): CompanySnapshot {
  return {
    id: company.id,
    code: company.code,
    companyName: company.companyName,
    legalName: company.legalName,
    logo: company.logo,
    logoUrl: company.logoUrl,
    businessType: company.businessType,
    taglineBusinessType: company.taglineBusinessType,
    officeAddress: company.officeAddress,
    country: company.country,
    city: company.city,
    state: company.state,
    pincode: company.pincode,
    mobile: company.mobile,
    alternateMobile: company.alternateMobile,
    email: company.email,
    website: company.website,
    gstin: company.gstin,
    pan: company.pan,
    cin: company.cin,
    invoicePrefix: company.invoicePrefix,
    quotationPrefix: company.quotationPrefix,
    bankName: company.bankName,
    accountNumber: company.accountNumber,
    ifsc: company.ifsc,
    branch: company.branch,
    upi: company.upi,
    termsAndConditions: company.termsAndConditions,
    authorisedSignatoryName: company.authorisedSignatoryName,
    authorisedSignatoryDesignation: company.authorisedSignatoryDesignation,
  };
}