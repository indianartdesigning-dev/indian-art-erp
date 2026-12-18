import fs from "fs";
import path from "path";
import {
  isDocumentColor,
  normalizeOptionalDocumentTextColor,
  type CompanyProfile,
  type QuotationSettings,
} from "./company-types";

export type { CompanyProfile, CompanySnapshot, QuotationSettings } from "./company-types";

const dataDir = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");
const companiesFile = path.join(dataDir, "companies.json");
const settingsFile = path.join(dataDir, "quotation-settings.json");

export const initialCompany: CompanyProfile = {
  id: 1,
  code: "IA",
  companyName: "Indian Art",
  legalName: "",
  logo: "",
  logoUrl: "",
  companySealSignature: "",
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
  businessType: "Advertising & Signage Services",
  taglineBusinessType: "Advertising & Signage Services",
  officeAddress: "",
  country: "",
  city: "",
  state: "",
  pincode: "",
  mobile: "",
  alternateMobile: "",
  email: "",
  website: "",
  gstin: "",
  pan: "",
  cin: "",
  invoicePrefix: "IA-INV",
  quotationPrefix: "IA",
  bankName: "",
  accountNumber: "",
  ifsc: "",
  branch: "",
  upi: "",
  termsAndConditions: "",
  authorisedSignatoryName: "",
  authorisedSignatoryDesignation: "",
  active: true,
};

export const initialCompanies: CompanyProfile[] = [
  initialCompany,
  { ...initialCompany, id: 2, code: "SYT", companyName: "SYT Media", businessType: "", taglineBusinessType: "", invoicePrefix: "SYT-INV", quotationPrefix: "SYT" },
  { ...initialCompany, id: 3, code: "HKE", companyName: "H.K. Enterprise", businessType: "", taglineBusinessType: "", invoicePrefix: "HKE-INV", quotationPrefix: "HKE" },
];

export const initialQuotationSettings: QuotationSettings = {
  defaultCompanyId: initialCompany.id,
  defaultTemplateId: "classic",
};

export function ensureCompanyFiles() {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(companiesFile)) {
    fs.writeFileSync(companiesFile, JSON.stringify(initialCompanies, null, 2), "utf-8");
  }
  if (!fs.existsSync(settingsFile)) {
    fs.writeFileSync(settingsFile, JSON.stringify(initialQuotationSettings, null, 2), "utf-8");
  }
}

