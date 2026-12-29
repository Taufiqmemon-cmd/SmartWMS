"use client";
import { useSystemSettings } from "@/components/system-settings-provider";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/env.validation";
import ScannerCamera from "@/components/scanner-camera";
import { parseSmartWmsQrPayload } from "./qr-payload";
import { AlertCircle, CheckCircle2, Package, QrCode, Scan, Search, Warehouse, X, Usb, ChevronDown, Settings, HelpCircle, Info, Cpu, Zap, BluetoothConnected, MonitorSmartphone } from "lucide-react";

function apiBase() {
  const configured = getApiBaseUrl();
  if (typeof window === "undefined") return configured;
  try {
    const url = new URL(configured);
    if (["localhost", "127.0.0.1", "::1"].includes(url.hostname) && !["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)) {
      return window.location.protocol + "//" + window.location.hostname + ":" + (url.port || "4001");
    }
  } catch {}
  return configured;
}

type Choice = { id: string; name: string; code?: string };
type Product = { id: string; sku: string; productCode?: string | null; barcode?: string | null; name: string; category?: string | null; brand?: string | null; unit: string; costPrice?: string | number | null; sellingPrice?: string | number | null; isActive?: boolean; grossStock?: string | number; reservedStock?: string | number; availableStock?: string | number; minimumStock?: string | number | null };
type LocationStock = { id: string; quantity: string | number; reserved: string | number; product: Product };
type Location = { id: string; code: string; name?: string | null; type?: string; capacity?: string | number | null; warehouseId: string; isActive: boolean; warehouse: Choice; inventory?: LocationStock[] };
type Balance = { id: string; quantity: string | number; reserved: string | number; location: { id: string; code: string; warehouse: Choice } };
type ScanMode = "product" | "qr" | "location";
type ScanHistoryEntry = { id: number; code: string; mode: ScanMode; status: "pending" | "success" | "inactive" | "error"; message: string; scannedAt: string };
type QrResult = { status: "SUCCESS" | "INACTIVE"; type: "PRODUCT" | "LOCATION"; registered: boolean; entity: Product | Location | null; message?: string; scannedAt: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isProduct(value: unknown): value is Product {
  return isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.sku === "string" &&
    typeof value.unit === "string";
}

function isLocation(value: unknown): value is Location {
  if (!isRecord(value) || typeof value.id !== "string" ||
    typeof value.code !== "string" || typeof value.warehouseId !== "string" ||
    typeof value.isActive !== "boolean" || !isRecord(value.warehouse) ||
    typeof value.warehouse.id !== "string" ||
    typeof value.warehouse.name !== "string" ||
    typeof value.warehouse.code !== "string") return false;
  return value.inventory === undefined ||
    (Array.isArray(value.inventory) && value.inventory.every((item) =>
      isRecord(item) && typeof item.id === "string" &&
      (typeof item.quantity === "string" || typeof item.quantity === "number") &&
      (typeof item.reserved === "string" || typeof item.reserved === "number") &&
      isProduct(item.product),
    ));
}

// HID Keyboard Scanner Hook - detects rapid keystrokes typical of barcode scanners
function useHidScanner(onScan: (value: string) => void, enabled: boolean) {
  const bufferRef = useRef<string>("");
  const lastKeyTimeRef = useRef<number>(0);
  const [isScanning, setIsScanning] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let resetTimer: number | undefined;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore modifier keys and non-printable keys (except Enter/Tab)
      if (e.key === "Shift" || e.key === "Control" || e.key === "Alt" || e.key === "Meta" ||
          e.key === "CapsLock" || e.key === "Tab" || e.key === "Enter") {
        if (e.key === "Enter" || e.key === "Tab") {
          // Scanner suffix detected - process the buffer
          if (bufferRef.current.length > 0) {
            const scannedValue = bufferRef.current.trim();
            bufferRef.current = "";
            lastKeyTimeRef.current = 0;
            setIsScanning(false);
            if (resetTimer !== undefined) window.clearTimeout(resetTimer);
            onScan(scannedValue);
          }
        }
        return;
      }

      const now = Date.now();
      const timeSinceLastKey = now - lastKeyTimeRef.current;

      // If more than 100ms since last key, this is likely human typing - reset buffer
      if (timeSinceLastKey > 100) {
        bufferRef.current = "";
      }

      bufferRef.current += e.key;
      lastKeyTimeRef.current = now;

      // If buffer gets long enough and keys are coming fast, it's likely a scanner
      if (bufferRef.current.length >= 8 && timeSinceLastKey < 50) {
        setIsScanning(true);
        if (resetTimer !== undefined) window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(() => setIsScanning(false), 600);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (resetTimer !== undefined) window.clearTimeout(resetTimer);
    };
  }, [enabled, onScan]);

  return { isScanning };
}

