"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Ban,
  CheckCircle2,
  CircleHelp,
  ClipboardCheck,
  Eye,
  GitCompare,
  History,
  Info,
  Lock,
  PackageCheck,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCog,
  UserRoundSearch,
  UsersRound,
  X,
} from "lucide-react";
import { useAuthSession } from "@/components/auth-boundary";
import { MetricSkeletonGrid } from "@/components/loading-system";
import { apiFetch } from "@/lib/api";
import {
  MODULE_POLICIES,
  ROLE_DEFINITIONS,
  ROLE_NAMES,
  accessLabel,
  type AccessKind,
  type RoleName,
} from "@/lib/rbac-policy";

type User = {
  id: string;
  name: string;
  username: string | null;
  email: string;
  role: RoleName;
  isActive: boolean;
};
type UserPage = {
  data: User[];
  total: number;
  page: number;
  pageCount: number;
};
type Tab = "matrix" | "directory" | "assignments" | "comparison" | "preview" | "history";

const tabs: Array<{ id: Tab; label: string }> = [
  { id: "matrix", label: "Permission Matrix" },
  { id: "directory", label: "Role Directory" },
  { id: "assignments", label: "User Assignments" },
  { id: "comparison", label: "Role Comparison" },
  { id: "preview", label: "Access Preview" },
  { id: "history", label: "Permission History" },
];

function responseMessage(body: unknown, fallback: string): string {
  if (
    body &&
    typeof body === "object" &&
    "message" in body &&
    typeof (body as { message?: unknown }).message === "string"
  ) {
    return (body as { message: string }).message;
  }
  return fallback;
}

async function fetchAllUsers(): Promise<User[]> {
  const firstResponse = await apiFetch("/admin/users?page=1&pageSize=100", { cache: "no-store" });
  const firstBody = await firstResponse.json() as UserPage;
  if (!firstResponse.ok) throw new Error(responseMessage(firstBody, "Could not load assigned users."));
  if (!Array.isArray(firstBody.data) || !Number.isSafeInteger(firstBody.pageCount)) {
    throw new Error("The user API returned an invalid response.");
  }

  const remaining = await Promise.all(
    Array.from({ length: Math.max(0, firstBody.pageCount - 1) }, async (_, index) => {
      const response = await apiFetch(`/admin/users?page=${index + 2}&pageSize=100`, { cache: "no-store" });
      const body = await response.json() as UserPage;
      if (!response.ok) throw new Error(responseMessage(body, "Could not load assigned users."));
      if (!Array.isArray(body.data)) throw new Error("The user API returned an invalid page.");
      return body.data;
    }),
  );

  return [firstBody.data, ...remaining].flat();
}

function AccessBadge({ access, compact = false }: { access: AccessKind; compact?: boolean }) {
  const config = {
    full: { icon: CheckCircle2, className: "bg-emerald-50 text-emerald-800 border-emerald-200" },
    write: { icon: Pencil, className: "bg-blue-50 text-blue-800 border-blue-200" },
    read: { icon: Eye, className: "bg-sky-50 text-sky-800 border-sky-200" },
    restricted: { icon: Lock, className: "bg-amber-50 text-amber-800 border-amber-200" },
    none: { icon: Ban, className: "bg-slate-100 text-slate-600 border-slate-200" },
    unknown: { icon: CircleHelp, className: "bg-violet-50 text-violet-800 border-violet-200" },
  }[access];
  const Icon = config.icon;
  return (
    <span
      title={accessLabel(access)}
      aria-label={accessLabel(access)}
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1 text-xs"} ${config.className}`}
    >
      <Icon size={compact ? 12 : 14} />
      {accessLabel(access)}
    </span>
  );
}

function RoleIcon({ role }: { role: RoleName }) {
  const Icon = role === "ADMIN"
    ? ShieldCheck
    : role === "MANAGER"
      ? UserCog
      : role === "SUPERVISOR"
        ? ClipboardCheck
        : role === "OPERATOR"
          ? PackageCheck
          : Eye;
  return <Icon size={20} />;
}

