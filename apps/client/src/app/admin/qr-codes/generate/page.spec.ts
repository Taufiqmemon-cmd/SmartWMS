import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import { buildQrPayload, encodeQrLabel } from "./qr-label";

describe("SmartWMS QR encoder", () => {
  const payload = "SMARTWMS:PRODUCT:product_123";
  it("generates a PNG data URL with an appropriate error-correction level", async () => {
    const dataUrl = await QRCode.toDataURL(payload, { errorCorrectionLevel: "Q", width: 240, margin: 3 });
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });
  it("generates an SVG label from the same scanner-compatible payload", async () => {
    const svg = await QRCode.toString(payload, { type: "svg", errorCorrectionLevel: "Q", width: 240, margin: 3 });
    expect(svg).toContain("<svg");
    expect(svg).toContain("viewBox");
  });
  it("builds a location payload and generates local PNG and SVG without registration", async () => {
    const locationPayload = buildQrPayload("LOCATION", "19533fde-f3b2-4879-8357-651882e85aee");
    expect(locationPayload).toBe("SMARTWMS:LOCATION:19533fde-f3b2-4879-8357-651882e85aee");
    const image = await encodeQrLabel(locationPayload);
    expect(image.png).toMatch(/^data:image\/png;base64,/);
    expect(image.svg).toContain("<svg");
    expect(image.svg).toContain("viewBox");
  });
  it("rejects empty or unsafe entity IDs before encoding", () => {
    expect(() => buildQrPayload("PRODUCT", " ")).toThrow("Select a valid existing entity");
    expect(() => buildQrPayload("LOCATION", "bad/id")).toThrow("Select a valid existing entity");
  });
});
