import type { CompanySnapshot } from "@/lib/company-types";

export const BOSS_MEETING_MODES = ["In-person", "Site", "Call", "Online"] as const;
export const BOSS_MEETING_STATUSES = ["Scheduled", "Completed", "Rescheduled", "Cancelled"] as const;

export type BossMeetingMode = (typeof BOSS_MEETING_MODES)[number];
export type BossMeetingStatus = (typeof BOSS_MEETING_STATUSES)[number];

export type BossMeeting = {
  id: string;
  title: string;
  meetingDate: string;
  startTime: string;
  endTime: string;
  alertLeadMinutes: number;
  mode: BossMeetingMode;
  location: string;
  meetingLink: string;
  clientId: number | null;
  clientName: string;
  projectId: number | null;
  projectName: string;
  site: string;
  attendees: string[];
  agenda: string;
  notes: string;
  companyId: number;
  companySnapshot: Pick<CompanySnapshot, "id" | "code" | "companyName">;
  status: BossMeetingStatus;
  followUpNotes: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
};

export type BossMeetingCompanyOption = {
  id: number;
  code: string;
  companyName: string;
};

export type BossMeetingClientOption = {
  id: number;
  name: string;
};

export type BossMeetingProjectOption = {
  id: number;
  name: string;
  clientId: number | null;
  clientName: string;
  companyId: number;
};

export type BossMeetingAlert = {
  meeting: BossMeeting;
  kind: "tomorrow" | "soon" | "lead-time";
  startsInMinutes: number;
};
