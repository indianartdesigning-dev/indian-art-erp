import { randomUUID } from "crypto";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import type { JarvisActionPreview, JarvisAuditEntry } from "@/lib/types/jarvis";

export function requireBoss(request: Request): Response | null {
  const session = sessionFromRequest(request);
  if (!session) {
    return new Response(JSON.stringify({ error: "Sign in to access JARVIS." }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (session.role !== "admin") {
    return new Response(JSON.stringify({ error: "JARVIS is restricted to the Boss/Admin account." }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (!isSameOriginRequest(request)) {
    return new Response(JSON.stringify({ error: "JARVIS requests must come from this application." }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }
  return null;
}

export function bossSession(request: Request) {
  return sessionFromRequest(request);
}

export function appendJarvisAudit(entry: Omit<JarvisAuditEntry, "id" | "occurredAt">): JarvisAuditEntry {
  const audit = {
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    ...entry,
  } satisfies JarvisAuditEntry;
  const entries = readRecords<JarvisAuditEntry>("jarvis-audit.json");
  entries.unshift(audit);
  writeRecords("jarvis-audit.json", entries.slice(0, 5000));
  return audit;
}

export function readPendingActions(): JarvisActionPreview[] {
  return readRecords<JarvisActionPreview>("jarvis-pending.json");
}

export function writePendingActions(actions: JarvisActionPreview[]) {
  writeRecords("jarvis-pending.json", actions);
}

export function createPendingAction(
  request: Request,
  action: Omit<JarvisActionPreview, "id" | "createdAt" | "expiresAt" | "userId">,
): JarvisActionPreview {
  const session = bossSession(request)!;
  const now = Date.now();
  const pending: JarvisActionPreview = {
    ...action,
    id: randomUUID(),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 30 * 60 * 1000).toISOString(),
    userId: session.userId,
    executionStatus: "pending",
  };
  const actions = readPendingActions();
  actions.unshift(pending);
  writePendingActions(actions.filter((entry) => new Date(entry.expiresAt).getTime() > now).slice(0, 100));
  return pending;
}
