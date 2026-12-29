"use client";
import { apiFetch } from "@/lib/api";
import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuthSession } from "@/components/auth-boundary";
import { LoadingButton } from "@/components/loading-system";
import { startRouteProgress } from "@/components/route-progress";
import { Boxes, ClipboardList, Eye, EyeOff, ShieldCheck, Warehouse } from "lucide-react";
import { loginErrorMessage, loginNetworkError, loginRedirect } from "./login-feedback";

export default function LoginPage() {
  const router = useRouter();
  const { setUser, setAuthUnavailable } = useAuthSession();
  const [identifier, setIdentifier] = useState(""); const [password, setPassword] = useState("");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [showPassword, setShowPassword] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true); setError("");
    const requestController = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      requestController.abort();
    }, 15_000);
    try {
      const response = await apiFetch("/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier, password }), signal: requestController.signal });
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.toLowerCase().includes("application/json")) {
        throw new Error(response.status === 404
          ? "The SmartWMS login API was not found. Check that the API URL points to the backend and restart it."
          : "The SmartWMS API returned a webpage instead of JSON. Check that the API URL points to the backend.");
      }
      const data = await response.json();
      if (!response.ok) {
        throw new Error(loginErrorMessage(response.status));
      }
      if (!data.user || typeof data.user.id !== "string" || typeof data.user.name !== "string" || typeof data.user.email !== "string" || typeof data.user.role !== "string") {
        throw new Error("The SmartWMS API returned an invalid user.");
      }
      setUser(data.user);
      setAuthUnavailable(false);
      startRouteProgress();
      router.replace(loginRedirect(new URLSearchParams(window.location.search).get("next")));
    }
    catch (e) {
      const isNetworkFailure = e instanceof TypeError || (e instanceof Error && e.message === "Failed to fetch");
      setError(timedOut || isNetworkFailure || (e instanceof DOMException && e.name === "AbortError")
        ? loginNetworkError(e, timedOut)
        : e instanceof Error ? e.message : "Unable to sign in. Please try again.");
    } finally {
      window.clearTimeout(timeout);
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen bg-[#eef4f1]">
      <div className="grid min-h-screen lg:grid-cols-[minmax(0,1.1fr)_minmax(420px,.9fr)]">
        <section className="relative hidden overflow-hidden bg-[#064e3b] px-12 py-14 text-white lg:flex lg:flex-col lg:justify-between">
          <div className="absolute inset-0 opacity-20" aria-hidden="true">
            <div className="absolute -left-24 top-20 h-72 w-72 rounded-full bg-emerald-300 blur-3xl" />
            <div className="absolute -right-24 bottom-20 h-80 w-80 rounded-full bg-amber-300 blur-3xl" />
          </div>
          <div className="relative flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-300 text-xl font-bold text-emerald-950">S</span>
            <div><p className="text-lg font-bold tracking-wide">SmartWMS</p><p className="text-xs text-emerald-100/70">Warehouse Management</p></div>
          </div>
          <div className="relative max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-200">Connected warehouse operations</p>
            <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight xl:text-5xl">Your warehouse work, in one clear workspace.</h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-emerald-50/75">Manage stock, orders, receiving, shipments and audit activity with live operational data.</p>
            <div className="mt-10 grid gap-3 sm:grid-cols-3">
              {[{ icon: Boxes, label: "Live inventory" }, { icon: ClipboardList, label: "Order workflows" }, { icon: Warehouse, label: "Location control" }].map(({ icon: Icon, label }) => (
                <div key={label} className="rounded-xl border border-white/15 bg-white/8 p-4 backdrop-blur">
                  <Icon size={20} className="text-amber-200" />
                  <p className="mt-3 text-sm font-semibold">{label}</p>
                </div>
              ))}
            </div>
          </div>
          <p className="relative text-xs text-emerald-100/60">Secure, database-backed warehouse operations.</p>
        </section>

        <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-10">
          <div className="w-full max-w-md">
            <div className="mb-8 flex items-center gap-3 lg:hidden">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-800 text-xl font-bold text-amber-200">S</span>
              <div><p className="text-lg font-bold text-slate-900">SmartWMS</p><p className="text-xs text-slate-500">Warehouse Management</p></div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_18px_50px_rgb(15_39_30_/_9%)] sm:p-8">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800"><ShieldCheck size={22} /></span>
              <h2 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">Welcome back</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">Sign in to your SmartWMS workspace.</p>
              <form className="mt-7 space-y-5" onSubmit={submit}>
                <label className="block text-sm font-semibold text-slate-700">
                  Username or email
                  <input required autoFocus autoComplete="username" value={identifier} onChange={e=>setIdentifier(e.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal" />
                </label>
                <div className="block text-sm font-semibold text-slate-700">
                  <label htmlFor="password">Password</label>
                  <span className="relative mt-2 block">
                    <input id="password" required type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-11 text-sm font-normal" />
                    <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((visible) => !visible)} className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center text-slate-500 hover:text-emerald-800">
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </span>
                </div>
                {error && <p role="alert" aria-live="polite" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
                <LoadingButton type="submit" pending={busy} pendingLabel="Signing in…" className="min-h-11 w-full rounded-lg bg-emerald-800 px-4 py-2.5 font-semibold text-white hover:bg-emerald-900 disabled:opacity-60">Sign in</LoadingButton>
              </form>
              <p className="mt-6 text-center text-sm text-slate-500">First-time administrator? <Link className="font-semibold text-emerald-800 hover:underline" href="/login/setup">Set up securely</Link></p>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
