import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: null as { id: string; name: string; email: string; role: string } | null,
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: state.replace }),
}));

vi.mock("@/components/auth-boundary", () => ({
  useAuthSession: () => ({ user: state.user }),
}));

vi.mock("@/components/loading-system", () => ({
  PageLoadingSkeleton: () => createElement("div", { "data-testid": "redirect-loading" }),
}));

vi.mock("@/components/route-progress", () => ({
  startRouteProgress: vi.fn(),
}));

vi.mock("./landing-page", () => ({
  default: () => createElement("main", { "data-testid": "public-landing" }),
}));

import RootRoute from "./root-route";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(createElement(RootRoute)));
  return container;
}

beforeEach(() => {
  state.user = null;
  state.replace.mockClear();
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("root route", () => {
  it("keeps unauthenticated visitors on the public landing page", () => {
    const page = mount();

    expect(page.querySelector('[data-testid="public-landing"]')).not.toBeNull();
    expect(state.replace).not.toHaveBeenCalled();
  });

  it("sends an authenticated visitor to the protected dashboard", () => {
    state.user = { id: "user-1", name: "Test User", email: "test@example.test", role: "ADMIN" };
    const page = mount();

    expect(page.querySelector('[data-testid="redirect-loading"]')).not.toBeNull();
    expect(state.replace).toHaveBeenCalledWith("/dashboard");
  });
});
