"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Activity, Boxes, Building2, ClipboardList, ShieldCheck, Users, Warehouse } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { LoadingButton, MetricSkeletonGrid } from "@/components/loading-system";
import { useSystemSettings } from "@/components/system-settings-provider";
import { AdminPinGate } from "@/components/admin-pin-gate";

type Overview = {
  totalUsers: number;
  activeUsers: number;
  inactiveUsers: number;
  warehouses: number;
  products: number;
  suppliers: number;
  totalOrders: number;
  activeSessions: number;
  inventoryRecords: number;
  systemStatus: { api: string; database: string };
  auditLogAvailable: boolean;
};
type Security = {
  activeSessions: number;
  loginRateLimiting: string;
  recentSessions: Array<{
    createdAt: string;
    expiresAt: string;
    revokedAt: string | null;
    user: { id: string; name: string; username: string | null; role: string; isActive: boolean };
  }>;
  auditLogAvailable: boolean;
};

export default function AdminPage() {
  const { formatDateTime } = useSystemSettings();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [security, setSecurity] = useState<Security | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [overviewResponse, securityResponse] = await Promise.all([
        apiFetch("/admin/overview"),
        apiFetch("/admin/security"),
      ]);
      const [overviewBody, securityBody] = await Promise.all([overviewResponse.json(), securityResponse.json()]);
      if (!overviewResponse.ok || !securityResponse.ok) {
        if (overviewResponse.status === 403 || securityResponse.status === 403) throw new Error("Admin access required.");
        throw new Error("Could not load admin information. Please retry.");
      }
      setOverview(overviewBody as Overview);
      setSecurity(securityBody as Security);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load admin information.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadVerified = useCallback(() => {
    void load();
  }, [load]);

  const cards = overview ? [
    { label: "Total users", value: overview.totalUsers, icon: Users },
    { label: "Active users", value: overview.activeUsers, icon: Activity },
    { label: "Inactive users", value: overview.inactiveUsers, icon: Users },
    { label: "Products", value: overview.products, icon: Boxes },
    { label: "Warehouses", value: overview.warehouses, icon: Warehouse },
    { label: "Suppliers", value: overview.suppliers, icon: Building2 },
    { label: "Purchase & sales orders", value: overview.totalOrders, icon: ClipboardList },
    { label: "Active sessions", value: overview.activeSessions, icon: ShieldCheck },
  ] : [];

  return <AdminPinGate onVerified={loadVerified}><main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6 lg:px-8 md:pt-8">
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="flex items-center gap-2 text-sm font-semibold text-emerald-800"><ShieldCheck size={17} />Administration</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Admin dashboard</h1><p className="mt-2 text-sm text-slate-600">Live workspace counts and current security posture.</p></div>
        <LoadingButton pending={loading} pendingLabel="Refreshing…" onClick={() => void load()} className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700">Refresh</LoadingButton>
      </header>
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
      {loading && !overview ? <MetricSkeletonGrid count={8} /> : <section aria-label="Workspace overview" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{cards.map(({ label, value, icon: Icon }) => <article key={label} className="rounded-xl border border-slate-200 bg-white p-5"><div className="flex items-center justify-between text-sm font-medium text-slate-500"><span>{label}</span><Icon size={19} className="text-emerald-700" /></div><p className="mt-3 text-3xl font-bold text-slate-900">{value.toLocaleString()}</p></article>)}</section>}

      <section className="grid gap-5 lg:grid-cols-2">
        <article className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900">System status</h2>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-slate-50 p-3"><dt className="text-slate-500">API</dt><dd className="mt-1 font-semibold capitalize text-emerald-700">{overview?.systemStatus.api ?? "—"}</dd></div>
            <div className="rounded-lg bg-slate-50 p-3"><dt className="text-slate-500">Database</dt><dd className="mt-1 font-semibold capitalize text-emerald-700">{overview?.systemStatus.database ?? "—"}</dd></div>
            <div className="rounded-lg bg-slate-50 p-3"><dt className="text-slate-500">Login rate limiting</dt><dd className="mt-1 font-semibold">Enabled</dd></div>
            <div className="rounded-lg bg-slate-50 p-3"><dt className="text-slate-500">Inventory records</dt><dd className="mt-1 font-semibold">{overview?.inventoryRecords.toLocaleString() ?? "—"}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-slate-500">Status reflects the API process and a live database query; it is not an external uptime monitor.</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900">Recent successful sign-ins</h2>
          {security?.recentSessions.length ? <ul className="mt-3 divide-y">{security.recentSessions.slice(0, 8).map((session, index) => <li key={`${session.user.id}-${session.createdAt}-${index}`} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{session.user.name} · {session.user.role}{!session.user.isActive ? " · inactive" : ""}</span><time className="text-slate-500">{formatDateTime(session.createdAt)}</time></li>)}</ul> : <p className="mt-3 text-sm text-slate-500">No successful sign-ins are recorded in the last seven days.</p>}
          <p className="mt-3 text-xs text-slate-500">Failed login identifiers and IP addresses are intentionally not exposed. The existing rate limiter does not retain a safe event history.</p>
        </article>
      </section>

      <section className="rounded-xl border border-amber-200 bg-amber-50 p-5">
        <h2 className="font-semibold text-amber-950">Audit history not configured</h2>
        <p className="mt-1 text-sm text-amber-900">This database has no audit-event model. The dashboard will not invent admin activity or failure records. A durable, tamper-resistant audit log requires a reviewed schema change.</p>
      </section>

      <nav aria-label="Administration tools" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["/admin/users", "User management", "Create accounts, search users, assign roles, and revoke access."],
          ["/admin/roles", "Roles & permissions", "Review the built-in server-enforced roles."],
          ["/admin/audit-logs", "Audit logs", "Review audit-log availability and security boundaries."],
          ["/company-profile", "Company profile", "Maintain company identity, locale, and document prefixes."],
        ].map(([href, title, description]) => <Link key={href} href={href} className="rounded-xl border border-slate-200 bg-white p-4 hover:border-emerald-300 hover:bg-emerald-50"><h2 className="font-semibold text-slate-900">{title}</h2><p className="mt-1 text-sm text-slate-600">{description}</p></Link>)}
      </nav>
    </div>
  </main></AdminPinGate>;
}
