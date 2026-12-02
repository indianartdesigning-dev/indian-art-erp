import type { WorkChecklistItem } from "@/lib/types/work-management-checklist";

const pointPrefix = /^(?:\d+\s*[-.)]|[-*•])\s*/;
const numberedPointPrefix = /^\d+\s*[-.)]\s*\S/;

export function indiaDate(value = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function splitWorkPoints(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(pointPrefix, "").trim())
    .filter(Boolean);
}

export function hasNumberedWorkPoints(text: string): boolean {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.length > 0 && lines.some((line) => numberedPointPrefix.test(line));
}

export function suggestWorkChecklist(text: string, workTag: string): boolean {
  return workTag.toLocaleLowerCase().includes("working today") || hasNumberedWorkPoints(text);
}

export function checklistOverdueDays(item: WorkChecklistItem, today = indiaDate()): number {
  if (item.status !== "pending" || item.assignedDate >= today) return 0;
  const assigned = Date.parse(`${item.assignedDate}T00:00:00Z`);
  const current = Date.parse(`${today}T00:00:00Z`);
  return Math.floor((current - assigned) / 86_400_000);
}

export function checklistIsOverdue(item: WorkChecklistItem, today = indiaDate()): boolean {
  return checklistOverdueDays(item, today) > 0;
}

export function formatChecklistReminder(items: WorkChecklistItem[], today = indiaDate()): string {
  const lines = items.map((item) => {
    const days = checklistOverdueDays(item, today);
    const age = days > 0 ? ` (Overdue · ${days} day${days === 1 ? "" : "s"} pending)` : " (Pending today)";
    return `• ${item.title}${age}`;
  });
  return [
    "Namaste! Admin reminder: please complete these pending work items:",
    ...lines,
    "कृपया पूरा होने पर Staff Work में Done mark करें। Thank you.",
  ].join("\n");
}
