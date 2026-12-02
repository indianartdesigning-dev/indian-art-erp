"use client";

import { useState } from "react";
import type { Dispatch, FormEvent, SetStateAction } from "react";
import { ERP_MODULES } from "@/lib/worker-modules";
import type { WorkerModuleId, WorkerScopes } from "@/lib/types/worker-access";
import type { PublicInstallationUser } from "@/lib/types/installation-user";

type WorkerAccount = PublicInstallationUser & {
  role: "worker";
  username: string;
  permissions: WorkerModuleId[];
  workerScopes: WorkerScopes;
  fullAccess?: boolean;
  archivedAt?: string;
};
type BranchOption = { key: string; label: string };
type ModuleOption = { id: WorkerModuleId; label: string; branches: BranchOption[]; custom?: boolean; supportsDataScope?: boolean };
type WorkerOptions = { modules: ModuleOption[] };

const workerModules = ERP_MODULES.filter((module) => module.workerEnabled);

function blankScopes(permissions: WorkerModuleId[], modules: ModuleOption[]): WorkerScopes {
  return Object.fromEntries(permissions
    .filter((id) => modules.find((module) => module.id === id)?.supportsDataScope)
    .map((id) => [id, { mode: "own", branchKeys: [] }])) as WorkerScopes;
}

function errorText(result: unknown, fallback: string): string {
  return typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
    ? result.error
    : fallback;
}

