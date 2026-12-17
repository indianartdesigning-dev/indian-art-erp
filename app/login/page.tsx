"use client";

import { useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { clearReferenceFetchCache } from "@/lib/reference-fetch-cache";

type LoginResult = {
  user?: { role?: string; fullAccess?: boolean };
  error?: string;
  otpRequired?: boolean;
  challenge?: string;
  expiresInSeconds?: number;
};

function subscribeToLocation(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

function recoveryTokenFromLocation(): string {
  const token = new URLSearchParams(window.location.hash.slice(1)).get("recovery") ?? "";
  return /^[A-Za-z0-9_-]{40,60}$/.test(token) ? token : "";
}

export default function LoginPage() {
  const router = useRouter();
  const recoveryToken = useSyncExternalStore(subscribeToLocation, recoveryTokenFromLocation, () => "");
  const resetSucceeded = useSyncExternalStore(
    subscribeToLocation,
    () => new URLSearchParams(window.location.search).get("reset") === "success",
    () => false,
  );
  const [pin, setPin] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginMode, setLoginMode] = useState<"pin" | "worker">("pin");
  const [confirmPin, setConfirmPin] = useState("");
  const [recoveryRequested, setRecoveryRequested] = useState(false);
  const [requestingRecovery, setRequestingRecovery] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [recoveryCompleted, setRecoveryCompleted] = useState(false);
  const [otpChallenge, setOtpChallenge] = useState("");
  const [otp, setOtp] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    clearReferenceFetchCache();
    setSubmitting(true);
    try {
      if (otpChallenge) {
        const response = await fetch("/api/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "verifyAdminOtp", challenge: otpChallenge, otp }),
          signal: AbortSignal.timeout(15_000),
        });
        const result = await response.json() as LoginResult;
        if (!response.ok) throw new Error(result.error || "OTP verification failed.");
        const role = result.user?.role;
        if (role !== "admin") throw new Error("The verified account does not have administrator access.");
        const next = new URLSearchParams(window.location.search).get("next") ?? "/";
        router.replace(next.startsWith("/") && !next.startsWith("//") ? next : "/");
        return;
      }
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loginMode === "pin" ? { pin } : { username, password }),
        signal: AbortSignal.timeout(15_000),
      });
      const result = await response.json() as LoginResult;
      if (!response.ok) throw new Error(result.error || "PIN sign-in failed.");
      if (result.otpRequired && result.challenge) {
        setOtpChallenge(result.challenge);
        setOtp("");
        setPin("");
        setMessage(`A 6-digit OTP was sent to indianarterp@gmail.com and indianart.admin@gmail.com. Enter it below before it expires.${result.expiresInSeconds ? ` (${Math.floor(result.expiresInSeconds / 60)} minutes)` : ""}`);
        return;
      }
      const role = result.user?.role;
      if (role === "gsb_worker") {
        router.replace("/gsb-amc");
        return;
      }
      if (role === "field_technician") {
        router.replace("/installations");
        return;
      }
      if (role === "worker" && result.user?.fullAccess) {
        const next = new URLSearchParams(window.location.search).get("next") ?? "/";
        router.replace(next.startsWith("/") && !next.startsWith("//") ? next : "/");
        return;
      }
      if (role === "worker") {
        router.replace("/worker");
        return;
      }
      if (role === "admin") {
        const next = new URLSearchParams(window.location.search).get("next") ?? "/";
        router.replace(next.startsWith("/") && !next.startsWith("//") ? next : "/");
        return;
      }
      throw new Error("The PIN response did not include an access role.");
    } catch (loginError) {
      setError(loginError instanceof DOMException && loginError.name === "TimeoutError"
        ? "Sign-in timed out. Check your connection and try again."
        : loginError instanceof Error ? loginError.message : "Sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const requestRecovery = async () => {
    setError("");
    setMessage("");
    setSubmitting(true);
    setRequestingRecovery(true);
    try {
      const response = await fetch("/api/auth/recovery", {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
      });
      const result = await response.json() as { error?: string; recoveryEmail?: string };
      if (!response.ok) throw new Error(result.error || "Recovery email could not be sent.");
      setRecoveryRequested(true);
      setMessage(`A single-use administrator PIN reset link has been sent to ${result.recoveryEmail || "the configured recovery inbox"}. Check the inbox and spam folder.`);
    } catch (recoveryError) {
      setError(recoveryError instanceof DOMException && recoveryError.name === "TimeoutError"
        ? "PIN recovery timed out. Check your connection and try again."
        : recoveryError instanceof Error ? recoveryError.message : "Recovery email could not be sent.");
    } finally {
      setRequestingRecovery(false);
      setSubmitting(false);
    }
  };

  const resetPin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (pin !== confirmPin) {
      setError("The PIN entries do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: recoveryToken, pin }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "PIN could not be reset.");
      setPin("");
      setConfirmPin("");
      setMessage("Administrator PIN reset successfully. Sign in with your new PIN.");
      setRecoveryCompleted(true);
      window.history.replaceState(null, "", "/login?reset=success");
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "PIN could not be reset.");
    } finally {
      setSubmitting(false);
    }
  };

  if (recoveryToken && !recoveryCompleted) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-5 py-10 text-slate-900">
        <form onSubmit={resetPin} className="w-full max-w-md rounded-2xl bg-white p-7 shadow-2xl sm:p-9">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-700">Indian Art ERP</p>
          <h1 className="mt-3 text-2xl font-bold">Reset Administrator PIN</h1>
          <p className="mt-2 text-sm text-slate-500">Choose a new 8–20 digit PIN. The recovery link expires after 30 minutes.</p>
          {(message || (resetSucceeded && "Administrator PIN reset successfully. Sign in with your new PIN.")) && <div role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message || "Administrator PIN reset successfully. Sign in with your new PIN."}</div>}
          {error && <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
          <label className="mt-6 block text-sm font-semibold text-slate-700" htmlFor="new-pin">New administrator PIN</label>
          <input id="new-pin" type="password" inputMode="numeric" pattern="[0-9]{8,20}" minLength={8} maxLength={20} required value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 20))} className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 text-lg tracking-[0.35em] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" placeholder="8–20 digits" />
          <label className="mt-4 block text-sm font-semibold text-slate-700" htmlFor="confirm-pin">Confirm new PIN</label>
          <input id="confirm-pin" type="password" inputMode="numeric" pattern="[0-9]{8,20}" minLength={8} maxLength={20} required value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 20))} className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 text-lg tracking-[0.35em] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" placeholder="Enter PIN again" />
          <button type="submit" disabled={submitting} className="mt-5 w-full rounded-lg bg-indigo-700 px-4 py-3 font-bold text-white hover:bg-indigo-600 disabled:opacity-60">{submitting ? "Resetting…" : "Reset PIN"}</button>
        </form>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-5 py-10 text-slate-900">
      <form onSubmit={submit} className="w-full max-w-md rounded-2xl bg-white p-7 shadow-2xl sm:p-9">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-700">Indian Art ERP</p>
        <h1 className="mt-3 text-2xl font-bold">{loginMode === "pin" ? "Secure PIN Sign-In" : "Staff Sign-In"}</h1>
        <p className="mt-2 text-sm text-slate-500">{loginMode === "pin" ? "Enter your Admin or assigned technician PIN." : "Use the username and password provided by your Admin."}</p>
        {message && <div role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}
        {error && <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
        <div className="mt-6 grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1">
          <button type="button" onClick={() => { setLoginMode("pin"); setError(""); }} className={`rounded-md px-3 py-2 text-sm font-semibold ${loginMode === "pin" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500"}`}>Admin PIN</button>
          <button type="button" onClick={() => { setLoginMode("worker"); setError(""); }} className={`rounded-md px-3 py-2 text-sm font-semibold ${loginMode === "worker" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500"}`}>Staff ID</button>
        </div>
        {otpChallenge ? (
          <>
            <label className="mt-6 block text-sm font-semibold text-slate-700" htmlFor="admin-otp">Administrator OTP</label>
            <input id="admin-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 text-center text-xl tracking-[0.4em] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" placeholder="6-digit OTP" />
          </>
        ) : loginMode === "pin" ? (
          <label className="mt-6 block text-sm font-semibold text-slate-700" htmlFor="pin">Admin PIN</label>
        ) : loginMode === "worker" ? (
          <>
            <label className="mt-6 block text-sm font-semibold text-slate-700" htmlFor="username">Staff username</label>
            <input id="username" type="text" autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" placeholder="Username / ID" />
            <label className="mt-4 block text-sm font-semibold text-slate-700" htmlFor="worker-password">Password</label>
            <input id="worker-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" placeholder="Password" />
          </>
        ) : null}
        {loginMode === "pin" && !otpChallenge && (
        <input
          id="pin"
          type="password"
          autoComplete="current-password"
          maxLength={256}
          required
          value={pin}
          onChange={(event) => setPin(event.target.value)}
          className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 text-lg tracking-[0.35em] outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
          placeholder="Enter your Admin PIN"
        />
        )}
        <button type="submit" disabled={submitting} className="mt-5 w-full rounded-lg bg-indigo-700 px-4 py-3 font-bold text-white hover:bg-indigo-600 disabled:opacity-60">
          {submitting ? "Verifying…" : otpChallenge ? "Verify OTP" : loginMode === "pin" ? "Sign In" : "Staff Sign In"}
        </button>
        {loginMode === "pin" && (
        <>
        <button type="button" disabled={submitting || recoveryRequested} onClick={() => void requestRecovery()} className="mt-4 w-full text-sm font-semibold text-indigo-700 underline underline-offset-2 disabled:text-slate-400">
          {requestingRecovery ? "Requesting…" : recoveryRequested ? "Recovery email requested" : "Forgot PIN?"}
        </button>
        <p className="mt-4 text-center text-xs text-slate-400">Technicians can access installations and site surveys. GSB workers see only assigned branch tasks.</p>
        </>
        )}
      </form>
    </main>
  );
}
