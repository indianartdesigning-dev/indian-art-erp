import { companyForMessage } from "@/lib/jarvis-financial-summary";
import { normalizeJarvisIntent, type JarvisContextSnapshot } from "@/lib/jarvis-context";

type JsonRecord = Record<string, unknown>;

type MeetingActionResult =
  | {
    kind: "proposal";
    module: string;
    operation: "create" | "update";
    method: "POST" | "PATCH";
    route: string;
    summary: string;
    affected: JsonRecord;
    exactChanges: JsonRecord;
    preActions: [];
    nextAction: string;
  }
  | { kind: "answer"; answer: string; sources: string[] };

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeText(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function normalizedMeetingMessage(value: string) {
  return normalizeJarvisIntent(value);
}

function mentionsMeeting(value: string) {
  return /\bmeetings?\b|\bmeetin\b|बैठक|मीटिंग/iu.test(normalizedMeetingMessage(value));
}

const meetingCreateVerbPattern = /\b(?:schedule|book|arrange|create|add|fix|set(?:\s+up)?|organize|plan|rakh|bana(?:o|do|dijiye)?|banado|karwao)\b|(?:^|\s)ad\s+(?:karo|krdo|kardo|kar\s+do|kar)\b|शेड्यूल|तय\s+करो|बनाओ|करो/iu;
const meetingCreateFollowUpPattern = /^\s*(?:please\s+)?(?:(?:ad|add)\s*(?:karo|krdo|kardo|kar\s+do|kar)?|schedule\s*(?:karo|kar|krdo|kardo|kar\s+do)?)[.!?]*\s*$/iu;

export function isBossMeetingCreateIntent(value: string) {
  return mentionsMeeting(value) && meetingCreateVerbPattern.test(normalizedMeetingMessage(value));
}

function titleCase(value: string) {
  return value.trim().replace(/\s+/g, " ").split(" ").map((word) => (
    word.replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase())
  )).join(" ");
}

