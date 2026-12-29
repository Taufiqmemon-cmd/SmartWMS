import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock("@/lib/api", () => ({
  apiFetch: api.fetch,
}));

import { AdminPinGate } from "@/components/admin-pin-gate";

let root: Root | undefined;
let container: HTMLDivElement | undefined;

function mount(onVerified: () => void) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(createElement(AdminPinGate, { onVerified }, "Protected content")));
}

describe("AdminPinGate", () => {
  beforeEach(() => {
    api.fetch.mockReset();
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = undefined;
    container = undefined;
  });

  it("checks PIN status and verifies the current administrator session", async () => {
    api.fetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ configured: true, verified: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ verified: true }),
      });
    const onVerified = vi.fn();

    await act(async () => {
      mount(onVerified);
      await Promise.resolve();
    });

    const inputs = Array.from(container?.querySelectorAll<HTMLInputElement>('input[aria-label^="PIN digit"]') ?? []);
    expect(inputs).toHaveLength(4);

    await act(async () => {
      inputs.forEach((input, index) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, String(index + 1));
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await Promise.resolve();
    });

    await act(async () => {
      const unlock = Array.from(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        .find((button) => button.textContent?.includes("Unlock"));
      unlock?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.fetch).toHaveBeenNthCalledWith(2, "/admin/pin/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: "1234" }),
    });
    expect(onVerified).toHaveBeenCalledOnce();
    expect(container?.textContent).toContain("Protected content");
  });
});
