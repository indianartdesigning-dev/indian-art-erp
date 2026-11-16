import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import {
  hashPin,
  isSameOriginRequest,
  recoveryTokenMatches,
  readInstallationRecovery,
  readInstallationUsers,
  writeInstallationRecovery,
  writeInstallationUsers,
} from "@/lib/installation-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const resetAttempts = new Map<string, { count: number; resetAt: number }>();

function clientAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")
    || "unknown";
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "PIN reset requests must come from this application." }, { status: 403 });
  const address = clientAddress(request);
  const now = Date.now();
  for (const [key, value] of resetAttempts) {
    if (value.resetAt <= now) resetAttempts.delete(key);
  }
  const existing = resetAttempts.get(address);
  if (existing && existing.resetAt > now && existing.count >= MAX_ATTEMPTS) {
    return NextResponse.json({ error: "Too many reset attempts. Request a new recovery email and try later." }, {
      status: 429,
      headers: { "Retry-After": String(Math.ceil((existing.resetAt - now) / 1000)) },
    });
  }
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "PIN reset request is malformed." }, { status: 400 });
    }
    const token = typeof body === "object" && body !== null && "token" in body && typeof body.token === "string" ? body.token : "";
    const pin = typeof body === "object" && body !== null && "pin" in body && typeof body.pin === "string" ? body.pin : "";
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(token) || !/^\d{8,20}$/.test(pin)) {
      resetAttempts.set(address, { count: (existing?.count ?? 0) + 1, resetAt: existing && existing.resetAt > now ? existing.resetAt : now + RATE_WINDOW_MS });
      return NextResponse.json({ error: "This recovery link is invalid or expired." }, { status: 400 });
    }

    const recovery = readInstallationRecovery();
    if (!recovery || recovery.expiresAt <= now || !recoveryTokenMatches(recovery.tokenHash, token)) {
      resetAttempts.set(address, { count: (existing?.count ?? 0) + 1, resetAt: existing && existing.resetAt > now ? existing.resetAt : now + RATE_WINDOW_MS });
      return NextResponse.json({ error: "This recovery link is invalid or expired. Request a new recovery email." }, { status: 400 });
    }

    const users = readInstallationUsers();
    const index = users.findIndex((user) => user.id === recovery.userId && user.role === "admin" && user.active);
    if (index < 0) {
      writeInstallationRecovery(null);
      return NextResponse.json({ error: "The administrator account is no longer active." }, { status: 400 });
    }

    const pinSalt = randomBytes(16).toString("base64url");
    const { hash: pinHash } = hashPin(pin, pinSalt);
    const updatedUsers = [...users];
    updatedUsers[index] = { ...updatedUsers[index], pinSalt, pinHash, updatedAt: new Date().toISOString() };
    writeInstallationUsers(updatedUsers);
    writeInstallationRecovery(null);
    resetAttempts.delete(address);
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Administrator PIN reset failed:", error instanceof Error ? error.message : "Unknown reset error.");
    return NextResponse.json({ error: "Administrator PIN could not be reset." }, { status: 500 });
  }
}
