import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import {
  deriveCompanyCode,
  readCompanies,
  readQuotationSettings,
  type CompanyProfile,
  writeCompanies,
  writeQuotationSettings,
} from "@/lib/company-data";
import {
  isDocumentColor,
  isSupportedLetterheadImageReference,
  normalizeOptionalDocumentTextColor,
  normalizeTableHeaderBgColor,
  normalizeTableHeaderTextColor,
} from "@/lib/company-types";
import { readRecords } from "@/lib/accounting-store";
import { workerModuleAccessError } from "@/lib/worker-access";

type CompanyInput = Omit<Partial<CompanyProfile>, "partyNameColor"> & {
  partyNameColor?: string | null;
};

function normalizeCompany(data: CompanyInput, id: number, code: string): CompanyProfile {
  const letterheadImage = String(data.letterheadImage ?? "");
  const letterheadTopMarginMm = Number(data.letterheadTopMarginMm ?? 0);
  const continuationTopMarginMm = Number(data.continuationTopMarginMm);
  return {
    id,
    code,
    companyName: String(data.companyName ?? "").trim(),
    legalName: String(data.legalName ?? "").trim(),
    logo: String(data.logo ?? ""),
    logoUrl: String(data.logoUrl ?? ""),
    companySealSignature: String(data.companySealSignature ?? ""),
    letterheadImage,
    letterheadTopMarginMm,
    continuationTopMarginMm: data.continuationTopMarginMm !== undefined
      && Number.isFinite(continuationTopMarginMm)
      && continuationTopMarginMm >= 44
      && continuationTopMarginMm <= 90
      ? continuationTopMarginMm
      : Math.min(90, Math.max(letterheadTopMarginMm, 44)),
    letterheadBottomMarginMm: Number(data.letterheadBottomMarginMm ?? (letterheadImage ? 45 : 0)),
    letterheadLeftPaddingMm: Number(data.letterheadLeftPaddingMm ?? 15),
    letterheadRightPaddingMm: Number(data.letterheadRightPaddingMm ?? 15),
    letterheadContentScalePercent: Number(data.letterheadContentScalePercent ?? 100),
    showSealOnLetterhead: data.showSealOnLetterhead === true,
    letterheadSealPosition: data.letterheadSealPosition === "bottom-left" ? "bottom-left" : "bottom-right",
    contentScalePercent: Number(data.contentScalePercent ?? 100),
    tableHeaderBgColor: normalizeTableHeaderBgColor(data.tableHeaderBgColor),
    tableHeaderTextColor: normalizeTableHeaderTextColor(
      data.tableHeaderTextColor,
      normalizeTableHeaderBgColor(data.tableHeaderBgColor),
    ),
    documentTextColor: normalizeOptionalDocumentTextColor(data.documentTextColor),
    partyNameColor: normalizeOptionalDocumentTextColor(data.partyNameColor),
    businessType: String(data.businessType ?? data.taglineBusinessType ?? "").trim(),
    taglineBusinessType: String(data.taglineBusinessType ?? data.businessType ?? "").trim(),
    officeAddress: String(data.officeAddress ?? "").trim(),
    country: String(data.country ?? "").trim(),
    city: String(data.city ?? "").trim(),
    state: String(data.state ?? "").trim(),
    pincode: String(data.pincode ?? "").trim(),
    mobile: String(data.mobile ?? "").trim(),
    alternateMobile: String(data.alternateMobile ?? "").trim(),
    email: String(data.email ?? "").trim(),
    website: String(data.website ?? "").trim(),
    gstin: String(data.gstin ?? "").trim().toUpperCase(),
    pan: String(data.pan ?? "").trim().toUpperCase(),
    cin: String(data.cin ?? "").trim().toUpperCase(),
    invoicePrefix: String(data.invoicePrefix ?? `${code}-INV`).trim().toUpperCase(),
    quotationPrefix: String(data.quotationPrefix ?? code).trim().toUpperCase(),
    bankName: String(data.bankName ?? "").trim(),
    accountNumber: String(data.accountNumber ?? "").trim(),
    ifsc: String(data.ifsc ?? "").trim().toUpperCase(),
    branch: String(data.branch ?? "").trim(),
    upi: String(data.upi ?? "").trim(),
    termsAndConditions: String(data.termsAndConditions ?? "").trim(),
    authorisedSignatoryName: String(data.authorisedSignatoryName ?? "").trim(),
    authorisedSignatoryDesignation: String(data.authorisedSignatoryDesignation ?? "").trim(),
    active: data.active !== false,
  };
}

