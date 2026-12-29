"use client";
import { useSystemSettings } from "@/components/system-settings-provider";

import {
  LoadingButton,
  MetricSkeletonGrid,
  TableSkeletonRows,
} from "@/components/loading-system";
import { apiFetch } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/env.validation";
import { useImportModuleRefresh } from "@/lib/import-sync";
import { useStockChangeRefresh } from "@/lib/stock-change";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  CheckCircle2,
  PackageCheck,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
const API = getApiBaseUrl();
type Actor = { id: string; name: string; role: string };
type EligibleLocation = {
  locationId: string;
  code: string;
  warehouseName: string;
  reservedQuantity: string;
  remainingEligibleQuantity: string;
};
type OrderLine = {
  id: string;
  orderedQuantity: string;
  alreadyReservedQuantity: string;
  remainingEligibleQuantity: string;
  product: { id: string; name: string; sku: string };
  reservations: EligibleLocation[];
};
type Order = {
  id: string;
  orderNumber: string;
  status: string;
  warehouseId: string;
  customer: { name: string };
  warehouse: { name: string };
  items: OrderLine[];
};
type Shipment = Record<string, unknown> & {
  id: string;
  shipmentNumber: string;
  status: string;
  fulfillmentRequired?: boolean;
  carrier?: string | null;
  trackingNumber?: string | null;
  salesOrder?: { orderNumber: string; customer?: { name: string } };
  items: Array<{
    id: string;
    quantity: number | string;
    pickedQuantity?: number | string;
    packedQuantity?: number | string;
    salesOrderItem?: { product?: { name: string; sku: string } };
  }>;
  events?: Array<{
    id: string;
    fromStatus?: string | null;
    toStatus: string;
    note?: string | null;
    createdAt: string;
    createdBy?: { name: string } | null;
  }>;
};
type Line = {
  clientId: string;
  salesOrderItemId: string;
  locationId: string;
  quantity: string;
};
export default function ShipmentsPage() {
  const { formatDateTime } = useSystemSettings();
  const [rows, setRows] = useState<Shipment[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [actors, setActors] = useState<Actor[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [operationPending, setOperationPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [show, setShow] = useState(false);
  const [detail, setDetail] = useState<Shipment | null>(null);
  const [orderId, setOrderId] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const nextLineId = useRef(1);
  const [lines, setLines] = useState<Line[]>([
    {
      clientId: "shipment-item-0",
      salesOrderItemId: "",
      locationId: "",
      quantity: "1",
    },
  ]);
  const [packages, setPackages] = useState(1);
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [expected, setExpected] = useState("");
  const [address, setAddress] = useState("");
  const [dispatchId, setDispatchId] = useState("");
  const [fulfillmentKeys, setFulfillmentKeys] = useState<
    Record<string, string>
  >({});
  function createLine(): Line {
    return {
      clientId: `shipment-item-${nextLineId.current++}`,
      salesOrderItemId: "",
      locationId: "",
      quantity: "1",
    };
  }
  const duplicateLineRows = useMemo(() => {
    const firstRowByCombination = new Map<string, number>();
    const duplicates = new Map<string, number>();
    lines.forEach((line, index) => {
      if (!line.salesOrderItemId || !line.locationId) return;
      const combination = JSON.stringify([
        line.salesOrderItemId,
        line.locationId,
      ]);
      const firstRow = firstRowByCombination.get(combination);
      if (firstRow === undefined) firstRowByCombination.set(combination, index);
      else duplicates.set(line.clientId, firstRow + 1);
    });
    return duplicates;
  }, [lines]);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const q = new URLSearchParams({
        search,
        status,
        page: String(page),
        pageSize: "10",
      });
      if (!status) q.delete("status");
      const [s, o, a] = await Promise.all([
        apiFetch(`${API}/shipments?${q}`, { cache: "no-store" }),
        apiFetch(`${API}/shipments/eligible-orders`, { cache: "no-store" }),
        apiFetch(`${API}/shipments/actors`, { cache: "no-store" }),
      ]);
      if (!s.ok || !o.ok || !a.ok)
        throw new Error(
          "Unable to load shipments or eligible reservation data.",
        );
      const [sd, od, ad] = await Promise.all([s.json(), o.json(), a.json()]);
      setRows(sd.data || []);
      setPageCount(sd.pageCount || 1);
      setOrders(od);
      setActors(ad);
      if (!dispatchId && ad.length) setDispatchId(ad[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load shipments.");
    } finally {
      setLoading(false);
    }
  }, [search, status, page, dispatchId]);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);
  useStockChangeRefresh(() => void load());
  useImportModuleRefresh(["shipments"], () => void load());
  function chooseOrder(id: string) {
    setError("");
    setOrderId(id);
    setSelectedOrder(orders.find((order) => order.id === id) || null);
    setLines([createLine()]);
  }
  function reset() {
    setShow(false);
    setOrderId("");
    setSelectedOrder(null);
    setLines([createLine()]);
    setPackages(1);
    setCarrier("");
    setTracking("");
    setExpected("");
    setAddress("");
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (duplicateLineRows.size) return;
    setSaving(true);
    try {
      const r = await apiFetch(`${API}/shipments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salesOrderId: orderId,
          packageCount: packages,
          carrier,
          trackingNumber: tracking,
          expectedDelivery: expected || undefined,
          shippingAddress: address,
          items: lines.map(({ salesOrderItemId, locationId, quantity }) => ({
            salesOrderItemId,
            locationId,
            quantity: Number(quantity),
          })),
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.message || "Unable to create shipment.");
      reset();
      setSuccess("Shipment created and reservation checked.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create shipment.");
    } finally {
      setSaving(false);
    }
  }
  async function fulfill(s: Shipment, mode: "pick" | "pack") {
    if (operationPending) return;
    if (!dispatchId) {
      setError("Select an active operator to record fulfillment.");
      return;
    }
    const keyId = `${mode}:${s.id}`;
    const key = fulfillmentKeys[keyId] || crypto.randomUUID();
    const items = s.items
      .map((item) => {
        const quantity =
          mode === "pick"
            ? Number(item.quantity) - Number(item.pickedQuantity || 0)
            : Number(item.pickedQuantity || 0) -
              Number(item.packedQuantity || 0);
        return { shipmentItemId: item.id, quantity };
      })
      .filter((item) => item.quantity > 0);
    if (!items.length) {
      setError(
        mode === "pick"
          ? "No unpicked quantities remain."
          : "No picked quantities remain to pack.",
      );
      return;
    }
    setOperationPending(keyId);
    setFulfillmentKeys((v) => ({ ...v, [keyId]: key }));
    try {
      const r = await apiFetch(`${API}/shipments/${s.id}/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          createdById: dispatchId,
          idempotencyKey: key,
          items,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || `${mode} failed.`);
      setFulfillmentKeys((v) => {
        const next = { ...v };
        delete next[keyId];
        return next;
      });
      setSuccess(
        `${s.shipmentNumber}: ${mode === "pick" ? "picking" : "packing"} recorded.`,
      );
      await load();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : `${mode} failed. Retry uses the same operation key.`,
      );
    } finally {
      setOperationPending(null);
    }
  }
  async function dispatch(s: Shipment) {
    if (operationPending) return;
    if (!dispatchId) {
      setError("Select an active operator to record dispatch.");
      return;
    }
    if (
      !window.confirm(
        `Dispatch ${s.shipmentNumber}? Reserved stock will be deducted once.`,
      )
    )
      return;
    setOperationPending(`${s.id}:dispatch`);
    try {
      const r = await apiFetch(`${API}/shipments/${s.id}/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ createdById: dispatchId }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || "Dispatch failed.");
      setSuccess(`${s.shipmentNumber} dispatched.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Dispatch failed.");
    } finally {
      setOperationPending(null);
    }
  }
  async function action(s: Shipment, actionName: string) {
    if (operationPending) return;
    setOperationPending(`${s.id}:${actionName}`);
    try {
      const r = await apiFetch(`${API}/shipments/${s.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: actionName }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || "Unable to update shipment.");
      setSuccess(
        `Shipment ${actionName === "transit" ? "marked in transit" : actionName === "deliver" ? "marked delivered" : "cancelled"}.`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Shipment update failed.");
    } finally {
      setOperationPending(null);
    }
  }
  async function view(s: Shipment) {
    const r = await apiFetch(`${API}/shipments/${s.id}`, { cache: "no-store" });
    if (r.ok) setDetail(await r.json());
    else setError("Unable to load shipment history.");
  }
  async function saveTracking(s: Shipment) {
    if (operationPending) return;
    const value = window.prompt(
      "Carrier and tracking number, separated by a comma",
      `${s.carrier || ""}, ${s.trackingNumber || ""}`,
    );
    if (value === null) return;
    const [carrierValue, trackingValue] = value.split(",");
    setOperationPending(`${s.id}:tracking`);
    try {
      const r = await apiFetch(`${API}/shipments/${s.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          carrier: carrierValue?.trim() || null,
          trackingNumber: trackingValue?.trim() || null,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || "Unable to save tracking.");
      setSuccess("Tracking details updated.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update tracking.");
    } finally {
      setOperationPending(null);
    }
  }
  const stat = useMemo(
    () => ({
      total: rows.length,
      pending: rows.filter((x) =>
        ["READY", "PICKING", "PACKED"].includes(x.status),
      ).length,
      transit: rows.filter((x) =>
        ["DISPATCHED", "IN_TRANSIT"].includes(x.status),
      ).length,
      delivered: rows.filter((x) => x.status === "DELIVERED").length,
    }),
    [rows],
  );
  return (
    <main className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col justify-between gap-4 rounded-2xl border bg-white p-5 sm:flex-row sm:items-center">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              SmartWMS / Fulfillment
            </p>
            <h1 className="flex items-center gap-3 text-2xl font-bold">
              <PackageCheck className="text-blue-600" /> Shipments
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Create from confirmed orders, dispatch reserved stock once, and
              track status history.
            </p>
          </div>
          <button
            onClick={() => {
              setError("");
              setShow(true);
            }}
            disabled={!orders.length && !loading}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 font-semibold text-white disabled:opacity-50"
          >
            <Plus size={17} /> Create Shipment
          </button>
        </header>
        {loading && !orders.length && (
          <p role="status" className="text-sm text-slate-500">
            Loading confirmed orders and active reservations…
          </p>
        )}
        {!loading && !orders.length && !error && (
          <p
            role="status"
            className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"
          >
            No confirmed sales order lines have remaining active reservations.
          </p>
        )}
        {error && !show && (
          <div
            role="alert"
            className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            <AlertCircle size={18} />
            {error}
            <button onClick={() => void load()} className="ml-auto underline">
              Retry
            </button>
          </div>
        )}
        {success && (
          <div
            role="status"
            className="flex gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800"
          >
            <CheckCircle2 size={18} />
            {success}
            <button onClick={() => setSuccess("")} className="ml-auto">
              <X size={16} />
            </button>
          </div>
        )}
        <div className="flex flex-col gap-2 rounded-xl border bg-white p-4 sm:flex-row sm:items-center">
          <label className="text-sm font-medium text-slate-600">
            Dispatch operator
            <select
              value={dispatchId}
              onChange={(e) => setDispatchId(e.target.value)}
              className="ml-2 rounded-lg border bg-white px-3 py-2"
            >
              <option value="">Select operator</option>
              {actors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.role})
                </option>
              ))}
            </select>
          </label>
          {!actors.length && (
            <span className="text-xs text-amber-700">
              No active users available; dispatch is disabled until an operator
              account exists.
            </span>
          )}
        </div>
        {loading && <MetricSkeletonGrid count={4} />}
        <section
          className={
            loading ? "hidden" : "grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
          }
        >
          {[
            ["Shipments on page", stat.total],
            ["Ready", stat.pending],
            ["Dispatched / In transit", stat.transit],
            ["Delivered", stat.delivered],
          ].map(([l, v]) => (
            <div key={l} className="rounded-xl border bg-white p-4">
              <p className="text-sm text-slate-500">{l}</p>
              <p className="mt-2 text-2xl font-bold">{v}</p>
            </div>
          ))}
        </section>
        <section className="overflow-hidden rounded-2xl border bg-white">
          <div className="flex flex-col gap-3 border-b p-4 sm:flex-row">
            <input
              aria-label="Search shipments"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Search shipment, order, tracking..."
              className="flex-1 rounded-lg border px-3 py-2.5 text-sm"
            />
            <select
              aria-label="Filter shipment status"
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value);
              }}
              className="rounded-lg border bg-white px-3 py-2.5 text-sm"
            >
              <option value="">All statuses</option>
              {[
                "READY",
                "PICKING",
                "PACKED",
                "DISPATCHED",
                "IN_TRANSIT",
                "DELIVERED",
                "CANCELLED",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <button
              onClick={() => void load()}
              aria-label="Refresh shipments"
              className="rounded border px-3"
            >
              <RefreshCw size={16} />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  {[
                    "Shipment",
                    "Order / Customer",
                    "Packages",
                    "Carrier / Tracking",
                    "Items",
                    "Status",
                    "Actions",
                  ].map((x) => (
                    <th key={x} className="px-4 py-3">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-4 font-mono font-semibold">
                      {s.shipmentNumber}
                    </td>
                    <td className="px-4 py-4">
                      {s.salesOrder?.orderNumber}
                      <p className="text-xs text-slate-500">
                        {s.salesOrder?.customer?.name}
                      </p>
                    </td>
                    <td className="px-4 py-4">{String(s.packageCount || 1)}</td>
                    <td className="px-4 py-4">
                      {s.carrier || "—"}
                      <p className="text-xs text-slate-500">
                        {s.trackingNumber || "No tracking"}
                      </p>
                    </td>
                    <td className="px-4 py-4">{s.items.length}</td>
                    <td className="px-4 py-4">
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">
                        {s.status}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex justify-end gap-1">
                        <button
                          onClick={() => void view(s)}
                          className="rounded border px-2.5 py-2 text-xs"
                        >
                          View
                        </button>
                        {s.status !== "DELIVERED" &&
                          s.status !== "CANCELLED" && (
                            <LoadingButton
                              pending={operationPending === `${s.id}:tracking`}
                              disabled={
                                Boolean(operationPending) &&
                                operationPending !== `${s.id}:tracking`
                              }
                              pendingLabel="Saving tracking…"
                              onClick={() => void saveTracking(s)}
                              className="rounded border px-2.5 py-2 text-xs"
                            >
                              Tracking
                            </LoadingButton>
                          )}
                        {s.fulfillmentRequired &&
                          ["READY", "PICKING"].includes(s.status) && (
                            <LoadingButton
                              pending={operationPending === `pick:${s.id}`}
                              disabled={
                                !dispatchId ||
                                (Boolean(operationPending) &&
                                  operationPending !== `pick:${s.id}`)
                              }
                              pendingLabel="Picking…"
                              onClick={() => void fulfill(s, "pick")}
                              className="rounded border px-2.5 py-2 text-xs disabled:opacity-40"
                            >
                              Pick Remaining
                            </LoadingButton>
                          )}
                        {s.fulfillmentRequired &&
                          ["PICKING", "PACKED"].includes(s.status) && (
                            <LoadingButton
                              pending={operationPending === `pack:${s.id}`}
                              disabled={
                                !dispatchId ||
                                (Boolean(operationPending) &&
                                  operationPending !== `pack:${s.id}`)
                              }
                              pendingLabel="Packing…"
                              onClick={() => void fulfill(s, "pack")}
                              className="rounded border px-2.5 py-2 text-xs disabled:opacity-40"
                            >
                              Pack Picked
                            </LoadingButton>
                          )}
                        {(s.status === "PACKED" ||
                          (s.status === "READY" && !s.fulfillmentRequired)) && (
                          <LoadingButton
                            pending={operationPending === `${s.id}:dispatch`}
                            disabled={
                              !dispatchId ||
                              (Boolean(operationPending) &&
                                operationPending !== `${s.id}:dispatch`)
                            }
                            pendingLabel="Dispatching…"
                            onClick={() => void dispatch(s)}
                            className="rounded border border-blue-200 px-2.5 py-2 text-xs text-blue-700 disabled:opacity-40"
                          >
                            Dispatch
                          </LoadingButton>
                        )}
                        {s.status === "DISPATCHED" && (
                          <LoadingButton
                            pending={operationPending === `${s.id}:transit`}
                            disabled={
                              Boolean(operationPending) &&
                              operationPending !== `${s.id}:transit`
                            }
                            pendingLabel="Updating…"
                            onClick={() => void action(s, "transit")}
                            className="rounded border px-2.5 py-2 text-xs"
                          >
                            In Transit
                          </LoadingButton>
                        )}
                        {["DISPATCHED", "IN_TRANSIT"].includes(s.status) && (
                          <LoadingButton
                            pending={operationPending === `${s.id}:deliver`}
                            disabled={
                              Boolean(operationPending) &&
                              operationPending !== `${s.id}:deliver`
                            }
                            pendingLabel="Updating…"
                            onClick={() => void action(s, "deliver")}
                            className="rounded border px-2.5 py-2 text-xs"
                          >
                            Delivered
                          </LoadingButton>
                        )}
                        {["READY", "PICKING", "PACKED"].includes(s.status) && (
                          <LoadingButton
                            pending={operationPending === `${s.id}:cancel`}
                            disabled={
                              Boolean(operationPending) &&
                              operationPending !== `${s.id}:cancel`
                            }
                            pendingLabel="Cancelling…"
                            onClick={() => void action(s, "cancel")}
                            className="rounded border border-red-100 px-2.5 py-2 text-xs text-red-600"
                          >
                            Cancel
                          </LoadingButton>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!loading && !rows.length && (
                  <tr>
                    <td colSpan={7} className="p-12 text-center text-slate-500">
                      No shipments found. Confirm a sales order with reserved
                      stock first.
                    </td>
                  </tr>
                )}
                <TableSkeletonRows columns={7} active={loading} />
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t p-4 text-sm">
            <span>
              Page {page} of {pageCount}
            </span>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded border px-3 py-2 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                disabled={page >= pageCount}
                onClick={() => setPage((p) => p + 1)}
                className="rounded border px-3 py-2 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>
      {show && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3">
          <form
            onSubmit={create}
            className="my-auto max-h-[95vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
          >
            <div className="sticky top-0 flex items-center justify-between border-b bg-white p-5">
              <div>
                <h2 className="font-bold">Create Shipment</h2>
                <p className="text-sm text-slate-500">
                  Only confirmed orders with valid reservations are eligible.
                </p>
              </div>
              <button
                type="button"
                onClick={reset}
                aria-label="Close"
                className="rounded-lg p-2"
              >
                <X size={18} />
              </button>
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <label className="text-sm font-semibold sm:col-span-2">
                Sales Order
                <select
                  aria-label="Sales Order"
                  required
                  value={orderId}
                  disabled={loading}
                  onChange={(e) => chooseOrder(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 font-normal"
                >
                  <option value="">Choose order</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} · {o.customer.name} · {o.status}
                    </option>
                  ))}
                </select>
                {!loading && !orders.length && (
                  <span className="mt-1 block text-xs font-normal text-slate-500">
                    No confirmed order lines have remaining active reservations.
                  </span>
                )}
              </label>
              {loading && (
                <div
                  role="status"
                  className="sm:col-span-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600"
                >
                  Loading eligible order lines and reservations…
                </div>
              )}
              {!loading && error && (
                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  <span role="alert">{error}</span>
                  <button
                    type="button"
                    onClick={() => void load()}
                    className="rounded border border-red-200 bg-white px-3 py-1.5"
                  >
                    Retry
                  </button>
                </div>
              )}
              <label className="text-sm font-semibold">
                Package count
                <input
                  required
                  type="number"
                  min="1"
                  step="1"
                  value={packages}
                  onChange={(e) => setPackages(Number(e.target.value))}
                  className="mt-1.5 block w-full rounded-lg border px-3 py-2.5 font-normal"
                />
              </label>
              <label className="text-sm font-semibold">
                Carrier
                <input
                  value={carrier}
                  onChange={(e) => setCarrier(e.target.value)}
                  className="mt-1.5 block w-full rounded-lg border px-3 py-2.5 font-normal"
                />
              </label>
              <label className="text-sm font-semibold">
                Tracking number
                <input
                  value={tracking}
                  onChange={(e) => setTracking(e.target.value)}
                  className="mt-1.5 block w-full rounded-lg border px-3 py-2.5 font-normal"
                />
              </label>
              <label className="text-sm font-semibold">
                Expected delivery
                <input
                  type="date"
                  value={expected}
                  onChange={(e) => setExpected(e.target.value)}
                  className="mt-1.5 block w-full rounded-lg border px-3 py-2.5 font-normal"
                />
              </label>
              <label className="text-sm font-semibold sm:col-span-2">
                Shipping address
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1.5 block w-full rounded-lg border px-3 py-2.5 font-normal"
                />
              </label>
              <div className="sm:col-span-2">
                <div className="mb-2 flex justify-between">
                  <h3 className="font-semibold">Items</h3>
                  <button
                    type="button"
                    disabled={!selectedOrder}
                    onClick={() => {
                      setError("");
                      setLines((a) => [...a, createLine()]);
                    }}
                    className="rounded border px-3 py-2 text-sm disabled:opacity-40"
                  >
                    Add Item
                  </button>
                </div>
                {!!selectedOrder && !selectedOrder.items.length && (
                  <p className="mb-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                    This order has no lines with eligible reserved quantity.
                  </p>
                )}
                {lines.map((line, i) => {
                  const item = selectedOrder?.items.find(
                    (x) => x.id === line.salesOrderItemId,
                  );
                  const locationsFor = item?.reservations || [];
                  const selectedLocation = locationsFor.find(
                    (location) => location.locationId === line.locationId,
                  );
                  return (
                    <div
                      key={line.clientId}
                      className="mb-3 grid gap-3 rounded-lg border p-3 sm:grid-cols-[2fr_1.5fr_1fr_auto]"
                    >
                      <select
                        aria-label={`Order line ${i + 1}`}
                        aria-describedby={
                          item ? `shipment-line-${i}-summary` : undefined
                        }
                        required
                        value={line.salesOrderItemId}
                        onChange={(e) => {
                          setError("");
                          setLines((a) =>
                            a.map((x) =>
                              x.clientId === line.clientId
                                ? {
                                    ...x,
                                    salesOrderItemId: e.target.value,
                                    locationId:
                                      selectedOrder?.items.find(
                                        (orderLine) =>
                                          orderLine.id === e.target.value,
                                      )?.reservations.length === 1
                                        ? selectedOrder.items.find(
                                            (orderLine) =>
                                              orderLine.id === e.target.value,
                                          )?.reservations[0].locationId || ""
                                        : "",
                                  }
                                : x,
                            ),
                          );
                        }}
                        className="min-w-0 rounded-lg border bg-white px-3 py-2.5 text-sm"
                      >
                        <option value="">Choose order line</option>
                        {selectedOrder?.items.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.product.name} · {x.product.sku} · ordered{" "}
                            {x.orderedQuantity} · reserved{" "}
                            {x.alreadyReservedQuantity} · eligible{" "}
                            {x.remainingEligibleQuantity}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={`Reserved location ${i + 1}`}
                        aria-describedby={
                          item ? `shipment-line-${i}-summary` : undefined
                        }
                        required
                        disabled={!item || !locationsFor.length}
                        value={line.locationId}
                        onChange={(e) => {
                          setError("");
                          setLines((a) =>
                            a.map((x) =>
                              x.clientId === line.clientId
                                ? { ...x, locationId: e.target.value }
                                : x,
                            ),
                          );
                        }}
                        className="min-w-0 rounded-lg border bg-white px-3 py-2.5 text-sm disabled:bg-slate-100"
                      >
                        <option value="">
                          {item
                            ? "Choose reserved location"
                            : "Choose an order line first"}
                        </option>
                        {locationsFor.map((location) => (
                          <option
                            key={location.locationId}
                            value={location.locationId}
                          >
                            {location.warehouseName} · {location.code} ·
                            reserved {location.reservedQuantity} · remaining{" "}
                            {location.remainingEligibleQuantity}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label={`Shipment quantity ${i + 1}`}
                        aria-describedby={
                          item ? `shipment-line-${i}-summary` : undefined
                        }
                        required
                        type="number"
                        min="0.001"
                        step="0.001"
                        max={selectedLocation?.remainingEligibleQuantity}
                        value={line.quantity}
                        onChange={(e) => {
                          setError("");
                          setLines((a) =>
                            a.map((x) =>
                              x.clientId === line.clientId
                                ? { ...x, quantity: e.target.value }
                                : x,
                            ),
                          );
                        }}
                        className="min-w-0 rounded-lg border px-3 py-2.5 text-sm disabled:bg-slate-100"
                        disabled={!selectedLocation}
                      />
                      <button
                        type="button"
                        disabled={lines.length === 1}
                        onClick={() => {
                          setError("");
                          setLines((a) =>
                            a.filter((x) => x.clientId !== line.clientId),
                          );
                        }}
                        aria-label="Remove item"
                        className="rounded-lg border px-2 disabled:opacity-40"
                      >
                        <X size={15} />
                      </button>
                      {item && (
                        <p
                          id={`shipment-line-${i}-summary`}
                          className="text-xs text-slate-500 sm:col-span-4"
                        >
                          {item.product.name} ({item.product.sku}) · ordered{" "}
                          {item.orderedQuantity} · already reserved{" "}
                          {item.alreadyReservedQuantity} · remaining eligible{" "}
                          {item.remainingEligibleQuantity}
                          {selectedLocation &&
                            ` · ${selectedLocation.warehouseName} ${selectedLocation.code}: ${selectedLocation.remainingEligibleQuantity} reserved quantity remaining`}
                        </p>
                      )}
                      {duplicateLineRows.has(line.clientId) && (
                        <p
                          role="alert"
                          className="text-xs text-red-700 sm:col-span-4"
                        >
                          This item duplicates item{" "}
                          {duplicateLineRows.get(line.clientId)}. Choose a
                          different reserved location or remove one of the
                          items.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t bg-slate-50 p-4">
              <button
                type="button"
                onClick={reset}
                className="rounded border bg-white px-4 py-2.5"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                pending={saving}
                pendingLabel="Creating shipment…"
                disabled={!selectedOrder}
                className="inline-flex items-center gap-2 rounded bg-blue-600 px-4 py-2.5 font-semibold text-white disabled:opacity-40"
              >
                Create Shipment
              </LoadingButton>
            </div>
          </form>
        </div>
      )}
      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDetail(null);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5">
            <div className="flex justify-between">
              <h2 className="font-bold">
                {detail.shipmentNumber} · {detail.status}
              </h2>
              <button onClick={() => setDetail(null)} aria-label="Close">
                <X />
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-500">
              {detail.salesOrder?.orderNumber} ·{" "}
              {detail.salesOrder?.customer?.name}
            </p>
            <h3 className="mt-5 font-semibold">Status history</h3>
            <ol className="mt-2 space-y-3">
              {detail.events?.map((ev) => (
                <li key={ev.id} className="border-l-2 border-blue-200 pl-3">
                  <p className="text-sm font-medium">
                    {ev.fromStatus ? `${ev.fromStatus} → ` : ""}
                    {ev.toStatus}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDateTime(ev.createdAt)} ·{" "}
                    {ev.createdBy?.name || "System"} · {ev.note || ""}
                  </p>
                </li>
              ))}
            </ol>
            <h3 className="mt-5 font-semibold">Shipment items</h3>
            {detail.items.map((i) => (
              <p key={i.id} className="border-b py-2 text-sm">
                {i.salesOrderItem?.product?.name} · {i.quantity}
              </p>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
