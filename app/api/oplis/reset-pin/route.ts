import { NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/installation-auth";
import {
  matchesOplisRecoveryToken,
  readOplisPinRecoveryRequests,
  readOplisUsers,
  writeOplisPinRecoveryRequests,
  writeOplisUsers,
} from "@/lib/oplis-pin-recovery";

const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const resetAttempts = new Map<string, { count: number; resetAt: number }>();

function clientAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")
    || "unknown";
}

function recordResetAttempt(address: string, now: number): number {
  for (const [key, value] of resetAttempts) {
    if (value.resetAt <= now) resetAttempts.delete(key);
  }
  const existing = resetAttempts.get(address);
  if (existing && existing.resetAt > now && existing.count >= MAX_ATTEMPTS) {
    return Math.ceil((existing.resetAt - now) / 1000);
  }
  resetAttempts.set(address, {
    count: existing && existing.resetAt > now ? existing.count + 1 : 1,
    resetAt: existing && existing.resetAt > now ? existing.resetAt : now + RATE_WINDOW_MS,
  });
  return 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "PIN reset requests must come from this application." }, { status: 403 });
  }
  const address = clientAddress(request);
  const now = Date.now();
  const retryAfter = recordResetAttempt(address, now);
  if (retryAfter) {
    return NextResponse.json({ error: "Too many reset attempts. Request a new email and try later." }, {
      status: 429,
      headers: { "Retry-After": String(retryAfter) },
    });
  }

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "The reset request is malformed." }, { status: 400 });
    }
    if (!isObject(body) || Object.keys(body).some((key) => !["profileId", "token", "pin"].includes(key))
      || typeof body.profileId !== "string" || !body.profileId
      || typeof body.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.token)
      || typeof body.pin !== "string" || !/^\d{4}$/.test(body.pin)) {
      return NextResponse.json({ error: "Enter a valid 4-digit PIN and use the reset link from your email." }, { status: 400 });
    }
    const profileId = body.profileId;
    const token = body.token;
    const pin = body.pin;

    const recoveryRequests = readOplisPinRecoveryRequests();
    const recovery = recoveryRequests.find((item) => (
      item.userId === profileId && item.expiresAt > now
        && matchesOplisRecoveryToken(item.tokenHash, token)
    ));
    if (!recovery) {
      return NextResponse.json({ error: "This OPLIS reset link is invalid or expired. Request a new one." }, { status: 400 });
    }

    const users = readOplisUsers();
    const userIndex = users.findIndex((user) => user.id === profileId);
    if (userIndex < 0) {
      writeOplisPinRecoveryRequests(recoveryRequests.filter((item) => item.id !== recovery.id));
      return NextResponse.json({ error: "This OPLIS profile is no longer available." }, { status: 400 });
    }

    const updatedUsers = [...users];
    updatedUsers[userIndex] = { ...updatedUsers[userIndex], pin };
    writeOplisUsers(updatedUsers);
    writeOplisPinRecoveryRequests(recoveryRequests.filter((item) => item.userId !== recovery.userId));
    resetAttempts.delete(address);
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("OPLIS PIN reset failed:", error instanceof Error ? error.message : "Unknown reset error.");
    return NextResponse.json({ error: "OPLIS PIN could not be reset." }, { status: 500 });
  }
}
