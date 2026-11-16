"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { CustomWorkerModule } from "@/lib/custom-worker-modules";
import { ERP_MODULES } from "@/lib/worker-modules";
import type { WorkerModuleId, WorkerScopes } from "@/lib/types/worker-access";

type WorkerSession = {
  id: string;
  name: string;
  role: string;
  permissions?: WorkerModuleId[];
  workerScopes?: WorkerScopes;
};

export default function WorkerDashboard() {
  const router = useRouter();
  const [worker, setWorker] = useState<WorkerSession | null>(null);
  const [customModules, setCustomModules] = useState<CustomWorkerModule[]>([]);
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const response = await fetch("/api/auth", { cache: "no-store" });
      const data = await response.json() as { user?: WorkerSession | null; error?: string };
      if (!response.ok || !data.user || data.user.role !== "worker") {
        throw new Error(data.error || "Worker session could not be verified.");
      }
      const modulesResponse = await fetch("/api/auth/custom-modules", { cache: "no-store" });
      const modulesData = await modulesResponse.json() as { modules?: unknown; error?: string };
      if (!modulesResponse.ok || !Array.isArray(modulesData.modules)
        || !modulesData.modules.every((module) => typeof module === "object" && module !== null
          && "id" in module && typeof module.id === "string"
          && "label" in module && typeof module.label === "string"
          && "href" in module && typeof module.href === "string")) {
        throw new Error(modulesData.error || "Custom worker modules could not be loaded.");
      }
      if (active) {
        setWorker(data.user);
        setCustomModules(modulesData.modules as CustomWorkerModule[]);
      }
    })()
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Worker session could not be verified.");
      });
    return () => { active = false; };
  }, []);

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
    } finally {
      setSigningOut(false);
    }
  };

  const modules = ERP_MODULES.filter((module) => worker?.permissions?.includes(module.id));
  const availableModules = [
    ...modules.map((module) => ({ ...module, custom: false })),
    ...customModules.map((module) => ({ ...module, custom: true })),
  ];

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-300">Indian Art ERP · Field Portal</p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{worker ? `Welcome, ${worker.name}` : "Worker dashboard"}</h1>
            <p className="mt-1 text-sm text-slate-400">Only modules assigned to your worker account are shown.</p>
          </div>
          <button type="button" disabled={signingOut} onClick={() => void signOut()} className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold hover:bg-slate-900 disabled:opacity-50">
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </header>

        {error && <div role="alert" className="mt-6 rounded-lg border border-red-500/40 bg-red-950/50 p-4 text-sm text-red-200">{error} <button type="button" onClick={() => router.replace("/login")} className="ml-2 underline">Return to sign in</button></div>}
        {!worker && !error && <p className="mt-6 text-sm text-slate-400">Verifying your active worker account…</p>}
        {worker && (
          <section className="mt-8">
            <h2 className="text-lg font-semibold">Your assigned modules</h2>
            {availableModules.length ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {availableModules.map((module) => (
                  <Link key={module.id} href={module.href} className="rounded-xl border border-slate-800 bg-slate-900 p-5 transition hover:border-indigo-500 hover:bg-slate-900/80">
                    <span className="text-xs font-bold uppercase tracking-wider text-indigo-300">Assigned module</span>
                    <h3 className="mt-2 text-lg font-semibold">{module.label}</h3>
                    <p className="mt-2 text-sm text-slate-400">{module.custom ? "Custom module assigned by your administrator" : worker.workerScopes?.[module.id]?.mode === "assigned" ? "Own records and explicitly assigned branches" : "Your own submitted records"}</p>
                    <span className="mt-5 inline-block text-sm font-semibold text-indigo-300">Open module →</span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-lg border border-slate-800 p-4 text-sm text-slate-400">No modules have been assigned yet. Contact your administrator.</p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
