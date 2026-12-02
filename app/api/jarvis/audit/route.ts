import { NextResponse } from "next/server";
import { readRecords } from "@/lib/accounting-store";
import { bossSession, requireBoss } from "@/lib/jarvis";
import type { JarvisAuditEntry } from "@/lib/types/jarvis";

export async function GET(request: Request) {
  const authError = requireBoss(request);
  if (authError) return authError;
  const session = bossSession(request)!;
  const entries = readRecords<JarvisAuditEntry>("jarvis-audit.json")
    .filter((entry) => entry.userId === session.userId)
    .slice(0, 500);
  return NextResponse.json({ entries });
}
