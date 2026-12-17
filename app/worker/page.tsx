"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { CustomWorkerModule } from "@/lib/custom-worker-modules";
import type { StaffWorkChatGroupThread, StaffWorkChatMessage, StaffWorkChatThread } from "@/lib/types/staff-work-chat";
import { ERP_MODULES } from "@/lib/worker-modules";
import type { WorkerModuleId, WorkerScopes } from "@/lib/types/worker-access";
import type { WorkChecklistItem, WorkChecklistResponse } from "@/lib/types/work-management-checklist";
import { checklistOverdueDays, indiaDate } from "@/lib/work-management-checklist";
import { clearReferenceFetchCache } from "@/lib/reference-fetch-cache";

type WorkerSession = {
  id: string;
  name: string;
  role: string;
  permissions?: WorkerModuleId[];
  workerScopes?: WorkerScopes;
};

type StaffWorkPreview = {
  latestMessage: StaffWorkChatMessage | null;
  unreadCount: number;
};

export default function WorkerDashboard() {
  const router = useRouter();
  const [worker, setWorker] = useState<WorkerSession | null>(null);
  const [customModules, setCustomModules] = useState<CustomWorkerModule[]>([]);
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [staffWorkPreview, setStaffWorkPreview] = useState<StaffWorkPreview | null>(null);
  const [staffWorkPreviewError, setStaffWorkPreviewError] = useState("");
  const [checklist, setChecklist] = useState<WorkChecklistResponse | null>(null);
  const [checklistError, setChecklistError] = useState("");
  const [checklistBusyId, setChecklistBusyId] = useState("");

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

  useEffect(() => {
    if (!worker) return;
    let active = true;
    const loadChecklist = async () => {
      try {
        const response = await fetch("/api/work-management/checklist", { cache: "no-store" });
        const data = await response.json() as Partial<WorkChecklistResponse> & { error?: string };
        if (!response.ok || !Array.isArray(data.items) || typeof data.today !== "string"
          || typeof data.pendingCount !== "number" || !data.staffPhones) {
          throw new Error(data.error || "Your work checklist could not be loaded.");
        }
        if (active) {
          setChecklist(data as WorkChecklistResponse);
          setChecklistError("");
        }
      } catch (loadError) {
        if (active) setChecklistError(loadError instanceof Error ? loadError.message : "Your work checklist could not be loaded.");
      }
    };
    void loadChecklist();
    const intervalId = window.setInterval(() => { void loadChecklist(); }, 10000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [worker]);

  const toggleChecklistItem = async (item: WorkChecklistItem) => {
    setChecklistBusyId(item.id);
    setChecklistError("");
    try {
      const response = await fetch("/api/work-management/checklist", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, status: item.status === "pending" ? "done" : "pending" }),
      });
      if (!response.ok) {
        const data = await response.json() as { error?: string };
        throw new Error(data.error || "The checklist item could not be updated.");
      }
      const refresh = await fetch("/api/work-management/checklist", { cache: "no-store" });
      const refreshedData = await refresh.json() as Partial<WorkChecklistResponse> & { error?: string };
      if (!refresh.ok || !Array.isArray(refreshedData.items) || typeof refreshedData.today !== "string"
        || typeof refreshedData.pendingCount !== "number" || !refreshedData.staffPhones) {
        throw new Error(refreshedData.error || "Your work checklist could not be refreshed.");
      }
      setChecklist(refreshedData as WorkChecklistResponse);
    } catch (updateError) {
      setChecklistError(updateError instanceof Error ? updateError.message : "The checklist item could not be updated.");
    } finally {
      setChecklistBusyId("");
    }
  };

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
    } finally {
      setSigningOut(false);
    }
  };

  useEffect(() => {
    if (!worker) return;
    let active = true;
    const loadPreview = async () => {
      try {
        const response = await fetch("/api/work-management/chat?summary=1", { cache: "no-store" });
        const data = await response.json() as {
          directs?: StaffWorkChatThread[];
          groups?: StaffWorkChatGroupThread[];
          error?: string;
        };
        if (!response.ok || !Array.isArray(data.directs) || !Array.isArray(data.groups)) {
          throw new Error(data.error || "Staff Work preview could not be loaded.");
        }
        const threads = [...data.directs, ...data.groups];
        const latestMessage = threads
          .map((thread) => thread.latestMessage)
          .filter((message): message is StaffWorkChatMessage => Boolean(message))
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ?? null;
        if (active) {
          setStaffWorkPreview({
            latestMessage,
            unreadCount: threads.reduce((total, thread) => total + thread.unreadCount, 0),
          });
          setStaffWorkPreviewError("");
        }
      } catch (previewError) {
        if (active) setStaffWorkPreviewError(previewError instanceof Error ? previewError.message : "Staff Work preview could not be loaded.");
      }
    };
    void loadPreview();
    const intervalId = window.setInterval(() => { void loadPreview(); }, 10000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [worker]);

  const modules = ERP_MODULES.filter((module) => (
    module.id !== "work-management" && worker?.permissions?.includes(module.id)
  ));
  const availableModules = [
    ...modules.map((module) => ({ ...module, custom: false })),
    ...customModules.map((module) => ({ ...module, custom: true })),
  ];

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-300">Indian Art ERP · Staff Portal</p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{worker ? `Welcome, ${worker.name}` : "Staff dashboard"}</h1>
            <p className="mt-1 text-sm text-slate-400">Only modules assigned to your staff account are shown.</p>
          </div>
          <div className="flex items-center gap-3">
            {worker?.permissions?.includes("accounts-finance") && (
              <nav aria-label="Staff navigation">
                <Link href="/accounts-finance" className="rounded-lg border border-indigo-400/40 bg-indigo-400/10 px-4 py-2 text-sm font-semibold text-indigo-100 hover:bg-indigo-400/20">
                  Accounts &amp; Finance
                </Link>
              </nav>
            )}
            <button type="button" disabled={signingOut} onClick={() => void signOut()} className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold hover:bg-slate-900 disabled:opacity-50">
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </header>

        {error && <div role="alert" className="mt-6 rounded-lg border border-red-500/40 bg-red-950/50 p-4 text-sm text-red-200">{error} <button type="button" onClick={() => router.replace("/login")} className="ml-2 underline">Return to sign in</button></div>}
        {!worker && !error && <p className="mt-6 text-sm text-slate-400">Verifying your active staff account…</p>}
        {worker && (
          <>
            {checklistError && <div role="alert" className="mt-5 rounded-xl border border-rose-400/50 bg-rose-950/60 p-4 text-sm text-rose-200">{checklistError}</div>}
            {checklist && checklist.items.some((item) => item.status === "pending") && (
              <section role="alert" className="mt-5 rounded-2xl border-2 border-rose-500 bg-rose-950/70 p-5 shadow-lg shadow-rose-950/30 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-rose-300">Pending work reminder</p>
                    <h2 className="mt-1 text-xl font-bold text-white sm:text-2xl">
                      You have {checklist.items.filter((item) => item.status === "pending").length} pending work item{checklist.items.filter((item) => item.status === "pending").length === 1 ? "" : "s"} assigned by Admin
                    </h2>
                  </div>
                  <span className="rounded-full bg-rose-500/20 px-3 py-1 text-xs font-bold text-rose-200">Please review today</span>
                </div>
                <ul className="mt-4 space-y-2">
                  {checklist.items.filter((item) => item.status === "pending").map((item) => {
                    const overdueDays = checklistOverdueDays(item, checklist.today || indiaDate());
                    return (
                      <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-400/20 bg-slate-950/50 px-3 py-3 sm:px-4">
                        <span className="min-w-0 flex-1 text-sm font-medium text-slate-100">
                          {item.title}
                          {overdueDays > 0 && (
                            <span className="ml-2 inline-flex rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white">
                              OVERDUE ({overdueDays === 1 ? "Yesterday" : `${overdueDays} days pending`})
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          disabled={checklistBusyId === item.id}
                          onClick={() => void toggleChecklistItem(item)}
                          className="rounded-lg bg-emerald-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-50"
                        >
                          {checklistBusyId === item.id ? "Saving…" : "Mark Done"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {checklist && checklist.items.some((item) => item.status === "done") && (
              <section className="mt-4 rounded-2xl border border-slate-700 bg-slate-900 p-5 sm:p-6">
                <h2 className="text-lg font-bold text-white">Completed checklist items</h2>
                <ul className="mt-3 space-y-2">
                  {checklist.items.filter((item) => item.status === "done").map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-950/60 px-3 py-3 sm:px-4">
                      <span className="min-w-0 flex-1 text-sm text-slate-300">{item.title}</span>
                      <button
                        type="button"
                        disabled={checklistBusyId === item.id}
                        onClick={() => void toggleChecklistItem(item)}
                        className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                      >
                        {checklistBusyId === item.id ? "Saving…" : "Mark Pending"}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <Link href="/work-management" className="mt-6 block rounded-2xl border border-emerald-400/40 bg-gradient-to-r from-emerald-950 to-slate-900 p-6 shadow-lg transition hover:border-emerald-300 hover:from-emerald-900">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <span className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-300">Team &amp; Group Chat</span>
                  <h2 className="mt-1 text-2xl font-bold text-white">Staff Work</h2>
                  <p className="mt-1 max-w-2xl text-sm text-slate-300">
                    Chat with Admin, colleagues, and your work groups. Share updates, photos, PDFs, and voice notes.
                  </p>
                  <p className="mt-4 truncate text-sm text-slate-200">
                    {staffWorkPreview?.latestMessage
                      ? `${staffWorkPreview.latestMessage.senderName}: ${staffWorkPreview.latestMessage.text
                        || (staffWorkPreview.latestMessage.attachment?.mediaType.startsWith("audio/") ? "Voice note" : `Attachment: ${staffWorkPreview.latestMessage.attachment?.fileName ?? "file"}`)}`
                      : staffWorkPreview ? "No messages yet. Start a team conversation." : staffWorkPreviewError || "Loading latest team messages…"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="rounded-full bg-emerald-400/15 px-3 py-1 text-xs font-semibold text-emerald-200">Always available</span>
                  {staffWorkPreview && (
                    <span aria-label={`${staffWorkPreview.unreadCount} unread messages`} className="flex h-8 min-w-8 items-center justify-center rounded-full bg-emerald-400 px-2 text-sm font-bold text-slate-950">
                      {staffWorkPreview.unreadCount}
                    </span>
                  )}
                  <span className="text-xl text-emerald-200" aria-hidden="true">→</span>
                </div>
              </div>
            </Link>
            <section className="mt-8">
            <h2 className="text-lg font-semibold">Your assigned modules</h2>
            {availableModules.length ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {availableModules.map((module) => (
                  <Link key={module.id} href={module.href} className="rounded-xl border border-slate-800 bg-slate-900 p-5 transition hover:border-indigo-500 hover:bg-slate-900/80">
                    <span className="text-xs font-bold uppercase tracking-wider text-indigo-300">Assigned module</span>
                    <h3 className="mt-2 text-lg font-semibold">{module.label}</h3>
                    <p className="mt-2 text-sm text-slate-400">{module.id === "accounts-finance" ? "Access the Accounts & Finance hub and its sub-modules" : module.custom ? "Custom module assigned by your administrator" : worker.workerScopes?.[module.id]?.mode === "assigned" ? "Own records and explicitly assigned branches" : "Your own submitted records"}</p>
                    <span className="mt-5 inline-block text-sm font-semibold text-indigo-300">Open module →</span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-lg border border-slate-800 p-4 text-sm text-slate-400">No modules have been assigned yet. Contact your Admin.</p>
            )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
