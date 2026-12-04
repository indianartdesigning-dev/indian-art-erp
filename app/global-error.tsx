"use client";

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  return (
    <html lang="en">
      <body>
        <main style={{ display: "grid", minHeight: "100vh", placeItems: "center", padding: "24px", fontFamily: "Arial, sans-serif" }}>
          <section role="alert" style={{ maxWidth: "420px", textAlign: "center" }}>
            <h1>Something went wrong</h1>
            <p>Your saved records have not been changed. Reload the page to try again.</p>
            {error.digest && <p style={{ fontSize: "12px", color: "#64748b" }}>Error reference: {error.digest}</p>}
            <button type="button" onClick={() => window.location.reload()} style={{ minHeight: "44px", padding: "0 18px", border: 0, borderRadius: "6px", background: "#f59e0b", fontWeight: 700 }}>
              Reload Page
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
