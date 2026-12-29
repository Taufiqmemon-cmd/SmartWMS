"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";

type Scan = { id: string; status: string; scannedAt: string; workflowReference: string | null; actor: { name: string }; qrCode: { payload: string; product: { sku: string; name: string } | null; location: { code: string } | null } | null };

export default function QrScanHistoryPage() {
  const [rows, setRows] = useState<Scan[]>([]); const [search, setSearch] = useState(""); const [status, setStatus] = useState(""); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const query = new URLSearchParams({ page: "1", pageSize: "100", ...(search ? { search } : {}), ...(status ? { status } : {}) }); const response = await apiFetch(`/qr-codes/scans?${query}`); if (!response.ok) throw new Error(response.status === 403 ? "Scan history is limited to administrators and managers." : "Scan history is unavailable."); const body = await response.json(); setRows(Array.isArray(body.data) ? body.data : []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Scan history is unavailable."); }
    finally { setLoading(false); }
  }, [search, status]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  return <main className="min-h-screen space-y-5 bg-slate-50 p-4 sm:p-6 lg:p-8"><Link href="/admin/qr-codes" className="inline-flex items-center gap-2 text-sm text-slate-600"><ArrowLeft size={16}/>QR Management</Link><header><h1 className="text-2xl font-bold">QR scan history</h1><p className="mt-1 text-sm text-slate-600">Administrator and manager audit view. No raw payload for unknown/invalid scans is retained.</p></header>
    {error && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">{error}</p>}
    <section className="rounded-xl border bg-white p-4"><div className="mb-4 flex flex-wrap gap-3"><label className="flex min-h-10 items-center gap-2 rounded-lg border px-3"><Search size={15}/><input aria-label="Search scans" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Payload or user"/></label><select aria-label="Filter scan status" value={status} onChange={(event) => setStatus(event.target.value)} className="min-h-10 rounded-lg border px-3"><option value="">All outcomes</option><option>SUCCESS</option><option>INACTIVE</option><option>UNKNOWN</option><option>INVALID</option></select></div>
      {loading ? <p role="status" className="p-8 text-center text-sm text-slate-500">Loading scan history…</p> : rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Time</th><th className="p-3">Outcome</th><th className="p-3">Entity</th><th className="p-3">User</th><th className="p-3">Workflow reference</th></tr></thead><tbody className="divide-y">{rows.map((row) => <tr key={row.id}><td className="p-3">{new Date(row.scannedAt).toLocaleString()}</td><td className="p-3">{row.status}</td><td className="p-3">{row.qrCode?.product ? `${row.qrCode.product.name} · ${row.qrCode.product.sku}` : row.qrCode?.location?.code ?? row.qrCode?.payload ?? "Unregistered payload"}</td><td className="p-3">{row.actor.name}</td><td className="p-3">{row.workflowReference ?? "—"}</td></tr>)}</tbody></table></div> : <p className="p-8 text-center text-sm text-slate-500">No scans match these filters.</p>}</section>
  </main>;
}
