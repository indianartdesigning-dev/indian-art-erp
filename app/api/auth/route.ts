import { createHash, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import {
  authConfigurationError,
  createSuperOwnerSessionToken,
  createSessionToken,
  ensureBootstrapAdmin,
  hasFullPermission,
  INSTALLATION_SESSION_COOKIE,
  isSameOriginRequest,
  readInstallationUsers,
  sessionTokenFromHeader,
  verifyPassword,
  verifyPin,
  verifySessionToken,
} from "@/lib/installation-auth";
import {
  createInstallationRecoveryTransporter,
  installationOtpMailSettings,
} from "@/lib/installation-recovery-email";

const SESSION_MAX_AGE = 8 * 60 * 60;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const failedAttempts = new Map<string, { count: number; resetAt: number }>();
const dummySalt = randomBytes(16).toString("base64url");
const dummyHash = scryptSync(randomBytes(32).toString("hex"), dummySalt, 64).toString("base64url");
const OTP_DURATION_MS = 5 * 60 * 1000;
const adminOtpChallenges = new Map<string, {
  otpHash: string;
  expiresAt: number;
  kind: "super-owner" | "admin";
  userId?: string;
}>();

function purgeExpiredAdminOtpChallenges(now: number): void {
  for (const [challenge, value] of adminOtpChallenges) {
    if (value.expiresAt <= now) adminOtpChallenges.delete(challenge);
  }
}

async function sendAdminOtp(request: Request, kind: "super-owner" | "admin", userId?: string) {
  const mail = installationOtpMailSettings();
  if (!mail) return NextResponse.json({
    error: "Admin OTP email is not configured. Configure INSTALLATION_SMTP_HOST, INSTALLATION_SMTP_PORT, INSTALLATION_SMTP_USER, INSTALLATION_SMTP_PASSWORD and INSTALLATION_RECOVERY_FROM.",
  }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  const challenge = randomBytes(24).toString("base64url");
  adminOtpChallenges.set(challenge, {
    otpHash: createHash("sha256").update(otp).digest("hex"),
    expiresAt: Date.now() + OTP_DURATION_MS,
    kind,
    userId,
  });
  const transporter = createInstallationRecoveryTransporter({
    ...mail,
    to: "indianarterp@gmail.com",
    publicUrl: new URL(request.url).origin,
  });
  try {
    await transporter.sendMail({
      from: mail.from,
      to: ["indianarterp@gmail.com", "indianart.admin@gmail.com"],
      subject: "Indian Art ERP administrator login OTP",
      text: `Your Indian Art ERP administrator login OTP is ${otp}. It expires in 5 minutes. Do not share this code.`,
      html: `<p>Your Indian Art ERP administrator login OTP is <strong>${otp}</strong>.</p><p>This code expires in 5 minutes. Do not share it.</p>`,
    });
  } catch (error) {
    adminOtpChallenges.delete(challenge);
    console.error("Admin OTP email could not be delivered:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Admin OTP email could not be sent. Check mail configuration and try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  } finally {
    transporter.close();
  }
  return NextResponse.json({
    otpRequired: true,
    challenge,
    expiresInSeconds: OTP_DURATION_MS / 1000,
  }, { headers: { "Cache-Control": "no-store" } });
}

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
    ...(user.fullAccess ? { fullAccess: true } : {}),
    ...(user.superOwner ? { superOwner: true } : {}),
  } : null }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Login requests must come from this application." }, { status: 403 });
  const configurationError = authConfigurationError();
  if (configurationError && (!process.env.MASTER_OWNER_PASSWORD
    || configurationError.includes("INSTALLATION_SESSION_SECRET"))) {
    return NextResponse.json({ error: `PIN sign-in is not configured. ${configurationError}` }, { status: 503 });
  }

  const address = clientAddress(request);
  const now = Date.now();
  const attempts = failedAttempts.get(address);
  if (attempts && attempts.resetAt > now && attempts.count >= MAX_ATTEMPTS) {
    return NextResponse.json({ error: "Too many incorrect sign-in attempts. Try again in 15 minutes." }, {
      status: 429,
      headers: { "Retry-After": String(Math.ceil((attempts.resetAt - now) / 1000)) },
    });
  }

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Enter valid sign-in details." }, { status: 400 });
    }
    if (typeof body === "object" && body !== null && "action" in body
      && body.action === "verifyAdminOtp" && "challenge" in body && "otp" in body) {
      const challenge = typeof body.challenge === "string" ? body.challenge : "";
      const otp = typeof body.otp === "string" ? body.otp.replace(/\D/g, "").slice(0, 6) : "";
      purgeExpiredAdminOtpChallenges(Date.now());
      const pending = adminOtpChallenges.get(challenge);
      if (!pending || !/^\d{6}$/.test(otp)
        || createHash("sha256").update(otp).digest("hex") !== pending.otpHash) {
        return NextResponse.json({ error: "OTP is invalid or has expired." }, { status: 401, headers: { "Cache-Control": "no-store" } });
      }
      if (pending.expiresAt <= Date.now()) {
        adminOtpChallenges.delete(challenge);
        return NextResponse.json({ error: "OTP has expired. Sign in again to receive a new OTP." }, { status: 401, headers: { "Cache-Control": "no-store" } });
      }
      adminOtpChallenges.delete(challenge);
      if (pending.kind === "super-owner") {
        const response = NextResponse.json({
          user: { id: "super-owner", name: "Super Owner", role: "admin", superOwner: true },
        }, { headers: { "Cache-Control": "no-store" } });
        response.cookies.set(INSTALLATION_SESSION_COOKIE, createSuperOwnerSessionToken(), {
          httpOnly: true, secure: secureCookie(request), sameSite: "strict", path: "/", maxAge: SESSION_MAX_AGE,
        });
        return response;
      }
      const admin = readInstallationUsers().find((user) => user.id === pending.userId && user.role === "admin" && user.active);
      if (!admin) return NextResponse.json({ error: "Administrator account is no longer active." }, { status: 401, headers: { "Cache-Control": "no-store" } });
      const response = NextResponse.json({
        user: {
          id: admin.id,
          name: admin.name,
          role: admin.role,
          ...(admin.phone ? { phone: admin.phone } : {}),
          ...(admin.assignedBranchIds ? { assignedBranchIds: admin.assignedBranchIds } : {}),
        },
      }, { headers: { "Cache-Control": "no-store" } });
      response.cookies.set(INSTALLATION_SESSION_COOKIE, createSessionToken(admin), {
        httpOnly: true, secure: secureCookie(request), sameSite: "strict", path: "/", maxAge: SESSION_MAX_AGE,
      });
      return response;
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
        fullAccess: hasFullPermission(matchingWorker),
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

    const enteredCredential = typeof body === "object" && body !== null && "pin" in body && typeof body.pin === "string" ? body.pin : "";
    const credentialLengthValid = enteredCredential.length <= 256;
    const credential = credentialLengthValid ? enteredCredential : "";
    const configuredPassword = process.env.MASTER_OWNER_PASSWORD ?? "";
    const credentialDigest = createHash("sha256").update(credential, "utf8").digest();
    const configuredDigest = createHash("sha256").update(configuredPassword, "utf8").digest();
    const masterPasswordMatches = timingSafeEqual(credentialDigest, configuredDigest);

    if (configuredPassword && credential && credentialLengthValid && masterPasswordMatches) {
      failedAttempts.delete(address);
      return sendAdminOtp(request, "super-owner");
    }

    if (!/^\d{8,20}$/.test(credential)) {
      recordFailedAttempt(address, attempts, now);
      return NextResponse.json({ error: "PIN was not recognized or is inactive." }, { status: 401 });
    }

    const users = ensureBootstrapAdmin();
    const matchingUser = users.find((user) => verifyPin(credential, user.pinSalt, user.pinHash));
    if (!matchingUser || !matchingUser.active) {
      verifyPin(credential, dummySalt, dummyHash);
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
