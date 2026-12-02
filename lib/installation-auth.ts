import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "crypto";
import fs from "fs";
import path from "path";
import type { InstallationRole, InstallationSession, InstallationUser } from "@/lib/types/installation-user";
import { ERP_MODULES } from "@/lib/worker-modules";

export const INSTALLATION_SESSION_COOKIE = "installation_session";
const SESSION_DURATION_SECONDS = 8 * 60 * 60;
const fullPermissionModules = ERP_MODULES.filter((module) => module.id !== "accounts-finance");
const USERS_DIR = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");
const USERS_FILE = path.join(USERS_DIR, "installation-users.json");
const RECOVERY_FILE = path.join(USERS_DIR, "installation-recovery.json");

export function hasFullPermission(user: Pick<InstallationUser, "role" | "permissions" | "fullAccess">): boolean {
  return user.role === "worker" && (user.fullAccess === true
    || fullPermissionModules.every((module) => user.permissions?.includes(module.id)));
}

export function isSameOriginRequest(request: Request): boolean {
  const source = request.headers.get("origin") || request.headers.get("referer");
  if (!source) return false;
  try {
    const requestUrl = new URL(request.url);
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const host = request.headers.get("host") || forwardedHost || requestUrl.host;
    const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const protocol = forwardedProtocol === "http" || forwardedProtocol === "https"
      ? forwardedProtocol
      : requestUrl.protocol.slice(0, -1);
    return new URL(source).origin === new URL(`${protocol}://${host}`).origin;
  } catch {
    return false;
  }
}

function ensureUsersFile(): void {
  if (!fs.existsSync(USERS_DIR)) fs.mkdirSync(USERS_DIR, { recursive: true });
  if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, "[]", "utf-8");
}

export function readInstallationUsers(): InstallationUser[] {
  ensureUsersFile();
  const parsed: unknown = JSON.parse(fs.readFileSync(USERS_FILE, "utf-8"));
  if (!Array.isArray(parsed)) throw new Error("Installation user store must contain a JSON array.");
  return parsed as InstallationUser[];
}

