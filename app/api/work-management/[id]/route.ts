import { NextResponse } from "next/server";
import { readRecords } from "@/lib/accounting-store";
import { requireWorkManagementSession, userCanAccessTask } from "@/lib/work-management-auth";
import type { TaskActivity, TaskAttachment, TaskDetailData, WorkTask } from "@/lib/types/work-management";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  const auth = requireWorkManagementSession(request);
  if (auth.error) return auth.error;
  const { id } = await params;
  if (!/^[\da-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Task was not found." }, { status: 404 });

  try {
    const task = readRecords<WorkTask>("work-management-tasks.json").find((record) => record.id === id);
    if (!task) return NextResponse.json({ error: "Task was not found." }, { status: 404 });
    if (!userCanAccessTask(auth.session, task)) return NextResponse.json({ error: "This task is not assigned to your account." }, { status: 403 });
    const activities = readRecords<TaskActivity>("work-management-activities.json")
      .filter((activity) => activity.taskId === id)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const attachments = readRecords<TaskAttachment>("work-management-attachments.json")
      .filter((attachment) => attachment.taskId === id)
      .sort((left, right) => right.uploadedAt.localeCompare(left.uploadedAt))
      .map((attachment) => ({
        ...attachment,
        url: `/api/work-management/attachments/${encodeURIComponent(attachment.storageKey)}`,
      }));
    const data: TaskDetailData = { task, activities, attachments };
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Work management task detail error:", error);
    return NextResponse.json({ error: "Task details could not be loaded." }, { status: 500 });
  }
}
