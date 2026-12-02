"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  BOSS_MEETING_MODES,
  BOSS_MEETING_STATUSES,
  type BossMeeting,
  type BossMeetingClientOption,
  type BossMeetingCompanyOption,
  type BossMeetingProjectOption,
  type BossMeetingStatus,
} from "@/lib/types/boss-meetings";

type MeetingForm = {
  id?: string;
  title: string;
  meetingDate: string;
  startTime: string;
  endTime: string;
  alertLeadMinutes: number;
  mode: BossMeeting["mode"];
  location: string;
  meetingLink: string;
  clientId: number | null;
  clientName: string;
  projectId: number | null;
  projectName: string;
  site: string;
  attendees: string;
  agenda: string;
  notes: string;
  companyId: number;
  status: BossMeetingStatus;
  followUpNotes: string;
};

type MeetingsResponse = {
  meetings?: BossMeeting[];
  companies?: BossMeetingCompanyOption[];
  clients?: BossMeetingClientOption[];
  projects?: BossMeetingProjectOption[];
  error?: string;
};

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

const emptyForm = (companyId: number): MeetingForm => ({
  title: "",
  meetingDate: today(),
  startTime: "10:00",
  endTime: "11:00",
  alertLeadMinutes: 30,
  mode: "In-person",
  location: "",
  meetingLink: "",
  clientId: null,
  clientName: "",
  projectId: null,
  projectName: "",
  site: "",
  attendees: "",
  agenda: "",
  notes: "",
  companyId,
  status: "Scheduled",
  followUpNotes: "",
});

function formFromMeeting(meeting: BossMeeting): MeetingForm {
  return {
    id: meeting.id,
    title: meeting.title,
    meetingDate: meeting.meetingDate,
    startTime: meeting.startTime,
    endTime: meeting.endTime,
    alertLeadMinutes: meeting.alertLeadMinutes,
    mode: meeting.mode,
    location: meeting.location,
    meetingLink: meeting.meetingLink,
    clientId: meeting.clientId,
    clientName: meeting.clientName,
    projectId: meeting.projectId,
    projectName: meeting.projectName,
    site: meeting.site,
    attendees: meeting.attendees.join(", "),
    agenda: meeting.agenda,
    notes: meeting.notes,
    companyId: meeting.companyId,
    status: meeting.status,
    followUpNotes: meeting.followUpNotes,
  };
}

