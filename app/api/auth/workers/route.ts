import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import {
  hashPassword,
  isSameOriginRequest,
  readInstallationUsers,
  safeUser,
  sessionFromRequest,
  writeInstallationUsers,
} from "@/lib/installation-auth";
import { isWorkerModuleId } from "@/lib/worker-access";
import type { InstallationUser } from "@/lib/types/installation-user";
import type { WorkerModuleId, WorkerScopes } from "@/lib/types/worker-access";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function adminRequired(request: Request): Response | null {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in with an active account to manage workers." }, { status: 401 });
  if (session.role !== "admin") return NextResponse.json({ error: "Administrator access is required to manage worker accounts." }, { status: 403 });
  return null;
}

function parsePermissions(value: unknown): WorkerModuleId[] | null {
  if (!Array.isArray(value) || value.length > 50 || !value.every((item) => typeof item === "string" && isWorkerModuleId(item))) return null;
  return [...new Set(value)];
}

function parseScopes(value: unknown, permissions: string[]): WorkerScopes | null {
  if (!isObject(value)) return null;
  const scopes: WorkerScopes = {};
  for (const [moduleId, rawScope] of Object.entries(value)) {
    if (!isWorkerModuleId(moduleId) || !permissions.includes(moduleId) || !isObject(rawScope)
      || (rawScope.mode !== "own" && rawScope.mode !== "assigned")
      || !Array.isArray(rawScope.branchKeys) || rawScope.branchKeys.length > 2000
      || !rawScope.branchKeys.every((key) => typeof key === "string" && key.length > 0 && key.length <= 500)) return null;
    scopes[moduleId] = { mode: rawScope.mode, branchKeys: [...new Set(rawScope.branchKeys)] };
  }
  return scopes;
}

function validName(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 80;
}

function validUsername(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9._-]{3,40}$/.test(value.trim());
}

function validPhone(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 40;
}

function validPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= 12 && value.length <= 128;
}

function usernameTaken(username: string, exceptId?: string): boolean {
  const normalized = username.trim().toLocaleLowerCase();
  return readInstallationUsers().some((user) => user.id !== exceptId
    && user.role === "worker"
    && user.username?.toLocaleLowerCase() === normalized);
}

