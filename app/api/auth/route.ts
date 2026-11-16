import { randomBytes, scryptSync } from "crypto";
import { NextResponse } from "next/server";
import {
  authConfigurationError,
  createSessionToken,
  ensureBootstrapAdmin,
  INSTALLATION_SESSION_COOKIE,
  isSameOriginRequest,
  readInstallationUsers,
  sessionTokenFromHeader,
  verifyPassword,
  verifyPin,
  verifySessionToken,
} from "@/lib/installation-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SESSION_MAX_AGE = 8 * 60 * 60;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const failedAttempts = new Map<string, { count: number; resetAt: number }>();
const dummySalt = randomBytes(16).toString("base64url");
const dummyHash = scryptSync(randomBytes(32).toString("hex"), dummySalt, 64).toString("base64url");

function recordFailedAttempt(address: string, existing: { count: number; resetAt: number } | undefined, now: number): void {
  for (const [key, value] of failedAttempts) {
    if (value.resetAt <= now) failedAttempts.delete(key);
  }
  if (failedAttempts.size >= 10_000 && !failedAttempts.has(address)) failedAttempts.clear();
  const current = existing && existing.resetAt > now ? existing : undefined;
  failedAttempts.set(address, {
    count: (current?.count ?? 0) + 1,
    resetAt: current?.resetAt ?? now + RATE_WINDOW_MS,
  });
}

function clientAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")
    || "unknown";
}

function secureCookie(request: Request): boolean {
  return new URL(request.url).protocol === "https:";
}

export async function GET(request: Request): Promise<Response> {
  const user = verifySessionToken(sessionTokenFromHeader(request.headers.get("cookie")));
  return NextResponse.json({ user: user ? {
    id: user.userId,
    name: user.name,
    role: user.role,
    ...(user.phone ? { phone: user.phone } : {}),
    ...(user.assignedBranchIds ? { assignedBranchIds: user.assignedBranchIds } : {}),
    ...(user.username ? { username: user.username } : {}),
    ...(user.permissions ? { permissions: user.permissions } : {}),
    ...(user.workerScopes ? { workerScopes: user.workerScopes } : {}),
  } : null }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Login requests must come from this application." }, { status: 403 });
  const configurationError = authConfigurationError();
  if (configurationError) return NextResponse.json({ error: `PIN sign-in is not configured. ${configurationError}` }, { status: 503 });

  const address = clientAddress(request);
  const now = Date.now();
  const attempts = failedAttempts.get(address);
  if (attempts && attempts.resetAt > now && attempts.count >= MAX_ATTEMPTS) {
    return NextResponse.json({ error: "Too many incorrect PIN attempts. Try again in 15 minutes." }, {
      status: 429,
      headers: { "Retry-After": String(Math.ceil((attempts.resetAt - now) / 1000)) },
    });
  }

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Enter a valid PIN." }, { status: 400 });
    }
    if (typeof body === "object" && body !== null && "username" in body && "password" in body) {
      const username = typeof body.username === "string" ? body.username.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const users = readInstallationUsers();
      const matchingWorker = users.find((user) => user.role === "worker"
        && user.username?.toLocaleLowerCase() === username.toLocaleLowerCase());
      const passwordMatches = matchingWorker?.passwordSalt && matchingWorker.passwordHash
        ? verifyPassword(password, matchingWorker.passwordSalt, matchingWorker.passwordHash)
        : verifyPassword(password, dummySalt, dummyHash);
      if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username) || password.length < 1 || !matchingWorker
        || !matchingWorker.active || matchingWorker.archivedAt || !passwordMatches) {
        recordFailedAttempt(address, attempts, now);
        return NextResponse.json({ error: "Username or password was not recognized or is inactive." }, { status: 401 });
      }

      failedAttempts.delete(address);
      const response = NextResponse.json({ user: {
        id: matchingWorker.id,
        name: matchingWorker.name,
        role: matchingWorker.role,
        username: matchingWorker.username,
        permissions: matchingWorker.permissions ?? [],
        workerScopes: matchingWorker.workerScopes ?? {},
      } });
      response.cookies.set(INSTALLATION_SESSION_COOKIE, createSessionToken(matchingWorker), {
        httpOnly: true,
        secure: secureCookie(request),
        sameSite: "strict",
        path: "/",
        maxAge: SESSION_MAX_AGE,
      });
      return response;
    }

    const pin = typeof body === "object" && body !== null && "pin" in body && typeof body.pin === "string" ? body.pin : "";
    if (!/^\d{8,20}$/.test(pin)) {
      recordFailedAttempt(address, attempts, now);
      return NextResponse.json({ error: "PIN was not recognized or is inactive." }, { status: 401 });
    }

    const users = ensureBootstrapAdmin();
    const matchingUser = users.find((user) => verifyPin(pin, user.pinSalt, user.pinHash));
    if (!matchingUser || !matchingUser.active) {
      verifyPin(pin, dummySalt, dummyHash);
      recordFailedAttempt(address, attempts, now);
      return NextResponse.json({ error: "PIN was not recognized or is inactive." }, { status: 401 });
    }

    failedAttempts.delete(address);
    const response = NextResponse.json({ user: {
      id: matchingUser.id,
      name: matchingUser.name,
      role: matchingUser.role,
      ...(matchingUser.phone ? { phone: matchingUser.phone } : {}),
      ...(matchingUser.assignedBranchIds ? { assignedBranchIds: matchingUser.assignedBranchIds } : {}),
    } });
    response.cookies.set(INSTALLATION_SESSION_COOKIE, createSessionToken(matchingUser), {
      httpOnly: true,
      secure: secureCookie(request),
      sameSite: "strict",
      path: "/",
      maxAge: SESSION_MAX_AGE,
    });
    return response;
  } catch (error) {
    console.error("Installation PIN sign-in error:", error);
    return NextResponse.json({ error: "PIN sign-in could not be completed." }, { status: 500 });
  }
}

export async function DELETE(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Sign-out requests must come from this application." }, { status: 403 });
  const response = NextResponse.json({ success: true });
  response.cookies.set(INSTALLATION_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: secureCookie(request),
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}
