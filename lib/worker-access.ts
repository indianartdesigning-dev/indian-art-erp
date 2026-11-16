import { NextResponse } from "next/server";
import { sessionFromRequest } from "@/lib/installation-auth";
import type { InstallationSession } from "@/lib/types/installation-user";
import { ERP_MODULES } from "@/lib/worker-modules";
import { readCustomWorkerModules } from "@/lib/custom-worker-modules";
import type { WorkerModuleId } from "@/lib/types/worker-access";

export { ERP_MODULES } from "@/lib/worker-modules";
export type { WorkerModuleId, WorkerScope, WorkerScopes } from "@/lib/types/worker-access";

const API_MODULES: ReadonlyArray<{ prefix: string; moduleId: WorkerModuleId }> = [
  { prefix: "/api/gsb-amc", moduleId: "gsb-amc" },
  { prefix: "/api/site-survey", moduleId: "site-survey" },
  { prefix: "/api/installations", moduleId: "installations" },
  { prefix: "/api/final-work-records", moduleId: "final-work-records" },
];

export function isWorkerModuleId(value: string): value is WorkerModuleId {
  return ERP_MODULES.some((module) => module.id === value)
    || readCustomWorkerModules().some((module) => module.id === value);
}

export function workerModuleForPath(pathname: string): WorkerModuleId | null {
  if (pathname.startsWith("/api/")) {
    return API_MODULES.find(({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`))?.moduleId ?? null;
  }
  const customModule = readCustomWorkerModules().find((module) => pathname === module.href || pathname.startsWith(`${module.href}/`));
  if (customModule) return customModule.id;
  return ERP_MODULES.find((module) => pathname === module.href || pathname.startsWith(`${module.href}/`))?.id ?? null;
}

export function workerModuleAccessError(request: Request, moduleId: WorkerModuleId): Response | null {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active account to access this module." }, { status: 401 });
  if (session.role === "admin") return null;
  if (session.role !== "worker" || !session.permissions?.includes(moduleId)) {
    return NextResponse.json({ error: "Your worker account does not have permission to access this module." }, { status: 403 });
  }
  return null;
}

export function workerCanAccessRecord(
  session: InstallationSession,
  moduleId: WorkerModuleId,
  ownerId: string | undefined,
  branchKey: string,
): boolean {
  if (session.role !== "worker") return true;
  if (ownerId === session.userId) return true;
  const scope = session.workerScopes?.[moduleId];
  return scope?.mode === "assigned" && scope.branchKeys.includes(branchKey);
}

export function workerCanCreateRecord(
  session: InstallationSession,
  moduleId: WorkerModuleId,
  branchKey: string,
): boolean {
  if (session.role !== "worker") return true;
  const scope = session.workerScopes?.[moduleId];
  return scope?.mode !== "assigned" || scope.branchKeys.includes(branchKey);
}

function normalizedKey(value: string): string {
  return encodeURIComponent(value.trim().toLocaleLowerCase().replace(/\s+/g, " "));
}

export function branchKeyForRecord(moduleId: WorkerModuleId, value: unknown): string {
  if (typeof value !== "object" || value === null) return "";
  const record = value as Record<string, unknown>;
  if (moduleId === "gsb-amc") return typeof record.id === "string" ? `gsb-amc:${normalizedKey(record.id)}` : "";
  if (moduleId === "site-survey" || moduleId === "installations") {
    const bank = typeof record.bankClientName === "string" ? record.bankClientName : "";
    const branch = typeof record.branchName === "string" ? record.branchName : "";
    const code = typeof record.branchCode === "string" ? record.branchCode : "";
    if (!branch) return "";
    return `${moduleId}:${normalizedKey(`${bank}|${code || branch}`)}`;
  }
  if (moduleId === "final-work-records") {
    const company = typeof record.companyId === "number" ? String(record.companyId) : "";
    const location = typeof record.workLocation === "string" ? record.workLocation : "";
    return location ? `final-work-records:${normalizedKey(`${company}|${location}`)}` : "";
  }
  return "";
}

export type WorkerBranchOption = { key: string; label: string };

export function workerBranchOptions(moduleId: WorkerModuleId, records: unknown[]): WorkerBranchOption[] {
  const options = new Map<string, string>();
  for (const value of records) {
    if (typeof value !== "object" || value === null) continue;
    const record = value as Record<string, unknown>;
    const key = branchKeyForRecord(moduleId, value);
    if (!key) continue;
    const label = moduleId === "gsb-amc"
      ? `${String(record.branch_name ?? "Branch")} · ${String(record.branch_code ?? record.id)}`
      : moduleId === "final-work-records"
        ? `${String(record.workForName ?? "Work")} · ${String(record.workLocation ?? "")}`
        : `${String(record.bankClientName ?? "Client")} · ${String(record.branchName ?? "")}${record.branchCode ? ` · ${String(record.branchCode)}` : ""}`;
    options.set(key, label);
  }
  return [...options].map(([key, label]) => ({ key, label })).sort((left, right) => left.label.localeCompare(right.label));
}
