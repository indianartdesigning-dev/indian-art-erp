"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { GsbMaintenanceRecord, HardwareReplacementLog, ScreenAmcRecord } from "@/lib/types/amc";
import {
  SERVICE_CATEGORIES,
  SERVICE_PRIORITIES,
  SERVICE_STATUSES,
  type ServiceCategory,
  type ServicePriority,
  type ServiceStatus,
  type ServiceTicket,
} from "@/lib/types/service-ticket";
import type { ScreenInstallationRecord } from "@/lib/types/installation";
import type { ServiceView } from "./service-management-views";

const AmcProposalGenerator = dynamic(() => import("./amc-proposal-generator"), {
  ssr: false,
  loading: () => <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Loading AMC proposal tools…</div>,
});

type TicketDraft = Omit<ServiceTicket, "id" | "ticketNumber" | "targetResponseAt" | "createdAt" | "updatedAt">;

const today = () => new Date().toISOString().slice(0, 10);
const emptyDraft = (): TicketDraft => ({
  category: "Complaint",
  priority: "Standard",
  status: "Open",
  customerName: "",
  bankName: "",
  branchName: "",
  assetId: "",
  contactName: "",
  contactPhone: "",
  contactEmail: "",
  issueDescription: "",
  assignedTechnician: "",
  openedAt: today(),
  resolvedAt: "",
  resolutionNotes: "",
  sparePart: "",
  oldSerialNumber: "",
  replacementSerialNumber: "",
  warrantyStatus: "Unknown",
});

function isServiceTicket(data: unknown): data is ServiceTicket {
  return data !== null
    && typeof data === "object"
    && "id" in data
    && typeof data.id === "string"
    && "ticketNumber" in data
    && typeof data.ticketNumber === "string"
    && "status" in data
    && typeof data.status === "string"
    && "targetResponseAt" in data
    && typeof data.targetResponseAt === "string";
}

function responseError(data: unknown, fallback: string) {
  return data && typeof data === "object" && "error" in data ? String(data.error) : fallback;
}

function dueClass(date: string) {
  const difference = Math.ceil((new Date(`${date}T00:00:00`).getTime() - new Date(`${today()}T00:00:00`).getTime()) / 86_400_000);
  if (difference < 0) return "bg-rose-50 text-rose-700";
  if (difference <= 30) return "bg-amber-50 text-amber-800";
  return "bg-slate-100 text-slate-600";
}

function slaState(ticket: ServiceTicket) {
  if (ticket.status === "Resolved" || ticket.status === "Closed") return "Met / closed";
  const deadline = new Date(ticket.targetResponseAt).getTime();
  return deadline < Date.now() ? "Breached" : "Within SLA";
}

