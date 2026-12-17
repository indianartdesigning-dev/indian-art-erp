"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import WorkerManagementPanel from "@/app/components/worker-management-panel";
import { ERP_MODULES } from "@/lib/worker-modules";
import JarvisAssistant from "@/app/components/jarvis-assistant";
import { clearReferenceFetchCache } from "@/lib/reference-fetch-cache";

const financeModuleIds = [
  "accounts-finance",
  "quotations",
  "companies",
  "invoices",
  "clients",
  "products",
  "inventory",
  "purchases",
  "purchase-orders",
  "purchase-returns",
  "expenses",
  "payments",
  "suppliers",
] as const;
const financeModuleIdSet = new Set<string>(financeModuleIds);
const sidebarMenuItems = ERP_MODULES.filter((item) =>
  item.id !== "dashboard" && item.id !== "amc" && item.id !== "gsb-amc"
    && item.id !== "site-survey" && !financeModuleIdSet.has(item.id),
);

function SidebarMenu({
  onNavigate,
  className = "flex-1 overflow-y-auto px-3 py-5",
}: {
  onNavigate?: () => void;
  className?: string;
}) {
  return (
    <nav aria-label="Main menu" className={className}>
      <p className="px-3 pb-3 text-xs font-semibold uppercase tracking-widest text-slate-500">Main Menu</p>
      <Link href="/" onClick={onNavigate} className="mb-1 flex w-full items-center gap-3 rounded-lg bg-amber-500 px-4 py-3 text-left text-sm font-semibold text-slate-950 transition hover:bg-amber-400">
        <span className="w-5 text-center">⌂</span>Dashboard
      </Link>
      <Link href="/accounts-finance" onClick={onNavigate} className="mb-1 flex w-full items-center gap-3 rounded-lg bg-amber-500/10 px-4 py-3 text-left text-sm font-semibold text-amber-300 transition hover:bg-slate-800 hover:text-amber-200">
        <span className="w-5 text-center">₹</span>Accounts &amp; Finance
      </Link>
      <Link href="/vendors" onClick={onNavigate} className="mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm text-slate-300 transition hover:bg-slate-800 hover:text-white">
        <span className="w-5 text-center">♧</span>Vendors
      </Link>
      <Link href="/hrm" onClick={onNavigate} className="mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-white">
        <span className="w-5 text-center">♙</span>HRM
      </Link>
      <Link href="/service-management" onClick={onNavigate} className="mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-white">
        <span className="w-5 text-center">◷</span>Service, AMC &amp; Asset Management
      </Link>
      <Link href="/operations" onClick={onNavigate} className="mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-white">
        <span className="w-5 text-center">▦</span>Operations &amp; Project Management
      </Link>
      <Link href="/crm-sales" onClick={onNavigate} className="mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-white">
        <span className="w-5 text-center">↗</span>CRM &amp; Sales
      </Link>
      {sidebarMenuItems.map((item) => (
        <Link key={item.label} href={item.href} onClick={onNavigate} className={`mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm transition ${item.href === "/installations" ? "bg-cyan-800 font-semibold text-white shadow hover:bg-cyan-700" : "text-slate-300 hover:bg-slate-800 hover:text-white"}`}>
          <span className="w-5 text-center">{item.icon}</span>
          {item.id === "oplis" ? "Filter Client" : item.label}
        </Link>
      ))}
    </nav>
  );
}

