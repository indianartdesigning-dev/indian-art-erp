import { NextResponse } from "next/server";
import { readCompanies, readQuotationSettings, writeQuotationSettings } from "@/lib/company-data";
import { isQuotationTemplateId } from "@/lib/quotation-templates";
import { workerModuleAccessError } from "@/lib/worker-access";

export async function GET(request: Request) {
  const accessError = workerModuleAccessError(request, "companies");
  if (accessError) return accessError;
  try {
    const companies = readCompanies();
    const settings = readQuotationSettings();
    const defaultCompany = companies.find((company) => company.id === settings.defaultCompanyId && company.active)
      ?? companies.find((company) => company.active);
    return NextResponse.json({
      defaultCompanyId: defaultCompany?.id ?? 0,
      defaultTemplateId: settings.defaultTemplateId,
    });
  } catch (error) {
    console.error("Quotation settings GET error:", error);
    return NextResponse.json({ error: "Quotation settings could not be loaded." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const accessError = workerModuleAccessError(request, "companies");
  if (accessError) return accessError;
  try {
    const data = (await request.json()) as { defaultCompanyId?: unknown; defaultTemplateId?: unknown };
    const defaultCompanyId = Number(data.defaultCompanyId);
    if (!Number.isInteger(defaultCompanyId) || defaultCompanyId <= 0) {
      return NextResponse.json({ error: "Choose a valid default company." }, { status: 400 });
    }
    if (!isQuotationTemplateId(data.defaultTemplateId)) {
      return NextResponse.json({ error: "Choose a valid default quotation template." }, { status: 400 });
    }
    const company = readCompanies().find((entry) => entry.id === defaultCompanyId && entry.active);
    if (!company) {
      return NextResponse.json({ error: "Default company must be active." }, { status: 400 });
    }
    const settings = { defaultCompanyId, defaultTemplateId: data.defaultTemplateId };
    writeQuotationSettings(settings);
    return NextResponse.json(settings);
  } catch (error) {
    console.error("Quotation settings PUT error:", error);
    return NextResponse.json({ error: "Quotation settings could not be saved." }, { status: 500 });
  }
}
