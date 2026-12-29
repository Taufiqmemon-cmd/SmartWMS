import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode } & Record<string, unknown>) =>
    createElement("a", { ...props, href }, children),
}));

import LandingPage from "./landing-page";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(createElement(LandingPage)));
  return container;
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("public landing page", () => {
  it("shows the requested public hero and directs primary actions to login", () => {
    const page = mount();
    expect(page.querySelector("h1")?.textContent).toBe("Smarter Warehouse Management Starts Here.");
    expect(page.querySelectorAll("#features article")).toHaveLength(8);

    const getStarted = Array.from(page.querySelectorAll("a")).find((link) => link.textContent?.includes("Get Started"));
    expect(getStarted?.getAttribute("href")).toBe("/login");
    expect(Array.from(page.querySelectorAll("a")).some((link) =>
      link.textContent?.trim() === "Login" && link.getAttribute("href") === "/login",
    )).toBe(true);
  });

  it("exposes the mobile navigation through an accessible toggle", () => {
    const page = mount();
    const toggle = page.querySelector<HTMLButtonElement>('button[aria-controls="mobile-navigation"]');
    const navigation = page.querySelector<HTMLElement>("#mobile-navigation");

    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(navigation?.hidden).toBe(true);
    act(() => toggle?.click());
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    expect(navigation?.hidden).toBe(false);
  });
});
