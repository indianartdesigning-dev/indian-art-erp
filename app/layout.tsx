import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { connection } from "next/server";
import Script from "next/script";
import DataBackupActions from "@/components/data-backup-actions";
import ErpUiTranslator from "@/components/erp-ui-translator";
import GlobalHistoryNavigation from "@/components/global-history-navigation";
import "./globals.css";

export const instant = false;

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const browserRecoveryBootstrap = `(() => {
  const workerUrl = new URL("/sw.js?version=network-only-v1", window.location.origin).href;
  const migrationKey = "indian-art-erp:network-worker-v1";
  const reloadKey = "indian-art-erp:chunk-recovery-attempted";

  function readMigrationState() {
    try {
      return window.localStorage.getItem(migrationKey) === "done";
    } catch (error) {
      console.warn("Could not read service-worker migration state:", error);
      try {
        return window.sessionStorage.getItem(migrationKey) === "done";
      } catch (sessionError) {
        console.warn("Could not read session migration state:", sessionError);
        return false;
      }
    }
  }

  function saveMigrationState() {
    try {
      window.localStorage.setItem(migrationKey, "done");
    } catch (error) {
      console.warn("Could not persist service-worker migration state:", error);
      try {
        window.sessionStorage.setItem(migrationKey, "done");
      } catch (sessionError) {
        console.warn("Could not persist session migration state:", sessionError);
      }
    }
  }

  async function repairBrowserState(forcePurge) {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      const staleRegistrations = registrations.filter((registration) => {
        const workers = [registration.installing, registration.waiting, registration.active].filter(Boolean);
        return forcePurge || workers.length === 0 || workers.every((worker) => worker.scriptURL !== workerUrl);
      });
      await Promise.all(staleRegistrations.map(async (registration) => {
        const unregistered = await registration.unregister();
        if (!unregistered) console.warn("A stale service worker could not be unregistered:", registration.scope);
      }));

      if (forcePurge || staleRegistrations.length > 0) {
        if ("caches" in window) {
          const cacheNames = await window.caches.keys();
          const deletionResults = await Promise.all(cacheNames.map((cacheName) => window.caches.delete(cacheName)));
          if (deletionResults.some((deleted) => !deleted)) {
            console.error("One or more old browser caches could not be deleted.");
          }
        }
      }

      try {
        await navigator.serviceWorker.register(workerUrl, { scope: "/" });
      } catch (registrationError) {
        console.warn("Service worker registration is unavailable:", registrationError);
        return;
      }
      saveMigrationState();
    } catch (error) {
      console.error("Automatic browser cache/service-worker recovery failed:", error);
    }
  }

  if (readMigrationState()) {
    void repairBrowserState(false);
  } else {
    void repairBrowserState(true);
  }

  function isChunkFailure(value) {
    const message = value && typeof value === "object"
      ? [value.name, value.message, value.stack].filter(Boolean).join(" ")
      : String(value);
    return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(message);
  }

  function recoverFromChunkFailure(value) {
    if (!isChunkFailure(value)) return;
    try {
      if (window.sessionStorage.getItem(reloadKey) === "attempted") return;
      window.sessionStorage.setItem(reloadKey, "attempted");
    } catch (error) {
      console.error("Chunk recovery was skipped because a one-time reload guard is unavailable:", error);
      return;
    }
    void repairBrowserState(true).finally(() => window.location.reload());
  }

  window.addEventListener("error", recoverFromChunkFailure);
  window.addEventListener("unhandledrejection", (event) => recoverFromChunkFailure(event.reason));
})();`;

export const metadata: Metadata = {
  title: "Indian Art",
  description: "Indian Art ERP for company-wise accounting, quotations, clients, products, purchases, and payments.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  await connection();

  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full overflow-x-hidden antialiased`}
    >
      <body className="min-h-full flex flex-col overflow-x-hidden">
        <Script
          id="erp-browser-recovery"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: browserRecoveryBootstrap }}
        />
        <ErpUiTranslator>
          <GlobalHistoryNavigation />
          <DataBackupActions />
          {children}
        </ErpUiTranslator>
      </body>
    </html>
  );
}

