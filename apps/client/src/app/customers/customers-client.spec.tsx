import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthSession } from "@/components/auth-boundary";
import { apiFetch } from "@/lib/api";
import { CustomersPageClient } from "./customers-client";

vi.mock("@/components/auth-boundary", () => ({ useAuthSession: vi.fn() }));
vi.mock("@/components/system-settings-provider", () => ({
  useSystemSettings: () => ({ formatDateTime: (value: string | Date | null | undefined) => value ? String(value) : "—" }),
}));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/import-sync", () => ({ useImportModuleRefresh: vi.fn() }));

const customer = {
  id: "customer-1",
  code: "ACME",
  name: "Acme Wholesale",
  contactPerson: "Sam Lee",
  email: "sales@acme.example",
  phone: null,
  address: "1 Market Street",
  city: "Pune",
  state: "MH",
  country: "India",
  taxNumber: null,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  _count: { salesOrders: 2 },
};

function response(data: unknown, ok = true) {
  return { ok, json: vi.fn().mockResolvedValue(data) } as unknown as Response;
}

describe("CustomersPageClient", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.mocked(useAuthSession).mockReturnValue({
      user: { id: "user-1", name: "Admin", email: "admin@example.test", role: "ADMIN" },
      setUser: vi.fn(),
      setAuthUnavailable: vi.fn(),
    });
    vi.mocked(apiFetch).mockImplementation(async (input, init) => {
      const path = new URL(String(input), "http://localhost:4001").pathname;
      if (path === "/customers" && !init?.method) {
        return response({ data: [customer], total: 1, page: 1, pageSize: 10, pageCount: 1 });
      }
      if (path === "/customers/customer-1") return response({ ...customer, salesOrders: [] });
      if (path === "/customers" && init?.method === "POST") return response({ ...customer });
      throw new Error(`Unexpected customer API request: ${path}`);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it("loads the customer list and shows its order count", async () => {
    await act(async () => root.render(<CustomersPageClient />));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 220));
    });

    expect(apiFetch).toHaveBeenCalled();
    expect(container.querySelector("h1")?.textContent).toContain("Customers");
    expect(container.textContent).toContain("Acme Wholesale");
    expect(container.textContent).toContain("sales@acme.example");
    expect(container.textContent).toContain("2");
  });

  it("creates a customer through the paginated customer API", async () => {
    const addCustomer = () => Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Add Customer"));
    await act(async () => root.render(<CustomersPageClient />));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 220));
    });
    await act(async () => addCustomer()?.click());

    const form = container.querySelector("form");
    expect(form).not.toBeNull();
    const inputs = form?.querySelectorAll("input");
    if (!inputs || inputs.length < 2) throw new Error("Expected customer form fields");
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setValue?.call(inputs[0], "NEW-CUSTOMER");
      inputs[0].dispatchEvent(new Event("input", { bubbles: true }));
      setValue?.call(inputs[1], "New Customer");
      inputs[1].dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const post = vi.mocked(apiFetch).mock.calls.find(([, init]) => init?.method === "POST");
    expect(post).toBeDefined();
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
      code: "NEW-CUSTOMER",
      name: "New Customer",
      isActive: true,
    });
    expect(container.textContent).toContain("Customer created.");
  });

  it("hides customer mutation controls from viewers", async () => {
    vi.mocked(useAuthSession).mockReturnValue({
      user: { id: "user-2", name: "Viewer", email: "viewer@example.test", role: "VIEWER" },
      setUser: vi.fn(),
      setAuthUnavailable: vi.fn(),
    });

    await act(async () => root.render(<CustomersPageClient />));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 220));
    });

    expect(Array.from(container.querySelectorAll("button")).some((button) =>
      button.textContent?.includes("Add Customer") || button.textContent?.includes("Edit"),
    )).toBe(false);
  });
});
