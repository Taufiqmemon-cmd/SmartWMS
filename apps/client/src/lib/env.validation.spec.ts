import { afterEach, describe, expect, it, vi } from 'vitest';
import { getApiBaseUrl } from './env.validation';

describe('client API environment validation', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('requires a valid public HTTPS backend in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.example.test');

    expect(getApiBaseUrl()).toBe('https://api.example.test');
  });

  it('uses the Vercel Services API route when no separate API origin is configured', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_API_URL', '');

    expect(getApiBaseUrl()).toBe('/api/v1');
  });

  it('allows the configured same-origin API path in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_API_URL', '/api/v1');

    expect(getApiBaseUrl()).toBe('/api/v1');
  });

  it('allows local loopback HTTP during development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://localhost:4001');
    expect(getApiBaseUrl()).toBe('http://localhost:4001');
  });

  it('allows private-LAN HTTP during development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://192.168.31.34:4001');
    expect(getApiBaseUrl()).toBe('http://192.168.31.34:4001');
  });

  it('rejects non-local insecure backend URLs during development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://api.example.test');
    expect(() => getApiBaseUrl()).toThrow(
      'local loopback or private-LAN development',
    );
  });

  it.each([
    '/api',
    'http://api.example.test',
    'https://localhost:4001',
    'https://user:placeholder@api.example.test',
    'https://smartwms-backend:4001',
    'https://backend.internal',
  ])('rejects unsafe production backend URLs: %s', (url) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_API_URL', url);

    expect(() => getApiBaseUrl()).toThrow('NEXT_PUBLIC_API_URL');
  });

});
