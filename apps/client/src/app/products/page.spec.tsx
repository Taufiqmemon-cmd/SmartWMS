import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import ProductsPage from "./page";

const settings = vi.hoisted(() => ({
  formatCurrency: (value: string | number) => String(value),
}));

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/import-sync", () => ({
  useImportModuleRefresh: vi.fn(),
}));
vi.mock("@/components/system-settings-provider", () => ({
  useSystemSettings: () => ({
    formatCurrency: settings.formatCurrency,
    formatDate: (value: string) => value,
  }),
}));

const product = {
  id: "product-1",
  sku: "SKU-1",
  productCode: "CODE-1",
  barcode: null,
  name: "Test cable",
  description: null,
  category: null,
  brand: null,
  unit: "PCS",
  costPrice: null,
  sellingPrice: 0,
  minimumStock: null,
  maximumStock: null,
  isActive: true,
  inventory: [
    {
      quantity: "2",
      reserved: "0",
      location: { code: "A-1", warehouse: { name: "Main" } },
    },
  ],
  movements: [],
};

function response(data: unknown) {
  return {
    ok: true,
    json: vi.fn().mockResolvedValue(data),
  } as unknown as Response;
}

describe("ProductsPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
      configurable: true,
      value: true,
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    settings.formatCurrency = (value) => `INR ${value}`;
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const path = String(input);
      if (path.includes("/products/summary")) {
        return response({
          total: 1,
          active: 1,
          inactive: 0,
          totalSkus: 1,
          categories: 0,
          categoryNames: [],
          brandNames: [],
        });
      }
      if (path.includes("/products?")) {
        return response({ data: [product], pageCount: 1 });
      }
      if (path.endsWith("/products/product-1")) return response(product);
      throw new Error(`Unexpected product API request: ${path}`);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function mount() {
    await act(async () => root.render(<ProductsPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  }

  it("shows field-level missing markers without treating zero as missing", async () => {
    await mount();

    expect(
      [...container.querySelectorAll("span[aria-label$='missing']")].map(
        (element) => element.getAttribute("aria-label"),
      ),
    ).toEqual([
      "Category missing",
      "Brand missing",
      "Barcode missing",
      "Unit cost missing",
    ]);
    expect(
      container.querySelector('[aria-label="Product master data gaps"]')
        ?.textContent,
    ).toContain(
      "Missing values: Category (1), Brand (1), Barcode (1), Unit cost (1). No values have been inferred.",
    );
    expect(container.textContent).toContain("INR 0");
    expect(container.textContent).toContain("CODE-1");
    expect(container.textContent).toContain("SKU-1");
  });

  it("keeps View and Edit product actions available", async () => {
    await mount();

    const buttons = [...container.querySelectorAll("button")];
    await act(async () => {
      buttons.find((button) => button.textContent === "View")?.click();
    });
    expect(container.textContent).toContain("Test cable · SKU-1");

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Close"]')
        ?.click();
    });
    await act(async () => {
      [...container.querySelectorAll("button")]
        .find((button) => button.textContent === "Edit")
        ?.click();
    });
    expect(container.textContent).toContain("Edit Product");
    const skuLabel = [...container.querySelectorAll("label")].find((label) =>
      label.textContent?.includes("SKU *"),
    );
    expect(skuLabel?.querySelector("input")).toHaveProperty("value", "SKU-1");
  });
});
