"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import type {
  StaffWorkChatData,
  StaffWorkChatGroup,
  StaffWorkChatGroupThread,
  StaffWorkChatMessage,
} from "@/lib/types/staff-work-chat";
import type { WorkChecklistItem, WorkChecklistResponse } from "@/lib/types/work-management-checklist";
import {
  checklistIsOverdue,
  checklistOverdueDays,
  formatChecklistReminder,
  indiaDate,
  suggestWorkChecklist,
} from "@/lib/work-management-checklist";

const emptyData: StaffWorkChatData = {
  currentUser: { id: "", name: "", role: "worker" },
  directs: [],
  groups: [],
  messages: [],
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function responseError(response: Response, fallback: string): Promise<string> {
  const result: unknown = await response.json();
  return isObject(result) && typeof result.error === "string" ? result.error : fallback;
}

async function fetchChatData(): Promise<StaffWorkChatData> {
  const response = await fetch("/api/work-management/chat", { cache: "no-store" });
  if (!response.ok) throw new Error(await responseError(response, "Staff Work chats could not be loaded."));
  const result: unknown = await response.json();
  if (!isObject(result) || !isObject(result.currentUser)
    || !Array.isArray(result.directs) || !Array.isArray(result.groups) || !Array.isArray(result.messages)) {
    throw new Error("Staff Work returned invalid chat data.");
  }
  return result as StaffWorkChatData;
}

function timeLabel(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  const messageDay = date.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  return today === messageDay
    ? date.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short" });
}

function attachmentUrl(message: StaffWorkChatMessage): string {
  return message.attachment
    ? `/api/work-management/chat/attachments/${encodeURIComponent(message.attachment.storageKey)}`
    : "";
}

function latestMessageText(message: StaffWorkChatMessage | null): string {
  if (!message) return "No messages yet";
  if (message.text) return message.text;
  if (!message.attachment) return "Message";
  return message.attachment.mediaType.startsWith("audio/")
    ? "Voice note"
    : `Attachment: ${message.attachment.fileName}`;
}

function durationLabel(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safeSeconds / 60).toString().padStart(2, "0");
  const remainingSeconds = (safeSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainingSeconds}`;
}

function whatsappReminderUrl(phone: string | undefined, items: WorkChecklistItem[], today: string): string {
  if (!phone || !items.length) return "";
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 10) digits = `91${digits}`;
  else if (digits.length === 11 && digits.startsWith("0")) digits = `91${digits.slice(1)}`;
  if (digits.length < 11 || digits.length > 15) return "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(formatChecklistReminder(items, today))}`;
}

function TrashIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={className}>
      <path d="M4.5 6h11m-9.5 0 .6 10h7.8L15 6M8 6V4h4v2m-3 3v4m2-4v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function WorkManagementPage() {
  const [data, setData] = useState<StaffWorkChatData>(emptyData);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [clearingThreadId, setClearingThreadId] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceDurationSeconds, setVoiceDurationSeconds] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedThreadIdState, setSelectedThreadId] = useState("");
  const [staffSearch, setStaffSearch] = useState("");
  const [messageSearch, setMessageSearch] = useState("");
  const [text, setText] = useState("");
  const [workTag, setWorkTag] = useState("");
  const [status, setStatus] = useState("");
  const [attachment, setAttachment] = useState<File | null>(null);
  const [showThread, setShowThread] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupMembers, setNewGroupMembers] = useState<string[]>([]);
  const [managingGroupId, setManagingGroupId] = useState("");
  const [manageGroupName, setManageGroupName] = useState("");
  const [manageGroupMembers, setManageGroupMembers] = useState<string[]>([]);
  const [savingGroup, setSavingGroup] = useState(false);
  const [checklist, setChecklist] = useState<WorkChecklistResponse | null>(null);
  const [checklistError, setChecklistError] = useState("");
  const [checklistBusyId, setChecklistBusyId] = useState("");
  const [showPendingBoard, setShowPendingBoard] = useState(false);
  const [checklistOverride, setChecklistOverride] = useState<{ threadId: string; text: string; workTag: string; value: boolean } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingStartedAtRef = useRef(0);
  const discardRecordingRef = useRef(false);
  const sendRecordingRef = useRef(false);
  const mountedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const isAdmin = data.currentUser.role === "admin";

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      discardRecordingRef.current = true;
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") recorder.stop();
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!isRecording) return;
    const intervalId = window.setInterval(() => {
      setRecordingSeconds(Math.floor((Date.now() - recordingStartedAtRef.current) / 1000));
    }, 250);
    return () => window.clearInterval(intervalId);
  }, [isRecording]);

  const loadChat = useCallback(async () => {
    try {
      setData(await fetchChatData());
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Staff Work chats could not be loaded.");
    }
  }, []);

  const loadChecklist = useCallback(async () => {
    try {
      const response = await fetch("/api/work-management/checklist", { cache: "no-store" });
      if (!response.ok) throw new Error(await responseError(response, "Work checklist could not be loaded."));
      const result: unknown = await response.json();
      if (!isObject(result) || !Array.isArray(result.items) || typeof result.today !== "string"
        || typeof result.pendingCount !== "number" || !isObject(result.staffPhones)) {
        throw new Error("Work checklist returned invalid data.");
      }
      setChecklist(result as WorkChecklistResponse);
      setChecklistError("");
    } catch (loadError) {
      setChecklistError(loadError instanceof Error ? loadError.message : "Work checklist could not be loaded.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchChatData()
      .then((result) => {
        if (active) {
          setData(result);
          setSelectedThreadId((current) => current || result.directs[0]?.threadId || result.groups[0]?.threadId || "");
          setError("");
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Staff Work chats could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const checklistTimeoutId = window.setTimeout(() => { void loadChecklist(); }, 0);
    const intervalId = window.setInterval(() => {
      void loadChat();
      void loadChecklist();
    }, 10000);
    return () => {
      active = false;
      window.clearTimeout(checklistTimeoutId);
      window.clearInterval(intervalId);
    };
  }, [loadChat, loadChecklist]);

  const selectedThreadId = (
    data.directs.some((thread) => thread.threadId === selectedThreadIdState)
    || data.groups.some((group) => group.threadId === selectedThreadIdState)
  )
    ? selectedThreadIdState
    : data.directs[0]?.threadId || data.groups[0]?.threadId || "";
  const selectedThreadType = data.groups.some((group) => group.threadId === selectedThreadId) ? "group" : "direct";
  const selectedDirect = data.directs.find((thread) => thread.threadId === selectedThreadId);
  const selectedGroup = data.groups.find((thread) => thread.threadId === selectedThreadId);
  const today = checklist?.today ?? indiaDate();
  const checklistItems = useMemo(() => checklist?.items ?? [], [checklist?.items]);
  const pendingChecklistItems = checklistItems.filter((item) => item.status === "pending");
  const selectedDirectPendingItems = selectedDirect
    ? pendingChecklistItems.filter((item) => item.staffId === selectedDirect.participantId)
    : [];
  const selectedDirectReminderUrl = selectedDirect
    ? whatsappReminderUrl(checklist?.staffPhones[selectedDirect.participantId], selectedDirectPendingItems, today)
    : "";
  const suggestedAddToToday = isAdmin && suggestWorkChecklist(text, workTag);
  const addToToday = checklistOverride?.threadId === selectedThreadId
    && checklistOverride.text === text && checklistOverride.workTag === workTag
    ? checklistOverride.value
    : suggestedAddToToday;
  const checklistByStaff = useMemo(() => {
    const grouped = new Map<string, WorkChecklistItem[]>();
    for (const item of checklistItems) {
      const current = grouped.get(item.staffId) ?? [];
      current.push(item);
      grouped.set(item.staffId, current);
    }
    return [...grouped.entries()]
      .map(([staffId, items]) => ({
        staffId,
        staffName: items[0]?.staffName ?? "Staff",
        items,
        pending: items.filter((item) => item.status === "pending"),
        overdue: items.filter((item) => checklistIsOverdue(item, today)),
        todayPending: items.filter((item) => item.status === "pending" && item.assignedDate === today),
        completedToday: items.filter((item) => (
          item.status === "done" && item.completedAt && indiaDate(new Date(item.completedAt)) === today
        )),
        completedEarlier: items.filter((item) => (
          item.status === "done" && (!item.completedAt || indiaDate(new Date(item.completedAt)) !== today)
        )),
      }))
      .filter((staff) => staff.pending.length > 0 || staff.completedToday.length > 0 || staff.completedEarlier.length > 0)
      .sort((left, right) => left.staffName.localeCompare(right.staffName));
  }, [checklistItems, today]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      if (window.location.hash === "#pending-board") setShowPendingBoard(true);
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, []);
  const visibleDirects = useMemo(() => {
    const query = staffSearch.trim().toLocaleLowerCase();
    return data.directs.filter((thread) => (
      !query || `${thread.name} ${latestMessageText(thread.latestMessage)}`.toLocaleLowerCase().includes(query)
    ));
  }, [data.directs, staffSearch]);
  const visibleGroups = useMemo(() => {
    const query = staffSearch.trim().toLocaleLowerCase();
    return data.groups.filter((group) => (
      !query || `${group.name} ${latestMessageText(group.latestMessage)}`.toLocaleLowerCase().includes(query)
    ));
  }, [data.groups, staffSearch]);
  const threadMessages = useMemo(() => {
    const query = messageSearch.trim().toLocaleLowerCase();
    return data.messages.filter((item) => item.threadId === selectedThreadId && (
      !query || `${item.text} ${item.senderName} ${item.workTag} ${item.status} ${item.attachment?.fileName ?? ""}`
        .toLocaleLowerCase().includes(query)
    ));
  }, [data.messages, messageSearch, selectedThreadId]);
  const latestThreadMessageId = threadMessages.at(-1)?.id ?? "";

  useEffect(() => {
    if (!selectedThreadId) return;
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/work-management/chat", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "mark-read",
            threadType: selectedThreadType,
            threadId: selectedThreadId,
          }),
        });
        if (!response.ok) throw new Error(await responseError(response, "Messages could not be marked as read."));
        if (!active) return;
        await loadChat();
      } catch (markReadError) {
        if (active) setError(markReadError instanceof Error ? markReadError.message : "Messages could not be marked as read.");
      }
    })();
    return () => { active = false; };
  }, [latestThreadMessageId, loadChat, selectedThreadId, selectedThreadType]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messageSearch, selectedThreadId, threadMessages.length]);

  const postChatMessage = useCallback(async (file?: File, durationSeconds?: number) => {
    if (!selectedThreadId || (!text.trim() && !file)) return;
    setSending(true);
    setError("");
    setMessage("");
    try {
      const formData = new FormData();
      formData.set("threadType", selectedThreadType);
      if (selectedThreadType === "group" && selectedGroup) {
        formData.set("groupId", selectedGroup.id);
      } else if (selectedDirect) {
        formData.set("participantId", selectedDirect.participantId);
      }
      formData.set("text", text.trim());
      formData.set("workTag", workTag.trim());
      formData.set("status", isAdmin ? "" : status);
      formData.set("addToToday", isAdmin && addToToday ? "true" : "false");
      if (file) formData.set("file", file);
      if (durationSeconds) formData.set("durationSeconds", String(durationSeconds));
      const response = await fetch("/api/work-management/chat", { method: "POST", body: formData });
      if (!response.ok) throw new Error(await responseError(response, "The message could not be sent."));
      await Promise.all([loadChat(), loadChecklist()]);
      setText("");
      setWorkTag("");
      setChecklistOverride(null);
      setStatus("");
      setAttachment(null);
      setVoiceDurationSeconds(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setMessage("Message sent.");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "The message could not be sent.");
    } finally {
      setSending(false);
    }
  }, [addToToday, isAdmin, loadChat, loadChecklist, selectedDirect, selectedGroup, selectedThreadId, selectedThreadType, status, text, workTag]);

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isRecording) return;
    await postChatMessage(attachment ?? undefined, voiceDurationSeconds || undefined);
  };

  const startVoiceRecording = async () => {
    setError("");
    setMessage("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Voice recording is not supported in this browser.");
      }
      const supportedTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4;codecs=mp4a.40.2",
        "audio/mp4",
      ];
      const supportsTypeCheck = typeof MediaRecorder.isTypeSupported === "function";
      const mimeType = supportsTypeCheck ? supportedTypes.find((type) => MediaRecorder.isTypeSupported(type)) : undefined;
      if (supportsTypeCheck && !mimeType) throw new Error("This browser does not support WEBM or MP4 voice recording.");

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      recordingStreamRef.current = stream;
      recordingChunksRef.current = [];
      discardRecordingRef.current = false;
      sendRecordingRef.current = false;
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordingChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const shouldDiscard = discardRecordingRef.current;
        const shouldSend = sendRecordingRef.current;
        discardRecordingRef.current = false;
        sendRecordingRef.current = false;
        recorderRef.current = null;
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        if (!mountedRef.current) return;
        setIsRecording(false);

        const duration = Math.max(1, Math.floor((Date.now() - recordingStartedAtRef.current) / 1000));
        setRecordingSeconds(duration);
        const chunks = recordingChunksRef.current;
        recordingChunksRef.current = [];
        if (shouldDiscard) return;

        const recordedType = (recorder.mimeType || chunks[0]?.type || mimeType || "").split(";")[0].trim().toLocaleLowerCase();
        if (recordedType !== "audio/webm" && recordedType !== "audio/mp4") {
          setError("The browser produced an unsupported voice note format.");
          return;
        }
        const blob = new Blob(chunks, { type: recordedType });
        if (!blob.size) {
          setError("The voice recording was empty. Please try again.");
          return;
        }
        const extension = recordedType === "audio/mp4" ? "m4a" : "webm";
        const voiceFile = new File([blob], `voice-note-${Date.now()}.${extension}`, { type: recordedType });
        if (shouldSend) {
          void postChatMessage(voiceFile, duration);
        } else {
          setAttachment(voiceFile);
          setVoiceDurationSeconds(duration);
        }
      };
      recorder.onerror = () => {
        discardRecordingRef.current = true;
        sendRecordingRef.current = false;
        setError("Voice recording failed. Check microphone access and try again.");
        if (recorder.state !== "inactive") recorder.stop();
      };
      recordingStartedAtRef.current = Date.now();
      recorder.start(250);
      setRecordingSeconds(0);
      setIsRecording(true);
    } catch (recordingError) {
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
      recordingStreamRef.current = null;
      setIsRecording(false);
      setError(recordingError instanceof Error ? recordingError.message : "The voice recording could not start.");
    }
  };

  const cancelVoiceRecording = () => {
    discardRecordingRef.current = true;
    sendRecordingRef.current = false;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
      return;
    }
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordingStreamRef.current = null;
    recorderRef.current = null;
    setIsRecording(false);
  };

  const sendVoiceNote = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    sendRecordingRef.current = true;
    recorder.stop();
  };

  const deleteMessage = async (item: StaffWorkChatMessage) => {
    if (!window.confirm("Permanently delete this chat message?")) return;
    setDeletingId(item.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/work-management/chat", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      if (!response.ok) throw new Error(await responseError(response, "The message could not be deleted."));
      const result: unknown = await response.json();
      await loadChat();
      setMessage(isObject(result) && typeof result.warning === "string" ? result.warning : "Message deleted.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "The message could not be deleted.");
    } finally {
      setDeletingId("");
    }
  };

  const clearConversation = async (thread: { threadId: string; participantId?: string; groupId?: string; name: string }) => {
    if (!isAdmin || !window.confirm(`Permanently clear all messages in ${thread.name}?`)) return;
    setClearingThreadId(thread.threadId);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/work-management/chat", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(thread.groupId
          ? { action: "clear-group", groupId: thread.groupId }
          : { action: "clear-direct", participantId: thread.participantId }),
      });
      if (!response.ok) throw new Error(await responseError(response, "The conversation could not be cleared."));
      const result: unknown = await response.json();
      await loadChat();
      setMessage(isObject(result) && typeof result.warning === "string" ? result.warning : `Chat with ${thread.name} cleared.`);
    } catch (clearError) {
      setError(clearError instanceof Error ? clearError.message : "The conversation could not be cleared.");
    } finally {
      setClearingThreadId("");
    }
  };

  const createGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingGroup(true);
    setError("");
    try {
      const response = await fetch("/api/work-management/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newGroupName, memberIds: newGroupMembers }),
      });
      if (!response.ok) throw new Error(await responseError(response, "The group could not be created."));
      const result: unknown = await response.json();
      if (!isObject(result) || !isObject(result.group) || typeof result.group.id !== "string") {
        throw new Error("The new group response was invalid.");
      }
      setShowNewGroup(false);
      setNewGroupName("");
      setNewGroupMembers([]);
      setSelectedThreadId(`group:${result.group.id}`);
      setShowThread(true);
      await loadChat();
      setMessage("Group created.");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "The group could not be created.");
    } finally {
      setSavingGroup(false);
    }
  };

  const openGroupManager = (group: StaffWorkChatGroupThread) => {
    setManagingGroupId(group.id);
    setManageGroupName(group.name);
    setManageGroupMembers(group.memberIds);
  };

  const saveGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingGroup(true);
    setError("");
    try {
      const response = await fetch("/api/work-management/groups", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: managingGroupId, name: manageGroupName, memberIds: manageGroupMembers }),
      });
      if (!response.ok) throw new Error(await responseError(response, "The group could not be updated."));
      setManagingGroupId("");
      await loadChat();
      setMessage("Group updated.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The group could not be updated.");
    } finally {
      setSavingGroup(false);
    }
  };

  const deleteGroup = async (group: StaffWorkChatGroup) => {
    if (!window.confirm(`Permanently delete "${group.name}" and all of its messages?`)) return;
    setSavingGroup(true);
    setError("");
    try {
      const response = await fetch("/api/work-management/groups", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: group.id }),
      });
      if (!response.ok) throw new Error(await responseError(response, "The group could not be deleted."));
      if (selectedThreadId === `group:${group.id}`) setSelectedThreadId("");
      setManagingGroupId("");
      await loadChat();
      setMessage("Group deleted.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "The group could not be deleted.");
    } finally {
      setSavingGroup(false);
    }
  };

  const toggleMember = (members: string[], setMembers: (next: string[]) => void, memberId: string) => {
    setMembers(members.includes(memberId)
      ? members.filter((id) => id !== memberId)
      : [...members, memberId]);
  };

  const toggleChecklistItem = async (item: WorkChecklistItem) => {
    setChecklistBusyId(item.id);
    setChecklistError("");
    try {
      const response = await fetch("/api/work-management/checklist", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, status: item.status === "pending" ? "done" : "pending" }),
      });
      if (!response.ok) throw new Error(await responseError(response, "The checklist item could not be updated."));
      await loadChecklist();
    } catch (updateError) {
      setChecklistError(updateError instanceof Error ? updateError.message : "The checklist item could not be updated.");
    } finally {
      setChecklistBusyId("");
    }
  };

  const workItemsForStaff = (items: WorkChecklistItem[], title: string) => items.length > 0 && (
    <section className="mt-3">
      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">{title}</h4>
      <ul className="mt-1 space-y-1.5">
        {items.map((item) => {
          const overdueDays = checklistOverdueDays(item, today);
          return (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className={item.status === "done" ? "text-slate-500 line-through" : "font-medium text-slate-900"}>{item.title}</span>
                {overdueDays > 0 && (
                  <span className="ml-2 inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                    OVERDUE ({overdueDays === 1 ? "Yesterday" : `${overdueDays} days pending`})
                  </span>
                )}
              </span>
              <button
                type="button"
                disabled={checklistBusyId === item.id}
                onClick={() => void toggleChecklistItem(item)}
                className={`rounded-md px-2.5 py-1 text-xs font-bold disabled:opacity-50 ${item.status === "pending" ? "bg-emerald-600 text-white hover:bg-emerald-700" : "border border-slate-300 text-slate-700 hover:bg-slate-50"}`}
              >
                {checklistBusyId === item.id ? "Saving…" : item.status === "pending" ? "Mark Done" : "Mark Pending"}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );

  const handleComposerKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      formRef.current?.requestSubmit();
    }
  };

  const threadTitle = selectedGroup?.name ?? selectedDirect?.name ?? "Select a conversation";
  const selectedThreadExists = Boolean(selectedGroup || selectedDirect);

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link href={isAdmin ? "/" : "/worker"} className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-slate-600 hover:text-slate-950">← Dashboard</Link>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-700">Team communication</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">Staff Work</h1>
            <p className="mt-1 text-sm text-slate-600">Work instructions and replies in one place.</p>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowNewGroup(true)}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
              >
                + New Group
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowPendingBoard(true)}
                className={`rounded-full px-3 py-1.5 text-xs font-bold ${checklist?.pendingCount ? "bg-rose-100 text-rose-800 hover:bg-rose-200" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
              >
                Pending Work ({checklist?.pendingCount ?? "…"})
              </button>
            )}
            {isAdmin && <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800">Admin workspace</span>}
          </div>
        </header>

        {error && <div role="alert" className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">{error}</div>}
        {checklistError && <div role="alert" className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">{checklistError}</div>}
        {message && <div role="status" className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">{message}</div>}

        {showPendingBoard && isAdmin && (
          <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-8" role="dialog" aria-modal="true" aria-labelledby="pending-board-title">
            <section className="my-auto w-full max-w-5xl rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
              <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-rose-700">Zero-Forget Work Checklist</p>
                  <h2 id="pending-board-title" className="mt-1 text-xl font-bold text-slate-900 sm:text-2xl">Master Pending &amp; Today&apos;s Work Board</h2>
                </div>
                <button type="button" onClick={() => setShowPendingBoard(false)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Close</button>
              </header>
              {checklistError ? (
                <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{checklistError}</p>
              ) : !checklist ? (
                <p className="mt-5 p-4 text-sm text-slate-500">Loading today&apos;s checklist…</p>
              ) : checklistByStaff.length === 0 ? (
                <p className="mt-5 rounded-xl bg-emerald-50 p-5 text-sm font-medium text-emerald-800">No pending work. Today&apos;s completed items will appear here when available.</p>
              ) : (
                <div className="mt-4 max-h-[72vh] space-y-4 overflow-y-auto pr-1">
                  {checklistByStaff.map((staff) => {
                    const reminderUrl = whatsappReminderUrl(checklist?.staffPhones[staff.staffId], staff.pending, today);
                    return (
                      <article key={staff.staffId} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-lg font-bold text-slate-900">{staff.staffName}</h3>
                          {staff.pending.length > 0 && (
                            reminderUrl ? (
                              <a href={reminderUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700">
                                Remind on WhatsApp
                              </a>
                            ) : (
                              <span className="text-xs font-medium text-slate-500">Add a valid phone number to enable WhatsApp reminders.</span>
                            )
                          )}
                        </div>
                        {workItemsForStaff(staff.overdue, "Overdue")}
                        {workItemsForStaff(staff.todayPending, "Today's Pending")}
                        {workItemsForStaff(staff.completedToday, "Completed Today")}
                        {workItemsForStaff(staff.completedEarlier, "Completed Earlier")}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        <section className="grid h-[calc(100vh-190px)] min-h-[520px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:grid-cols-[300px_minmax(0,1fr)]">
          <aside className={`${showThread ? "hidden md:flex" : "flex"} min-h-0 flex-col border-r border-slate-200`}>
            <div className="border-b border-slate-200 p-4">
              <h2 className="text-lg font-bold">Chats</h2>
              <p className="mt-0.5 text-xs text-slate-500">{data.directs.length} direct · {data.groups.length} groups</p>
              <label className="mt-3 block">
                <span className="sr-only">Search chats</span>
                <input
                  value={staffSearch}
                  onChange={(event) => setStaffSearch(event.target.value)}
                  placeholder="Search people, groups, messages"
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
                />
              </label>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {loading && !data.currentUser.id && <p className="p-5 text-sm text-slate-500">Loading Staff Work…</p>}
              <p className="px-4 pb-1 pt-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">Direct messages</p>
              {!loading && visibleDirects.length === 0 && (
                <p className="px-4 py-3 text-sm text-slate-500">
                  {data.directs.length ? "No conversations match your search." : "No active contacts are available."}
                </p>
              )}
              {visibleDirects.map((thread) => (
                <div key={thread.threadId} className={`group flex items-center gap-1 border-b border-slate-100 pr-2 ${selectedThreadId === thread.threadId ? "bg-emerald-50" : "bg-white"}`}>
                  <button
                    type="button"
                    disabled={isRecording || sending}
                    onClick={() => {
                      setSelectedThreadId(thread.threadId);
                      setMessageSearch("");
                      setShowThread(true);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 disabled:opacity-60"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">
                      {thread.name.trim().slice(0, 1).toLocaleUpperCase() || "S"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold text-slate-900">{thread.name}</span>
                        <span className="shrink-0 text-[10px] text-slate-500">{timeLabel(thread.latestMessage?.createdAt)}</span>
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-slate-500">{latestMessageText(thread.latestMessage)}</span>
                        {thread.unreadCount > 0 && (
                          <span aria-label={`${thread.unreadCount} unread messages`} className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[10px] font-bold text-white">
                            {thread.unreadCount}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                  {isAdmin && thread.role === "staff" && (
                    <button
                      type="button"
                      disabled={clearingThreadId === thread.threadId || isRecording || sending}
                      onClick={() => void clearConversation(thread)}
                      title={`Clear chat with ${thread.name}`}
                      aria-label={`Clear chat with ${thread.name}`}
                      className="rounded-md p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
                    >
                      {clearingThreadId === thread.threadId ? <span className="text-[10px]">…</span> : <TrashIcon />}
                    </button>
                  )}
                </div>
              ))}

              <div className="flex items-center justify-between px-4 pb-1 pt-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Groups</p>
                {isAdmin && (
                  <button type="button" onClick={() => setShowNewGroup(true)} className="text-xs font-bold text-emerald-700 hover:underline">
                    + New
                  </button>
                )}
              </div>
              {!loading && visibleGroups.length === 0 && (
                <p className="px-4 py-3 text-sm text-slate-500">{data.groups.length ? "No groups match your search." : "No group chats yet."}</p>
              )}
              {visibleGroups.map((group) => (
                <div key={group.id} className={`group flex items-center gap-1 border-b border-slate-100 pr-2 ${selectedThreadId === group.threadId ? "bg-emerald-50" : "bg-white"}`}>
                  <button
                    type="button"
                    disabled={isRecording || sending}
                    onClick={() => {
                      setSelectedThreadId(group.threadId);
                      setMessageSearch("");
                      setShowThread(true);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 disabled:opacity-60"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-lg text-indigo-800" aria-hidden="true">👥</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold text-slate-900">{group.name}</span>
                        <span className="shrink-0 text-[10px] text-slate-500">{timeLabel(group.latestMessage?.createdAt)}</span>
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-slate-500">{group.memberIds.length} members · {latestMessageText(group.latestMessage)}</span>
                        {group.unreadCount > 0 && (
                          <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[10px] font-bold text-white">{group.unreadCount}</span>
                        )}
                      </span>
                    </span>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => openGroupManager(group)}
                      className="rounded-md px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      aria-label={`Manage ${group.name}`}
                      title="Manage group"
                    >
                      Manage
                    </button>
                  )}
                </div>
              ))}
            </div>
          </aside>

          <section className={`${!showThread ? "hidden md:flex" : "flex"} min-h-0 min-w-0 flex-col bg-[#f7f8f6]`}>
            <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
              <button type="button" onClick={() => setShowThread(false)} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-semibold text-slate-700 md:hidden">
                ← Chats
              </button>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">
                {threadTitle.trim().slice(0, 1).toLocaleUpperCase() || "A"}
              </span>
              <div className="min-w-[130px] flex-1">
                <h2 className="truncate font-bold text-slate-900">{threadTitle}</h2>
                <p className="text-xs text-slate-500">
                  {selectedGroup
                    ? `Group · ${selectedGroup.memberIds.length} Staff members`
                    : selectedDirect?.role === "admin" ? "Direct chat with Admin" : "Direct Staff chat"}
                </p>
              </div>
              {isAdmin && selectedDirect?.role === "staff" && selectedDirectPendingItems.length > 0 && (
                selectedDirectReminderUrl ? (
                  <a href={selectedDirectReminderUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700">
                    Remind on WhatsApp
                  </a>
                ) : (
                  <button type="button" disabled title="Add a valid phone number to this Staff account" className="rounded-lg bg-slate-200 px-3 py-2 text-xs font-bold text-slate-500">
                    Remind on WhatsApp
                  </button>
                )
              )}
              {isAdmin && selectedGroup && (
                <button
                  type="button"
                  onClick={() => openGroupManager(selectedGroup)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Manage Group
                </button>
              )}
              {isAdmin && selectedDirect?.role === "staff" && (
                <button
                  type="button"
                  disabled={clearingThreadId === selectedDirect.threadId || isRecording || sending}
                  onClick={() => void clearConversation(selectedDirect)}
                  className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                >
                  {clearingThreadId === selectedDirect.threadId ? "Clearing…" : "Clear Chat"}
                </button>
              )}
              {isAdmin && selectedGroup && (
                <button
                  type="button"
                  disabled={clearingThreadId === selectedGroup.threadId || isRecording || sending}
                  onClick={() => void clearConversation({
                    threadId: selectedGroup.threadId,
                    groupId: selectedGroup.id,
                    name: selectedGroup.name,
                  })}
                  className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                >
                  {clearingThreadId === selectedGroup.threadId ? "Clearing…" : "Clear Chat"}
                </button>
              )}
              <label className="w-full sm:w-56">
                <span className="sr-only">Search messages in this chat</span>
                <input
                  value={messageSearch}
                  onChange={(event) => setMessageSearch(event.target.value)}
                  disabled={!selectedThreadId}
                  placeholder="Search messages"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 disabled:bg-slate-100"
                />
              </label>
            </header>

            {!selectedThreadId || !selectedThreadExists ? (
              <div className="flex flex-1 items-center justify-center p-8 text-center">
                <div>
                  <p className="font-semibold text-slate-700">Choose a conversation to start chatting.</p>
                  <p className="mt-1 text-sm text-slate-500">Admin, Staff, and your groups are listed on the left.</p>
                </div>
              </div>
            ) : (
              <>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4 sm:px-5">
                  {loading && data.messages.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-500">Loading chat…</p>
                  ) : threadMessages.length === 0 ? (
                    <div className="flex min-h-40 items-center justify-center text-center">
                      <p className="max-w-sm rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-500">
                        {messageSearch ? "No messages match your search." : "No messages yet. Send a work instruction or reply to start the conversation."}
                      </p>
                    </div>
                  ) : threadMessages.map((item) => {
                    const ownMessage = item.senderId === data.currentUser.id;
                    const senderLabel = item.senderRole === "admin"
                      ? "Admin"
                      : item.senderName && item.senderName !== "Admin"
                        ? item.senderName
                        : data.currentUser.name || "Staff";
                    const attachmentHref = attachmentUrl(item);
                    return (
                      <div key={item.id} className={`flex ${ownMessage ? "justify-end" : "justify-start"}`}>
                        <article className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 shadow-sm sm:max-w-[75%] ${ownMessage ? "rounded-br-md bg-emerald-100 text-slate-900" : "rounded-bl-md border border-slate-200 bg-white text-slate-900"}`}>
                          <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-xs font-bold text-slate-700">{senderLabel}</span>
                            {item.workTag && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">{item.workTag}</span>}
                            {item.status && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">{item.status}</span>}
                            <time className="ml-auto text-[10px] text-slate-500">{timeLabel(item.createdAt)}</time>
                            {(isAdmin || (item.senderRole === "staff" && item.senderId === data.currentUser.id)) && (
                              <button
                                type="button"
                                disabled={deletingId === item.id}
                                onClick={() => void deleteMessage(item)}
                                className="rounded p-1 text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                aria-label={`Delete message from ${item.senderRole === "admin" ? "Admin" : item.senderName}`}
                                title="Delete message"
                              >
                                {deletingId === item.id ? <span className="text-[10px]">…</span> : <TrashIcon className="h-3.5 w-3.5" />}
                              </button>
                            )}
                          </div>
                          {item.text && <p className="whitespace-pre-wrap break-words text-sm leading-5">{item.text}</p>}
                          {item.attachment && (
                            <div className={item.text ? "mt-2" : ""}>
                              {item.attachment.mediaType.startsWith("audio/") ? (
                                <div className="max-w-[280px]">
                                  <audio
                                    controls
                                    preload="metadata"
                                    src={attachmentHref}
                                    aria-label="Voice note playback"
                                    className="w-full"
                                  />
                                  <p className="mt-1 text-[10px] text-slate-500">
                                    Voice note · {durationLabel(item.attachment.durationSeconds ?? 0)} · {timeLabel(item.createdAt)}
                                  </p>
                                </div>
                              ) : item.attachment.mediaType.startsWith("image/") ? (
                                <a href={attachmentHref} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg">
                                  <Image
                                    src={attachmentHref}
                                    alt={item.attachment.fileName}
                                    width={360}
                                    height={240}
                                    unoptimized
                                    className="max-h-60 w-auto max-w-full object-contain"
                                  />
                                </a>
                              ) : (
                                <a href={attachmentHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white/70 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-white">
                                  <span aria-hidden="true">▤</span>
                                  <span className="max-w-56 truncate">{item.attachment.fileName}</span>
                                </a>
                              )}
                            </div>
                          )}
                        </article>
                      </div>
                    );
                  })}
                  <div ref={bottomRef} />
                </div>

                <form ref={formRef} onSubmit={sendMessage} className="border-t border-slate-200 bg-white p-3 sm:p-4">
                  {isRecording ? (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p aria-live="polite" className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-600" />
                        Recording voice note
                        <time className="font-mono text-rose-700">{durationLabel(recordingSeconds)}</time>
                      </p>
                      <div className="flex gap-2">
                        <button type="button" onClick={cancelVoiceRecording} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                          Cancel
                        </button>
                        <button type="button" onClick={sendVoiceNote} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-700">
                          Send Voice Note
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {attachment && (
                        <div className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
                          <span className="truncate">
                            {attachment.type.startsWith("audio/") ? `Voice note · ${durationLabel(voiceDurationSeconds)}` : `${attachment.name} · ${(attachment.size / (1024 * 1024)).toFixed(1)} MB`}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setAttachment(null);
                              setVoiceDurationSeconds(0);
                              if (fileInputRef.current) fileInputRef.current.value = "";
                            }}
                            className="font-bold text-rose-700 hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                      <label className="mb-2 block max-w-xs">
                        <span className="sr-only">Optional work tag</span>
                        <input
                          value={workTag}
                          onChange={(event) => {
                            setWorkTag(event.target.value);
                            setChecklistOverride(null);
                          }}
                          maxLength={80}
                          placeholder="Optional work tag"
                          className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs outline-none focus:border-emerald-500"
                        />
                      </label>
                      {isAdmin && (selectedDirect?.role === "staff" || selectedThreadType === "group") && (
                        <label className="mb-2 flex w-fit items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                          <input
                            type="checkbox"
                            checked={addToToday}
                            onChange={(event) => setChecklistOverride({
                              threadId: selectedThreadId,
                              text,
                              workTag,
                              value: event.target.checked,
                            })}
                            className="h-4 w-4 accent-emerald-600"
                          />
                          Add to Today&apos;s Work List
                          {suggestedAddToToday && <span className="font-normal text-emerald-700">· suggested</span>}
                        </label>
                      )}
                      {!isAdmin && selectedThreadType === "direct" && selectedDirect?.role === "admin" && (
                        <label className="mb-2 block max-w-xs">
                          <span className="sr-only">Optional reply status</span>
                          <select value={status} onChange={(event) => setStatus(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-500">
                            <option value="">No status tag</option>
                            <option value="In Progress">In Progress</option>
                            <option value="Completed">Completed</option>
                          </select>
                        </label>
                      )}
                      <div className="flex flex-wrap items-end gap-2">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          className="hidden"
                          onChange={(event) => setAttachment(event.target.files?.[0] ?? null)}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={!selectedThreadExists || sending || isRecording}
                          className="order-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-300 text-lg text-slate-600 hover:bg-slate-50 disabled:opacity-50 sm:order-none"
                          aria-label="Attach a file or photo"
                          title="Attach a file or photo"
                        >
                          +
                        </button>
                        <label className="order-1 min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-auto">
                          <span className="sr-only">Type work instruction or reply</span>
                          <textarea
                            value={text}
                            onChange={(event) => {
                              setText(event.target.value);
                              setChecklistOverride(null);
                            }}
                            onKeyDown={handleComposerKey}
                            maxLength={5000}
                            rows={1}
                            disabled={!selectedThreadExists || sending || isRecording}
                            placeholder="Type work instruction or reply..."
                            className="max-h-28 min-h-10 w-full resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 disabled:bg-slate-100"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => void startVoiceRecording()}
                          disabled={!selectedThreadExists || sending || Boolean(attachment)}
                          className="order-3 inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:order-none"
                          title="Record a voice note"
                        >
                          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                            <rect x="7" y="2.5" width="6" height="10" rx="3" stroke="currentColor" strokeWidth="1.5" />
                            <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5m-3 0h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                          </svg>
                          Record Voice
                        </button>
                        <button
                          type="submit"
                          disabled={!selectedThreadExists || sending || isRecording || (!text.trim() && !attachment)}
                          className="order-4 h-10 shrink-0 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 sm:order-none"
                        >
                          {sending ? "Sending…" : "Send"}
                        </button>
                      </div>
                      <p className="mt-1.5 text-[10px] text-slate-400 sm:pl-12">
                        Enter to send · Shift+Enter for a new line · PDF or image up to 10 MB
                      </p>
                    </>
                  )}
                </form>
              </>
            )}
          </section>
        </section>

        {showNewGroup && isAdmin && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <form onSubmit={createGroup} className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold">Create group chat</h2>
                  <p className="mt-1 text-sm text-slate-500">Choose active Staff members who can see and message this group.</p>
                </div>
                <button type="button" onClick={() => setShowNewGroup(false)} className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100" aria-label="Close">✕</button>
              </div>
              <label className="mt-4 block text-sm font-semibold text-slate-700">
                Group name
                <input
                  required
                  maxLength={80}
                  value={newGroupName}
                  onChange={(event) => setNewGroupName(event.target.value)}
                  placeholder="e.g. LED Site Team"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                />
              </label>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-sm font-semibold">Staff members</span>
                <button
                  type="button"
                  onClick={() => setNewGroupMembers(
                    newGroupMembers.length === data.directs.filter((thread) => thread.role === "staff").length
                      ? []
                      : data.directs.filter((thread) => thread.role === "staff").map((thread) => thread.participantId),
                  )}
                  className="text-xs font-bold text-emerald-700 hover:underline"
                >
                  {newGroupMembers.length === data.directs.filter((thread) => thread.role === "staff").length ? "Clear selection" : "Select All Staff"}
                </button>
              </div>
              <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-slate-200">
                {data.directs.filter((thread) => thread.role === "staff").map((thread) => (
                  <label key={thread.participantId} className="flex items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-0">
                    <input
                      type="checkbox"
                      checked={newGroupMembers.includes(thread.participantId)}
                      onChange={() => toggleMember(newGroupMembers, setNewGroupMembers, thread.participantId)}
                      className="h-4 w-4 accent-emerald-600"
                    />
                    <span className="text-sm">{thread.name}</span>
                  </label>
                ))}
                {!data.directs.some((thread) => thread.role === "staff") && (
                  <p className="p-4 text-sm text-slate-500">No active Staff accounts are available.</p>
                )}
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setShowNewGroup(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button>
                <button type="submit" disabled={savingGroup || !newGroupMembers.length} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                  {savingGroup ? "Creating…" : "Create Group"}
                </button>
              </div>
            </form>
          </div>
        )}

        {managingGroupId && isAdmin && (() => {
          const group = data.groups.find((item) => item.id === managingGroupId);
          if (!group) return null;
          const activeStaff = data.directs.filter((thread) => thread.role === "staff");
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
              <form onSubmit={saveGroup} className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold">Manage group</h2>
                    <p className="mt-1 text-sm text-slate-500">Rename the group or update its Staff members.</p>
                  </div>
                  <button type="button" onClick={() => setManagingGroupId("")} className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100" aria-label="Close">✕</button>
                </div>
                <label className="mt-4 block text-sm font-semibold text-slate-700">
                  Group name
                  <input
                    required
                    maxLength={80}
                    value={manageGroupName}
                    onChange={(event) => setManageGroupName(event.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                  />
                </label>
                <div className="mt-4 max-h-56 overflow-y-auto rounded-lg border border-slate-200">
                  {activeStaff.map((thread) => (
                    <label key={thread.participantId} className="flex items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-0">
                      <input
                        type="checkbox"
                        checked={manageGroupMembers.includes(thread.participantId)}
                        onChange={() => toggleMember(manageGroupMembers, setManageGroupMembers, thread.participantId)}
                        className="h-4 w-4 accent-emerald-600"
                      />
                      <span className="text-sm">{thread.name}</span>
                    </label>
                  ))}
                </div>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void deleteGroup(group)}
                    disabled={savingGroup}
                    className="rounded-lg border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    Delete Group
                  </button>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setManagingGroupId("")} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button>
                    <button type="submit" disabled={savingGroup || !manageGroupMembers.length} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                      {savingGroup ? "Saving…" : "Save Changes"}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          );
        })()}
      </div>
    </main>
  );
}
