"use client";
import { useSystemSettings } from "@/components/system-settings-provider";


import { MetricSkeletonGrid, TableSkeletonRows } from "@/components/loading-system";
import { apiFetch } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/env.validation";
import { useImportModuleRefresh } from "@/lib/import-sync";
import { useStockChangeRefresh } from "@/lib/stock-change";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, BarChart3, Download, Printer, RefreshCw } from "lucide-react";

const API = getApiBaseUrl();
const PAGE_SIZE = 50;

type Summary = {
  warehouses: number;
  products: number;
  totalUnits: string;
  reservedUnits: string;
  availableUnits: string;
  lowStockItems: number;
  outOfStockItems: number;
  inventoryValue: string | null;
  inventoryValueCoverage: string;
  purchaseOrders: Record<string, number>;
  salesOrders: Record<string, number>;
  shipments: Record<string, number>;
  stockMovements: number;
};
type Tab = "inventory" | "movements" | "orders" | "shipments";
type ReportPayload = {
  data?: unknown;
  total?: unknown;
  pageCount?: unknown;
  purchaseOrders?: unknown;
  salesOrders?: unknown;
  purchaseOrderTotal?: unknown;
  salesOrderTotal?: unknown;
};

function csvCell(value: unknown) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

export default function ReportsPage() {
  const { formatDateTime, formatCurrency } = useSystemSettings();
  const [tab, setTab] = useState<Tab>("inventory");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [warehouses, setWarehouses] = useState<{ id: string; name: string; code: string }[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [orderTotals, setOrderTotals] = useState({ purchase: 0, sales: 0 });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (warehouseId && (tab === "inventory" || tab === "movements")) {
        params.set("warehouseId", warehouseId);
      }
      params.set("page", String(page));
      params.set("pageSize", String(PAGE_SIZE));

      const [summaryResponse, warehouseResponse] = await Promise.all([
        apiFetch(`${API}/reports/summary`, { cache: "no-store" }),
        apiFetch(`${API}/warehouses`, { cache: "no-store" }),
      ]);
      if (!summaryResponse.ok || !warehouseResponse.ok) {
        throw new Error("Unable to load report summary. Check the API and database connection.");
      }
      const [summaryData, warehouseData] = await Promise.all([
        summaryResponse.json() as Promise<Summary>,
        warehouseResponse.json() as Promise<unknown>,
      ]);
      setSummary(summaryData);
      setWarehouses(records(warehouseData) as { id: string; name: string; code: string }[]);

      const response = await apiFetch(`${API}/reports/${tab}?${params.toString()}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Unable to load this report.");
      const payload = await response.json() as ReportPayload;
      const reportTotal = Number(payload.total);
      setTotal(Number.isFinite(reportTotal) ? reportTotal : 0);
      setPageCount(
        Number.isSafeInteger(payload.pageCount) && Number(payload.pageCount) > 0
          ? Number(payload.pageCount)
          : Math.max(1, Math.ceil((Number.isFinite(reportTotal) ? reportTotal : 0) / PAGE_SIZE)),
      );

      if (tab === "orders") {
        const purchaseOrders = records(payload.purchaseOrders).map((row) => ({ kind: "Purchase", ...row }));
        const salesOrders = records(payload.salesOrders).map((row) => ({ kind: "Sales", ...row }));
        const purchaseOrderTotal = Number(payload.purchaseOrderTotal);
        const salesOrderTotal = Number(payload.salesOrderTotal);
        setOrderTotals({
          purchase: Number.isSafeInteger(purchaseOrderTotal) && purchaseOrderTotal >= 0 ? purchaseOrderTotal : purchaseOrders.length,
          sales: Number.isSafeInteger(salesOrderTotal) && salesOrderTotal >= 0 ? salesOrderTotal : salesOrders.length,
        });
        setRows([...purchaseOrders, ...salesOrders]);
      } else {
        setOrderTotals({ purchase: 0, sales: 0 });
        if (!Array.isArray(payload.data)) throw new Error("The report API returned an invalid page.");
        setRows(records(payload.data));
      }
    } catch (loadError) {
      setRows([]);
      setTotal(0);
      setPageCount(1);
      setOrderTotals({ purchase: 0, sales: 0 });
      setError(loadError instanceof Error ? loadError.message : "Unable to load report.");
    } finally {
      setLoading(false);
    }
  }, [tab, from, to, warehouseId, page]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useStockChangeRefresh(() => void load());
  useImportModuleRefresh(["reports"], () => void load());

  const columns = useMemo(() => {
    if (tab === "inventory") return ["product", "location", "quantity", "reserved", "available", "unit"];
    if (tab === "movements") return ["type", "product", "warehouse", "fromLocation", "toLocation", "quantity", "reference", "createdAt"];
    if (tab === "orders") return ["kind", "orderNumber", "status", "createdAt"];
    return ["shipmentNumber", "status", "carrier", "trackingNumber", "createdAt"];
  }, [tab]);

  function cell(row: Record<string, unknown>, key: string): string | number {
    if (key === "product") {
      const product = row.product as Record<string, unknown> | undefined;
      return product ? `${product.name} (${product.sku})` : "";
    }
    if (key === "location") {
      const location = row.location as Record<string, unknown> | undefined;
      const warehouse = location?.warehouse as Record<string, unknown> | undefined;
      return `${warehouse?.name || ""} / ${location?.code || ""}`;
    }
    if (key === "warehouse") {
      const warehouse = row.warehouse as Record<string, unknown> | undefined;
      return String(warehouse?.name || "");
    }
    if (key === "fromLocation" || key === "toLocation") {
      const location = row[key] as Record<string, unknown> | null | undefined;
      return location ? `${String(location.code || "")} ${location.isActive === false ? "(Inactive)" : ""}` : "—";
    }
    if (key === "available") return Number(row.quantity || 0) - Number(row.reserved || 0);
    if (key === "createdAt" && typeof row[key] === "string") {
      return formatDateTime(row[key]);
    }
    return String(row[key] ?? "");
  }

  function exportCsv() {
    const contents = [
      columns.map(csvCell).join(","),
      ...rows.map((row) => columns.map((column) => csvCell(cell(row, column))).join(",")),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([contents], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `smartwms-${tab}-report.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const summaryCards = [
    { label: "Warehouses", value: summary?.warehouses },
    { label: "Products", value: summary?.products },
    { label: "Stock Units", value: summary?.totalUnits },
    { label: "Available Stock", value: summary?.availableUnits },
    { label: "Reserved Stock", value: summary?.reservedUnits },
    { label: "Low Stock SKUs", value: summary?.lowStockItems },
    { label: "Out of Stock", value: summary?.outOfStockItems },
    {
      label: "Inventory Value",
      value: !summary ? undefined : summary.inventoryValue === null ? "Cost data unavailable" : formatCurrency(summary.inventoryValue),
    },
  ];

  function setFilterPageOne(update: () => void) {
    setPage(1);
    update();
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">SmartWMS / Analytics</p>
            <h1 className="flex items-center gap-3 text-2xl font-bold text-slate-900">
              <BarChart3 className="text-blue-600" /> Reports
            </h1>
            <p className="mt-1 text-sm text-slate-500">Reports are calculated from stored warehouse records.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => void load()} aria-label="Refresh reports" className="rounded-lg border px-3 py-2">
              <RefreshCw size={16} />
            </button>
            <button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <Printer size={16} /> Print
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle size={18} />
            {error}
            <button onClick={() => void load()} className="ml-auto underline">Retry</button>
          </div>
        )}

        {loading && <MetricSkeletonGrid count={4} />}<section className={loading ? "hidden" : "grid gap-3 sm:grid-cols-2 xl:grid-cols-4"}>
          {summaryCards.map((card) => (
            <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-500">{card.label}</p>
              <p className="mt-2 text-xl font-bold text-slate-900">{card.value ?? (loading ? "…" : "0")}</p>
              {card.label === "Inventory Value" && summary?.inventoryValue !== null && summary && (
                <p className="mt-1 text-xs text-slate-400">Cost known for {summary.inventoryValueCoverage} units</p>
              )}
            </div>
          ))}
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b p-4">
            {(["inventory", "movements", "orders", "shipments"] as Tab[]).map((item) => (
              <button
                key={item}
                onClick={() => setFilterPageOne(() => setTab(item))}
                className={`rounded-lg px-3 py-2 text-sm font-semibold capitalize ${tab === item ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                {item}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-end">
            <label className="text-xs font-semibold text-slate-500">
              From
              <input type="date" value={from} onChange={(event) => setFilterPageOne(() => setFrom(event.target.value))} className="mt-1 block rounded-lg border px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-semibold text-slate-500">
              To
              <input type="date" value={to} onChange={(event) => setFilterPageOne(() => setTo(event.target.value))} className="mt-1 block rounded-lg border px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-semibold text-slate-500">
              Warehouse
              <select value={warehouseId} onChange={(event) => setFilterPageOne(() => setWarehouseId(event.target.value))} className="mt-1 block rounded-lg border bg-white px-3 py-2 text-sm">
                <option value="">All Warehouses</option>
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>{warehouse.name} ({warehouse.code})</option>
                ))}
              </select>
            </label>
            <button disabled={loading || rows.length === 0} onClick={exportCsv} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-50">
              <Download size={15} /> Export CSV
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>{columns.map((column) => <th key={column} className="px-4 py-3">{column.replace(/[A-Z]/g, (match) => ` ${match.toLowerCase()}`)}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row, index) => (
                  <tr key={String(row.id || index)}>
                    {columns.map((column) => <td key={column} className="max-w-[260px] truncate px-4 py-3">{cell(row, column)}</td>)}
                  </tr>
                ))}
                {!loading && rows.length === 0 && <tr><td colSpan={columns.length} className="p-12 text-center text-slate-500">No records match these filters.</td></tr>}
                <TableSkeletonRows columns={columns.length} active={loading} />
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t p-4 text-sm text-slate-600 sm:flex-row sm:items-center sm:justify-between">
            <p>
              {tab === "orders"
                ? `Showing ${rows.filter((row) => row.kind === "Purchase").length} purchase + ${rows.filter((row) => row.kind === "Sales").length} sales orders (${rows.length} on this page) of ${orderTotals.purchase} purchase + ${orderTotals.sales} sales; page ${page} of ${pageCount}`
                : total === 0
                  ? "No report rows"
                  : `Showing ${Math.min((page - 1) * PAGE_SIZE + 1, total)}–${Math.min(page * PAGE_SIZE, total)} of ${total}`}
            </p>
            <div className="flex items-center gap-2">
              <button disabled={loading || page <= 1} onClick={() => setPage((current) => current - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-50">Previous</button>
              <span>Page {page} of {pageCount}</span>
              <button disabled={loading || page >= pageCount} onClick={() => setPage((current) => current + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-50">Next</button>
            </div>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          {([
            { name: "Purchase Orders", data: summary?.purchaseOrders },
            { name: "Sales Orders", data: summary?.salesOrders },
            { name: "Shipments", data: summary?.shipments },
          ] as Array<{ name: string; data?: Record<string, number> }>).map(({ name, data }) => (
            <div key={name} className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="mb-3 font-semibold">{name}</h2>
              <div className="space-y-2">
                {Object.entries(data || {}).length
                  ? Object.entries(data || {}).map(([status, count]) => (
                    <div key={status} className="flex justify-between text-sm">
                      <span className="text-slate-500">{status.replaceAll("_", " ")}</span>
                      <b>{count}</b>
                    </div>
                  ))
                  : <p className="text-sm text-slate-400">No records yet.</p>}
              </div>
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}