export default function HomeDashboard() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingWork, setPendingWork] = useState<number | null>(null);
  const [pendingWorkError, setPendingWorkError] = useState("");
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileMenuOpen) return;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        mobileMenuButtonRef.current?.focus();
      }
    };

    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [mobileMenuOpen]);

  useEffect(() => {
    let active = true;
    const loadPendingWork = async () => {
      try {
        const response = await fetch("/api/work-management/checklist", { cache: "no-store" });
        const data = await response.json() as { pendingCount?: unknown; error?: string };
        if (!response.ok || typeof data.pendingCount !== "number") {
          throw new Error(data.error || "Pending work count could not be loaded.");
        }
        if (active) {
          setPendingWork(data.pendingCount);
          setPendingWorkError("");
        }
      } catch (loadError) {
        if (active) setPendingWorkError(loadError instanceof Error ? loadError.message : "Pending work count could not be loaded.");
      }
    };
    void loadPendingWork();
    const intervalId = window.setInterval(() => { void loadPendingWork(); }, 10000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  const signOut = async () => {
    setSigningOut(true);
    clearReferenceFetchCache();
    try {
      const response = await fetch("/api/auth", { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json() as { error?: string };
        throw new Error(data.error || "Sign out could not be completed.");
      }
      router.replace("/login");
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : "Sign out could not be completed.");
      setSigningOut(false);
    }
  };

  return (
    <main className="min-h-screen min-w-0 overflow-x-clip bg-slate-100 text-slate-900">
      <JarvisAssistant />
      <div className="flex min-h-screen min-w-0">
        <aside className="hidden w-64 flex-col bg-slate-950 text-white md:flex">
          <div className="border-b border-slate-800 px-6 py-6">
            <div className="text-2xl font-bold tracking-wider">Indian Art</div>
            <p className="mt-1 text-xs text-slate-400">ERP Management Platform</p>
          </div>
          <SidebarMenu />
        </aside>

        <section className="min-w-0 flex-1">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 py-3 sm:gap-4 sm:px-5 sm:py-4 md:px-8">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                ref={mobileMenuButtonRef}
                type="button"
                aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={mobileMenuOpen}
                aria-controls="dashboard-mobile-menu"
                onClick={() => setMobileMenuOpen((open) => !open)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-300 text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 md:hidden"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                  {mobileMenuOpen
                    ? <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6 6 18" />
                    : <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />}
                </svg>
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-bold sm:text-xl md:text-2xl">Dashboard</h1>
                <p className="text-xs text-slate-500 sm:text-sm">Real-time ERP overview from saved records</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Link
                href="/work-management#pending-board"
                title={pendingWorkError || "Open the Master Pending & Today's Work Board"}
                className={`shrink-0 rounded-full px-3 py-2 text-xs font-bold ${pendingWork ? "bg-rose-100 text-rose-800 hover:bg-rose-200" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
              >
                Pending Work ({pendingWork === null ? "…" : pendingWork})
              </Link>
              <button type="button" disabled={signingOut} onClick={() => void signOut()} className="shrink-0 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:px-4">
                {signingOut ? "Signing out…" : "Sign Out"}
              </button>
            </div>
          </header>

          <div
            id="dashboard-mobile-menu"
            aria-hidden={!mobileMenuOpen}
            inert={!mobileMenuOpen}
            role="dialog"
            aria-modal="true"
            aria-label="Main navigation"
            onClick={(event) => {
              if (event.target === event.currentTarget) setMobileMenuOpen(false);
            }}
            className={`fixed inset-0 z-[190] bg-slate-950/45 opacity-100 transition-opacity duration-200 ease-in-out motion-reduce:transition-none md:hidden ${mobileMenuOpen ? "pointer-events-auto" : "pointer-events-none opacity-0"}`}
          >
            <aside className={`absolute inset-y-0 left-0 flex w-[min(85vw,18rem)] flex-col bg-slate-950 pt-[calc(4rem+env(safe-area-inset-top))] text-white shadow-2xl transition-transform duration-300 ease-in-out motion-reduce:transition-none ${mobileMenuOpen ? "translate-x-0" : "-translate-x-full"}`}>
              <SidebarMenu
                onNavigate={() => setMobileMenuOpen(false)}
                className="flex-1 overflow-y-auto px-3 py-3 pb-[calc(1rem+env(safe-area-inset-bottom))] text-white"
              />
            </aside>
          </div>

          <div className="min-w-0 p-3 sm:p-5 md:p-8">
            <WorkerManagementPanel />
            <div className="mb-7 overflow-hidden rounded-2xl bg-slate-950 p-4 text-white shadow-lg sm:p-6 md:p-8">
              <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
                <div>
                  <p className="mb-2 text-sm font-semibold tracking-wide"><span>TRUST</span> <span className="text-amber-400">CORE</span></p>
                  <h2 className="text-2xl font-bold md:text-3xl">Business Overview</h2>
                  <p className="mt-2 max-w-xl text-sm text-slate-400">Manage clients, quotations, invoices, purchases, expenses and accounting from a single company-aware dashboard.</p>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                  <Link href="/site-survey/new" className="w-full rounded-lg bg-emerald-400 px-4 py-3 text-center text-sm font-bold text-slate-950 hover:bg-emerald-300 sm:w-fit sm:px-5">Start Site Survey</Link>
                  <Link href="/installations" className="w-full rounded-lg border border-slate-700 px-4 py-3 text-center text-sm font-bold text-white hover:bg-slate-800 sm:w-fit sm:px-5">New Installation</Link>
                </div>
              </div>
            </div>

            {error && <div role="alert" className="mb-5 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

            <div className="mt-8 border-t border-slate-200 pt-5 text-center text-xs text-slate-400">INDIAN ART • Advertising & Signage Management System</div>
          </div>
        </section>
      </div>
    </main>
  );
}