"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { useSystemSettings } from "@/components/system-settings-provider";
import { AdminPinGate } from "@/components/admin-pin-gate";

type SecuritySnapshot = {
  activeSessions: number;
  loginRateLimiting: string;
  recentSessions: Array<{
    createdAt: string;
    expiresAt: string;
    revokedAt: string | null;
    user: { id: string; name: string; username: string | null; role: string; isActive: boolean };
  }>;
  auditLogAvailable: false;
};

export default function AuditLogsPage() {
  const { formatDateTime } = useSystemSettings();
  const [snapshot, setSnapshot] = useState<{ data: SecuritySnapshot; fetchedAt: number } | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await apiFetch("/admin/security");
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Could not load security information.");
      setSnapshot({ data: body as SecuritySnapshot, fetchedAt: Date.now() });
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load security information.");
    }
  }, []);

  return <AdminPinGate onVerified={load}><main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6 lg:px-8 md:pt-8">
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <Link href="/admin" className="text-sm font-semibold text-emerald-800">← Admin dashboard</Link>
        <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">Audit logs &amp; security activity</h1>
        <p className="mt-1 text-sm text-slate-600">Available session information is shown separately from an audit trail.</p>
      </header>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-5">
        <h2 className="font-semibold text-amber-950">Durable audit history is not available</h2>
        <p className="mt-1 text-sm text-amber-900">The current database has no audit-event model, so administrative changes, failed sign-ins, and success/failure outcomes cannot be reliably listed. No activity records are fabricated here. Adding this feature requires a reviewed schema change and migration approval.</p>
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold text-slate-900">Recent authentication sessions</h2><p className="mt-1 text-sm text-slate-600">This is session creation data, not a complete login or audit log.</p></div><button type="button" onClick={() => void load()} className="min-h-10 rounded-lg border px-3 text-sm font-semibold">Refresh</button></div>
        <p className="mt-4 text-sm text-slate-600">Active sessions: <strong>{snapshot?.data.activeSessions ?? "—"}</strong> · Login rate limiting: <strong>{snapshot?.data.loginRateLimiting ?? "—"}</strong></p>
        {snapshot?.data.recentSessions.length ? <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-3 py-2">Account</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Created</th><th className="px-3 py-2">Session status</th></tr></thead><tbody className="divide-y">{snapshot.data.recentSessions.map((session, index) => <tr key={`${session.user.id}-${session.createdAt}-${index}`}><td className="px-3 py-3">{session.user.name} {session.user.username ? `(@${session.user.username})` : ""}</td><td className="px-3 py-3">{session.user.role}</td><td className="px-3 py-3">{formatDateTime(session.createdAt)}</td><td className="px-3 py-3">{session.revokedAt ? "Revoked" : new Date(session.expiresAt).getTime() <= snapshot.fetchedAt ? "Expired" : session.user.isActive ? "Active" : "Inactive account"}</td></tr>)}</tbody></table></div> : <p className="mt-4 text-sm text-slate-500">{snapshot ? "No session records in the available period." : "Loading security information…"}</p>}
      </section>
    </div>
  </main></AdminPinGate>;
}
