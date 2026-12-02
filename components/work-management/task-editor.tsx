"use client";

import { useState, type FormEvent } from "react";
import {
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskDashboardData,
  type WorkTask,
} from "@/lib/types/work-management";

type TaskFormValues = Pick<WorkTask,
  | "title"
  | "description"
  | "category"
  | "clientId"
  | "projectId"
  | "assignedToId"
  | "department"
  | "priority"
  | "status"
  | "startDate"
  | "deadline"
  | "progress"
  | "remarks"
>;

const fieldClass = "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15";
const labelClass = "block text-xs font-semibold uppercase tracking-wide text-slate-600";

function today(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function valuesForTask(task?: WorkTask, data?: TaskDashboardData): TaskFormValues {
  if (task) {
    return {
      title: task.title,
      description: task.description,
      category: task.category,
      clientId: task.clientId,
      projectId: task.projectId,
      assignedToId: task.assignedToId,
      department: task.department,
      priority: task.priority,
      status: task.status,
      startDate: task.startDate,
      deadline: task.deadline,
      progress: task.progress,
      remarks: task.remarks,
    };
  }
  return {
    title: "",
    description: "",
    category: "Other",
    clientId: null,
    projectId: null,
    assignedToId: data?.assignees.find((assignee) => assignee.active)?.id ?? "",
    department: "",
    priority: "Medium",
    status: "Not Started",
    startDate: today(),
    deadline: "",
    progress: 0,
    remarks: "",
  };
}

async function responseError(response: Response, fallback: string): Promise<string> {
  const result: unknown = await response.json();
  return typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
    ? result.error
    : fallback;
}

export function TaskEditor({
  initialTask,
  data,
  isAdmin,
  onCancel,
  onSaved,
}: {
  initialTask?: WorkTask;
  data: TaskDashboardData;
  isAdmin: boolean;
  onCancel: () => void;
  onSaved: (task: WorkTask, warning?: string) => void;
}) {
  const [values, setValues] = useState<TaskFormValues>(() => valuesForTask(initialTask, data));
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const update = <K extends keyof TaskFormValues>(key: K, value: TaskFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload = isAdmin
        ? values
        : { status: values.status, progress: values.progress, remarks: values.remarks };
      const changed = !initialTask || Object.entries(payload).some(([key, value]) => (
        value !== initialTask[key as keyof WorkTask]
      ));
      if (initialTask && !changed && files.length === 0) {
        onSaved(initialTask);
        return;
      }

      let task = initialTask;
      if (changed) {
        const response = await fetch("/api/work-management", {
          method: initialTask ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(initialTask ? { id: initialTask.id, ...payload } : payload),
        });
        if (!response.ok) throw new Error(await responseError(response, "The task could not be saved."));
        task = await response.json() as WorkTask;
      }
      if (!task) throw new Error("The task could not be saved.");

      const failedFiles: string[] = [];
      for (const file of files) {
        const formData = new FormData();
        formData.set("file", file);
        const upload = await fetch(`/api/work-management/${encodeURIComponent(task.id)}/attachments`, {
          method: "POST",
          body: formData,
        });
        if (!upload.ok) failedFiles.push(`${file.name}: ${await responseError(upload, "upload failed")}`);
      }
      const warning = failedFiles.length
        ? `Task saved, but some attachments failed: ${failedFiles.join("; ")}. You can retry from the task details page.`
        : undefined;
      onSaved(task, warning);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The task could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-5">
      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</div>}
      {isAdmin ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={`${labelClass} sm:col-span-2`}>
            Task title *
            <input className={fieldClass} value={values.title} onChange={(event) => update("title", event.target.value)} maxLength={180} required />
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            Description *
            <textarea className={`${fieldClass} min-h-24 resize-y`} value={values.description} onChange={(event) => update("description", event.target.value)} maxLength={5000} required />
          </label>
          <label className={labelClass}>
            Category *
            <select className={fieldClass} value={values.category} onChange={(event) => update("category", event.target.value as TaskFormValues["category"])}>
              {TASK_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Assigned to *
            <select className={fieldClass} value={values.assignedToId} onChange={(event) => update("assignedToId", event.target.value)} required>
              <option value="">Select an employee</option>
              {data.assignees.map((assignee) => <option key={assignee.id} value={assignee.id} disabled={!assignee.active && assignee.id !== initialTask?.assignedToId}>{assignee.name}{assignee.active ? "" : " (Inactive)"}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Related client
            <select
              className={fieldClass}
              value={values.clientId ?? ""}
              onChange={(event) => {
                const clientId = event.target.value ? Number(event.target.value) : null;
                update("clientId", clientId);
                if (values.projectId !== null) {
                  const linkedProject = data.projects.find((project) => project.id === values.projectId);
                  if (linkedProject?.clientId !== null && linkedProject?.clientId !== undefined && clientId !== linkedProject.clientId) {
                    update("projectId", null);
                  }
                }
              }}
            >
              <option value="">No client linked</option>
              {data.clients.map((client) => <option key={client.id} value={client.id} disabled={!client.active && client.id !== initialTask?.clientId}>{client.name}{client.active ? "" : " (Inactive)"}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Related project
            <select
              className={fieldClass}
              value={values.projectId ?? ""}
              onChange={(event) => {
                const projectId = event.target.value ? Number(event.target.value) : null;
                update("projectId", projectId);
                const project = data.projects.find((item) => item.id === projectId);
                if (project?.clientId !== null && project?.clientId !== undefined) update("clientId", project.clientId);
              }}
            >
              <option value="">No project linked</option>
              {data.projects.filter((project) => project.archived
                ? project.id === initialTask?.projectId
                : values.clientId === null || project.clientId === null || project.clientId === values.clientId)
                .map((project) => <option key={project.id} value={project.id} disabled={project.archived && project.id !== initialTask?.projectId}>{project.name}{project.archived ? " (Archived)" : ""}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Department *
            <input className={fieldClass} value={values.department} onChange={(event) => update("department", event.target.value)} maxLength={120} required />
          </label>
          <label className={labelClass}>
            Priority *
            <select className={fieldClass} value={values.priority} onChange={(event) => update("priority", event.target.value as TaskFormValues["priority"])}>
              {TASK_PRIORITIES.map((priority) => <option key={priority} value={priority}>{priority}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Status *
            <select className={fieldClass} value={values.status} onChange={(event) => update("status", event.target.value as TaskFormValues["status"])}>
              {TASK_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Start date *
            <input className={fieldClass} type="date" value={values.startDate} onChange={(event) => update("startDate", event.target.value)} required />
          </label>
          <label className={labelClass}>
            Deadline *
            <input className={fieldClass} type="date" value={values.deadline} min={values.startDate} onChange={(event) => update("deadline", event.target.value)} required />
          </label>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="font-semibold text-slate-900">{initialTask?.title}</p>
          <p className="mt-1 text-sm text-slate-600">Employee updates are limited to status, progress, remarks, and attachments.</p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>
          Progress ({values.progress}%)
          <input className="mt-3 w-full accent-amber-500" type="range" min="0" max="100" step="1" value={values.progress} onChange={(event) => update("progress", Number(event.target.value))} />
          <input className={fieldClass} type="number" min="0" max="100" step="1" value={values.progress} onChange={(event) => update("progress", Number(event.target.value))} aria-label="Progress percentage" />
        </label>
        {!isAdmin && (
          <label className={labelClass}>
            Status *
            <select className={fieldClass} value={values.status} onChange={(event) => update("status", event.target.value as TaskFormValues["status"])}>
              {TASK_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </label>
        )}
        <label className={`${labelClass} sm:col-span-2`}>
          Remarks
          <textarea className={`${fieldClass} min-h-20 resize-y`} value={values.remarks} onChange={(event) => update("remarks", event.target.value)} maxLength={3000} />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          File attachments
          <input className={`${fieldClass} file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold`} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
          <span className="mt-1 block text-[11px] font-normal normal-case tracking-normal text-slate-500">PDF, JPG, PNG or WEBP; up to 10 MB per file and 20 files per task.</span>
        </label>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Cancel</button>
        <button type="submit" disabled={saving} className="rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-60">{saving ? "Saving…" : initialTask ? "Save task" : "Create task"}</button>
      </div>
    </form>
  );
}
