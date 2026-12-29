import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api';
import GenerateQrPage from './page';

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }));

describe('GenerateQrPage local generation', () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalCreateObjectUrl: PropertyDescriptor | undefined;
  let originalRevokeObjectUrl: PropertyDescriptor | undefined;
  let originalPrint: PropertyDescriptor | undefined;
  const locationId = '19533fde-f3b2-4879-8357-651882e85aee';

  beforeEach(() => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    originalCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    originalRevokeObjectUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    originalPrint = Object.getOwnPropertyDescriptor(window, 'print');
    vi.mocked(apiFetch).mockImplementation(async (input) => {
      const path = String(input);
      const data = path.startsWith('/locations')
        ? [{ id: locationId, code: 'A-89-2', name: 'A-89-2', isActive: true, warehouse: { code: 'DEMO', name: 'Imported Demo Warehouse' } }]
        : [{ id: 'product_123', sku: 'SKU-123', name: 'Sample product', isActive: true }];
      return { ok: true, json: async () => ({ data }) } as Response;
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    if (originalCreateObjectUrl) Object.defineProperty(URL, 'createObjectURL', originalCreateObjectUrl);
    else Reflect.deleteProperty(URL, 'createObjectURL');
    if (originalRevokeObjectUrl) Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectUrl);
    else Reflect.deleteProperty(URL, 'revokeObjectURL');
    if (originalPrint) Object.defineProperty(window, 'print', originalPrint);
    else Reflect.deleteProperty(window, 'print');
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('creates and downloads a not-registered location label without calling registration', async () => {
    await act(async () => root.render(<GenerateQrPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 350)));
    const typeSelect = container.querySelector<HTMLSelectElement>('select');
    await act(async () => {
      if (!typeSelect) return;
      typeSelect.value = 'LOCATION';
      typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 350)));
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Existing location"]');
    await act(async () => {
      if (!select) return;
      select.value = locationId;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const localButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Generate local label'));
    await act(async () => {
      localButton?.click();
      await new Promise((resolve) => setTimeout(resolve, 2000));
    });

    expect(container.textContent).toContain('Generated locally · NOT REGISTERED');
    expect(container.querySelector(`img[alt="QR code for SMARTWMS:LOCATION:${locationId}"]`)).not.toBeNull();

    const clickedDownloads: Array<{ filename: string; href: string }> = [];
    const blobs: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: (blob: Blob) => { blobs.push(blob); return 'blob:smartwms-qr-svg'; } });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownloads.push({ filename: this.download, href: this.href });
    });
    const pngButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Download PNG'));
    const svgButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Download SVG'));
    await act(async () => { pngButton?.click(); svgButton?.click(); });
    expect(clickedDownloads.map((download) => download.filename)).toEqual([`${locationId}.png`, `${locationId}.svg`]);
    const pngBase64 = clickedDownloads[0].href.split(',')[1];
    expect(pngBase64).toBeTruthy();
    const pngBytes = Uint8Array.from(atob(pngBase64), (character) => character.charCodeAt(0));
    expect(pngBytes.byteLength).toBeGreaterThan(0);
    expect([...pngBytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(new DataView(pngBytes.buffer).getUint32(16)).toBe(480);
    expect(new DataView(pngBytes.buffer).getUint32(20)).toBe(480);
    expect(blobs).toHaveLength(1);
    expect(blobs[0].type).toBe('image/svg+xml');
    const svgDocument = new DOMParser().parseFromString(await blobs[0].text(), 'image/svg+xml');
    expect(svgDocument.querySelector('parsererror')).toBeNull();
    expect(svgDocument.documentElement.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(svgDocument.documentElement.getAttribute('width')).toBe('480');
    expect(svgDocument.documentElement.getAttribute('height')).toBe('480');
    expect(svgDocument.documentElement.getAttribute('viewBox')).toBeTruthy();
    const printLabel = container.querySelector<HTMLElement>('.qr-print-label');
    expect(printLabel?.textContent).toContain('Imported Demo Warehouse · A-89-2');
    expect(printLabel?.textContent).toContain(`Identifier: ${locationId}`);
    expect(printLabel?.textContent).toContain('NOT REGISTERED');
    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', { configurable: true, value: printSpy });
    const printButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Print label'));
    await act(async () => printButton?.click());
    expect(printSpy).toHaveBeenCalledOnce();
    expect(apiFetch).not.toHaveBeenCalledWith('/qr-codes/registry', expect.objectContaining({ method: 'POST' }));
  });

  it('sends a correlation ID for registration and shows the backend-confirmed payload', async () => {
    await act(async () => root.render(<GenerateQrPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 350)));
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Existing product"]');
    await act(async () => {
      if (!select) return;
      select.value = 'product_123';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    vi.mocked(apiFetch).mockImplementation(async (input, init) => {
      if (String(input) === '/qr-codes/registry' && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({ id: 'qr-1', payload: 'SMARTWMS:PRODUCT:product_123', isActive: true }),
          headers: new Headers({ 'x-request-id': new Headers(init.headers).get('x-request-id') ?? '' }),
        } as Response;
      }
      return { ok: true, json: async () => ({ data: [] }) } as Response;
    });
    const registerButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Register and generate'));
    await act(async () => {
      registerButton?.click();
      await new Promise((resolve) => setTimeout(resolve, 2000));
    });
    const call = vi.mocked(apiFetch).mock.calls.find(([path, init]) => String(path) === '/qr-codes/registry' && init?.method === 'POST');
    expect(call).toBeDefined();
    const headers = new Headers(call?.[1]?.headers);
    expect(headers.get('x-request-id')).toMatch(/^[A-Za-z0-9._-]{8,80}$/);
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ type: 'PRODUCT', entityId: 'product_123' });
    expect(container.textContent).toContain('QR registered');
    expect(container.textContent).toContain('SMARTWMS:PRODUCT:product_123');
  });
});