function localDateOffset(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function MeetingFormDialog({
  initial,
  companies,
  clients,
  projects,
  onClose,
  onSave,
}: {
  initial: MeetingForm;
  companies: BossMeetingCompanyOption[];
  clients: BossMeetingClientOption[];
  projects: BossMeetingProjectOption[];
  onClose: () => void;
  onSave: (form: MeetingForm) => Promise<void>;
}) {
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [customAlert, setCustomAlert] = useState(![0, 30, 60, 120, 1440, 10080].includes(initial.alertLeadMinutes));
  const set = <K extends keyof MeetingForm>(key: K, value: MeetingForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };
  const companyProjects = projects.filter((project) => project.companyId === form.companyId);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(form);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Meeting could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-5" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose();
    }}>
      <form onSubmit={save} className="max-h-[94dvh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl md:p-7" aria-labelledby="boss-meeting-form-title">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">Operations · Boss Meetings</p>
            <h2 id="boss-meeting-form-title" className="mt-1 text-xl font-bold text-slate-950">{form.id ? "Edit / reschedule meeting" : "Schedule a Boss Meeting"}</h2>
          </div>
          <button type="button" disabled={saving} onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100" aria-label="Close meeting form">✕</button>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Subject / title *</span>
            <input required maxLength={160} value={form.title} onChange={(event) => set("title", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" placeholder="e.g. Signage review" />
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Date *</span>
            <input required type="date" value={form.meetingDate} onChange={(event) => set("meetingDate", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-600">Start time *</span>
              <input required type="time" value={form.startTime} onChange={(event) => set("startTime", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
            </label>
            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-600">End time *</span>
              <input required type="time" value={form.endTime} onChange={(event) => set("endTime", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
            </label>
          </div>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Company *</span>
            <select required value={form.companyId || ""} onChange={(event) => set("companyId", Number(event.target.value))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">
              <option value="" disabled>Select company</option>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Mode *</span>
            <select value={form.mode} onChange={(event) => set("mode", event.target.value as MeetingForm["mode"])} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">
              {BOSS_MEETING_MODES.map((mode) => <option key={mode}>{mode}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Reminder lead time</span>
            <select value={customAlert ? "custom" : form.alertLeadMinutes} onChange={(event) => {
              if (event.target.value === "custom") {
                setCustomAlert(true);
                set("alertLeadMinutes", form.alertLeadMinutes || 30);
              } else {
                setCustomAlert(false);
                set("alertLeadMinutes", Number(event.target.value));
              }
            }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">
              <option value={0}>No reminder</option>
              <option value={30}>30 minutes before</option>
              <option value={60}>1 hour before</option>
              <option value={120}>2 hours before</option>
              <option value={1440}>1 day / tomorrow</option>
              <option value={10080}>1 week before</option>
              <option value="custom">Custom lead time…</option>
            </select>
            {customAlert && <input type="number" min={0} max={10080} value={form.alertLeadMinutes} onChange={(event) => set("alertLeadMinutes", Number(event.target.value))} aria-label="Custom reminder lead time in minutes" className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Minutes before meeting" />}
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Location</span>
            <input maxLength={200} value={form.location} onChange={(event) => set("location", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" placeholder="Office / site / address" />
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Meeting link</span>
            <input type="url" maxLength={1000} value={form.meetingLink} onChange={(event) => set("meetingLink", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" placeholder="https://" />
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Linked client</span>
            <select value={form.clientId ?? ""} onChange={(event) => {
              const clientId = event.target.value ? Number(event.target.value) : null;
              const client = clients.find((entry) => entry.id === clientId);
              setForm((current) => ({ ...current, clientId, clientName: client?.name ?? "" }));
            }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">
              <option value="">No linked client</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Linked project / work order</span>
            <select value={form.projectId ?? ""} onChange={(event) => {
              const projectId = event.target.value ? Number(event.target.value) : null;
              const project = companyProjects.find((entry) => entry.id === projectId);
              setForm((current) => ({ ...current, projectId, projectName: project?.name ?? "", clientId: project?.clientId ?? current.clientId, clientName: project?.clientName ?? current.clientName }));
            }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">
              <option value="">No linked project</option>
              {companyProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Site / branch</span>
            <input maxLength={200} value={form.site} onChange={(event) => set("site", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Attendees (comma-separated)</span>
            <input value={form.attendees} onChange={(event) => set("attendees", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" placeholder="Name, name..." />
          </label>
          <label>
            <span className="mb-1 block text-xs font-semibold text-slate-600">Status</span>
            <select value={form.status} onChange={(event) => set("status", event.target.value as BossMeetingStatus)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">
              {BOSS_MEETING_STATUSES.map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Agenda</span>
            <textarea rows={2} maxLength={2000} value={form.agenda} onChange={(event) => set("agenda", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          </label>
          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Meeting notes</span>
            <textarea rows={3} maxLength={5000} value={form.notes} onChange={(event) => set("notes", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          </label>
          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Follow-up / next steps</span>
            <textarea rows={2} maxLength={5000} value={form.followUpNotes} onChange={(event) => set("followUpNotes", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          </label>
        </div>
        {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" disabled={saving} onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700">Close</button>
          <button type="submit" disabled={saving} className="rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving ? "Saving…" : form.id ? "Save changes" : "Schedule meeting"}</button>
        </div>
      </form>
    </div>
  );
}

export default function BossMeetingsPanel() {
  const [meetings, setMeetings] = useState<BossMeeting[]>([]);
  const [companies, setCompanies] = useState<BossMeetingCompanyOption[]>([]);
  const [clients, setClients] = useState<BossMeetingClientOption[]>([]);
  const [projects, setProjects] = useState<BossMeetingProjectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<MeetingForm | null>(null);
  const [period, setPeriod] = useState<"today" | "tomorrow" | "upcoming" | "past" | "all">("upcoming");
  const [statusFilter, setStatusFilter] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/boss-meetings", { cache: "no-store", credentials: "include" });
      const data = await response.json() as MeetingsResponse;
      if (!response.ok) throw new Error(data.error || "Boss Meetings could not be loaded.");
      setMeetings(data.meetings ?? []);
      setCompanies(data.companies ?? []);
      setClients(data.clients ?? []);
      setProjects(data.projects ?? []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Boss Meetings could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const visibleMeetings = useMemo(() => meetings.filter((meeting) => {
    const now = new Date();
    const todayDate = today();
    const tomorrow = localDateOffset(1);
    const meetingHasPassed = meeting.meetingDate < todayDate
      || (meeting.meetingDate === todayDate && meeting.startTime < `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);
    if (companyFilter && String(meeting.companyId) !== companyFilter) return false;
    if (statusFilter && meeting.status !== statusFilter) return false;
    if (dateFilter && meeting.meetingDate !== dateFilter) return false;
    if (period === "today" && meeting.meetingDate !== todayDate) return false;
    if (period === "tomorrow" && meeting.meetingDate !== tomorrow) return false;
    if (period === "upcoming" && (meetingHasPassed || !["Scheduled", "Rescheduled"].includes(meeting.status))) return false;
    if (period === "past" && !meetingHasPassed && meeting.status !== "Completed") return false;
    return true;
  }).sort((left, right) => left.meetingDate.localeCompare(right.meetingDate) || left.startTime.localeCompare(right.startTime)), [meetings, companyFilter, statusFilter, dateFilter, period]);

  const save = async (form: MeetingForm) => {
    const payload = {
      ...form,
      attendees: form.attendees.split(/[,;\n]/).map((name) => name.trim()).filter(Boolean),
    };
    const response = await fetch("/api/boss-meetings", {
      method: form.id ? "PATCH" : "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json() as BossMeeting | { error?: string };
    if (!response.ok || !("id" in data)) throw new Error("error" in data ? data.error || "Meeting could not be saved." : "Meeting could not be saved.");
    setDialog(null);
    await load();
  };

  const quickStatus = async (meeting: BossMeeting, status: BossMeetingStatus) => {
    setError("");
    try {
      const response = await fetch("/api/boss-meetings", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...meeting, status }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Meeting could not be updated.");
      await load();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Meeting could not be updated.");
    }
  };

  const openNew = () => setDialog(emptyForm(companies[0]?.id ?? 0));
  const periods = [
    ["today", "Today"],
    ["tomorrow", "Tomorrow"],
    ["upcoming", "Upcoming"],
    ["past", "Past"],
    ["all", "All meetings"],
  ] as const;

  return (
    <>
      <section id="boss-meetings" className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm md:p-7" aria-labelledby="boss-meetings-title">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">Operations calendar</p>
            <h2 id="boss-meetings-title" className="mt-1 text-xl font-bold text-slate-950 md:text-2xl">Boss Meetings</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">Plan client, site, and internal meetings with reminders, linked projects, agendas, and follow-up actions.</p>
          </div>
          <button type="button" onClick={openNew} disabled={!companies.length} className="w-fit rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-800 disabled:opacity-50">＋ Schedule meeting</button>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          {periods.map(([value, label]) => (
            <button type="button" key={value} onClick={() => setPeriod(value)} className={`rounded-full px-3.5 py-2 text-xs font-semibold ${period === value ? "bg-slate-950 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>{label}</button>
          ))}
          <select aria-label="Filter meetings by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-full border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
            <option value="">Any status</option>
            {BOSS_MEETING_STATUSES.map((status) => <option key={status}>{status}</option>)}
          </select>
          <select aria-label="Filter meetings by company" value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)} className="rounded-full border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
            <option value="">All companies</option>
            {companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}
          </select>
          <label className="flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-600">
            Date
            <input aria-label="Filter meetings by date" type="date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} className="max-w-32 bg-transparent text-xs" />
          </label>
        </div>

        {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        {loading ? <p className="mt-6 text-sm text-slate-500">Loading meetings…</p> : visibleMeetings.length ? (
          <div className="mt-5 grid gap-3 lg:grid-cols-2">
            {visibleMeetings.map((meeting) => (
              <article key={meeting.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-bold text-slate-900">{meeting.title}</h3>
                    <p className="mt-1 text-sm font-semibold text-indigo-700">{meeting.meetingDate} · {meeting.startTime}–{meeting.endTime}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${meeting.status === "Scheduled" || meeting.status === "Rescheduled" ? "bg-emerald-50 text-emerald-700" : meeting.status === "Completed" ? "bg-slate-100 text-slate-600" : "bg-rose-50 text-rose-700"}`}>{meeting.status}</span>
                </div>
                <div className="mt-3 space-y-1 text-xs leading-5 text-slate-600">
                  <p>{meeting.mode}{meeting.location ? ` · ${meeting.location}` : ""}{meeting.site ? ` · ${meeting.site}` : ""}</p>
                  {meeting.meetingLink && <a href={meeting.meetingLink} target="_blank" rel="noreferrer" className="block truncate text-indigo-700 underline">Open meeting link</a>}
                  <p>{meeting.companySnapshot.companyName}{meeting.clientName ? ` · ${meeting.clientName}` : ""}{meeting.projectName ? ` · ${meeting.projectName}` : ""}</p>
                  {meeting.attendees.length > 0 && <p>Attendees: {meeting.attendees.join(", ")}</p>}
                  {meeting.agenda && <p>Agenda: {meeting.agenda}</p>}
                  {meeting.notes && <p>Notes: {meeting.notes}</p>}
                  {meeting.followUpNotes && <p className="font-medium text-slate-700">Next steps: {meeting.followUpNotes}</p>}
                  <p>Reminder: {meeting.alertLeadMinutes ? `${meeting.alertLeadMinutes} minutes before` : "Off"}</p>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                  <button type="button" onClick={() => setDialog(formFromMeeting(meeting))} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Edit / reschedule</button>
                  {meeting.status !== "Completed" && meeting.status !== "Cancelled" && <>
                    <button type="button" onClick={() => void quickStatus(meeting, "Completed")} className="rounded-lg border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50">Mark completed</button>
                    <button type="button" onClick={() => void quickStatus(meeting, "Cancelled")} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50">Cancel</button>
                  </>}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
            <p className="font-semibold text-slate-700">No meetings in this view</p>
            <p className="mt-1 text-sm text-slate-500">Schedule a Boss Meeting or adjust the filters.</p>
          </div>
        )}
      </section>
      {dialog && <MeetingFormDialog initial={dialog} companies={companies} clients={clients} projects={projects} onClose={() => setDialog(null)} onSave={save} />}
    </>
  );
}
