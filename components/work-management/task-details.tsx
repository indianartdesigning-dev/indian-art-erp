"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { TaskEditor } from "@/components/work-management/task-editor";
import type { TaskDashboardData, TaskDetailData, WorkTask } from "@/lib/types/work-management";

async function apiError(response: Response, fallback: string): Promise<string> {
  const result: unknown = await response.json();
  return typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
    ? result.error
    : fallback;
}

function dateLabel(value: string): string {
  return value ? new Date(`${value}T00:00:00.000Z`).toLocaleDateString("en-IN", { timeZone: "UTC" }) : "—";
}

async function fetchTaskData(taskId: string): Promise<{ detail: TaskDetailData; dashboard: TaskDashboardData }> {
  const [detailResponse, dashboardResponse] = await Promise.all([
    fetch(`/api/work-management/${encodeURIComponent(taskId)}`, { cache: "no-store" }),
    fetch("/api/work-management", { cache: "no-store" }),
  ]);
  if (!detailResponse.ok) throw new Error(await apiError(detailResponse, "Task details could not be loaded."));
  if (!dashboardResponse.ok) throw new Error(await apiError(dashboardResponse, "Task access could not be verified."));
  const [detail, dashboard] = await Promise.all([detailResponse.json(), dashboardResponse.json()]);
  return { detail: detail as TaskDetailData, dashboard: dashboard as TaskDashboardData };
}

export default function WorkTaskDetails({ taskId }: { taskId: string }) {
  const [detail, setDetail] = useState<TaskDetailData | null>(null);
  const [dashboard, setDashboard] = useState<TaskDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await fetchTaskData(taskId);
      setDetail(result.detail);
      setDashboard(result.dashboard);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Task details could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    let active = true;
    void fetchTaskData(taskId)
      .then((result) => {
        if (active) {
          setDetail(result.detail);
          setDashboard(result.dashboard);
        }
      })
      .catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : "Task details could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [taskId]);

  const task = detail?.task;
  const canEdit = Boolean(task && dashboard && (
    dashboard.currentUser.role === "admin" || task.assignedToId === dashboard.currentUser.id
  ));

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
        <Link href="/work-management" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-slate-600 hover:text-slate-950">← Staff Work</Link>
        {error && <div role="alert" className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
        {message && <div role="status" className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</div>}
        {loading && !detail ? <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading task details…</p>
          : !task || !detail || !dashboard ? <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Task details are unavailable.</p>
            : (
              <>
                <header className="mb-5 flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-bold text-amber-800">{task.taskNumber}</p>
                    <h1 className="mt-1 break-words text-2xl font-bold tracking-tight text-slate-950">{task.title}</h1>
                    <p className="mt-2 text-sm text-slate-500">{task.category} · {task.department} · Assigned to {task.assignedToName}</p>
                  </div>
                  {canEdit && <button type="button" onClick={() => setEditing((current) => !current)} className="rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400">{editing ? "Close editor" : "Edit task"}</button>}
                </header>

                {editing && canEdit && (
                  <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h2 className="mb-4 text-lg font-bold">Update task</h2>
                    <TaskEditor
                      initialTask={task}
                      data={dashboard}
                      isAdmin={dashboard.currentUser.role === "admin"}
                      onCancel={() => setEditing(false)}
                      onSaved={async (savedTask: WorkTask, warning?: string) => {
                        setEditing(false);
                        setMessage(warning ?? `Task ${savedTask.taskNumber} was updated.`);
                        await load();
                      }}
                    />
                  </section>
                )}

                <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
                  <div className="space-y-4">
                    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-lg font-bold">Task overview</h2>
                        <span className={`rounded-full px-3 py-1 text-xs font-bold ${task.status === "Completed" ? "bg-emerald-100 text-emerald-800" : task.status === "On Hold" || task.status === "Cancelled" ? "bg-rose-100 text-rose-800" : "bg-blue-100 text-blue-800"}`}>{task.status}</span>
                      </div>
                      <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{task.description}</p>
                      <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
                        <DetailItem label="Client" value={task.clientName || "Not linked"} />
                        <DetailItem label="Project" value={task.projectName || "Not linked"} />
                        <DetailItem label="Priority" value={task.priority} />
                        <DetailItem label="Assigned to" value={task.assignedToName} />
                        <DetailItem label="Start date" value={dateLabel(task.startDate)} />
                        <DetailItem label="Deadline" value={dateLabel(task.deadline)} />
                      </div>
                      <div className="mt-5">
                        <div className="mb-1.5 flex justify-between text-xs font-semibold text-slate-600"><span>Progress</span><span>{task.progress}%</span></div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-amber-500 transition-all" style={{ width: `${task.progress}%` }} /></div>
                      </div>
                      {task.remarks && <div className="mt-5 rounded-lg bg-slate-50 p-3"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Latest remarks</p><p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{task.remarks}</p></div>}
                    </section>

                    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-bold">Attachments</h2><span className="text-xs text-slate-500">{detail.attachments.length} / 20</span></div>
                      {detail.attachments.length === 0 ? <p className="mt-3 text-sm text-slate-500">No files attached to this task.</p> : (
                        <ul className="mt-3 divide-y divide-slate-100">
                          {detail.attachments.map((attachment) => (
                            <li key={attachment.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                              <div className="min-w-0"><Link href={attachment.url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-semibold text-blue-700 hover:underline">{attachment.fileName}</Link><p className="mt-1 text-xs text-slate-500">Added by {attachment.uploadedByName} · {(attachment.size / 1024 / 1024).toFixed(2)} MB</p></div>
                              <span className="text-xs text-slate-500">{dateLabel(attachment.uploadedAt.slice(0, 10))}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  </div>

                  <section className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h2 className="text-lg font-bold">Activity timeline</h2>
                    {detail.activities.length === 0 ? <p className="mt-3 text-sm text-slate-500">No activity recorded.</p> : (
                      <ol className="mt-4 space-y-4">
                        {detail.activities.map((activity, index) => (
                          <li key={activity.id} className="relative pl-6">
                            {index < detail.activities.length - 1 && <span aria-hidden="true" className="absolute left-[7px] top-4 h-full w-px bg-slate-200" />}
                            <span aria-hidden="true" className="absolute left-0 top-1 h-4 w-4 rounded-full border-[3px] border-amber-400 bg-white" />
                            <p className="text-sm font-semibold text-slate-800">{activity.message}</p>
                            <p className="mt-1 text-xs text-slate-500">{activity.actorName} · {new Date(activity.createdAt).toLocaleString("en-IN", { timeZone: "UTC" })} UTC</p>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                </div>
              </>
            )}
      </div>
    </main>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 break-words text-sm font-semibold text-slate-800">{value}</p></div>;
}
