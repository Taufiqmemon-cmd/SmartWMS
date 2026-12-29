"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, LoaderCircle, Printer, QrCode, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { buildQrPayload, encodeQrLabel, type QrEntityType } from "./qr-label";

type Product = { id: string; sku: string; name: string; barcode?: string | null; isActive: boolean };
type Location = { id: string; code: string; name: string | null; isActive: boolean; warehouse: { name: string; code: string } };
type Registered = { id: string; payload: string; isActive: boolean };

function apiError(response: Response, subject: string) {
  if (response.status === 401) return "Authentication required. Sign in again to search or register QR labels.";
  if (response.status === 403) return "Permission denied. Your role cannot register QR labels.";
  if (response.status >= 500) return `The ${subject} service returned an error (${response.status}). Try again shortly.`;
  return `${subject} failed (HTTP ${response.status}).`;
}

export default function GenerateQrPage() {
  const [type, setType] = useState<QrEntityType>("PRODUCT");
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [registered, setRegistered] = useState<Registered | null>(null);
  const [resultPayload, setResultPayload] = useState("");
  const [dataUrl, setDataUrl] = useState("");
  const [svg, setSvg] = useState("");
  const [loadingEntities, setLoadingEntities] = useState(true);
  const [generatingLocal, setGeneratingLocal] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [entityError, setEntityError] = useState("");
  const [registrationError, setRegistrationError] = useState("");
  const [localError, setLocalError] = useState("");
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoadingEntities(true);
    setEntityError("");
    try {
      const path = type === "PRODUCT"
        ? `/products?search=${encodeURIComponent(search.trim())}&pageSize=50`
        : `/locations?search=${encodeURIComponent(search.trim())}&pageSize=100`;
      const response = await apiFetch(path);
      if (!response.ok) throw new Error(apiError(response, "Entity search"));
      const body = await response.json();
      const rows: unknown[] = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : [];
      if (id !== requestId.current) return;
      if (type === "PRODUCT") {
        setProducts(rows.filter((row): row is Product => !!row && typeof row === "object" && "id" in row && "isActive" in row && row.isActive === true));
      } else {
        setLocations(rows.filter((row): row is Location => !!row && typeof row === "object" && "id" in row && "isActive" in row && row.isActive === true && "warehouse" in row && !!row.warehouse));
      }
    } catch (cause) {
      if (id === requestId.current) {
        setProducts([]);
        setLocations([]);
        setEntityError(cause instanceof TypeError ? "The backend could not be reached. Check your connection and retry." : cause instanceof Error ? cause.message : "Entity search failed.");
      }
    } finally {
      if (id === requestId.current) setLoadingEntities(false);
    }
  }, [search, type]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 300);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selected = useMemo(() => type === "PRODUCT" ? products.find((item) => item.id === selectedId) : locations.find((item) => item.id === selectedId), [type, products, locations, selectedId]);
  const payload = selectedId ? buildQrPayload(type, selectedId) : "";

  function clearResult() {
    setRegistered(null);
    setResultPayload("");
    setDataUrl("");
    setSvg("");
    setRegistrationError("");
    setLocalError("");
  }

  function changeType(next: QrEntityType) {
    if (next === type) return;
    setType(next);
    setSelectedId("");
    clearResult();
    setEntityError("");
  }

  async function generateLocal() {
    if (!selected || generatingLocal || registering) return;
    setGeneratingLocal(true);
    setLocalError("");
    setRegistrationError("");
    try {
      const qrPayload = buildQrPayload(type, selected.id);
      const image = await encodeQrLabel(qrPayload);
      setRegistered(null);
      setResultPayload(qrPayload);
      setDataUrl(image.png);
      setSvg(image.svg);
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : "Unable to generate the local QR label.");
    } finally {
      setGeneratingLocal(false);
    }
  }

  async function register() {
    if (!selected || registering || generatingLocal) return;
    const correlationId = globalThis.crypto?.randomUUID?.() ?? `qr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    setRegistering(true);
    setRegistrationError("");
    setLocalError("");
    try {
      const expectedPayload = buildQrPayload(type, selected.id);
      const response = await apiFetch("/qr-codes/registry", { method: "POST", headers: { "content-type": "application/json", "x-request-id": correlationId }, body: JSON.stringify({ type, entityId: selected.id }) });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const detail = typeof body?.message === "string" ? body.message : apiError(response, "QR registration");
        const reference = response.headers.get("x-request-id") || correlationId;
        throw new Error(`QR registration failed (HTTP ${response.status}): ${detail} (reference ${reference})`);
      }
      if (typeof body?.id !== "string" || !body.id || body.payload !== expectedPayload) {
        throw new Error("The backend returned an invalid QR registration response.");
      }
      const image = await encodeQrLabel(body.payload);
      setRegistered(body as Registered);
      setResultPayload(body.payload);
      setDataUrl(image.png);
      setSvg(image.svg);
    } catch (cause) {
      setRegistrationError(cause instanceof TypeError ? `QR registration could not reach the backend. Check your connection and retry. (reference ${correlationId})` : cause instanceof Error ? cause.message : `QR registration failed. (reference ${correlationId})`);
    } finally {
      setRegistering(false);
    }
  }

  function downloadSvg(name: string, content: string) {
    const url = URL.createObjectURL(new Blob([content], { type: "image/svg+xml" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function downloadPng(name: string) {
    const anchor = document.createElement("a"); anchor.href = dataUrl; anchor.download = name; anchor.click();
  }

  const records = type === "PRODUCT" ? products : locations;
  const entityName = !selected ? "" : type === "PRODUCT"
    ? `${(selected as Product).name} · ${(selected as Product).sku}`
    : `${(selected as Location).warehouse.name} · ${(selected as Location).code}`;

  return <main className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8"><div className="mx-auto max-w-4xl space-y-5">
    <Link href="/admin/qr-codes" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600"><ArrowLeft size={16}/>QR Management</Link>
    <header><p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">QR management / generator</p><h1 className="mt-1 text-2xl font-bold">Generate QR label</h1><p className="mt-1 text-sm text-slate-600">Generate a downloadable label locally or register it in the authenticated QR registry.</p></header>
    {entityError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><span>{entityError}</span><button onClick={() => void load()} disabled={loadingEntities || registering || generatingLocal} className="rounded-md border border-amber-300 bg-white px-3 py-1.5 font-semibold disabled:opacity-50">Retry search</button></div>}
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">QR type<select value={type} onChange={(event) => changeType(event.target.value as QrEntityType)} className="mt-1.5 min-h-11 w-full rounded-lg border bg-white px-3 font-normal"><option value="PRODUCT">Product / SKU</option><option value="LOCATION">Warehouse location / rack / shelf / bin</option></select></label>
        <label className="text-sm font-semibold">Search existing entities<span className="mt-1.5 flex min-h-11 items-center gap-2 rounded-lg border px-3"><Search size={16} className="shrink-0 text-slate-400"/><input aria-label="Search existing entities" value={search} onChange={(event) => { setSearch(event.target.value); setSelectedId(""); clearResult(); }} className="w-full min-w-0 font-normal outline-none" placeholder={type === "PRODUCT" ? "Name, SKU or barcode" : "Location, rack, shelf, bin or warehouse"}/></span></label>
      </div>
      <label className="block text-sm font-semibold">Existing {type === "PRODUCT" ? "product" : "location"}<select aria-label={`Existing ${type.toLowerCase()}`} value={selectedId} onChange={(event) => { setSelectedId(event.target.value); clearResult(); }} disabled={loadingEntities || registering || generatingLocal} className="mt-1.5 min-h-11 w-full rounded-lg border bg-white px-3 font-normal disabled:bg-slate-50"><option value="">{loadingEntities ? "Loading records…" : "Select a record…"}</option>{type === "PRODUCT" ? products.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.sku}{item.barcode ? ` · ${item.barcode}` : ""}</option>) : locations.map((item) => <option key={item.id} value={item.id}>{item.warehouse.name} ({item.warehouse.code}) · {item.code}{item.name ? ` · ${item.name}` : ""}</option>)}</select></label>
      {!loadingEntities && !entityError && records.length === 0 && <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-sm"><p className="font-semibold text-slate-700">{search.trim() ? "No matching active records" : `No active ${type === "PRODUCT" ? "products" : "locations"} found`}</p><p className="mt-1 text-slate-500">Try another search. QR labels can only reference an existing entity.</p></div>}
      {selected && <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3 text-sm"><p className="font-semibold">Selected: {entityName}</p><p className="mt-1 break-all font-mono text-xs text-slate-600">{payload}</p></div>}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void generateLocal()} disabled={!selected || loadingEntities || generatingLocal || registering} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 font-semibold text-indigo-900 disabled:cursor-not-allowed disabled:opacity-50">{generatingLocal ? <LoaderCircle className="animate-spin" size={16}/> : <QrCode size={16}/>}<span>{generatingLocal ? "Generating locally…" : "Generate local label (not registered)"}</span></button>
        <button onClick={() => void register()} disabled={!selected || loadingEntities || registering || generatingLocal} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{registering ? <LoaderCircle className="animate-spin" size={16}/> : <QrCode size={16}/>}<span>{registering ? "Registering…" : "Register and generate"}</span></button>
      </div>
      {localError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">Local generation failed: {localError}</p>}
      {registrationError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><span>{registrationError}</span><button onClick={() => void register()} disabled={!selected || registering || generatingLocal} className="rounded-md border border-amber-300 bg-white px-3 py-1.5 font-semibold disabled:opacity-50">Retry registration</button></div>}
      {loadingEntities && <p role="status" className="text-sm text-slate-500"><LoaderCircle className="mr-2 inline animate-spin" size={15}/>Searching current entity records…</p>}
    </section>
    {resultPayload && dataUrl && selected && <section className="grid gap-5 rounded-xl border bg-white p-5 shadow-sm sm:grid-cols-[220px_1fr]"><div className="flex items-center justify-center rounded-lg border bg-white p-3"><img src={dataUrl} alt={`QR code for ${resultPayload}`} className="h-48 w-48"/></div><div><p role="status" className={`text-xs font-bold uppercase ${registered ? "text-emerald-700" : "text-amber-700"}`}>{registered ? "QR registered" : "Generated locally · NOT REGISTERED"}</p><h2 className="mt-1 text-lg font-bold">{entityName}</h2><p className="mt-1 break-all font-mono text-xs text-slate-600">{resultPayload}</p><p className="mt-2 text-xs text-slate-500">Error correction: Q{registered ? ` · QR identity: ${registered.id}` : " · This label has not been saved to the registry."}</p><div className="mt-4 flex flex-wrap gap-2"><button onClick={() => downloadPng(`${selectedId}.png`)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-semibold"><Download size={15}/>Download PNG</button><button onClick={() => downloadSvg(`${selectedId}.svg`, svg)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-semibold"><Download size={15}/>Download SVG</button><button onClick={() => window.print()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-semibold"><Printer size={15}/>Print label</button>{registered && <Link href="/admin/qr-codes" className="inline-flex min-h-10 items-center rounded-lg border px-3 text-sm font-semibold">Return to registry</Link>}</div></div><article className="qr-print-label hidden"><img src={dataUrl} alt=""/><div><p className="qr-print-brand">SmartWMS · {registered ? "Registered QR label" : "NOT REGISTERED · Local QR label"}</p><h2>{entityName}</h2><p>Identifier: {selectedId}</p><p>{resultPayload}</p></div></article></section>}
    <style jsx global>{`@media print { @page { size: auto; margin: 10mm; } body * { visibility: hidden !important; } .qr-print-label, .qr-print-label * { visibility: visible !important; } .qr-print-label { display: flex !important; position: fixed; inset: 0 auto auto 0; width: 80mm; min-height: 48mm; box-sizing: border-box; align-items: center; gap: 4mm; padding: 4mm; border: 1px solid #cbd5e1; background: #fff; color: #0f172a; overflow-wrap: anywhere; } .qr-print-label img { width: 38mm; height: 38mm; object-fit: contain; } .qr-print-label h2 { margin: 2mm 0; font-size: 12pt; } .qr-print-label p { margin: 1mm 0; font-size: 7pt; } .qr-print-brand { font-weight: 700; text-transform: uppercase; letter-spacing: .05em; } }`}</style>
  </div></main>;
}
