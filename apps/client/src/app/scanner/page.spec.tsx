import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import ScannerPage from "./page";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/components/system-settings-provider", () => ({
  useSystemSettings: () => ({ formatTime: (value: string | Date | null | undefined) => value ? String(value) : "—" }),
}));

const warehouse = { id: "wh-1", code: "WH-A", name: "Warehouse A" };
const location = { id: "loc-1", code: "A-01", name: "Pick Face A-01", type: "PICKING", capacity: "100", warehouseId: warehouse.id, isActive: true, warehouse };
const product = {
  id: "product-1",
  sku: "SKU-1",
  barcode: "0123456789012",
  name: "Test Product",
  category: "Parts",
  unit: "Each",
  isActive: true,
  availableStock: "7",
  reservedStock: "3",
};
const scanTimestamp = "2026-12-25T09:00:00.000Z";

function response(data: unknown, ok = true, status = ok ? 200 : 404) {
  return { ok, status, json: vi.fn().mockResolvedValue(data) } as unknown as Response;
}

describe("Scanner page", () => {
  let container: HTMLDivElement;
  let root: Root;
  let productRows = [product];
  let locationRows = [location];
  let warehouseRows = [warehouse];

  const mount = async () => {
    await act(async () => root.render(<ScannerPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  };

  const enterCode = async (placeholder: string, value: string) => {
    const input = [...container.querySelectorAll("input")].find((item) => item.placeholder === placeholder);
    if (!input) throw new Error(`Input not found: ${placeholder}`);
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  const clickButton = async (label: string) => {
    const button = [...container.querySelectorAll("button")].find((item) => item.textContent?.includes(label));
    if (!button) throw new Error(`Button not found: ${label}`);
    await act(async () => {
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  beforeEach(() => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    productRows = [product];
    locationRows = [location];
    warehouseRows = [warehouse];
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") {
        return response({ data: url.searchParams.has("search") ? locationRows : locationRows, total: locationRows.length });
      }
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/products") return response({ data: productRows });
      if (url.pathname === "/inventory") {
        return response({
          data: [{
            id: "balance-1",
            quantity: "10",
            reserved: "3",
            location: { id: location.id, code: location.code, warehouse },
          }],
        });
      }
      return response({ message: "Not found" }, false);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it("looks up an exact SKU and displays product and available/reserved stock without mutations", async () => {
    await mount();
    await enterCode("e.g. 012345678905 or ABC123", "SKU-1");
    await clickButton("Look Up");
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(container.textContent).toContain("Test Product");
    expect(container.textContent).toContain("SKU SKU-1");
    expect(container.textContent).toContain("Parts");
    expect(container.textContent).toContain("7 Each");
    expect(container.textContent).toContain("3 Each");
    expect(vi.mocked(apiFetch).mock.calls.every(([input, init]) => {
      const method = (init as RequestInit | undefined)?.method ?? "GET";
      return method === "GET" && !String(input).includes("/inventory/adjust");
    })).toBe(true);
  });

  it("shows a clear error for an unknown barcode instead of a success result", async () => {
    productRows = [];
    await mount();
    await enterCode("e.g. 012345678905 or ABC123", "UNKNOWN-CODE");
    await clickButton("Look Up");

    expect(container.textContent).toContain("Unknown product or barcode: UNKNOWN-CODE");
    expect(container.textContent).not.toContain("Product lookup");
  });

  it("rejects ambiguous location codes until a warehouse is selected", async () => {
    locationRows = [
      location,
      { ...location, id: "loc-2", warehouseId: "wh-2", warehouse: { id: "wh-2", code: "WH-B", name: "Warehouse B" } },
    ];
    warehouseRows = [warehouse, { id: "wh-2", code: "WH-B", name: "Warehouse B" }];
    await mount();
    await clickButton("Location QR");
    await enterCode("e.g. LOC-A-01", "A-01");
    await clickButton("Look Up");

    expect(container.textContent).toContain("This location code exists in multiple warehouses");
    expect(container.textContent).toContain("Recent scans");
  });

  it("resolves a repeated location code only within the selected warehouse", async () => {
    locationRows = [
      location,
      { ...location, id: "loc-2", warehouseId: "wh-2", warehouse: { id: "wh-2", code: "WH-B", name: "Warehouse B" } },
    ];
    warehouseRows = [warehouse, { id: "wh-2", code: "WH-B", name: "Warehouse B" }];
    await mount();
    const select = container.querySelector<HTMLSelectElement>('[aria-label="Scanner warehouse"]');
    if (!select) throw new Error("Warehouse selector not found");
    expect(select.disabled).toBe(false);
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(select, "wh-1");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(select.value).toBe("wh-1");
    await clickButton("Location QR");
    await enterCode("e.g. LOC-A-01", "A-01");
    await clickButton("Look Up");

    expect(container.textContent).toContain("Location found: A-01 (Warehouse A)");
    expect(container.textContent).toContain("Selected: Warehouse A / A-01");
    expect(container.textContent).not.toContain("exists in multiple warehouses");
  });

  it("backs out of the camera overlay without losing the selected location, result, or scan history", async () => {
    const previousRootOverflow = document.documentElement.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    const resolvedLocation = { ...location, inventory: [] };
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") {
        return response({ status: "SUCCESS", type: "LOCATION", registered: true, entity: resolvedLocation, scannedAt: scanTimestamp });
      }
      return response({ data: [] });
    });

    await mount();
    await clickButton("QR Code");
    await enterCode("Paste QR content", "SMARTWMS:LOCATION:loc-1");
    await clickButton("Look Up");
    expect(container.textContent).toContain("Registered QR label");
    expect(container.textContent).toContain("Location / bin");
    expect(container.textContent).toContain("SMARTWMS:LOCATION:loc-1");

    await clickButton("Open Camera Scanner");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.includes("Back to Scanner"))).toBe(true);
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("hidden");
    await clickButton("Back to Scanner");

    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.includes("Back to Scanner"))).toBe(false);
    expect(document.documentElement.style.overflow).toBe(previousRootOverflow);
    expect(document.body.style.overflow).toBe(previousBodyOverflow);
    expect(container.textContent).toContain("Registered QR label");
    expect(container.textContent).toContain("SMARTWMS:LOCATION:loc-1");
    expect(container.textContent).toContain("Recent scans");
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Scanner warehouse"]')?.value).toBe("wh-1");
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Scanner location"]')?.value).toBe("loc-1");
  });

  it("shows inactive QR status and the entity returned by the QR API without searching by ID", async () => {
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") return response({ status: "INACTIVE", type: "PRODUCT", registered: true, entity: product, scannedAt: scanTimestamp, message: "This QR code has been deactivated." });
      if (url.pathname === "/inventory") return response({ data: [] });
      if (url.pathname === "/products") return response({ data: productRows });
      return response({ data: [] });
    });
    await mount();
    await clickButton("QR Code");
    await enterCode("Paste QR content", "SMARTWMS:PRODUCT:product-1");
    await clickButton("Look Up");

    expect(container.textContent).toContain("This QR code has been deactivated.");
    expect(container.textContent).toContain("Test Product");
    expect(container.textContent).toContain("QR code is inactive");
    expect(vi.mocked(apiFetch).mock.calls.some(([input]) => String(input).includes("/products?"))).toBe(false);
  });

  it("renders backend-resolved product data for registered and unregistered labels without a second entity search", async () => {
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") return response({ status: "SUCCESS", type: "PRODUCT", registered: false, entity: product, scannedAt: scanTimestamp });
      if (url.pathname === "/inventory") {
        return response({ data: [{ id: "balance-qr", quantity: "10", reserved: "2", location: { id: location.id, code: location.code, warehouse } }] });
      }
      if (url.pathname === "/products") return response({ data: productRows });
      return response({ data: [] });
    });
    await mount();
    await clickButton("QR Code");
    await enterCode("Paste QR content", "SMARTWMS:PRODUCT:product-1");
    await clickButton("Look Up");

    expect(container.textContent).toContain("Valid entity label (not registered)");
    expect(container.textContent).toContain("Test Product");
    expect(container.textContent).toContain("SKU SKU-1");
    expect(container.textContent).toContain("ID product-1");
    expect(container.textContent).toContain("8 Each");
    expect(container.textContent).toContain(scanTimestamp);
    expect(vi.mocked(apiFetch).mock.calls.some(([input]) => String(input).includes("/products?"))).toBe(false);
    expect(vi.mocked(apiFetch).mock.calls.some(([input, init]) =>
      String(input).includes("/qr-codes/resolve") && (init as RequestInit | undefined)?.method === "POST",
    )).toBe(true);
    await clickButton("Scan Again");
    expect(container.textContent).toContain("QR Code Scanner");
  });

  it("routes a SmartWMS product QR scanned in product mode through the QR resolver", async () => {
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") return response({ status: "SUCCESS", type: "PRODUCT", registered: true, entity: product, scannedAt: scanTimestamp });
      if (url.pathname === "/inventory") return response({ data: [] });
      if (url.pathname === "/products") return response({ data: productRows });
      return response({ data: [] });
    });
    await mount();
    await enterCode("e.g. 012345678905 or ABC123", "SMARTWMS:PRODUCT:product-1");
    await clickButton("Look Up");

    expect(container.textContent).toContain("Registered QR label");
    expect(container.textContent).toContain("Test Product");
    expect(vi.mocked(apiFetch).mock.calls.some(([input]) => String(input).includes("/qr-codes/resolve"))).toBe(true);
    expect(vi.mocked(apiFetch).mock.calls.some(([input]) => String(input).includes("/products?"))).toBe(false);
  });

  it("routes a SmartWMS location QR scanned in location mode through the QR resolver", async () => {
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") return response({ status: "SUCCESS", type: "LOCATION", registered: true, entity: location, scannedAt: scanTimestamp });
      return response({ data: [] });
    });
    await mount();
    await clickButton("Location QR");
    await enterCode("e.g. LOC-A-01", "SMARTWMS:LOCATION:loc-1");
    await clickButton("Look Up");

    expect(container.textContent).toContain("Pick Face A-01");
    expect(container.textContent).toContain("Registered QR label");
    expect(vi.mocked(apiFetch).mock.calls.some(([input]) => String(input).includes("/qr-codes/resolve"))).toBe(true);
    expect(vi.mocked(apiFetch).mock.calls.some(([input]) => String(input).includes("/locations?search="))).toBe(false);
  });

  it("renders location and inventory from the resolved QR entity and selects its owning warehouse", async () => {
    const resolvedLocation = {
      ...location,
      inventory: [{ id: "loc-stock-1", quantity: "12", reserved: "4", product }],
    };
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") return response({ status: "SUCCESS", type: "LOCATION", registered: true, entity: resolvedLocation, scannedAt: scanTimestamp });
      return response({ data: [] });
    });
    await mount();
    await clickButton("QR Code");
    await enterCode("Paste QR content", "SMARTWMS:LOCATION:loc-1");
    await clickButton("Look Up");

    expect(container.textContent).toContain("Registered QR label");
    expect(container.textContent).toContain("Pick Face A-01");
    expect(container.textContent).toContain("Warehouse A (WH-A)");
    expect(container.textContent).toContain("12");
    expect(container.textContent).toContain("4");
    expect(container.textContent).toContain("8");
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Scanner warehouse"]')?.value).toBe("wh-1");
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Scanner location"]')?.value).toBe("loc-1");
    expect(vi.mocked(apiFetch).mock.calls.some(([input]) => String(input).includes("/locations?search="))).toBe(false);
  });

  it("shows the entity-not-found response and a retry action outside the camera modal", async () => {
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") return response({ message: "ENTITY NOT FOUND" }, false, 404);
      return response({ data: [] });
    });
    await mount();
    await clickButton("QR Code");
    await enterCode("Paste QR content", "SMARTWMS:PRODUCT:missing");
    await clickButton("Look Up");

    expect(container.textContent).toContain("ENTITY NOT FOUND");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Retry")).toBe(true);
  });

  it.each([
    [400, "not-a-smartwms-payload", "Malformed or unsupported SmartWMS QR payload."],
    [401, "SMARTWMS:PRODUCT:product-1", "Authentication required."],
    [403, "SMARTWMS:PRODUCT:product-1", "Permission denied."],
  ])("explains QR resolution HTTP %s errors", async (status, code, expectedMessage) => {
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") return response({ message: "Request rejected" }, false, status);
      return response({ data: [] });
    });
    await mount();
    await clickButton("QR Code");
    await enterCode("Paste QR content", code);
    await clickButton("Look Up");

    expect(container.textContent).toContain(expectedMessage);
    expect(container.querySelector('[aria-labelledby="qr-result-title"]')).toBeNull();
  });

  it("retries a temporary QR API failure and then displays the actual entity result", async () => {
    let attempts = 0;
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") {
        attempts += 1;
        return attempts === 1
          ? response({ message: "Temporary failure" }, false, 503)
          : response({ status: "SUCCESS", type: "PRODUCT", registered: true, entity: product, scannedAt: scanTimestamp });
      }
      if (url.pathname === "/inventory") return response({ data: [] });
      return response({ data: [] });
    });
    await mount();
    await clickButton("QR Code");
    await enterCode("Paste QR content", "SMARTWMS:PRODUCT:product-1");
    await clickButton("Look Up");
    expect(container.textContent).toContain("QR lookup failed (HTTP 503). Retry shortly.");

    await clickButton("Retry");
    expect(attempts).toBe(2);
    expect(container.textContent).toContain("Test Product");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("shows a connection message and retries when the QR API is unreachable", async () => {
    let attempts = 0;
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") {
        attempts += 1;
        if (attempts === 1) throw new TypeError("Failed to fetch");
        return response({ status: "SUCCESS", type: "PRODUCT", registered: true, entity: product, scannedAt: scanTimestamp });
      }
      if (url.pathname === "/inventory") return response({ data: [] });
      return response({ data: [] });
    });
    await mount();
    await clickButton("QR Code");
    await enterCode("Paste QR content", "SMARTWMS:PRODUCT:product-1");
    await clickButton("Look Up");
    expect(container.textContent).toContain("The QR service could not be reached. Check your connection and retry.");

    await clickButton("Retry");
    expect(attempts).toBe(2);
    expect(container.textContent).toContain("Test Product");
  });

  it("blocks a second lookup while the first QR resolution is pending", async () => {
    let completeResolve: ((value: Response) => void) | undefined;
    const pendingResponse = new Promise<Response>((resolve) => { completeResolve = resolve; });
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost:4001");
      if (url.pathname === "/locations") return response({ data: locationRows });
      if (url.pathname === "/warehouses") return response(warehouseRows);
      if (url.pathname === "/qr-codes/resolve") return pendingResponse;
      return response({ data: [] });
    });
    await mount();
    await clickButton("QR Code");
    await enterCode("Paste QR content", "SMARTWMS:PRODUCT:product-1");
    await clickButton("Look Up");

    const lookupButton = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Looking up"));
    expect(lookupButton?.disabled).toBe(true);
    expect(container.querySelector<HTMLInputElement>('input[placeholder="Paste QR content"]')?.disabled).toBe(true);
    expect([...container.querySelectorAll('[role="tab"]')].every((tab) => (tab as HTMLButtonElement).disabled)).toBe(true);
    expect(vi.mocked(apiFetch).mock.calls.filter(([input]) => String(input).includes("/qr-codes/resolve")).length).toBe(1);
    await act(async () => completeResolve?.(response({ status: "SUCCESS", type: "PRODUCT", registered: true, entity: product, scannedAt: scanTimestamp })));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  });
});
