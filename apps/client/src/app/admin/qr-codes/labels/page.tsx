"use client";

import Link from "next/link";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle, Printer } from "lucide-react";
import { apiFetch } from "@/lib/api";

type Row = { id: string; payload: string; isActive: boolean; product: { sku: string; name: string } | null; location: { code: string; name: string | null; warehouse: { code: string; name: string } } | null };
type Label = Row & { image: string };

export default function QrLabelsPage() {
  const [labels, setLabels] = useState<Label[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [template, setTemplate] = useState("standard");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await apiFetch("/qr-codes/registry?status=active&page=1&pageSize=100");
      if (!response.ok) throw new Error("Registered QR labels are unavailable.");
      const body = await response.json();
      const data = await Promise.all((body.data as Row[]).map(async (row) => ({ ...row, image: await QRCode.toDataURL(row.payload, { errorCorrectionLevel: "Q", width: 420, margin: 3 }) })));
      setLabels(data);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Labels could not be loaded."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  const visible = labels.filter((label) => selected.includes(label.id));
  return <main className="min-h-screen space-y-5 bg-slate-50 p-4 sm:p-6 lg:p-8"><Link href="/admin/qr-codes" className="inline-flex items-center gap-2 text-sm text-slate-600"><ArrowLeft size={16}/>QR Management</Link><header className="flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-2xl font-bold">Print QR labels</h1><p className="mt-1 text-sm text-slate-600">Select active labels, choose a template and use your browser’s print dialog (including Save as PDF).</p></div><div className="flex items-center gap-2"><select aria-label="Label template" value={template} onChange={(event) => setTemplate(event.target.value)} className="min-h-10 rounded-lg border bg-white px-3 text-sm"><option value="small">Small label</option><option value="standard">Standard label</option><option value="location">Location label</option></select><button onClick={() => window.print()} disabled={!visible.length} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50"><Printer size={15}/>Print / Save PDF</button></div></header>
    {error && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">{error}</p>}
    {loading ? <p role="status" className="p-8 text-center text-sm text-slate-500"><LoaderCircle className="mr-2 inline animate-spin" size={16}/>Loading labels…</p> : labels.length ? <><div className="rounded-xl border bg-white p-4"><label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={selected.length === labels.length && labels.length > 0} onChange={(event) => setSelected(event.target.checked ? labels.map((label) => label.id) : [])}/>Select all {labels.length} loaded labels</label><div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{labels.map((label) => <label key={label.id} className="flex items-center gap-3 rounded-lg border p-3 text-sm"><input type="checkbox" checked={selected.includes(label.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, label.id] : current.filter((id) => id !== label.id))}/><span className="min-w-0 truncate">{label.product ? `${label.product.name} · ${label.product.sku}` : `${label.location?.warehouse.name} · ${label.location?.code}`}</span></label>)}</div></div><section className={`print-labels template-${template} grid gap-3 sm:grid-cols-2 lg:grid-cols-3`}>{visible.map((label) => <article key={label.id} className="qr-label flex items-center gap-3 rounded-lg border bg-white p-3"><img src={label.image} alt={`QR ${label.payload}`} className="h-24 w-24 shrink-0"/><div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">SmartWMS</p><p className="break-words text-sm font-bold">{label.product?.name ?? label.location?.name ?? label.location?.code}</p><p className="mt-1 break-all font-mono text-xs">{label.product?.sku ?? label.location?.code}</p>{label.location && <p className="text-[10px] text-slate-600">{label.location.warehouse.name} · {label.location.warehouse.code}</p>}<p className="mt-1 break-all text-[9px] text-slate-500">{label.payload}</p></div></article>)}</section></> : <p className="rounded-xl border border-dashed bg-white p-10 text-center text-sm text-slate-500">No active QR labels are registered yet.</p>}
    <style jsx global>{`@media print { @page { size: A4; margin: 10mm; } body { background: white !important; } body * { visibility: hidden !important; } .print-labels, .print-labels * { visibility: visible !important; } .print-labels { position: absolute; left: 0; top: 0; width: 100%; display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 4mm !important; align-content: start; } .template-small { grid-template-columns: repeat(4, minmax(0, 1fr)) !important; } .template-location { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; } .qr-label { break-inside: avoid; page-break-inside: avoid; border: 1px solid #777 !important; box-shadow: none !important; } .qr-label img { object-fit: contain; } .template-small .qr-label { min-height: 25mm; padding: 2mm !important; } .template-small .qr-label img { width: 18mm !important; height: 18mm !important; } .template-location .qr-label { min-height: 42mm; } .template-standard .qr-label { min-height: 34mm; } }`}</style>
  </main>;
}
