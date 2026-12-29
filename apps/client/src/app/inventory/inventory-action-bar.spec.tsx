import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { InventoryActionBar } from "./inventory-action-bar";

describe("InventoryActionBar", () => {
  it("renders four responsive, accessible actions and links to the location create flow", () => {
    const markup = renderToStaticMarkup(
      <InventoryActionBar onAddStock={vi.fn()} onUploadCsv={vi.fn()} onScan={vi.fn()} />,
    );

    expect(markup).toContain('aria-label="Inventory quick actions"');
    expect(markup).toContain('href="/locations?create=1"');
    expect(markup).toContain("Add Stock");
    expect(markup).toContain("Upload CSV");
    expect(markup).toContain("Scan");
    expect(markup).toContain("Add Location");
    expect(markup).toContain("grid-cols-2");
    expect(markup).toContain("sm:flex");
  });

  it("hides mutation and location actions for restricted roles", () => {
    const markup = renderToStaticMarkup(
      <InventoryActionBar
        onAddStock={vi.fn()}
        onUploadCsv={vi.fn()}
        onScan={vi.fn()}
        canMutate={false}
        canAddLocation={false}
      />,
    );

    expect(markup).not.toContain("Add Stock");
    expect(markup).not.toContain("Upload CSV");
    expect(markup).not.toContain("Add Location");
    expect(markup).toContain("Scan");
  });
});
