import { createHash, randomBytes, randomUUID } from "crypto";
import nodemailer from "nodemailer";
import { NextResponse } from "next/server";
import {
  authConfigurationError,
  ensureBootstrapAdmin,
  isSameOriginRequest,
  readInstallationUsers,
  sessionFromRequest,
  writeInstallationRecovery,
} from "@/lib/installation-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RECOVERY_DURATION_MS = 30 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS = 3;
const recoveryRequests = new Map<string, { count: number; resetAt: number }>();
const recoveryRecipients = ["indianart.admin@gmail.com", "indianart.designing@gmail.com"];

function clientAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")
    || "unknown";
}

function mailConfiguration() {
  const host = process.env.INSTALLATION_SMTP_HOST?.trim();
  const port = Number(process.env.INSTALLATION_SMTP_PORT);
  const user = process.env.INSTALLATION_SMTP_USER;
  const pass = process.env.INSTALLATION_SMTP_PASSWORD;
  const from = process.env.INSTALLATION_RECOVERY_FROM?.trim();
  const publicUrl = process.env.INSTALLATION_PUBLIC_URL?.trim();
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !pass || !from || !publicUrl) return null;
  let url: URL;
  try {
    url = new URL(publicUrl);
  } catch {
    return null;
  }
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (!["http:", "https:"].includes(url.protocol) || (!isLocal && url.protocol !== "https:")) return null;
  return { host, port, user, pass, from, publicUrl: url.origin, secure: port === 465 };
}

function rateLimited(address: string, now: number): number {
  for (const [key, value] of recoveryRequests) {
    if (value.resetAt <= now) recoveryRequests.delete(key);
  }
  const existing = recoveryRequests.get(address);
  if (existing && existing.resetAt > now && existing.count >= MAX_REQUESTS) return Math.ceil((existing.resetAt - now) / 1000);
  if (recoveryRequests.size >= 10_000 && !existing) recoveryRequests.clear();
  recoveryRequests.set(address, {
    count: existing && existing.resetAt > now ? existing.count + 1 : 1,
    resetAt: existing && existing.resetAt > now ? existing.resetAt : now + RATE_WINDOW_MS,
  });
  return 0;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown mail delivery error.";
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Recovery requests must come from this application." }, { status: 403 });
  if (sessionFromRequest(request)?.role === "field_technician") {
    return NextResponse.json({ error: "Administrator PIN recovery is not available to field technician accounts." }, { status: 403 });
  }
  const retryAfter = rateLimited(clientAddress(request), Date.now());
  if (retryAfter) {
    return NextResponse.json({ error: "Too many recovery requests. Try again later." }, {
      status: 429,
      headers: { "Retry-After": String(retryAfter) },
    });
  }

  let configurationError: string | null;
  try {
    configurationError = authConfigurationError();
  } catch (error) {
    console.error("Installation PIN recovery configuration check failed:", getErrorMessage(error));
    return NextResponse.json({ error: "PIN recovery is not available because account storage could not be read." }, { status: 500 });
  }
  if (configurationError) return NextResponse.json({ error: `PIN recovery is not available. ${configurationError}` }, { status: 503 });
  const mail = mailConfiguration();
  if (!mail) {
    return NextResponse.json({
      error: "PIN recovery email is not configured. Configure INSTALLATION_SMTP_HOST, INSTALLATION_SMTP_PORT, INSTALLATION_SMTP_USER, INSTALLATION_SMTP_PASSWORD, INSTALLATION_RECOVERY_FROM and INSTALLATION_PUBLIC_URL.",
    }, { status: 503 });
  }

  try {
    ensureBootstrapAdmin();
    const admin = readInstallationUsers().find((user) => user.role === "admin" && user.active);
    if (!admin) return NextResponse.json({ error: "No active administrator is configured; contact the system administrator." }, { status: 503 });

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const recovery = { id: randomUUID(), userId: admin.id, tokenHash, expiresAt: Date.now() + RECOVERY_DURATION_MS };
    writeInstallationRecovery(recovery);
    const resetUrl = new URL("/login", mail.publicUrl);
    resetUrl.hash = `recovery=${token}`;
    const transporter = nodemailer.createTransport({
      host: mail.host,
      port: mail.port,
      secure: mail.secure,
      requireTLS: !mail.secure,
      auth: { user: mail.user, pass: mail.pass },
    });
    try {
      await transporter.sendMail({
        from: mail.from,
        to: recoveryRecipients,
        subject: "Indian Art ERP administrator PIN recovery",
        text: [
          "An administrator PIN recovery was requested for the Indian Art ERP.",
          "",
          `Use this single-use link within 30 minutes to set a new administrator PIN: ${resetUrl.toString()}`,
          "",
          "This email does not contain the current PIN. If you did not request recovery, ignore this email; the link expires automatically.",
        ].join("\n"),
        html: `<p>An administrator PIN recovery was requested for the Indian Art ERP.</p><p><a href="${resetUrl.toString()}">Set a new administrator PIN</a></p><p>This single-use link expires in 30 minutes. This email does not contain the current PIN. If you did not request recovery, ignore this email.</p>`,
      });
    } catch (error) {
      writeInstallationRecovery(null);
      console.error("Installation PIN recovery email could not be delivered:", getErrorMessage(error));
      return NextResponse.json({ error: "PIN recovery email could not be sent. Please try again later." }, { status: 503 });
    } finally {
      transporter.close();
    }

    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Installation PIN recovery request failed:", getErrorMessage(error));
    return NextResponse.json({ error: "PIN recovery could not be completed." }, { status: 500 });
  }
}
