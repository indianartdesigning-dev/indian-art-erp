"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import WorkerManagementPanel from "@/app/components/worker-management-panel";
import { ERP_MODULES } from "@/lib/worker-modules";

const financeModuleIds = [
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

export default function HomeDashboard() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  const signOut = async () => {
    setSigningOut(true);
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
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <div className="flex min-h-screen">
        <aside className="hidden w-64 flex-col bg-slate-950 text-white md:flex">
          <div className="border-b border-slate-800 px-6 py-6">
            <div className="text-2xl font-bold tracking-wider">Indian Art</div>
            <p className="mt-1 text-xs text-slate-400">ERP Management Platform</p>
          </div>

          <nav className="flex-1 px-3 py-5 overflow-y-auto">
            <p className="px-3 pb-3 text-xs font-semibold uppercase tracking-widest text-slate-500">Main Menu</p>
            <Link href="/" className="mb-1 flex w-full items-center gap-3 rounded-lg bg-amber-500 px-4 py-3 text-left text-sm font-semibold text-slate-950 transition hover:bg-amber-400">
              <span className="w-5 text-center">⌂</span>Dashboard
            </Link>
            <Link href="/accounts-finance" className="mb-1 flex w-full items-center gap-3 rounded-lg bg-amber-500/10 px-4 py-3 text-left text-sm font-semibold text-amber-300 transition hover:bg-slate-800 hover:text-amber-200">
              <span className="w-5 text-center">₹</span>Accounts &amp; Finance
            </Link>
            <Link href="/vendors" className="mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm text-slate-300 transition hover:bg-slate-800 hover:text-white">
              <span className="w-5 text-center">♧</span>Vendors
            </Link>
            <Link href="/hrm" className="mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-white">
              <span className="w-5 text-center">♙</span>HRM
            </Link>
            <Link href="/service-management" className="mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-white">
              <span className="w-5 text-center">◷</span>Service, AMC &amp; Asset Management
            </Link>
            <Link href="/operations" className="mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-white">
              <span className="w-5 text-center">▦</span>Operations &amp; Project Management
            </Link>
            <Link href="/crm-sales" className="mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-white">
              <span className="w-5 text-center">↗</span>CRM &amp; Sales
            </Link>
            {sidebarMenuItems.map((item) => (
              <Link key={item.label} href={item.href} className={`mb-1 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm transition ${item.href === "/installations" ? "bg-cyan-800 font-semibold text-white shadow hover:bg-cyan-700" : "text-slate-300 hover:bg-slate-800 hover:text-white"}`}>
                <span className="w-5 text-center">{item.icon}</span>
                {item.id === "oplis" ? "Filter Client" : item.label}
              </Link>
            ))}
          </nav>
        </aside>

        <section className="flex-1">
          <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 md:px-8">
            <div>
              <h1 className="text-xl font-bold md:text-2xl">Dashboard</h1>
              <p className="text-xs text-slate-500 md:text-sm">Real-time ERP overview from saved records</p>
            </div>
            <button type="button" disabled={signingOut} onClick={() => void signOut()} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {signingOut ? "Signing out…" : "Sign Out"}
            </button>
          </header>

          <div className="p-5 md:p-8">
            <WorkerManagementPanel />
            <div className="mb-7 overflow-hidden rounded-2xl bg-slate-950 p-6 text-white shadow-lg md:p-8">
              <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
                <div>
                  <p className="mb-2 text-sm font-semibold tracking-wide"><span>TRUST</span> <span className="text-amber-400">CORE</span></p>
                  <h2 className="text-2xl font-bold md:text-3xl">Business Overview</h2>
                  <p className="mt-2 max-w-xl text-sm text-slate-400">Manage clients, quotations, invoices, purchases, expenses and accounting from a single company-aware dashboard.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Link href="/site-survey/new" className="w-fit rounded-lg bg-emerald-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-300">Start Site Survey</Link>
                  <Link href="/installations" className="w-fit rounded-lg border border-slate-700 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800">New Installation</Link>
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