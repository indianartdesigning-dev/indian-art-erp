"use client";

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900">
      <section role="alert" className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <h1 className="text-xl font-bold">This page encountered a problem</h1>
        <p className="mt-2 text-sm text-slate-600">Your saved records have not been changed. Try again or reload the page.</p>
        {error.digest && <p className="mt-2 text-xs text-slate-500">Error reference: {error.digest}</p>}
        <div className="mt-5 flex justify-center gap-3">
          <button type="button" onClick={reset} className="min-h-11 rounded-md border border-slate-300 px-4 font-semibold hover:bg-slate-50">Try again</button>
          <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-md bg-amber-500 px-4 font-semibold text-slate-950 hover:bg-amber-400">Reload Page</button>
        </div>
      </section>
    </main>
  );
}
