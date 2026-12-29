import QRCode from "qrcode";

export type QrEntityType = "PRODUCT" | "LOCATION";

export function buildQrPayload(type: QrEntityType, entityId: string): string {
  const id = entityId.trim();
  if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    throw new Error("Select a valid existing entity before generating its QR label.");
  }
  return `SMARTWMS:${type}:${id}`;
}

export async function encodeQrLabel(payload: string) {
  const [png, svg] = await Promise.all([
    QRCode.toDataURL(payload, { errorCorrectionLevel: "Q", width: 480, margin: 3 }),
    QRCode.toString(payload, { type: "svg", errorCorrectionLevel: "Q", width: 480, margin: 3 }),
  ]);
  return { png, svg };
}
