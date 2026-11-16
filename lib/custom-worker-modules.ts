import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";

export type CustomWorkerModule = {
  id: `custom-${string}`;
  label: string;
  href: string;
};

const DATA_DIR = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");
const MODULES_FILE = path.join(DATA_DIR, "custom-worker-modules.json");

export function readCustomWorkerModules(): CustomWorkerModule[] {
  if (!fs.existsSync(MODULES_FILE)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(MODULES_FILE, "utf-8"));
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "object" && item !== null
    && typeof item.id === "string" && item.id.startsWith("custom-")
    && typeof item.label === "string" && typeof item.href === "string")) {
    throw new Error("Custom worker module configuration is invalid.");
  }
  return parsed as CustomWorkerModule[];
}

export function writeCustomWorkerModules(modules: CustomWorkerModule[]): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tempPath = `${MODULES_FILE}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(modules, null, 2), "utf-8");
    fs.renameSync(tempPath, MODULES_FILE);
  } catch (error) {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    throw error;
  }
}

export function normalizeCustomWorkerModuleHref(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 500) return null;
  const href = value.trim();
  if (!href.startsWith("/") || href.startsWith("//") || href.includes("\\") || /[\u0000-\u001f]/.test(href)) return null;
  try {
    const url = new URL(href, "http://internal.invalid");
    if (url.origin !== "http://internal.invalid" || url.pathname === "/api" || url.pathname.startsWith("/api/")) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}
