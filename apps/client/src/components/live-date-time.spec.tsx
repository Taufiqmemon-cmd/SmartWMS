import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveDateTime } from "@/components/live-date-time";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(createElement(LiveDateTime)));
}

describe("LiveDateTime", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = undefined;
    container = undefined;
    vi.useRealTimers();
  });

  it("shows the real Asia/Kolkata date and time with an IST indicator", () => {
    vi.setSystemTime(new Date("2026-12-18T10:00:00.000Z"));
    mount();

    expect(container?.textContent).toContain("Friday, 18 December 2026");
    expect(container?.textContent).toContain("03:30:00 PM IST");
    expect(container?.querySelector("time")?.getAttribute("aria-label")).toContain("Asia/Kolkata (IST)");
  });

  it("renders a single-line sidebar date and aligned live time card", () => {
    vi.setSystemTime(new Date("2026-12-24T11:07:08.000Z"));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(createElement(LiveDateTime, { sidebar: true })));

    const time = container.querySelector("time");
    expect(container.textContent).toContain("THU, 24 DECEMBER 2026");
    expect(container.textContent).toContain("04:37:08 PM");
    expect(container.textContent).toContain("IST");
    expect(time?.querySelector("span")?.className).toContain("whitespace-nowrap");
    expect(time?.className).toContain("rounded-xl");
  });

  it("updates at midnight and cleans up the shared timer", () => {
    vi.setSystemTime(new Date("2026-12-18T18:29:59.000Z"));
    mount();

    expect(container?.textContent).toContain("Friday, 18 December 2026");
    act(() => vi.advanceTimersByTime(1000));
    expect(container?.textContent).toContain("Saturday, 19 December 2026");
    expect(container?.textContent).toContain("12:00:00 AM IST");

    act(() => root?.unmount());
    root = undefined;
    expect(vi.getTimerCount()).toBe(0);
  });
});
