"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Download, Layers3, LoaderCircle, QrCode, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { apiFetch } from "@/lib/api";
import QRCode from "qrcode";
import { useAuthSession } from "@/components/auth-boundary";

type RegistryRow = { id: string; payload: string; isActive: boolean; createdAt: string; lastScanAt: string | null; scanCount: number; product: { id: string; sku: string; name: string } | null; location: { id: string; code: string; name: string | null; warehouse: { name: string; code: string } } | null; createdBy: { name: string } | null; _count: { scans: number } };
type Stats = { total: number; active: number; inactive: number; products: number; locations: number; scans: number; recent: RegistryRow[] };

async function responseMessage(response: Response, subject: string) {
  if (response.status === 401) return "Authentication required. Sign in again to load QR data.";
  if (response.status === 403) return "Permission denied. Your role cannot view this QR data.";
  if (response.status >= 500) return `The QR service returned an error (${response.status}). Try again shortly.`;
  if (response.status === 404) return `${subject} is not available on this backend.`;
  const body = await response.json().catch(() => null);
  return typeof body?.message === "string" ? body.message : `${subject} could not be loaded (HTTP ${response.status}).`;
}

export default function QrCodeManagementPage() {
  const { user } = useAuthSession();
  const [stats, setStats] = useState<Stats | null>(null);
  const [rows, setRows] = useState<RegistryRow[]>([]);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<"createdAt" | "scanCount">("createdAt");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const query = new URLSearchParams({ page: String(page), pageSize: "20", ...(search ? { search } : {}), ...(type ? { type } : {}), ...(status ? { status } : {}), sort });
      const [statsResponse, listResponse] = await Promise.all([apiFetch("/qr-codes/stats"), apiFetch(`/qr-codes/registry?${query}`)]);
      if (!statsResponse.ok) throw new Error(await responseMessage(statsResponse, "QR statistics"));
      if (!listResponse.ok) throw new Error(await responseMessage(listResponse, "QR registry"));
      const [statsBody, listBody] = await Promise.all([statsResponse.json(), listResponse.json()]);
      setStats(statsBody); setRows(Array.isArray(listBody.data) ? listBody.data : []); setPageCount(Number(listBody.pageCount) || 1);
    } catch (cause) { setError(cause instanceof TypeError ? "The backend could not be reached. Check your connection and try again." : cause instanceof Error ? cause.message : "QR data could not be loaded."); }
    finally { setLoading(false); }
  }, [search, type, status, sort, page]);

  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  async function deactivate(row: RegistryRow) {
    if (!window.confirm(`Deactivate the QR label for ${row.product?.sku ?? row.location?.code ?? row.id}?`)) return;
    const response = await apiFetch(`/qr-codes/registry/${encodeURIComponent(row.id)}/deactivate`, { method: "PATCH" });
    if (!response.ok) { setError("The QR label could not be deactivated."); return; }
    setNotice("QR label deactivated. Its product or location was not changed.");
    await load();
  }

  async function download(row: RegistryRow) {
    const url = await QRCode.toDataURL(row.payload, { errorCorrectionLevel: "M", width: 360, margin: 2 });
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${row.product?.sku ?? row.location?.code ?? row.id}.png`; anchor.click();
  }

  return <main className="min-h-screen space-y-6 bg-slate-50 p-4 sm:p-6 lg:p-8">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Administration / QR management</p><h1 className="mt-1 text-2xl font-bold text-slate-900">QR Code Management</h1><p className="mt-1 text-sm text-slate-600">Manage registered product and warehouse-location labels.</p></div><button onClick={() => void load()} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-lg border bg-white px-3 text-sm font-semibold disabled:opacity-50"><RefreshCw size={16} className={loading ? "animate-spin" : ""}/>Refresh</button></header>
    <nav className="flex flex-wrap gap-2" aria-label="QR tools"><Link className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white" href="/admin/qr-codes/generate">Generate label</Link><Link className="rounded-lg border bg-white px-4 py-2.5 text-sm font-semibold" href="/admin/qr-codes/bulk">Bulk registration</Link><Link className="rounded-lg border bg-white px-4 py-2.5 text-sm font-semibold" href="/admin/qr-codes/labels">Print labels</Link></nav>
    <p className="rounded-lg border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-sm text-indigo-950">Locally generated labels are marked <strong>NOT REGISTERED</strong> and do not appear in this registry. Only records returned by the authenticated QR API are listed here.</p>
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"><span>{error}</span><button onClick={() => void load()} disabled={loading} className="rounded-lg border border-amber-300 bg-white px-3 py-2 font-semibold disabled:opacity-50">Retry</button></div>}{notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{notice}</p>}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6" aria-label="QR statistics">{[["Total QR codes", stats?.total], ["Active", stats?.active], ["Inactive", stats?.inactive], ["Product QR", stats?.products], ["Location QR", stats?.locations], ["Recorded scans", stats?.scans]].map(([label, value]) => <article key={String(label)} className="min-h-24 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{loading ? <span className="inline-block h-7 w-12 animate-pulse rounded bg-slate-100" aria-label="Loading"/> : stats ? value : <span className="text-sm font-medium text-slate-400">Unavailable</span>}</p></article>)}</section>    <section className="rounded-xl border bg-white p-4 shadow-sm"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">QR registry</h2><label className="flex min-h-10 items-center gap-2 rounded-lg border px-3"><Search size={16}/><input aria-label="Search QR registry" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search identifier, SKU, location" className="min-w-48 outline-none"/></label><select aria-label="Filter QR type" value={type} onChange={(event) => { setType(event.target.value); setPage(1); }} className="min-h-10 rounded-lg border px-3 text-sm"><option value="">All entity types</option><option value="PRODUCT">Products</option><option value="LOCATION">Locations</option></select><select aria-label="Filter QR status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className="min-h-10 rounded-lg border px-3 text-sm"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select><select aria-label="Sort QR registry" value={sort} onChange={(event) => { setSort(event.target.value as "createdAt" | "scanCount"); setPage(1); }} className="min-h-10 rounded-lg border px-3 text-sm"><option value="createdAt">Newest first</option><option value="scanCount">Most scanned</option></select></div>
      {loading ? <p role="status" className="p-8 text-center text-sm text-slate-500"><LoaderCircle className="mr-2 inline animate-spin" size={16}/>Loading registry…</p> : rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">QR identity</th><th className="p-3">Linked entity</th><th className="p-3">Status</th><th className="p-3">Scans</th><th className="p-3">Generated</th><th className="p-3">Registered by</th><th className="p-3">Last scanned</th><th className="p-3">Actions</th></tr></thead><tbody className="divide-y">{rows.map((row) => <tr key={row.id}><td className="p-3 font-mono text-xs">{row.payload}</td><td className="p-3">{row.product ? `${row.product.name} · ${row.product.sku}` : `${row.location?.warehouse.name ?? "Warehouse"} · ${row.location?.code}`}</td><td className="p-3"><span className={`rounded-full px-2.5 py-1 text-xs ${row.isActive ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{row.isActive ? "Active" : "Inactive"}</span></td><td className="p-3">{row._count?.scans ?? row.scanCount}</td><td className="p-3">{new Date(row.createdAt).toLocaleDateString()}</td><td className="p-3">{row.createdBy?.name ?? "—"}</td><td className="p-3">{row.lastScanAt ? new Date(row.lastScanAt).toLocaleString() : "Never"}</td><td className="p-3"><div className="flex gap-2"><button title="Download PNG" onClick={() => void download(row)} disabled={!row.isActive} className="rounded-md border p-2 disabled:opacity-40"><Download size={15}/></button><button title="Deactivate QR" onClick={() => void deactivate(row)} disabled={!row.isActive || !["ADMIN", "MANAGER"].includes(user?.role ?? "")} className="rounded-md border p-2 disabled:opacity-40"><ShieldAlert size={15}/></button></div></td></tr>)}</tbody></table></div> : <div className="rounded-lg border border-dashed p-10 text-center"><QrCode className="mx-auto text-slate-300" size={28}/><p className="mt-3 font-semibold">{search || type || status ? "No QR labels match these filters" : "No QR labels registered yet"}</p><p className="mt-1 text-sm text-slate-500">{search || type || status ? "Clear or adjust filters to see other records." : "Register an existing product or location to create its stable SmartWMS QR payload."}</p><div className="mt-4 flex flex-wrap justify-center gap-2"><Link className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white" href="/admin/qr-codes/generate">Generate label</Link><Link className="rounded-lg border px-4 py-2 text-sm font-semibold" href="/admin/qr-codes/bulk">Bulk registration</Link></div></div>}</section>
    <section className="rounded-xl border bg-white p-4 shadow-sm"><h2 className="font-semibold">QR activity overview</h2><p className="mt-1 text-sm text-slate-500">{stats ? `${stats.scans.toLocaleString()} persisted scan events are recorded across ${stats.total.toLocaleString()} QR labels.` : "Scan activity is unavailable until the QR API responds."} Recent label generation totals are provided by the live registry API.</p><Link className="mt-3 inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold" href="/admin/qr-codes/scans"><Layers3 size={15}/>View scan history</Link></section>
    <div className="flex items-center justify-end gap-2 text-sm"><button onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || loading} className="rounded-lg border bg-white px-3 py-2 disabled:opacity-40">Previous</button><span>Page {page} of {pageCount}</span><button onClick={() => setPage((current) => Math.min(pageCount, current + 1))} disabled={page >= pageCount || loading} className="rounded-lg border bg-white px-3 py-2 disabled:opacity-40">Next</button></div>
  </main>;
}
