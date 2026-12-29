import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import ImportCenterPage from "./page";

describe("ImportCenterPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("shows the temporary unavailable state without mounting import controls", async () => {
    await act(async () => root.render(<ImportCenterPage />));
    expect(container.textContent).toContain("Import Center temporarily unavailable");
    expect(container.querySelector('input[type="file"]')).toBeNull();
  });
});