export function writeInstallationUsers(users: InstallationUser[]): void {
  ensureUsersFile();
  const tempPath = `${USERS_FILE}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(users, null, 2), "utf-8");
    fs.renameSync(tempPath, USERS_FILE);
  } catch (error) {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    throw error;
  }
}

function sessionSecret(): string | null {
  const secret = process.env.INSTALLATION_SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

export function authConfigurationError(): string | null {
  if (!sessionSecret()) return "Set INSTALLATION_SESSION_SECRET to a random secret of at least 32 characters.";
  if (!readInstallationUsers().some((user) => user.role === "admin")) {
    const adminPin = process.env.INSTALLATION_ADMIN_PIN ?? "";
    if (!/^\d{8,20}$/.test(adminPin)) return "Set INSTALLATION_ADMIN_PIN to an 8–20 digit numeric PIN for the first administrator account.";
  }
  return null;
}

export function ensureBootstrapAdmin(): InstallationUser[] {
  const users = readInstallationUsers();
  if (users.some((user) => user.role === "admin")) return users;
  const pin = process.env.INSTALLATION_ADMIN_PIN ?? "";
  if (!/^\d{8,20}$/.test(pin)) return users;
  const now = new Date().toISOString();
  const salt = randomBytes(16).toString("base64url");
  const hash = scryptSync(pin, salt, 64).toString("base64url");
  users.push({
    id: randomUUID(),
    name: (process.env.INSTALLATION_ADMIN_NAME || "Administrator").trim().slice(0, 80),
    role: "admin",
    pinSalt: salt,
    pinHash: hash,
    active: true,
    createdAt: now,
    updatedAt: now,
  });
  writeInstallationUsers(users);
  return users;
}

export function hashPin(pin: string, salt = randomBytes(16).toString("base64url")): { salt: string; hash: string } {
  return { salt, hash: scryptSync(pin, salt, 64).toString("base64url") };
}

export function verifyPin(pin: string, salt: string, expectedHash: string): boolean {
  try {
    const expected = Buffer.from(expectedHash, "base64url");
    const actual = scryptSync(pin, salt, expected.length);
    return expected.length === 64 && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = randomBytes(16).toString("base64url");
  return { salt, hash: scryptSync(password, salt, 64).toString("base64url") };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  try {
    const expected = Buffer.from(expectedHash, "base64url");
    const actual = scryptSync(password, salt, 64);
    return expected.length === 64 && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function signature(payload: string): string | null {
  const secret = sessionSecret();
  return secret ? createHmac("sha256", secret).update(payload).digest("base64url") : null;
}

function superOwnerSessionVersion(): string | null {
  const password = process.env.MASTER_OWNER_PASSWORD;
  const secret = sessionSecret();
  return password && secret
    ? createHmac("sha256", secret).update(`master-owner:${password}`).digest("base64url")
    : null;
}

export function createSessionToken(user: InstallationUser): string {
  const fullAccess = hasFullPermission(user);
  const session: InstallationSession = {
    userId: user.id,
    name: user.name,
    role: fullAccess ? "admin" : user.role,
    userUpdatedAt: user.updatedAt,
    expiresAt: Math.floor(Date.now() / 1000) + SESSION_DURATION_SECONDS,
    ...(user.phone ? { phone: user.phone } : {}),
    ...(user.assignedBranchIds ? { assignedBranchIds: [...user.assignedBranchIds] } : {}),
    ...(user.username ? { username: user.username } : {}),
    ...(user.permissions ? { permissions: [...user.permissions] } : {}),
    ...(user.workerScopes ? { workerScopes: structuredClone(user.workerScopes) } : {}),
    ...(fullAccess ? { fullAccess: true } : {}),
  };
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  const mac = signature(payload);
  if (!mac) throw new Error("Installation authentication is not configured.");
  return `${payload}.${mac}`;
}

export function createSuperOwnerSessionToken(): string {
  const version = superOwnerSessionVersion();
  if (!version) throw new Error("Master Owner authentication is not configured.");
  const session: InstallationSession = {
    userId: "super-owner",
    name: "Super Owner",
    role: "admin",
    userUpdatedAt: version,
    expiresAt: Math.floor(Date.now() / 1000) + SESSION_DURATION_SECONDS,
    superOwner: true,
    superOwnerVersion: version,
  };
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  const mac = signature(payload);
  if (!mac) throw new Error("Installation authentication is not configured.");
  return `${payload}.${mac}`;
}

export function verifySessionToken(token: string | undefined): InstallationSession | null {
  if (!token) return null;
  const [payload, suppliedSignature, extra] = token.split(".");
  if (!payload || !suppliedSignature || extra) return null;
  const expectedSignature = signature(payload);
  if (!expectedSignature) return null;
  const expectedBuffer = Buffer.from(expectedSignature);
  const suppliedBuffer = Buffer.from(suppliedSignature);
  if (expectedBuffer.length !== suppliedBuffer.length || !timingSafeEqual(expectedBuffer, suppliedBuffer)) return null;
  try {
    const session: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
    if (typeof session !== "object" || session === null) return null;
    const candidate = session as InstallationSession;
    if (typeof candidate.userId !== "string" || typeof candidate.name !== "string"
      || !["admin", "field_technician", "gsb_worker", "worker"].includes(candidate.role)
      || typeof candidate.userUpdatedAt !== "string"
      || !Number.isInteger(candidate.expiresAt) || candidate.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    if (candidate.superOwner === true) {
      const currentVersion = superOwnerSessionVersion();
      const suppliedVersion = typeof candidate.superOwnerVersion === "string"
        ? Buffer.from(candidate.superOwnerVersion)
        : Buffer.alloc(0);
      const expectedVersion = Buffer.from(currentVersion ?? "");
      if (candidate.userId !== "super-owner" || candidate.name !== "Super Owner"
        || candidate.role !== "admin" || !currentVersion || candidate.userUpdatedAt !== currentVersion
        || suppliedVersion.length !== expectedVersion.length
        || !timingSafeEqual(suppliedVersion, expectedVersion)) return null;
      return candidate;
    }
    if (candidate.superOwnerVersion !== undefined) return null;
    const user = readInstallationUsers().find((item) => item.id === candidate.userId && item.active);
    const fullAccess = user ? hasFullPermission(user) : false;
    const expectedRole = fullAccess ? "admin" : user?.role;
    if (!user || expectedRole !== candidate.role || user.name !== candidate.name || user.updatedAt !== candidate.userUpdatedAt
      || (candidate.fullAccess !== undefined && candidate.fullAccess !== fullAccess)) return null;
    if (candidate.role === "gsb_worker" && (user.phone !== candidate.phone
      || !Array.isArray(user.assignedBranchIds)
      || user.assignedBranchIds.join("|") !== candidate.assignedBranchIds?.join("|"))) return null;
    if (user.role === "worker" && (user.username !== candidate.username
      || JSON.stringify(user.permissions ?? []) !== JSON.stringify(candidate.permissions ?? [])
      || JSON.stringify(user.workerScopes ?? {}) !== JSON.stringify(candidate.workerScopes ?? {}))) return null;
    return candidate;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    console.error("Installation session validation failed:", error);
    return null;
  }
}

export interface InstallationRecoveryRequest {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: number;
}

export function readInstallationRecovery(): InstallationRecoveryRequest | null {
  ensureUsersFile();
  if (!fs.existsSync(RECOVERY_FILE)) return null;
  const parsed: unknown = JSON.parse(fs.readFileSync(RECOVERY_FILE, "utf-8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const value = parsed as Partial<InstallationRecoveryRequest>;
  if (typeof value.id !== "string" || typeof value.userId !== "string"
    || typeof value.tokenHash !== "string" || typeof value.expiresAt !== "number") return null;
  return value as InstallationRecoveryRequest;
}

export function writeInstallationRecovery(recovery: InstallationRecoveryRequest | null): void {
  ensureUsersFile();
  const tempPath = `${RECOVERY_FILE}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tempPath, recovery ? JSON.stringify(recovery, null, 2) : "null", "utf-8");
    fs.renameSync(tempPath, RECOVERY_FILE);
  } catch (error) {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    throw error;
  }
}