export default function WorkerManagementPanel() {
  const [expanded, setExpanded] = useState(false);
  const [workers, setWorkers] = useState<WorkerAccount[]>([]);
  const [options, setOptions] = useState<WorkerOptions>({ modules: [] });
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [addingModule, setAddingModule] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [createName, setCreateName] = useState("");
  const [createPhone, setCreatePhone] = useState("");
  const [createUsername, setCreateUsername] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [customModuleName, setCustomModuleName] = useState("");
  const [customModuleHref, setCustomModuleHref] = useState("");
  const [createPermissions, setCreatePermissions] = useState<WorkerModuleId[]>([]);
  const [createScopes, setCreateScopes] = useState<WorkerScopes>({});
  const [createFullAccess, setCreateFullAccess] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editUsername, setEditUsername] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editPermissions, setEditPermissions] = useState<WorkerModuleId[]>([]);
  const [editScopes, setEditScopes] = useState<WorkerScopes>({});
  const [editFullAccess, setEditFullAccess] = useState(false);
  const moduleOptions: ModuleOption[] = options.modules.length > 0
    ? options.modules
    : workerModules.map((module) => ({
      id: module.id,
      label: module.label,
      branches: [],
      supportsDataScope: module.workerEnabled && module.id !== "accounts-finance",
    }));

  const loadData = async () => {
    setError("");
    setLoading(true);
    try {
      const [workersResponse, optionsResponse] = await Promise.all([
        fetch("/api/auth/workers", { cache: "no-store" }),
        fetch("/api/auth/workers/options", { cache: "no-store" }),
      ]);
      const [workerData, optionData] = await Promise.all([workersResponse.json(), optionsResponse.json()]);
      if (!workersResponse.ok) throw new Error(errorText(workerData, "Staff accounts could not be loaded."));
      if (!optionsResponse.ok) throw new Error(errorText(optionData, "Staff options could not be loaded."));
      if (!Array.isArray(workerData) || typeof optionData !== "object" || optionData === null || !Array.isArray(optionData.modules)) {
        throw new Error("The worker management API returned an invalid response.");
      }
      setWorkers(workerData as WorkerAccount[]);
      setOptions(optionData as WorkerOptions);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Staff accounts could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  const togglePanel = () => {
    const opening = !expanded;
    setExpanded(opening);
    if (opening && workers.length === 0 && !loading) void loadData();
  };

  const updateSelection = (
    selected: WorkerModuleId[],
    setSelected: (next: WorkerModuleId[]) => void,
    setScopes: Dispatch<SetStateAction<WorkerScopes>>,
    moduleId: WorkerModuleId,
    checked: boolean,
    hasDataScope: boolean,
  ) => {
    const next = checked ? [...selected, moduleId] : selected.filter((item) => item !== moduleId);
    setSelected(next);
    setScopes((current) => {
      const scopes = { ...current };
      if (checked && hasDataScope) scopes[moduleId] ??= { mode: "own", branchKeys: [] };
      else delete scopes[moduleId];
      return scopes;
    });
  };

  const addCustomModule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setAddingModule(true);
    try {
      const response = await fetch("/api/auth/custom-modules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: customModuleName, href: customModuleHref }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorText(data, "Custom module could not be added."));
      setCustomModuleName("");
      setCustomModuleHref("");
      setMessage("Custom module added and available in staff permissions.");
      await loadData();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Custom module could not be added.");
    } finally {
      setAddingModule(false);
    }
  };

  const setScopeMode = (moduleId: WorkerModuleId, mode: "own" | "assigned", isEditing: boolean) => {
    const setter = isEditing ? setEditScopes : setCreateScopes;
    setter((current) => ({
      ...current,
      [moduleId]: {
        mode,
        branchKeys: mode === "assigned" ? current[moduleId]?.branchKeys ?? [] : [],
      },
    }));
  };

  const toggleBranch = (moduleId: WorkerModuleId, key: string, checked: boolean, isEditing: boolean) => {
    const setter = isEditing ? setEditScopes : setCreateScopes;
    setter((current) => {
      const scope = current[moduleId] ?? { mode: "assigned" as const, branchKeys: [] };
      const branchKeys = checked
        ? [...new Set([...scope.branchKeys, key])]
        : scope.branchKeys.filter((item) => item !== key);
      return { ...current, [moduleId]: { ...scope, mode: "assigned", branchKeys } };
    });
  };

  const submitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/workers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: createName,
          phone: createPhone,
          username: createUsername,
          password: createPassword,
          permissions: createPermissions,
          workerScopes: createScopes,
          fullAccess: createFullAccess,
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorText(data, "Staff account could not be created."));
      setCreateName("");
      setCreatePhone("");
      setCreateUsername("");
      setCreatePassword("");
      setCreatePermissions([]);
      setCreateScopes({});
      setCreateFullAccess(false);
      setMessage("Staff account created.");
      await loadData();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Staff account could not be created.");
    } finally {
      setSubmitting(false);
    }
  };

  const beginEdit = (worker: WorkerAccount) => {
    setError("");
    setMessage("");
    setEditingId(worker.id);
    setEditName(worker.name);
    setEditPhone(worker.phone ?? "");
    setEditUsername(worker.username);
    setEditPassword("");
    setEditPermissions([...worker.permissions]);
    setEditScopes(structuredClone(worker.workerScopes ?? blankScopes(worker.permissions, moduleOptions)));
    setEditFullAccess(worker.fullAccess === true);
  };

  const submitEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingId) return;
    setError("");
    setMessage("");
    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/workers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingId,
          name: editName,
          phone: editPhone,
          username: editUsername,
          password: editPassword,
          permissions: editPermissions,
          workerScopes: editScopes,
          fullAccess: editFullAccess,
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorText(data, "Staff account could not be updated."));
      setEditingId(null);
      setMessage("Staff permissions and account details updated.");
      await loadData();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Staff account could not be updated.");
    } finally {
      setSubmitting(false);
    }
  };

  const updateAccount = async (worker: WorkerAccount, changes: Record<string, unknown>) => {
    setError("");
    setMessage("");
    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/workers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: worker.id, ...changes }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorText(data, "Staff account could not be updated."));
      setMessage("Staff access updated.");
      await loadData();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Staff account could not be updated.");
    } finally {
      setSubmitting(false);
    }
  };

  const deleteWorker = async (worker: WorkerAccount) => {
    if (!window.confirm(`Permanently revoke ${worker.name}'s staff login? Submitted work records will be retained.`)) return;
    setError("");
    setMessage("");
    setSubmitting(true);
    try {
      const response = await fetch(`/api/auth/workers?id=${encodeURIComponent(worker.id)}`, { method: "DELETE" });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(errorText(data, "Staff access could not be revoked."));
      setMessage("Staff login permanently revoked. Existing work records remain intact.");
      await loadData();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Staff access could not be revoked.");
    } finally {
      setSubmitting(false);
    }
  };

  const renderPermissionFields = (
    selected: WorkerModuleId[],
    setSelected: (next: WorkerModuleId[]) => void,
    scopes: WorkerScopes,
    setScopes: Dispatch<SetStateAction<WorkerScopes>>,
    fullAccess: boolean,
    setFullAccess: (value: boolean) => void,
    isEditing: boolean,
  ) => (
    <div className="mt-4 space-y-3">
      <label className="flex items-center gap-3 rounded-lg border border-indigo-400/40 bg-indigo-400/10 p-3 text-sm font-semibold text-indigo-100">
        <input type="checkbox" checked={fullAccess} onChange={(event) => setFullAccess(event.target.checked)} />
        Full Permission — complete Admin dashboard and ERP access
      </label>
      <div className="grid gap-3 md:grid-cols-2">
        {moduleOptions.map((module) => {
          const moduleId = module.id;
          const scope = scopes[moduleId] ?? { mode: "own" as const, branchKeys: [] };
          const branchOptions = module.branches;
          return (
            <fieldset key={moduleId} className="rounded-lg border border-slate-700 p-3">
              <label className="flex items-center gap-3 text-sm font-semibold text-slate-100">
                <input type="checkbox" checked={selected.includes(moduleId)} onChange={(event) => updateSelection(selected, setSelected, setScopes, moduleId, event.target.checked, module.supportsDataScope === true)} />
                {module.label}
              </label>
              {selected.includes(moduleId) && module.supportsDataScope && (
                <div className="mt-3 border-t border-slate-700 pt-3">
                  <label className="block text-xs font-medium text-slate-300">Data scope</label>
                  <select value={scope.mode} onChange={(event) => setScopeMode(moduleId, event.target.value as "own" | "assigned", isEditing)} className="mt-1 w-full rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white">
                    <option value="own">Own records only</option>
                    <option value="assigned">Own records + assigned branches</option>
                  </select>
                  {scope.mode === "assigned" && (
                    branchOptions.length > 0 ? (
                      <div className="mt-2 max-h-36 space-y-1 overflow-y-auto">
                        {branchOptions.map((branch) => (
                          <label key={branch.key} className="flex items-start gap-2 text-xs text-slate-300">
                            <input type="checkbox" checked={scope.branchKeys.includes(branch.key)} onChange={(event) => toggleBranch(moduleId, branch.key, event.target.checked, isEditing)} />
                            <span>{branch.label}</span>
                          </label>
                        ))}
                      </div>
                    ) : <p className="mt-2 text-xs text-amber-300">No existing branch records are available to assign.</p>
                  )}
                </div>
              )}
            </fieldset>
          );
        })}
      </div>
    </div>
  );

  return (
    <section className="mb-8 rounded-2xl border border-slate-700 bg-slate-900 text-white shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-lg font-bold">Staff ID &amp; Permissions</h2>
          <p className="mt-1 text-sm text-slate-400">Create accounts, assign module and branch access, and revoke access without deleting work history. Existing API protections remain in effect.</p>
        </div>
        <button type="button" onClick={togglePanel} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold hover:bg-indigo-500">
          {expanded ? "Close staff panel" : "Manage staff"}
        </button>
      </div>

      {expanded && (
        <div className="space-y-6 border-t border-slate-700 p-5">
          {error && <div role="alert" className="rounded-lg border border-red-500/40 bg-red-950/60 p-3 text-sm text-red-200">{error}</div>}
          {message && <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-950/60 p-3 text-sm text-emerald-200">{message}</div>}
          {loading && <p className="text-sm text-slate-400">Loading staff accounts and branch options…</p>}
          <form onSubmit={addCustomModule} className="rounded-xl border border-indigo-400/40 bg-indigo-950/30 p-4">
            <h3 className="font-semibold">Add Custom Module / Button</h3>
            <p className="mt-1 text-xs text-slate-400">Add an internal destination and make it available as a staff permission option.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <input required maxLength={80} value={customModuleName} onChange={(event) => setCustomModuleName(event.target.value)} placeholder="Module or button name" aria-label="Custom module name" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
              <input required maxLength={500} value={customModuleHref} onChange={(event) => setCustomModuleHref(event.target.value)} placeholder="/destination-path" aria-label="Custom module destination path" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
              <button type="submit" disabled={addingModule || loading} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold hover:bg-indigo-500 disabled:opacity-50">{addingModule ? "Adding…" : "Add Module"}</button>
            </div>
          </form>
          <form onSubmit={submitCreate} className="rounded-xl border border-slate-700 bg-slate-950/60 p-4">
            <h3 className="font-semibold">Create staff account</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <input required maxLength={80} value={createName} onChange={(event) => setCreateName(event.target.value)} placeholder="Staff name" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
              <input required maxLength={40} value={createPhone} onChange={(event) => setCreatePhone(event.target.value)} placeholder="Mobile number" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
              <input required minLength={3} maxLength={40} pattern="[A-Za-z0-9._-]+" autoComplete="off" value={createUsername} onChange={(event) => setCreateUsername(event.target.value)} placeholder="Username / ID" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
              <input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={createPassword} onChange={(event) => setCreatePassword(event.target.value)} placeholder="Password (12+ characters)" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
            </div>
            {renderPermissionFields(createPermissions, setCreatePermissions, createScopes, setCreateScopes, createFullAccess, setCreateFullAccess, false)}
            <button type="submit" disabled={submitting || loading} className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold hover:bg-emerald-500 disabled:opacity-50">Create staff account</button>
          </form>

          <div className="space-y-3">
            <h3 className="font-semibold">Staff ({workers.length})</h3>
            {workers.length === 0 && !loading && <p className="rounded-lg border border-slate-700 p-4 text-sm text-slate-400">No staff accounts have been created.</p>}
            {workers.map((worker) => (
              <article key={worker.id} className="rounded-xl border border-slate-700 bg-slate-950/40 p-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h4 className="font-semibold">{worker.name} <span className="text-xs font-normal text-slate-400">· @{worker.username}</span></h4>
                    <p className="mt-1 text-xs text-slate-400">{worker.phone || "No phone number"} · {worker.fullAccess ? "Full Permission" : `${worker.permissions.length} module permission(s)`}</p>
                    <span className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${worker.archivedAt ? "bg-red-500/15 text-red-200" : worker.active ? "bg-emerald-500/15 text-emerald-200" : "bg-amber-500/15 text-amber-200"}`}>
                      {worker.archivedAt ? "Deleted" : worker.active ? "Active" : "Deactivated"}
                    </span>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {worker.permissions.map((id) => <span key={id} className="rounded-full bg-slate-800 px-2 py-1 text-[11px] text-slate-300">{moduleOptions.find((module) => module.id === id)?.label ?? id}</span>)}
                      {worker.fullAccess && <span className="rounded-full bg-indigo-500/20 px-2 py-1 text-[11px] text-indigo-200">Full Permission</span>}
                      {worker.permissions.length === 0 && !worker.fullAccess && <span className="text-xs text-slate-500">No module access</span>}
                    </div>
                    {worker.archivedAt && <p className="mt-2 text-xs text-red-300">Deleted · access permanently revoked</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!worker.archivedAt && (
                      <>
                        <button type="button" disabled={submitting} onClick={() => beginEdit(worker)} className="rounded-md border border-slate-600 px-3 py-1.5 text-xs font-semibold hover:bg-slate-800">Edit account &amp; permissions</button>
                        <button type="button" disabled={submitting} onClick={() => void updateAccount(worker, { active: !worker.active })} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${worker.active ? "bg-amber-500/15 text-amber-200" : "bg-emerald-500/15 text-emerald-200"}`}>{worker.active ? "Deactivate" : "Activate"}</button>
                        <button type="button" disabled={submitting} onClick={() => void deleteWorker(worker)} className="rounded-md bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/25">Delete user</button>
                      </>
                    )}
                    {worker.archivedAt && <span className="rounded-md bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-200">Deleted</span>}
                  </div>
                </div>
                {editingId === worker.id && (
                  <form onSubmit={submitEdit} className="mt-4 border-t border-slate-700 pt-4">
                    <h4 className="font-semibold">Edit {worker.name}</h4>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <input required maxLength={80} value={editName} onChange={(event) => setEditName(event.target.value)} aria-label="Staff name" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm" />
                      <input maxLength={40} value={editPhone} onChange={(event) => setEditPhone(event.target.value)} aria-label="Mobile number" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm" />
                      <input required minLength={3} maxLength={40} pattern="[A-Za-z0-9._-]+" value={editUsername} onChange={(event) => setEditUsername(event.target.value)} aria-label="Username" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm" />
                      <input minLength={12} maxLength={128} type="password" autoComplete="new-password" value={editPassword} onChange={(event) => setEditPassword(event.target.value)} placeholder="Leave password blank to keep it" aria-label="New password" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm" />
                    </div>
                    {renderPermissionFields(editPermissions, setEditPermissions, editScopes, setEditScopes, editFullAccess, setEditFullAccess, true)}
                    <div className="mt-4 flex gap-2">
                      <button type="submit" disabled={submitting} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold hover:bg-indigo-500 disabled:opacity-50">Save changes</button>
                      <button type="button" onClick={() => setEditingId(null)} className="rounded-lg border border-slate-600 px-4 py-2 text-sm font-semibold">Cancel</button>
                    </div>
                  </form>
                )}
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
