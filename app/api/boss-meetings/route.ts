import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { readCompanies } from "@/lib/company-data";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { bossMeetingAlerts, readBossMeetings } from "@/lib/boss-meetings";
import { bossSession, requireBoss } from "@/lib/jarvis";
import {
  BOSS_MEETING_MODES,
  BOSS_MEETING_STATUSES,
  type BossMeeting,
  type BossMeetingClientOption,
  type BossMeetingCompanyOption,
  type BossMeetingProjectOption,
} from "@/lib/types/boss-meetings";

type MeetingInput = Partial<BossMeeting> & { id?: unknown };
type ClientRecord = { id: number; name?: string; company?: string; companyName?: string; active?: boolean };
type ProjectRecord = Record<string, unknown> & { id?: number; companyId?: number; clientId?: number | null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeMeeting(
  input: MeetingInput,
  existing: BossMeeting | undefined,
  user: NonNullable<ReturnType<typeof bossSession>>,
) {
  const merged: MeetingInput = { ...existing, ...input };
  const title = String(merged.title ?? "").trim();
  const meetingDate = String(merged.meetingDate ?? "");
  const startTime = String(merged.startTime ?? "");
  const endTime = String(merged.endTime ?? "");
  const alertLeadMinutes = Number(merged.alertLeadMinutes);
  const mode = merged.mode;
  const status = merged.status;
  const companyId = Number(merged.companyId);
  const companies = readCompanies();
  const company = companies.find((entry) => entry.id === companyId && (entry.active || existing?.companyId === entry.id));
  if (!title || title.length > 160) return { error: "Meeting title is required and must be 160 characters or fewer." } as const;
  if (!validDate(meetingDate)) return { error: "Enter a valid meeting date." } as const;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) || endTime <= startTime) {
    return { error: "Enter a valid end time later than the start time." } as const;
  }
  if (!Number.isInteger(alertLeadMinutes) || alertLeadMinutes < 0 || alertLeadMinutes > 10_080) {
    return { error: "Alert lead time must be between 0 and 10,080 minutes." } as const;
  }
  if (!BOSS_MEETING_MODES.includes(mode as (typeof BOSS_MEETING_MODES)[number])) {
    return { error: "Choose a valid meeting mode." } as const;
  }
  if (!BOSS_MEETING_STATUSES.includes(status as (typeof BOSS_MEETING_STATUSES)[number])) {
    return { error: "Choose a valid meeting status." } as const;
  }
  if (!company) return { error: "Choose an active ERP company for this meeting." } as const;

  const clientId = merged.clientId == null || merged.clientId === 0 ? null : Number(merged.clientId);
  const clients = readRecords<ClientRecord>("clients.json");
  const client = clientId === null ? undefined : clients.find((entry) => entry.id === clientId);
  if (clientId !== null && (!Number.isInteger(clientId) || !client)) {
    return { error: "The linked client was not found." } as const;
  }
  const projectId = merged.projectId == null || merged.projectId === 0 ? null : Number(merged.projectId);
  const project = projectId === null ? undefined : readRecords<ProjectRecord>("final-work-records.json").find((entry) => Number(entry.id) === projectId);
  if (projectId !== null && (!Number.isInteger(projectId) || !project || Number(project.companyId) !== companyId)) {
    return { error: "The linked project was not found for the selected company." } as const;
  }
  const attendees = Array.isArray(merged.attendees)
    ? merged.attendees.map((attendee) => String(attendee).trim()).filter(Boolean).slice(0, 30)
    : [];
  const text = (value: unknown, max = 500) => String(value ?? "").trim().slice(0, max);
  const meetingLink = text(merged.meetingLink, 1000);
  if (meetingLink) {
    try {
      const link = new URL(meetingLink);
      if (link.protocol !== "https:" && link.protocol !== "http:") return { error: "Meeting links must use HTTP or HTTPS." } as const;
    } catch {
      return { error: "Enter a valid meeting link." } as const;
    }
  }
  const now = new Date().toISOString();
  const meeting: BossMeeting = {
    id: existing?.id ?? randomUUID(),
    title,
    meetingDate,
    startTime,
    endTime,
    alertLeadMinutes,
    mode: mode as BossMeeting["mode"],
    location: text(merged.location, 200),
    meetingLink,
    clientId,
    clientName: text(merged.clientName || client?.name || client?.companyName || client?.company, 160),
    projectId,
    projectName: text(merged.projectName || project?.projectName || project?.workOrderNumber || project?.projectNumber || project?.title, 160),
    site: text(merged.site, 200),
    attendees,
    agenda: text(merged.agenda, 2000),
    notes: text(merged.notes, 5000),
    companyId,
    companySnapshot: { id: company.id, code: company.code, companyName: company.companyName },
    status: status as BossMeeting["status"],
    followUpNotes: text(merged.followUpNotes, 5000),
    createdById: existing?.createdById ?? user.userId,
    createdByName: existing?.createdByName ?? user.name,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  return { meeting } as const;
}

