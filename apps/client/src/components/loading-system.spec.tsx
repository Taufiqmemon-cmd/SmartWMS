import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoadingButton, MetricSkeletonGrid, TableSkeletonRows } from "@/components/loading-system";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function mount(node: ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(node));
  return {
    container,
    rerender(next: ReactNode) {
      act(() => root?.render(next));
    },
  };
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.useRealTimers();
});

describe("shared loading system", () => {
  it("disables pending actions immediately and applies the anti-flicker delay", () => {
    const view = mount(
      createElement(LoadingButton, { pending: true, pendingLabel: "Saving…", delay: 140, className: "rounded" }, "Save"),
    );

    const button = view.container.querySelector("button");
    expect(button?.disabled).toBe(true);
    expect(button?.getAttribute("aria-busy")).toBe("true");
    expect(button?.getAttribute("aria-label")).toBe("Saving…");
    expect(button?.querySelector(".loading-button__pending")?.getAttribute("style")).toContain("140ms");

    view.rerender(createElement(LoadingButton, { pending: false, pendingLabel: "Saving…", className: "rounded" }, "Save"));
    expect(view.container.querySelector("button")?.disabled).toBe(false);
    expect(view.container.querySelector(".loading-button__pending")).toBeNull();
    expect(view.container.textContent).toBe("Save");
  });

  it("provides accessible status labels for metric and table skeletons", () => {
    const { container } = mount(
      createElement("div", null,
        createElement(MetricSkeletonGrid, { count: 2, delay: 0 }),
        createElement("table", null,
          createElement("tbody", null, createElement(TableSkeletonRows, { columns: 3, rows: 2 })),
        ),
      ),
    );

    expect(container.querySelector('[aria-label="Loading metrics"]')).not.toBeNull();
    expect(container.querySelector('span[role="status"]')?.textContent).toBe("Loading records");
    expect(container.querySelector("tr.loading-delayed")?.getAttribute("style")).toContain("140ms");
  });
});
