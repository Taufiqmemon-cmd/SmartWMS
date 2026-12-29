import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publishImportCompleted, subscribeImportCompleted, useImportModuleRefresh } from "./import-sync";

const event = {
  eventId: "evt-sync-test",
  importId: "import-sync-test",
  module: "warehouses",
  status: "completed" as const,
  affectedModules: ["warehouses", "locations", "inventory"],
  completedAt: "2026-11-20T12:01:00.000Z",
};

describe("import synchronization events", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.useFakeTimers();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it("delivers a completion once per event id and keeps affected modules intact", () => {
    const callback = vi.fn();
    const unsubscribe = subscribeImportCompleted(callback);
    publishImportCompleted(event);
    publishImportCompleted(event);

    expect(callback).toHaveBeenCalledOnce();
    expect(callback).toHaveBeenCalledWith(expect.objectContaining({
      eventId: event.eventId,
      affectedModules: event.affectedModules,
    }));
    unsubscribe();
  });

  it("refreshes only subscribed modules after a successful import event", async () => {
    const inventoryRefresh = vi.fn();
    const suppliersRefresh = vi.fn();
    function TestSubscriptions() {
      useImportModuleRefresh(["inventory"], inventoryRefresh);
      useImportModuleRefresh(["suppliers"], suppliersRefresh);
      return null;
    }

    await act(async () => root.render(<TestSubscriptions />));
    act(() => publishImportCompleted({ ...event, eventId: "evt-module-filter" }));
    await act(async () => vi.advanceTimersByTime(80));

    expect(inventoryRefresh).toHaveBeenCalledOnce();
    expect(suppliersRefresh).not.toHaveBeenCalled();
  });
});
