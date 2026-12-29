import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import ShipmentsPage from "./page";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/components/system-settings-provider", () => ({
  useSystemSettings: () => ({ formatDateTime: (value: string) => value }),
}));
vi.mock("@/lib/import-sync", () => ({
  useImportModuleRefresh: () => undefined,
}));
vi.mock("@/lib/stock-change", () => ({
  useStockChangeRefresh: () => undefined,
}));

function response(data: unknown, ok = true) {
  return { ok, json: vi.fn().mockResolvedValue(data) } as unknown as Response;
}

const eligibleOrder = {
  id: "order-1",
  orderNumber: "SO-1",
  status: "CONFIRMED",
  warehouseId: "warehouse-1",
  customer: { name: "Customer" },
  warehouse: { name: "Main warehouse" },
  items: [
    {
      id: "line-1",
      product: { id: "product-1", name: "Widget", sku: "W-1" },
      orderedQuantity: "5",
      alreadyReservedQuantity: "5",
      remainingEligibleQuantity: "3",
      reservations: [
        {
          locationId: "location-1",
          code: "A-01",
          warehouseName: "Main warehouse",
          reservedQuantity: "5",
          remainingEligibleQuantity: "3",
        },
      ],
    },
    {
      id: "line-2",
      product: { id: "product-2", name: "Gadget", sku: "G-2" },
      orderedQuantity: "8",
      alreadyReservedQuantity: "8",
      remainingEligibleQuantity: "6",
      reservations: [
        {
          locationId: "location-2",
          code: "B-01",
          warehouseName: "Main warehouse",
          reservedQuantity: "4",
          remainingEligibleQuantity: "3",
        },
        {
          locationId: "location-3",
          code: "B-02",
          warehouseName: "Main warehouse",
          reservedQuantity: "4",
          remainingEligibleQuantity: "3",
        },
      ],
    },
  ],
};

