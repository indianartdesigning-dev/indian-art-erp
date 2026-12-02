import { NextResponse } from "next/server";
import { appendJarvisAudit, bossSession, readPendingActions, requireBoss, writePendingActions } from "@/lib/jarvis";
import type { JarvisActionMethod, JarvisActionPreview, JarvisActionPrerequisite } from "@/lib/types/jarvis";

const allowedRoutes = new Set([
  "/api/quotations", "/api/invoices", "/api/clients", "/api/products", "/api/purchases",
  "/api/purchase-orders", "/api/purchase-returns", "/api/expenses", "/api/payments",
  "/api/payment-followups", "/api/suppliers", "/api/vendors", "/api/crm-sales", "/api/hrm",
  "/api/work-management", "/api/tracking", "/api/service-tickets", "/api/amc", "/api/gsb-amc",
  "/api/final-work-records", "/api/site-survey", "/api/installations", "/api/boss-meetings", "/api/gst/filings",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizedName(value: unknown) {
  return typeof value === "string"
    ? value.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
    : "";
}

function prerequisiteIsValid(action: JarvisActionPreview, step: JarvisActionPrerequisite) {
  if (!isRecord(step.exactChanges)) return false;
  if (step.entity === "client") {
    return step.binding.target === "clientId"
      && String(step.exactChanges.name ?? step.exactChanges.company ?? "").trim().length > 0
      && String(step.exactChanges.mobile ?? "").trim().length > 0
      && ["/api/quotations", "/api/invoices", "/api/work-management", "/api/tracking", "/api/service-tickets", "/api/amc", "/api/gsb-amc", "/api/final-work-records", "/api/site-survey", "/api/installations"].includes(action.route);
  }
  if (step.entity !== "product" || step.binding.target !== "itemProductId"
    || !Number.isInteger(step.binding.itemIndex) || step.binding.itemIndex < 0
    || !String(step.exactChanges.name ?? "").trim()
    || !String(step.exactChanges.category ?? "").trim()
    || !String(step.exactChanges.unit ?? "").trim()
    || !["/api/quotations", "/api/invoices", "/api/purchases", "/api/purchase-orders"].includes(action.route)) return false;
  const items = action.exactChanges.items;
  if (!Array.isArray(items) || step.binding.itemIndex >= items.length) return false;
  const item = items[step.binding.itemIndex];
  return isRecord(item) && (item.productId === null || item.productId === undefined || Number(item.productId) === 0);
}

function bindPrerequisiteId(action: JarvisActionPreview, step: JarvisActionPrerequisite, id: number) {
  if (step.binding.target === "clientId") {
    action.exactChanges.clientId = id;
    return;
  }
  const items = action.exactChanges.items;
  if (!Array.isArray(items)) throw new Error("The approved action has no item to attach the product to.");
  const item = items[step.binding.itemIndex];
  if (!isRecord(item)) throw new Error("The approved action item is invalid.");
  item.productId = id;
}

async function requestErpRoute(
  request: Request,
  route: string,
  method: "GET" | JarvisActionMethod,
  body?: Record<string, unknown>,
  actionId = "",
) {
  const response = await fetch(new URL(route, request.url), {
    method,
    headers: {
      "Content-Type": "application/json",
      "Cookie": request.headers.get("cookie") ?? "",
      "Origin": new URL(request.url).origin,
      "x-jarvis-approved-action": actionId,
    },
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    cache: "no-store",
    signal: AbortSignal.timeout(45_000),
  });
  const data = await response.json().catch(() => ({ error: "ERP route returned an invalid response." })) as unknown;
  return { response, data };
}

function responseError(data: unknown, fallback: string) {
  return isRecord(data) && typeof data.error === "string" ? data.error : fallback;
}

async function resolveOrCreatePrerequisite(
  request: Request,
  action: JarvisActionPreview,
  step: JarvisActionPrerequisite,
  markMutationAttempted: () => void,
) {
  if (!prerequisiteIsValid(action, step)) throw new Error("An approved prerequisite is invalid or no longer matches the action.");
  const route = step.entity === "product" ? "/api/products" : "/api/clients";
  const listResult = await requestErpRoute(request, route, "GET", undefined, action.id);
  if (!listResult.response.ok || !Array.isArray(listResult.data)) {
    throw new Error(responseError(listResult.data, `Could not check existing ${step.entity} records.`));
  }

  const expectedName = normalizedName(step.exactChanges.name ?? step.exactChanges.company);
  const matches = listResult.data.filter((entry) => isRecord(entry)
    && (normalizedName(entry.name) === expectedName || normalizedName(entry.companyName) === expectedName));
  if (matches.length > 1) throw new Error(`More than one matching ${step.entity} exists. Resolve the duplicate records before approving.`);
  const existing = matches[0];
  if (existing) {
    if (existing.active === false) throw new Error(`A matching ${step.entity} exists but is inactive. Resolve it in the ERP before approving.`);
    const id = Number(existing.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error(`The matching ${step.entity} has an invalid ID.`);
    if (step.entity === "product") {
      if (normalizedName(existing.unit) !== normalizedName(step.exactChanges.unit)) {
        throw new Error("A product with this name exists with a different unit. Resolve the product before approving.");
      }
    }
    bindPrerequisiteId(action, step, id);
    return { summary: `Using existing ${step.entity}: ${String(existing.name ?? existing.companyName ?? "")}`, created: false };
  }

  markMutationAttempted();
  const createResult = await requestErpRoute(request, route, "POST", step.exactChanges, action.id);
  if (!createResult.response.ok) {
    throw new Error(responseError(createResult.data, `Could not create the missing ${step.entity}.`));
  }
  if (!isRecord(createResult.data) || !Number.isInteger(Number(createResult.data.id)) || Number(createResult.data.id) <= 0) {
    throw new Error(`The ${step.entity} was submitted, but the ERP did not return a valid record ID.`);
  }
  bindPrerequisiteId(action, step, Number(createResult.data.id));
  return { summary: `Created ${step.entity}: ${String(createResult.data.name ?? createResult.data.companyName ?? "")}`, created: true };
}

export async function POST(request: Request) {
  const authError = requireBoss(request);
  if (authError) return authError;
  const session = bossSession(request)!;
  try {
    const body = await request.json() as { actionId?: unknown; decision?: unknown };
    const actionId = typeof body.actionId === "string" ? body.actionId : "";
    const decision = body.decision;
    if (!actionId || (decision !== "approve" && decision !== "reject")) {
      return NextResponse.json({ error: "A valid action ID and decision are required." }, { status: 400 });
    }
    const pending = readPendingActions();
    const action = pending.find((entry) => entry.id === actionId && entry.userId === session.userId);
    if (!action) return NextResponse.json({ error: "This approval is no longer available." }, { status: 404 });
    if (new Date(action.expiresAt).getTime() <= Date.now()) {
      writePendingActions(pending.filter((entry) => entry.id !== actionId));
      return NextResponse.json({ error: "This approval has expired. Ask JARVIS to prepare it again." }, { status: 410 });
    }
    if (action.executionStatus === "executing") {
      return NextResponse.json({ error: "This action is already being executed." }, { status: 409 });
    }
    if (decision === "reject") {
      writePendingActions(pending.filter((entry) => entry.id !== actionId));
      appendJarvisAudit({
        userId: session.userId,
        userName: session.name,
        event: "reject",
        module: action.module,
        actionId,
        summary: `Rejected ${action.operation} action.`,
      });
      return NextResponse.json({ success: true, status: "rejected" });
    }
    if (!allowedRoutes.has(action.route) || !["POST", "PUT", "PATCH", "DELETE"].includes(action.method)
      || !isRecord(action.exactChanges)) {
      return NextResponse.json({ error: "This action route is not allowed." }, { status: 403 });
    }
    action.executionStatus = "executing";
    writePendingActions(pending);

    const completedSteps: string[] = [];
    const createdSteps: string[] = [];
    let mutationAttempted = false;
    try {
      for (const step of action.preActions ?? []) {
        const result = await resolveOrCreatePrerequisite(request, action, step, () => {
          mutationAttempted = true;
        });
        completedSteps.push(result.summary);
        if (result.created) {
          createdSteps.push(result.summary);
          mutationAttempted = true;
        }
      }

      mutationAttempted = true;
      const { response, data } = await requestErpRoute(
        request,
        action.route,
        action.method,
        action.exactChanges,
        action.id,
      );
      if (!response.ok) {
        const detail = responseError(data, "ERP action could not be executed.");
        const partial = createdSteps.length > 0;
        const errorMessage = partial
          ? `${createdSteps.join("; ")}, but the ${action.module} action failed: ${detail}. The approval was removed to prevent duplicate execution; inspect the ERP before retrying.`
          : `${detail} The approval was removed to prevent duplicate execution; inspect the ERP before retrying.`;
        writePendingActions(pending.filter((entry) => entry.id !== actionId));
        appendJarvisAudit({
          userId: session.userId,
          userName: session.name,
          event: "execute_error",
          module: action.module,
          actionId,
          summary: partial
            ? `Execution of ${action.operation} action partially completed.`
            : `Execution of ${action.operation} action failed.`,
        });
        return NextResponse.json({ success: false, partial, retryable: false, completedSteps, error: errorMessage }, { status: response.status });
      }

      writePendingActions(pending.filter((entry) => entry.id !== actionId));
      appendJarvisAudit({
        userId: session.userId,
        userName: session.name,
        event: "execute",
        module: action.module,
        actionId,
        summary: `Completed ${action.operation} action.`,
      });
      return NextResponse.json({ success: true, status: "executed", data, completedSteps });
    } catch (error) {
      const partial = createdSteps.length > 0;
      if (mutationAttempted) {
        writePendingActions(pending.filter((entry) => entry.id !== actionId));
      } else {
        action.executionStatus = "pending";
        writePendingActions(pending);
      }
      appendJarvisAudit({
        userId: session.userId,
        userName: session.name,
        event: "execute_error",
        module: action.module,
        actionId,
        summary: partial
          ? `Execution of ${action.operation} action partially completed.`
          : `Execution of ${action.operation} action failed.`,
      });
      const detail = error instanceof Error ? error.message : "JARVIS action could not be executed.";
      const message = partial
        ? `${createdSteps.join("; ")}, but the remaining action failed: ${detail}. The approval was removed to prevent duplicate execution; inspect the ERP before retrying.`
        : mutationAttempted
          ? `${detail}${action.preActions?.length ? " A prerequisite request may have completed; inspect the ERP before retrying." : ""} The approval was removed to prevent duplicate execution.`
          : detail;
      return NextResponse.json({ success: false, partial, retryable: !mutationAttempted, completedSteps, error: message }, { status: 500 });
    }
  } catch (error) {
    console.error("JARVIS action error:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "JARVIS action could not be executed." }, { status: 500 });
  }
}
