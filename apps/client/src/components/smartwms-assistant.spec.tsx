import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SmartWmsAssistant } from "./smartwms-assistant";

describe("SmartWmsAssistant", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ answer: "Use /locations to create a warehouse location." }),
      { status: 200, headers: { "content-type": "application/json" } },
    )));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("keeps the assistant closed until requested and exposes workflow examples", async () => {
    await act(async () => root.render(<SmartWmsAssistant />));

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    const openButton = container.querySelector<HTMLButtonElement>('[aria-label="Open SmartWMS AI Assistant"]');
    expect(openButton).not.toBeNull();
    await act(async () => openButton?.click());

    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("How do I import warehouse data?");
    expect(container.querySelector('textarea[aria-label="Ask SmartWMS AI Assistant"]')).not.toBeNull();
  });

  it("shows a clear assistant response and sends a bounded conversation payload", async () => {
    await act(async () => root.render(<SmartWmsAssistant />));
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Open SmartWMS AI Assistant"]')?.click());

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea");
    expect(textarea).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(textarea, "How can I create a location?");
      textarea?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label="Send message"]')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.textContent).toContain("Use /locations to create a warehouse location.");
    const fetchMock = vi.mocked(fetch);
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      question: "How can I create a location?",
      history: [],
    });
  });

  it("renders provider configuration failures without crashing the chat", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ message: "SmartWMS AI is not configured. Set backend AI variables." }),
      { status: 503, headers: { "content-type": "application/json" } },
    )));
    await act(async () => root.render(<SmartWmsAssistant />));
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Open SmartWMS AI Assistant"]')?.click());
    const textarea = container.querySelector<HTMLTextAreaElement>("textarea");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(textarea, "How do I import?");
      textarea?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label="Send message"]')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("not configured");
  });
});
