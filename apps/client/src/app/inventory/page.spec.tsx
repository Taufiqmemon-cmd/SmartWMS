import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import InventoryPage from "./page";

const auth = vi.hoisted(() => ({ role: "ADMIN" }));

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/components/auth-boundary", () => ({
  useAuthSession: () => ({
    user: { id: "user-1", name: "Admin", email: "admin@example.test", role: auth.role },
  }),
}));
vi.mock("@/components/system-settings-provider", () => ({
  useSystemSettings: () => ({
    formatCurrency: (value: unknown) => String(value),
    formatDate: (value: string) => value,
    formatDateTime: (value: string) => value,
  }),
}));
vi.mock("@/lib/import-sync", () => ({
  useImportModuleRefresh: () => undefined,
}));

function response(data: unknown, ok = true) {
  return { ok, json: vi.fn().mockResolvedValue(data) } as unknown as Response;
}

describe("InventoryPage", () => {
  let container: HTMLDivElement;
  let root: Root;
  let summaryPayload: Record<string, unknown>;

  beforeEach(() => {
    auth.role = "ADMIN";
    summaryPayload = {
      totalSkus: 0,
      totalStockUnits: 0,
      availableStock: 0,
      reservedStock: 0,
      lowStockItems: 0,
      outOfStockItems: 0,
      inventoryValue: null,
      knownCostSubtotal: null,
      valuedUnits: 0,
      unvaluedUnits: 19,
      unvaluedProducts: 3,
    };
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
      configurable: true,
      value: true,
    });
    Object.defineProperty(globalThis.crypto, "randomUUID", {
      configurable: true,
      value: vi.fn(() => "operation-key-1"),
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const path = String(input);
      if (path.includes("/inventory?")) {
        return response({
          data: [],
          total: 0,
          page: 1,
          pageCount: 1,
        });
      }
      if (path.endsWith("/inventory/summary")) {
        return response(summaryPayload);
      }
      if (path.endsWith("/warehouses")) return response([]);
      if (path.includes("/locations?")) return response({ data: [] });
      if (path.endsWith("/products")) return response([]);
      throw new Error(`Unexpected API request: ${path}`);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function mount() {
    await act(async () => root.render(<InventoryPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  }

  it("removes the quick-action row while keeping Adjust Stock and Transfer Stock", async () => {
    await mount();
    expect(container.querySelector('select[aria-label="Sort inventory"]')).not.toBeNull();
    expect(container.querySelector('nav[aria-label="Inventory quick actions"]')).toBeNull();
    expect(container.textContent).not.toContain("Add Stock");
    expect(container.textContent).not.toContain("Upload CSV");
    expect(container.textContent).not.toContain("Add Location");
    expect(container.textContent).not.toContain("Scan");
    const inventoryContent = container.querySelector("main > div");
    expect(inventoryContent?.children[0].tagName).toBe("HEADER");
    expect(inventoryContent?.children[1].textContent).toContain("Total SKUs");
    expect(inventoryContent?.children[2].querySelector('input[aria-label="Search inventory"]')).not.toBeNull();

    const adjust = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Adjust Stock"));
    const transfer = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Transfer Stock"));
    expect(adjust).toBeDefined();
    expect(transfer).toBeDefined();
    await act(async () => adjust?.click());
    expect(container.textContent).toContain("Direction");
    expect(container.textContent).toContain("Reason");
  });

  it("hides stock mutations from a Viewer without restoring quick actions", async () => {
    auth.role = "VIEWER";
    await mount();
    expect(container.querySelector('nav[aria-label="Inventory quick actions"]')).toBeNull();
    expect(container.textContent).not.toContain("Add Stock");
    expect(container.textContent).not.toContain("Upload CSV");
    expect(container.textContent).not.toContain("Add Location");
    expect(container.textContent).not.toContain("Scan");
    expect(container.textContent).not.toContain("Adjust Stock");
    expect(container.textContent).not.toContain("Transfer Stock");
  });

  it("keeps the Transfer Stock operation dialog available", async () => {
    await mount();
    const transfer = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Transfer Stock"));

    await act(async () => transfer?.click());

    expect(container.textContent).toContain("Destination location");
    expect(container.textContent).toContain("Transfer note");
  });

  it("explains missing cost coverage instead of presenting a fabricated total", async () => {
    await mount();

    expect(container.textContent).toContain("Cost data unavailable");
    expect(container.textContent).toContain("3 stocked products have 19 units without a usable cost source.");
  });

  it("shows a known-cost subtotal and identifies the remaining unvalued units", async () => {
    summaryPayload = {
      ...summaryPayload,
      knownCostSubtotal: "120.50",
      valuedUnits: 2,
      unvaluedUnits: 1,
      unvaluedProducts: 1,
    };
    await mount();

    expect(container.textContent).toContain("Known-cost subtotal");
    expect(container.textContent).toContain("120.50");
    expect(container.textContent).toContain("1 stocked product has 1 unit without a usable cost source.");
  });

  it("displays a real zero inventory value when there are no stock units", async () => {
    summaryPayload = {
      ...summaryPayload,
      inventoryValue: "0",
      unvaluedUnits: 0,
      unvaluedProducts: 0,
    };
    await mount();

    expect(container.textContent).toContain("Inventory Value0");
    expect(container.textContent).toContain("No stock on hand to value");
    expect(container.textContent).not.toContain("Cost data unavailable");
  });

  it("stops showing summary skeletons when the summary request fails", async () => {
    vi.mocked(apiFetch).mockResolvedValue(response({}, false));
    await mount();

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Unable to load inventory data.");
    expect(container.querySelector('[aria-label="Loading metrics"]')).toBeNull();
    const metricCards = [...container.querySelectorAll("section")]
      .find((section) => section.textContent?.includes("Total SKUs"));
    expect(metricCards?.className).toBe("hidden");
  });

  it("refetches only inventory rows when a filter changes", async () => {
    await mount();
    const callsBeforeFilter = vi.mocked(apiFetch).mock.calls.length;
    const statusFilter = container.querySelector<HTMLSelectElement>('select[aria-label="Filter stock status"]');

    await act(async () => {
      if (!statusFilter) throw new Error("Stock status filter was not rendered.");
      statusFilter.value = "low";
      statusFilter.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    const newCalls = vi.mocked(apiFetch).mock.calls.slice(callsBeforeFilter);
    expect(newCalls).toHaveLength(1);
    expect(String(newCalls[0][0])).toContain("status=low");
  });
});
