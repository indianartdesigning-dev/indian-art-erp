"use client";

import { useRouter } from "next/navigation";

type HistoryNavigationProps = {
  className?: string;
};

export default function HistoryNavigation({ className = "" }: HistoryNavigationProps) {
  const router = useRouter();

  return (
    <nav
      aria-label="Browser history"
      className={`grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto ${className}`}
    >
      <button
        type="button"
        onClick={() => router.back()}
        aria-label="Go back"
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 sm:w-auto sm:px-4"
      >
        <span aria-hidden="true">←</span>
        Back
      </button>
      <button
        type="button"
        onClick={() => router.forward()}
        aria-label="Go forward"
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 sm:w-auto sm:px-4"
      >
        Forward
        <span aria-hidden="true">→</span>
      </button>
    </nav>
  );
}
