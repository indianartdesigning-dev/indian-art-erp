export type CompanyProfile = {
  id: number;
  code: string;
  companyName: string;
  legalName: string;
  logo: string;
  letterheadImage: string;
  letterheadTopMarginMm: number;
  letterheadLeftPaddingMm: number;
  letterheadRightPaddingMm: number;
  letterheadContentScalePercent: number;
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
  | "letterheadLeftPaddingMm"
  | "letterheadRightPaddingMm"
  | "letterheadContentScalePercent"
>;
export type DocumentLetterheadSettings = CompanyDocumentSettings & {
  letterheadBottomMarginMm: number;
};
export type CompanySnapshot = Omit<CompanyProfile, "active" | keyof CompanyDocumentSettings>;

export type QuotationSettings = {
  defaultCompanyId: number;
  defaultTemplateId: import("./quotation-templates").QuotationTemplateId;
};

export function calibratedContentScale(topMarginMm: number, scalePercent: number, pageHeightMm = 297, bottomMarginMm = 0) {
  const topMargin = Math.max(0, Math.min(90, Number(topMarginMm) || 0));
  const bottomMargin = Math.max(0, Math.min(90, Number(bottomMarginMm) || 0));
  const requestedScale = Math.max(70, Math.min(100, Number(scalePercent) || 100)) / 100;
  const naturalContentHeight = pageHeightMm - 14;
  const availableContentHeight = pageHeightMm - 6 - topMargin - bottomMargin;
  return Math.min(1, availableContentHeight / naturalContentHeight) * requestedScale;
}

export function defaultCompanyDocumentSettings(): CompanyDocumentSettings {
  return {
    letterheadImage: "",
    letterheadTopMarginMm: 0,
    letterheadLeftPaddingMm: 15,
    letterheadRightPaddingMm: 15,
    letterheadContentScalePercent: 100,
  };
}

export function defaultDocumentLetterheadSettings(
  settings: Partial<CompanyDocumentSettings> & { letterheadBottomMarginMm?: number } = {},
): DocumentLetterheadSettings {
  return {
    ...defaultCompanyDocumentSettings(),
    ...settings,
    letterheadBottomMarginMm: settings.letterheadBottomMarginMm ?? 15,
  };
}

export function validateDocumentLetterheadSettings(value: unknown, required = false): string | null {
  if (!value || typeof value !== "object") {
    return required ? "Upload a letterhead image and set valid margins." : null;
  }
  const settings = value as Partial<DocumentLetterheadSettings>;
  const image = typeof settings.letterheadImage === "string" ? settings.letterheadImage : "";
  if (required && !image) return "Upload a letterhead image for the Custom Letterhead Overlay template.";
  if (image && (!/^data:image\/(png|jpeg);base64,/i.test(image) || image.length > 3_800_000)) {
    return "Letterhead image must be a PNG or JPEG smaller than 2.8 MB.";
  }
  const marginRanges: Array<[keyof DocumentLetterheadSettings, number, number]> = [
    ["letterheadTopMarginMm", required ? 50 : 0, 90],
    ["letterheadBottomMarginMm", 0, 90],
    ["letterheadLeftPaddingMm", 5, 35],
    ["letterheadRightPaddingMm", 5, 35],
    ["letterheadContentScalePercent", 70, 100],
  ];
  for (const [key, min, max] of marginRanges) {
    const margin = Number(settings[key]);
    if (!Number.isFinite(margin) || margin < min || margin > max) {
      return "Letterhead margins and content scaling are outside the allowed range.";
    }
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