import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import { ReservationManager } from "./reservation-manager";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

function response(data: unknown, ok = true) {
  return { ok, json: vi.fn().mockResolvedValue(data) } as unknown as Response;
}

const order = {
  id: "order-1",
  orderNumber: "SO-1",
  status: "CONFIRMED",
  warehouse: { name: "Main warehouse" },
  items: [
    {
      id: "line-1",
      product: { name: "Widget", sku: "W-1" },
      orderedQuantity: "5",
      shippedQuantity: "0",
      alreadyReservedQuantity: "2",
      remainingReservedQuantity: "2",
      unreservedQuantity: "3",
      eligibleLocations: [
        {
          id: "location-1",
          code: "A-01",
          warehouseName: "Main warehouse",
          availableQuantity: "4",
        },
      ],
      reservations: [
        {
          id: "reservation-1",
          locationCode: "A-02",
          warehouseName: "Main warehouse",
          quantity: "2",
          remainingQuantity: "2",
          fulfilledQuantity: "0",
          releasedAt: null,
          status: "ACTIVE",
        },
      ],
    },
    {
      id: "line-2",
      product: { name: "Gadget", sku: "G-2" },
      orderedQuantity: "8",
      shippedQuantity: "0",
      alreadyReservedQuantity: "0",
      remainingReservedQuantity: "0",
      unreservedQuantity: "8",
      eligibleLocations: [
        {
          id: "location-2",
          code: "B-01",
          warehouseName: "Main warehouse",
          availableQuantity: "6",
        },
      ],
      reservations: [],
    },
  ],
};

describe("ReservationManager", () => {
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
    vi.mocked(apiFetch).mockImplementation(async (_input, init) =>
      init?.method === "POST"
        ? response({ id: "reservation-2" })
        : response(order),
    );
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function mount() {
    await act(async () =>
      root.render(
        <ReservationManager
          orderId="order-1"
          orderNumber="SO-1"
          onClose={vi.fn()}
        />,
      ),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  }

  it("creates an order-line reservation and shows reservation status history", async () => {
    await mount();

    expect(container.textContent).toContain("ACTIVE");
    expect(container.textContent).toContain("available 4");
    const quantity = container.querySelector<HTMLInputElement>(
      'input[aria-label="Reservation quantity"]',
    );
    await act(async () => {
      if (!quantity)
        throw new Error("Reservation quantity input was not rendered.");
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setValue?.call(quantity, "3");
      quantity.dispatchEvent(new Event("input", { bubbles: true }));
      quantity.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const submit = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Create Reservation"),
    );
    await act(async () => submit?.click());

    expect(apiFetch).toHaveBeenCalledWith(
      expect.stringContaining("/orders/sales/order-1/reservations"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          salesOrderItemId: "line-1",
          locationId: "location-1",
          quantity: 3,
        }),
      }),
    );
    expect(container.textContent).toContain(
      "Stock reserved for this order line.",
    );
  });

  it("offers retry when reservation data cannot be loaded", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      response({ message: "Unavailable" }, false),
    );
    await mount();

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Unavailable",
    );
    expect(
      [...container.querySelectorAll("button")].some((button) =>
        button.textContent?.includes("Retry"),
      ),
    ).toBe(true);
  });

  it("uses the first eligible location when the selected line changes", async () => {
    await mount();
    const lineSelect = container.querySelector<HTMLSelectElement>(
      'select[required]',
    );
    if (!lineSelect) throw new Error("Order line selector was not rendered.");

    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )?.set;
      setValue?.call(lineSelect, "line-2");
      lineSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(lineSelect.value).toBe("line-2");
    const selects = container.querySelectorAll<HTMLSelectElement>(
      "label select[required]",
    );
    expect(selects[1]?.value).toBe("location-2");
  });
});
