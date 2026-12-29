import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import { LocationsPageClient } from "./locations-client";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

function response(data: unknown) {
  return { ok: true, json: vi.fn().mockResolvedValue(data) } as unknown as Response;
}

describe("LocationsPageClient create flow", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const path = new URL(String(input), "http://localhost:4001").pathname;
      if (path === "/locations/summary") {
        return response({
          total: 0,
          active: 0,
          occupied: 0,
          available: 0,
          capacity: 0,
          occupancy: 0,
          utilization: null,
        });
      }
      if (path === "/locations") return response({ data: [], pageCount: 1 });
      if (path === "/warehouses") return response([]);
      throw new Error(`Unexpected API request: ${path}`);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it("opens the create form when requested by the route query", async () => {
    window.history.replaceState({}, "", "/locations?create=1");
    await act(async () => {
      root.render(<LocationsPageClient createRequested />);
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(container.querySelector("h2")?.textContent).toBe("Add Location");
    expect(window.location.pathname + window.location.search).toBe("/locations");
  });

  it("keeps the create form closed for normal locations navigation", async () => {
    window.history.replaceState({}, "", "/locations");
    await act(async () => {
      root.render(<LocationsPageClient />);
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(container.querySelector("h2")).toBeNull();
    expect(container.querySelector("h1")?.textContent).toContain("Warehouse Locations");
  });
});
