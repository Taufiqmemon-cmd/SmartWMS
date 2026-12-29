import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMaxUploadSize, getWebOrigins, isCookieSecure, validateEnv } from './env.validation.js';

function setValidProductionEnv() {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('DATABASE_URL', 'postgresql://wms:placeholder@db.example.test/smartwms?sslmode=verify-full');
  vi.stubEnv('WEB_ORIGINS', 'https://warehouse.example.test');
  vi.stubEnv('ADMIN_BOOTSTRAP_TOKEN', 'a-placeholder-bootstrap-token-longer-than-32-characters');
  vi.stubEnv('AUTH_RATE_LIMIT_HMAC_KEY', 'a-placeholder-rate-limit-hmac-key-longer-than-32');
  vi.stubEnv('COOKIE_SECURE', 'true');
  vi.stubEnv('TRUST_PROXY_HOPS', '1');
  vi.stubEnv('SMARTWMS_AI_PROVIDER', 'groq');
  vi.stubEnv('SMARTWMS_AI_API_KEY', 'private-placeholder-groq-key');
  vi.stubEnv('SMARTWMS_AI_MODEL', 'openai/gpt-oss-20b');
}

describe('web origin configuration', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('uses the explicitly configured LAN frontend origin without a wildcard', () => {
    vi.stubEnv('WEB_ORIGINS', 'http://localhost:3001,http://192.168.31.34:3001');
    expect(getWebOrigins()).toEqual([
      'http://localhost:3001',
      'http://192.168.31.34:3001',
    ]);
  });
});

describe('CSV upload size configuration', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('defaults to the 4 MiB Vercel-safe file limit', () => {
    vi.stubEnv('MAX_UPLOAD_SIZE', '');
    expect(getMaxUploadSize()).toBe(4 * 1024 * 1024);
  });

  it('allows a lower configured upload limit', () => {
    vi.stubEnv('MAX_UPLOAD_SIZE', '1048576');
    expect(getMaxUploadSize()).toBe(1024 * 1024);
  });

  it.each(['0', '-1', '4194305', '1.5', 'invalid'])(
    'rejects unsafe MAX_UPLOAD_SIZE values: %s',
    (size) => {
      vi.stubEnv('MAX_UPLOAD_SIZE', size);
      expect(() => getMaxUploadSize()).toThrow('no greater than 4194304 bytes (4 MiB)');
    },
  );
});

describe('production environment validation', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('accepts a TLS-protected PostgreSQL URL and exact HTTPS origins', () => {
    setValidProductionEnv();
    expect(() => validateEnv()).not.toThrow();
  });

  it('rejects a PostgreSQL URL without a required TLS mode without exposing it', () => {
    setValidProductionEnv();
    vi.stubEnv('DATABASE_URL', 'postgresql://user:private-placeholder@db.example.test/smartwms');

    expect(() => validateEnv()).toThrow('DATABASE_URL must require TLS');
  });

  it.each([
    'http://warehouse.example.test',
    'https://*.example.test',
    'https://localhost',
    'https://warehouse.example.test/path',
  ])('rejects an unsafe or non-origin frontend address: %s', (origin) => {
    setValidProductionEnv();
    vi.stubEnv('WEB_ORIGINS', origin);

    expect(() => validateEnv()).toThrow('WEB_ORIGINS');
  });

  it('does not allow production cookies to disable Secure', () => {
    setValidProductionEnv();
    vi.stubEnv('COOKIE_SECURE', 'false');

    expect(() => validateEnv()).toThrow('COOKIE_SECURE cannot be disabled');
    expect(isCookieSecure()).toBe(true);
  });

  it('requires cloud AI configuration and rejects Ollama in production', () => {
    setValidProductionEnv();
    vi.stubEnv('SMARTWMS_AI_PROVIDER', 'ollama');
    expect(() => validateEnv()).toThrow('SMARTWMS_AI_PROVIDER must be "groq" or "gemini" in production');

    setValidProductionEnv();
    vi.stubEnv('SMARTWMS_AI_PROVIDER', 'gemini');
    vi.stubEnv('SMARTWMS_AI_MODEL', 'gemini-flash-latest');
    expect(() => validateEnv()).not.toThrow();

    setValidProductionEnv();
    vi.stubEnv('SMARTWMS_AI_API_KEY', '');
    expect(() => validateEnv()).toThrow('SMARTWMS_AI_API_KEY');
  });

  it('validates production AI request timeouts', () => {
    setValidProductionEnv();
    vi.stubEnv('SMARTWMS_AI_TIMEOUT_MS', '999');
    expect(() => validateEnv()).toThrow('SMARTWMS_AI_TIMEOUT_MS must be between 1000 and 60000');
  });
});
