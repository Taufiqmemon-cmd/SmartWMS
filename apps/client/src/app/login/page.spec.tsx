import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  replace: vi.fn(),
  setUser: vi.fn(),
  setAuthUnavailable: vi.fn(),
}));

vi.mock("@/lib/api", () => ({ apiFetch: state.apiFetch }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: state.replace }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => createElement("a", { href, ...props }, children) }));
vi.mock("@/components/auth-boundary", () => ({ useAuthSession: () => ({ setUser: state.setUser, setAuthUnavailable: state.setAuthUnavailable }) }));
vi.mock("@/components/loading-system", () => ({
  LoadingButton: ({ pending, pendingLabel, children, ...props }: { pending: boolean; pendingLabel: string; children: React.ReactNode }) =>
    createElement("button", { ...props, disabled: pending, "aria-busy": pending }, pending ? pendingLabel : children),
}));
vi.mock("@/components/route-progress", () => ({ startRouteProgress: vi.fn() }));

import LoginPage from "./page";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(createElement(LoginPage)));
  return container;
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    json: async () => body,
  } as Response;
}

function submit(container: HTMLElement) {
  const form = container.querySelector("form");
  if (!form) throw new Error("Login form was not rendered");
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

function setInput(page: HTMLElement, selector: string, value: string) {
  const input = page.querySelector<HTMLInputElement>(selector);
  if (!input) throw new Error(`Input ${selector} was not rendered`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.history.replaceState({}, "", "/login?next=%2Fshipments");
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.useRealTimers();
});

describe("LoginPage", () => {
  it("renders accessible login controls and password visibility toggle", () => {
    const page = mount();
    expect(page.querySelector<HTMLInputElement>('input[autocomplete="username"]')?.required).toBe(true);
    expect(page.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')?.required).toBe(true);
    expect(page.querySelector('input[autocomplete="current-password"]')?.getAttribute("type")).toBe("password");
    expect(page.querySelector('button[aria-label="Show password"]')).not.toBeNull();
    expect(page.textContent).toContain("Username or email");
    expect(page.querySelector('button[type="submit"]')?.textContent).toBe("Sign in");
  });

  it("accepts identifier/password input and toggles password visibility", () => {
    const page = mount();
    setInput(page, 'input[autocomplete="username"]', "operator@example.test");
    setInput(page, 'input[autocomplete="current-password"]', "safe-test-password");
    expect(page.querySelector<HTMLInputElement>('input[autocomplete="username"]')?.value).toBe("operator@example.test");
    expect(page.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')?.value).toBe("safe-test-password");
    const toggle = page.querySelector<HTMLButtonElement>('button[aria-label="Show password"]');
    act(() => toggle?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(page.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')?.type).toBe("text");
  });

  it("submits the expected payload, synchronizes auth state, and preserves the next redirect", async () => {
    const page = mount();
    setInput(page, 'input[autocomplete="username"]', "operator@example.test");
    setInput(page, 'input[autocomplete="current-password"]', "test-password-value");
    state.apiFetch.mockResolvedValueOnce(jsonResponse(200, { user: { id: "u1", name: "User", email: "u@example.test", role: "OPERATOR" } }));
    await act(async () => { submit(page); });

    expect(state.apiFetch).toHaveBeenCalledWith("/auth/login", expect.objectContaining({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "operator@example.test", password: "test-password-value" }),
    }));
    expect(state.apiFetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(state.setUser).toHaveBeenCalledWith({ id: "u1", name: "User", email: "u@example.test", role: "OPERATOR" });
    expect(state.setAuthUnavailable).toHaveBeenCalledWith(false);
    expect(state.replace).toHaveBeenCalledWith("/shipments");
  });

  it.each([
    [400, "Enter a valid username or email and password."],
    [401, "Username or password is incorrect."],
    [429, "Too many sign-in attempts. Please try again later."],
    [500, "Sign-in is temporarily unavailable. Please try again later."],
    [503, "Sign-in is temporarily unavailable. Please try again later."],
  ])("shows safe HTTP %s feedback", async (status, message) => {
    const page = mount();
    state.apiFetch.mockResolvedValueOnce(jsonResponse(status, { message: "database stack secret" }));
    await act(async () => { submit(page); });
    expect(page.querySelector('[role="alert"]')?.textContent).toBe(message);
    expect(state.replace).not.toHaveBeenCalled();
  });

  it("shows a stable message when the backend is unreachable", async () => {
    const page = mount();
    state.apiFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => { submit(page); });
    expect(page.querySelector('[role="alert"]')?.textContent).toBe("Unable to connect to SmartWMS. Check your connection and try again.");
  });

  it("prevents duplicate requests and exposes its pending state", async () => {
    const page = mount();
    state.apiFetch.mockReturnValueOnce(new Promise<Response>(() => undefined));
    await act(async () => {
      submit(page);
      submit(page);
    });
    expect(state.apiFetch).toHaveBeenCalledTimes(1);
    expect(page.querySelector('button[type="submit"]')?.disabled).toBe(true);
    expect(page.querySelector('button[type="submit"]')?.textContent).toContain("Signing in");
  });

  it("ends the pending state with a safe timeout message", async () => {
    vi.useFakeTimers();
    const page = mount();
    state.apiFetch.mockImplementation((_path: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    act(() => { submit(page); });
    expect(page.querySelector('button[type="submit"]')?.disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(page.querySelector('[role="alert"]')?.textContent).toBe("Sign-in timed out. Check your connection and try again.");
    expect(page.querySelector('button[type="submit"]')?.disabled).toBe(false);
  });
});
