export type StaffWorkChatStatus = "In Progress" | "Completed";

export type StaffWorkChatAttachment = {
  fileName: string;
  mediaType: string;
  size: number;
  storageKey: string;
  durationSeconds?: number;
};

export type StaffWorkChatMessage = {
  id: string;
  staffId?: string;
  threadId?: string;
  threadType?: "direct" | "group";
  participantAId?: string;
  participantBId?: string;
  groupId?: string;
  senderId: string;
  senderName: string;
  senderRole: "admin" | "staff";
  text: string;
  workTag: string;
  status: StaffWorkChatStatus | "";
  attachment?: StaffWorkChatAttachment;
  createdAt: string;
  readBy?: string[];
  adminReadAt?: string | null;
};

export type StaffWorkChatThread = {
  threadId: string;
  participantId: string;
  name: string;
  role: "admin" | "staff";
  latestMessage: StaffWorkChatMessage | null;
  unreadCount: number;
};

export type StaffWorkChatGroup = {
  id: string;
  name: string;
  memberIds: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type StaffWorkChatGroupThread = StaffWorkChatGroup & {
  threadId: string;
  latestMessage: StaffWorkChatMessage | null;
  unreadCount: number;
};

export type StaffWorkChatData = {
  currentUser: { id: string; name: string; role: "admin" | "worker" };
  directs: StaffWorkChatThread[];
  groups: StaffWorkChatGroupThread[];
  messages: StaffWorkChatMessage[];
};
