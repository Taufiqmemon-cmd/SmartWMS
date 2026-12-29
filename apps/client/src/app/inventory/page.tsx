"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  Boxes,
  CheckCircle2,
  Download,
  RefreshCw,
  Search,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import { useAuthSession } from "@/components/auth-boundary";
import {
  LoadingButton,
  MetricSkeletonGrid,
  TableSkeletonRows,
} from "@/components/loading-system";
import { useSystemSettings } from "@/components/system-settings-provider";
import { apiFetch } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/env.validation";
import { useImportModuleRefresh } from "@/lib/import-sync";

function apiBase() {
  const configured = getApiBaseUrl();
  if (typeof window === "undefined") return configured;
  try {
    const url = new URL(configured);
    if (
      ["localhost", "127.0.0.1", "::1"].includes(url.hostname) &&
      !["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)
    ) {
      return `${window.location.protocol}//${window.location.hostname}:${url.port || "4001"}`;
    }
  } catch {}
  return configured;
}

type Choice = { id: string; name: string; code?: string };
type Product = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  minimumStock?: string | number | null;
  costPrice?: string | number | null;
};
type Location = {
  id: string;
  code: string;
  warehouseId: string;
  isActive: boolean;
  warehouse: Choice;
};
type Row = {
  id: string;
  quantity: string | number;
  reserved: string | number;
  updatedAt: string;
  product: Product;
  location: Location;
  available?: string | number;
  status?: "OUT_OF_STOCK" | "LOW_STOCK" | "AT_MINIMUM" | "ABOVE_MINIMUM";
};
type Summary = {
  totalSkus: number;
  totalStockUnits: number | string;
  availableStock: number | string;
  reservedStock: number | string;
  lowStockItems: number;
  outOfStockItems: number;
  inventoryValue: number | string | null;
  knownCostSubtotal: number | string | null;
  valuedUnits: number;
  unvaluedUnits: number;
  unvaluedProducts: number;
};
type Movement = {
  id: string;
  type: string;
  quantity: string | number;
  reference?: string | null;
  note?: string | null;
  createdAt: string;
  operationKey?: string | null;
  fromLocation?: { code: string } | null;
  toLocation?: { code: string } | null;
  createdBy?: { name: string };
};
type SortBy =
  | "productName"
  | "sku"
  | "warehouse"
  | "location"
  | "quantity"
  | "reserved"
  | "available"
  | "minimumStock"
  | "updatedAt";

function formatQuantity(value: number | string) {
  const quantity = Number(value);
  return Number.isFinite(quantity)
    ? quantity.toLocaleString(undefined, { maximumFractionDigits: 3 })
    : "—";
}

function missingCostMessage(productCount: number, unitCount: number) {
  return `${formatQuantity(productCount)} stocked ${productCount === 1 ? "product has" : "products have"} ${formatQuantity(unitCount)} ${unitCount === 1 ? "unit" : "units"} without a usable cost source.`;
}

const sortOptions: Array<{ value: SortBy; label: string }> = [
  { value: "productName", label: "Product name" },
  { value: "sku", label: "SKU" },
  { value: "warehouse", label: "Warehouse" },
  { value: "location", label: "Location" },
  { value: "quantity", label: "On-hand quantity" },
  { value: "reserved", label: "Reserved quantity" },
  { value: "available", label: "Available quantity" },
  { value: "minimumStock", label: "Minimum stock" },
  { value: "updatedAt", label: "Last updated" },
];
const filterControlClass =
  "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";

function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      if (cell) throw new Error("Unexpected quote in CSV.");
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error("CSV has an unclosed quoted value.");
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  if (rows.length < 2) throw new Error("CSV must include a header and at least one row.");
  const width = rows[0].length;
  if (rows.some((current, index) => index > 0 && current.length !== width)) {
    throw new Error("CSV rows must all have the same number of columns.");
  }
  return rows;
}

function decodeLocation(raw: string): string {
  let value = raw.trim();
  try {
    const url = new URL(value);
    value =
      url.searchParams.get("locationCode") ||
      url.searchParams.get("location") ||
      url.pathname.split("/").filter(Boolean).at(-1) ||
      value;
  } catch {}
  const match = value.match(/^(?:SMARTWMS:)?LOCATION:(.+)$/i);
  return (match?.[1] || value).trim();
}

type ScannerProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  scanText: string;
  setScanText: (value: string) => void;
  scanError: string;
  setScanError: (value: string) => void;
  scanning: boolean;
  setScanning: (value: boolean) => void;
  onClose: () => void;
  onResolve: (value: string) => Promise<void>;
};

function ScannerDialog({
  videoRef,
  scanText,
  setScanText,
  scanError,
  setScanError,
  scanning,
  setScanning,
  onClose,
  onResolve,
}: ScannerProps) {
  useEffect(() => {
    if (!scanning) return;
    const video = videoRef.current;
    let stream: MediaStream | undefined;
    let frame = 0;
    let active = true;
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera requires HTTPS or localhost. Use manual location code entry.");
        }
        const detectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (options: { formats: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
            };
          }
        ).BarcodeDetector;
        if (!detectorCtor) {
          throw new Error("This browser does not support built-in QR scanning.");
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        const detector = new detectorCtor({ formats: ["qr_code"] });
        const tick = async () => {
          if (!active || !video) return;
          try {
            const found = await detector.detect(video);
            if (found[0]?.rawValue) {
              setScanning(false);
              await onResolve(found[0].rawValue).catch((error) =>
                setScanError(error instanceof Error ? error.message : "Could not resolve location."),
              );
              return;
            }
          } catch {}
          frame = requestAnimationFrame(() => void tick());
        };
        frame = requestAnimationFrame(() => void tick());
      } catch (error) {
        setScanError(error instanceof Error ? error.message : "Camera could not be started.");
      }
    };
    void start();
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      if (video) video.srcObject = null;
    };
  }, [scanning, videoRef, onResolve, setScanError, setScanning]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 p-3">
      <section className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b p-5">
          <div>
            <h2 className="font-bold">Scan location QR</h2>
            <p className="text-sm text-slate-500">Scan a SmartWMS location label or enter a location code.</p>
          </div>
          <button onClick={onClose} aria-label="Close scanner"><X /></button>
        </header>
        <div className="space-y-4 p-5">
          <div className="overflow-hidden rounded-xl bg-slate-950">
            <video ref={videoRef} muted playsInline className="aspect-video w-full object-cover" />
            <div className="flex justify-center p-3">
              <button
                onClick={() => {
                  setScanError("");
                  setScanning(!scanning);
                }}
                className="inline-flex min-h-10 items-center rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white"
              >
                {scanning ? "Stop camera" : "Start camera"}
              </button>
            </div>
          </div>
          <label className="block text-sm font-semibold">
            Location code / QR text
            <input
              value={scanText}
              onChange={(event) => setScanText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void onResolve(scanText).catch((error) =>
                    setScanError(error instanceof Error ? error.message : "Location not found."),
                  );
                }
              }}
              placeholder="LOC-A-01 or SMARTWMS:LOCATION:LOC-A-01"
              className="mt-1.5 w-full rounded-lg border px-3 py-2.5 font-normal"
            />
          </label>
          {scanError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{scanError}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t bg-slate-50 p-4">
          <button onClick={onClose} className="rounded-lg border bg-white px-4 py-2.5">Close</button>
          <button
            disabled={!scanText.trim()}
            onClick={() => void onResolve(scanText).catch((error) =>
              setScanError(error instanceof Error ? error.message : "Location not found."),
            )}
            className="rounded-lg bg-emerald-700 px-4 py-2.5 font-semibold text-white disabled:opacity-40"
          >
            Find location
          </button>
        </footer>
      </section>
    </div>
  );
}