function uniqueCode(name: string, companies: CompanyProfile[], excludeId?: number) {
  const base = deriveCompanyCode(name);
  const used = new Set(companies.filter((company) => company.id !== excludeId).map((company) => company.code.toUpperCase()));
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base.slice(0, 5)}${suffix}`)) suffix += 1;
  return `${base.slice(0, 5)}${suffix}`;
}

function validateCompany(data: CompanyInput) {
  if (!String(data.companyName ?? "").trim()) return "Company Name is required.";
  if (data.invoicePrefix !== undefined && !/^[A-Z0-9-]{1,16}$/i.test(String(data.invoicePrefix))) return "Invoice Prefix may contain letters, numbers, and hyphens only.";
  if (data.quotationPrefix !== undefined && !/^[A-Z0-9-]{1,16}$/i.test(String(data.quotationPrefix))) return "Quotation Prefix may contain letters, numbers, and hyphens only.";
  for (const logo of [data.logo, data.logoUrl]) {
    if (!logo) continue;
    const value = String(logo);
    if (value.length > 2_500_000) return "Logo file must be smaller than 1.8 MB.";
    if (!/^data:image\/(png|jpeg);base64,/i.test(value) && !/^\/(?:api\/)?uploads\/[^?#]+(?:[?#].*)?$/i.test(value)) {
      return "Logo must be a PNG or JPEG image or an uploaded image URL.";
    }
  }
  const companySealSignature = String(data.companySealSignature ?? "");
  if (companySealSignature.length > 4_000_000) {
    return "Company seal and signature must be smaller than 2.8 MB.";
  }
  if (companySealSignature) {
    const png = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/i.exec(companySealSignature);
    if (!png) return "Company seal and signature must be a PNG image.";
    const bytes = Buffer.from(png[1], "base64");
    const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length > 2_800_000 || !pngSignature.every((byte, index) => bytes[index] === byte)) {
      return "Company seal and signature must be a valid PNG smaller than 2.8 MB.";
    }
  }
  if (data.letterheadImage && String(data.letterheadImage).length > 4_000_000) {
    return "Letterhead image must be smaller than 2.8 MB.";
  }
  if (data.letterheadImage && !isSupportedLetterheadImageReference(String(data.letterheadImage))) {
    return "Letterhead must be a PNG or JPEG image.";
  }
  const topMargin = Number(data.letterheadTopMarginMm ?? 0);
  const continuationTopMargin = Number(data.continuationTopMarginMm ?? Math.max(topMargin, 44));
  const bottomMargin = Number(data.letterheadBottomMarginMm ?? 0);
  const leftPadding = Number(data.letterheadLeftPaddingMm ?? 15);
  const rightPadding = Number(data.letterheadRightPaddingMm ?? 15);
  const contentScale = Number(data.letterheadContentScalePercent ?? 100);
  const tableScale = Number(data.contentScalePercent ?? 100);
  if (data.tableHeaderBgColor !== undefined && !isDocumentColor(data.tableHeaderBgColor)) {
    return "Table header background color must be a valid hex color.";
  }
  if (data.tableHeaderTextColor !== undefined && !isDocumentColor(data.tableHeaderTextColor)) {
    return "Table header text color must be a valid hex color.";
  }
  if (data.documentTextColor !== undefined && !isDocumentColor(data.documentTextColor)) {
    return "Document text color must be a valid hex color.";
  }
  if (data.partyNameColor !== undefined && data.partyNameColor !== null && !isDocumentColor(data.partyNameColor)) {
    return "Party name color must be a valid hex color.";
  }
  if (!Number.isFinite(topMargin) || topMargin < 0 || topMargin > 90) return "Letterhead top margin must be between 0 and 90 mm.";
  if (!Number.isFinite(continuationTopMargin) || continuationTopMargin < 44 || continuationTopMargin > 90) return "Page 2+ top margin must be between 44 and 90 mm.";
  if (!Number.isFinite(bottomMargin) || bottomMargin < 0 || bottomMargin > 90) return "Letterhead bottom margin must be between 0 and 90 mm.";
  if (!Number.isFinite(leftPadding) || leftPadding < 5 || leftPadding > 35) return "Left padding must be between 5 and 35 mm.";
  if (!Number.isFinite(rightPadding) || rightPadding < 5 || rightPadding > 35) return "Right padding must be between 5 and 35 mm.";
  if (!Number.isFinite(contentScale) || contentScale < 60 || contentScale > 150) return "Letterhead content scale must be between 60% and 150%.";
  if (!Number.isFinite(tableScale) || tableScale < 50 || tableScale > 115) return "Table and font scale must be between 50% and 115%.";
  if (data.showSealOnLetterhead !== undefined && typeof data.showSealOnLetterhead !== "boolean") return "Company seal visibility must be Yes or No.";
  if (data.letterheadSealPosition !== undefined
    && data.letterheadSealPosition !== "bottom-left"
    && data.letterheadSealPosition !== "bottom-right") return "Company seal position must be Bottom Left or Bottom Right.";
  return null;
}

export async function GET(request: Request) {
  const accessError = workerModuleAccessError(request, "companies");
  if (accessError) return accessError;
  try {
    const url = new URL(request.url);
    const companies = readCompanies();
    const id = Number(url.searchParams.get("id"));
    if (Number.isInteger(id) && id > 0) {
      const company = companies.find((entry) => entry.id === id);
      return company
        ? NextResponse.json(company)
        : NextResponse.json({ error: "Company was not found." }, { status: 404 });
    }
    if (url.searchParams.get("compact") === "1") {
      return NextResponse.json(companies.map((company) => ({
        ...company,
        letterheadImage: "",
      })));
    }
    return NextResponse.json(companies);
  } catch (error) {
    console.error("Companies GET error:", error);
    return NextResponse.json({ error: "Companies could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const accessError = workerModuleAccessError(request, "companies");
  if (accessError) return accessError;
  try {
    const data = (await request.json()) as CompanyInput;
    const validationError = validateCompany(data);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });

    const companies = readCompanies();
    const id = companies.reduce((highest, company) => Math.max(highest, company.id), 0) + 1;
    const company = normalizeCompany(data, id, uniqueCode(String(data.companyName), companies));
    companies.unshift(company);
    writeCompanies(companies);
    return NextResponse.json(company, { status: 201 });
  } catch (error) {
    console.error("Companies POST error:", error);
    return NextResponse.json({ error: "Company could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const accessError = workerModuleAccessError(request, "companies");
  if (accessError) return accessError;
  try {
    const data = (await request.json()) as CompanyInput;
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "A valid company ID is required." }, { status: 400 });
    }
    const validationError = validateCompany(data);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });

    const companies = readCompanies();
    const index = companies.findIndex((company) => company.id === id);
    if (index < 0) return NextResponse.json({ error: "Company was not found." }, { status: 404 });
    if (companies[index].active && data.active === false && companies.filter((company) => company.active).length <= 1) {
      return NextResponse.json({ error: "At least one active company must remain available." }, { status: 400 });
    }
    const settings = readQuotationSettings();
    const updated = normalizeCompany({
      ...data,
      logoUrl: data.logoUrl ?? companies[index].logoUrl,
      contentScalePercent: data.contentScalePercent ?? companies[index].contentScalePercent,
      documentTextColor: data.documentTextColor ?? companies[index].documentTextColor,
      partyNameColor: Object.hasOwn(data, "partyNameColor")
        ? data.partyNameColor
        : companies[index].partyNameColor,
    }, id, companies[index].code || uniqueCode(String(data.companyName), companies, id));
    companies[index] = updated;
    writeCompanies(companies);
    if (!updated.active && settings.defaultCompanyId === id) {
      const fallback = companies.find((company) => company.active);
      if (fallback) writeQuotationSettings({ ...settings, defaultCompanyId: fallback.id });
    }
    return NextResponse.json(updated);
  } catch (error) {
    console.error("Companies PUT error:", error);
    return NextResponse.json({ error: "Company could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const accessError = workerModuleAccessError(request, "companies");
  if (accessError) return accessError;
  try {
    const data = (await request.json()) as { id?: unknown };
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "A valid company ID is required." }, { status: 400 });
    }
    const companies = readCompanies();
    const index = companies.findIndex((company) => company.id === id);
    if (index < 0) return NextResponse.json({ error: "Company was not found." }, { status: 404 });
    const hasCompany = (fileName: string) => readRecords<{ companyId?: number }>(fileName).filter((record) => record.companyId === id).length;
    const quotationFile = path.join(process.cwd(), "data", "quotations.json");
    const invoiceFile = path.join(process.cwd(), "data", "invoices.json");
    const countLegacyRecords = (fileName: string) => {
      if (!fs.existsSync(fileName)) return 0;
      const data: unknown = JSON.parse(fs.readFileSync(fileName, "utf-8"));
      return Array.isArray(data) ? data.filter((record) => (record as { companyId?: number }).companyId === id).length : 0;
    };
    const transactionCount = hasCompany("purchases.json") + hasCompany("purchase-orders.json") + hasCompany("purchase-returns.json") + hasCompany("expenses.json") + hasCompany("payments.json") + hasCompany("credit-notes.json") + hasCompany("sales-returns.json") + countLegacyRecords(quotationFile) + countLegacyRecords(invoiceFile);
    const settings = readQuotationSettings();
    if (transactionCount > 0) {
      companies[index] = { ...companies[index], active: false };
      writeCompanies(companies);
      if (settings.defaultCompanyId === id) {
        const fallback = companies.find((company) => company.active);
        if (fallback) writeQuotationSettings({ ...settings, defaultCompanyId: fallback.id });
      }
      return NextResponse.json({ success: true, archived: true, transactionCount, warning: `Company archived because ${transactionCount} transaction(s) depend on it.` });
    }
    if (companies[index].active && companies.filter((company) => company.active).length <= 1) {
      return NextResponse.json({ error: "At least one active company must remain available." }, { status: 400 });
    }
    companies.splice(index, 1);
    writeCompanies(companies);
    if (settings.defaultCompanyId === id) {
      const fallback = companies.find((company) => company.active);
      if (fallback) writeQuotationSettings({ ...settings, defaultCompanyId: fallback.id });
    }
    return NextResponse.json({ success: true, archived: false, transactionCount: 0 });
  } catch (error) {
    console.error("Companies DELETE error:", error);
    return NextResponse.json({ error: "Company could not be archived." }, { status: 500 });
  }
}
