export type SmartWmsQrPayload =
  | { type: "PRODUCT"; id: string }
  | { type: "LOCATION"; id: string };

export function parseSmartWmsQrPayload(value: string): SmartWmsQrPayload {
  const match = /^SMARTWMS:(PRODUCT|LOCATION):([A-Za-z0-9_-]{1,128})$/i.exec(value.trim());
  if (!match) throw new Error("This QR code is not a supported SmartWMS product or location label.");
  return { type: match[1].toUpperCase() as SmartWmsQrPayload["type"], id: match[2] };
}