describe("ShipmentsPage item selection", () => {
  let container: HTMLDivElement;
  let root: Root;
  let eligibleOrders: unknown = [eligibleOrder];
  let eligibleRequestError = false;
  let delayEligibility = false;
  let resolveEligibility: ((value: Response) => void) | undefined;

  beforeEach(() => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
      configurable: true,
      value: true,
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    eligibleOrders = [eligibleOrder];
    eligibleRequestError = false;
    delayEligibility = false;
    resolveEligibility = undefined;
    vi.mocked(apiFetch).mockImplementation(async (input, init) => {
      const path = String(input);
      if (path.endsWith("/shipments") && init?.method === "POST")
        return response({ id: "shipment-created" });
      if (path.includes("/shipments?"))
        return response({ data: [], pageCount: 1 });
      if (path.endsWith("/shipments/eligible-orders")) {
        if (delayEligibility) {
          return new Promise<Response>((resolve) => {
            resolveEligibility = resolve;
          });
        }
        return eligibleRequestError
          ? response({ message: "Eligibility unavailable" }, false)
          : response(eligibleOrders);
      }
      if (path.endsWith("/shipments/actors")) return response([]);
      throw new Error(`Unexpected API request: ${path}`);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  async function mount() {
    await act(async () => root.render(<ShipmentsPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  }

  async function openCreateModal() {
    const button = [...container.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Create Shipment"),
    );
    await act(async () => button?.click());
  }

  it("shows a loading state while eligible order data is being fetched", async () => {
    delayEligibility = true;
    await mount();
    expect(container.textContent).toContain(
      "Loading confirmed orders and active reservations",
    );
    await openCreateModal();
    expect(container.textContent).toContain(
      "Loading eligible order lines and reservations",
    );

    delayEligibility = false;
    await act(async () => resolveEligibility?.(response([eligibleOrder])));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(container.textContent).toContain("SO-1");
  });

  it("loads eligible order lines and reserved locations, then supports adding and removing item rows", async () => {
    await mount();
    await openCreateModal();
    const keyWarningSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const orderSelect = [...container.querySelectorAll("select")].find(
      (select) =>
        [...select.options].some(
          (option) => option.textContent === "Choose order",
        ),
    );
    await act(async () => {
      if (!orderSelect)
        throw new Error("Sales order selector was not rendered.");
      orderSelect.value = "order-1";
      orderSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain(
      "Widget · W-1 · ordered 5 · reserved 5 · eligible 3",
    );
    const lineSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Order line 1"]',
    );
    await act(async () => {
      if (!lineSelect) throw new Error("Order line selector was not rendered.");
      lineSelect.value = "line-1";
      lineSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const locationSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Reserved location 1"]',
    );
    expect(locationSelect?.textContent).toContain(
      "Main warehouse · A-01 · reserved 5 · remaining 3",
    );
    expect(
      container
        .querySelector('input[aria-label="Shipment quantity 1"]')
        ?.getAttribute("max"),
    ).toBe("3");

    const add = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Add Item"),
    );
    await act(async () => add?.click());
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(
      container.querySelectorAll('button[aria-label="Remove item"]'),
    ).toHaveLength(2);
    const secondLineSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Order line 2"]',
    );
    await act(async () => {
      if (!secondLineSelect)
        throw new Error("Second order line selector was not rendered.");
      secondLineSelect.value = "line-2";
      secondLineSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);
    const secondLocationSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Reserved location 2"]',
    );
    expect(secondLocationSelect?.textContent).toContain(
      "Main warehouse · B-01",
    );
    expect(secondLocationSelect?.textContent).toContain(
      "Main warehouse · B-02",
    );
    await act(async () => {
      if (!secondLocationSelect)
        throw new Error("Second reserved location selector was not rendered.");
      secondLocationSelect.value = "location-3";
      secondLocationSelect.dispatchEvent(
        new Event("change", { bubbles: true }),
      );
    });

    const firstLine = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Order line 1"]',
    );
    await act(async () => {
      if (!firstLine)
        throw new Error("First order line selector was not rendered.");
      firstLine.value = "line-2";
      firstLine.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const updatedFirstLocation = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Reserved location 1"]',
    );
    expect(updatedFirstLocation?.textContent).toContain(
      "Main warehouse · B-01",
    );
    expect(updatedFirstLocation?.textContent).toContain(
      "Main warehouse · B-02",
    );
    await act(async () => {
      if (!updatedFirstLocation)
        throw new Error("Updated reserved location selector was not rendered.");
      updatedFirstLocation.value = "location-2";
      updatedFirstLocation.dispatchEvent(
        new Event("change", { bubbles: true }),
      );
    });
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);

    const removeFirst = container.querySelectorAll<HTMLButtonElement>(
      'button[aria-label="Remove item"]',
    )[0];
    await act(async () => removeFirst.click());
    expect(
      container.querySelectorAll('button[aria-label="Remove item"]'),
    ).toHaveLength(1);
    expect(
      container.querySelector<HTMLSelectElement>(
        'select[aria-label="Order line 1"]',
      )?.value,
    ).toBe("line-2");
    expect(
      container.querySelector<HTMLSelectElement>(
        'select[aria-label="Reserved location 1"]',
      )?.value,
    ).toBe("location-3");

    const keyWarnings = keyWarningSpy.mock.calls
      .flat()
      .filter((entry) =>
        String(entry).includes("Each child in a list should have a unique"),
      );
    expect(keyWarnings).toEqual([]);
    keyWarningSpy.mockRestore();
  });

  it("clears a duplicate-combination error when one of the conflicting rows is removed", async () => {
    await mount();
    await openCreateModal();

    const orderSelect = [...container.querySelectorAll("select")].find(
      (select) =>
        [...select.options].some(
          (option) => option.textContent === "Choose order",
        ),
    );
    await act(async () => {
      if (!orderSelect)
        throw new Error("Sales order selector was not rendered.");
      orderSelect.value = "order-1";
      orderSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const selectValue = async (label: string, value: string) => {
      const select = container.querySelector<HTMLSelectElement>(
        `select[aria-label="${label}"]`,
      );
      await act(async () => {
        if (!select) throw new Error(`${label} selector was not rendered.`);
        select.value = value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
    };
    await selectValue("Order line 1", "line-1");

    const add = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Add Item"),
    );
    await act(async () => add?.click());
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);
    await selectValue("Order line 2", "line-1");

    const form = container.querySelector("form");
    await act(async () => {
      if (!form) throw new Error("Shipment form was not rendered.");
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "This item duplicates item 1.",
    );
    expect(container.textContent).not.toContain(
      "A product line and reserved location can only be added once.",
    );
    await selectValue("Order line 2", "line-2");
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);
    await selectValue("Order line 2", "line-1");
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);

    const removeButtons = container.querySelectorAll<HTMLButtonElement>(
      'button[aria-label="Remove item"]',
    );
    await act(async () => removeButtons[1].click());
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(
      vi.mocked(apiFetch).mock.calls.some(
        ([input, init]) =>
          String(input).endsWith("/shipments") && init?.method === "POST",
      ),
    ).toBe(false);
  });

  it("creates a shipment with one complete item row", async () => {
    await mount();
    await openCreateModal();

    const orderSelect = [...container.querySelectorAll("select")].find(
      (select) =>
        [...select.options].some(
          (option) => option.textContent === "Choose order",
        ),
    );
    await act(async () => {
      if (!orderSelect)
        throw new Error("Sales order selector was not rendered.");
      orderSelect.value = "order-1";
      orderSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const lineSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Order line 1"]',
    );
    await act(async () => {
      if (!lineSelect) throw new Error("Order line selector was not rendered.");
      lineSelect.value = "line-1";
      lineSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(
      container.querySelectorAll('button[aria-label="Remove item"]'),
    ).toHaveLength(1);
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);

    const form = container.querySelector("form");
    await act(async () => {
      if (!form) throw new Error("Shipment form was not rendered.");
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    const createCall = vi
      .mocked(apiFetch)
      .mock.calls.find(
        ([input, init]) =>
          String(input).endsWith("/shipments") && init?.method === "POST",
      );
    expect(createCall).toBeDefined();
    expect(JSON.parse(String(createCall?.[1]?.body))).toMatchObject({
      salesOrderId: "order-1",
      items: [
        {
          salesOrderItemId: "line-1",
          locationId: "location-1",
          quantity: 1,
        },
      ],
    });
  });

  it("explains when no active reservation-backed order line is eligible", async () => {
    eligibleOrders = [];
    await mount();

    expect(container.textContent).toContain(
      "No confirmed sales order lines have remaining active reservations.",
    );
    expect(container.textContent).toContain("No shipments found");
    expect(
      [...container.querySelectorAll("button")].find((button) =>
        button.textContent?.includes("Create Shipment"),
      )?.disabled,
    ).toBe(true);
  });

  it("provides retry feedback when eligibility data cannot be loaded", async () => {
    eligibleRequestError = true;
    await mount();
    await openCreateModal();

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Unable to load shipments or eligible reservation data.",
    );
    const retry = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Retry"),
    );
    expect(retry).toBeDefined();
    eligibleRequestError = false;
    await act(async () => retry?.click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    await openCreateModal();
    expect(container.textContent).toContain("SO-1");
  });
});