function normalizeCompany(entry: unknown): CompanyProfile {
  const company = entry as Partial<CompanyProfile>;
  const code = String(company.code || "COMP");
  const topMarginMm = Number(company.letterheadTopMarginMm ?? 0);
  const savedContinuationTopMarginMm = Number(company.continuationTopMarginMm);
  return {
    ...company,
    id: Number(company.id),
    code,
    companyName: String(company.companyName ?? ""),
    legalName: String(company.legalName ?? ""),
    logo: String(company.logo ?? ""),
    logoUrl: String(company.logoUrl ?? ""),
    companySealSignature: String(company.companySealSignature ?? ""),
    letterheadImage: String(company.letterheadImage ?? ""),
    letterheadTopMarginMm: topMarginMm,
    continuationTopMarginMm: company.continuationTopMarginMm !== undefined
      && Number.isFinite(savedContinuationTopMarginMm)
      && savedContinuationTopMarginMm >= 44
      && savedContinuationTopMarginMm <= 90
      ? savedContinuationTopMarginMm
      : Math.min(90, Math.max(Number.isFinite(topMarginMm) ? topMarginMm : 0, 44)),
    letterheadBottomMarginMm: Number(company.letterheadBottomMarginMm ?? (company.letterheadImage ? 45 : 0)),
    letterheadLeftPaddingMm: Number(company.letterheadLeftPaddingMm ?? 15),
    letterheadRightPaddingMm: Number(company.letterheadRightPaddingMm ?? 15),
    letterheadContentScalePercent: Number(company.letterheadContentScalePercent ?? 100),
    showSealOnLetterhead: company.showSealOnLetterhead === true,
    letterheadSealPosition: company.letterheadSealPosition === "bottom-left" ? "bottom-left" : "bottom-right",
    contentScalePercent: Number(company.contentScalePercent ?? 100),
    tableHeaderBgColor: isDocumentColor(company.tableHeaderBgColor) ? company.tableHeaderBgColor : undefined,
    tableHeaderTextColor: isDocumentColor(company.tableHeaderTextColor) ? company.tableHeaderTextColor : undefined,
    documentTextColor: normalizeOptionalDocumentTextColor(company.documentTextColor),
    partyNameColor: normalizeOptionalDocumentTextColor(company.partyNameColor),
    businessType: String(company.businessType ?? company.taglineBusinessType ?? ""),
    taglineBusinessType: String(company.taglineBusinessType ?? company.businessType ?? ""),
    officeAddress: String(company.officeAddress ?? ""),
    country: String(company.country ?? ""),
    city: String(company.city ?? ""),
    state: String(company.state ?? ""),
    pincode: String(company.pincode ?? ""),
    mobile: String(company.mobile ?? ""),
    alternateMobile: String(company.alternateMobile ?? ""),
    email: String(company.email ?? ""),
    website: String(company.website ?? ""),
    gstin: String(company.gstin ?? ""),
    pan: String(company.pan ?? ""),
    cin: String(company.cin ?? ""),
    invoicePrefix: String(company.invoicePrefix ?? `${code}-INV`),
    quotationPrefix: String(company.quotationPrefix ?? code),
    bankName: String(company.bankName ?? ""),
    accountNumber: String(company.accountNumber ?? ""),
    ifsc: String(company.ifsc ?? ""),
    branch: String(company.branch ?? ""),
    upi: String(company.upi ?? ""),
    termsAndConditions: String(company.termsAndConditions ?? ""),
    authorisedSignatoryName: String(company.authorisedSignatoryName ?? ""),
    authorisedSignatoryDesignation: String(company.authorisedSignatoryDesignation ?? ""),
    active: company.active !== false,
  } as CompanyProfile;
}

export function readExistingCompanies(): CompanyProfile[] {
  if (!fs.existsSync(companiesFile)) return [];
  const contents = fs.readFileSync(companiesFile, "utf-8");
  if (!contents.trim()) return [];
  const data: unknown = JSON.parse(contents);
  if (!Array.isArray(data)) throw new Error("Company data must be an array.");
  return data.map(normalizeCompany);
}

export function readCompanies(): CompanyProfile[] {
  ensureCompanyFiles();
  return readExistingCompanies();
}

export function writeCompanies(companies: CompanyProfile[]) {
  ensureCompanyFiles();
  fs.writeFileSync(companiesFile, JSON.stringify(companies, null, 2), "utf-8");
}

export function readQuotationSettings(): QuotationSettings {
  ensureCompanyFiles();
  const contents = fs.readFileSync(settingsFile, "utf-8");
  if (!contents.trim()) return { ...initialQuotationSettings };
  const data = JSON.parse(contents) as Partial<QuotationSettings>;
  return {
    defaultCompanyId: Number(data.defaultCompanyId) || initialQuotationSettings.defaultCompanyId,
    defaultTemplateId: data.defaultTemplateId ?? initialQuotationSettings.defaultTemplateId,
  };
}

export function writeQuotationSettings(settings: QuotationSettings) {
  ensureCompanyFiles();
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2), "utf-8");
}

export function deriveCompanyCode(name: string) {
  const normalized = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (normalized === "indian art") return "IA";
  if (normalized === "syt media") return "SYT";
  if (normalized === "h k enterprise" || normalized === "hk enterprise") return "HKE";
  const words = normalized.split(/\s+/).filter(Boolean);
  if (!words.length) return "COMP";
  const initials = words.map((word) => word[0]).join("").toUpperCase();
  return (initials || words[0].slice(0, 4).toUpperCase()).slice(0, 6);
}
