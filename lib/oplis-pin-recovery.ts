import { createHash, randomUUID, timingSafeEqual } from "crypto";
import fs from "fs";
import path from "path";

export type OplisStoredUser = {
  id: string;
  name: string;
  role: "boss" | "staff";
  pin: string | number;
};

export type OplisPinRecoveryRequest = {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: number;
};

const dataDirectory = path.join(process.cwd(), "data");
const usersFile = path.join(dataDirectory, "oplis-users.json");
const recoveryFile = path.join(dataDirectory, "oplis-pin-recovery.json");

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function writeJsonFile(file: string, value: unknown): void {
  if (!fs.existsSync(dataDirectory)) fs.mkdirSync(dataDirectory, { recursive: true });
  const temporaryFile = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporaryFile, JSON.stringify(value, null, 2), { encoding: "utf-8", flag: "wx" });
    fs.renameSync(temporaryFile, file);
  } catch (error) {
    if (fs.existsSync(temporaryFile)) fs.unlinkSync(temporaryFile);
    throw error;
  }
}

export function readOplisUsers(): OplisStoredUser[] {
  const parsed: unknown = JSON.parse(fs.readFileSync(usersFile, "utf-8"));
  if (!Array.isArray(parsed) || !parsed.every((user) => (
    isObject(user) && typeof user.id === "string" && typeof user.name === "string"
      && (user.role === "boss" || user.role === "staff")
      && (typeof user.pin === "string" || typeof user.pin === "number")
  ))) {
    throw new Error("OPLIS user profiles have an invalid format.");
  }
  return parsed as OplisStoredUser[];
}

export function writeOplisUsers(users: OplisStoredUser[]): void {
  writeJsonFile(usersFile, users);
}

export function readOplisPinRecoveryRequests(): OplisPinRecoveryRequest[] {
  if (!fs.existsSync(recoveryFile)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(recoveryFile, "utf-8"));
  if (!Array.isArray(parsed) || !parsed.every((request) => (
    isObject(request) && typeof request.id === "string" && typeof request.userId === "string"
      && typeof request.tokenHash === "string" && typeof request.expiresAt === "number"
  ))) {
    throw new Error("OPLIS PIN recovery storage has an invalid format.");
  }
  return parsed as OplisPinRecoveryRequest[];
}

export function writeOplisPinRecoveryRequests(requests: OplisPinRecoveryRequest[]): void {
  writeJsonFile(recoveryFile, requests);
}

export function matchesOplisRecoveryToken(storedHash: string, token: string): boolean {
  const expected = Buffer.from(storedHash, "hex");
  const actual = createHash("sha256").update(token).digest();
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
