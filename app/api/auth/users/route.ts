import { randomInt, randomUUID } from "crypto";
import { NextResponse } from "next/server";
import {
  hashPin,
  isSameOriginRequest,
  readInstallationUsers,
  safeUser,
  sessionTokenFromHeader,
  verifyPin,
  verifySessionToken,
  writeInstallationUsers,
} from "@/lib/installation-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function adminSession(request: Request) {
  const session = verifySessionToken(sessionTokenFromHeader(request.headers.get("cookie")));
  return session?.role === "admin" ? session : null;
}

export async function GET(request: Request): Promise<Response> {
  if (!adminSession(request)) return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  try {
    const users = readInstallationUsers().map(safeUser);
    return NextResponse.json(users, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Installation user list error:", error);
    return NextResponse.json({ error: "PIN accounts could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!adminSession(request)) return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "PIN account changes must come from this application." }, { status: 403 });
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Enter a valid technician name." }, { status: 400 });
    }
    const name = typeof body === "object" && body !== null && "name" in body && typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 80) return NextResponse.json({ error: "Technician name must be 1–80 characters." }, { status: 400 });
    const requestedRole: unknown = typeof body === "object" && body !== null && "role" in body ? body.role : "field_technician";
    if (requestedRole !== "field_technician" && requestedRole !== "gsb_worker") {
      return NextResponse.json({ error: "Choose a supported field account type." }, { status: 400 });
    }
    const role: "field_technician" | "gsb_worker" = requestedRole;
    const phone = typeof body === "object" && body !== null && "phone" in body && typeof body.phone === "string" ? body.phone.trim() : "";
    const assignedBranchIds = typeof body === "object" && body !== null && "assignedBranchIds" in body
      ? body.assignedBranchIds
      : [];
    if (role === "gsb_worker" && (phone.length > 40 || !Array.isArray(assignedBranchIds)
      || assignedBranchIds.length > 1000
      || assignedBranchIds.some((branchId) => typeof branchId !== "string" || !branchId.trim() || branchId.length > 120))) {
      return NextResponse.json({ error: "Enter a valid worker phone number and up to 1,000 assigned branch IDs." }, { status: 400 });
    }
    const users = readInstallationUsers();
    let pin = "";
    let hashed: ReturnType<typeof hashPin> | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      pin = String(randomInt(100_000_000, 1_000_000_000));
      if (!users.some((user) => user.pinSalt && user.pinHash && verifyPin(pin, user.pinSalt, user.pinHash))) {
        hashed = hashPin(pin);
        break;
      }
    }
    if (!hashed) return NextResponse.json({ error: "A unique PIN could not be generated; try again." }, { status: 500 });
    const now = new Date().toISOString();
    const user = {
      id: randomUUID(),
      name,
      role,
      ...(role === "gsb_worker" ? { phone, assignedBranchIds: [...new Set(assignedBranchIds as string[])] } : {}),
      pinSalt: hashed.salt,
      pinHash: hashed.hash,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    users.push(user);
    writeInstallationUsers(users);
    return NextResponse.json({ user: safeUser(user), pin }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Installation technician PIN creation error:", error);
    return NextResponse.json({ error: "Technician PIN could not be created." }, { status: 500 });
  }
}

export async function PATCH(request: Request): Promise<Response> {
  if (!adminSession(request)) return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "PIN account changes must come from this application." }, { status: 403 });
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "PIN account update is malformed." }, { status: 400 });
    }
    const id = typeof body === "object" && body !== null && "id" in body && typeof body.id === "string" ? body.id : "";
    const active = typeof body === "object" && body !== null && "active" in body ? body.active : undefined;
    const assignedBranchIds = typeof body === "object" && body !== null && "assignedBranchIds" in body ? body.assignedBranchIds : undefined;
    const phone = typeof body === "object" && body !== null && "phone" in body ? body.phone : undefined;
    if (!id || (typeof active !== "boolean" && assignedBranchIds === undefined && phone === undefined)) {
      return NextResponse.json({ error: "Select a PIN account and the fields to update." }, { status: 400 });
    }
    const users = readInstallationUsers();
    const index = users.findIndex((user) => user.id === id && user.role !== "admin");
    if (index < 0) return NextResponse.json({ error: "Field PIN account was not found." }, { status: 404 });
    if (assignedBranchIds !== undefined && (users[index].role !== "gsb_worker"
      || !Array.isArray(assignedBranchIds)
      || assignedBranchIds.length > 1000
      || assignedBranchIds.some((branchId) => typeof branchId !== "string" || !branchId.trim() || branchId.length > 120))) {
      return NextResponse.json({ error: "Branch assignments must be a list of up to 1,000 valid IDs for a GSB worker." }, { status: 400 });
    }
    if (phone !== undefined && (users[index].role !== "gsb_worker" || typeof phone !== "string" || phone.length > 40)) {
      return NextResponse.json({ error: "Enter a valid GSB worker phone number." }, { status: 400 });
    }
    users[index] = {
      ...users[index],
      ...(typeof active === "boolean" ? { active } : {}),
      ...(assignedBranchIds !== undefined ? { assignedBranchIds: [...new Set(assignedBranchIds as string[])] } : {}),
      ...(phone !== undefined ? { phone: (phone as string).trim() } : {}),
      updatedAt: new Date().toISOString(),
    };
    writeInstallationUsers(users);
    return NextResponse.json(safeUser(users[index]));
  } catch (error) {
    console.error("Installation technician PIN update error:", error);
    return NextResponse.json({ error: "Technician PIN could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request): Promise<Response> {
  if (!adminSession(request)) return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "PIN account changes must come from this application." }, { status: 403 });
  try {
    const id = new URL(request.url).searchParams.get("id") ?? "";
    const users = readInstallationUsers();
    const target = users.find((user) => user.id === id && user.role !== "admin");
    if (!target) return NextResponse.json({ error: "Field PIN account was not found." }, { status: 404 });
    writeInstallationUsers(users.filter((user) => user.id !== id));
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Installation technician PIN deletion error:", error);
    return NextResponse.json({ error: "Technician PIN could not be deleted." }, { status: 500 });
  }
}
