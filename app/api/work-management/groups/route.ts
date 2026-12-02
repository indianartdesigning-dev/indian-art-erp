import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { isSameOriginRequest, readInstallationUsers } from "@/lib/installation-auth";
import { removeStaffWorkChatAttachment } from "@/lib/staff-work-chat-storage";
import { requireStaffWorkChatSession } from "@/lib/work-management-auth";
import type { InstallationUser } from "@/lib/types/installation-user";
import type { StaffWorkChatGroup, StaffWorkChatMessage } from "@/lib/types/staff-work-chat";
import { normalizeChatMessage } from "@/lib/staff-work-chat-utils";

type GroupInput = Record<string, unknown>;

function isObject(value: unknown): value is GroupInput {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function activeStaff(users: InstallationUser[]) {
  return users.filter((user) => user.role === "worker" && user.active && !user.archivedAt);
}

function validatedMembers(value: unknown, users: InstallationUser[]): string[] | null {
  if (!Array.isArray(value) || !value.every((memberId) => typeof memberId === "string")) return null;
  const memberIds = [...new Set(value)];
  const activeIds = new Set(activeStaff(users).map((user) => user.id));
  return memberIds.every((memberId) => activeIds.has(memberId)) ? memberIds : null;
}

function validName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length > 0 && name.length <= 80 ? name : null;
}

export async function POST(request: Request) {
  const auth = requireStaffWorkChatSession(request);
  if (auth.error) return auth.error;
  if (auth.session.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required to create groups." }, { status: 403 });
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Group changes must come from this application." }, { status: 403 });
  }
  try {
    const body: unknown = await request.json();
    if (!isObject(body)) return NextResponse.json({ error: "Enter valid group details." }, { status: 400 });
    const name = validName(body.name);
    const users = readInstallationUsers();
    const memberIds = validatedMembers(body.memberIds, users);
    if (!name) return NextResponse.json({ error: "Group names must be 1-80 characters." }, { status: 400 });
    if (!memberIds?.length) return NextResponse.json({ error: "Select at least one active Staff member." }, { status: 400 });

    const now = new Date().toISOString();
    const group: StaffWorkChatGroup = {
      id: randomUUID(),
      name,
      memberIds,
      createdBy: auth.session.userId,
      createdAt: now,
      updatedAt: now,
    };
    const groups = readRecords<StaffWorkChatGroup>("work-management-groups.json");
    groups.push(group);
    writeRecords("work-management-groups.json", groups);
    return NextResponse.json({ group }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Staff Work groups POST error:", error);
    return NextResponse.json({ error: "The group could not be created." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = requireStaffWorkChatSession(request);
  if (auth.error) return auth.error;
  if (auth.session.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required to manage groups." }, { status: 403 });
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Group changes must come from this application." }, { status: 403 });
  }
  try {
    const body: unknown = await request.json();
    if (!isObject(body) || typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "Choose a valid group." }, { status: 400 });
    }
    const name = validName(body.name);
    const memberIds = validatedMembers(body.memberIds, readInstallationUsers());
    if (!name) return NextResponse.json({ error: "Group names must be 1-80 characters." }, { status: 400 });
    if (!memberIds?.length) return NextResponse.json({ error: "Select at least one active Staff member." }, { status: 400 });

    const groups = readRecords<StaffWorkChatGroup>("work-management-groups.json");
    const group = groups.find((item) => item.id === body.id);
    if (!group) return NextResponse.json({ error: "The group was not found." }, { status: 404 });
    const updatedGroup = { ...group, name, memberIds, updatedAt: new Date().toISOString() };
    writeRecords("work-management-groups.json", groups.map((item) => (
      item.id === updatedGroup.id ? updatedGroup : item
    )));
    return NextResponse.json({ group: updatedGroup }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Staff Work groups PATCH error:", error);
    return NextResponse.json({ error: "The group could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const auth = requireStaffWorkChatSession(request);
  if (auth.error) return auth.error;
  if (auth.session.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required to delete groups." }, { status: 403 });
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Group changes must come from this application." }, { status: 403 });
  }
  try {
    const body: unknown = await request.json();
    if (!isObject(body) || typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "Choose a valid group." }, { status: 400 });
    }
    const groups = readRecords<StaffWorkChatGroup>("work-management-groups.json");
    if (!groups.some((group) => group.id === body.id)) {
      return NextResponse.json({ error: "The group was not found." }, { status: 404 });
    }

    const messages = readRecords<StaffWorkChatMessage>("staff-work-chat.json");
    const activeAdminId = readInstallationUsers().find((user) => (
      user.role === "admin" && user.active && !user.archivedAt
    ))?.id ?? auth.session.userId;
    const removedMessages = messages
      .map((message) => normalizeChatMessage(message, activeAdminId))
      .filter((message) => message.groupId === body.id);
    const remainingMessages = messages.filter((message) => (
      normalizeChatMessage(message, activeAdminId).groupId !== body.id
    ));

    writeRecords("work-management-groups.json", groups.filter((group) => group.id !== body.id));
    writeRecords("staff-work-chat.json", remainingMessages);
    const warning = await cleanupAttachments(removedMessages, remainingMessages);
    return NextResponse.json({
      id: body.id,
      deleted: true,
      deletedMessages: removedMessages.length,
      ...(warning ? { warning } : {}),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Staff Work groups DELETE error:", error);
    return NextResponse.json({ error: "The group could not be deleted." }, { status: 500 });
  }
}

async function cleanupAttachments(
  removedMessages: StaffWorkChatMessage[],
  remainingMessages: StaffWorkChatMessage[],
): Promise<string | undefined> {
  const storageKeys = new Set(removedMessages.flatMap((message) => (
    message.attachment ? [message.attachment.storageKey] : []
  )));
  let failed = false;
  for (const storageKey of storageKeys) {
    if (remainingMessages.some((message) => message.attachment?.storageKey === storageKey)) continue;
    try {
      await removeStaffWorkChatAttachment(storageKey);
    } catch (error) {
      console.error("Staff Work group attachment cleanup error:", error);
      failed = true;
    }
  }
  return failed ? "The group was deleted, but one or more attachments could not be removed." : undefined;
}