export default function InventoryPage() {
  const { user } = useAuthSession();
  const { formatCurrency, formatDate, formatDateTime } = useSystemSettings();
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState<Summary>({
    totalSkus: 0,
    totalStockUnits: 0,
    availableStock: 0,
    reservedStock: 0,
    lowStockItems: 0,
    outOfStockItems: 0,
    inventoryValue: null,
    knownCostSubtotal: null,
    valuedUnits: 0,
    unvaluedUnits: 0,
    unvaluedProducts: 0,
  });
  const [summaryLoaded, setSummaryLoaded] = useState(false);
  const [warehouses, setWarehouses] = useState<Choice[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [status, setStatus] = useState("");
  const [sortBy, setSortBy] = useState<SortBy>("productName");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [show, setShow] = useState<"add" | "adjust" | "transfer" | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [importRows, setImportRows] = useState<Array<{
    sku: string;
    warehouseCode: string;
    locationCode: string;
    quantity: number;
    reason: string;
  }>>([]);
  const [importFile, setImportFile] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const [scanText, setScanText] = useState("");
  const [scanError, setScanError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [detail, setDetail] = useState<Row | null>(null);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [movementPage, setMovementPage] = useState(1);
  const [movementPageCount, setMovementPageCount] = useState(1);
  const [movementTotal, setMovementTotal] = useState(0);
  const [productId, setProductId] = useState("");
  const [fromLocationId, setFromLocationId] = useState("");
  const [toLocationId, setToLocationId] = useState("");
  const [direction, setDirection] = useState<"increase" | "decrease">("increase");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [operationKey, setOperationKey] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const requestIdRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const referenceDataLoadedRef = useRef(false);

  const canMutate = ["ADMIN", "MANAGER", "SUPERVISOR", "OPERATOR"].includes(user?.role ?? "");

  const load = useCallback(async (refreshAll = false) => {
    const requestId = ++requestIdRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const loadReferenceData = refreshAll || !referenceDataLoadedRef.current;
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({
        search,
        page: String(page),
        pageSize: "20",
        sortBy,
        sortDirection,
        ...(warehouseId ? { warehouseId } : {}),
        ...(locationId ? { locationId } : {}),
        ...(status ? { status } : {}),
      });
      const requests = [
        apiFetch(`${apiBase()}/inventory?${query}`, {
          cache: "no-store",
          signal: controller.signal,
        }),
      ];
      if (loadReferenceData) {
        requests.push(
          apiFetch(`${apiBase()}/inventory/summary`, {
            cache: "no-store",
            signal: controller.signal,
          }),
          apiFetch(`${apiBase()}/warehouses`, {
            cache: "no-store",
            signal: controller.signal,
          }),
          apiFetch(`${apiBase()}/locations?pageSize=200`, {
            cache: "no-store",
            signal: controller.signal,
          }),
          apiFetch(`${apiBase()}/products`, {
            cache: "no-store",
            signal: controller.signal,
          }),
        );
      }
      const responses = await Promise.all(requests);
      if (responses.some((response) => !response.ok)) {
        throw new Error("Unable to load inventory data.");
      }
      const [inventoryData, ...referenceData] = await Promise.all(
        responses.map((response) => response.json()),
      );
      if (requestId !== requestIdRef.current || controller.signal.aborted) return;
      setRows(inventoryData.data || []);
      setPageCount(inventoryData.pageCount || 1);
      if (loadReferenceData) {
        const [summaryData, warehouseData, locationData, productData] = referenceData;
        setSummary(summaryData);
        setSummaryLoaded(true);
        setWarehouses(warehouseData);
        setLocations((locationData.data || []).filter((item: Location) => item.isActive));
        setProducts(productData);
        referenceDataLoadedRef.current = true;
      }
    } catch (caught) {
      if (controller.signal.aborted || requestId !== requestIdRef.current) return;
      setError(caught instanceof Error ? caught.message : "Unable to load inventory.");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [search, warehouseId, locationId, status, page, sortBy, sortDirection]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, search]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  useImportModuleRefresh(["inventory"], () => void load(true));

  const availableLocations = useMemo(
    () => locations.filter((item) => !warehouseId || item.warehouseId === warehouseId),
    [locations, warehouseId],
  );

  const resolveScannedLocation = useCallback(
    async (value: string) => {
      const code = decodeLocation(value);
      let found = locations.find(
        (item) =>
          item.code.toLowerCase() === code.toLowerCase() ||
          item.id === code,
      );
      if (!found) {
        const response = await apiFetch(
          `${apiBase()}/locations?search=${encodeURIComponent(code)}&pageSize=100`,
          { cache: "no-store" },
        );
        if (response.ok) {
          const data = await response.json();
          found = (data.data || []).find(
            (item: Location) =>
              item.code.toLowerCase() === code.toLowerCase() ||
              item.id === code,
          );
        }
      }
      if (!found) throw new Error(`No active location matched: ${code}`);
      setWarehouseId(found.warehouseId);
      setLocationId(found.id);
      setSearch("");
      setPage(1);
      setShowScanner(false);
      setSuccess(`Inventory filtered to location ${found.code}.`);
    },
    [locations],
  );

  function reset() {
    setShow(null);
    setOperationKey("");
    setProductId("");
    setFromLocationId("");
    setToLocationId("");
    setDirection("increase");
    setQuantity("1");
    setReason("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!show || !user?.id) return;
    const confirmed = window.confirm(
      show === "transfer"
        ? "Confirm this stock transfer?"
        : show === "add"
          ? "Confirm adding stock?"
          : "Confirm this stock adjustment?",
    );
    if (!confirmed) return;
    setSaving(true);
    setError("");
    try {
      const payload =
        show === "adjust" || show === "add"
          ? {
              productId,
              locationId: fromLocationId,
              createdById: user.id,
              operationKey,
              direction: show === "add" ? "increase" : direction,
              quantity: Number(quantity),
              reason,
            }
          : {
              productId,
              fromLocationId,
              toLocationId,
              createdById: user.id,
              operationKey,
              quantity: Number(quantity),
              note: reason,
            };
      const response = await apiFetch(
        `${apiBase()}/inventory/${show === "add" ? "adjust" : show}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Stock operation failed.");
      reset();
      setSuccess(
        show === "transfer"
          ? "Transfer posted transactionally."
          : show === "add"
            ? "Stock added and movement recorded."
            : "Adjustment posted with movement history.",
      );
      await load(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Stock operation failed.");
    } finally {
      setSaving(false);
    }
  }

  async function view(row: Row, requestedPage = 1) {
    try {
      const response = await apiFetch(
        `${apiBase()}/inventory/${row.id}?movementPage=${requestedPage}&movementPageSize=20`,
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error("Unable to load stock history.");
      const data = await response.json();
      setDetail(row);
      setMovements(data.product.movements || []);
      setMovementPage(data.movementPage || requestedPage);
      setMovementPageCount(data.movementPageCount || 1);
      setMovementTotal(data.movementTotal || 0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load stock history.");
    }
  }

  function exportCsv() {
    const columns = [
      "sku",
      "product",
      "warehouse",
      "location",
      "quantity",
      "reserved",
      "available",
      "unit",
      "updatedAt",
    ];
    const quote = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csv = [
      columns.map(quote).join(","),
      ...rows.map((row) =>
        [
          row.product.sku,
          row.product.name,
          row.location.warehouse.name,
          row.location.code,
          row.quantity,
          row.reserved,
          Number(row.quantity) - Number(row.reserved),
          row.product.unit,
          row.updatedAt,
        ].map(quote).join(","),
      ),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "smartwms-inventory.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 pb-24 sm:p-6 sm:pb-8 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              SmartWMS / Operations
            </p>
            <h1 className="flex items-center gap-3 text-2xl font-bold">
              <Boxes className="text-emerald-700" /> Inventory
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Live balances by product and location. Every adjustment and transfer records a movement.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canMutate && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setOperationKey(crypto.randomUUID());
                    setShow("adjust");
                  }}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                >
                  <Wrench size={16} />Adjust Stock
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOperationKey(crypto.randomUUID());
                    setShow("transfer");
                  }}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-800 px-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                >
                  <ArrowLeftRight size={16} />Transfer Stock
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void load(true)}
              aria-label="Refresh inventory"
              disabled={loading}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-wait disabled:opacity-50"
            >
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle size={18} />
            {error}
            <button onClick={() => void load(true)} className="ml-auto underline">Retry</button>
          </div>
        )}
        {success && (
          <div role="status" className="flex gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
            <CheckCircle2 size={18} />
            {success}
            <button onClick={() => setSuccess("")} className="ml-auto"><X size={16} /></button>
          </div>
        )}

        {!summaryLoaded && loading && <MetricSkeletonGrid count={7} />}
        <section className={summaryLoaded ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-4" : "hidden"}>
          {[
            { label: "Total SKUs", value: summary.totalSkus },
            { label: "Total Stock Units", value: formatQuantity(summary.totalStockUnits) },
            { label: "Available Stock", value: formatQuantity(summary.availableStock) },
            { label: "Reserved Stock", value: formatQuantity(summary.reservedStock) },
            { label: "Low Stock Items", value: summary.lowStockItems },
            { label: "Out of Stock Items", value: summary.outOfStockItems },
            {
              label: summary.inventoryValue === null && summary.knownCostSubtotal !== null
                ? "Known-cost subtotal"
                : "Inventory Value",
              value: summary.inventoryValue !== null
                ? formatCurrency(summary.inventoryValue)
                : summary.knownCostSubtotal !== null
                  ? formatCurrency(summary.knownCostSubtotal)
                  : "Cost data unavailable",
            },
          ].map((item) => (
            <div
              key={item.label}
              className={`min-h-[7.25rem] rounded-xl border p-4 shadow-sm ${
                item.label === "Known-cost subtotal" || (item.label === "Inventory Value" && summary.inventoryValue === null)
                  ? "border-amber-200 bg-amber-50/50"
                  : "border-slate-200 bg-white"
              }`}
            >
              <p className="text-sm text-slate-500">{item.label}</p>
              <p className="mt-2 text-xl font-bold">{item.value}</p>
              {item.label === "Inventory Value" && summary.inventoryValue !== null && summary.valuedUnits > 0 && (
                <p className="mt-1 text-xs text-slate-400">
                  Cost recorded for {formatQuantity(summary.valuedUnits)} units
                </p>
              )}
              {item.label === "Inventory Value" && summary.inventoryValue !== null && summary.valuedUnits === 0 && (
                <p className="mt-1 text-xs text-slate-400">No stock on hand to value</p>
              )}
              {(item.label === "Known-cost subtotal" || (item.label === "Inventory Value" && summary.inventoryValue === null)) && (
                <p
                  role="note"
                  title="Complete valuation requires a valid product unit cost or receipt cost for every on-hand unit."
                  className="mt-1 text-xs leading-4 text-amber-900"
                >
                  {summary.valuedUnits > 0 && `Costed ${formatQuantity(summary.valuedUnits)} units. `}
                  {missingCostMessage(summary.unvaluedProducts, summary.unvaluedUnits)}
                </p>
              )}
            </div>
          ))}
        </section>

        <section className="overflow-hidden rounded-2xl border bg-white">
          <div className="grid gap-3 border-b border-slate-200 p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto_auto]">
            <label className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                aria-label="Search inventory"
                value={search}
                onChange={(event) => {
                  setPage(1);
                  setSearch(event.target.value);
                }}
                placeholder="Search product, SKU, location..."
                className="min-h-11 w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              />
            </label>
            <select
              aria-label="Filter warehouse"
              value={warehouseId}
              onChange={(event) => {
                setPage(1);
                setWarehouseId(event.target.value);
                setLocationId("");
              }}
              className={filterControlClass}
            >
              <option value="">All warehouses</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
              ))}
            </select>
            <select
              aria-label="Filter location"
              value={locationId}
              onChange={(event) => {
                setPage(1);
                setLocationId(event.target.value);
              }}
              className={filterControlClass}
            >
              <option value="">All locations</option>
              {availableLocations.map((location) => (
                <option key={location.id} value={location.id}>{location.code}</option>
              ))}
            </select>
            <select
              aria-label="Filter stock status"
              value={status}
              onChange={(event) => {
                setPage(1);
                setStatus(event.target.value);
              }}
              className={filterControlClass}
            >
              <option value="">All stock</option>
              <option value="low">Low stock</option>
              <option value="out">Out of stock</option>
            </select>
            <select
              aria-label="Sort inventory"
              value={sortBy}
              onChange={(event) => {
                setPage(1);
                setSortBy(event.target.value as SortBy);
              }}
              className={filterControlClass}
            >
              {sortOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <button
              type="button"
              aria-label={`Sort ${sortDirection === "asc" ? "descending" : "ascending"}`}
              onClick={() => {
                setPage(1);
                setSortDirection((current) => current === "asc" ? "desc" : "asc");
              }}
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm transition-colors hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              {sortDirection === "asc" ? "Asc" : "Desc"}
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm transition-colors hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              <Download size={15} />CSV
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  {[
                    "SKU / Product",
                    "Warehouse / Location",
                    "Available",
                    "Reserved",
                    "Total",
                    "Minimum",
                    "Unit Cost",
                    "Last Updated",
                    "Status",
                    "Actions",
                  ].map((column) => <th key={column} className="px-4 py-3">{column}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-semibold">{row.product.name}</p>
                      <p className="font-mono text-xs text-slate-500">{row.product.sku}</p>
                    </td>
                    <td className="px-4 py-3">
                      {row.location.warehouse.name}
                      <p className="text-xs text-slate-500">{row.location.code}</p>
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      {(Number(row.quantity) - Number(row.reserved)).toLocaleString()} {row.product.unit}
                    </td>
                    <td className="px-4 py-3">
                      {Number(row.reserved).toLocaleString()} {row.product.unit}
                    </td>
                    <td className="px-4 py-3">
                      {Number(row.quantity).toLocaleString()} {row.product.unit}
                    </td>
                    <td className="px-4 py-3">{row.product.minimumStock ?? "—"}</td>
                    <td className="px-4 py-3">
                      {row.product.costPrice === null || row.product.costPrice === undefined
                        ? <span className="font-medium text-amber-700" title="No product unit cost is configured">No master cost</span>
                        : formatCurrency(row.product.costPrice)}
                    </td>
                    <td className="px-4 py-3">{formatDate(row.updatedAt)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          row.status === "OUT_OF_STOCK"
                            ? "bg-red-50 text-red-700"
                            : row.status === "LOW_STOCK"
                              ? "bg-amber-50 text-amber-800"
                              : row.status === "AT_MINIMUM"
                                ? "bg-blue-50 text-blue-700"
                                : "bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        {row.status?.replaceAll("_", " ") || "Unknown"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <button onClick={() => void view(row)} className="rounded border px-3 py-2 text-xs">
                        View History
                      </button>
                    </td>
                  </tr>
                ))}
                {!loading && rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="p-12 text-center text-slate-500">
                      No stock balances found.
                    </td>
                  </tr>
                )}
                <TableSkeletonRows columns={10} active={loading} />
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t p-4 text-sm">
            <span>Page {page} of {pageCount}</span>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} className="rounded border px-3 py-2 disabled:opacity-40">
                Previous
              </button>
              <button disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)} className="rounded border px-3 py-2 disabled:opacity-40">
                Next
              </button>
            </div>
          </div>
        </section>
      </div>

      {showImport && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3">
          <section className="my-auto w-full max-w-2xl rounded-2xl bg-white shadow-2xl">
            <header className="flex items-center justify-between border-b p-5">
              <div>
                <h2 className="font-bold">Upload inventory CSV</h2>
                <p className="text-sm text-slate-500">Adds quantities and creates movement records.</p>
              </div>
              <button onClick={() => setShowImport(false)} aria-label="Close"><X /></button>
            </header>
            <div className="space-y-4 p-5">
              <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                Required columns: <code>sku,warehouseCode,locationCode,quantity,reason</code>.
              </p>
              <button
                type="button"
                onClick={() => {
                  const anchor = document.createElement("a");
                  anchor.href = URL.createObjectURL(
                    new Blob(["sku,warehouseCode,locationCode,quantity,reason\r\n"], {
                      type: "text/csv;charset=utf-8",
                    }),
                  );
                  anchor.download = "smartwms-inventory-template.csv";
                  anchor.click();
                  URL.revokeObjectURL(anchor.href);
                }}
                className="rounded-lg border px-3 py-2 text-sm"
              >
                Download CSV template
              </button>
              <input
                type="file"
                accept=".csv,text/csv"
                aria-label="Choose inventory CSV"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setImportFile(file.name);
                  setError("");
                  try {
                    const records = parseCsv(await file.text());
                    const header = records.shift()?.map((value) => value.trim().toLowerCase()) || [];
                    const required = ["sku", "warehousecode", "locationcode", "quantity", "reason"];
                    if (required.some((key) => !header.includes(key))) {
                      throw new Error("CSV header must include sku, warehouseCode, locationCode, quantity, reason.");
                    }
                    const parsed = records
                      .filter((record) => record.some((value) => value.trim()))
                      .map((record, index) => {
                        const at = (key: string) => record[header.indexOf(key)]?.trim() || "";
                        const parsedQuantity = Number(at("quantity"));
                        if (
                          !at("sku") ||
                          !at("warehousecode") ||
                          !at("locationcode") ||
                          !at("reason") ||
                          !Number.isFinite(parsedQuantity) ||
                          parsedQuantity <= 0
                        ) {
                          throw new Error(`Invalid required value at data row ${index + 2}.`);
                        }
                        return {
                          sku: at("sku"),
                          warehouseCode: at("warehousecode"),
                          locationCode: at("locationcode"),
                          quantity: parsedQuantity,
                          reason: at("reason"),
                        };
                      });
                    if (!parsed.length || parsed.length > 100) {
                      throw new Error("Choose a CSV with 1 to 100 valid data rows.");
                    }
                    setImportRows(parsed);
                  } catch (caught) {
                    setImportRows([]);
                    setError(caught instanceof Error ? caught.message : "Could not read this CSV.");
                  }
                }}
                className="block w-full rounded-lg border p-3 text-sm"
              />
              {importFile && (
                <div className="rounded-lg border border-emerald-100 bg-emerald-50/50 p-3 text-sm">
                  <b>{importFile}</b>
                  <span className="ml-2 text-slate-600">{importRows.length} validated rows</span>
                </div>
              )}
              {importRows.length > 0 && (
                <div className="max-h-52 overflow-auto rounded-lg border">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50">
                      <tr>
                        {["SKU", "Warehouse", "Location", "Qty", "Reason"].map((column) => (
                          <th key={column} className="p-2">{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {importRows.slice(0, 8).map((row, index) => (
                        <tr key={index} className="border-t">
                          <td className="p-2">{row.sku}</td>
                          <td className="p-2">{row.warehouseCode}</td>
                          <td className="p-2">{row.locationCode}</td>
                          <td className="p-2">{row.quantity}</td>
                          <td className="p-2">{row.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {importRows.length > 8 && (
                    <p className="p-2 text-xs text-slate-500">
                      Showing first 8 of {importRows.length} rows
                    </p>
                  )}
                </div>
              )}
            </div>
            <footer className="flex justify-end gap-2 border-t bg-slate-50 p-4">
              <button onClick={() => setShowImport(false)} className="rounded-lg border bg-white px-4 py-2.5">Cancel</button>
              <LoadingButton
                pending={importBusy}
                pendingLabel="Importing rows…"
                disabled={!importRows.length}
                onClick={async () => {
                  if (!window.confirm(`Import ${importRows.length} validated inventory rows?`)) return;
                  setImportBusy(true);
                  setError("");
                  try {
                    const bytes = new TextEncoder().encode(JSON.stringify(importRows));
                    const digest = await crypto.subtle.digest("SHA-256", bytes);
                    const fileHash = Array.from(new Uint8Array(digest))
                      .map((value) => value.toString(16).padStart(2, "0"))
                      .join("");
                    const response = await apiFetch(`${apiBase()}/inventory/import`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ fileHash, rows: importRows }),
                    });
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.message || "CSV import failed.");
                    setSuccess(
                      `CSV imported: ${data.imported} rows added${data.alreadyProcessed ? `, ${data.alreadyProcessed} already processed` : ""}.`,
                    );
                    setShowImport(false);
                    setImportRows([]);
                    await load(true);
                  } catch (caught) {
                    setError(caught instanceof Error ? caught.message : "CSV import failed.");
                  } finally {
                    setImportBusy(false);
                  }
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 font-semibold text-white disabled:opacity-40"
              >
                <Upload size={16} />Import rows
              </LoadingButton>
            </footer>
          </section>
        </div>
      )}

      {showScanner && (
        <ScannerDialog
          videoRef={videoRef}
          scanText={scanText}
          setScanText={setScanText}
          scanError={scanError}
          setScanError={setScanError}
          scanning={scanning}
          setScanning={setScanning}
          onClose={() => setShowScanner(false)}
          onResolve={resolveScannedLocation}
        />
      )}

      {show && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3">
          <form onSubmit={submit} className="my-auto w-full max-w-xl rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b p-5">
              <div>
                <h2 className="font-bold">
                  {show === "add" ? "Add Stock" : show === "adjust" ? "Adjust Stock" : "Transfer Stock"}
                </h2>
                <p className="text-sm text-slate-500">This action is transactional and idempotent.</p>
              </div>
              <button type="button" onClick={reset} aria-label="Close"><X /></button>
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <label className="text-sm font-semibold sm:col-span-2">
                Product / SKU
                <select
                  required
                  value={productId}
                  onChange={(event) => setProductId(event.target.value)}
                  className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 font-normal"
                >
                  <option value="">Choose product</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-semibold">
                {show === "adjust" ? "Location" : "Source location"}
                <select
                  required
                  value={fromLocationId}
                  onChange={(event) => setFromLocationId(event.target.value)}
                  className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 font-normal"
                >
                  <option value="">Choose location</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.warehouse.name} · {location.code}
                    </option>
                  ))}
                </select>
              </label>
              {show === "transfer" && (
                <label className="text-sm font-semibold">
                  Destination location
                  <select
                    required
                    value={toLocationId}
                    onChange={(event) => setToLocationId(event.target.value)}
                    className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 font-normal"
                  >
                    <option value="">Choose destination</option>
                    {locations.filter((location) => location.id !== fromLocationId).map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.warehouse.name} · {location.code}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {show === "adjust" && (
                <label className="text-sm font-semibold">
                  Direction
                  <select
                    value={direction}
                    onChange={(event) => setDirection(event.target.value as "increase" | "decrease")}
                    className="mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 font-normal"
                  >
                    <option value="increase">Increase</option>
                    <option value="decrease">Decrease</option>
                  </select>
                </label>
              )}
              <label className="text-sm font-semibold">
                Quantity
                <input
                  required
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                  className="mt-1.5 w-full rounded-lg border px-3 py-2.5 font-normal"
                />
              </label>
              <label className="text-sm font-semibold sm:col-span-2">
                {show === "transfer" ? "Transfer note" : "Reason"}
                <input
                  required={show !== "transfer"}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  className="mt-1.5 w-full rounded-lg border px-3 py-2.5 font-normal"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t bg-slate-50 p-4">
              <button type="button" onClick={reset} className="rounded-lg border bg-white px-4 py-2.5">Cancel</button>
              <LoadingButton
                type="submit"
                pending={saving}
                pendingLabel="Posting operation…"
                disabled={!user?.id}
                className="rounded-lg bg-emerald-800 px-4 py-2.5 font-semibold text-white disabled:opacity-40"
              >
                Confirm Operation
              </LoadingButton>
            </div>
          </form>
        </div>
      )}

      {detail && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetail(null);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5">
            <div className="flex justify-between">
              <div>
                <h2 className="font-bold">{detail.product.name} · {detail.product.sku}</h2>
                <p className="text-sm text-slate-500">
                  {detail.location.warehouse.name} · {detail.location.code}
                </p>
              </div>
              <button onClick={() => setDetail(null)} aria-label="Close"><X /></button>
            </div>
            <p className="mt-3 text-sm">
              Total {detail.quantity} · Reserved {detail.reserved} · Available{" "}
              {Number(detail.quantity) - Number(detail.reserved)} {detail.product.unit}
            </p>
            <h3 className="mt-5 font-semibold">Location Stock Movement History</h3>
            {movements.length ? (
              movements.map((movement) => (
                <p key={movement.id} className="flex justify-between border-b py-2 text-sm">
                  <span>
                    {movement.type} · {movement.fromLocation?.code || "—"} →{" "}
                    {movement.toLocation?.code || "—"} · {movement.note || movement.reference}
                    {movement.createdBy?.name ? ` · ${movement.createdBy.name}` : ""}
                    {movement.operationKey ? ` · ${movement.operationKey}` : ""}
                  </span>
                  <span>
                    {movement.quantity} · {formatDateTime(movement.createdAt)}
                  </span>
                </p>
              ))
            ) : (
              <p className="mt-2 text-sm text-slate-500">No movements for this location.</p>
            )}
            <div className="mt-4 flex items-center justify-between text-sm">
              <span>{movementTotal} movements · page {movementPage} of {movementPageCount}</span>
              <div className="flex gap-2">
                <button
                  disabled={movementPage <= 1}
                  onClick={() => void view(detail, movementPage - 1)}
                  className="rounded border px-3 py-2 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  disabled={movementPage >= movementPageCount}
                  onClick={() => void view(detail, movementPage + 1)}
                  className="rounded border px-3 py-2 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
