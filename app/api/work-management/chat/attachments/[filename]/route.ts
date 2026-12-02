import { NextResponse } from "next/server";
import { readRecords } from "@/lib/accounting-store";
import { readInstallationUsers } from "@/lib/installation-auth";
import { readStaffWorkChatAttachment } from "@/lib/staff-work-chat-storage";
import { requireStaffWorkChatSession } from "@/lib/work-management-auth";
import type { StaffWorkChatGroup, StaffWorkChatMessage } from "@/lib/types/staff-work-chat";
import { chatParticipantId, normalizeChatMessage } from "@/lib/staff-work-chat-utils";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  const auth = requireStaffWorkChatSession(request);
  if (auth.error) return auth.error;
  try {
    const { filename } = await params;
    const activeAdminId = readInstallationUsers().find((user) => (
      user.role === "admin" && user.active && !user.archivedAt
    ))?.id ?? auth.session.userId;
    const participantId = chatParticipantId(auth.session.role, auth.session.userId);
    const groups = readRecords<StaffWorkChatGroup>("work-management-groups.json");
    const message = readRecords<StaffWorkChatMessage>("staff-work-chat.json")
      .map((item) => normalizeChatMessage(item, activeAdminId))
      .find((item) => {
        if (item.attachment?.storageKey !== filename) return false;
        if (auth.session.role === "admin") return true;
        if (item.threadType === "group") {
          return groups.some((group) => group.id === item.groupId && group.memberIds.includes(auth.session.userId));
        }
        return item.participantAId === participantId || item.participantBId === participantId;
      });
    if (!message?.attachment) return NextResponse.json({ error: "Attachment was not found." }, { status: 404 });

    const contents = await readStaffWorkChatAttachment(filename);
    if (!contents) return NextResponse.json({ error: "Attachment was not found." }, { status: 404 });
    return new Response(contents, {
      headers: {
        "Content-Type": message.attachment.mediaType,
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(message.attachment.fileName)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Staff Work attachment GET error:", error);
    return NextResponse.json({ error: "The chat attachment could not be loaded." }, { status: 500 });
  }
}
