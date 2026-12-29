import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { requestCorrelationMiddleware } from './request-correlation.middleware.js';

function harness(requestId?: string) {
  const request = { method: 'POST', path: '/qr-codes/registry', route: { path: '/qr-codes/registry' }, header: vi.fn(() => requestId) };
  const response = Object.assign(new EventEmitter(), { statusCode: 201, headers: {} as Record<string, string>, setHeader(name: string, value: string) { this.headers[name] = value; } });
  const next = vi.fn();
  requestCorrelationMiddleware(request as never, response as never, next);
  return { request, response, next };
}

describe('requestCorrelationMiddleware', () => {
  it('accepts a safe supplied correlation ID and exposes it on the response', () => {
    const { request, response, next } = harness('qr-request-123');
    expect((request as typeof request & { requestId?: string }).requestId).toBe('qr-request-123');
    expect(response.headers['x-request-id']).toBe('qr-request-123');
    expect(next).toHaveBeenCalledOnce();
  });

  it('replaces unsafe request IDs with a generated ID', () => {
    const { request, response } = harness('bad id\nInjected-Header: yes');
    const requestId = (request as typeof request & { requestId?: string }).requestId;
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers['x-request-id']).toBe(requestId);
  });
});