function meetingOptions() {
  const companies: BossMeetingCompanyOption[] = readCompanies()
    .filter((company) => company.active)
    .map(({ id, code, companyName }) => ({ id, code, companyName }));
  const clients: BossMeetingClientOption[] = readRecords<ClientRecord>("clients.json")
    .filter((client) => client.active !== false)
    .map((client) => ({ id: client.id, name: String(client.name ?? client.companyName ?? client.company ?? `Client ${client.id}`) }));
  const projects: BossMeetingProjectOption[] = readRecords<ProjectRecord>("final-work-records.json")
    .filter((project) => project.id !== undefined && Number.isInteger(Number(project.id)))
    .map((project) => ({
      id: Number(project.id),
      name: String(project.projectName ?? project.workOrderNumber ?? project.projectNumber ?? project.title ?? `Project ${project.id}`),
      clientId: project.clientId == null ? null : Number(project.clientId),
      clientName: String(project.clientName ?? ""),
      companyId: Number(project.companyId ?? 0),
    }));
  return { companies, clients, projects };
}

export async function GET(request: Request) {
  const authError = requireBoss(request);
  if (authError) return authError;
  try {
    const meetings = readBossMeetings();
    const view = new URL(request.url).searchParams.get("view");
    if (view === "alerts") {
      return NextResponse.json({ meetings, alerts: bossMeetingAlerts(meetings) }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ meetings, ...meetingOptions() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Boss Meetings GET error:", error);
    return NextResponse.json({ error: "Boss Meetings could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const authError = requireBoss(request);
  if (authError) return authError;
  const user = bossSession(request)!;
  try {
    const input: unknown = await request.json();
    if (!isRecord(input)) return NextResponse.json({ error: "Meeting details are required." }, { status: 400 });
    const result = normalizeMeeting(input as MeetingInput, undefined, user);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
    const meetings = readBossMeetings();
    meetings.unshift(result.meeting);
    writeRecords("boss-meetings.json", meetings);
    return NextResponse.json(result.meeting, { status: 201 });
  } catch (error) {
    console.error("Boss Meetings POST error:", error);
    return NextResponse.json({ error: "Boss Meeting could not be saved." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const authError = requireBoss(request);
  if (authError) return authError;
  const user = bossSession(request)!;
  try {
    const input: unknown = await request.json();
    if (!isRecord(input) || typeof input.id !== "string" || !input.id.trim()) {
      return NextResponse.json({ error: "A valid meeting ID is required." }, { status: 400 });
    }
    const meetings = readBossMeetings();
    const index = meetings.findIndex((meeting) => meeting.id === input.id);
    if (index < 0) return NextResponse.json({ error: "Boss Meeting was not found." }, { status: 404 });
    const result = normalizeMeeting(input as MeetingInput, meetings[index], user);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
    meetings[index] = result.meeting;
    writeRecords("boss-meetings.json", meetings);
    return NextResponse.json(result.meeting);
  } catch (error) {
    console.error("Boss Meetings PATCH error:", error);
    return NextResponse.json({ error: "Boss Meeting could not be updated." }, { status: 500 });
  }
}
