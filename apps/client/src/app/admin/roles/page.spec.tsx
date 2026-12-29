import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import RolesPage from "./page";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/components/auth-boundary", () => ({
  useAuthSession: () => ({ user: { id: "admin-1", role: "ADMIN" } }),
}));

const users = [
  { id: "u1", name: "Admin User", username: "admin", email: "admin@example.test", role: "ADMIN", isActive: true },
  { id: "u2", name: "Manager User", username: "manager", email: "manager@example.test", role: "MANAGER", isActive: true },
  { id: "u3", name: "Supervisor User", username: "supervisor", email: "supervisor@example.test", role: "SUPERVISOR", isActive: true },
  { id: "u4", name: "Operator User", username: "operator", email: "operator@example.test", role: "OPERATOR", isActive: true },
  { id: "u5", name: "Viewer User", username: "viewer", email: "viewer@example.test", role: "VIEWER", isActive: false },
];

function response(data: unknown, ok = true) {
  return { ok, json: vi.fn().mockResolvedValue(data) } as unknown as Response;
}

describe("RolesPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.mocked(apiFetch).mockResolvedValue(response({
      data: users,
      total: users.length,
      page: 1,
      pageCount: 1,
    }));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function mount() {
    await act(async () => root.render(<RolesPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  }

  function clickButton(text: string) {
    const button = [...container.querySelectorAll("button")]
      .find((candidate) => candidate.textContent?.includes(text));
    expect(button).not.toBeUndefined();
    act(() => button?.click());
  }

  it("loads actual role assignments and displays role statistics", async () => {
    await mount();
    expect(container.textContent).toContain("Total Assigned Users");
    expect(container.textContent).toContain("Administrator Accounts");
    expect(apiFetch).toHaveBeenCalledWith("/admin/users?page=1&pageSize=100", { cache: "no-store" });
  });

  it("opens role details, compares roles, and previews a selected user's role", async () => {
    await mount();

    clickButton("Role Directory");
    expect(container.textContent).toContain("Assigned users");
    clickButton("View Details");
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    const closeButton = container.querySelector<HTMLButtonElement>('button[aria-label="Close role details"]');
    expect(closeButton).not.toBeNull();
    act(() => closeButton?.click());

    clickButton("Role Comparison");
    const checkboxes = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    await act(async () => {
      checkboxes[0].click();
      checkboxes[1].click();
    });
    expect(container.textContent).toContain("Permission difference");

    clickButton("Access Preview");
    const select = [...container.querySelectorAll<HTMLSelectElement>("select")]
      .find((candidate) => candidate.options[0]?.textContent === "Choose a user");
    expect(select).not.toBeNull();
    await act(async () => {
      if (!select) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, "u2");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain("Backend-enforced modules");
    expect(container.textContent).toContain("Frontend navigation visibility");
  });
});
