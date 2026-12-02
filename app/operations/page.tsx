import Link from "next/link";
import BossMeetingsPanel from "./boss-meetings-panel";

const workflows = [
  {
    number: "01",
    icon: "▦",
    tone: "bg-indigo-50 text-indigo-700 ring-indigo-100",
    title: "Project creation & work orders",
    description: "Create project records, capture client and work-order details, track value and dates, and manage completion documents.",
    primary: { label: "Open project register", href: "/final-work-records" },
    secondary: { label: "Purchase orders", href: "/purchase-orders" },
    system: "Final Work Records",
  },
  {
    number: "02",
    icon: "⌖",
    tone: "bg-emerald-50 text-emerald-700 ring-emerald-100",
    title: "Site survey, measurements & photos",
    description: "Use the existing field survey wizard for branch measurements, infrastructure checks, geolocation, photo evidence, and survey certificates.",
    primary: { label: "Open survey wizard & register", href: "/site-survey/new" },
    system: "Survey Register & Archived PDFs included",
  },
  {
    number: "03",
    icon: "▤",
    tone: "bg-amber-50 text-amber-700 ring-amber-100",
    title: "BOQ & material planning",
    description: "Build itemized quotations and use company-wise stock balances, reorder levels, and movement records to plan project materials.",
    primary: { label: "Open quotation builder", href: "/quotations" },
    secondary: { label: "Inventory & stock", href: "/inventory" },
    system: "Quotations + Inventory",
  },
  {
    number: "04",
    icon: "◷",
    tone: "bg-sky-50 text-sky-700 ring-sky-100",
    title: "Installation schedule & engineer allocation",
    description: "Schedule installation dates, assign an engineer or technician, track delivery status, and maintain technical site details and field evidence.",
    primary: { label: "Open installation register", href: "/installations" },
    secondary: { label: "Technician access & checklist", href: "/installations" },
    system: "New Screen Installations",
  },
] as const;

export default function OperationsPage() {
  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/" className="text-xs font-semibold text-amber-700 hover:text-amber-800">← Dashboard</Link>
            <h1 className="mt-2 text-2xl font-bold md:text-3xl">Operations &amp; Project Management</h1>
            <p className="mt-1 text-sm text-slate-500">Coordinate signage and digital display projects from survey through commissioning and handover.</p>
          </div>
          <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800">Operations workspace</span>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-6 p-5 md:p-8">
        <section className="rounded-2xl bg-slate-950 p-6 text-white shadow-sm md:p-8" aria-labelledby="operations-overview-title">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-300">Project delivery workspace</p>
              <h2 id="operations-overview-title" className="mt-2 text-xl font-bold md:text-2xl">One operational path, connected registers</h2>
              <p className="mt-2 text-sm leading-6 text-slate-300">Launch each stage below. Operational records, field photos, inventory movements, work orders, and handover documents remain managed in their existing ERP registers.</p>
            </div>
            <Link href="/site-survey/new" className="w-fit shrink-0 rounded-lg bg-emerald-400 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-300">
              Start a site survey <span aria-hidden="true">→</span>
            </Link>
          </div>
        </section>

        <BossMeetingsPanel />

        <section aria-labelledby="operations-workflows-title">
          <div className="mb-4">
            <h2 id="operations-workflows-title" className="text-xl font-bold tracking-tight">Operational workflows</h2>
            <p className="mt-1 text-sm text-slate-500">Choose a project stage to open its working register, form, or report archive.</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {workflows.map((workflow) => (
              <article key={workflow.number} className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md md:p-6">
                <div className="flex items-start gap-4">
                  <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-xl font-bold ring-1 ring-inset ${workflow.tone}`} aria-hidden="true">{workflow.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold tracking-wider text-slate-400">{workflow.number}</span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{workflow.system}</span>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-slate-900">{workflow.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-slate-500">{workflow.description}</p>
                  </div>
                </div>
                <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                  <Link href={workflow.primary.href} className="inline-flex items-center gap-2 rounded-lg bg-slate-950 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800">
                    {workflow.primary.label}<span aria-hidden="true">→</span>
                  </Link>
                  {"secondary" in workflow && (
                    <Link href={workflow.secondary.href} className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50">
                      {workflow.secondary.label}
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:p-6" aria-labelledby="operations-guidance-title">
          <h2 id="operations-guidance-title" className="font-bold">Integrated field workflows</h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            Site survey and rekky is now accessed from Operations. Its existing page includes the survey wizard, saved survey register, archived PDFs, photo evidence, and certificate history. Installation and final-work registers continue to manage their own checklists, signed documents, project status, and completion records.
          </p>
        </section>
      </div>
    </main>
  );
}
