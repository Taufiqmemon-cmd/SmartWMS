export type ReceiptAttemptItem = {
  purchaseOrderItemId: string;
  locationId: string;
  quantity: number | string;
};

export type ReceiptAttempt = {
  idempotencyKey: string;
  fingerprint: string;
  items: ReceiptAttemptItem[];
};

type ReceiptAttemptStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function isReceiptAttemptItem(value: unknown): value is ReceiptAttemptItem {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'purchaseOrderItemId' in value &&
    typeof value.purchaseOrderItemId === 'string' &&
    'locationId' in value &&
    typeof value.locationId === 'string' &&
    'quantity' in value &&
    (typeof value.quantity === 'number' || typeof value.quantity === 'string'),
  );
}

function storageKey(purchaseOrderId: string) {
  return `smartwms:receipt-attempt:${purchaseOrderId}`;
}

function fingerprint(purchaseOrderId: string, items: ReceiptAttemptItem[]) {
  const normalized = items.map((item) => {
    const quantity = Number(item.quantity);
    if (!item.purchaseOrderItemId || !item.locationId || !Number.isFinite(quantity) || quantity <= 0) {
      throw new Error('Receipt retry data must contain valid lines and positive quantities.');
    }
    return {
      purchaseOrderItemId: item.purchaseOrderItemId,
      locationId: item.locationId,
      quantity: String(quantity),
    };
  });
  return JSON.stringify({ purchaseOrderId, items: normalized });
}

export function readReceiptAttempt(storage: ReceiptAttemptStorage, purchaseOrderId: string): ReceiptAttempt | null {
  const serialized = storage.getItem(storageKey(purchaseOrderId));
  if (!serialized) return null;

  const value: unknown = JSON.parse(serialized);
  if (
    !value ||
    typeof value !== 'object' ||
    !('idempotencyKey' in value) ||
    typeof value.idempotencyKey !== 'string' ||
    !('fingerprint' in value) ||
    typeof value.fingerprint !== 'string' ||
    !('items' in value) ||
    !Array.isArray(value.items) ||
    !value.items.every(isReceiptAttemptItem)
  ) {
    throw new Error('Stored receipt retry data is invalid. Clear this browser session before retrying.');
  }
  const items = value.items.map((item): ReceiptAttemptItem => ({ ...item }));
  if (fingerprint(purchaseOrderId, items) !== value.fingerprint) {
    throw new Error('Stored receipt retry data does not match its saved payload.');
  }
  return { idempotencyKey: value.idempotencyKey, fingerprint: value.fingerprint, items };
}

export function getReceiptAttempt(
  storage: ReceiptAttemptStorage,
  purchaseOrderId: string,
  items: ReceiptAttemptItem[],
  createKey: () => string = () => crypto.randomUUID(),
): ReceiptAttempt {
  const currentFingerprint = fingerprint(purchaseOrderId, items);
  const existing = readReceiptAttempt(storage, purchaseOrderId);
  if (existing?.fingerprint === currentFingerprint) return existing;

  const attempt = {
    idempotencyKey: createKey(),
    fingerprint: currentFingerprint,
    items: items.map((item) => ({ ...item, quantity: String(Number(item.quantity)) })),
  };
  storage.setItem(storageKey(purchaseOrderId), JSON.stringify(attempt));
  return attempt;
}

export function clearReceiptAttempt(storage: ReceiptAttemptStorage, purchaseOrderId: string) {
  storage.removeItem(storageKey(purchaseOrderId));
}
