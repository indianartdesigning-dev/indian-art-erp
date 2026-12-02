import { NextResponse } from "next/server";
import { readRecords } from "@/lib/accounting-store";
import { requireWorkManagementSession, userCanAccessTask } from "@/lib/work-management-auth";
import { readTaskAttachment } from "@/lib/work-management-attachments";
import type { TaskAttachment, WorkTask } from "@/lib/types/work-management";

type RouteContext = { params: Promise<{ filename: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  const auth = requireWorkManagementSession(request);
  if (auth.error) return auth.error;
  const { filename } = await params;
  if (!/^[\da-f-]{36}\.(pdf|jpg|png|webp)$/i.test(filename)) {
    return NextResponse.json({ error: "Task attachment was not found." }, { status: 404 });
  }

  try {
    const attachment = readRecords<TaskAttachment>("work-management-attachments.json")
      .find((record) => record.storageKey === filename);
    if (!attachment) return NextResponse.json({ error: "Task attachment was not found." }, { status: 404 });
    const task = readRecords<WorkTask>("work-management-tasks.json").find((record) => record.id === attachment.taskId);
    if (!task) return NextResponse.json({ error: "Task attachment was not found." }, { status: 404 });
    if (!userCanAccessTask(auth.session, task)) return NextResponse.json({ error: "This attachment is outside your task access." }, { status: 403 });
    const contents = await readTaskAttachment(attachment.storageKey);
    if (!contents) return NextResponse.json({ error: "Task attachment was not found." }, { status: 404 });
    const encodedFileName = encodeURIComponent(attachment.fileName).replace(/['()*]/g, (character) => (
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    ));
    return new Response(contents, {
      headers: {
        "Content-Type": attachment.mediaType,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodedFileName}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Work management attachment download error:", error);
    return NextResponse.json({ error: "The task attachment could not be loaded." }, { status: 500 });
  }
}
