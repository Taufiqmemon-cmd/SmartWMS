import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('@/lib/api', () => ({
  apiUrl: vi.fn(() => 'https://backend.internal/auth/bootstrap'),
}));

describe('administrator setup route', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('uses the service binding URL and forwards the backend response', async () => {
    vi.stubEnv('ADMIN_BOOTSTRAP_TOKEN', 'a-placeholder-bootstrap-token-longer-than-32-characters');
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"ok":true}', {
      status: 201,
      headers: { 'content-type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(new Request('https://client.example.test/api/admin/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Admin' }),
    }));

    expect(fetchMock).toHaveBeenCalledWith(
      'https://backend.internal/auth/bootstrap',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'x-admin-bootstrap-token': expect.any(String) }),
      }),
    );
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it('returns a clear client error for malformed JSON', async () => {
    vi.stubEnv('ADMIN_BOOTSTRAP_TOKEN', 'a-placeholder-bootstrap-token-longer-than-32-characters');

    const response = await POST(new Request('https://client.example.test/api/admin/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      message: 'Administrator setup request must contain valid JSON.',
    });
  });

  it('returns a deployment-appropriate error when the backend binding is unreachable', async () => {
    vi.stubEnv('ADMIN_BOOTSTRAP_TOKEN', 'a-placeholder-bootstrap-token-longer-than-32-characters');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network unavailable')));

    const response = await POST(new Request('https://client.example.test/api/admin/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Admin' }),
    }));

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      message: 'The SmartWMS backend could not be reached. Please try again later.',
    });
  });
});