export async function GET(request: Request): Promise<Response> {
  const accessError = adminRequired(request);
  if (accessError) return accessError;
  try {
    const users = readInstallationUsers().filter((user) => user.role === "worker").map(safeUser);
    return NextResponse.json(users, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Worker account list error:", error);
    return NextResponse.json({ error: "Worker accounts could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  const accessError = adminRequired(request);
  if (accessError) return accessError;
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Worker account changes must come from this application." }, { status: 403 });
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Worker account details are malformed." }, { status: 400 });
    }
    if (!isObject(body) || !validName(body.name) || !validPhone(body.phone) || !validUsername(body.username) || !validPassword(body.password)) {
      return NextResponse.json({ error: "Enter a worker name, mobile number, username (3–40 letters/numbers/._-), and password (12–128 characters)." }, { status: 400 });
    }
    const permissions = parsePermissions(body.permissions);
    if (!permissions) return NextResponse.json({ error: "Select valid worker modules." }, { status: 400 });
    if ("fullAccess" in body && typeof body.fullAccess !== "boolean") {
      return NextResponse.json({ error: "Full Permission must be enabled or disabled." }, { status: 400 });
    }
    const workerScopes = parseScopes(body.workerScopes ?? {}, permissions);
    if (!workerScopes) return NextResponse.json({ error: "Worker data scope contains invalid module or branch assignments." }, { status: 400 });
    if (usernameTaken(body.username)) return NextResponse.json({ error: "That username is already in use." }, { status: 409 });

    const { salt, hash } = hashPassword(body.password);
    const now = new Date().toISOString();
    const user: InstallationUser = {
      id: randomUUID(),
      name: body.name.trim(),
      role: "worker",
      phone: body.phone.trim(),
      username: body.username.trim(),
      passwordSalt: salt,
      passwordHash: hash,
      permissions,
      workerScopes,
      fullAccess: body.fullAccess === true,
      pinSalt: "",
      pinHash: "",
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    const users = readInstallationUsers();
    users.push(user);
    writeInstallationUsers(users);
    return NextResponse.json(safeUser(user), { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Worker account creation error:", error);
    return NextResponse.json({ error: "Worker account could not be created." }, { status: 500 });
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const accessError = adminRequired(request);
  if (accessError) return accessError;
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Worker account changes must come from this application." }, { status: 403 });
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Worker account changes are malformed." }, { status: 400 });
    }
    if (!isObject(body) || typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "Select a valid worker account." }, { status: 400 });
    }
    const users = readInstallationUsers();
    const index = users.findIndex((user) => user.id === body.id && user.role === "worker");
    if (index < 0) return NextResponse.json({ error: "Worker account was not found." }, { status: 404 });
    const current = users[index];
    if (current.archivedAt) return NextResponse.json({ error: "Deleted worker accounts cannot be restored." }, { status: 409 });

    let permissions = current.permissions ?? [];
    if ("permissions" in body) {
      const parsed = parsePermissions(body.permissions);
      if (!parsed) return NextResponse.json({ error: "Select valid worker modules." }, { status: 400 });
      permissions = parsed;
    }
    if ("fullAccess" in body && typeof body.fullAccess !== "boolean") {
      return NextResponse.json({ error: "Full Permission must be enabled or disabled." }, { status: 400 });
    }
    const workerScopes = "workerScopes" in body
      ? parseScopes(body.workerScopes, permissions)
      : Object.fromEntries(Object.entries(current.workerScopes ?? {}).filter(([moduleId]) => permissions.includes(moduleId as WorkerModuleId))) as WorkerScopes;
    if (!workerScopes) return NextResponse.json({ error: "Worker data scope contains invalid module or branch assignments." }, { status: 400 });
    if ("name" in body && !validName(body.name)) return NextResponse.json({ error: "Worker name must be 1–80 characters." }, { status: 400 });
    if ("phone" in body && !validPhone(body.phone)) return NextResponse.json({ error: "Enter a valid mobile number." }, { status: 400 });
    if ("username" in body && !validUsername(body.username)) return NextResponse.json({ error: "Username must be 3–40 letters, numbers, dots, underscores or hyphens." }, { status: 400 });
    if ("password" in body && body.password !== "" && !validPassword(body.password)) return NextResponse.json({ error: "Password must be 12–128 characters." }, { status: 400 });
    if ("active" in body && typeof body.active !== "boolean") return NextResponse.json({ error: "Worker active status must be true or false." }, { status: 400 });
    const nextUsername = "username" in body ? body.username as string : current.username ?? "";
    if (nextUsername && usernameTaken(nextUsername, current.id)) return NextResponse.json({ error: "That username is already in use." }, { status: 409 });
    const passwordUpdate = typeof body.password === "string" && body.password.length > 0 ? hashPassword(body.password) : null;
    users[index] = {
      ...current,
      ...(validName(body.name) ? { name: body.name.trim() } : {}),
      ...(validPhone(body.phone) ? { phone: body.phone.trim() } : {}),
      ...(validUsername(body.username) ? { username: body.username.trim() } : {}),
      ...(passwordUpdate ? { passwordSalt: passwordUpdate.salt, passwordHash: passwordUpdate.hash } : {}),
      permissions,
      workerScopes,
      ...("fullAccess" in body ? { fullAccess: body.fullAccess as boolean } : {}),
      ...(typeof body.active === "boolean" ? { active: body.active } : {}),
      updatedAt: new Date().toISOString(),
    };
    writeInstallationUsers(users);
    return NextResponse.json(safeUser(users[index]), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Worker account update error:", error);
    return NextResponse.json({ error: "Worker account could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const accessError = adminRequired(request);
  if (accessError) return accessError;
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Worker account changes must come from this application." }, { status: 403 });
  try {
    const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
    const users = readInstallationUsers();
    const index = users.findIndex((user) => user.id === id && user.role === "worker");
    if (index < 0) return NextResponse.json({ error: "Worker account was not found." }, { status: 404 });
    const now = new Date().toISOString();
    users[index] = {
      ...users[index],
      active: false,
      archivedAt: now,
      passwordSalt: "",
      passwordHash: "",
      permissions: [],
      workerScopes: {},
      updatedAt: now,
    };
    writeInstallationUsers(users);
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Worker account deletion error:", error);
    return NextResponse.json({ error: "Worker account could not be deleted." }, { status: 500 });
  }
}
