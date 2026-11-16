import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { financialYearForDate, roundMoney } from "@/lib/accounting-math";
import type { InvoiceStatus, SalesAdjustment, TaxMode } from "@/lib/accounting-types";
import { snapshotCompany } from "@/lib/company-types";

type Input = { companyId?: unknown; clientId?: unknown; referenceInvoiceId?: unknown; documentType?: unknown; date?: unknown; taxableAmount?: unknown; gstRate?: unknown; taxMode?: unknown; reason?: unknown };
type ClientRecord = { id: number; name?: string; company?: string; companyName?: string; city?: string; state?: string; gstin?: string };
type InvoiceRecord = { id: number; companyId: number; invoiceNumber: string; status: InvoiceStatus; clientId: number; billTo: { name: string } };
const filePaths = { clients: path.join(process.cwd(), "data", "clients.json") };

function readClients(): ClientRecord[] {
  if (!fs.existsSync(filePaths.clients)) return [];
  const data: unknown = JSON.parse(fs.readFileSync(filePaths.clients, "utf-8"));
  return Array.isArray(data) ? data as ClientRecord[] : [];
}

function nextNumber(records: SalesAdjustment[], prefix: string, date: string) {
  const fy = financialYearForDate(date).replace("FY ", "");
  const base = `${prefix}-${fy}`;
  const pattern = new RegExp(`^${base}-(\\d+)$`);
  const sequence = records.reduce((max, record) => { const match = record.number.match(pattern); return match ? Math.max(max, Number(match[1])) : max; }, 0) + 1;
  return `${base}-${String(sequence).padStart(4, "0")}`;
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const companyId = Number(params.get("companyId"));
    const type = params.get("type");
    let records = readRecords<SalesAdjustment>(type === "credit-note" ? "credit-notes.json" : type === "sales-return" ? "sales-returns.json" : "credit-notes.json");
    if (companyId) records = records.filter((record) => record.companyId === companyId);
    if (type !== "credit-note" && type !== "sales-return") records = [...records, ...readRecords<SalesAdjustment>("sales-returns.json").filter((record) => !companyId || record.companyId === companyId)];
    return NextResponse.json(records);
  } catch (error) {
    console.error("Sales adjustments GET error:", error);
    return NextResponse.json({ error: "Sales adjustments could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as Input;
    const companyId = Number(data.companyId);
    const clientId = Number(data.clientId);
    const date = String(data.date ?? "");
    const documentType = data.documentType === "sales-return" ? "sales-return" : data.documentType === "credit-note" ? "credit-note" : null;
    const taxableAmount = roundMoney(Number(data.taxableAmount));
    const gstRate = Math.max(0, Number(data.gstRate) || 0);
    const taxMode: TaxMode = data.taxMode === "interstate" ? "interstate" : "local";
    if (!companyId || !clientId || !date || !documentType || taxableAmount <= 0) return NextResponse.json({ error: "Company, client, document type, date, and positive taxable value are required." }, { status: 400 });
    const company = readCompanies().find((entry) => entry.id === companyId && entry.active);
    const client = readClients().find((entry) => entry.id === clientId);
    if (!company || !client) return NextResponse.json({ error: "Select an active company and an existing client." }, { status: 400 });
    let referenceInvoiceId: number | null = Number(data.referenceInvoiceId) || null;
    let referenceInvoiceNumber = "";
    if (referenceInvoiceId) {
      const invoice = readRecords<InvoiceRecord>("invoices.json").find((entry) => entry.id === referenceInvoiceId && entry.companyId === companyId);
      if (!invoice) return NextResponse.json({ error: "Reference invoice does not belong to the selected company." }, { status: 400 });
      referenceInvoiceNumber = invoice.invoiceNumber;
    } else referenceInvoiceId = null;

    const tax = roundMoney(taxableAmount * gstRate / 100);
    const cgst = taxMode === "local" ? roundMoney(tax / 2) : 0;
    const sgst = taxMode === "local" ? roundMoney(tax - cgst) : 0;
    const igst = taxMode === "interstate" ? tax : 0;
    const fileName = documentType === "credit-note" ? "credit-notes.json" : "sales-returns.json";
    const records = readRecords<SalesAdjustment>(fileName);
    const prefix = `${company.code}-${documentType === "credit-note" ? "CN" : "SR"}`;
    const record: SalesAdjustment = {
      id: Math.max(0, ...records.map((entry) => entry.id)) + 1,
      number: nextNumber(records, prefix, date),
      date,
      companyId,
      companySnapshot: snapshotCompany(company),
      clientId,
      clientName: String(client.name ?? client.company ?? ""),
      referenceInvoiceId,
      referenceInvoiceNumber,
      documentType,
      taxMode,
      taxableAmount,
      cgst,
      sgst,
      igst,
      total: roundMoney(taxableAmount + cgst + sgst + igst),
      reason: String(data.reason ?? "").trim(),
      financialYear: financialYearForDate(date),
    };
    records.unshift(record);
    writeRecords(fileName, records);
    return NextResponse.json(record, { status: 201 });
  } catch (error) {
    console.error("Sales adjustments POST error:", error);
    return NextResponse.json({ error: "Sales adjustment could not be saved." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const data = await request.json() as { id?: unknown; documentType?: unknown };
    const id = Number(data.id);
    const fileName = data.documentType === "sales-return" ? "sales-returns.json" : "credit-notes.json";
    const records = readRecords<SalesAdjustment>(fileName);
    const remaining = records.filter((record) => record.id !== id);
    if (remaining.length === records.length) return NextResponse.json({ error: "Adjustment was not found." }, { status: 404 });
    writeRecords(fileName, remaining);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Sales adjustments DELETE error:", error);
    return NextResponse.json({ error: "Sales adjustment could not be deleted." }, { status: 500 });
  }
}
