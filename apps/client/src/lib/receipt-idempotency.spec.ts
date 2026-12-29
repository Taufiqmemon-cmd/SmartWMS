import { describe, expect, it, vi } from 'vitest';
import { clearReceiptAttempt, getReceiptAttempt, readReceiptAttempt } from '@/lib/receipt-idempotency';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key); },
    setItem: (key, value) => { values.set(key, String(value)); },
  };
}

describe('receipt idempotency storage', () => {
  it('reuses the same key and payload across equivalent retries', () => {
    const storage = memoryStorage();
    const createKey = vi.fn(() => 'receipt-key-1');
    const items = [{ purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: 2 }];

    const first = getReceiptAttempt(storage, 'po-1', items, createKey);
    const retry = getReceiptAttempt(storage, 'po-1', [{ ...items[0], quantity: '2.000' }], createKey);

    expect(retry).toEqual(first);
    expect(createKey).toHaveBeenCalledOnce();
    expect(readReceiptAttempt(storage, 'po-1')).toEqual(first);
  });

  it('assigns a new key when the logical receipt payload changes', () => {
    const storage = memoryStorage();
    const createKey = vi.fn().mockReturnValueOnce('receipt-key-1').mockReturnValueOnce('receipt-key-2');

    const first = getReceiptAttempt(storage, 'po-1', [
      { purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: 2 },
    ], createKey);
    const changed = getReceiptAttempt(storage, 'po-1', [
      { purchaseOrderItemId: 'line-1', locationId: 'loc-2', quantity: 2 },
    ], createKey);

    expect(changed.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(changed.items[0].locationId).toBe('loc-2');
  });

  it('clears the stored attempt after a confirmed receipt', () => {
    const storage = memoryStorage();
    getReceiptAttempt(storage, 'po-1', [
      { purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: 2 },
    ], () => 'receipt-key-1');

    clearReceiptAttempt(storage, 'po-1');

    expect(readReceiptAttempt(storage, 'po-1')).toBeNull();
  });
});
