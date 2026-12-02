import { NextResponse } from "next/server";
import { financialYearRange, roundMoney } from "@/lib/accounting-math";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { readCompanies } from "@/lib/company-data";
import type { GstTaxHeads } from "@/lib/gst-calculations";

type OpeningItcRecord = {
  id: number;
  companyId: number;
  financialYear: string;
  amount: number;
  heads?: GstTaxHeads;
  updatedAt: string;
};

type OpeningItcInput = {
  companyId?: unknown;
  financialYear?: unknown;
  amount?: unknown;
  heads?: unknown;
  reconcileLegacyAggregate?: unknown;
};

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const financialYear = params.get("financialYear") ?? "";
    if (!financialYearRange(financialYear)) {
      return NextResponse.json({ error: "A valid financial year is required." }, { status: 400 });
    }

    const requestedCompanyId = params.get("companyId");
    const companyId = requestedCompanyId ? Number(requestedCompanyId) : null;
    if (requestedCompanyId && (!Number.isInteger(companyId) || Number(companyId) <= 0)) {
      return NextResponse.json({ error: "Company ID must be a positive integer." }, { status: 400 });
    }

    const records = readRecords<OpeningItcRecord>("gst-opening-itc.json").filter((record) =>
      record.financialYear === financialYear && (companyId === null || record.companyId === companyId),
    );
    return NextResponse.json(records);
  } catch (error) {
    console.error("GST opening ITC GET error:", error);
    return NextResponse.json({ error: "Opening ITC balance could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null) {
      return NextResponse.json({ error: "Opening ITC details are required." }, { status: 400 });
    }
    const data = body as OpeningItcInput;
    const companyId = Number(data.companyId);
    const financialYear = String(data.financialYear ?? "").trim();
    const amount = Number(data.amount);

    if (!Number.isInteger(companyId) || companyId <= 0) {
      return NextResponse.json({ error: "Select a valid company." }, { status: 400 });
    }
    if (!financialYearRange(financialYear)) {
      return NextResponse.json({ error: "Select a valid financial year." }, { status: 400 });
    }
    let heads: GstTaxHeads | undefined;
    if (data.heads !== undefined) {
      if (typeof data.heads !== "object" || data.heads === null) {
        return NextResponse.json({ error: "Enter valid opening ITC values for each tax head." }, { status: 400 });
      }
      const inputHeads = data.heads as Record<string, unknown>;
      const rawValues = [inputHeads.igst, inputHeads.cgst, inputHeads.sgst, inputHeads.cess];
      if (rawValues.some((value) =>
        (typeof value !== "number" && typeof value !== "string") || String(value).trim() === "",
      )) {
        return NextResponse.json({ error: "Enter an amount for each opening ITC tax head." }, { status: 400 });
      }
      const parsedHeads = {
        igst: Number(inputHeads.igst),
        cgst: Number(inputHeads.cgst),
        sgst: Number(inputHeads.sgst),
        cess: Number(inputHeads.cess),
      };
      if (Object.values(parsedHeads).some((value) => !Number.isFinite(value) || value < 0)) {
        return NextResponse.json({ error: "Opening ITC for each tax head must be a non-negative amount." }, { status: 400 });
      }
      heads = {
        igst: roundMoney(parsedHeads.igst),
        cgst: roundMoney(parsedHeads.cgst),
        sgst: roundMoney(parsedHeads.sgst),
        cess: roundMoney(parsedHeads.cess),
      };
    } else if (data.amount === undefined || data.amount === null || String(data.amount).trim() === "" || !Number.isFinite(amount) || amount < 0) {
      return NextResponse.json({ error: "Opening ITC must be a non-negative amount." }, { status: 400 });
    }
    if (!readCompanies().some((company) => company.id === companyId)) {
      return NextResponse.json({ error: "The selected company was not found." }, { status: 404 });
    }

    const records = readRecords<OpeningItcRecord>("gst-opening-itc.json");
    const index = records.findIndex((record) => record.companyId === companyId && record.financialYear === financialYear);
    if (
      heads
      && index >= 0
      && !records[index].heads
      && Number(records[index].amount) > 0
      && data.reconcileLegacyAggregate !== true
    ) {
      return NextResponse.json({ error: "Confirm reconciliation of the existing aggregate opening balance before replacing it with tax-head values." }, { status: 409 });
    }
    const saved: OpeningItcRecord = {
      id: index >= 0 ? records[index].id : Math.max(0, ...records.map((record) => record.id)) + 1,
      companyId,
      financialYear,
      amount: heads
        ? roundMoney(heads.igst + heads.cgst + heads.sgst + heads.cess)
        : roundMoney(amount),
      ...(heads ? { heads } : {}),
      updatedAt: new Date().toISOString(),
    };
    if (index >= 0) records[index] = saved;
    else records.unshift(saved);
    writeRecords("gst-opening-itc.json", records);
    return NextResponse.json(saved);
  } catch (error) {
    console.error("GST opening ITC POST error:", error);
    return NextResponse.json({ error: "Opening ITC balance could not be saved." }, { status: 500 });
  }
}
