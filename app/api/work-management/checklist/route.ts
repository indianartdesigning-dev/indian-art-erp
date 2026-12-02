import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { isSameOriginRequest, readInstallationUsers } from "@/lib/installation-auth";
import { checklistIsOverdue, indiaDate } from "@/lib/work-management-checklist";
import { requireStaffWorkChatSession } from "@/lib/work-management-auth";
import type { WorkChecklistItem } from "@/lib/types/work-management-checklist";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET(request: Request) {
  const auth = requireStaffWorkChatSession(request);
  if (auth.error) return auth.error;
  try {
    const today = indiaDate();
    const items = readRecords<WorkChecklistItem>("work-management-checklist.json")
      .filter((item) => auth.session.role === "admin" || item.staffId === auth.session.userId)
      .sort((left, right) => {
        const leftOverdue = checklistIsOverdue(left, today);
        const rightOverdue = checklistIsOverdue(right, today);
        if (leftOverdue !== rightOverdue) return leftOverdue ? -1 : 1;
        if (left.status !== right.status) return left.status === "pending" ? -1 : 1;
        return left.assignedDate.localeCompare(right.assignedDate) || left.title.localeCompare(right.title);
      });
    const staffPhones: Record<string, string> = {};
    if (auth.session.role === "admin") {
      for (const user of readInstallationUsers()) {
        if (user.role === "worker" && user.active && !user.archivedAt && user.phone) {
          staffPhones[user.id] = user.phone;
        }
      }
    }
    return NextResponse.json({
      items,
      pendingCount: items.filter((item) => item.status === "pending").length,
      today,
      staffPhones,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Work checklist GET error:", error);
    return NextResponse.json({ error: "Work checklist could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = requireStaffWorkChatSession(request);
  if (auth.error) return auth.error;
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Checklist changes must come from this application." }, { status: 403 });
  }
  try {
    const body: unknown = await request.json();
    if (!isObject(body) || Object.keys(body).some((key) => key !== "id" && key !== "status")
      || typeof body.id !== "string" || !body.id
      || (body.status !== "pending" && body.status !== "done")) {
      return NextResponse.json({ error: "Enter a valid checklist item and status." }, { status: 400 });
    }

    const items = readRecords<WorkChecklistItem>("work-management-checklist.json");
    const index = items.findIndex((item) => item.id === body.id);
    if (index < 0) return NextResponse.json({ error: "Checklist item was not found." }, { status: 404 });
    const item = items[index];
    if (auth.session.role !== "admin" && item.staffId !== auth.session.userId) {
      return NextResponse.json({ error: "This checklist item is not assigned to your account." }, { status: 403 });
    }

    const status = body.status;
    const updated: WorkChecklistItem = {
      ...item,
      status,
      completedAt: status === "done" ? (item.status === "done" ? item.completedAt : new Date().toISOString()) : null,
    };
    items[index] = updated;
    writeRecords("work-management-checklist.json", items);
    return NextResponse.json(updated, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Work checklist PATCH error:", error);
    return NextResponse.json({ error: "The checklist item could not be updated." }, { status: 500 });
  }
}
