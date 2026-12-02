import { readRecords, writeRecords } from "@/lib/accounting-store";
import { companyForMessage } from "@/lib/jarvis-financial-summary";
import type { BossMeeting, BossMeetingAlert } from "@/lib/types/boss-meetings";

const meetingStoreFile = "boss-meetings.json";

export function readBossMeetings(): BossMeeting[] {
  try {
    const meetings = readRecords<BossMeeting>(meetingStoreFile);
    if (!meetings.length) writeRecords(meetingStoreFile, []);
    return meetings;
  } catch (error) {
    const invalidStore = error instanceof SyntaxError
      || (error instanceof Error && error.message === `${meetingStoreFile} must contain a JSON array.`);
    if (!invalidStore) throw error;
    console.error("Boss Meetings storage is invalid; initializing an empty meeting list.", error);
    writeRecords(meetingStoreFile, []);
    return [];
  }
}

function indiaDate(now = new Date(), offsetDays = 0) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
  const date = new Date(Date.UTC(part("year"), part("month") - 1, part("day") + offsetDays));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function meetingStart(meeting: BossMeeting) {
  return new Date(`${meeting.meetingDate}T${meeting.startTime}:00+05:30`).getTime();
}

export function bossMeetingAlerts(meetings: BossMeeting[], now = new Date()): BossMeetingAlert[] {
  const nowMs = now.getTime();
  const tomorrow = indiaDate(now, 1);
  return meetings.flatMap((meeting) => {
    if (!["Scheduled", "Rescheduled"].includes(meeting.status)) return [];
    const start = meetingStart(meeting);
    if (!Number.isFinite(start) || start <= nowMs) return [];
    const startsInMinutes = Math.ceil((start - nowMs) / 60_000);
    const leadMinutes = Math.max(0, Number(meeting.alertLeadMinutes) || 0);
    const isTomorrow = meeting.meetingDate === tomorrow;
    const withinLead = leadMinutes > 0 && startsInMinutes <= leadMinutes;
    const isSoon = startsInMinutes <= 120;
    if (!isTomorrow && !withinLead && !isSoon) return [];
    const kind: BossMeetingAlert["kind"] = isTomorrow ? "tomorrow" : withinLead ? "lead-time" : "soon";
    return [{
      meeting,
      kind,
      startsInMinutes,
    }];
  }).sort((left, right) => meetingStart(left.meeting) - meetingStart(right.meeting));
}

function formatTime(start: string, end: string) {
  return end ? `${start}–${end}` : start;
}

function meetingLine(meeting: BossMeeting) {
  const location = meeting.location || meeting.site || meeting.meetingLink;
  const details = [
    `${meeting.meetingDate} · ${formatTime(meeting.startTime, meeting.endTime)}`,
    meeting.mode,
    location,
    meeting.clientName ? `Client: ${meeting.clientName}` : "",
    meeting.attendees.length ? `Attendees: ${meeting.attendees.join(", ")}` : "",
    meeting.agenda ? `Agenda: ${meeting.agenda}` : "",
    `Status: ${meeting.status}`,
    meeting.followUpNotes ? `Follow-up: ${meeting.followUpNotes}` : "",
    meeting.companySnapshot.companyName ? `Company: ${meeting.companySnapshot.companyName}` : "",
  ].filter(Boolean);
  return `• ${meeting.title} — ${details.join(" · ")}`;
}