// Device Hub Dropdown/Popover Component - Responsive Redesign
function DeviceHubDropdown({
  hidEnabled,
  setHidEnabled,
  hidScanning,
}: {
  hidEnabled: boolean;
  setHidEnabled: (enabled: boolean) => void;
  hidScanning: boolean;
}) {
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [isMobile, setIsMobile] = useState(false);

  // Handle responsive behavior
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 640);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  // Click outside to close
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  // Escape key to close
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && open) {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    if (open) {
      document.addEventListener("keydown", handleEscape);
    }
    return () => document.removeEventListener("keydown", handleEscape);
  }, [open]);

  // Focus management - trap focus in dropdown when open
  useEffect(() => {
    if (open && dropdownRef.current) {
      const focusableElements = dropdownRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      firstElement?.focus();

      function handleTab(event: KeyboardEvent) {
        if (event.key !== "Tab") return;

        if (event.shiftKey) {
          if (document.activeElement === firstElement) {
            event.preventDefault();
            lastElement?.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            event.preventDefault();
            firstElement?.focus();
          }
        }
      }

      const dropdown = dropdownRef.current;
      dropdown.addEventListener("keydown", handleTab);
      return () => dropdown.removeEventListener("keydown", handleTab);
    }
  }, [open]);

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "connected": return "Connected";
      case "listening": return "Listening";
      case "disconnected": return "Disconnected";
      case "not-configured": return "Not Configured";
      default: return "Unknown";
    }
  };

  // USB/Bluetooth HID Scanner - functional
  const hidStatus = hidEnabled ? (hidScanning ? "listening" : "disconnected") : "not-configured";

  const handleHidToggle = (enabled: boolean) => {
    setHidEnabled(enabled);
  };

  // Device tool configurations - only USB/Bluetooth HID Scanner
  const deviceTools = [
    {
      id: "hid",
      label: "USB / Bluetooth HID Scanner",
      description: "Wired USB or Bluetooth scanner in HID/keyboard mode",
      icon: <Usb size={20} className="text-emerald-600" />,
      status: hidStatus,
      enabled: true,
      accentColor: "emerald",
      accentBg: "bg-emerald-50",
      accentBorder: "border-emerald-100",
      accentText: "text-emerald-700",
      accentHover: "hover:bg-emerald-50",
      content: (
        <div className="space-y-3">
          <div className="flex items-start gap-2.5 text-sm text-slate-600">
            <Zap size={14} className="flex-shrink-0 mt-0.5 text-emerald-500" />
            <span>Acts as a keyboard — sends keystrokes + Enter/Tab suffix</span>
          </div>
          <div className="flex items-start gap-2.5 text-sm text-slate-600">
            <BluetoothConnected size={14} className="flex-shrink-0 mt-0.5 text-emerald-500" />
            <span>Bluetooth: pair via OS settings, ensure HID/keyboard mode</span>
          </div>
          <div className="flex items-start gap-2.5 text-sm text-slate-600">
            <Settings size={14} className="flex-shrink-0 mt-0.5 text-emerald-500" />
            <span>No driver installation required for most models</span>
          </div>

          <label className="mt-2 flex items-center gap-2.5 cursor-pointer p-3 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 transition-colors">
            <input
              type="checkbox"
              checked={hidEnabled}
              onChange={(e) => handleHidToggle(e.target.checked)}
              className="w-4.5 h-4.5 rounded border-slate-300 text-emerald-600 focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
            />
            <span className="text-sm font-medium text-slate-700">Enable HID keyboard scanner detection</span>
          </label>

          {hidEnabled && (
            <div className="mt-2 p-3 rounded-lg bg-white border border-slate-200">
              <div className="flex items-center gap-2 text-sm">
                <span className={`w-2.5 h-2.5 rounded-full ${hidScanning ? "bg-blue-500 animate-pulse" : "bg-slate-300"}`} />
                <span className="text-slate-600 flex-1">
                  {hidScanning ? "Listening for scanner input..." : "Ready — scan a barcode now"}
                </span>
                {hidScanning && <span className="text-blue-700 font-medium">Active</span>}
              </div>
              <p className="mt-2 text-xs text-slate-500">Most scanners send Enter/Tab after the code.</p>
            </div>
          )}

          {!hidEnabled && (
            <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
              <Info size={12} />
              <span>Enable HID detection to use USB/Bluetooth scanners.</span>
            </div>
          )}
        </div>
      ),
    },
  ];

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "connected": return <CheckCircle2 size={12} className="text-emerald-500" />;
      case "listening": return <Zap size={12} className="text-blue-500 animate-pulse" />;
      case "disconnected": return <X size={12} className="text-amber-500" />;
      case "not-configured": return <Settings size={12} className="text-slate-400" />;
      default: return <HelpCircle size={12} className="text-slate-400" />;
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        ref={buttonRef}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={open ? "Close Device Hub" : "Open Device Hub"}
        className="inline-flex items-center gap-2.5 rounded-lg px-4 py-2.5 text-sm font-medium transition-all duration-200 bg-white border border-slate-200 hover:bg-emerald-50 hover:border-emerald-200 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 active:scale-[0.98] shadow-sm"
      >
        <div className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600">
          <Cpu size={16} />
        </div>
        <span className="hidden sm:inline">Device Hub</span>
        <ChevronDown size={14} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <>
          {/* Backdrop for mobile */}
          {isMobile && (
            <div
              className="fixed inset-0 z-40 bg-slate-900/30 animate-in fade-in-0 duration-150"
              onClick={() => setOpen(false)}
              aria-hidden="true"
            />
          )}

          <div
            className={`fixed z-50 mt-2 animate-in duration-200 ease-out ${isMobile ? "left-0 right-0 max-w-none" : "right-0 w-[380px] sm:w-[420px]"} origin-top-right`}
            style={{ transformOrigin: "top right" }}
          >
            <div className={`rounded-xl border bg-white shadow-xl overflow-hidden ${isMobile ? "rounded-t-none rounded-b-xl max-h-[85vh]" : "rounded-xl max-h-[600px]"} overflow-y-auto`}>
              {/* Header */}
              <div className="flex items-center justify-between p-4 border-b bg-slate-50 sticky top-0 z-10">
                <div className="flex items-center gap-3">
                  <div className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700">
                    <Cpu size={18} />
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900">Device Hub</h3>
                    <p className="text-xs text-slate-500">Configure external barcode scanner hardware</p>
                  </div>
                </div>
                <button
                  onClick={() => setOpen(false)}
                  aria-label="Close device hub"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              {/* Device Tools */}
              <div className="p-4 space-y-4">
                {deviceTools.map((tool) => (
                  <div
                    key={tool.id}
                    className={`rounded-xl border transition-all duration-200 ${tool.accentBorder} ${tool.accentBg} hover:shadow-md`}
                  >
                    {/* Tool Header */}
                    <div className="p-4 border-b border-slate-100">
                      <div className="flex items-start gap-3">
                        <div className={`inline-flex items-center justify-center w-11 h-11 rounded-xl ${tool.accentBg} border ${tool.accentBorder}`}>
                          {tool.icon}
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="font-medium text-slate-900">{tool.label}</h4>
                          <p className="text-xs text-slate-500 truncate">{tool.description}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${tool.accentText} ${tool.accentBg} border ${tool.accentBorder}`}>
                            {getStatusIcon(tool.status)}
                            <span>{getStatusLabel(tool.status)}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Tool Content */}
                    <div className="p-4">
                      {tool.content}
                    </div>
                  </div>
                ))}

                {/* Footer Note */}
                <div className="pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2 text-xs text-slate-500 p-3 rounded-lg bg-slate-50">
                    <Info size={12} />
                    <span>USB/Bluetooth HID scanners are ready to use. Enable detection to start scanning.</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Mobile bottom action hint */}
            {isMobile && (
              <div className="fixed bottom-0 left-0 right-0 z-50 p-4 bg-white border-t border-slate-200">
                <button
                  onClick={() => setOpen(false)}
                  className="w-full py-3 px-4 rounded-lg bg-slate-100 text-slate-700 font-medium text-sm hover:bg-slate-200 transition-colors"
                >
                  Close Device Hub
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function ScannerPage() {
  const { formatTime } = useSystemSettings();
  const [mode, setMode] = useState<ScanMode>("product");
  const [locations, setLocations] = useState<Location[]>([]);
  const [warehouses, setWarehouses] = useState<Choice[]>([]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);
  const [showScanner, setShowScanner] = useState(false);
  const [scanText, setScanText] = useState("");
  const [scanError, setScanError] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [qrResult, setQrResult] = useState<QrResult | null>(null);
  const [productBalances, setProductBalances] = useState<Balance[]>([]);
  const [productStockLoading, setProductStockLoading] = useState(false);
  const [productStockError, setProductStockError] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [scanHistory, setScanHistory] = useState<ScanHistoryEntry[]>([]);
  const [isResolving, setIsResolving] = useState(false);
  const [hidEnabled, setHidEnabled] = useState(true);
  const historyId = useRef(0);
  const lastHidScan = useRef<{ value: string; at: number } | null>(null);
  const resolvingRef = useRef(false);

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const [l, w] = await Promise.all([
        apiFetch(`${apiBase()}/locations?pageSize=200`, { cache: "no-store" }),
        apiFetch(`${apiBase()}/warehouses`, { cache: "no-store" }),
      ]);
      if (!l.ok || !w.ok) throw new Error("Unable to load warehouses and locations.");
      const [ld, wd] = await Promise.all([l.json(), w.json()]);
      setLocations((ld.data || []).filter((x: Location) => x.isActive));
      setWarehouses(wd);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load scanner data.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const availableLocations = useMemo(
    () => locations.filter((location) => !warehouseId || location.warehouseId === warehouseId),
    [locations, warehouseId],
  );

  useEffect(() => {
    if (!selectedProduct) return;
    let active = true;
    const params = new URLSearchParams({ productId: selectedProduct.id, page: "1", pageSize: "200" });
    if (warehouseId) params.set("warehouseId", warehouseId);
    if (locationId) params.set("locationId", locationId);
    void apiFetch(`${apiBase()}/inventory?${params}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load stock balances for this product.");
        const result = await response.json();
        if (active) setProductBalances(Array.isArray(result.data) ? result.data : []);
      })
      .catch((cause: unknown) => {
        if (active) {
          setProductBalances([]);
          setProductStockError(cause instanceof Error ? cause.message : "Could not load stock balances.");
        }
      })
      .finally(() => {
        if (active) setProductStockLoading(false);
      });
    return () => { active = false; };
  }, [selectedProduct, warehouseId, locationId]);

  const decodeLocation = useCallback((raw: string): string => {
    let value = raw.trim();
    try { const u = new URL(value); value = u.searchParams.get("locationCode") || u.searchParams.get("location") || u.pathname.split("/").filter(Boolean).at(-1) || value; } catch {}
    const match = value.match(/^(?:SMARTWMS:)?LOCATION:(.+)$/i);
    return (match?.[1] || value).trim();
  }, []);

  const resolveProduct = useCallback(async (value: string) => {
    const code = value.trim();
    const response = await apiFetch(`${apiBase()}/products?search=${encodeURIComponent(code)}&pageSize=20`, { cache: "no-store" });
    if (!response.ok) throw new Error("Product lookup failed. Check your connection and try again.");
    const result = await response.json();
    const matches = (Array.isArray(result.data) ? result.data : []).filter(
      (product: Product) =>
        product.isActive !== false &&
        (product.sku.toLowerCase() === code.toLowerCase() ||
          product.barcode?.toLowerCase() === code.toLowerCase() ||
          product.id === code),
    );
    if (!matches.length) throw new Error(`Unknown product or barcode: ${code}`);
    if (matches.length > 1) throw new Error("This code matches multiple products. Search using the product SKU.");
    const found = matches[0] as Product;
    setProductBalances([]);
    setProductStockLoading(true);
    setProductStockError("");
    setSelectedProduct(found);
    setSuccess(`Found product: ${found.name} (${found.sku})`);
    setShowScanner(false);
  }, []);

  const resolveLocation = useCallback(async (value: string) => {
    const code = decodeLocation(value);
    let matches: Location[] = [];
    if (locations.some((location) => location.id === code)) {
      matches = locations.filter((location) =>
        location.id === code && (!warehouseId || location.warehouseId === warehouseId),
      );
    } else {
      const params = new URLSearchParams({ search: code, pageSize: "200" });
      if (warehouseId) params.set("warehouseId", warehouseId);
      const response = await apiFetch(`${apiBase()}/locations?${params}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Location lookup failed. Check your connection and try again.");
      const result = await response.json();
      matches = (result.data || []).filter((location: Location) =>
        (location.code.toLowerCase() === code.toLowerCase() || location.id === code) &&
        location.isActive &&
        (!warehouseId || location.warehouseId === warehouseId),
      );
    }
    if (!matches.length) throw new Error(`No active location matched: ${code}`);
    if (matches.length > 1) throw new Error("This location code exists in multiple warehouses. Select a warehouse first.");
    const found = matches[0];
    const warehouse = warehouses.find(w => w.id === found.warehouseId);
    setLocations(current => current.some((location) => location.id === found.id) ? current : [...current, found]);
    setWarehouseId(found.warehouseId);
    setLocationId(found.id);
    setSuccess(`Location found: ${found.code} (${warehouse?.name || "Unknown warehouse"})`);
    setShowScanner(false);
  }, [locations, warehouseId, warehouses, decodeLocation]);

  const resolveQR = useCallback(async (value: string) => {
    const requestId = globalThis.crypto?.randomUUID?.();
    let response: Response;
    try {
      response = await apiFetch(`${apiBase()}/qr-codes/resolve`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(requestId ? { "x-request-id": requestId } : {}),
        },
        body: JSON.stringify({ payload: value.trim() }),
      });
    } catch (cause) {
      if (cause instanceof TypeError) {
        throw new Error("The QR service could not be reached. Check your connection and retry.");
      }
      throw cause;
    }
    const body: unknown = await response.json().catch(() => null);
    const result = isRecord(body) ? body : null;
    if (!response.ok) {
      if (response.status === 400) {
        throw new Error("Malformed or unsupported SmartWMS QR payload.");
      }
      if (response.status === 404) {
        throw new Error("ENTITY NOT FOUND: This QR payload does not identify an existing entity.");
      }
      if (response.status === 401) {
        throw new Error("Authentication required. Sign in again to resolve this QR code.");
      }
      if (response.status === 403) {
        throw new Error("Permission denied. Your role cannot resolve QR codes.");
      }
      if (response.status >= 500) {
        throw new Error(`QR lookup failed (HTTP ${response.status}). Retry shortly.`);
      }
      throw new Error(
        typeof result?.message === "string"
          ? result.message
          : `QR lookup failed (HTTP ${response.status}).`,
      );
    }
    const payload = parseSmartWmsQrPayload(value);
    if (
      !result ||
      (result.status !== "SUCCESS" && result.status !== "INACTIVE") ||
      result.type !== payload.type ||
      typeof result.registered !== "boolean" ||
      typeof result.scannedAt !== "string" ||
      Number.isNaN(Date.parse(result.scannedAt))
    ) {
      throw new Error("The QR service returned an invalid resolution result.");
    }
    const entity =
      payload.type === "PRODUCT"
        ? isProduct(result.entity)
          ? result.entity
          : null
        : isLocation(result.entity)
          ? result.entity
          : null;
    if (result.status === "SUCCESS" && (!entity || entity.id !== payload.id)) {
      throw new Error("The QR service returned invalid entity details.");
    }
    setQrResult({
      status: result.status,
      type: payload.type,
      registered: result.registered,
      entity,
      ...(typeof result.message === "string" ? { message: result.message } : {}),
      scannedAt: result.scannedAt,
    });
    if (payload.type === "PRODUCT" && entity && isProduct(entity)) {
      setSelectedProduct(entity);
      setProductBalances([]);
      setProductStockLoading(true);
      setProductStockError("");
    } else if (
      payload.type === "LOCATION" &&
      result.status === "SUCCESS" &&
      entity &&
      isLocation(entity) &&
      entity.isActive
    ) {
      setSelectedProduct(null);
      setProductBalances([]);
      setProductStockLoading(false);
      setLocations((current) =>
        current.some((location) => location.id === entity.id)
          ? current.map((location) => location.id === entity.id ? entity : location)
          : [...current, entity],
      );
      setWarehouseId(entity.warehouseId);
      setLocationId(entity.id);
    }
    setScanError("");
    setShowScanner(false);
    return result.status;
  }, []);

  const onResolve = useCallback(async (value: string) => {
    setScanError("");
    const code = value.trim();
    if (!code) {
      const message = "Enter or scan a code first.";
      setScanError(message);
      throw new Error(message);
    }
    if (code.length > 256 || /[\u0000-\u001f\u007f]/.test(code)) {
      const message = "Code must be 256 characters or fewer and cannot contain control characters.";
      setScanError(message);
      throw new Error(message);
    }
    if (resolvingRef.current) return;
    const scanMode: ScanMode = code.toUpperCase().startsWith("SMARTWMS:")
      ? "qr"
      : mode;
    if (scanMode === "qr" && mode !== "qr") setMode("qr");
    resolvingRef.current = true;
    setIsResolving(true);
    setScanText(code);
    setSuccess("");
    setQrResult(null);
    setSelectedProduct(null);
    setProductBalances([]);
    setProductStockLoading(false);
    setProductStockError("");
    const id = ++historyId.current;
    setScanHistory(current => [{ id, code, mode: scanMode, status: "pending" as const, message: "Lookup in progress", scannedAt: new Date().toISOString() }, ...current].slice(0, 8));
    try {
      let outcome: "SUCCESS" | "INACTIVE" = "SUCCESS";
      if (scanMode === "product") await resolveProduct(code);
      else if (scanMode === "qr") outcome = await resolveQR(code);
      else await resolveLocation(code);
      setScanHistory(current => current.map(item => item.id === id
        ? {
            ...item,
            status: outcome === "INACTIVE" ? "inactive" : "success",
            message: outcome === "INACTIVE" ? "QR code is inactive" : "Lookup successful",
          }
        : item));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Scan lookup failed.";
      setScanError(message);
      setScanHistory(current => current.map(item => item.id === id ? { ...item, status: "error", message } : item));
      throw cause;
    } finally {
      resolvingRef.current = false;
      setIsResolving(false);
    }
  }, [mode, resolveProduct, resolveQR, resolveLocation]);

  // HID Scanner integration
  const handleHidScan = useCallback((value: string) => {
    const previous = lastHidScan.current;
    if (previous?.value === value && Date.now() - previous.at < 1500) return;
    lastHidScan.current = { value, at: Date.now() };
    setScanText(value);
    void onResolve(value).catch(() => {});
  }, [onResolve]);

  const { isScanning: hidScanning } = useHidScanner(handleHidScan, hidEnabled && !showScanner);
  const runLookup = useCallback((value: string) => {
    void onResolve(value).catch(() => {});
  }, [onResolve]);

  const formats = useMemo(
    () => mode === "product" ? ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"] : ["qr_code"],
    [mode],
  );
  const stockTotals = productBalances.reduce(
    (totals, balance) => ({
      quantity: totals.quantity + Number(balance.quantity),
      reserved: totals.reserved + Number(balance.reserved),
    }),
    { quantity: 0, reserved: 0 },
  );
  const selectedWarehouse = warehouses.find((warehouse) => warehouse.id === warehouseId);
  const selectedLocation = locations.find((location) => location.id === locationId);

  return (
    <main className="min-h-screen bg-slate-50 p-4 pb-24 sm:p-6 sm:pb-8 lg:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-col justify-between gap-4 rounded-2xl border bg-white p-5 sm:flex-row sm:items-center">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">SmartWMS / Operations</p>
            <h1 className="flex items-center gap-3 text-2xl font-bold"><Scan className="text-blue-600" /> Scanner</h1>
            <p className="mt-1 text-sm text-slate-500">Scan product barcodes, QR codes, or warehouse location labels using camera, USB/Bluetooth scanner, or manual entry.</p>
          </div>
          <div className="flex items-center gap-3 sm:ml-auto">
            <DeviceHubDropdown
              hidEnabled={hidEnabled}
              setHidEnabled={setHidEnabled}
              hidScanning={hidScanning}
            />
          </div>
        </header>

        {error && <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"><AlertCircle size={18} />{error}<button onClick={() => void load()} className="ml-auto underline">Retry</button></div>}
        {success && <div role="status" className="flex gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800"><CheckCircle2 size={18} />{success}<button onClick={() => setSuccess("")} className="ml-auto"><X size={16} /></button></div>}
        {scanError && !showScanner && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle size={18} />
          <span className="min-w-0 flex-1">{scanError}</span>
          <button onClick={() => runLookup(scanText)} disabled={!scanText.trim() || isResolving} className="rounded-lg border border-red-200 bg-white px-3 py-1.5 font-medium hover:bg-red-100 disabled:opacity-50">Retry</button>
          <button onClick={() => setScanError("")} aria-label="Dismiss scan error" className="rounded p-1 hover:bg-red-100"><X size={16} /></button>
        </div>}

        <section className="rounded-2xl border bg-white p-5">
          <div className="flex flex-wrap gap-2 mb-6" role="tablist" aria-label="Scanner mode">
            {(["product", "qr", "location"] as ScanMode[]).map(m => (
              <button
                key={m}
                disabled={isResolving}
                onClick={() => { setMode(m); setSuccess(""); setScanError(""); setScanText(""); setQrResult(null); setSelectedProduct(null); setProductBalances([]); setProductStockLoading(false); setProductStockError(""); }}
                role="tab"
                aria-selected={mode === m}
                className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${mode === m ? "bg-blue-600 text-white" : "border text-slate-700 hover:bg-slate-50"}`}
              >
                {m === "product" && <Package size={16} />}{m === "qr" && <QrCode size={16} />}{m === "location" && <Warehouse size={16} />}
                {m === "product" ? "Product Barcode" : m === "qr" ? "QR Code" : "Location QR"}
              </button>
            ))}
          </div>

          <div className="mb-5 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">Warehouse
              <select aria-label="Scanner warehouse" value={warehouseId} onChange={(event) => { setWarehouseId(event.target.value); setLocationId(""); if (selectedProduct) { setProductStockLoading(true); setProductStockError(""); } }} disabled={loading} className="mt-1.5 min-h-11 w-full rounded-lg border bg-white px-3 font-normal">
                <option value="">All warehouses</option>
                {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} {warehouse.code ? `(${warehouse.code})` : ""}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold">Location
              <select aria-label="Scanner location" value={locationId} onChange={(event) => { setLocationId(event.target.value); if (selectedProduct) { setProductStockLoading(true); setProductStockError(""); } }} disabled={loading || !availableLocations.length} className="mt-1.5 min-h-11 w-full rounded-lg border bg-white px-3 font-normal">
                <option value="">All locations</option>
                {availableLocations.map((location) => <option key={location.id} value={location.id}>{location.code}</option>)}
              </select>
            </label>
          </div>
          {loading && <p role="status" className="mb-4 text-sm text-slate-500">Loading warehouses and locations…</p>}
          {selectedLocation && <p className="mb-4 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">Selected: {selectedWarehouse?.name ?? selectedLocation.warehouse.name} / {selectedLocation.code}</p>}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
            {/* Camera Scanner */}
            <div className="rounded-xl border bg-slate-50 p-5 sm:col-span-2 lg:col-span-2">
              <h3 className="font-semibold mb-3 flex items-center gap-2"><MonitorSmartphone size={18} className="text-slate-500" /> Camera Scanner</h3>
              <p className="text-sm text-slate-600 mb-4">Use your device camera to scan {mode === "product" ? "product barcodes (EAN-13, UPC, Code 128, Code 39, QR)" : mode === "qr" ? "QR codes" : "warehouse location QR labels"}. Requires HTTPS or localhost.</p>
              <button onClick={() => { setShowScanner(true); setScanError(""); setScanText(""); }} className="inline-flex items-center justify-center gap-2 w-full min-h-12 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800">
                <Scan size={18} /> Open Camera Scanner
              </button>
            </div>

            {/* Manual Entry - always visible as fallback */}
            <div className="rounded-xl border bg-slate-50 p-5 sm:col-span-2 lg:col-span-2">
              <h3 className="font-semibold mb-3 flex items-center gap-2"><Search size={18} className="text-slate-500" /> Manual Entry</h3>
              <p className="text-sm text-slate-600 mb-4">Enter or paste a code manually. Works without camera or scanner hardware.</p>
              <label className="block text-sm font-semibold">Code
                <input value={scanText} onChange={e => setScanText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); runLookup(scanText); } }} disabled={isResolving} maxLength={256} placeholder={mode === "product" ? "e.g. 012345678905 or ABC123" : mode === "qr" ? "Paste QR content" : "e.g. LOC-A-01"} className="mt-1.5 w-full rounded-lg border px-3 py-2.5 font-normal disabled:bg-slate-100" />
              </label>
              <div className="mt-3">
                <button onClick={() => runLookup(scanText)} disabled={!scanText.trim() || isResolving} className="inline-flex items-center justify-center gap-2 w-full min-h-10 rounded-lg border bg-white px-4 text-sm font-medium hover:bg-slate-50 disabled:opacity-40">
                  <Search size={16} /> {isResolving ? "Looking up…" : "Look Up"}
                </button>
              </div>
            </div>
          </div>
        </section>

        {mode === "qr" && qrResult && <section className="rounded-2xl border bg-white p-5" aria-labelledby="qr-result-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">QR code resolution</p>
              <h2 id="qr-result-title" className="mt-1 text-xl font-bold text-slate-900">
                {qrResult.type === "PRODUCT" && isProduct(qrResult.entity)
                  ? qrResult.entity.name
                  : qrResult.type === "LOCATION" && isLocation(qrResult.entity)
                    ? qrResult.entity.name || qrResult.entity.code
                    : qrResult.status === "INACTIVE" ? "Inactive QR code" : "Entity not found"}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {qrResult.registered ? "Registered QR label" : "Valid entity label (not registered)"}
                {" · "}
                {qrResult.message || (qrResult.status === "INACTIVE" ? "QR resolution inactive" : "Entity and QR are active")}
                {" · Resolved "}
                {formatTime(qrResult.scannedAt)}
              </p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${qrResult.status === "SUCCESS" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
              {qrResult.status === "SUCCESS" ? "Resolved" : "Inactive"}
            </span>
          </div>

          {qrResult.type === "LOCATION" && isLocation(qrResult.entity) && <div className="mt-4 space-y-4">
            <dl className="grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2">
              <div><dt className="text-slate-500">Location ID</dt><dd className="mt-1 break-all font-mono font-semibold">{qrResult.entity.id}</dd></div>
              <div><dt className="text-slate-500">Location / bin</dt><dd className="mt-1 font-mono font-semibold">{qrResult.entity.code}</dd></div>
              <div><dt className="text-slate-500">Warehouse</dt><dd className="mt-1 font-semibold">{qrResult.entity.warehouse.name} ({qrResult.entity.warehouse.code})</dd></div>
              {qrResult.entity.name && <div><dt className="text-slate-500">Name</dt><dd className="mt-1 font-semibold">{qrResult.entity.name}</dd></div>}
              {qrResult.entity.type && <div><dt className="text-slate-500">Location type</dt><dd className="mt-1 font-semibold">{qrResult.entity.type}</dd></div>}
              <div><dt className="text-slate-500">Entity status</dt><dd className="mt-1 font-semibold">{qrResult.entity.isActive ? "Active" : "Inactive"}</dd></div>
              {qrResult.entity.capacity !== null && qrResult.entity.capacity !== undefined && <div><dt className="text-slate-500">Capacity</dt><dd className="mt-1 font-semibold">{Number(qrResult.entity.capacity).toLocaleString()}</dd></div>}
            </dl>
            {qrResult.entity.inventory?.length ? <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[32rem] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-3 py-2">Product</th><th className="px-3 py-2">SKU</th><th className="px-3 py-2 text-right">On hand</th><th className="px-3 py-2 text-right">Reserved</th><th className="px-3 py-2 text-right">Available</th></tr></thead>
                <tbody className="divide-y">{qrResult.entity.inventory.map((stock) => <tr key={stock.id}>
                  <td className="px-3 py-2">{stock.product.name}</td>
                  <td className="px-3 py-2 font-mono">{stock.product.sku}</td>
                  <td className="px-3 py-2 text-right">{Number(stock.quantity).toLocaleString()}</td>
                  <td className="px-3 py-2 text-right">{Number(stock.reserved).toLocaleString()}</td>
                  <td className="px-3 py-2 text-right">{(Number(stock.quantity) - Number(stock.reserved)).toLocaleString()}</td>
                </tr>)}</tbody>
              </table>
            </div> : <p className="text-sm text-slate-500">No inventory records are stored at this location.</p>}
          </div>}

          {qrResult.type === "PRODUCT" && !isProduct(qrResult.entity) && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            Product details are unavailable for this QR code.
          </p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={() => { setQrResult(null); setScanError(""); setScanText(""); setShowScanner(true); }} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800">Scan Again</button>
            <button onClick={() => { setQrResult(null); setSelectedProduct(null); setProductBalances([]); }} className="rounded-lg border px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Dismiss</button>
          </div>
        </section>}

        {selectedProduct && (mode === "product" || mode === "qr") && <section className="rounded-2xl border bg-white p-5" aria-labelledby="product-result-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Product lookup</p>
              <h2 id="product-result-title" className="mt-1 text-xl font-bold text-slate-900">{selectedProduct.name}</h2>
              <p className="mt-1 font-mono text-sm text-slate-600">SKU {selectedProduct.sku}{selectedProduct.barcode ? ` · Barcode ${selectedProduct.barcode}` : ""}</p>
              <p className="mt-1 text-sm text-slate-500">{selectedProduct.category || "Uncategorized"}{selectedProduct.brand ? ` · ${selectedProduct.brand}` : ""} · {selectedProduct.unit}</p>
              {mode === "qr" && <p className="mt-1 break-all text-xs text-slate-500">ID {selectedProduct.id} · {selectedProduct.isActive === false ? "Inactive product" : "Active product"}{selectedProduct.productCode ? ` · Product code ${selectedProduct.productCode}` : ""}</p>}
            </div>
            {productStockLoading && <p role="status" className="text-sm text-slate-500">Loading stock…</p>}
          </div>
          {productStockError ? <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{productStockError}</p> : (
            <>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Available</p><p className="mt-1 font-semibold">{(stockTotals.quantity - stockTotals.reserved).toLocaleString()} {selectedProduct.unit}</p></div>
                <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Reserved</p><p className="mt-1 font-semibold">{stockTotals.reserved.toLocaleString()} {selectedProduct.unit}</p></div>
                <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Total</p><p className="mt-1 font-semibold">{stockTotals.quantity.toLocaleString()} {selectedProduct.unit}</p></div>
              </div>
              {productBalances.length ? <ul className="mt-3 divide-y rounded-lg border">
                {productBalances.map((balance) => <li key={balance.id} className="flex flex-wrap justify-between gap-2 px-3 py-2 text-sm"><span>{balance.location.warehouse.name} / {balance.location.code}</span><span>{(Number(balance.quantity) - Number(balance.reserved)).toLocaleString()} available · {Number(balance.reserved).toLocaleString()} reserved</span></li>)}
              </ul> : !productStockLoading && <p className="mt-3 text-sm text-slate-500">No inventory balance exists for this product and selection.</p>}
            </>
          )}
        </section>}

        <section className="rounded-2xl border bg-white p-5" aria-labelledby="recent-scans-title">
          <div className="flex items-center justify-between">
            <h2 id="recent-scans-title" className="font-semibold">Recent scans</h2>
            {scanHistory.length > 0 && <button onClick={() => setScanHistory([])} className="text-sm text-slate-500 underline">Clear history</button>}
          </div>
          {scanHistory.length ? <ul className="mt-3 divide-y">
            {scanHistory.map((entry) => <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span className="min-w-0"><span className="block truncate font-mono font-medium">{entry.code}</span><span className="text-xs text-slate-500">{entry.mode} · {formatTime(entry.scannedAt)}</span></span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${entry.status === "success" ? "bg-emerald-50 text-emerald-800" : entry.status === "pending" ? "bg-blue-50 text-blue-800" : "bg-red-50 text-red-800"}`}>{entry.message}</span>
            </li>)}
          </ul> : <p className="mt-3 text-sm text-slate-500">No scans yet. Start the camera or enter a code manually.</p>}
        </section>

        {showScanner && <ScannerCamera
          formats={formats}
          modeLabel={mode === "product" ? "Product Barcode" : mode === "qr" ? "QR Code" : "Location QR"}
          scanText={scanText}
          isResolving={isResolving}
          setScanText={setScanText}
          scanError={scanError}
          setScanError={setScanError}
          onClose={() => setShowScanner(false)}
          onResolve={onResolve}
        />}
      </div>
    </main>
  );
}
