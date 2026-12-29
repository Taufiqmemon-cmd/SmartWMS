"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, LoaderCircle, Upload, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { parseCsv } from "@/lib/csv";

type EntityType = "PRODUCT" | "LOCATION";
type Entity = { id: string; label: string };
type BulkResult = { entityId: string; status: "SUCCESS" | "FAILED"; error?: string; qrCode?: { id: string; payload: string } };
type CsvPreview = { ids: string[]; invalid: number; duplicates: number; };

export default function BulkQrPage() {
  const [type, setType] = useState<EntityType>("PRODUCT");
  const [search, setSearch] = useState("");
  const [entities, setEntities] = useState<Entity[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [results, setResults] = useState<BulkResult[]>([]);
  const [csvPreview, setCsvPreview] = useState<CsvPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const path = type === "PRODUCT" ? `/products?search=${encodeURIComponent(search)}&pageSize=100` : `/locations?search=${encodeURIComponent(search)}&pageSize=100`;
      const response = await apiFetch(path); if (!response.ok) throw new Error("Entity list is unavailable.");
      const body = await response.json(); const rows = Array.isArray(body.data) ? body.data : Array.isArray(body) ? body : [];
      const active = rows.filter((row: { isActive: boolean }) => row.isActive);
      setEntities(type === "PRODUCT" ? active.map((row: { id: string; name: string; sku: string }) => ({ id: row.id, label: `${row.name} · ${row.sku}` })) : active.map((row: { id: string; code: string; warehouse: { name: string } }) => ({ id: row.id, label: `${row.warehouse.name} · ${row.code}` })));
      setSelected([]); setResults([]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Entity list is unavailable."); }
    finally { setLoading(false); }
  }, [type, search]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  const successful = useMemo(() => results.filter((row) => row.status === "SUCCESS"), [results]);
  const failed = useMemo(() => results.filter((row) => row.status === "FAILED"), [results]);

  async function importCsv(file?: File) {
    if (!file) return;
    setError("");
    try {
      const parsed = parseCsv(await file.text());
      const column = parsed.headers.findIndex((header) => header.toLowerCase() === "entityid");
      if (column < 0) throw new Error("CSV must contain an entityId column. IDs will be verified by the backend.");
      const candidates = parsed.rows.map((row) => row[column]?.trim() ?? "");
      const ids = candidates.filter((id) => id.length > 0);
      if (!ids.length) throw new Error("CSV contains no entity IDs.");
      const unique = [...new Set(ids)];
      setCsvPreview({ ids: unique, invalid: candidates.filter((id) => !id).length, duplicates: ids.length - unique.length });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "CSV could not be read."); }
  }

  async function submit(ids = selected) {
    if (!ids.length) return;
    setLoading(true); setError("");
    try {
      const response = await apiFetch("/qr-codes/registry/bulk", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type, entityIds: ids }) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.message === "string" ? body.message : "Bulk registration failed.");
      setResults(body.results); setSelected([]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Bulk registration failed."); }
    finally { setLoading(false); }
  }

  return <main className="min-h-screen space-y-5 bg-slate-50 p-4 sm:p-6 lg:p-8"><Link href="/admin/qr-codes" className="inline-flex items-center gap-2 text-sm text-slate-600"><ArrowLeft size={16}/>QR Management</Link><header><h1 className="text-2xl font-bold">Bulk QR registration</h1><p className="mt-1 text-sm text-slate-600">Select existing entities or import a CSV with an entityId column. Backend verifies each record and reports every failure.</p></header>
    {error && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">{error}</p>}
    <section className="space-y-4 rounded-xl border bg-white p-5"><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Type<select value={type} onChange={(event) => setType(event.target.value as EntityType)} className="mt-1 block min-h-11 w-full rounded-lg border px-3 font-normal"><option value="PRODUCT">Product</option><option value="LOCATION">Location</option></select></label><label className="text-sm font-semibold">Search existing records<input value={search} onChange={(event) => setSearch(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border px-3 font-normal" placeholder="Search name, SKU, location"/></label></div>
      <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-semibold"><Upload size={15}/>Import CSV IDs<input type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => void importCsv(event.target.files?.[0])}/></label><p className="text-xs text-slate-500">XLSX is not enabled. CSV preview is limited to 100 rows by the existing safe parser.</p>{csvPreview && <div role="status" className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm"><p className="font-semibold">Preview: {csvPreview.ids.length} unique IDs ready; {csvPreview.duplicates} duplicates removed; {csvPreview.invalid} blank rows skipped.</p><div className="mt-2 flex flex-wrap gap-2"><button onClick={() => { setSelected((current) => [...new Set([...current, ...csvPreview.ids])]); setCsvPreview(null); }} className="rounded-lg bg-indigo-700 px-3 py-2 font-semibold text-white">Add preview to selection</button><button onClick={() => setCsvPreview(null)} className="rounded-lg border px-3 py-2">Discard preview</button></div></div>}{csvPreview && <div role="status" className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm"><p className="font-semibold">Preview: {csvPreview.ids.length} unique IDs ready; {csvPreview.duplicates} duplicates removed; {csvPreview.invalid} blank rows skipped.</p><div className="mt-2 flex flex-wrap gap-2"><button onClick={() => { setSelected((current) => [...new Set([...current, ...csvPreview.ids])]); setCsvPreview(null); }} className="rounded-lg bg-indigo-700 px-3 py-2 font-semibold text-white">Add preview to selection</button><button onClick={() => setCsvPreview(null)} className="rounded-lg border px-3 py-2">Discard preview</button></div></div>}
      <div className="flex flex-wrap gap-2"><button onClick={() => setSelected(entities.map((item) => item.id))} className="rounded-lg border px-3 py-2 text-sm">Select all loaded ({entities.length})</button><button onClick={() => setSelected([])} className="rounded-lg border px-3 py-2 text-sm">Clear selection</button><button onClick={() => void submit()} disabled={!selected.length || loading} className="ml-auto inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50">{loading && <LoaderCircle className="animate-spin" size={15}/>}Register {selected.length} labels</button></div>
      <ul className="max-h-96 divide-y overflow-auto rounded-lg border">{entities.map((item) => <li key={item.id} className="flex items-center gap-3 p-3 text-sm"><input type="checkbox" checked={selected.includes(item.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...new Set([...current, item.id])] : current.filter((id) => id !== item.id))}/><span className="min-w-0 flex-1 truncate">{item.label}</span><code className="max-w-48 truncate text-xs text-slate-400">{item.id}</code></li>)}{!entities.length && !loading && <li className="p-6 text-center text-sm text-slate-500">No active records found.</li>}</ul>
      {results.length > 0 && <div className="rounded-lg border p-4"><div className="flex flex-wrap items-center gap-3"><p className="font-semibold">Results: {successful.length} succeeded · {failed.length} failed</p>{failed.length > 0 && <button onClick={() => void submit(failed.map((row) => row.entityId))} disabled={loading} className="rounded-lg border px-3 py-2 text-sm font-semibold">Retry failed</button>}</div><ul className="mt-3 divide-y">{results.map((row) => <li key={row.entityId} className="py-2 text-sm"><span className={row.status === "SUCCESS" ? "text-emerald-700" : "text-red-700"}>{row.status}</span> · <code>{row.entityId}</code>{row.error && <span> — {row.error}</span>}{row.qrCode && <span className="ml-2 text-slate-500">{row.qrCode.payload}</span>}</li>)}</ul></div>}
    </section><p className="text-xs text-slate-500"><X size={13} className="mr-1 inline"/>Duplicate registration is idempotent; entity records are never created or modified.</p>
  </main>;
}
