import type { InstallationRole } from "@/lib/types/installation-user";
import type { StaffWorkChatMessage } from "@/lib/types/staff-work-chat";

export const STAFF_WORK_ADMIN_ID = "admin";

export function chatParticipantId(role: InstallationRole, userId: string): string {
  return role === "admin" ? STAFF_WORK_ADMIN_ID : userId;
}

export function directChatThreadId(firstId: string, secondId: string): string {
  return [firstId, secondId].sort((a, b) => a.localeCompare(b)).join("__");
}

export function normalizeChatMessage(
  message: StaffWorkChatMessage,
  activeAdminId: string,
): StaffWorkChatMessage {
  if (message.groupId || message.threadType === "group") {
    return {
      ...message,
      threadType: "group",
      threadId: `group:${message.groupId}`,
      readBy: message.readBy ?? [],
    };
  }

  const participantIds = message.participantAId && message.participantBId
    ? [message.participantAId, message.participantBId]
    : message.staffId
      ? [STAFF_WORK_ADMIN_ID, message.staffId]
      : message.senderRole === "admin"
        ? [STAFF_WORK_ADMIN_ID, activeAdminId]
        : [STAFF_WORK_ADMIN_ID, message.senderId];
  const [participantAId, participantBId] = participantIds.sort((a, b) => a.localeCompare(b));
  const threadId = directChatThreadId(participantAId, participantBId);
  const staffId = participantAId === STAFF_WORK_ADMIN_ID
    ? participantBId
    : participantBId === STAFF_WORK_ADMIN_ID
      ? participantAId
      : undefined;

  return {
    ...message,
    staffId,
    threadType: "direct",
    threadId,
    participantAId,
    participantBId,
    readBy: message.readBy ?? [],
  };
}

export function isChatMessageReadBy(message: StaffWorkChatMessage, participantId: string): boolean {
  if (message.readBy?.includes(participantId)) return true;
  return participantId === STAFF_WORK_ADMIN_ID && Boolean(message.adminReadAt);
}

export function markChatMessageRead(
  message: StaffWorkChatMessage,
  participantId: string,
  readAt: string,
): StaffWorkChatMessage {
  return {
    ...message,
    readBy: [...new Set([...(message.readBy ?? []), participantId])],
    ...(participantId === STAFF_WORK_ADMIN_ID ? { adminReadAt: readAt } : {}),
  };
}