export function recoveryTokenMatches(storedHash: string, token: string): boolean {
  const expected = Buffer.from(storedHash, "hex");
  const actual = createHash("sha256").update(token).digest();
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function sessionTokenFromHeader(header: string | null): string | undefined {
  if (!header) return undefined;
  const cookie = header.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${INSTALLATION_SESSION_COOKIE}=`));
  if (!cookie) return undefined;
  try {
    return decodeURIComponent(cookie.slice(INSTALLATION_SESSION_COOKIE.length + 1));
  } catch {
    return undefined;
  }
}

export function sessionFromRequest(request: Request): InstallationSession | null {
  return verifySessionToken(sessionTokenFromHeader(request.headers.get("cookie")));
}

export function safeUser(user: InstallationUser) {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    ...(user.phone ? { phone: user.phone } : {}),
    ...(user.assignedBranchIds ? { assignedBranchIds: [...user.assignedBranchIds] } : {}),
    ...(user.username ? { username: user.username } : {}),
    ...(user.permissions ? { permissions: [...user.permissions] } : {}),
    ...(user.workerScopes ? { workerScopes: structuredClone(user.workerScopes) } : {}),
    ...(hasFullPermission(user) ? { fullAccess: true } : {}),
    ...(user.archivedAt ? { archivedAt: user.archivedAt } : {}),
    active: user.active,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  } satisfies Pick<InstallationUser, "id" | "name" | "role" | "active" | "createdAt" | "updatedAt" | "phone" | "assignedBranchIds">;
}

export function isInstallationRole(value: unknown): value is InstallationRole {
  return value === "admin" || value === "field_technician" || value === "gsb_worker";
}
