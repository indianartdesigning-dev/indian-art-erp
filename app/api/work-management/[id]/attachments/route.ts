import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { isSameOriginRequest } from "@/lib/installation-auth";
import { requireWorkManagementSession, userCanAccessTask } from "@/lib/work-management-auth";
import { removeTaskAttachment, storeTaskAttachment, TaskAttachmentValidationError } from "@/lib/work-management-attachments";
import type { InstallationSession } from "@/lib/types/installation-user";
import type { TaskActivity, TaskAttachment, WorkTask } from "@/lib/types/work-management";
import { randomUUID } from "crypto";

type RouteContext = { params: Promise<{ id: string }> };

function attachmentActivity(taskId: string, session: InstallationSession, fileName: string): TaskActivity {
  return {
    id: randomUUID(),
    taskId,
    actorId: session.userId,
    actorName: session.name,
    type: "attachment_added",
    message: `Attachment added: ${fileName}.`,
    createdAt: new Date().toISOString(),
  };
}

export async function POST(request: Request, { params }: RouteContext) {
  const auth = requireWorkManagementSession(request);
  if (auth.error) return auth.error;
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Attachments must be uploaded from this application." }, { status: 403 });

  let storedAttachment: TaskAttachment | undefined;
  try {
    const { id } = await params;
    if (!/^[\da-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Task was not found." }, { status: 404 });
    const tasks = readRecords<WorkTask>("work-management-tasks.json");
    const taskIndex = tasks.findIndex((task) => task.id === id);
    if (taskIndex < 0) return NextResponse.json({ error: "Task was not found." }, { status: 404 });
    const task = tasks[taskIndex];
    if (!userCanAccessTask(auth.session, task)) return NextResponse.json({ error: "This task is not assigned to your account." }, { status: 403 });

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose an attachment to upload." }, { status: 400 });
    try {
      storedAttachment = await storeTaskAttachment(file, id, auth.session);
    } catch (error) {
      if (error instanceof TaskAttachmentValidationError) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      throw error;
    }

    const latestTasks = readRecords<WorkTask>("work-management-tasks.json");
    const latestTaskIndex = latestTasks.findIndex((record) => record.id === id);
    if (latestTaskIndex < 0 || !userCanAccessTask(auth.session, latestTasks[latestTaskIndex])) {
      await removeTaskAttachment(storedAttachment.storageKey);
      return NextResponse.json({ error: "This task is no longer available to your account." }, { status: 403 });
    }
    const previousAttachments = readRecords<TaskAttachment>("work-management-attachments.json");
    if (previousAttachments.filter((attachment) => attachment.taskId === id).length >= 20) {
      await removeTaskAttachment(storedAttachment.storageKey);
      return NextResponse.json({ error: "A task may have at most 20 attachments." }, { status: 400 });
    }
    const latestTask = latestTasks[latestTaskIndex];
    const updatedTask: WorkTask = {
      ...latestTask,
      attachmentIds: [...latestTask.attachmentIds, storedAttachment.id],
      updatedAt: new Date().toISOString(),
    };
    const previousActivities = readRecords<TaskActivity>("work-management-activities.json");
    const activities = [...previousActivities];
    activities.unshift(attachmentActivity(id, auth.session, storedAttachment.fileName));
    const previousTasks = latestTasks;
    latestTasks[latestTaskIndex] = updatedTask;
    const attachments = [...previousAttachments, storedAttachment];
    try {
      writeRecords("work-management-tasks.json", latestTasks);
      writeRecords("work-management-attachments.json", attachments);
      writeRecords("work-management-activities.json", activities);
    } catch (error) {
      writeRecords("work-management-tasks.json", previousTasks);
      writeRecords("work-management-attachments.json", previousAttachments);
      writeRecords("work-management-activities.json", previousActivities);
      await removeTaskAttachment(storedAttachment.storageKey);
      throw error;
    }

    return NextResponse.json({
      ...storedAttachment,
      url: `/api/work-management/attachments/${encodeURIComponent(storedAttachment.storageKey)}`,
    }, { status: 201 });
  } catch (error) {
    if (storedAttachment) {
      try {
        await removeTaskAttachment(storedAttachment.storageKey);
      } catch (cleanupError) {
        console.error("Work management attachment cleanup error:", cleanupError);
      }
    }
    console.error("Work management attachment upload error:", error);
    return NextResponse.json({ error: "The attachment could not be stored." }, { status: 500 });
  }
}
