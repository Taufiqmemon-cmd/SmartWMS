import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import UserManagementPage from "./page";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/auth-boundary", () => ({
  useAuthSession: () => ({ user: { id: "admin-1", role: "ADMIN" } }),
}));
vi.mock("@/components/system-settings-provider", () => ({
  useSystemSettings: () => ({ formatDateTime: (value: string) => value }),
}));

const user = {
  id: "user-1",
  name: "Riya Shah",
  username: "riya",
  email: "riya@example.test",
  role: "OPERATOR",
  isActive: true,
  createdAt: "2026-01-02T03:04:00.000Z",
  lastLoginAt: null,
};

function response(data: unknown, ok = true) {
  return { ok, json: vi.fn().mockResolvedValue(data) } as unknown as Response;
}

describe("UserManagementPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.mocked(apiFetch).mockImplementation(async (input, init) => {
      const path = String(input);
      if (path.startsWith("/admin/users?")) return response({ data: [user], total: 1, page: 1, pageCount: 1 });
      if (path === "/admin/users/user-1" && init?.method === "PATCH") return response(user);
      if (path === "/admin/users" && init?.method === "POST") return response(user);
      throw new Error(`Unexpected admin API request: ${path}`);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function mount() {
    await act(async () => root.render(<UserManagementPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  }

  it("loads the paginated user list and applies role changes immediately", async () => {
    await mount();
    expect(container.textContent).toContain("Riya Shah");

    const roleSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Role for Riya Shah"]');
    expect(roleSelect).not.toBeNull();
    await act(async () => {
      if (!roleSelect) return;
      roleSelect.value = "MANAGER";
      roleSelect.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(apiFetch).toHaveBeenCalledWith("/admin/users/user-1", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ role: "MANAGER" }),
    }));
  });

  it("keeps the role selector and status badge in separate, usable table columns", async () => {
    await mount();

    const table = container.querySelector("table");
    const headers = [...(table?.querySelectorAll("thead th") ?? [])].map((header) => header.textContent);
    const roleSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Role for Riya Shah"]');
    const roleCell = roleSelect?.closest("td");
    const statusCell = roleCell?.nextElementSibling;
    const statusBadge = statusCell?.querySelector("span");

    expect(headers).toEqual(["User", "Role", "Status", "Last login", "Created", "Actions"]);
    expect(table?.className).toContain("min-w-[1200px]");
    expect(roleCell?.className).toContain("align-middle");
    expect(roleSelect?.className).toContain("w-full");
    expect(statusCell?.className).toContain("align-middle");
    expect(statusBadge?.textContent).toBe("Active");
    expect(statusBadge?.className).toContain("whitespace-nowrap");
    expect(table?.parentElement?.getAttribute("aria-label")).toBe("User accounts table");
    expect(table?.parentElement?.getAttribute("tabindex")).toBe("0");
  });

  it("opens a create-user dialog and posts the entered fields", async () => {
    await mount();
    const createButton = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Create user"));
    await act(async () => createButton?.click());
    expect(container.textContent).toContain("Create account");

    const values: Record<string, string> = {
      "Full name": "Aman Verma",
      Username: "aman",
      Email: "aman@example.test",
      "Temporary password": "LongPassword123!",
    };
    for (const [label, value] of Object.entries(values)) {
      const input = [...container.querySelectorAll("input")]
        .find((candidate) => candidate.parentElement?.textContent?.startsWith(label));
      expect(input).not.toBeNull();
      await act(async () => {
        if (!input) return;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }

    const form = container.querySelector("form");
    await act(async () => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(apiFetch).toHaveBeenCalledWith("/admin/users", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        name: "Aman Verma",
        username: "aman",
        email: "aman@example.test",
        role: "OPERATOR",
        password: "LongPassword123!",
      }),
    }));
  });
});
