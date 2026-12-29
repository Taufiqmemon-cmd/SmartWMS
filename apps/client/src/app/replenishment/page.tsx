"use client";
import { useSystemSettings } from "@/components/system-settings-provider";

import { LoadingButton, MetricSkeletonGrid, TableSkeletonRows } from "@/components/loading-system";
import { apiFetch } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/env.validation";
import { useImportModuleRefresh } from "@/lib/import-sync";
import { useStockChangeRefresh } from "@/lib/stock-change";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, PackagePlus, RefreshCw, Search, X, ChevronDown, ChevronUp, Download } from "lucide-react";

const API = getApiBaseUrl();

type Warehouse = { id: string; name: string; code: string };
type Supplier = { id: string; name: string; code: string };

type Suggestion = {
  product: {
    id: string;
    name: string;
    sku: string;
    unit: string;
    costPrice: string | number | null;
    minimumStock: string | number | null;
    maximumStock: string | number | null;
  };
  warehouse: Warehouse | null;
  supplier: Supplier | null;
  grossQuantity: string | number;
  totalQuantity: string | number;
  reservedQuantity: string | number;
  availableQuantity: string | number;
  minimumStock: string | number;
  maximumStock: string | number | null;
  targetStock: string | number | null;
  minimumTopUp: string | number;
  recommendedQuantity: string | number;
  suggestedQuantity: string | number;
  status: "OUT_OF_STOCK" | "LOW_STOCK" | "AT_MINIMUM" | "ABOVE_MINIMUM";
};

type Selected = { suggestion: Suggestion; quantity: string; unitCost: string };

type Summary = {
  totalProducts: number;
  lowStockProducts: number;
  outOfStockProducts: number;
  atMinimumProducts: number;
  aboveMinimumProducts: number;
  totalRecommendedValue: string | null;
  totalRecommendedQuantity: string;
};

type HistoryItem = {
  id: string;
  product: { id: string; name: string; sku: string; unit: string };
  warehouse: { id: string; name: string; code: string };
  supplier: { id: string; name: string; code: string };
  quantity: string;
  unitCost: string;
  totalCost: string;
  status: "PENDING" | "APPROVED" | "ORDERED" | "RECEIVED" | "CANCELLED";
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  createdAt: string;
  orderedAt: string | null;
  receivedAt: string | null;
};

