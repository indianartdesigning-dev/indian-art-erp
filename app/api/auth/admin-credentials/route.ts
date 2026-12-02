import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import {
  hashPin,
  isSameOriginRequest,
  readInstallationUsers,
  sessionFromRequest,
  verifyPin,
  writeInstallationUsers,
} from "@/lib/installation-auth";
import type { InstallationUser } from "@/lib/types/installation-user";

export async function PATCH(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to update Admin credentials." }, { status: 401 });
  if (session.role !== "admin" || session.superOwner !== true) {
    return NextResponse.json({ error: "Master Owner access is required to reset the regular Admin PIN." }, { status: 403 });
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Admin credential changes must come from this application." }, { status: 403 });
  }

  try {
    const body: unknown = await request.json();
    const pin = typeof body === "object" && body !== null && "pin" in body && typeof body.pin === "string"
      ? body.pin
      : "";
    if (!/^\d{8,20}$/.test(pin)) {
      return NextResponse.json({ error: "Choose an 8-20 digit Admin PIN." }, { status: 400 });
    }

    const users = readInstallationUsers();
    const existingAdmin = users.find((user) => user.role === "admin" && user.active && !user.archivedAt);
    if (users.some((user) => user.id !== existingAdmin?.id && user.pinSalt && user.pinHash
      && verifyPin(pin, user.pinSalt, user.pinHash))) {
      return NextResponse.json({ error: "That PIN is already assigned to another account." }, { status: 409 });
    }

    const { salt, hash } = hashPin(pin);
    const now = new Date().toISOString();
    if (existingAdmin) {
      const index = users.findIndex((user) => user.id === existingAdmin.id);
      users[index] = { ...existingAdmin, pinSalt: salt, pinHash: hash, updatedAt: now };
    } else {
      const admin: InstallationUser = {
        id: randomUUID(),
        name: "Administrator",
        role: "admin",
        pinSalt: salt,
        pinHash: hash,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      users.push(admin);
    }
    writeInstallationUsers(users);
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Master Owner Admin PIN reset error:", error);
    return NextResponse.json({ error: "The regular Admin PIN could not be reset." }, { status: 500 });
  }
}
