"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, Monitor, Pencil, Plus, Search, ShieldCheck, UserCheck, UserMinus, UserRound, X } from "lucide-react";
import { LoadingButton, MetricSkeletonGrid, TableSkeletonRows } from "@/components/loading-system";
import { useSystemSettings } from "@/components/system-settings-provider";
import { useAuthSession } from "@/components/auth-boundary";
import { apiFetch } from "@/lib/api";

const roles = ["ADMIN", "MANAGER", "SUPERVISOR", "OPERATOR", "VIEWER"];
type User = {
  id: string;
  name: string;
  username: string | null;
  email: string;
  role: string;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
};
type Page = { data: User[]; total: number; page: number; pageCount: number };
type UserForm = { name: string; username: string; email: string; role: string; password: string };
const blank: UserForm = { name: "", username: "", email: "", role: "OPERATOR", password: "" };

function UserManagementPageContent() {
  const { user: actor } = useAuthSession();
  const { formatDateTime } = useSystemSettings();
  const searchParams = useSearchParams();
  const requestedRole = searchParams.get("role") ?? "";
  const [pageData, setPageData] = useState<Page>({ data: [], total: 0, page: 1, pageCount: 1 });
  const [search, setSearch] = useState("");
  const [role, setRole] = useState(
    roles.includes(requestedRole) ? requestedRole : "",
  );
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savingId, setSavingId] = useState("");
  const [form, setForm] = useState<UserForm>(blank);
  const [editing, setEditing] = useState<User | null>(null);
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [viewProfile, setViewProfile] = useState<Record<string, unknown> | null>(null);
  const [viewSessions, setViewSessions] = useState<Array<{ id: string; createdAt: string; expiresAt: string }> | null>(null);

  const load = useCallback(async () => {
    if (actor?.role !== "ADMIN") {
      setLoading(false);
      setError("Administrator access required.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({
        page: String(page),
        pageSize: "20",
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(role ? { role } : {}),
        ...(status ? { status } : {}),
      });
      const response = await apiFetch(`/admin/users?${query}`);
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Could not load users.");
      setPageData(body as Page);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load users.");
    } finally {
      setLoading(false);
    }
  }, [actor?.role, page, role, search, status, setPageData]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, search]);

  function openCreate() {
    setEditing(null);
    setForm(blank);
    setFormMode("create");
    setError("");
    setNotice("");
    setNotice("");
  }

  function openEdit(user: User) {
    setEditing(user);
    setForm({ name: user.name, username: user.username ?? "", email: user.email, role: user.role, password: "" });
    setFormMode("edit");
    setError("");
    setNotice("");
  }

  async function submitUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingId) return;
    setSavingId(editing?.id ?? "new");
    setError("");
    try {
      const response = await apiFetch(editing ? `/admin/users/${editing.id}` : "/admin/users", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing
          ? { name: form.name, username: form.username, email: form.email, role: form.role }
          : form),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "User could not be saved.");
      setFormMode(null);
      setForm(blank);
      setNotice(editing ? "User details were updated." : "User account was created.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "User could not be saved.");
    } finally {
      setSavingId("");
    }
  }

  async function updateUser(user: User, changes: { role?: string; isActive?: boolean }) {
    setSavingId(user.id);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch(`/admin/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "User update failed.");
      setNotice("User access was updated.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "User update failed.");
    } finally {
      setSavingId("");
    }
  }

  async function showUserProfile(user: User) {
    try {
      const response = await apiFetch(`/admin/users/${user.id}/profile`);
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Could not load user profile.");
      setViewProfile(body as Record<string, unknown>);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load user profile.");
    }
  }

  async function showUserSessions(user: Pick<User, "id" | "name">) {
    try {
      const response = await apiFetch(`/admin/users/${user.id}/sessions`);
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Could not load sessions.");
      setViewSessions(body as Array<{ id: string; createdAt: string; expiresAt: string }>);
      setViewProfile({ id: user.id, name: user.name });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load sessions.");
    }
  }

  async function revokeUserSession(sessionId: string) {
    const userId = String(viewProfile?.id ?? "");
    if (!userId) return;
    try {
      const response = await apiFetch(`/admin/users/${userId}/sessions/${sessionId}/revoke`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.message === "string" ? body.message : "Could not revoke session.");
      await showUserSessions({ id: userId, name: String(viewProfile?.name ?? "") });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke session.");
    }
  }

  const canEdit = actor?.role === "ADMIN";

  return <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6 lg:px-8 md:pt-8">
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><Link href="/admin" className="text-sm font-semibold text-emerald-800">← Admin dashboard</Link><h1 className="mt-2 flex items-center gap-3 text-2xl font-bold text-slate-900 sm:text-3xl"><UserRound className="text-emerald-700" />User management</h1><p className="mt-1 text-sm text-slate-600">Search accounts, administer access, and review sessions. Password hashes and tokens are never returned.</p></div>
        {canEdit && <button type="button" onClick={openCreate} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white"><Plus size={17} />Create user</button>}
      </header>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</p>}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="grid gap-3 border-b p-4 sm:grid-cols-[2fr_1fr_1fr_auto]">
          <label className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input aria-label="Search users" value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} placeholder="Search name, username, or email" className="min-h-11 w-full rounded-lg border pl-9 pr-3 text-sm" /></label>
          <select aria-label="Filter by role" value={role} onChange={(event) => { setPage(1); setRole(event.target.value); }} className="min-h-11 rounded-lg border bg-white px-3 text-sm"><option value="">All roles</option>{roles.map((item) => <option key={item}>{item}</option>)}</select>
          <select aria-label="Filter by status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }} className="min-h-11 rounded-lg border bg-white px-3 text-sm"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
          <button type="button" onClick={() => void load()} className="min-h-11 rounded-lg border px-4 text-sm font-semibold">Refresh</button>
        </div>
        {loading ? <div className="p-5"><MetricSkeletonGrid count={4} /></div> : <div role="region" aria-label="User accounts table" tabIndex={0} className="w-full overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700">
          <table className="w-full min-w-[1200px] table-fixed text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{[["User","22%"],["Role","16%"],["Status","12%"],["Last login","15%"],["Created","15%"],["Actions","20%"]].map(([item,width]) => <th key={item} style={{ width }} className="px-4 py-3">{item}</th>)}</tr></thead>
          <tbody className="divide-y">{pageData.data.map((user) => <tr key={user.id}>
            <td className="break-all px-4 py-4"><div className="whitespace-normal"><p className="font-semibold text-slate-900">{user.name}</p><p className="text-xs text-slate-500">{user.email} · {user.username ? `@${user.username}` : "no username"}</p></div></td>
            <td className="px-4 py-4 align-middle"><select aria-label={`Role for ${user.name}`} disabled={!canEdit || savingId === user.id} value={user.role} onChange={(event) => void updateUser(user, { role: event.target.value })} className="block min-h-10 w-full min-w-0 max-w-40 rounded-lg border bg-white pl-3 pr-8 text-sm">{roles.map((item) => <option key={item}>{item}</option>)}</select></td>
            <td className="px-4 py-4 align-middle"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${user.isActive ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{user.isActive ? "Active" : "Inactive"}</span></td>
            <td className="px-4 py-4 text-slate-600">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never"}</td>
            <td className="px-4 py-4 text-slate-600">{formatDateTime(user.createdAt)}</td>
            <td className="px-4 py-4"><div className="flex flex-wrap gap-2">
              <button type="button" aria-label={`View profile for ${user.name}`} title="View profile" onClick={() => void showUserProfile(user)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700"><Eye size={16} /></button>
              <button type="button" aria-label={`View sessions for ${user.name}`} title="Sessions" onClick={() => void showUserSessions(user)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700"><Monitor size={16} /></button>
              <button type="button" aria-label={`Edit ${user.name}`} title="Edit user" onClick={() => openEdit(user)} disabled={!canEdit} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-50"><Pencil size={16} /></button>
              <LoadingButton pending={savingId === user.id} pendingLabel="Saving…" disabled={!canEdit || user.id === actor?.id} onClick={() => { if (!user.isActive || window.confirm(`Deactivate ${user.name}? This will revoke their active sessions.`)) void updateUser(user, { isActive: !user.isActive }); }} aria-label={`${user.isActive ? "Deactivate" : "Activate"} ${user.name}`} title={user.isActive ? "Deactivate user" : "Activate user"} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-50">{user.isActive ? <UserMinus size={16} /> : <UserCheck size={16} />}</LoadingButton>
            </div></td>
          </tr>)}<TableSkeletonRows columns={6} active={loading} />{!pageData.data.length && <tr><td colSpan={6} className="p-10 text-center text-slate-500">No accounts match these filters.</td></tr>}</tbody>
        </table></div>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4 text-sm"><span>{pageData.total} users · page {page} of {pageData.pageCount}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="min-h-10 rounded-lg border px-3 disabled:opacity-40">Previous</button><button type="button" disabled={page >= pageData.pageCount} onClick={() => setPage((value) => value + 1)} className="min-h-10 rounded-lg border px-3 disabled:opacity-40">Next</button></div></div>
      </section>
      <p className="flex items-center gap-2 text-xs text-slate-500"><ShieldCheck size={14} />Role assignment and account status are checked by authenticated backend APIs. Deactivation revokes outstanding sessions.</p>
    </div>

    {formMode && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4"><form onSubmit={submitUser} className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
      <div className="flex items-start justify-between"><div><h2 className="text-lg font-semibold text-slate-900">{formMode === "edit" ? "Edit user" : "Create user"}</h2><p className="mt-1 text-sm text-slate-600">Assign only the access this account needs.</p></div><button type="button" aria-label="Close dialog" onClick={() => setFormMode(null)} className="rounded-lg p-2"><X size={18} /></button></div>
      {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {([
          ["name", "Full name", "text"],
          ["username", "Username", "text"],
          ["email", "Email", "email"],
        ] as const).map(([key, label, type]) => <label key={key} className="text-sm font-medium text-slate-700">{label}<input required type={type} maxLength={key === "name" ? 100 : key === "email" ? 254 : 32} value={form[key]} onChange={(event) => setForm((value) => ({ ...value, [key]: event.target.value }))} className="mt-1.5 min-h-11 w-full rounded-lg border px-3 text-sm" /></label>)}
        <label className="text-sm font-medium text-slate-700">Role<select value={form.role} onChange={(event) => setForm((value) => ({ ...value, role: event.target.value }))} className="mt-1.5 min-h-11 w-full rounded-lg border bg-white px-3 text-sm">{roles.map((item) => <option key={item}>{item}</option>)}</select></label>
        {formMode === "create" && <label className="text-sm font-medium text-slate-700 sm:col-span-2">Temporary password<input required type="password" minLength={12} autoComplete="new-password" value={form.password} onChange={(event) => setForm((value) => ({ ...value, password: event.target.value }))} className="mt-1.5 min-h-11 w-full rounded-lg border px-3 text-sm" /><span className="mt-1 block text-xs text-slate-500">At least 12 characters. Passwords are hashed server-side and never returned.</span></label>}
      </div>
      <div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setFormMode(null)} className="min-h-11 rounded-lg border px-4 text-sm font-semibold">Cancel</button><LoadingButton type="submit" pending={Boolean(savingId)} pendingLabel="Saving user…" className="min-h-11 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white">{formMode === "edit" ? "Save changes" : "Create account"}</LoadingButton></div>
    </form></div>}

    {viewProfile && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4"><section role="dialog" aria-modal="true" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-slate-900">{viewSessions ? "User sessions" : "User profile"}</h2><button type="button" aria-label="Close dialog" onClick={() => { setViewProfile(null); setViewSessions(null); }} className="rounded-lg p-2"><X size={18} /></button></div>
      {viewSessions ? <ul className="mt-4 divide-y">{viewSessions.map((session) => <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span>Started {formatDateTime(session.createdAt)} · expires {formatDateTime(session.expiresAt)}</span><button type="button" onClick={() => void revokeUserSession(session.id)} className="min-h-9 rounded-lg border px-3 text-xs font-semibold">Revoke</button></li>)}{!viewSessions.length && <li className="py-4 text-sm text-slate-500">No active sessions.</li>}</ul> : <div className="mt-4 space-y-2 text-sm text-slate-700">{Object.entries(viewProfile).filter(([key]) => key !== "profile").map(([key, value]) => <p key={key}><span className="font-medium capitalize">{key.replaceAll(/([A-Z])/g, " $1")}:</span> {String(value ?? "—")}</p>)}{typeof viewProfile.profile === "object" && viewProfile.profile !== null && Object.entries(viewProfile.profile).filter(([key]) => key !== "avatar").map(([key, value]) => <p key={key}><span className="font-medium capitalize">{key.replaceAll(/([A-Z])/g, " $1")}:</span> {typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "—")}</p>)}{typeof viewProfile.profile === "object" && viewProfile.profile !== null && "avatar" in viewProfile.profile && Boolean(viewProfile.profile.avatar) && <p>Profile picture: uploaded</p>}</div>}
    </section></div>}
  </main>;
}

export default function UserManagementPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-slate-50 p-6"><p role="status" className="text-sm text-slate-500">Loading user management…</p></main>}>
      <UserManagementPageContent />
    </Suspense>
  );
}
