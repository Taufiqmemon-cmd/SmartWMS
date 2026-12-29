import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import SuppliersPage from "./page";

const settingsState = vi.hoisted(() => ({
  formatCurrency: (value: number | string) => String(value),
}));

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/import-sync", () => ({ useImportModuleRefresh: vi.fn() }));
vi.mock("@/components/system-settings-provider", () => ({
  useSystemSettings: () => ({ formatCurrency: settingsState.formatCurrency }),
}));

function response(data: unknown) {
  return { ok: true, json: vi.fn().mockResolvedValue(data) } as unknown as Response;
}

describe("SuppliersPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    settingsState.formatCurrency = (value) => `USD ${value}`;
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      if (String(input).includes("/suppliers/summary")) {
        return response({ total: 0, active: 0, inactive: 0, pendingPurchaseOrders: 0, purchaseValue: 1250 });
      }
      if (String(input).includes("/suppliers?")) return response({ data: [], pageCount: 1 });
      throw new Error(`Unexpected supplier API request: ${String(input)}`);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it("reformats purchase value when the user currency preference changes", async () => {
    await act(async () => root.render(<SuppliersPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(container.textContent).toContain("USD 1250");

    settingsState.formatCurrency = (value) => `EUR ${value}`;
    await act(async () => root.render(<SuppliersPage />));

    expect(container.textContent).toContain("EUR 1250");
  });
});
