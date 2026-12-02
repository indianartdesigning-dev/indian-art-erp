import { createHash, randomBytes, randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/installation-auth";
import {
  createInstallationRecoveryTransporter,
  installationRecoveryMailSettings,
} from "@/lib/installation-recovery-email";
import {
  readOplisPinRecoveryRequests,
  readOplisUsers,
  writeOplisPinRecoveryRequests,
} from "@/lib/oplis-pin-recovery";

const RECOVERY_DURATION_MS = 30 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS = 3;
const recoveryRequests = new Map<string, { count: number; resetAt: number }>();

function clientAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")
    || "unknown";
}

function rateLimited(address: string, now: number): number {
  for (const [key, value] of recoveryRequests) {
    if (value.resetAt <= now) recoveryRequests.delete(key);
  }
  const existing = recoveryRequests.get(address);
  if (existing && existing.resetAt > now && existing.count >= MAX_REQUESTS) {
    return Math.ceil((existing.resetAt - now) / 1000);
  }
  if (recoveryRequests.size >= 10_000 && !existing) recoveryRequests.clear();
  recoveryRequests.set(address, {
    count: existing && existing.resetAt > now ? existing.count + 1 : 1,
    resetAt: existing && existing.resetAt > now ? existing.resetAt : now + RATE_WINDOW_MS,
  });
  return 0;
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "PIN recovery requests must come from this application." }, { status: 403 });
  }
  const retryAfter = rateLimited(clientAddress(request), Date.now());
  if (retryAfter) {
    return NextResponse.json({ error: "Too many recovery requests. Try again later." }, {
      status: 429,
      headers: { "Retry-After": String(retryAfter) },
    });
  }

  const mail = installationRecoveryMailSettings();
  if (!mail) {
    return NextResponse.json({
      error: "PIN recovery email is not configured. Configure the INSTALLATION_SMTP_* settings, INSTALLATION_RECOVERY_FROM, INSTALLATION_RECOVERY_TO and INSTALLATION_PUBLIC_URL.",
    }, { status: 503 });
  }

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Choose an OPLIS profile to recover." }, { status: 400 });
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)
      || !("profileId" in body) || typeof body.profileId !== "string"
      || !body.profileId || body.profileId.length > 100) {
      return NextResponse.json({ error: "Choose an OPLIS profile to recover." }, { status: 400 });
    }

    const user = readOplisUsers().find((profile) => profile.id === body.profileId);
    if (user) {
      const token = randomBytes(32).toString("base64url");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const now = Date.now();
      const pendingRequests = readOplisPinRecoveryRequests().filter((item) => (
        item.userId !== user.id && item.expiresAt > now
      ));
      pendingRequests.push({
        id: randomUUID(),
        userId: user.id,
        tokenHash,
        expiresAt: now + RECOVERY_DURATION_MS,
      });
      writeOplisPinRecoveryRequests(pendingRequests);

      const resetUrl = new URL("/oplis", mail.publicUrl);
      resetUrl.hash = `oplisReset=${token}&profile=${encodeURIComponent(user.id)}`;
      const transporter = createInstallationRecoveryTransporter(mail);
      try {
        await transporter.sendMail({
          from: mail.from,
          to: mail.to,
          subject: "OPLIS PIN reset link",
          text: [
            `A PIN reset was requested for the OPLIS ${user.role === "boss" ? "Boss/Admin" : "Staff"} profile "${user.name}".`,
            "",
            `Use this single-use link within 30 minutes to set a new 4-digit PIN: ${resetUrl.toString()}`,
            "",
            "This email does not contain the current PIN. If you did not request the reset, ignore this email.",
          ].join("\n"),
        });
      } catch (error) {
        writeOplisPinRecoveryRequests(
          readOplisPinRecoveryRequests().filter((item) => item.tokenHash !== tokenHash),
        );
        console.error("OPLIS PIN recovery email could not be sent:", error instanceof Error ? error.message : "Unknown mail delivery error.");
        return NextResponse.json({ error: "OPLIS reset email could not be sent. Please try again later." }, { status: 503 });
      } finally {
        transporter.close();
      }
    }

    return NextResponse.json({
      success: true,
      recoveryEmail: mail.to,
      message: `If this profile can be recovered, a single-use reset link has been sent to ${mail.to}.`,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("OPLIS PIN recovery request failed:", error instanceof Error ? error.message : "Unknown recovery error.");
    return NextResponse.json({ error: "OPLIS PIN recovery could not be completed." }, { status: 500 });
  }
}
