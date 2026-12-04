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
      className={`grid w-auto shrink-0 grid-cols-2 gap-2 sm:flex ${className}`}
    >
      <button
        type="button"
        onClick={() => router.back()}
        aria-label="Go back"
        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 sm:gap-2 sm:px-4"
      >
        <span aria-hidden="true">←</span>
        Back
      </button>
      <button
        type="button"
        onClick={() => router.forward()}
        aria-label="Go forward"
        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 sm:gap-2 sm:px-4"
      >
        Forward
        <span aria-hidden="true">→</span>
      </button>
    </nav>
  );
}
