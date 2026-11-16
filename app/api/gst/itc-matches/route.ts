import { NextResponse } from "next/server";
import { financialYearForDate, financialYearRange } from "@/lib/accounting-math";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import type { Purchase } from "@/lib/accounting-types";

type Eligibility = "pending" | "eligible" | "ineligible";
type SupplierStatus = "pending" | "matched" | "not-matched";
type ItcMatchRecord = {
  id: number;
  companyId: number;
  purchaseId: number;
  financialYear: string;
  eligibility: Eligibility;
  supplierStatus: SupplierStatus;
  updatedAt: string;
};

const eligibilityValues: Eligibility[] = ["pending", "eligible", "ineligible"];
const supplierStatusValues: SupplierStatus[] = ["pending", "matched", "not-matched"];

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const financialYear = params.get("financialYear") ?? "";
    const includeHistorical = params.get("includeHistorical") === "true";
    if (!includeHistorical && !financialYearRange(financialYear)) {
      return NextResponse.json({ error: "A valid financial year is required." }, { status: 400 });
    }
    const requestedCompanyId = params.get("companyId");
    const companyId = requestedCompanyId ? Number(requestedCompanyId) : null;
    if (requestedCompanyId && (!Number.isInteger(companyId) || Number(companyId) <= 0)) {
      return NextResponse.json({ error: "Company ID must be a positive integer." }, { status: 400 });
    }
    const records = readRecords<ItcMatchRecord>("gst-itc-matches.json").filter((record) =>
      (includeHistorical || record.financialYear === financialYear) && (companyId === null || record.companyId === companyId),
    );
    return NextResponse.json(records);
  } catch (error) {
    console.error("GST ITC matches GET error:", error);
    return NextResponse.json({ error: "Purchase ITC reconciliation data could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const data: unknown = await request.json();
    if (typeof data !== "object" || data === null) {
      return NextResponse.json({ error: "Purchase reconciliation details are required." }, { status: 400 });
    }
    const body = data as Record<string, unknown>;
    const companyId = Number(body.companyId);
    const purchaseId = Number(body.purchaseId);
    const eligibility = body.eligibility;
    const supplierStatus = body.supplierStatus;
    if (!Number.isInteger(companyId) || companyId <= 0 || !Number.isInteger(purchaseId) || purchaseId <= 0) {
      return NextResponse.json({ error: "A valid company and purchase bill are required." }, { status: 400 });
    }
    if (!eligibilityValues.includes(eligibility as Eligibility) || !supplierStatusValues.includes(supplierStatus as SupplierStatus)) {
      return NextResponse.json({ error: "Select valid ITC eligibility and supplier-match statuses." }, { status: 400 });
    }

    const purchase = readRecords<Purchase>("purchases.json").find((record) => record.id === purchaseId && record.companyId === companyId && record.status !== "Cancelled");
    if (!purchase) return NextResponse.json({ error: "Active purchase bill was not found." }, { status: 404 });
    const financialYear = String(body.financialYear ?? "").trim();
    if (!financialYearRange(financialYear) || financialYearForDate(purchase.billDate) !== financialYear) {
      return NextResponse.json({ error: "Purchase bill does not belong to the selected financial year." }, { status: 400 });
    }

    const records = readRecords<ItcMatchRecord>("gst-itc-matches.json");
    const index = records.findIndex((record) => record.companyId === companyId && record.purchaseId === purchaseId);
    const saved: ItcMatchRecord = {
      id: index >= 0 ? records[index].id : Math.max(0, ...records.map((record) => record.id)) + 1,
      companyId,
      purchaseId,
      financialYear,
      eligibility: eligibility as Eligibility,
      supplierStatus: supplierStatus as SupplierStatus,
      updatedAt: new Date().toISOString(),
    };
    if (index >= 0) records[index] = saved;
    else records.unshift(saved);
    writeRecords("gst-itc-matches.json", records);
    return NextResponse.json(saved);
  } catch (error) {
    console.error("GST ITC match PATCH error:", error);
    return NextResponse.json({ error: "Purchase ITC reconciliation could not be saved." }, { status: 500 });
  }
}