export function bossMeetingReadAnswer(message: string) {
  const query = message.normalize("NFKC").toLocaleLowerCase();
  const meetingTopic = /\b(?:boss\s+)?meetings?\b|\bcalendar\b|\bbaithak\b|बैठक|मीटिंग/iu.test(query);
  const reminderTopic = /\b(?:alerts?|reminders?)\b|अलर्ट|रिमाइंडर/iu.test(query);
  const otherModuleTopic = /\b(?:payment|invoice|bill|expense|purchase|quotation|vendor|supplier|client|product|task|work|installation|survey|amc)\b/iu.test(query);
  const writeIntent = /\b(?:schedule|book|arrange|create|add|reschedule|cancel|complete|update|edit|delete|move|fix|set|rakh|bana|banao|banado|badlo|radd)\b|बनाओ|रद्द|बदल/iu.test(query);
  const readIntent = /\b(?:today|aaj|tomorrow|kal|upcoming|next|past|previous|list|show|when|what|details?|batao|dikhao|kab|hai|hain|any|koi)\b|आज|कल|दिखाओ|बताओ|कब|है|हैं|कोई/iu.test(query);
  if ((!meetingTopic && (!reminderTopic || otherModuleTopic)) || writeIntent || (!readIntent && meetingTopic)) return null;

  const company = companyForMessage(message);
  const meetings = readBossMeetings()
    .filter((meeting) => !company || meeting.companyId === company.id);
  const alerts = bossMeetingAlerts(meetings);
  const wantsAlerts = reminderTopic && !meetingTopic;
  let selected: BossMeeting[];
  let periodLabel = "";
  if (wantsAlerts || /\b(?:alerts?|reminders?)\b|अलर्ट|रिमाइंडर/iu.test(query)) {
    selected = alerts.map((alert) => alert.meeting);
    periodLabel = "meeting reminders";
  } else if (/\b(?:today|aaj)\b|आज/iu.test(query)) {
    const today = indiaDate();
    selected = meetings.filter((meeting) => meeting.meetingDate === today && meeting.status !== "Cancelled");
    periodLabel = "today";
  } else if (/\b(?:tomorrow|kal)\b|कल/iu.test(query)) {
    const tomorrow = indiaDate(new Date(), 1);
    selected = meetings.filter((meeting) => meeting.meetingDate === tomorrow && meeting.status !== "Cancelled");
    periodLabel = "tomorrow";
  } else if (/\b(?:past|previous|completed|history)\b/iu.test(query)) {
    const today = indiaDate();
    selected = meetings.filter((meeting) => meeting.meetingDate < today || meeting.status === "Completed");
    periodLabel = "past";
  } else if (/\b(?:upcoming|next|scheduled)\b/iu.test(query)) {
    const today = indiaDate();
    selected = meetings.filter((meeting) => (
      meeting.meetingDate >= today && ["Scheduled", "Rescheduled"].includes(meeting.status)
    ));
    periodLabel = "upcoming";
  } else {
    selected = meetings.filter((meeting) => meeting.status !== "Cancelled");
    periodLabel = "all";
  }
  selected.sort((left, right) => (
    left.meetingDate.localeCompare(right.meetingDate) || left.startTime.localeCompare(right.startTime)
  ));

  const hindi = /[\u0900-\u097f]/u.test(message);
  const hinglish = !hindi && /\b(?:aaj|kal|batao|dikhao|kab|hai|hain|koi)\b/iu.test(query);
  const companyLabel = company ? ` (${company.companyName})` : "";
  if (!selected.length) {
    const answer = hindi
      ? `${company?.companyName ?? "ERP"} के लिए ${periodLabel} की कोई Boss Meeting दर्ज नहीं है।`
      : hinglish
        ? `${company?.companyName ?? "ERP"} ke liye ${periodLabel} ki koi Boss Meeting scheduled nahi hai.`
        : `There are no ${periodLabel} scheduled${companyLabel}.`;
    return { kind: "answer", answer, sources: ["Boss Meetings"] };
  }
  const heading = periodLabel === "meeting reminders"
    ? `Upcoming Boss Meeting reminders${companyLabel}:`
    : `${periodLabel === "all" ? "Boss Meetings" : `${periodLabel[0].toUpperCase()}${periodLabel.slice(1)} Boss Meetings`}${companyLabel}:`;
  return {
    kind: "answer",
    answer: `${heading}\n${selected.map(meetingLine).join("\n")}`,
    sources: ["Boss Meetings"],
  };
}
