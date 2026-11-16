import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import type { Payment, Purchase, PurchaseReturn, Supplier } from "@/lib/accounting-types";
import { roundMoney } from "@/lib/accounting-math";

type SupplierInput = Partial<Supplier>;

function normalizeSupplier(data: SupplierInput, id: number): Supplier {
  return {
    id,
    supplierCode: String(data.supplierCode ?? ""),
    companyId: Number(data.companyId),
    name: String(data.name ?? "").trim(),
    legalName: String(data.legalName ?? "").trim(),
    contactPerson: String(data.contactPerson ?? "").trim(),
    mobile: String(data.mobile ?? "").trim(),
    alternateMobile: String(data.alternateMobile ?? "").trim(),
    email: String(data.email ?? "").trim(),
    address: String(data.address ?? "").trim(),
    city: String(data.city ?? "").trim(),
    state: String(data.state ?? "").trim(),
    pincode: String(data.pincode ?? "").trim(),
    gstin: String(data.gstin ?? "").trim().toUpperCase(),
    pan: String(data.pan ?? "").trim().toUpperCase(),
    paymentTerms: String(data.paymentTerms ?? "Immediate").trim(),
    openingBalance: Math.abs(Number(data.openingBalance) || 0),
    openingBalanceType: data.openingBalanceType === "advance" ? "advance" : "payable",
    active: data.active !== false,
    notes: String(data.notes ?? "").trim(),
  };
}

function validate(data: SupplierInput) {
  if (!Number(data.companyId)) return "Select a company.";
  if (!String(data.name ?? "").trim()) return "Supplier name is required.";
  if (!Number.isFinite(Number(data.openingBalance ?? 0)) || Number(data.openingBalance ?? 0) < 0) return "Opening balance must be a non-negative amount.";
  const gstin = String(data.gstin ?? "").trim().toUpperCase();
  if (gstin && !/^(0[1-9]|[12][0-9]|3[0-7])[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) return "Enter a valid GSTIN.";
  const pan = String(data.pan ?? "").trim().toUpperCase();
  if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return "Enter a valid PAN.";
  const pincode = String(data.pincode ?? "").trim();
  if (pincode && !/^\d{6}$/.test(pincode)) return "Enter a six-digit PIN code.";
  return null;
}

function nextSupplierCode(suppliers: Supplier[], companyCode: string) {
  const prefix = `${companyCode}-SUP`;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  const sequence = suppliers.reduce((max, supplier) => {
    const match = supplier.supplierCode?.match(pattern);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0) + 1;
  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

function duplicateSupplier(suppliers: Supplier[], candidate: SupplierInput, excludedId?: number) {
  const name = String(candidate.name ?? "").trim().toLowerCase();
  const gstin = String(candidate.gstin ?? "").trim().toUpperCase();
  return suppliers.find((supplier) => supplier.id !== excludedId && supplier.companyId === Number(candidate.companyId)
    && (supplier.name.trim().toLowerCase() === name || (gstin && supplier.gstin.trim().toUpperCase() === gstin)));
}

export async function GET(request: Request) {
  try {
    const companyId = Number(new URL(request.url).searchParams.get("companyId"));
    const suppliers = readRecords<Supplier>("suppliers.json");
    const purchases = readRecords<Purchase>("purchases.json");
    const payments = readRecords<Payment>("payments.json");
    const purchaseReturns = readRecords<PurchaseReturn>("purchase-returns.json");
    const summary = suppliers
      .filter((supplier) => !companyId || supplier.companyId === companyId)
      .map((supplier) => {
        const supplierPurchases = purchases.filter((purchase) => purchase.supplierId === supplier.id && purchase.companyId === supplier.companyId);
        const purchaseIds = new Set(supplierPurchases.map((purchase) => purchase.id));
        const supplierPayments = payments.filter((payment) => payment.documentType === "purchase" && payment.status !== "Cancelled" && purchaseIds.has(payment.documentId));
        const openingBalance = supplier.openingBalanceType === "advance" ? -Math.abs(supplier.openingBalance) : Math.abs(supplier.openingBalance);
        return {
          ...supplier,
          outstandingBalance: roundMoney(openingBalance + supplierPurchases.filter((purchase) => purchase.status !== "Cancelled").reduce((sum, purchase) => sum + purchase.payable, 0)),
          purchaseHistory: supplierPurchases,
          returnHistory: purchaseReturns.filter((record) => record.supplierId === supplier.id && record.companyId === supplier.companyId),
          paymentHistory: supplierPayments,
        };
      });
    return NextResponse.json(summary);
  } catch (error) {
    console.error("Suppliers GET error:", error);
    return NextResponse.json({ error: "Suppliers could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as SupplierInput;
    const error = validate(data);
    if (error) return NextResponse.json({ error }, { status: 400 });
    if (!readCompanies().some((company) => company.id === Number(data.companyId) && company.active)) {
      return NextResponse.json({ error: "Choose an active company." }, { status: 400 });
    }
    const suppliers = readRecords<Supplier>("suppliers.json");
    const company = readCompanies().find((entry) => entry.id === Number(data.companyId));
    if (!company) return NextResponse.json({ error: "Company was not found." }, { status: 404 });
    if (duplicateSupplier(suppliers, data)) return NextResponse.json({ error: "A supplier with this name or GSTIN already exists for the company." }, { status: 409 });
    const id = suppliers.reduce((max, supplier) => Math.max(max, supplier.id), 0) + 1;
    const supplier = normalizeSupplier({ ...data, supplierCode: nextSupplierCode(suppliers, company.code) }, id);
    suppliers.unshift(supplier);
    writeRecords("suppliers.json", suppliers);
    return NextResponse.json(supplier, { status: 201 });
  } catch (error) {
    console.error("Suppliers POST error:", error);
    return NextResponse.json({ error: "Supplier could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const data = await request.json() as SupplierInput;
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid supplier ID is required." }, { status: 400 });
    const error = validate(data);
    if (error) return NextResponse.json({ error }, { status: 400 });
    const suppliers = readRecords<Supplier>("suppliers.json");
    const index = suppliers.findIndex((supplier) => supplier.id === id);
    if (index < 0) return NextResponse.json({ error: "Supplier was not found." }, { status: 404 });
    if (suppliers[index].companyId !== Number(data.companyId)) return NextResponse.json({ error: "Supplier company cannot be changed after creation." }, { status: 400 });
    if (duplicateSupplier(suppliers, data, id)) return NextResponse.json({ error: "A supplier with this name or GSTIN already exists for the company." }, { status: 409 });
    suppliers[index] = normalizeSupplier({ ...data, supplierCode: suppliers[index].supplierCode }, id);
    writeRecords("suppliers.json", suppliers);
    return NextResponse.json(suppliers[index]);
  } catch (error) {
    console.error("Suppliers PUT error:", error);
    return NextResponse.json({ error: "Supplier could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const data = await request.json() as { id?: unknown };
    const id = Number(data.id);
    const suppliers = readRecords<Supplier>("suppliers.json");
    const index = suppliers.findIndex((supplier) => supplier.id === id);
    if (index < 0) return NextResponse.json({ error: "Supplier was not found." }, { status: 404 });
    suppliers[index] = { ...suppliers[index], active: false };
    writeRecords("suppliers.json", suppliers);
    return NextResponse.json({ success: true, archived: true });
  } catch (error) {
    console.error("Suppliers DELETE error:", error);
    return NextResponse.json({ error: "Supplier could not be removed." }, { status: 500 });
  }
}
