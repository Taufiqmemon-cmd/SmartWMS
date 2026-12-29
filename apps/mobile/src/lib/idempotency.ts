import * as SecureStore from 'expo-secure-store';

interface StoredOperation {
  fingerprint: string;
  key: string;
}

function storageKey(scope: string): string {
  return `smartwms_operation_${encodeURIComponent(scope)}`;
}

function createOperationKey(): string {
  return `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export async function getOperationKey(scope: string, fingerprint: string): Promise<string> {
  const key = storageKey(scope);
  const storedValue = await SecureStore.getItemAsync(key);
  if (storedValue) {
    try {
      const operation = JSON.parse(storedValue) as StoredOperation;
      if (operation.fingerprint === fingerprint && operation.key) return operation.key;
    } catch {
      await SecureStore.deleteItemAsync(key);
    }
  }

  const operationKey = createOperationKey();
  await SecureStore.setItemAsync(key, JSON.stringify({ fingerprint, key: operationKey } satisfies StoredOperation));
  return operationKey;
}

export async function clearOperationKey(scope: string): Promise<void> {
  await SecureStore.deleteItemAsync(storageKey(scope));
}