export default function ServiceManagementPage({ view }: { view: ServiceView | null }) {
  const [tickets, setTickets] = useState<ServiceTicket[]>([]);
  const [screenAmcs, setScreenAmcs] = useState<ScreenAmcRecord[]>([]);
  const [gsbContracts, setGsbContracts] = useState<GsbMaintenanceRecord[]>([]);
  const [installations, setInstallations] = useState<ScreenInstallationRecord[]>([]);
  const [draft, setDraft] = useState<TicketDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showProposalGenerator, setShowProposalGenerator] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const load = async () => {
      try {
        const [ticketsResponse, screenResponse, gsbResponse, installationResponse] = await Promise.all([
          fetch("/api/service-tickets", { cache: "no-store", signal: controller.signal }),
          fetch("/api/amc", { cache: "no-store", signal: controller.signal }),
          fetch("/api/gsb-amc", { cache: "no-store", signal: controller.signal }),
          fetch("/api/installations", { cache: "no-store", signal: controller.signal }),
        ]);
        const [ticketsData, screenData, gsbData, installationData]: [unknown, unknown, unknown, unknown] = await Promise.all([
          ticketsResponse.json(), screenResponse.json(), gsbResponse.json(), installationResponse.json(),
        ]);
        if (!ticketsResponse.ok) throw new Error(responseError(ticketsData, "Service tickets could not be loaded."));
        if (!screenResponse.ok) throw new Error(responseError(screenData, "LED Screen AMC renewals could not be loaded."));
        if (!gsbResponse.ok) throw new Error(responseError(gsbData, "GSB AMC renewals could not be loaded."));
        if (!installationResponse.ok) throw new Error(responseError(installationData, "Screen asset history could not be loaded."));
        if (![ticketsData, screenData, gsbData, installationData].every(Array.isArray)) throw new Error("A service dashboard data source returned an invalid response.");
        if (!active) return;
        setTickets(ticketsData as ServiceTicket[]);
        setScreenAmcs(screenData as ScreenAmcRecord[]);
        setGsbContracts(gsbData as GsbMaintenanceRecord[]);
        setInstallations(installationData as ScreenInstallationRecord[]);
      } catch (loadError) {
        if (active && !(loadError instanceof DOMException && loadError.name === "AbortError")) {
          setError(loadError instanceof Error ? loadError.message : "Service data could not be loaded.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const serviceHistory = useMemo(() => {
    const replacements = screenAmcs.flatMap((record) =>
      (record.replacement_logs ?? []).map((log: HardwareReplacementLog) => ({
        key: `replacement-${record.id}-${log.date}-${log.part_replaced}`,
        date: log.date,
        asset: `${record.bank_name} · ${record.branch_name}`,
        type: "Hardware replacement",
        detail: `${log.part_replaced}: ${log.old_sn || "—"} → ${log.new_sn || "—"}`,
        technician: log.technician || "—",
      })),
    );
    const gsbReports = gsbContracts.flatMap((record) =>
      (record.service_visit_reports ?? []).map((report, index) => ({
        key: `gsb-visit-${record.id}-${index}-${report.uploadedAt}`,
        date: report.uploadedAt.slice(0, 10),
        asset: `${record.bank_name} · ${record.branch_name}`,
        type: "GSB service visit",
        detail: report.name,
        technician: "Field team",
      })),
    );
    const installationHistory = installations.map((record) => ({
      key: `installation-${record.id}`,
      date: record.updatedAt.slice(0, 10),
      asset: `${record.bankClientName} · ${record.branchName}`,
      type: `Screen installation · ${record.operationalStatus || "Planned"}`,
      detail: `${record.screenUniqueId} · ${record.screenType} · ${record.pixelPitch}`,
      technician: record.assignedEngineer || record.createdBy?.name || "—",
    }));
    return [
      ...tickets.map((ticket) => ({
        key: `ticket-${ticket.id}`,
        date: ticket.openedAt,
        asset: `${ticket.bankName || ticket.customerName} · ${ticket.branchName}`,
        type: ticket.category,
        detail: `${ticket.ticketNumber} · ${ticket.issueDescription}`,
        technician: ticket.assignedTechnician || "Unassigned",
      })),
      ...replacements,
      ...gsbReports,
      ...installationHistory,
    ].sort((a, b) => b.date.localeCompare(a.date));
  }, [screenAmcs, gsbContracts, installations, tickets]);

  const renewals = useMemo(() => {
    const items: Array<{ key: string; family: string; bank: string; branch: string; asset: string; dueDate: string; status: string; href: string }> = [];
    for (const record of screenAmcs) {
      for (const yearKey of ["year_2", "year_3", "year_4", "year_5"] as const) {
        const cycle = record[yearKey];
        if (!cycle.due_date || cycle.status === "Billed" || cycle.status === "Paid") continue;
        const days = Math.ceil((new Date(`${cycle.due_date}T00:00:00`).getTime() - new Date(`${today()}T00:00:00`).getTime()) / 86_400_000);
        if (days > 60) continue;
        items.push({
          key: `${record.id}-${yearKey}`,
          family: "LED Screen AMC",
          bank: record.bank_name,
          branch: record.branch_name,
          asset: `${record.id} · ${yearKey.replace("_", " ").toUpperCase()}`,
          dueDate: cycle.due_date,
          status: days < 0 ? "Overdue" : days === 0 ? "Due today" : `Due in ${days} days`,
          href: "/amc",
        });
      }
    }
    for (const record of gsbContracts) {
      for (const cycle of [...record.quarterly_amc_cycles, ...record.monthly_cleaning_cycles]) {
        if (!cycle.due_date || cycle.status === "Billed" || cycle.status === "Paid") continue;
        const days = Math.ceil((new Date(`${cycle.due_date}T00:00:00`).getTime() - new Date(`${today()}T00:00:00`).getTime()) / 86_400_000);
        if (days > 60) continue;
        items.push({
          key: `${record.id}-${cycle.id}`,
          family: cycle.kind === "Quarterly AMC" ? "GSB Sign Board AMC" : "GSB Cleaning",
          bank: record.bank_name,
          branch: record.branch_name,
          asset: record.branch_code || record.id,
          dueDate: cycle.due_date,
          status: days < 0 ? "Overdue" : days === 0 ? "Due today" : `Due in ${days} days`,
          href: "/gsb-amc",
        });
      }
    }
    return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [screenAmcs, gsbContracts]);

  const filteredHistory = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? serviceHistory.filter((item) => `${item.asset} ${item.type} ${item.detail} ${item.technician}`.toLowerCase().includes(term)) : serviceHistory;
  }, [serviceHistory, search]);
  const filteredTickets = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? tickets.filter((ticket) => `${ticket.ticketNumber} ${ticket.customerName} ${ticket.bankName} ${ticket.branchName} ${ticket.assetId} ${ticket.contactName} ${ticket.assignedTechnician} ${ticket.issueDescription}`.toLowerCase().includes(term)) : tickets;
  }, [tickets, search]);

  const overdueTickets = tickets.filter((ticket) => slaState(ticket) === "Breached").length;
  const openTickets = tickets.filter((ticket) => !["Resolved", "Closed"].includes(ticket.status)).length;
  const overdueRenewals = renewals.filter((item) => item.status === "Overdue").length;

  const openNewTicket = () => {
    setDraft(emptyDraft());
    setEditingId(null);
    setShowForm(true);
    setError("");
    setNotice("");
  };

  const editTicket = (ticket: ServiceTicket) => {
    const { id, ticketNumber, targetResponseAt, createdAt, updatedAt, ...ticketDraft } = ticket;
    void ticketNumber;
    void targetResponseAt;
    void createdAt;
    void updatedAt;
    setDraft(ticketDraft);
    setEditingId(id);
    setShowForm(true);
    setError("");
    setNotice("");
  };

  const saveTicket = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const ticketId = editingId;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/service-tickets", {
        method: ticketId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(ticketId ? { id: ticketId } : {}), ...draft }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "Service ticket could not be saved."));
      if (!isServiceTicket(data)) throw new Error("Service ticket API returned an invalid ticket.");
      setTickets((current) => ticketId
        ? current.map((ticket) => ticket.id === ticketId ? data : ticket)
        : [data, ...current.filter((ticket) => ticket.id !== data.id)]);
      setShowForm(false);
      setDraft(emptyDraft());
      setEditingId(null);
      setSearch("");
      setNotice(ticketId ? "Ticket updated." : "Service ticket created.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Service ticket could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const deleteTicket = async (ticket: ServiceTicket) => {
    if (!window.confirm(`Permanently delete ticket ${ticket.ticketNumber}?`)) return;
    try {
      const response = await fetch("/api/service-tickets", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: ticket.id }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "Ticket could not be deleted."));
      setTickets((current) => current.filter((entry) => entry.id !== ticket.id));
      setNotice("Ticket deleted.");
      setError("");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Ticket could not be deleted.");
    }
  };

  const views: Array<{ id: ServiceView; icon: string; title: string; description: string; count: string }> = [
    { id: "tickets", icon: "◉", title: "Complaint & ticket management", description: "Register issues, prioritize response, assign technicians, and track resolution.", count: String(tickets.length) },
    { id: "renewals", icon: "↻", title: "AMC renewal reminders", description: "Review LED Screen and GSB contract cycles due within 60 days or overdue.", count: String(renewals.length) },
    { id: "history", icon: "▤", title: "Screen-wise maintenance history", description: "View service tickets, AMC replacements, GSB visits, and installation records.", count: String(serviceHistory.length) },
    { id: "warranty", icon: "◇", title: "Warranty, breakdown & spares", description: "Track warranty claims, breakdowns, component replacements, and serial numbers.", count: String(tickets.filter((ticket) => ["Warranty Claim", "Breakdown", "Spare Replacement"].includes(ticket.category)).length) },
    { id: "technicians", icon: "♙", title: "Technician assignment & SLA", description: "Review assigned work, response deadlines, overdue cases, and service status.", count: `${overdueTickets} SLA breaches` },
    { id: "portal", icon: "▣", title: "Customer service portal", description: "Capture customer service requests with contact and asset details; track ticket progress.", count: `${openTickets} open requests` },
  ];

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/" className="text-xs font-semibold text-amber-700 hover:text-amber-800">← Dashboard</Link>
            {view && <Link href="/service-management" className="ml-4 text-xs font-semibold text-indigo-700 hover:text-indigo-800">← All service workflows</Link>}
            <h1 className="mt-2 text-2xl font-bold md:text-3xl">{view ? views.find((item) => item.id === view)?.title : "Service, AMC & Asset Management"}</h1>
            <p className="mt-1 text-sm text-slate-500">{view ? views.find((item) => item.id === view)?.description : "Manage customer service, maintenance contracts, response commitments, and installed assets."}</p>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-6 p-5 md:p-8">
        {!view && (
        <>
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Service overview">
          {[
            { label: "Open service tickets", value: loading ? "…" : String(openTickets), detail: "Awaiting resolution" },
            { label: "SLA response overdue", value: loading ? "…" : String(overdueTickets), detail: "Active tickets beyond response target" },
            { label: "AMC renewals overdue", value: loading ? "…" : String(overdueRenewals), detail: "Across screen and GSB contracts" },
            { label: "Assets registered", value: loading ? "…" : String(installations.length + screenAmcs.length + gsbContracts.length), detail: "Installations and active contract records" },
          ].map((metric) => (
            <div key={metric.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{metric.label}</p>
              <p className="mt-2 text-3xl font-bold">{metric.value}</p>
              <p className="mt-1 text-xs text-slate-500">{metric.detail}</p>
            </div>
          ))}
        </section>

        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-white p-5 shadow-sm">
          <div>
            <h2 className="font-bold text-slate-900">AMC proposal generator</h2>
            <p className="mt-1 text-sm text-slate-600">Load editable Glow Sign Board and Digital LED proposal templates when you need them.</p>
          </div>
          <button type="button" onClick={() => setShowProposalGenerator(true)} className="rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400">
            Open proposal generator
          </button>
        </section>
        {showProposalGenerator && <AmcProposalGenerator />}

        <section aria-labelledby="service-workflows-heading">
          <div className="mb-4">
            <h2 id="service-workflows-heading" className="text-xl font-bold tracking-tight">Service workflows</h2>
            <p className="mt-1 text-sm text-slate-500">Select a service function to manage records and asset operations.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {views.map((item) => (
              <Link
                href={`/service-management/${item.id}`}
                key={item.id}
                aria-label={`Open ${item.title}`}
                className="group rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-lg font-bold text-slate-700" aria-hidden="true">{item.icon}</span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{item.count}</span>
                </span>
                <span className="mt-3 block font-bold text-slate-900">{item.title}</span>
                <span className="mt-1 block text-xs leading-5 text-slate-500">{item.description}</span>
              </Link>
            ))}
          </div>
        </section>
        </>
        )}

        {view && (
        <section aria-labelledby="service-view-heading" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-200 p-5 md:flex-row md:items-center md:px-6">
            <div>
              <h2 id="service-view-heading" className="text-lg font-bold">{views.find((item) => item.id === view)?.title}</h2>
              <p className="mt-1 text-sm text-slate-500">{views.find((item) => item.id === view)?.description}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(view === "tickets" || view === "portal") && <button type="button" onClick={openNewTicket} className="rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-600">＋ New ticket</button>}
              {view === "renewals" && <div className="flex gap-2"><Link href="/amc" className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50">LED Screen AMC ↗</Link><Link href="/gsb-amc" className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50">GSB AMC ↗</Link></div>}
              <Link href="/service-management" className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Back to dashboard</Link>
            </div>
          </div>

          <div>
          {error && <div role="alert" className="m-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          {notice && <div role="status" className="m-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
          {showForm && (
            <form onSubmit={saveTicket} className="border-b border-slate-200 bg-slate-50 p-5 md:px-6">
              <div className="mb-4 flex items-center justify-between">
                <div><h3 className="font-bold">{editingId ? `Edit ticket ${tickets.find((ticket) => ticket.id === editingId)?.ticketNumber}` : "New customer service request"}</h3><p className="mt-1 text-xs text-slate-500">Critical tickets receive a 24-hour initial response target; standard tickets receive 48 hours.</p></div>
                <button type="button" onClick={() => setShowForm(false)} className="text-sm font-semibold text-slate-500 hover:text-slate-800">Cancel</button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-sm font-medium">Request type<select required value={draft.category} onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value as ServiceCategory }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">{SERVICE_CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></label>
                <label className="block text-sm font-medium">Priority<select required value={draft.priority} onChange={(event) => setDraft((current) => ({ ...current, priority: event.target.value as ServicePriority }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">{SERVICE_PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}</select></label>
                <label className="block text-sm font-medium">Status<select required value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value as ServiceStatus, resolvedAt: event.target.value === "Resolved" && !current.resolvedAt ? today() : current.resolvedAt }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">{SERVICE_STATUSES.map((status) => <option key={status}>{status}</option>)}</select></label>
                {([
                  ["customerName", "Customer / organization", true],
                  ["bankName", "Bank / client", false],
                  ["branchName", "Branch", false],
                  ["assetId", "Screen / asset ID", false],
                  ["contactName", "Contact person", true],
                  ["contactPhone", "Contact phone", true],
                  ["contactEmail", "Contact email", false],
                ] as const).map(([key, label, required]) => (
                  <label key={key} className="block text-sm font-medium">{label}<input required={required} type={key === "contactEmail" ? "email" : key === "contactPhone" ? "tel" : "text"} value={draft[key]} onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5" /></label>
                ))}
                <label className="block text-sm font-medium">Ticket date<input required type="date" value={draft.openedAt} onChange={(event) => setDraft((current) => ({ ...current, openedAt: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5" /></label>
                <label className="block text-sm font-medium">Assigned technician<input value={draft.assignedTechnician} onChange={(event) => setDraft((current) => ({ ...current, assignedTechnician: event.target.value }))} placeholder="Technician name" className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5" /></label>
                <label className="block text-sm font-medium">Warranty status<select value={draft.warrantyStatus} onChange={(event) => setDraft((current) => ({ ...current, warrantyStatus: event.target.value as TicketDraft["warrantyStatus"] }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"><option>Unknown</option><option>In Warranty</option><option>Out of Warranty</option></select></label>
                <label className="block text-sm font-medium sm:col-span-2 lg:col-span-3">Issue / complaint description<textarea required maxLength={5000} rows={3} value={draft.issueDescription} onChange={(event) => setDraft((current) => ({ ...current, issueDescription: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5" /></label>
                <label className="block text-sm font-medium">Spare / component replaced<input value={draft.sparePart} onChange={(event) => setDraft((current) => ({ ...current, sparePart: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5" /></label>
                <label className="block text-sm font-medium">Old serial / batch number<input value={draft.oldSerialNumber} onChange={(event) => setDraft((current) => ({ ...current, oldSerialNumber: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5" /></label>
                <label className="block text-sm font-medium">Replacement serial / batch number<input value={draft.replacementSerialNumber} onChange={(event) => setDraft((current) => ({ ...current, replacementSerialNumber: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5" /></label>
                <label className="block text-sm font-medium sm:col-span-2 lg:col-span-3">Resolution / service notes<textarea rows={2} value={draft.resolutionNotes} onChange={(event) => setDraft((current) => ({ ...current, resolutionNotes: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5" /></label>
              </div>
              <div className="mt-5 flex justify-end"><button type="submit" disabled={saving} className="rounded-lg bg-indigo-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-600 disabled:opacity-60">{saving ? "Saving…" : editingId ? "Update ticket" : "Create ticket"}</button></div>
            </form>
          )}

          {view === "renewals" ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-5 py-3">Contract</th><th className="px-5 py-3">Bank / branch</th><th className="px-5 py-3">Asset / cycle</th><th className="px-5 py-3">Due date</th><th className="px-5 py-3">Reminder status</th><th className="px-5 py-3">Register</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? <tr><td colSpan={6} className="p-10 text-center text-slate-500">Loading AMC contracts…</td></tr> : renewals.length ? renewals.map((item) => <tr key={item.key}><td className="px-5 py-3 font-medium">{item.family}</td><td className="px-5 py-3">{item.bank}<span className="block text-xs text-slate-500">{item.branch}</span></td><td className="px-5 py-3">{item.asset}</td><td className="px-5 py-3">{item.dueDate}</td><td className="px-5 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${dueClass(item.dueDate)}`}>{item.status}</span></td><td className="px-5 py-3"><Link href={item.href} className="font-semibold text-indigo-700 hover:underline">Open register →</Link></td></tr>) : <tr><td colSpan={6} className="p-10 text-center text-slate-500">No unpaid contract cycles are due within 60 days.</td></tr>}
                </tbody>
              </table>
            </div>
          ) : view === "history" ? (
            <div>
              <div className="border-b border-slate-100 p-5 md:px-6"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search asset, work, ticket or technician" aria-label="Search maintenance history" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:max-w-md" /></div>
              <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-5 py-3">Date</th><th className="px-5 py-3">Bank / branch</th><th className="px-5 py-3">Service event</th><th className="px-5 py-3">Details</th><th className="px-5 py-3">Technician</th></tr></thead><tbody className="divide-y divide-slate-100">{loading ? <tr><td colSpan={5} className="p-10 text-center text-slate-500">Loading screen maintenance history…</td></tr> : filteredHistory.length ? filteredHistory.map((item) => <tr key={item.key}><td className="px-5 py-3">{item.date || "—"}</td><td className="px-5 py-3">{item.asset}</td><td className="px-5 py-3 font-medium">{item.type}</td><td className="max-w-md truncate px-5 py-3" title={item.detail}>{item.detail}</td><td className="px-5 py-3">{item.technician}</td></tr>) : <tr><td colSpan={5} className="p-10 text-center text-slate-500">No matching maintenance history.</td></tr>}</tbody></table></div>
            </div>
          ) : view === "tickets" || view === "portal" || view === "warranty" || view === "technicians" ? (
            <div>
              {view !== "technicians" && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5 md:px-6"><p className="text-sm text-slate-500">{view === "warranty" ? "Warranty, breakdown, and spare-replacement requests" : `${tickets.length} service records`}</p><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tickets…" aria-label="Search service tickets" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:max-w-xs" /></div>}
              {view === "technicians" && <div className="grid gap-3 border-b border-slate-100 p-5 sm:grid-cols-3 md:px-6"><div className="rounded-lg bg-slate-50 p-4"><p className="text-xs font-semibold uppercase text-slate-500">Assigned</p><p className="mt-1 text-2xl font-bold">{tickets.filter((ticket) => ticket.assignedTechnician && !["Resolved", "Closed"].includes(ticket.status)).length}</p></div><div className="rounded-lg bg-slate-50 p-4"><p className="text-xs font-semibold uppercase text-slate-500">Unassigned</p><p className="mt-1 text-2xl font-bold">{tickets.filter((ticket) => !ticket.assignedTechnician && !["Resolved", "Closed"].includes(ticket.status)).length}</p></div><div className="rounded-lg bg-slate-50 p-4"><p className="text-xs font-semibold uppercase text-slate-500">SLA breached</p><p className="mt-1 text-2xl font-bold text-rose-700">{overdueTickets}</p></div></div>}
              <div className="overflow-x-auto"><table className="w-full min-w-[1120px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3 first:pl-6">Ticket</th><th className="px-4 py-3">Customer / asset</th><th className="px-4 py-3">Issue</th><th className="px-4 py-3">Priority</th><th className="px-4 py-3">Technician</th><th className="px-4 py-3">SLA</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">
                {loading ? <tr><td colSpan={8} className="p-10 text-center text-slate-500">Loading service tickets…</td></tr> : filteredTickets.filter((ticket) => view !== "warranty" || ["Warranty Claim", "Breakdown", "Spare Replacement"].includes(ticket.category)).length ? filteredTickets.filter((ticket) => view !== "warranty" || ["Warranty Claim", "Breakdown", "Spare Replacement"].includes(ticket.category)).map((ticket) => <tr key={ticket.id} className="hover:bg-slate-50"><td className="px-4 py-3 pl-6 font-mono text-xs font-semibold">{ticket.ticketNumber}<span className="block font-sans text-slate-400">{ticket.category}</span></td><td className="px-4 py-3">{ticket.customerName}<span className="block text-xs text-slate-500">{ticket.bankName} · {ticket.branchName} · {ticket.assetId || "Asset not linked"}</span></td><td className="max-w-xs truncate px-4 py-3" title={ticket.issueDescription}>{ticket.issueDescription}<span className="block text-xs text-slate-500">Warranty: {ticket.warrantyStatus}{ticket.sparePart ? ` · ${ticket.sparePart}` : ""}</span></td><td className="px-4 py-3">{ticket.priority}</td><td className="px-4 py-3">{ticket.assignedTechnician || "Unassigned"}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${slaState(ticket) === "Breached" ? "bg-rose-50 text-rose-700" : slaState(ticket) === "Within SLA" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{slaState(ticket)}</span><span className="block pt-1 text-xs text-slate-400">By {new Date(ticket.targetResponseAt).toLocaleString("en-IN")}</span></td><td className="px-4 py-3">{ticket.status}</td><td className="px-4 py-3 text-right"><div className="inline-flex gap-3"><button type="button" onClick={() => editTicket(ticket)} className="font-semibold text-indigo-700 hover:underline">Edit</button><button type="button" onClick={() => void deleteTicket(ticket)} className="font-semibold text-rose-700 hover:underline">Delete</button></div></td></tr>) : <tr><td colSpan={8} className="p-10 text-center text-slate-500">{view === "warranty" ? "No warranty claims, breakdowns, or spare replacements recorded." : "No service tickets yet. Create a ticket to start tracking service."}</td></tr>}
              </tbody></table></div>
            </div>
          ) : null}
          <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-400 md:px-6">
            AMC cycles remain editable in their source registers; this dashboard consolidates upcoming reminders and service history.
          </div>
          </div>
        </section>
        )}

      </div>
    </main>
  );
}
