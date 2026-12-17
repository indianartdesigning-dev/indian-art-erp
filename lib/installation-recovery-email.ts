import nodemailer from "nodemailer";

export type InstallationRecoveryMailSettings = {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  to: string;
  publicUrl: string;
  secure: boolean;
};

export function installationRecoveryMailSettings(): InstallationRecoveryMailSettings | null {
  const host = process.env.INSTALLATION_SMTP_HOST?.trim();
  const port = Number(process.env.INSTALLATION_SMTP_PORT);
  const user = process.env.INSTALLATION_SMTP_USER?.trim();
  const pass = process.env.INSTALLATION_SMTP_PASSWORD;
  const from = process.env.INSTALLATION_RECOVERY_FROM?.trim();
  const to = process.env.INSTALLATION_RECOVERY_TO?.trim();
  const configuredUrl = process.env.INSTALLATION_PUBLIC_URL?.trim();
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535
    || !user || !pass || !from || !to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)
    || !configuredUrl) return null;

  let url: URL;
  try {
    url = new URL(configuredUrl);
  } catch {
    return null;
  }
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (!["http:", "https:"].includes(url.protocol) || (!isLocal && url.protocol !== "https:")) return null;

  return {
    host,
    port,
    user,
    pass,
    from,
    to,
    publicUrl: url.origin,
    secure: port === 465,
  };
}

export function createInstallationRecoveryTransporter(settings: InstallationRecoveryMailSettings) {
  return nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    requireTLS: !settings.secure,
    auth: { user: settings.user, pass: settings.pass },
  });
}

export function installationOtpMailSettings(): {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  secure: boolean;
} | null {
  const host = process.env.INSTALLATION_SMTP_HOST?.trim();
  const port = Number(process.env.INSTALLATION_SMTP_PORT);
  const user = process.env.INSTALLATION_SMTP_USER?.trim();
  const pass = process.env.INSTALLATION_SMTP_PASSWORD;
  const from = process.env.INSTALLATION_RECOVERY_FROM?.trim() || user;
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !pass || !from) return null;
  return { host, port, user, pass, from, secure: port === 465 };
}
