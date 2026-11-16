import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { readRecords } from "@/lib/accounting-store";
import { readCustomWorkerModules } from "@/lib/custom-worker-modules";
import { sessionFromRequest } from "@/lib/installation-auth";
import { ERP_MODULES, workerBranchOptions, type WorkerBranchOption, type WorkerModuleId } from "@/lib/worker-access";
import type { FinalWorkRecord } from "@/lib/accounting-types";
import type { GsbMaintenanceRecord } from "@/lib/types/amc";
import type { ScreenInstallationRecord } from "@/lib/types/installation";
import type { SiteSurveyRecord } from "@/lib/types/site-survey";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATA_DIR = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");

function readOptionalRecords<T>(filename: string): T[] {
  const file = path.join(DATA_DIR, filename);
  if (!fs.existsSync(file)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf-8"));
  if (!Array.isArray(parsed)) throw new Error(`${filename} must contain a JSON array.`);
  return parsed as T[];
}

export async function GET(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to manage worker access." }, { status: 401 });
  if (session.role !== "admin") return NextResponse.json({ error: "Administrator access is required to manage worker access." }, { status: 403 });
  try {
    const records: Record<string, unknown[]> = {
      dashboard: [],
      "final-work-records": readRecords<FinalWorkRecord>("final-work-records.json").filter((record) => !record.archived),
      "gsb-amc": readOptionalRecords<GsbMaintenanceRecord>("gsb-amc-records.json"),
      installations: readOptionalRecords<ScreenInstallationRecord>("new-installations.json"),
      "site-survey": readOptionalRecords<SiteSurveyRecord>("site-surveys.json").filter((record) => !record.archivedAt),
      reports: [],
      companies: [],
      clients: [],
      products: [],
      inventory: [],
      oplis: [],
      amc: [],
      quotations: [],
      invoices: [],
      purchases: [],
      "purchase-orders": [],
      "purchase-returns": [],
      suppliers: [],
      expenses: [],
      payments: [],
    };
    const modules: Array<{ id: WorkerModuleId; label: string; href?: string; custom?: boolean; supportsDataScope?: boolean; branches: WorkerBranchOption[] }> = [
      ...ERP_MODULES.map((module) => ({
        id: module.id,
        label: module.label,
        supportsDataScope: module.workerEnabled,
        branches: workerBranchOptions(module.id, records[module.id]),
      })),
      ...readCustomWorkerModules().map((module) => ({
        ...module,
        custom: true,
        supportsDataScope: false,
        branches: [],
      })),
    ];
    return NextResponse.json({ modules }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Worker access options error:", error);
    return NextResponse.json({ error: "Worker module and branch options could not be loaded." }, { status: 500 });
  }
}
