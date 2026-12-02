import { NextResponse } from "next/server";
import { sessionFromRequest } from "@/lib/installation-auth";
import type { InstallationSession } from "@/lib/types/installation-user";
import type { WorkTask } from "@/lib/types/work-management";

export function requireWorkManagementSession(request: Request):
  | { session: InstallationSession; error?: never }
  | { session?: never; error: Response } {
  const session = sessionFromRequest(request);
  if (!session) {
    return { error: NextResponse.json({ error: "Sign in to access work management." }, { status: 401 }) };
  }
  if (session.role !== "admin" && session.role !== "worker") {
    return { error: NextResponse.json({ error: "Administrator or employee access is required." }, { status: 403 }) };
  }
  if (session.role === "worker" && !session.permissions?.includes("work-management")) {
    return { error: NextResponse.json({ error: "Your worker account does not have access to work management." }, { status: 403 }) };
  }
  return { session };
}

// Chat has universal Staff access; task routes continue to require the explicit module permission above.
export function requireStaffWorkChatSession(request: Request):
  | { session: InstallationSession; error?: never }
  | { session?: never; error: Response } {
  const session = sessionFromRequest(request);
  if (!session) {
    return { error: NextResponse.json({ error: "Sign in to access Staff Work." }, { status: 401 }) };
  }
  if (session.role !== "admin" && session.role !== "worker") {
    return { error: NextResponse.json({ error: "Administrator or Staff access is required." }, { status: 403 }) };
  }
  return { session };
}

export function userCanAccessTask(session: InstallationSession, task: WorkTask): boolean {
  return session.role === "admin" || task.assignedToId === session.userId;
}
