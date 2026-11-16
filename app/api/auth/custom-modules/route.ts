import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import {
  normalizeCustomWorkerModuleHref,
  readCustomWorkerModules,
  writeCustomWorkerModules,
  type CustomWorkerModule,
} from "@/lib/custom-worker-modules";
import { isSameOriginRequest, sessionFromRequest } from "@/lib/installation-auth";
import { ERP_MODULES } from "@/lib/worker-modules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to load worker modules." }, { status: 401 });
  if (session.role !== "admin" && session.role !== "worker") {
    return NextResponse.json({ error: "Worker module access is not available for this account." }, { status: 403 });
  }
  try {
    const modules = readCustomWorkerModules().filter((module) => session.role === "admin"
      || session.permissions?.includes(module.id));
    return NextResponse.json({ modules }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Custom worker module list error:", error);
    return NextResponse.json({ error: "Custom worker modules could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to add worker modules." }, { status: 401 });
  if (session.role !== "admin") return NextResponse.json({ error: "Administrator access is required to add worker modules." }, { status: 403 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Worker module changes must come from this application." }, { status: 403 });

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Enter a valid module name and destination." }, { status: 400 });
    }
    if (!isObject(body) || typeof body.label !== "string" || !body.label.trim() || body.label.trim().length > 80) {
      return NextResponse.json({ error: "Module name must be 1–80 characters." }, { status: 400 });
    }
    const label = body.label.trim();
    const href = normalizeCustomWorkerModuleHref(body.href);
    if (!href) return NextResponse.json({ error: "Enter a valid internal destination path, such as /custom-module." }, { status: 400 });

    const pathname = new URL(href, request.url).pathname;
    if (pathname === "/login" || pathname === "/worker" || pathname.startsWith("/worker/")) {
      return NextResponse.json({ error: "Choose a destination outside the sign-in and worker portal routes." }, { status: 409 });
    }
    const modules = readCustomWorkerModules();
    if (modules.length + ERP_MODULES.length >= 50) {
      return NextResponse.json({ error: "The maximum number of worker permission options has been reached." }, { status: 409 });
    }
    if (modules.some((module) => {
      const existingPath = new URL(module.href, request.url).pathname;
      return pathname === existingPath || pathname.startsWith(`${existingPath}/`) || existingPath.startsWith(`${pathname}/`);
    })) {
      return NextResponse.json({ error: "That destination overlaps another custom module." }, { status: 409 });
    }

    const customModule: CustomWorkerModule = { id: `custom-${randomUUID()}`, label, href };
    writeCustomWorkerModules([...modules, customModule]);
    return NextResponse.json({ module: customModule }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Custom worker module creation error:", error);
    return NextResponse.json({ error: "Custom worker module could not be added." }, { status: 500 });
  }
}
