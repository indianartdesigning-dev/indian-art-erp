import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { isSameOriginRequest } from "@/lib/installation-auth";
import { requireWorkManagementSession } from "@/lib/work-management-auth";
import type { TaskNotification } from "@/lib/types/work-management";

export async function PATCH(request: Request) {
  const auth = requireWorkManagementSession(request);
  if (auth.error) return auth.error;
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Notification changes must come from this application." }, { status: 403 });

  try {
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || !("id" in body) || typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "A valid notification ID is required." }, { status: 400 });
    }
    const notifications = readRecords<TaskNotification>("work-management-notifications.json");
    const index = notifications.findIndex((notification) => notification.id === body.id && notification.userId === auth.session.userId);
    if (index < 0) return NextResponse.json({ error: "Notification was not found." }, { status: 404 });
    if (!notifications[index].readAt) {
      notifications[index] = { ...notifications[index], readAt: new Date().toISOString() };
      writeRecords("work-management-notifications.json", notifications);
    }
    return NextResponse.json(notifications[index]);
  } catch (error) {
    console.error("Work management notification update error:", error);
    return NextResponse.json({ error: "The notification could not be updated." }, { status: 500 });
  }
}