function indiaToday(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
  const date = new Date(Date.UTC(part("year"), part("month") - 1, part("day") + offsetDays));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function parseMeetingDate(message: string) {
  const iso = message.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1];
  if (iso && !Number.isNaN(Date.parse(`${iso}T00:00:00Z`))) return iso;
  const local = message.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if (local) {
    const date = `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}`;
    if (!Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return date;
  }
  if (/\b(?:tomorrow|kal)\b|कल/iu.test(message)) return indiaToday(1);
  if (/\b(?:today|aaj)\b|आज/iu.test(message)) return indiaToday();
  return null;
}

function parseMeetingTime(message: string) {
  const twelveHour = message.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/iu);
  const atTime = message.match(/\b(?:at)\s*(\d{1,2})(?::(\d{2}))\b/iu);
  const markedTime = message.match(/\b(\d{1,2})(?::(\d{2}))?\s*(?:baje|o['’]?clock)\b/iu);
  const twentyFourHour = message.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  const match = twelveHour ?? atTime ?? markedTime ?? twentyFourHour;
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  if (minute > 59) return null;
  if (twelveHour) {
    const meridiem = twelveHour[3].toLocaleLowerCase();
    if (hour < 1 || hour > 12) return null;
    hour = hour % 12 + (meridiem === "pm" ? 12 : 0);
  } else if (hour < 0 || hour > 23) {
    return null;
  }
  if (markedTime && hour > 0 && hour < 12) {
    const morning = /\b(?:am|morning|subah|savera)\b|सुबह/iu.test(message);
    const afternoon = /\b(?:pm|afternoon|evening|shaam|sham|dupehar)\b|शाम|दोपहर/iu.test(message);
    if (afternoon || (!morning && hour <= 6)) hour += 12;
  }
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function addMinutes(time: string, duration: number) {
  const [hour, minute] = time.split(":").map(Number);
  const total = hour * 60 + minute + duration;
  if (total >= 24 * 60) return null;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function parseDuration(message: string) {
  const alertPhrase = message.match(/(?:alert|reminder|notify|yaad|yaad\s+dilana)[\s\S]*$/iu)?.[0] ?? "";
  const withoutAlert = alertPhrase ? message.replace(alertPhrase, "") : message;
  const match = withoutAlert.match(/\b(?:duration|for|meeting\s+for)\s+(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b|(\d{1,3})\s*(hours?|hrs?|minutes?|mins?)\s*(?:meeting\s+duration)\b/iu);
  if (!match) return 60;
  const amount = Number(match[1] ?? match[3]);
  const unit = String(match[2] ?? match[4]).toLocaleLowerCase();
  return Math.min(720, amount * (/^(?:hours?|hrs?)$/.test(unit) ? 60 : 1));
}

function parseAlertLead(message: string) {
  const match = message.match(/\b(\d{1,4})\s*(minutes?|mins?|hours?|hrs?|days?|ghante?|ghanta|minute|hour|day|din)\s*(?:before|early|prior|pehle|pahale|ahead)\b/iu);
  if (match) {
    const count = Number(match[1]);
    const unit = match[2].toLocaleLowerCase();
    const multiplier = /^(?:hours?|hrs?|ghante?|ghanta)$/.test(unit)
      ? 60
      : /^(?:days?|din)$/.test(unit) ? 1440 : 1;
    return Math.min(10_080, count * multiplier);
  }
  if (/\b(?:tomorrow|kal)\s+(?:alert|reminder)\b|\b(?:alert|reminder)\s+(?:tomorrow|kal)\b|कल.{0,15}(?:अलर्ट|रिमाइंडर)/iu.test(message)) return 1440;
  return 30;
}

function cleanPhrase(value: string) {
  return titleCase(value
    .replace(/\b(?:tomorrow|kal|today|aaj|schedule|scheduled|book|arrange|create|add|ad|make|fix|set|rakh|karo|krdo|kardo|kar|do|bana(?:o|do)?|banado|meeting|meetings|meetin|boss|please|kindly|at|on|the|a|an|with|for|of|to|ka|ki|ke|hai|hain|saath|sath|par|pe)\b|कल|आज/giu, " ")
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm|baje|o['’]?clock)\b/giu, " ")
    .replace(/[\s,;:|()—-]+/gu, " ")
    .trim());
}

function parseClientName(message: string) {
  const relation = message.match(/\b([\p{L}\d][\p{L}\d&.' -]{1,60}?)\s+ke\s+(?:saath|sath)\b/iu);
  if (relation) return cleanPhrase(relation[1]);
  const withClient = message.match(/\bwith\s+([\p{L}\d][\p{L}\d&.' -]{1,60}?)(?=\s+(?:about|regarding|for|at|on|meeting|agenda|tomorrow|today|kal)\b|[,.;]|$)/iu);
  return withClient ? cleanPhrase(withClient[1]) : "";
}

function parseProjectName(message: string) {
  const match = message.match(/\b(?:project|work\s+order)\s*(?:[:#-]\s*)?([\p{L}\d][\p{L}\d&.' -]{1,70}?)(?=\s+(?:with|ke\s+saath|at|location|site|meeting|agenda|tomorrow|today|kal|aaj|alert|reminder|schedule|book|arrange)\b|[,;]|$)/iu);
  return match ? cleanPhrase(match[1]) : "";
}

function parseTitle(message: string) {
  const meetingIndex = message.search(/\bmeetings?\b|बैठक|मीटिंग/iu);
  if (meetingIndex < 0) {
    const scheduledSubject = message.match(/\b(?:schedule|book|arrange)\s+(?:a\s+|the\s+)?(.+?)(?=\s+(?:for|on|at|tomorrow|today|kal|aaj|alert|reminder)\b|[,;]|$)/iu);
    return scheduledSubject ? cleanPhrase(scheduledSubject[1]).slice(0, 120) : "";
  }
  const before = message.slice(0, meetingIndex)
    .replace(/^.*\b(?:ke\s+(?:saath|sath)|with)\b/iu, " ");
  let candidate = cleanPhrase(before);
  if (!candidate) {
    const after = message.slice(meetingIndex).replace(/^\s*(?:meeting|meetings|बैठक|मीटिंग)\b/iu, "");
    const described = after.match(/\b(?:about|for|regarding|agenda)\s+([\s\S]+?)(?=\b(?:schedule|scheduled|book|arrange|create|add|tomorrow|today|kal|aaj|alert|reminder)\b|$)/iu);
    const withClient = after.match(/\bwith\s+([\p{L}\d][\p{L}\d&.' -]{1,60}?)(?=\s+(?:tomorrow|today|kal|aaj|at|on|location|venue|alert|reminder)\b|[,;]|$)/iu);
    candidate = described ? cleanPhrase(described[1]) : withClient ? `Meeting with ${cleanPhrase(withClient[1])}` : "";
  }
  return candidate.slice(0, 120);
}

function parseMode(message: string): BossMeetingMode {
  if (/\b(?:online|zoom|teams|google\s+meet|video\s+call)\b/iu.test(message)) return "Online";
  if (/\b(?:call|phone|telephone)\b/iu.test(message)) return "Call";
  if (/\b(?:site|on[\s-]?site|field\s+visit)\b/iu.test(message)) return "Site";
  return "In-person";
}

type BossMeetingMode = "In-person" | "Site" | "Call" | "Online";

function parseLocation(message: string) {
  const link = message.match(/\bhttps?:\/\/[^\s,;]+/iu)?.[0] ?? "";
  const cue = message.match(/\b(?:location|venue|at)\s*(?::|=)?\s*(?!\d{1,2}\b)([\p{L}\d][\p{L}\d\s,.'/-]{1,80}?)(?=\s+(?:with|ke\s+saath|agenda|attendees|alert|reminder|meeting|tomorrow|kal|today|aaj)\b|[,;]|$)/iu);
  return { link, location: cue ? cleanPhrase(cue[1]) : "" };
}

function parseAttendees(message: string) {
  const match = message.match(/\b(?:attendees|participants)\s*(?::|=|are)?\s*([\p{L}\d,; '&.-]{2,160}?)(?=\s+(?:agenda|notes|alert|reminder)\b|$)/iu);
  return match?.[1].split(/[,;]|\band\b/iu).map((value) => titleCase(value.trim())).filter(Boolean).slice(0, 30) ?? [];
}

function answer(message: string, english: string, hinglish: string, hindi: string): MeetingActionResult {
  const isHindi = /[\u0900-\u097f]/u.test(message);
  const isHinglish = /\b(?:karo|kar do|batao|chahiye|hai|hain|kal|aaj)\b/iu.test(message);
  return { kind: "answer", answer: isHindi ? hindi : isHinglish ? hinglish : english, sources: ["Boss Meetings"] };
}

function actionProposal(
  operation: "create" | "update",
  method: "POST" | "PATCH",
  summary: string,
  affected: JsonRecord,
  exactChanges: JsonRecord,
): MeetingActionResult {
  return {
    kind: "proposal",
    module: "Boss Meetings",
    operation,
    method,
    route: "/api/boss-meetings",
    summary,
    affected,
    exactChanges,
    preActions: [],
    nextAction: "This meeting change will be applied only after you approve it in this chat.",
  };
}

function meetingRows(context: JarvisContextSnapshot): JsonRecord[] {
  return context.records.bossMeetings?.records.filter(isRecord) ?? [];
}

function selectMeeting(message: string, context: JarvisContextSnapshot) {
  const all = meetingRows(context);
  const active = all.filter((meeting) => ["Scheduled", "Rescheduled"].includes(String(meeting.status)));
  const fullQuery = normalizeText(message);
  const query = fullQuery.replace(/\b(?:meeting|meetings|boss|reschedule|rescheduled|cancel|cancelled|complete|completed|update|edit|please|karo|kar|do|ko|the|a|an)\b/g, " ").replace(/\s+/g, " ").trim();
  const named = active.filter((meeting) => {
    const title = normalizeText(String(meeting.title ?? ""));
    const id = normalizeText(String(meeting.id ?? ""));
    return (title.length > 2 && (fullQuery.includes(title) || query.includes(title))) || (id.length > 2 && fullQuery.includes(id));
  });
  const candidates = named.length ? named : active;
  return candidates.length === 1 ? candidates[0] : null;
}

function updateMeetingPreview(message: string, context: JarvisContextSnapshot, operation: "cancel" | "complete" | "reschedule" | "update"): MeetingActionResult {
  const meeting = selectMeeting(message, context);
  if (!meeting) {
    const candidates = meetingRows(context)
      .filter((entry) => ["Scheduled", "Rescheduled"].includes(String(entry.status)))
      .slice(0, 5)
      .map((entry) => `• ${String(entry.title)} — ${String(entry.meetingDate)} ${String(entry.startTime)}`)
      .join("\n");
    const prompt = candidates
      ? `Which Boss Meeting should I change? Please include its title or date/time.\n${candidates}`
      : "Which Boss Meeting should I change? Please provide its title or date and time.";
    return answer(message, prompt, prompt, `कौन-सी Boss Meeting बदलनी है? उसका title या date/time बताइए।${candidates ? `\n${candidates}` : ""}`);
  }

  const id = String(meeting.id ?? "");
  const title = String(meeting.title ?? "Boss Meeting");
  if (operation === "reschedule" && meeting.status === "Completed") {
    return answer(message,
      `“${title}” is already completed, so it cannot be rescheduled.`,
      `“${title}” complete ho chuki hai, isliye reschedule nahi ho sakti.`,
      `“${title}” पूरी हो चुकी है, इसलिए इसे reschedule नहीं किया जा सकता।`);
  }
  if (operation === "cancel" && meeting.status === "Completed") {
    return answer(message,
      `“${title}” is already completed and cannot be cancelled.`,
      `“${title}” complete ho chuki hai, isliye cancel nahi ho sakti.`,
      `“${title}” पूरी हो चुकी है, इसलिए इसे cancel नहीं किया जा सकता।`);
  }
  if (operation === "complete" && meeting.status === "Completed") {
    return answer(message,
      `“${title}” is already marked completed.`,
      `“${title}” pehle se completed hai.`,
      `“${title}” पहले से completed marked है।`);
  }
  if (operation === "cancel" || operation === "complete") {
    const status = operation === "cancel" ? "Cancelled" : "Completed";
    return actionProposal(
      "update",
      "PATCH",
      `${operation === "cancel" ? "Cancel" : "Mark completed"} the Boss Meeting “${title}”.`,
      { id, title, meetingDate: meeting.meetingDate, startTime: meeting.startTime },
      { id, status },
    );
  }

  if (operation === "reschedule") {
    const meetingDate = parseMeetingDate(message);
    const startTime = parseMeetingTime(message);
    if (!meetingDate || !startTime) {
      return answer(message,
        `Please provide the new date and start time for “${title}”.`,
        `“${title}” ki nayi date aur start time batayein.`,
        `“${title}” की नई तारीख और शुरू होने का समय बताइए।`);
    }
    const oldMinutes = Number(String(meeting.startTime).slice(0, 2)) * 60 + Number(String(meeting.startTime).slice(3, 5));
    const oldEndMinutes = Number(String(meeting.endTime).slice(0, 2)) * 60 + Number(String(meeting.endTime).slice(3, 5));
    const duration = Math.max(15, oldEndMinutes - oldMinutes);
    const endTime = addMinutes(startTime, duration);
    if (!endTime) {
      return answer(message, "That time leaves no room for the meeting duration. Please choose an earlier start time.", "Is start time par meeting duration fit nahi hogi; thoda pehle ka time batayein.", "इस समय पर meeting की अवधि पूरी नहीं होगी; कृपया थोड़ा पहले का समय बताइए।");
    }
    return actionProposal(
      "update",
      "PATCH",
      `Reschedule “${title}” to ${meetingDate} at ${startTime}.`,
      { id, title, company: String(isRecord(meeting.companySnapshot) ? meeting.companySnapshot.companyName ?? "" : "") },
      { id, meetingDate, startTime, endTime, status: "Rescheduled" },
    );
  }

  const followUpNotes = message.match(/\b(?:follow[\s-]?up|next\s+steps?|notes?)\s*(?:to|as|is|:|-)?\s*([\s\S]+)$/iu)?.[1]?.trim();
  if (!followUpNotes) {
    return answer(message,
      `What follow-up notes or next steps should I add to “${title}”?`,
      `“${title}” ke follow-up notes ya next steps kya add karne hain?`,
      `“${title}” के follow-up notes या अगले steps क्या जोड़ने हैं?`);
  }
  return actionProposal(
    "update",
    "PATCH",
    `Add follow-up notes to “${title}”.`,
    { id, title },
    { id, followUpNotes },
  );
}

export function contextualBossMeetingMessage(
  message: string,
  history: Array<{ role: string; content: string }> = [],
) {
  if (mentionsMeeting(message)) return message;
  if (meetingCreateFollowUpPattern.test(message)) {
    const lastTurn = history[history.length - 1];
    const previousUser = history.slice(0, -1).reverse().find((turn) => turn.role === "user");
    if (lastTurn?.role === "assistant" && previousUser && mentionsMeeting(previousUser.content)) {
      return `${previousUser.content}\n${message}`;
    }
  }
  const assistantIndex = history.map((turn) => turn.role).lastIndexOf("assistant");
  if (assistantIndex < 1 || !/\bmeeting\b.*\b(?:date|time|title|which|provide|please)\b/iu.test(history[assistantIndex].content)) return message;
  const previous = history.slice(0, assistantIndex).reverse().find((turn) => turn.role === "user");
  return previous && mentionsMeeting(previous.content) ? `${previous.content}\n${message}` : message;
}

export function buildBossMeetingActionPreview(message: string, context: JarvisContextSnapshot): MeetingActionResult | null {
  message = normalizeJarvisIntent(message);
  const hasMeetingTopic = mentionsMeeting(message);
  const otherModule = /\b(?:quotations?|quotes?|invoices?|bills?|clients?|customers?|vendors?|suppliers?|expenses?|purchases?|tasks?|work|installations?|surveys?)\b/iu.test(message);
  const standaloneSchedule = /\b(?:schedule|book|arrange)\b/iu.test(message) && !otherModule;
  if (!hasMeetingTopic && !standaloneSchedule) return null;
  const operation = /\b(?:cancel|cancelled|radd)\b|रद्द/iu.test(message)
    ? "cancel"
    : /\b(?:complete|completed|finish|mark\s+done)\b|पूरी/iu.test(message)
      ? "complete"
      : /\b(?:reschedule|postpone|move|shift|change\s+(?:the\s+)?time)\b|रीशेड्यूल|बदल/iu.test(message)
        ? "reschedule"
        : /\b(?:update|edit|add\s+(?:follow[\s-]?up|notes?)|next\s+steps?)\b/iu.test(message)
          ? "update"
          : meetingCreateVerbPattern.test(message)
            ? "create"
            : null;
  if (!operation) return null;
  if (operation !== "create") return updateMeetingPreview(message, context, operation);

  const clientName = parseClientName(message);
  const title = parseTitle(message) || (clientName ? `Meeting with ${clientName}` : "Boss Meeting");
  const meetingDate = parseMeetingDate(message);
  const startTime = parseMeetingTime(message);
  const missing = [
    !title ? "meeting subject/title" : "",
    !meetingDate ? "meeting date (today or tomorrow is fine)" : "",
    !startTime ? "start time" : "",
  ].filter(Boolean);
  if (missing.length) {
    return answer(message,
      `To prepare the meeting approval preview, please provide ${missing.join(", ")}.`,
      `Meeting approval preview ke liye ${missing.join(", ")} batayein.`,
      `Meeting approval preview के लिए ${missing.join(", ")} बताइए।`);
  }

  if (!title || !meetingDate || !startTime) return null;
  const durationMinutes = parseDuration(message);
  const endTime = addMinutes(startTime, durationMinutes);
  if (!endTime) {
    return answer(message,
      "The default meeting duration would cross midnight. Please provide an earlier start time or an explicit end time.",
      "Default meeting duration midnight ke baad ja rahi hai. Pehle ka start time ya end time batayein.",
      "Default meeting duration आधी रात के बाद जा रही है। कृपया पहले का start time या स्पष्ट end time बताइए।");
  }
  const company = companyForMessage(message);
  const companyId = company?.id ?? context.quotationDefaults?.defaultCompanyId;
  if (!companyId) {
    return answer(message,
      "Which company should this meeting belong to?",
      "Yeh meeting kis company ke liye schedule karni hai?",
      "यह meeting किस company के लिए schedule करनी है?");
  }
  const clientRows = context.records.clients?.records.filter(isRecord) ?? [];
  const normalizedClientName = normalizeText(clientName);
  const exactClient = clientRows.find((entry) => normalizeText(String(entry.name ?? entry.companyName ?? "")) === normalizedClientName);
  const matchingClients = clientName
    ? clientRows.filter((entry) => {
      const name = normalizeText(String(entry.name ?? entry.companyName ?? ""));
      return name.length > 3 && (name.includes(normalizedClientName) || normalizedClientName.includes(name));
    })
    : [];
  const client = exactClient ?? (matchingClients.length === 1 ? matchingClients[0] : undefined);
  const projectName = parseProjectName(message);
  const projectRows = context.records.finalWorkRecords?.records.filter(isRecord) ?? [];
  const normalizedProjectName = normalizeText(projectName);
  const project = projectName
    ? projectRows.find((entry) => (
      Number(entry.companyId) === Number(companyId)
      && [entry.projectName, entry.workOrderNumber, entry.projectNumber, entry.title]
        .some((value) => normalizeText(String(value ?? "")) === normalizedProjectName)
    ))
    : undefined;
  const { location, link } = parseLocation(message);
  const mode = parseMode(message);
  const statedAttendees = parseAttendees(message);
  const attendees = statedAttendees.length ? statedAttendees : clientName ? [clientName] : [];
  const alertLeadMinutes = parseAlertLead(message);
  const agenda = title;
  const exactChanges: JsonRecord = {
    title,
    meetingDate,
    startTime,
    endTime,
    alertLeadMinutes,
    mode,
    location,
    meetingLink: link,
    clientId: client ? Number(client.id) : null,
    clientName,
    projectId: project ? Number(project.id) : null,
    projectName: project ? String(project.projectName ?? project.workOrderNumber ?? project.projectNumber ?? project.title ?? projectName) : projectName,
    site: mode === "Site" ? location : "",
    attendees,
    agenda,
    notes: "",
    companyId,
    status: "Scheduled",
    followUpNotes: "",
  };
  const alertLabel = alertLeadMinutes === 1440 ? "1 day before" : `${alertLeadMinutes} minutes before`;
  const summary = `Schedule “${title}” on ${meetingDate} from ${startTime} to ${endTime}${clientName ? ` with ${clientName}` : ""}${location ? ` at ${location}` : ""}; alert ${alertLabel}.`;
  const companyRecord = context.records.companies?.records.find((entry) => (
    isRecord(entry) && Number(entry.id) === Number(companyId)
  ));
  const companyName = company?.companyName ?? (isRecord(companyRecord) ? String(companyRecord.companyName ?? "") : "");
  return actionProposal("create", "POST", summary, {
    title,
    meetingDate,
    time: `${startTime}–${endTime}`,
    client: clientName,
    company: companyName,
  }, exactChanges);
}