export default function ReplenishmentPage() {
  const { formatDate, formatCurrency } = useSystemSettings();
  const [rows, setRows] = useState<Suggestion[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageCount, setHistoryPageCount] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [showHistory, setShowHistory] = useState(false);

  const [warehouseId, setWarehouseId] = useState("");
  const [supplierIdFilter, setSupplierIdFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Record<string, Selected>>({});
  const [supplierId, setSupplierId] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const q = new URLSearchParams({
        ...(warehouseId ? { warehouseId } : {}),
        ...(supplierIdFilter ? { supplierId: supplierIdFilter } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(search ? { search } : {}),
      });
      const [a, w, s, sum] = await Promise.all([
        apiFetch(`${API}/replenishment?${q}`, { cache: "no-store" }),
        apiFetch(`${API}/warehouses`, { cache: "no-store" }),
        apiFetch(`${API}/suppliers?status=active&pageSize=200`, { cache: "no-store" }),
        apiFetch(`${API}/replenishment/summary`, { cache: "no-store" }),
      ]);
      if (!a.ok || !w.ok || !s.ok || !sum.ok) throw new Error("Could not load replenishment data.");
      const [ad, wd, sd, sumd] = await Promise.all([a.json(), w.json(), s.json(), sum.json()]);
      setRows(ad.data || []);
      setWarehouses(wd);
      setSuppliers(sd.data || []);
      setSummary(sumd);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load recommendations.");
    } finally {
      setLoading(false);
    }
  }, [warehouseId, supplierIdFilter, statusFilter, search]);

  const loadHistory = useCallback(async (page = 1) => {
    setHistoryLoading(true);
    try {
      const q = new URLSearchParams({
        page: String(page),
        pageSize: "20",
        ...(warehouseId ? { warehouseId } : {}),
        ...(supplierIdFilter ? { supplierId: supplierIdFilter } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(search ? { search } : {}),
      });
      const r = await apiFetch(`${API}/replenishment/history?${q}`, { cache: "no-store" });
      if (!r.ok) throw new Error("Could not load replenishment history.");
      const data = await r.json();
      setHistory(data.data || []);
      setHistoryPage(data.page);
      setHistoryPageCount(data.pageCount);
      setHistoryTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load history.");
    } finally {
      setHistoryLoading(false);
    }
  }, [warehouseId, supplierIdFilter, statusFilter, search]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  useEffect(() => {
    if (!showHistory) return;
    const timer = window.setTimeout(() => void loadHistory(1), 0);
    return () => window.clearTimeout(timer);
  }, [showHistory, loadHistory]);

  useStockChangeRefresh(() => void load());
  useImportModuleRefresh(["replenishment"], () => void load());

  const key = (s: Suggestion) => `${s.warehouse?.id || "global"}:${s.product.id}`;

  function toggle(s: Suggestion) {
    const k = key(s);
    setSelected((v) => {
      const n = { ...v };
      if (n[k]) delete n[k];
      else n[k] = { suggestion: s, quantity: String(s.recommendedQuantity), unitCost: s.product.costPrice === null ? "" : String(s.product.costPrice) };
      return n;
    });
  }

  async function createDraft(e: React.FormEvent) {
    e.preventDefault();
    const lines = Object.values(selected);
    if (!warehouseId || !supplierId || !lines.length) return;
    if (lines.some((x) => !x.unitCost || !Number.isFinite(Number(x.unitCost)) || Number(x.unitCost) < 0 || !Number.isFinite(Number(x.quantity)) || Number(x.quantity) <= 0)) {
      setError("Enter a valid unit cost and positive quantity for every selected SKU.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const r = await apiFetch(`${API}/replenishment/order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId,
          warehouseId,
          notes: "Draft created from stock replenishment recommendations. Review before submission.",
          items: lines.map((x) => ({
            productId: x.suggestion.product.id,
            quantity: Number(x.quantity),
            unitCost: Number(x.unitCost),
          })),
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || "Could not create replenishment purchase order.");
      setShow(false);
      setSelected({});
      setSupplierId("");
      setSuccess(`Draft purchase order ${d.orderNumber} created. No stock was added; receive the goods to update inventory.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create draft purchase order.");
    } finally {
      setSaving(false);
    }
  }

  async function exportCsv() {
    const q = (x: unknown) => `"${String(x ?? "").replaceAll('"', '""')}"`;
    const cols = ["Product", "SKU", "Warehouse", "Supplier", "Gross", "Reserved", "Available", "Minimum", "Maximum", "Top-Up", "Recommended", "Status"];
    const csv = [
      cols.map(q).join(","),
      ...rows.map((r) => [
        r.product.name,
        r.product.sku,
        r.warehouse?.name || "Global",
        r.supplier?.name || "—",
        r.grossQuantity,
        r.reservedQuantity,
        r.availableQuantity,
        r.minimumStock,
        r.maximumStock ?? "—",
        r.minimumTopUp,
        r.recommendedQuantity,
        r.status,
      ].map(q).join(",")),
    ].join("\r\n");
    const u = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = u;
    a.download = "smartwms-replenishment.csv";
    a.click();
    URL.revokeObjectURL(u);
  }

  const below = rows.length;
  const available = rows.reduce((n, r) => n + Number(r.availableQuantity), 0);

  return (
    <main className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col justify-between gap-4 rounded-2xl border bg-white p-5 sm:flex-row sm:items-center">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">SmartWMS / Inventory</p>
            <h1 className="flex items-center gap-3 text-2xl font-bold"><PackagePlus className="text-emerald-700" /> Inventory Replenishment</h1>
            <p className="mt-1 text-sm text-slate-500">Recommendations use live available balances and each product&apos;s configured min/max stock. They are not forecasts.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button disabled={!warehouseId || !Object.keys(selected).length} onClick={() => setShow(true)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 font-semibold text-white disabled:opacity-40"><PackagePlus size={17} />Create Draft PO ({Object.keys(selected).length})</button>
            <button onClick={() => void load()} aria-label="Refresh recommendations" className="rounded-lg border px-3"><RefreshCw size={16} /></button>
            <button onClick={exportCsv} className="inline-flex items-center gap-2 rounded-lg border px-3 text-sm"><Download size={15} />CSV</button>
            <button onClick={() => setShowHistory(!showHistory)} className="inline-flex items-center gap-2 rounded-lg border px-3 text-sm">{showHistory ? <ChevronUp size={16} /> : <ChevronDown size={16} />} History</button>
          </div>
        </header>

        {error && <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"><AlertCircle size={17} />{error}<button onClick={() => void load()} className="ml-auto underline">Retry</button></div>}
        {success && <div role="status" className="flex gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800"><CheckCircle2 size={17} />{success}<button onClick={() => setSuccess("")} className="ml-auto"><X size={16} /></button></div>}

        {loading && <MetricSkeletonGrid count={5} desktopColumns={5} />}<section className={loading ? "hidden" : "grid gap-3 sm:grid-cols-2 lg:grid-cols-5"}>
          <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Total Products</p><p className="mt-2 text-2xl font-bold">{summary?.totalProducts ?? 0}</p></div>
          <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Out of Stock</p><p className="mt-2 text-2xl font-bold text-red-600">{summary?.outOfStockProducts ?? 0}</p></div>
          <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Low Stock</p><p className="mt-2 text-2xl font-bold text-amber-600">{summary?.lowStockProducts ?? 0}</p></div>
          <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">At Minimum</p><p className="mt-2 text-2xl font-bold text-blue-600">{summary?.atMinimumProducts ?? 0}</p></div>
          <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Above Minimum</p><p className="mt-2 text-2xl font-bold text-emerald-600">{summary?.aboveMinimumProducts ?? 0}</p></div>
        </section>

        <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Below minimum stock</p><p className="mt-2 text-2xl font-bold">{below}</p></div>
          <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Available units in suggested rows</p><p className="mt-2 text-2xl font-bold">{available.toLocaleString()}</p></div>
          <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Selected for draft PO</p><p className="mt-2 text-2xl font-bold">{Object.keys(selected).length}</p></div>
          <div className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">Est. Recommended Value</p><p className="mt-2 text-2xl font-bold">{summary?.totalRecommendedValue ? formatCurrency(summary.totalRecommendedValue) : "Cost data unavailable"}</p></div>
        </section>

        {!showHistory && (
          <>
            <section className="overflow-hidden rounded-2xl border bg-white">
              <div className="grid gap-3 border-b p-4 sm:grid-cols-[1fr_1fr_1fr_1fr_auto_auto]">
                <select aria-label="Filter warehouse" value={warehouseId} onChange={(e) => { setWarehouseId(e.target.value); setSelected({}); }} className="rounded-lg border bg-white px-3 py-2.5 text-sm">
                  <option value="">All warehouses</option>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
                </select>
                <select aria-label="Filter supplier" value={supplierIdFilter} onChange={(e) => setSupplierIdFilter(e.target.value)} className="rounded-lg border bg-white px-3 py-2.5 text-sm">
                  <option value="">All suppliers</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
                </select>
                <select aria-label="Filter status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border bg-white px-3 py-2.5 text-sm">
                  <option value="">All statuses</option>
                  <option value="OUT_OF_STOCK">Out of Stock</option>
                  <option value="LOW_STOCK">Low Stock</option>
                  <option value="AT_MINIMUM">At Minimum</option>
                  <option value="ABOVE_MINIMUM">Above Minimum</option>
                </select>
                <label className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input aria-label="Search recommendations" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SKU or product..." className="w-full rounded-lg border py-2.5 pl-9 pr-3 text-sm" /></label>
              </div>
              {!warehouseId && <p className="border-b bg-amber-50 px-4 py-3 text-sm text-amber-800">Choose a warehouse before selecting items for a purchase order.</p>}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[1200px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      {["Select", "SKU / Product", "Warehouse", "Supplier", "Gross", "Reserved", "Available", "Minimum", "Maximum", "Min. Top-up", "Recommendation", "Status"].map((x) => <th key={x} className="px-4 py-3">{x}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {rows.map((s) => (
                      <tr key={key(s)} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <input aria-label={`Select ${s.product.sku}`} type="checkbox" disabled={!warehouseId || !s.warehouse || s.warehouse.id !== warehouseId} checked={!!selected[key(s)]} onChange={() => toggle(s)} />
                        </td>
                        <td className="px-4 py-3"><p className="font-semibold">{s.product.name}</p><p className="font-mono text-xs text-slate-500">{s.product.sku}</p></td>
                        <td className="px-4 py-3">{s.warehouse ? s.warehouse.name : "All warehouses / global"}</td>
                        <td className="px-4 py-3">{s.supplier ? s.supplier.name : <span className="text-slate-400">—</span>}</td>
                        <td className="px-4 py-3">{Number(s.grossQuantity).toLocaleString()} {s.product.unit}</td>
                        <td className="px-4 py-3">{Number(s.reservedQuantity).toLocaleString()} {s.product.unit}</td>
                        <td className="px-4 py-3 font-semibold">{(Number(s.grossQuantity) - Number(s.reservedQuantity)).toLocaleString()} {s.product.unit}</td>
                        <td className="px-4 py-3">{s.minimumStock ?? "—"}</td>
                        <td className="px-4 py-3">{s.maximumStock ?? "—"}</td>
                        <td className="px-4 py-3">{s.minimumTopUp} {s.product.unit}</td>
                        <td className="px-4 py-3 font-semibold text-emerald-700">{s.recommendedQuantity} {s.product.unit}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${s.status === "OUT_OF_STOCK" ? "bg-red-100 text-red-700" : s.status === "LOW_STOCK" ? "bg-amber-100 text-amber-700" : s.status === "AT_MINIMUM" ? "bg-blue-100 text-blue-700" : "bg-emerald-100 text-emerald-700"}`}>
                            {s.status.replace("_", " ")}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {!loading && !rows.length && <tr><td colSpan={12} className="p-12 text-center text-slate-500">All products are above minimum stock.</td></tr>}
                    <TableSkeletonRows columns={12} active={loading} />
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {showHistory && (
          <section className="overflow-hidden rounded-2xl border bg-white">
            <div className="flex items-center justify-between border-b p-4">
              <h2 className="font-semibold">Replenishment History</h2>
              <button onClick={() => setShowHistory(false)} className="rounded-lg border px-3">Close</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    {["Date", "PO #", "Product", "SKU", "Warehouse", "Supplier", "Qty", "Unit Cost", "Total", "Status"].map((x) => <th key={x} className="px-4 py-3">{x}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {history.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">{formatDate(h.createdAt)}</td>
                      <td className="px-4 py-3 font-mono">{h.purchaseOrderNumber}</td>
                      <td className="px-4 py-3 font-semibold">{h.product.name}</td>
                      <td className="px-4 py-3 font-mono text-xs">{h.product.sku}</td>
                      <td className="px-4 py-3">{h.warehouse.name}</td>
                      <td className="px-4 py-3">{h.supplier.name}</td>
                      <td className="px-4 py-3">{Number(h.quantity).toLocaleString()} {h.product.unit}</td>
                      <td className="px-4 py-3">{formatCurrency(h.unitCost)}</td>
                      <td className="px-4 py-3">{formatCurrency(h.totalCost)}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${h.status === "PENDING" ? "bg-slate-100 text-slate-700" : h.status === "APPROVED" ? "bg-blue-100 text-blue-700" : h.status === "ORDERED" ? "bg-amber-100 text-amber-700" : h.status === "RECEIVED" ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
                          {h.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {!historyLoading && !history.length && <tr><td colSpan={10} className="p-12 text-center text-slate-500">No replenishment history found.</td></tr>}
                  <TableSkeletonRows columns={10} active={historyLoading} />
                </tbody>
              </table>
            </div>
            {historyPageCount > 1 && (
              <div className="flex items-center justify-between border-t p-4 text-sm">
                <span>Page {historyPage} of {historyPageCount} — {historyTotal} total</span>
                <div className="flex gap-2">
                  <button disabled={historyPage <= 1} onClick={() => loadHistory(historyPage - 1)} className="rounded border px-3 py-2 disabled:opacity-40">Previous</button>
                  <button disabled={historyPage >= historyPageCount} onClick={() => loadHistory(historyPage + 1)} className="rounded border px-3 py-2 disabled:opacity-40">Next</button>
                </div>
              </div>
            )}
          </section>
        )}

        {show && (
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3">
            <form onSubmit={createDraft} className="my-auto max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-xl">
              <div className="sticky top-0 flex items-center justify-between border-b bg-white p-5">
                <div><h2 className="font-bold">Create Draft Purchase Order</h2><p className="text-sm text-slate-500">This creates a draft only. Inventory changes when goods are received.</p></div>
                <button type="button" onClick={() => setShow(false)} aria-label="Close"><X /></button>
              </div>
              <div className="space-y-4 p-5">
                <label className="block text-sm font-semibold">Supplier
                  <select required value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 font-normal">
                    <option value="">Choose supplier</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
                  </select>
                </label>
                <p className="text-sm text-slate-500">Warehouse: {warehouses.find((w) => w.id === warehouseId)?.name}</p>
                {Object.values(selected).map((x) => (
                  <div key={key(x.suggestion)} className="grid gap-3 rounded-xl border p-3 sm:grid-cols-[2fr_1fr_1fr]">
                    <div>
                      <p className="font-semibold">{x.suggestion.product.name}</p>
                      <p className="font-mono text-xs text-slate-500">{x.suggestion.product.sku} · Minimum top-up {x.suggestion.minimumTopUp} · Recommendation {x.suggestion.recommendedQuantity}</p>
                    </div>
                    <label className="text-xs font-medium">Order Quantity
                      <input required type="number" min="0.001" step="0.001" value={x.quantity} onChange={(e) => setSelected((v) => ({ ...v, [key(x.suggestion)]: { ...v[key(x.suggestion)], quantity: e.target.value } }))} className="mt-1 block w-full rounded border px-2 py-2 text-sm" />
                    </label>
                    <label className="text-xs font-medium">Unit Cost
                      <input required type="number" min="0" step="0.01" value={x.unitCost} onChange={(e) => setSelected((v) => ({ ...v, [key(x.suggestion)]: { ...v[key(x.suggestion)], unitCost: e.target.value } }))} className="mt-1 block w-full rounded border px-2 py-2 text-sm" />
                    </label>
                  </div>
                ))}
                <div className="flex justify-end gap-3 pt-4">
                  <button type="button" onClick={() => setShow(false)} className="rounded-lg border px-4 py-2.5">Cancel</button>
                  <LoadingButton type="submit" pending={saving} pendingLabel="Creating draft…" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 font-semibold text-white disabled:opacity-40"><PackagePlus size={17} /> Create Draft PO</LoadingButton>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>
    </main>
  );
}