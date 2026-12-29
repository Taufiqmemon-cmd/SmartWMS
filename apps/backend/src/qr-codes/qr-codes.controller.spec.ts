import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { QrCodesController } from './qr-codes.controller.js';

describe('QrCodesController registration', () => {
  it.each(['PRODUCT', 'LOCATION'] as const)('passes valid %s IDs to the service and returns its record', async (type) => {
    const record = { id: 'qr-1', payload: `SMARTWMS:${type}:entity-1`, isActive: true };
    const register = vi.fn().mockResolvedValue(record);
    const controller = new QrCodesController({ register } as never);
    await expect(controller.register({ type, entityId: ' entity-1 ' }, { user: { id: 'admin-1', role: 'ADMIN' } } as never)).resolves.toEqual(record);
    expect(register).toHaveBeenCalledWith(type, 'entity-1', 'admin-1', 'unavailable');
  });

  it('rejects malformed registration payloads before calling the service', () => {
    const register = vi.fn();
    const controller = new QrCodesController({ register } as never);
    expect(() => controller.register({ type: 'LOCATION', entityId: '' }, { user: { id: 'a', role: 'ADMIN' } } as never)).toThrow(BadRequestException);
    expect(() => controller.register({ type: 'BIN', entityId: 'l1' }, { user: { id: 'a', role: 'ADMIN' } } as never)).toThrow(BadRequestException);
    expect(register).not.toHaveBeenCalled();
  });
});

describe('QrCodesController resolution', () => {
  it('passes the authenticated actor and request correlation ID to the resolver', async () => {
    const result = { status: 'SUCCESS', registered: false };
    const resolve = vi.fn().mockResolvedValue(result);
    const controller = new QrCodesController({ resolve } as never);
    const request = { user: { id: 'user-1', role: 'OPERATOR' }, requestId: 'request-1' };

    await expect(controller.resolve(
      { payload: 'SMARTWMS:PRODUCT:p1' },
      request as never,
    )).resolves.toEqual(result);
    expect(resolve).toHaveBeenCalledWith('SMARTWMS:PRODUCT:p1', 'user-1', undefined, 'request-1');
  });

  it('rejects an invalid resolution body before calling the resolver', () => {
    const resolve = vi.fn();
    const controller = new QrCodesController({ resolve } as never);

    expect(() => controller.resolve(
      { payload: 'SMARTWMS:PRODUCT:p1', unexpected: true },
      { user: { id: 'user-1', role: 'OPERATOR' } } as never,
    )).toThrow(BadRequestException);
    expect(resolve).not.toHaveBeenCalled();
  });
});
