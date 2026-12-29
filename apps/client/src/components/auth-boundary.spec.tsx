import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  pathname: "/dashboard",
  apiFetch: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => state.pathname, useRouter: () => ({ replace: state.replace }) }));
vi.mock("@/lib/api", () => ({ apiFetch: state.apiFetch }));
vi.mock("@/components/app-sidebar", () => ({ AppSidebar: ({ onSignOut, signingOut }: { onSignOut: () => void; signingOut: boolean }) => createElement("button", { type: "button", onClick: onSignOut, disabled: signingOut }, "Logout") }));
vi.mock("@/components/route-progress", () => ({ startRouteProgress: vi.fn() }));
vi.mock("@/components/import-sync-monitor", () => ({ ImportSyncMonitor: () => null }));
vi.mock("@/components/smartwms-assistant", () => ({ SmartWmsAssistant: () => null }));
vi.mock("@/components/system-settings-provider", () => ({ SystemSettingsProvider: ({ children }: { children: React.ReactNode }) => children }));

import { AuthBoundary, useAuthSession, type AuthUser } from "./auth-boundary";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function Probe() {
  const { user } = useAuthSession();
  return createElement("p", { "data-testid": "session-user" }, user?.email ?? "signed-out");
}

function mount(initialUser: AuthUser | null = { id: "u1", name: "Test User", email: "user@example.test", role: "OPERATOR" }) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(createElement(AuthBoundary, { initialUser }, createElement(Probe))));
  return container;
}

function clickLogout(page: HTMLElement) {
  const button = page.querySelector('button[type="button"]');
  if (!button) throw new Error("Logout action was not rendered");
  button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  state.pathname = "/dashboard";
  state.replace.mockImplementation((path: string) => { state.pathname = path; });
  state.apiFetch.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("AuthBoundary session and logout", () => {
  it("redirects anonymous protected-route visits back to login with the route preserved", () => {
    mount(null);
    expect(state.replace).toHaveBeenCalledWith("/login?next=%2Fdashboard");
  });

  it("posts logout, clears client auth state, and redirects to login", async () => {
    const page = mount();
    state.apiFetch.mockImplementation((path: string) => Promise.resolve(path === "/auth/logout" ? { ok: true } : { ok: false }));
    await act(async () => { clickLogout(page); });

    expect(state.apiFetch).toHaveBeenCalledWith("/auth/logout", { method: "POST" });
    expect(page.querySelector('[data-testid="session-user"]')?.textContent).toBe("signed-out");
    expect(state.replace).toHaveBeenCalledWith("/login");
  });

  it("keeps the session and shows safe feedback when logout fails", async () => {
    const page = mount();
    state.apiFetch.mockImplementation((path: string) => Promise.resolve(path === "/auth/logout" ? { ok: false, status: 500 } : { ok: false }));
    await act(async () => { clickLogout(page); });

    expect(page.querySelector('[data-testid="session-user"]')?.textContent).toBe("user@example.test");
    expect(page.querySelector('[role="alert"]')?.textContent).toBe("Unable to sign out. Please try again.");
    expect(state.replace).not.toHaveBeenCalled();
  });
});
