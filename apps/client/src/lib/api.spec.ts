import { describe, it, expect, vi, beforeEach } from 'vitest';
import { apiFetch, apiUrl, isStockMutation } from '@/lib/api';

describe('apiFetch stock mutation detection', () => {
  beforeEach(() => {
    vi.spyOn(window, 'fetch').mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({}),
    } as unknown as Response);
  });

  describe('isStockMutation', () => {
    it('detects POST /inventory/adjust', () => {
      expect(isStockMutation('/inventory/adjust', { method: 'POST' })).toBe(true);
    });

    it('detects POST /inventory/transfer', () => {
      expect(isStockMutation('/inventory/transfer', { method: 'POST' })).toBe(true);
    });

    it('detects POST /inventory/import', () => {
      expect(isStockMutation('/inventory/import', { method: 'POST' })).toBe(true);
    });

    it('detects POST /orders/purchase/:id/receive', () => {
      expect(isStockMutation('/orders/purchase/abc-123/receive', { method: 'POST' })).toBe(true);
    });

    it('detects POST /orders/sales/:id/reservations', () => {
      expect(isStockMutation('/orders/sales/abc-123/reservations', { method: 'POST' })).toBe(true);
      expect(isStockMutation('/orders/sales/abc-123/reservations', { method: 'GET' })).toBe(false);
    });

    it('detects POST /orders/sales/:id/action with confirm', () => {
      expect(isStockMutation('/orders/sales/abc-123/action', { 
        method: 'POST', 
        body: JSON.stringify({ action: 'confirm' }) 
      })).toBe(true);
    });

    it('detects POST /orders/sales/:id/action with cancel', () => {
      expect(isStockMutation('/orders/sales/abc-123/action', { 
        method: 'POST', 
        body: JSON.stringify({ action: 'cancel' }) 
      })).toBe(true);
    });

    it('rejects POST /orders/sales/:id/action with other action', () => {
      expect(isStockMutation('/orders/sales/abc-123/action', { 
        method: 'POST', 
        body: JSON.stringify({ action: 'submit' }) 
      })).toBe(false);
    });

    it('detects POST /shipments/:id/dispatch', () => {
      expect(isStockMutation('/shipments/abc-123/dispatch', { method: 'POST' })).toBe(true);
    });

    it('detects POST /stock-audits/:id/post', () => {
      expect(isStockMutation('/stock-audits/abc-123/post', { method: 'POST' })).toBe(true);
    });

    it('detects POST /imports/upload with module=inventory', () => {
      const formData = new FormData();
      formData.append('module', 'inventory');
      expect(isStockMutation('/imports/upload', { method: 'POST', body: formData })).toBe(true);
    });

    it('rejects POST /imports/upload with other module', () => {
      const formData = new FormData();
      formData.append('module', 'products');
      expect(isStockMutation('/imports/upload', { method: 'POST', body: formData })).toBe(false);
    });

    it('rejects GET requests', () => {
      expect(isStockMutation('/inventory', { method: 'GET' })).toBe(false);
      expect(isStockMutation('/inventory/adjust', { method: 'GET' })).toBe(false);
    });

    it('rejects PATCH requests to non-mutation paths', () => {
      expect(isStockMutation('/products/abc-123', { method: 'PATCH' })).toBe(false);
    });
  });

  describe('apiFetch publishes on success', () => {
    it('calls publishStockChanged on successful mutation', async () => {
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
      const response = await apiFetch('/inventory/adjust', { 
        method: 'POST',
        body: JSON.stringify({ test: true })
      });
      
      expect(response.ok).toBe(true);
      expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ type: 'smartwms:stock-changed' }));
    });

    it('does not call publishStockChanged on failed mutation', async () => {
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
      vi.spyOn(window, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: vi.fn().mockResolvedValue({ message: 'Bad request' }),
      } as unknown as Response);
      
      const response = await apiFetch('/inventory/adjust', { method: 'POST' });
      
      expect(response.ok).toBe(false);
      expect(dispatchSpy).not.toHaveBeenCalled();
    });

    it('does not call publishStockChanged on GET requests', async () => {
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
      await apiFetch('/inventory', { method: 'GET' });
      expect(dispatchSpy).not.toHaveBeenCalled();
    });

    it('does not call publishStockChanged on non-mutation POST', async () => {
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
      await apiFetch('/products', { method: 'POST' });
      expect(dispatchSpy).not.toHaveBeenCalled();
    });
  });
});

describe('apiUrl', () => {
  it('joins API paths without producing a duplicate slash', () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://localhost:4001/');
    try {
      const resolved = new URL(apiUrl('/auth/login'));
      expect(resolved.origin).toBe('http://localhost:4001');
      expect(resolved.pathname).toBe('/auth/login');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('accepts paths with or without a leading slash', () => {
    expect(apiUrl('auth/login')).toBe(apiUrl('/auth/login'));
  });

  it('routes API paths through the public Vercel service path', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_API_URL', '');
    try {
      expect(apiUrl('/api/v1/auth/login')).toBe('/api/v1/auth/login');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('uses the backend service binding for server-side requests', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_API_URL', '');
    vi.stubEnv('BACKEND_URL', 'https://backend.internal/');
    vi.stubGlobal('window', undefined);
    try {
      expect(apiUrl('/api/v1/auth/login')).toBe('https://backend.internal/auth/login');
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('detects stock mutations when the public API path is prefixed', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_API_URL', '/api/v1');
    try {
      expect(isStockMutation('/api/v1/inventory/adjust', { method: 'POST' })).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('routes a LAN browser to the backend on the same PC instead of localhost', () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://localhost:4001');
    vi.stubGlobal('window', {
      location: { hostname: '192.168.31.34', protocol: 'http:' },
    });
    try {
      expect(apiUrl('/auth/login')).toBe(
        'http://192.168.31.34:4001/auth/login',
      );
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('sends browser API requests with cookies included', async () => {
    const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue({
      ok: true,
    } as Response);

    await apiFetch('/auth/me');

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:4001/auth/me',
      expect.objectContaining({ credentials: 'include' }),
    );
  });
});
