import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api';
import QrCodeManagementPage from './page';

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('@/components/auth-boundary', () => ({ useAuthSession: () => ({ user: { id: 'admin-1', role: 'ADMIN' } }) }));

const stats = { total: 4, active: 3, inactive: 1, products: 2, locations: 2, scans: 9, recent: [] };
const row = {
  id: 'qr-record-1', payload: 'SMARTWMS:LOCATION:location-1', isActive: true, createdAt: '2026-12-23T00:00:00.000Z',
  lastScanAt: '2026-12-24T14:30:00.000Z', scanCount: 0, product: null,
  location: { id: 'location-1', code: 'A-01', name: 'A-01', warehouse: { name: 'Warehouse', code: 'WH-1' } },
  createdBy: { name: 'Administrator' }, _count: { scans: 0 },
};

function response(data: unknown, ok = true) {
  return { ok, json: async () => data } as Response;
}

describe('QR management dashboard', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    vi.mocked(apiFetch).mockImplementation(async (path) => {
      if (String(path) === '/qr-codes/stats') return response(stats);
      if (String(path).startsWith('/qr-codes/registry?')) return response({ data: [row], pageCount: 3 });
      throw new Error(`Unexpected request ${String(path)}`);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function mount() {
    await act(async () => root.render(<QrCodeManagementPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  }

  it('renders API statistics and registered records, and sends actual filter/sort/search values', async () => {
    await mount();
    expect(container.textContent).toContain('QR Code Management');
    expect(container.textContent).toContain('4');
    expect(container.textContent).toContain('SMARTWMS:LOCATION:location-1');
    expect(container.textContent).toContain('NOT REGISTERED');
    expect(container.textContent).toContain('Registered by');
    expect(container.textContent).toContain('Administrator');
    expect(container.textContent).toContain('Last scanned');
    expect(container.textContent).not.toContain('Never');

    const type = container.querySelector<HTMLSelectElement>('select[aria-label="Filter QR type"]');
    await act(async () => {
      if (!type) return;
      type.value = 'LOCATION';
      type.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(vi.mocked(apiFetch).mock.calls.some(([path]) => String(path).includes('type=LOCATION'))).toBe(true);

    const status = container.querySelector<HTMLSelectElement>('select[aria-label="Filter QR status"]');
    await act(async () => {
      if (!status) return;
      status.value = 'active';
      status.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(vi.mocked(apiFetch).mock.calls.some(([path]) => String(path).includes('status=active'))).toBe(true);

    const sort = container.querySelector<HTMLSelectElement>('select[aria-label="Sort QR registry"]');
    await act(async () => {
      if (!sort) return;
      sort.value = 'scanCount';
      sort.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(vi.mocked(apiFetch).mock.calls.some(([path]) => String(path).includes('sort=scanCount'))).toBe(true);

    const search = container.querySelector<HTMLInputElement>('input[aria-label="Search QR registry"]');
    await act(async () => {
      if (!search) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, 'A-01');
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(vi.mocked(apiFetch).mock.calls.some(([path]) => String(path).includes('search=A-01'))).toBe(true);
    expect(container.querySelector('a[href="/admin/qr-codes/generate"]')).not.toBeNull();
    expect(container.querySelector('a[href="/admin/qr-codes/bulk"]')).not.toBeNull();
    expect(container.querySelector('a[href="/admin/qr-codes/labels"]')).not.toBeNull();
  });

  it('distinguishes authentication errors and retries the real data request', async () => {
    let statsCalls = 0;
    vi.mocked(apiFetch).mockImplementation(async (path) => {
      if (String(path) === '/qr-codes/stats') return ++statsCalls === 1 ? response(null, false) : response(stats);
      if (String(path).startsWith('/qr-codes/registry?')) return response({ data: [], pageCount: 1 });
      throw new Error(`Unexpected request ${String(path)}`);
    });
    vi.mocked(apiFetch).mockImplementationOnce(async () => ({ status: 401, ok: false } as Response));
    await mount();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Authentication required');
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Retry');
    await act(async () => {
      retry?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(statsCalls).toBeGreaterThan(0);
  });

  it('shows the honest empty registry state when the API returns no records', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path) => {
      if (String(path) === '/qr-codes/stats') return response({ total: 0, active: 0, inactive: 0, products: 0, locations: 0, scans: 0, recent: [] });
      if (String(path).startsWith('/qr-codes/registry?')) return response({ data: [], pageCount: 1 });
      throw new Error(`Unexpected request ${String(path)}`);
    });
    await mount();
    expect(container.textContent).toContain('No QR labels registered yet');
    expect(container.textContent).toContain('Generate label');
    expect(container.textContent).toContain('Bulk registration');
    expect(container.textContent).not.toContain('Sample product');
  });
});
