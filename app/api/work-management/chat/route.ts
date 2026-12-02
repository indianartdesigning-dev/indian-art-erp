import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { isSameOriginRequest, readInstallationUsers } from "@/lib/installation-auth";
import {
  removeStaffWorkChatAttachment,
  StaffWorkChatAttachmentError,
  storeStaffWorkChatAttachment,
} from "@/lib/staff-work-chat-storage";
import { requireStaffWorkChatSession } from "@/lib/work-management-auth";
import type { InstallationSession, InstallationUser } from "@/lib/types/installation-user";
import type {
  StaffWorkChatGroup,
  StaffWorkChatMessage,
  StaffWorkChatStatus,
  StaffWorkChatThread,
  StaffWorkChatGroupThread,
} from "@/lib/types/staff-work-chat";
import type { WorkChecklistItem } from "@/lib/types/work-management-checklist";
import { indiaDate, splitWorkPoints } from "@/lib/work-management-checklist";
import {
  chatParticipantId,
  directChatThreadId,
  isChatMessageReadBy,
  markChatMessageRead,
  normalizeChatMessage,
  STAFF_WORK_ADMIN_ID,
} from "@/lib/staff-work-chat-utils";

type ChatInput = Record<string, unknown>;

function isObject(value: unknown): value is ChatInput {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function activeStaff(users: InstallationUser[]) {
  return users.filter((user) => user.role === "worker" && user.active && !user.archivedAt);
}

function normalizeSender(
  message: StaffWorkChatMessage,
  usersById: Map<string, InstallationUser>,
): StaffWorkChatMessage {
  const sender = usersById.get(message.senderId);
  if (sender?.role === "admin") {
    return { ...message, senderRole: "admin", senderName: "Admin" };
  }
  if (sender?.role === "worker") {
    return { ...message, senderRole: "staff", senderName: sender.name };
  }
  return {
    ...message,
    senderRole: message.senderRole === "admin" ? "admin" : "staff",
    senderName: message.senderRole === "admin" ? "Admin" : message.senderName || "Staff",
  };
}

function normalizedMessages(activeAdminId: string): StaffWorkChatMessage[] {
  const usersById = new Map(readInstallationUsers().map((user) => [user.id, user]));
  return readRecords<StaffWorkChatMessage>("staff-work-chat.json")
    .map((message) => normalizeChatMessage(normalizeSender(message, usersById), activeAdminId));
}

function groupThreadId(groupId: string) {
  return `group:${groupId}`;
}

function sortedMessages(messages: StaffWorkChatMessage[]) {
  return [...messages].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

function unreadCount(
  messages: StaffWorkChatMessage[],
  session: InstallationSession,
): number {
  const participantId = chatParticipantId(session.role, session.userId);
  return messages.filter((message) => (
    message.senderId !== session.userId && !isChatMessageReadBy(message, participantId)
  )).length;
}

function accessibleGroup(group: StaffWorkChatGroup, session: InstallationSession) {
  return session.role === "admin" || group.memberIds.includes(session.userId);
}

function directPartnerIsAccessible(
  partnerId: string,
  session: InstallationSession,
  staffUsers: InstallationUser[],
): boolean {
  if (session.role === "admin") return staffUsers.some((user) => user.id === partnerId);
  return partnerId === STAFF_WORK_ADMIN_ID
    || (partnerId !== session.userId && staffUsers.some((user) => user.id === partnerId));
}

function directThreadsForUser(
  session: InstallationSession,
  staffUsers: InstallationUser[],
  messages: StaffWorkChatMessage[],
): StaffWorkChatThread[] {
  const contacts = session.role === "admin"
    ? staffUsers.map((user) => ({ participantId: user.id, name: user.name, role: "staff" as const }))
    : [
        { participantId: STAFF_WORK_ADMIN_ID, name: "Admin (Boss)", role: "admin" as const },
        ...staffUsers
          .filter((user) => user.id !== session.userId)
          .map((user) => ({ participantId: user.id, name: user.name, role: "staff" as const })),
      ];

  const threads = contacts.map((contact) => {
    const threadId = directChatThreadId(
      chatParticipantId(session.role, session.userId),
      contact.participantId,
    );
    const threadMessages = sortedMessages(messages.filter((message) => message.threadId === threadId));
    return {
      threadId,
      participantId: contact.participantId,
      name: contact.name,
      role: contact.role,
      latestMessage: threadMessages.at(-1) ?? null,
      unreadCount: unreadCount(threadMessages, session),
    };
  });

  return threads.sort((left, right) => {
    if (session.role !== "admin" && left.role !== right.role) return left.role === "admin" ? -1 : 1;
    return (right.latestMessage?.createdAt ?? "").localeCompare(left.latestMessage?.createdAt ?? "")
      || left.name.localeCompare(right.name);
  });
}

export async function GET(request: Request) {
  const auth = requireStaffWorkChatSession(request);
  if (auth.error) return auth.error;
  try {
    const users = readInstallationUsers();
    const staffUsers = activeStaff(users);
    const activeAdminId = users.find((user) => user.role === "admin" && user.active && !user.archivedAt)?.id
      ?? auth.session.userId;
    const allMessages = normalizedMessages(activeAdminId);
    const allGroups = readRecords<StaffWorkChatGroup>("work-management-groups.json");
    const visibleGroups = allGroups.filter((group) => accessibleGroup(group, auth.session));
    const directs = directThreadsForUser(auth.session, staffUsers, allMessages);
    const directIds = new Set(directs.map((thread) => thread.threadId));
    const groupIds = new Set(visibleGroups.map((group) => group.id));
    const visibleMessages = sortedMessages(allMessages.filter((message) => (
      message.threadType === "group"
        ? Boolean(message.groupId && groupIds.has(message.groupId))
        : Boolean(message.threadId && directIds.has(message.threadId))
    )));
    const groups: StaffWorkChatGroupThread[] = visibleGroups.map((group) => {
      const threadMessages = visibleMessages.filter((message) => message.groupId === group.id);
      return {
        ...group,
        threadId: groupThreadId(group.id),
        latestMessage: threadMessages.at(-1) ?? null,
        unreadCount: unreadCount(threadMessages, auth.session),
      };
    }).sort((left, right) => (
      (right.latestMessage?.createdAt ?? right.updatedAt).localeCompare(left.latestMessage?.createdAt ?? left.updatedAt)
      || left.name.localeCompare(right.name)
    ));

    const summary = new URL(request.url).searchParams.get("summary") === "1";
    return NextResponse.json({
      currentUser: {
        id: auth.session.userId,
        name: auth.session.name,
        role: auth.session.role === "admin" ? "admin" : "worker",
      },
      directs,
      groups,
      messages: summary ? [] : visibleMessages,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Staff Work chat GET error:", error);
    return NextResponse.json({ error: "Staff Work chats could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = requireStaffWorkChatSession(request);
  if (auth.error) return auth.error;
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Chat messages must come from this application." }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.toLocaleLowerCase().includes("multipart/form-data")) {
    return NextResponse.json({ error: "Submit the message using the chat form." }, { status: 400 });
  }

  let savedAttachment: Awaited<ReturnType<typeof storeStaffWorkChatAttachment>> | undefined;
  try {
    const formData = await request.formData();
    const users = readInstallationUsers();
    const staffUsers = activeStaff(users);
    const sender = users.find((user) => (
      user.id === auth.session.userId && user.active && !user.archivedAt
    ));
    if (!sender) return NextResponse.json({ error: "Your active account could not be verified." }, { status: 401 });

    const threadType = formData.get("threadType") === "group" ? "group" : "direct";
    let threadId: string;
    let staffId: string | undefined;
    let groupId: string | undefined;
    let participantAId: string | undefined;
    let participantBId: string | undefined;
    let assignedWorkerIds: string[] = [];
    if (threadType === "group") {
      groupId = String(formData.get("groupId") ?? "");
      const group = readRecords<StaffWorkChatGroup>("work-management-groups.json")
        .find((item) => item.id === groupId);
      if (!group || !accessibleGroup(group, auth.session)) {
        return NextResponse.json({ error: "You are not a member of this group." }, { status: 403 });
      }
      threadId = groupThreadId(group.id);
      assignedWorkerIds = staffUsers.filter((user) => group.memberIds.includes(user.id)).map((user) => user.id);
    } else {
      const legacyStaffId = String(formData.get("staffId") ?? "");
      const participantId = String(formData.get("participantId") ?? (legacyStaffId
        || (auth.session.role === "worker" ? STAFF_WORK_ADMIN_ID : "")));
      if (!participantId || !directPartnerIsAccessible(participantId, auth.session, staffUsers)) {
        return NextResponse.json({ error: "Choose an active Staff or Admin conversation." }, { status: 403 });
      }
      participantAId = [chatParticipantId(auth.session.role, auth.session.userId), participantId]
        .sort((a, b) => a.localeCompare(b))[0];
      participantBId = [chatParticipantId(auth.session.role, auth.session.userId), participantId]
        .sort((a, b) => a.localeCompare(b))[1];
      threadId = directChatThreadId(participantAId, participantBId);
      if (participantAId === STAFF_WORK_ADMIN_ID) staffId = participantBId;
      else if (participantBId === STAFF_WORK_ADMIN_ID) staffId = participantAId;
      if (staffId) assignedWorkerIds = staffUsers.filter((user) => user.id === staffId).map((user) => user.id);
    }

    const text = String(formData.get("text") ?? "").trim();
    const workTag = String(formData.get("workTag") ?? "").trim();
    const rawStatus = String(formData.get("status") ?? "");
    const rawAddToToday = formData.get("addToToday");
    if (rawAddToToday !== null && rawAddToToday !== "true" && rawAddToToday !== "false") {
      return NextResponse.json({ error: "Choose whether to add this work to today's checklist." }, { status: 400 });
    }
    const addToToday = rawAddToToday === "true";
    if (addToToday && sender.role !== "admin") {
      return NextResponse.json({ error: "Only Admin can assign checklist items." }, { status: 403 });
    }
    if (text.length > 5000) return NextResponse.json({ error: "Messages must be 5,000 characters or fewer." }, { status: 400 });
    if (workTag.length > 80) return NextResponse.json({ error: "Work tags must be 80 characters or fewer." }, { status: 400 });
    if (rawStatus && (sender.role !== "worker" || (rawStatus !== "In Progress" && rawStatus !== "Completed"))) {
      return NextResponse.json({ error: "Choose a valid Staff status." }, { status: 400 });
    }

    const rawDurationValue = formData.get("durationSeconds");
    if (rawDurationValue !== null && typeof rawDurationValue !== "string") {
      return NextResponse.json({ error: "Enter a valid voice note duration." }, { status: 400 });
    }
    const rawDuration = rawDurationValue?.trim() ?? "";
    const durationSeconds = rawDuration ? Number(rawDuration) : undefined;
    if (rawDuration && (!Number.isInteger(durationSeconds) || Number(durationSeconds) < 1 || Number(durationSeconds) > 3600)) {
      return NextResponse.json({ error: "Voice notes must be between 1 second and 60 minutes." }, { status: 400 });
    }

    const fileValue = formData.get("file");
    if (fileValue !== null && typeof fileValue !== "string") {
      const isAudio = fileValue.type.split(";")[0].trim().toLocaleLowerCase().startsWith("audio/");
      if (isAudio !== (durationSeconds !== undefined)) {
        return NextResponse.json({ error: "Include a duration for voice notes only." }, { status: 400 });
      }
      savedAttachment = await storeStaffWorkChatAttachment(fileValue);
      if (durationSeconds !== undefined) savedAttachment = { ...savedAttachment, durationSeconds };
    } else if (typeof fileValue === "string" && fileValue) {
      return NextResponse.json({ error: "Choose a valid attachment." }, { status: 400 });
    } else if (durationSeconds !== undefined) {
      return NextResponse.json({ error: "Attach an audio file for the voice note duration." }, { status: 400 });
    }
    if (!text && !savedAttachment) {
      return NextResponse.json({ error: "Enter a message or attach a file." }, { status: 400 });
    }
    const workPoints = addToToday ? splitWorkPoints(text) : [];
    if (addToToday && !workPoints.length) {
      return NextResponse.json({ error: "Enter one or more work points to add to today's checklist." }, { status: 400 });
    }
    if (workPoints.some((point) => point.length > 180)) {
      return NextResponse.json({ error: "Each checklist item must be 180 characters or fewer." }, { status: 400 });
    }
    if (addToToday && !assignedWorkerIds.length) {
      return NextResponse.json({ error: "Choose a Staff member or group with active Staff members to assign checklist items." }, { status: 400 });
    }

    const createdAt = new Date().toISOString();
    const message: StaffWorkChatMessage = {
      id: randomUUID(),
      ...(staffId ? { staffId } : {}),
      threadId,
      threadType,
      ...(participantAId && participantBId ? { participantAId, participantBId } : {}),
      ...(groupId ? { groupId } : {}),
      senderId: auth.session.userId,
      senderName: sender.role === "admin" ? "Admin" : sender.name,
      senderRole: sender.role === "admin" ? "admin" : "staff",
      text,
      workTag,
      status: sender.role === "worker" ? rawStatus as StaffWorkChatStatus | "" : "",
      ...(savedAttachment ? { attachment: savedAttachment } : {}),
      createdAt,
      readBy: [chatParticipantId(auth.session.role, auth.session.userId)],
      adminReadAt: sender.role === "admin" ? createdAt : null,
    };
    const messages = readRecords<StaffWorkChatMessage>("staff-work-chat.json");
    const nextMessages = [...messages, message];
    const checklistItems = readRecords<WorkChecklistItem>("work-management-checklist.json");
    const assignedDate = indiaDate(new Date(createdAt));
    const newChecklistItems: WorkChecklistItem[] = assignedWorkerIds.flatMap((workerId) => {
      const worker = staffUsers.find((user) => user.id === workerId);
      return worker ? workPoints.map((title) => ({
        id: randomUUID(),
        staffId: worker.id,
        staffName: worker.name,
        title,
        assignedDate,
        status: "pending" as const,
        completedAt: null,
      })) : [];
    });
    const previousGroups = groupId ? readRecords<StaffWorkChatGroup>("work-management-groups.json") : undefined;
    const nextGroups = previousGroups?.map((group) => (
        group.id === groupId ? { ...group, updatedAt: createdAt } : group
    ));
    try {
      if (nextGroups) writeRecords("work-management-groups.json", nextGroups);
      writeRecords("staff-work-chat.json", nextMessages);
      if (newChecklistItems.length) {
        writeRecords("work-management-checklist.json", [...checklistItems, ...newChecklistItems]);
      }
    } catch (saveError) {
      if (previousGroups) {
        try {
          writeRecords("work-management-groups.json", previousGroups);
        } catch (rollbackError) {
          console.error("Staff Work group rollback error:", rollbackError);
        }
      }
      try {
        writeRecords("staff-work-chat.json", messages);
      } catch (rollbackError) {
        console.error("Staff Work message rollback error:", rollbackError);
      }
      if (newChecklistItems.length) {
        try {
          writeRecords("work-management-checklist.json", checklistItems);
        } catch (rollbackError) {
          console.error("Staff Work checklist rollback error:", rollbackError);
        }
      }
      throw saveError;
    }
    return NextResponse.json({ message }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (savedAttachment) {
      try {
        await removeStaffWorkChatAttachment(savedAttachment.storageKey);
      } catch (cleanupError) {
        console.error("Staff Work chat attachment cleanup error:", cleanupError);
      }
    }
    if (error instanceof StaffWorkChatAttachmentError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("Staff Work chat POST error:", error);
    return NextResponse.json({ error: "The chat message could not be sent." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = requireStaffWorkChatSession(request);
  if (auth.error) return auth.error;
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Chat changes must come from this application." }, { status: 403 });
  }
  try {
    const body: unknown = await request.json();
    if (!isObject(body) || body.action !== "mark-read") {
      return NextResponse.json({ error: "Enter valid chat read details." }, { status: 400 });
    }

    const users = readInstallationUsers();
    const staffUsers = activeStaff(users);
    let threadId = "";
    let groupId = "";
    if (body.threadType === "group" && (typeof body.groupId === "string" || typeof body.threadId === "string")) {
      const requestedThreadId = typeof body.threadId === "string" ? body.threadId : "";
      const requestedGroupId = typeof body.groupId === "string"
        ? body.groupId
        : requestedThreadId.startsWith("group:") ? requestedThreadId.slice("group:".length) : "";
      const group = readRecords<StaffWorkChatGroup>("work-management-groups.json")
        .find((item) => item.id === requestedGroupId);
      if (!group || !accessibleGroup(group, auth.session)) {
        return NextResponse.json({ error: "You are not a member of this group." }, { status: 403 });
      }
      groupId = group.id;
      threadId = groupThreadId(group.id);
    } else if (body.threadType === "direct" && typeof body.threadId === "string") {
      const availableThread = directThreadsForUser(auth.session, staffUsers, normalizedMessages(
        users.find((user) => user.role === "admin" && user.active && !user.archivedAt)?.id ?? auth.session.userId,
      )).find((thread) => thread.threadId === body.threadId);
      if (!availableThread) return NextResponse.json({ error: "This conversation is not available." }, { status: 403 });
      threadId = availableThread.threadId;
    } else if (body.threadType === "direct" && typeof body.participantId === "string"
      && directPartnerIsAccessible(body.participantId, auth.session, staffUsers)) {
      threadId = directChatThreadId(
        chatParticipantId(auth.session.role, auth.session.userId),
        body.participantId,
      );
    } else if (auth.session.role === "admin" && typeof body.staffId === "string" && body.staffId
      && staffUsers.some((user) => user.id === body.staffId)) {
      threadId = directChatThreadId(STAFF_WORK_ADMIN_ID, body.staffId);
    } else {
      return NextResponse.json({ error: "Choose a valid conversation." }, { status: 400 });
    }

    const messages = readRecords<StaffWorkChatMessage>("staff-work-chat.json");
    const activeAdminId = users.find((user) => user.role === "admin" && user.active && !user.archivedAt)?.id
      ?? auth.session.userId;
    const readAt = new Date().toISOString();
    let changed = false;
    const updated = messages.map((rawMessage) => {
      const message = normalizeChatMessage(rawMessage, activeAdminId);
      if (message.threadId !== threadId || message.senderId === auth.session.userId
        || (groupId && message.groupId !== groupId)) return rawMessage;
      if (isChatMessageReadBy(message, chatParticipantId(auth.session.role, auth.session.userId))) return rawMessage;
      changed = true;
      return markChatMessageRead(message, chatParticipantId(auth.session.role, auth.session.userId), readAt);
    });
    if (changed) writeRecords("staff-work-chat.json", updated);
    return NextResponse.json({ threadId, updated: changed }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Staff Work chat PATCH error:", error);
    return NextResponse.json({ error: "The conversation could not be marked as read." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const auth = requireStaffWorkChatSession(request);
  if (auth.error) return auth.error;
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Chat changes must come from this application." }, { status: 403 });
  }
  try {
    const body: unknown = await request.json();
    if (!isObject(body)) return NextResponse.json({ error: "Enter valid chat deletion details." }, { status: 400 });

    const users = readInstallationUsers();
    const activeAdminId = users.find((user) => user.role === "admin" && user.active && !user.archivedAt)?.id
      ?? auth.session.userId;
    const messages = readRecords<StaffWorkChatMessage>("staff-work-chat.json");
    if (body.action === "clear-thread" || body.action === "clear-direct") {
      if (auth.session.role !== "admin") {
        return NextResponse.json({ error: "Administrator access is required to clear direct chats." }, { status: 403 });
      }
      const staffId = typeof body.participantId === "string" ? body.participantId : body.staffId;
      if (typeof staffId !== "string" || !activeStaff(users).some((user) => user.id === staffId)) {
        return NextResponse.json({ error: "Select an active Staff conversation." }, { status: 404 });
      }
      const threadId = directChatThreadId(STAFF_WORK_ADMIN_ID, staffId);
      const normalized = messages.map((message) => normalizeChatMessage(message, activeAdminId));
      const removedMessages = normalized.filter((message) => message.threadId === threadId);
      const remainingMessages = normalized.filter((message) => message.threadId !== threadId);
      writeRecords("staff-work-chat.json", remainingMessages);
      const warning = await removeUnusedAttachments(removedMessages, remainingMessages);
      return NextResponse.json({
        threadId,
        deletedCount: removedMessages.length,
        ...(warning ? { warning } : {}),
      }, { headers: { "Cache-Control": "no-store" } });
    }

    if (body.action === "clear-group") {
      if (auth.session.role !== "admin") {
        return NextResponse.json({ error: "Administrator access is required to clear group chats." }, { status: 403 });
      }
      if (typeof body.groupId !== "string" || !readRecords<StaffWorkChatGroup>("work-management-groups.json")
        .some((group) => group.id === body.groupId)) {
        return NextResponse.json({ error: "The group was not found." }, { status: 404 });
      }
      const removedMessages = messages.map((message) => normalizeChatMessage(message, activeAdminId))
        .filter((message) => message.groupId === body.groupId);
      const remainingMessages = messages.filter((message) => (
        normalizeChatMessage(message, activeAdminId).groupId !== body.groupId
      ));
      writeRecords("staff-work-chat.json", remainingMessages);
      const warning = await removeUnusedAttachments(removedMessages, remainingMessages);
      return NextResponse.json({
        groupId: body.groupId,
        deletedCount: removedMessages.length,
        ...(warning ? { warning } : {}),
      }, { headers: { "Cache-Control": "no-store" } });
    }

    if (body.action !== undefined || typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "A valid chat message ID is required." }, { status: 400 });
    }
    const normalizedMessagesList = messages.map((message) => normalizeChatMessage(message, activeAdminId));
    const message = normalizedMessagesList.find((item) => item.id === body.id);
    if (!message) return NextResponse.json({ error: "The chat message was not found." }, { status: 404 });

    if (auth.session.role !== "admin") {
      const currentParticipantId = chatParticipantId(auth.session.role, auth.session.userId);
      if (message.senderRole !== "staff" || message.senderId !== auth.session.userId) {
        return NextResponse.json({ error: "You can only delete your own messages." }, { status: 403 });
      }
      if (message.threadType === "group") {
        const group = readRecords<StaffWorkChatGroup>("work-management-groups.json")
          .find((item) => item.id === message.groupId);
        if (!group || !group.memberIds.includes(auth.session.userId)) {
          return NextResponse.json({ error: "You are not a member of this group." }, { status: 403 });
        }
      } else if (message.participantAId !== currentParticipantId && message.participantBId !== currentParticipantId) {
        return NextResponse.json({ error: "This message is outside your conversations." }, { status: 403 });
      }
    }

    const remainingMessages = messages.filter((item) => item.id !== body.id);
    writeRecords("staff-work-chat.json", remainingMessages);
    const warning = await removeUnusedAttachments([message], remainingMessages);
    return NextResponse.json({
      id: message.id,
      deleted: true,
      ...(warning ? { warning } : {}),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Staff Work chat DELETE error:", error);
    return NextResponse.json({ error: "The chat message could not be deleted." }, { status: 500 });
  }
}

async function removeUnusedAttachments(
  removedMessages: StaffWorkChatMessage[],
  remainingMessages: StaffWorkChatMessage[],
): Promise<string | undefined> {
  const storageKeys = new Set(removedMessages.flatMap((message) => (
    message.attachment ? [message.attachment.storageKey] : []
  )));
  let cleanupFailed = false;
  for (const storageKey of storageKeys) {
    if (remainingMessages.some((message) => message.attachment?.storageKey === storageKey)) continue;
    try {
      await removeStaffWorkChatAttachment(storageKey);
    } catch (error) {
      console.error("Staff Work chat attachment cleanup error:", error);
      cleanupFailed = true;
    }
  }
  return cleanupFailed ? "Messages were deleted, but one or more unused attachments could not be removed." : undefined;
}
