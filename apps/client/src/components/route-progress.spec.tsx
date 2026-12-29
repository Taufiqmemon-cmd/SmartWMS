import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ pathname: "/", search: "" }));

vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams(route.search),
}));

import { ROUTE_NAVIGATION_START, RouteProgress } from "@/components/route-progress";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(createElement(RouteProgress)));
}

describe("route progress indicator", () => {
  beforeEach(() => {
    route.pathname = "/";
    route.search = "";
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = undefined;
    container = undefined;
    vi.useRealTimers();
  });

  it("shows indeterminate progress after a short navigation delay and clears on route change", () => {
    mount();

    act(() => window.dispatchEvent(new Event(ROUTE_NAVIGATION_START)));
    const progress = container?.querySelector('[role="progressbar"][aria-label="Loading page"][aria-valuetext="Loading"]');
    expect(progress).not.toBeNull();
    expect(progress?.getAttribute("style")).toContain("120ms");

    route.pathname = "/inventory";
    act(() => root?.render(createElement(RouteProgress)));
    expect(container?.querySelector('[role="progressbar"]')).toBeNull();
  });
});
