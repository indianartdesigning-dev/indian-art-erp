"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { dataBackupModuleForPath } from "@/lib/data-backup-modules";

type BackupApiResponse = {
  error?: string;
  importedCount?: number;
  preservedCount?: number;
  recordCount?: number;
};

type Notice = { pathname: string; message: string };

function responseError(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null && "error" in payload
    && typeof payload.error === "string" && payload.error.trim()) {
    return payload.error;
  }
  return fallback;
}

function backupRecordCount(value: unknown): number | null {
  if (typeof value !== "object" || value === null || !("stores" in value)
    || typeof value.stores !== "object" || value.stores === null || Array.isArray(value.stores)) {
    return null;
  }
  const stores = Object.values(value.stores);
  if (!stores.every(Array.isArray)) return null;
  return stores.reduce<number>((total, records) => total + records.length, 0);
}

function localDateStamp(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export default function DataBackupActions() {
  const pathname = usePathname();
  const backupModule = dataBackupModuleForPath(pathname);
  const [authState, setAuthState] = useState({ pathname: "", isAdmin: false });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();

    void fetch("/api/auth", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload: unknown = await response.json();
        if (!response.ok) throw new Error(responseError(payload, "Could not verify the current user."));
        const user = typeof payload === "object" && payload !== null && "user" in payload
          ? payload.user
          : null;
        setAuthState({
          pathname,
          isAdmin: typeof user === "object" && user !== null && "role" in user && user.role === "admin",
        });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.error("Could not check data backup permissions:", error);
        setAuthState({ pathname, isAdmin: false });
      });

    return () => controller.abort();
  }, [pathname]);

  const isAdmin = authState.pathname === pathname && authState.isAdmin;
  if (!backupModule || !isAdmin) return null;
  const activeModule = backupModule;

  async function exportData() {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/data-backup?module=${encodeURIComponent(activeModule.id)}`, { cache: "no-store" });
      if (!response.ok) {
        const payload: unknown = await response.json();
        throw new Error(responseError(payload, "The backup could not be exported."));
      }

      const file = await response.blob();
      const url = URL.createObjectURL(file);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `indian-art-${activeModule.id}-${localDateStamp()}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice({ pathname, message: "Backup downloaded." });
    } catch (error) {
      setNotice({ pathname, message: error instanceof Error ? error.message : "The backup could not be exported." });
    } finally {
      setBusy(false);
    }
  }

  async function importData(file: File) {
    setBusy(true);
    setNotice(null);
    try {
      const backup: unknown = JSON.parse(await file.text());
      const recordCount = backupRecordCount(backup);
      if (typeof backup !== "object" || backup === null
        || !("format" in backup) || backup.format !== "indian-art-erp-backup"
        || !("version" in backup) || backup.version !== 1
        || !("module" in backup) || backup.module !== activeModule.id
        || recordCount === null) {
        throw new Error(`Choose a valid ${activeModule.label} backup file.`);
      }

      const confirmation = window.confirm(
        `Found ${recordCount} records. Restore missing records only? Existing matching records will be preserved.`,
      );
      if (!confirmation) return;

      const formData = new FormData();
      formData.set("module", activeModule.id);
      formData.set("file", file, file.name);
      const response = await fetch("/api/data-backup", {
        method: "POST",
        body: formData,
      });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(result, "The backup could not be imported."));
      const summary = result as BackupApiResponse;
      setNotice({
        pathname,
        message: `Imported ${summary.importedCount ?? 0} records successfully; ${summary.preservedCount ?? 0} existing records preserved.`,
      });
      window.setTimeout(() => window.location.reload(), 1200);
    } catch (error) {
      setNotice({ pathname, message: error instanceof Error ? error.message : "The backup could not be imported." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className={`relative z-[60] mx-3 my-2 w-fit max-w-[calc(100%-1.5rem)] rounded-xl border border-slate-200 bg-white p-2 shadow-lg sm:fixed sm:bottom-24 sm:right-4 sm:mx-0 sm:my-0 sm:max-w-[calc(100vw-2rem)] ${pathname === "/accounts-finance/summary" ? "print:hidden" : ""}`}>
      <div className="flex items-center gap-2">
        <span className="hidden px-1 text-xs font-semibold text-slate-600 sm:inline">{activeModule.label}</span>
        <button
          type="button"
          onClick={exportData}
          disabled={busy}
          className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:cursor-wait disabled:opacity-60"
        >
          Export Data
        </button>
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={busy}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
        >
          Import Data
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void importData(file);
          }}
        />
      </div>
      {notice?.pathname === pathname && <p role="status" className="mt-2 max-w-80 text-xs text-slate-700">{notice.message}</p>}
    </aside>
  );
}
