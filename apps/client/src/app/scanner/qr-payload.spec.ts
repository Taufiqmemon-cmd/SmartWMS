import { describe, expect, it } from "vitest";
import { parseSmartWmsQrPayload } from "./qr-payload";

describe("SmartWMS QR payloads", () => {
  it("accepts product identifiers", () => {
    expect(parseSmartWmsQrPayload("SMARTWMS:PRODUCT:product_123")).toEqual({ type: "PRODUCT", id: "product_123" });
  });

  it("accepts location identifiers case-insensitively", () => {
    expect(parseSmartWmsQrPayload("smartwms:location:loc-123")).toEqual({ type: "LOCATION", id: "loc-123" });
  });

  it.each(["", "SMARTWMS:PALLET:p1", "SMARTWMS:PRODUCT:", "https://example.test/product/123", "SMARTWMS:PRODUCT:bad/id"])(
    "rejects unsupported payload %s",
    (payload) => expect(() => parseSmartWmsQrPayload(payload)).toThrow("not a supported SmartWMS"),
  );
});