function RoleDetailsDrawer({
  role,
  users,
  onClose,
}: {
  role: RoleName;
  users: User[];
  onClose: () => void;
}) {
  const definition = ROLE_DEFINITIONS[role];
  const assigned = users.filter((user) => user.role === role);
  const readModules = MODULE_POLICIES.filter((module) => module.access[role] !== "none");
  const writeModules = MODULE_POLICIES.filter((module) =>
    ["full", "write", "restricted"].includes(module.access[role])
    || module.writeAccess?.[role] !== undefined,
  );

  return (
    <div
      className="fixed inset-0 z-[80] flex justify-end bg-slate-950/55"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="role-detail-title"
        className="h-full w-full max-w-xl overflow-y-auto bg-white p-5 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">Role details</p>
            <h2 id="role-detail-title" className="mt-2 flex items-center gap-2 text-2xl font-bold text-slate-900">
              <RoleIcon role={role} />
              {role}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">{definition.description}</p>
          </div>
          <button type="button" aria-label="Close role details" onClick={onClose} className="rounded-lg border p-2 hover:bg-slate-50">
            <X size={18} />
          </button>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Access level</p>
            <p className="mt-2 font-semibold text-slate-900">{definition.accessLevel}</p>
          </div>
          <div className="rounded-xl border bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Assigned users</p>
            <p className="mt-2 font-semibold text-slate-900">{assigned.length}</p>
          </div>
        </div>

        <div className="mt-6 space-y-5">
          <section>
            <h3 className="font-semibold text-slate-900">Assigned users</h3>
            {assigned.length ? (
              <ul className="mt-3 divide-y rounded-xl border">
                {assigned.map((user) => (
                  <li key={user.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-slate-800">{user.name}</span>
                      <span className="block truncate text-xs text-slate-500">{user.username ? `@${user.username}` : user.email}</span>
                    </span>
                    <span className={`rounded-full px-2 py-1 text-xs ${user.isActive ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                      {user.isActive ? "Active" : "Inactive"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 rounded-xl border border-dashed p-4 text-sm text-slate-500">No users are assigned to this role.</p>
            )}
          </section>

          <section>
            <h3 className="font-semibold text-slate-900">Read permissions</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {readModules.map((module) => <span key={module.key} className="rounded-lg border bg-slate-50 px-3 py-2 text-xs text-slate-700">{module.label}</span>)}
            </div>
          </section>

          <section>
            <h3 className="font-semibold text-slate-900">Write permissions</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {writeModules.map((module) => <span key={module.key} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{module.label}</span>)}
            </div>
          </section>

          <section>
            <h3 className="font-semibold text-slate-900">Allowed operations</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              {definition.allowedOperations.map((operation) => <li key={operation} className="flex gap-2"><CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700" />{operation}</li>)}
            </ul>
          </section>

          <section>
            <h3 className="font-semibold text-slate-900">Restricted operations</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              {definition.restrictedOperations.map((operation) => <li key={operation} className="flex gap-2"><Lock size={16} className="mt-0.5 shrink-0 text-amber-700" />{operation}</li>)}
            </ul>
          </section>

          <section>
            <h3 className="font-semibold text-slate-900">Administrative capabilities</h3>
            {definition.adminCapabilities.length ? (
              <ul className="mt-3 space-y-2 text-sm text-slate-600">
                {definition.adminCapabilities.map((capability) => <li key={capability} className="flex gap-2"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-700" />{capability}</li>)}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-slate-500">No administrator-only capabilities.</p>
            )}
          </section>

          <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <h3 className="font-semibold text-emerald-950">Permission source</h3>
            <p className="mt-1 text-sm text-emerald-900">Code-defined backend route roles plus the global authentication guard. No editable permission database is present.</p>
          </section>
        </div>
      </section>
    </div>
  );
}

export default function RolesPage() {
  const { user } = useAuthSession();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("matrix");
  const [roleSearch, setRoleSearch] = useState("");
  const [moduleSearch, setModuleSearch] = useState("");
  const [accessFilter, setAccessFilter] = useState("");
  const [assignmentFilter, setAssignmentFilter] = useState("");
  const [detailRole, setDetailRole] = useState<RoleName | null>(null);
  const [comparisonRoles, setComparisonRoles] = useState<RoleName[]>([]);
  const [selectedUserId, setSelectedUserId] = useState("");

  const load = useCallback(async () => {
    if (user?.role !== "ADMIN") {
      setLoading(false);
      setError("Administrator access required.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      setUsers(await fetchAllUsers());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load role assignments.");
    } finally {
      setLoading(false);
    }
  }, [user?.role]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!detailRole) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDetailRole(null);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [detailRole]);

  const roleCounts = useMemo(() => Object.fromEntries(
    ROLE_NAMES.map((role) => [role, users.filter((userItem) => userItem.role === role).length]),
  ) as Record<RoleName, number>, [users]);

  const activeRoleCount = useMemo(
    () => ROLE_NAMES.filter((role) => users.some((userItem) => userItem.role === role && userItem.isActive)).length,
    [users],
  );
  const administratorAccounts = useMemo(
    () => users.filter((userItem) => userItem.role === "ADMIN" && userItem.isActive).length,
    [users],
  );
  const restrictedRoleCount = ROLE_NAMES.filter((role) => ROLE_DEFINITIONS[role].accessLevel !== "Full Access").length;

  const filteredRoles = useMemo(() => ROLE_NAMES.filter((role) => {
    const nameMatch = role.toLowerCase().includes(roleSearch.trim().toLowerCase());
    const accessMatch = !accessFilter || ROLE_DEFINITIONS[role].accessLevel === accessFilter;
    const assignmentMatch = !assignmentFilter
      || (assignmentFilter === "assigned" && roleCounts[role] > 0)
      || (assignmentFilter === "unassigned" && roleCounts[role] === 0);
    return nameMatch && accessMatch && assignmentMatch;
  }), [roleSearch, accessFilter, assignmentFilter, roleCounts]);

  const filteredModules = useMemo(() => MODULE_POLICIES.filter((module) =>
    `${module.label} ${module.description}`.toLowerCase().includes(moduleSearch.trim().toLowerCase()),
  ), [moduleSearch]);

  const selectedUser = users.find((userItem) => userItem.id === selectedUserId);
  const previewRole = selectedUser?.role;
  const previewModules = previewRole
    ? MODULE_POLICIES.filter((module) => module.access[previewRole] !== "none")
    : [];
  const previewFrontendModules = previewRole
    ? MODULE_POLICIES.filter((module) => module.frontendVisible[previewRole])
    : [];

  function clearFilters() {
    setRoleSearch("");
    setModuleSearch("");
    setAccessFilter("");
    setAssignmentFilter("");
  }

  function toggleComparison(role: RoleName) {
    setComparisonRoles((current) =>
      current.includes(role) ? current.filter((item) => item !== role) : [...current, role],
    );
  }

  if (user?.role !== "ADMIN") {
    return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <section className="max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-xl">
        <ShieldCheck className="mx-auto text-red-700" />
        <h1 className="mt-3 text-xl font-bold text-slate-900">Administrator access required</h1>
        <p className="mt-2 text-sm text-slate-600">Roles &amp; Permissions is restricted to administrator accounts.</p>
      </section>
    </main>;
  }

  const stats = [
    { label: "Total Roles", value: ROLE_NAMES.length, note: "Code-defined roles", icon: ShieldCheck },
    { label: "Total Assigned Users", value: users.length, note: "All user-role assignments", icon: UsersRound },
    { label: "Active Roles", value: activeRoleCount, note: "Roles with active assigned users", icon: Activity },
    { label: "Restricted Roles", value: restrictedRoleCount, note: "Roles with limited permissions", icon: Lock },
    { label: "Administrator Accounts", value: administratorAccounts, note: "Active administrator users", icon: UserCog },
  ];

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6 lg:px-8 md:pt-8">
      <div className="mx-auto max-w-[1500px] space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link href="/admin" className="text-sm font-semibold text-emerald-800">← Admin dashboard</Link>
            <h1 className="mt-2 flex items-center gap-3 text-2xl font-bold text-slate-900 sm:text-3xl">
              <ShieldCheck className="text-emerald-700" />
              Roles &amp; Permissions Center
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
              Inspect the actual code-defined role policy, assigned users, and backend authorization rules.
            </p>
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </header>

        {error && (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <Info size={18} className="mt-0.5 shrink-0" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => void load()} className="font-semibold underline">Retry</button>
          </div>
        )}

        <section className="rounded-xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="font-semibold text-amber-950">Permission policies are code-defined</h2>
          <p className="mt-1 text-sm leading-6 text-amber-900">
            The backend uses route-level role decorators and the global authentication guard. Custom roles and editable permission toggles are not supported by the current database or authorization model.
          </p>
        </section>

        {loading ? (
          <MetricSkeletonGrid count={5} />
        ) : (
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {stats.map((stat) => {
              const Icon = stat.icon;
              return (
                <article key={stat.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-slate-500">{stat.label}</p>
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800"><Icon size={18} /></span>
                  </div>
                  <p className="mt-3 text-3xl font-bold text-slate-900">{stat.value}</p>
                  <p className="mt-1 text-xs text-slate-500">{stat.note}</p>
                </article>
              );
            })}
          </section>
        )}

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="grid gap-3 lg:grid-cols-[1.4fr_1.4fr_1fr_1fr_auto]">
            <label className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={roleSearch} onChange={(event) => setRoleSearch(event.target.value)} aria-label="Search roles" placeholder="Search roles..." className="min-h-11 w-full rounded-lg border pl-9 pr-3 text-sm" />
            </label>
            <label className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={moduleSearch} onChange={(event) => setModuleSearch(event.target.value)} aria-label="Search modules" placeholder="Search modules..." className="min-h-11 w-full rounded-lg border pl-9 pr-3 text-sm" />
            </label>
            <select aria-label="Filter access level" value={accessFilter} onChange={(event) => setAccessFilter(event.target.value)} className="min-h-11 rounded-lg border bg-white px-3 text-sm">
              <option value="">All access levels</option>
              {["Full Access", "Operational", "Limited", "Execution", "Read-only"].map((value) => <option key={value}>{value}</option>)}
            </select>
            <select aria-label="Filter assigned users" value={assignmentFilter} onChange={(event) => setAssignmentFilter(event.target.value)} className="min-h-11 rounded-lg border bg-white px-3 text-sm">
              <option value="">All assignments</option>
              <option value="assigned">Assigned roles</option>
              <option value="unassigned">Unassigned roles</option>
            </select>
            <button type="button" onClick={clearFilters} className="min-h-11 rounded-lg border px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">Clear filters</button>
          </div>
        </section>

        <nav aria-label="RBAC sections" className="flex flex-wrap gap-2">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-10 rounded-lg px-3 text-sm font-semibold ${tab === item.id ? "bg-emerald-800 text-white" : "border bg-white text-slate-600 hover:bg-slate-50"}`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {tab === "matrix" && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b p-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Backend permission matrix</h2>
                <p className="mt-1 text-sm text-slate-600">Access indicators reflect route-level role decorators and the global auth guard.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(["full", "write", "read", "restricted", "none", "unknown"] as AccessKind[]).map((access) => <AccessBadge key={access} access={access} compact />)}
              </div>
            </div>
            {filteredRoles.length && filteredModules.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="sticky left-0 z-10 min-w-[240px] bg-slate-50 px-4 py-3">Module</th>
                      {filteredRoles.map((role) => <th key={role} className="min-w-[150px] px-4 py-3 text-center">{role}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredModules.map((module) => (
                      <tr key={module.key}>
                        <td className="sticky left-0 z-10 bg-white px-4 py-4">
                          <p className="font-semibold text-slate-900">{module.label}</p>
                          <p className="mt-1 max-w-[260px] text-xs leading-5 text-slate-500">{module.description}</p>
                          <p className="mt-1 text-[11px] font-medium text-emerald-700">{module.source}</p>
                        </td>
                        {filteredRoles.map((role) => (
                          <td key={role} className="px-4 py-4 text-center">
                            <AccessBadge access={module.access[role]} compact />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="p-10 text-center text-sm text-slate-500">No roles or modules match the current filters.</p>
            )}
          </section>
        )}

        {tab === "directory" && (
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredRoles.map((role) => {
              const definition = ROLE_DEFINITIONS[role];
              const accessibleModules = MODULE_POLICIES.filter((module) => module.access[role] !== "none");
              return (
                <article key={role} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800"><RoleIcon role={role} /></span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{definition.accessLevel}</span>
                  </div>
                  <h2 className="mt-4 text-lg font-bold text-slate-900">{role}</h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{definition.description}</p>
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-lg bg-slate-50 p-3"><dt className="text-slate-500">Assigned users</dt><dd className="mt-1 font-semibold text-slate-900">{roleCounts[role]}</dd></div>
                    <div className="rounded-lg bg-slate-50 p-3"><dt className="text-slate-500">Accessible modules</dt><dd className="mt-1 font-semibold text-slate-900">{accessibleModules.length}</dd></div>
                  </dl>
                  <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-slate-500">Main modules</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {accessibleModules.slice(0, 4).map((module) => <span key={module.key} className="rounded-lg border px-2.5 py-1.5 text-xs text-slate-600">{module.label}</span>)}
                  </div>
                  <p className="mt-4 text-xs leading-5 text-slate-500">{definition.restrictedOperations[0]}</p>
                  <button type="button" onClick={() => setDetailRole(role)} className="mt-5 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-emerald-200 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">
                    View Details
                  </button>
                </article>
              );
            })}
            {!filteredRoles.length && <p className="col-span-full rounded-xl border border-dashed p-10 text-center text-sm text-slate-500">No roles match the current filters.</p>}
          </section>
        )}

        {tab === "assignments" && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b p-5">
              <h2 className="text-lg font-semibold text-slate-900">User assignment overview</h2>
              <p className="mt-1 text-sm text-slate-600">Counts are retrieved from the existing administrator user API.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Role</th><th className="px-4 py-3">Assigned Users</th><th className="px-4 py-3">Active Users</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
                <tbody className="divide-y">
                  {ROLE_NAMES.map((role) => {
                    const assigned = users.filter((userItem) => userItem.role === role);
                    const active = assigned.filter((userItem) => userItem.isActive).length;
                    return (
                      <tr key={role}>
                        <td className="px-4 py-4 font-semibold text-slate-900">{role}</td>
                        <td className="px-4 py-4">{assigned.length}</td>
                        <td className="px-4 py-4">{active}</td>
                        <td className="px-4 py-4 text-right"><Link href={`/admin/users?role=${role}`} className="inline-flex min-h-9 items-center rounded-lg border px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50">View Users</Link></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === "comparison" && (
          <section className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-slate-900">Role comparison</h2>
              <p className="mt-1 text-sm text-slate-600">Select two or more existing roles to compare actual code-defined access.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {ROLE_NAMES.map((role) => (
                  <label key={role} className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-semibold ${comparisonRoles.includes(role) ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "bg-white text-slate-600"}`}>
                    <input type="checkbox" checked={comparisonRoles.includes(role)} onChange={() => toggleComparison(role)} />
                    {role}
                  </label>
                ))}
                <button type="button" onClick={() => setComparisonRoles([])} disabled={!comparisonRoles.length} className="min-h-10 rounded-lg border px-3 text-sm font-semibold disabled:opacity-40">Clear comparison</button>
              </div>
            </div>
            {comparisonRoles.length >= 2 ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="sticky left-0 z-10 bg-slate-50 px-4 py-3">Module</th>{comparisonRoles.map((role) => <th key={role} className="px-4 py-3 text-center">{role}</th>)}</tr></thead>
                    <tbody className="divide-y">
                      {filteredModules.map((module) => {
                        const values = comparisonRoles.map((role) => module.access[role]);
                        const differs = new Set(values).size > 1;
                        return (
                          <tr key={module.key} className={differs ? "bg-emerald-50/40" : ""}>
                            <td className="sticky left-0 z-10 bg-white px-4 py-4"><p className="font-semibold text-slate-900">{module.label}</p>{differs && <p className="mt-1 text-xs text-emerald-700">Permission difference</p>}</td>
                            {comparisonRoles.map((role) => <td key={role} className="px-4 py-4 text-center"><AccessBadge access={module.access[role]} compact /></td>)}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed bg-white p-10 text-center">
                <GitCompare className="mx-auto text-slate-400" />
                <p className="mt-3 text-sm text-slate-500">Select at least two roles to generate a comparison.</p>
              </div>
            )}
          </section>
        )}

        {tab === "preview" && (
          <section className="grid gap-5 lg:grid-cols-[360px_1fr]">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-slate-900">Access Control Preview</h2>
              <p className="mt-1 text-sm text-slate-600">Select a user to show the actual role currently assigned to that account.</p>
              <label className="mt-4 block text-sm font-semibold text-slate-700">
                User
                <select value={selectedUserId} onChange={(event) => setSelectedUserId(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border bg-white px-3 text-sm">
                  <option value="">Choose a user</option>
                  {users.map((userItem) => <option key={userItem.id} value={userItem.id}>{userItem.name} · {userItem.role}</option>)}
                </select>
              </label>
              {selectedUser && (
                <div className="mt-4 rounded-xl border bg-slate-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Current role</p>
                  <p className="mt-2 text-lg font-bold text-slate-900">{selectedUser.role}</p>
                  <p className="mt-1 text-xs text-slate-500">{selectedUser.isActive ? "Active account" : "Inactive account"}</p>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              {!previewRole ? (
                <div className="py-12 text-center">
                  <UserRoundSearch className="mx-auto text-slate-400" />
                  <p className="mt-3 text-sm text-slate-500">Choose a user to preview backend-enforced access.</p>
                </div>
              ) : (
                <div className="space-y-6">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">Backend-enforced modules</h2>
                    <p className="mt-1 text-sm text-slate-600">These modules are derived from route-level role decorators and the auth guard.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {previewModules.map((module) => <span key={module.key} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">{module.label} · {accessLabel(module.access[previewRole])}</span>)}
                    </div>
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">Frontend navigation visibility</h2>
                    <p className="mt-1 text-sm text-slate-600">This is separate from backend enforcement.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {previewFrontendModules.map((module) => <span key={module.key} className="rounded-lg border px-3 py-2 text-xs text-slate-700">{module.label}</span>)}
                    </div>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border bg-slate-50 p-4">
                      <h3 className="font-semibold text-slate-900">Allowed operations</h3>
                      <ul className="mt-3 space-y-2 text-sm text-slate-600">
                        {ROLE_DEFINITIONS[previewRole].allowedOperations.map((operation) => <li key={operation} className="flex gap-2"><CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700" />{operation}</li>)}
                      </ul>
                    </div>
                    <div className="rounded-xl border bg-slate-50 p-4">
                      <h3 className="font-semibold text-slate-900">Restricted operations</h3>
                      <ul className="mt-3 space-y-2 text-sm text-slate-600">
                        {ROLE_DEFINITIONS[previewRole].restrictedOperations.map((operation) => <li key={operation} className="flex gap-2"><Lock size={16} className="mt-0.5 shrink-0 text-amber-700" />{operation}</li>)}
                      </ul>
                    </div>
                  </div>
                  <p className="rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-900">
                    Unknown or unavailable: custom permission editing and database-persisted policies are not supported.
                  </p>
                </div>
              )}
            </div>
          </section>
        )}

        {tab === "history" && (
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-6">
            <History className="text-amber-800" />
            <h2 className="mt-3 text-lg font-semibold text-amber-950">Permission change history unavailable</h2>
            <p className="mt-2 text-sm leading-6 text-amber-900">
              The current database has no durable permission-change event model. Session records are not permission history and are not displayed as such.
            </p>
            <p className="mt-3 text-sm text-amber-900">
              A future implementation requires a reviewed audit-event schema, migration approval, backend event recording, and tamper-resistant query APIs.
            </p>
          </section>
        )}
      </div>

      {detailRole && <RoleDetailsDrawer role={detailRole} users={users} onClose={() => setDetailRole(null)} />}
    </main>
  );
}
