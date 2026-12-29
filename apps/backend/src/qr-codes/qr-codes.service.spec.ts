import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QrCodesService } from './qr-codes.service.js';

const scanTimestamp = new Date('2026-12-25T09:00:00.000Z');

function createHarness() {
  const prisma = {
    product: { findUnique: vi.fn() },
    warehouseLocation: { findUnique: vi.fn() },
    qrCode: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    qrScanLog: { create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    $transaction: vi.fn(async (work: (tx: any) => Promise<unknown>) => work({ qrScanLog: prismaQrScanLog, qrCode: prismaQrCode })),
  };
  const prismaQrScanLog = { create: vi.fn() };
  const prismaQrCode = { update: vi.fn() };
  return { prisma, prismaQrScanLog, prismaQrCode, service: new QrCodesService(prisma as never) };
}

describe('QrCodesService', () => {
  let h: ReturnType<typeof createHarness>;
  beforeEach(() => { h = createHarness(); });

  it('registers only an existing active product and is idempotent', async () => {
    h.prisma.product.findUnique.mockResolvedValue({ id: 'p1', isActive: true });
    h.prisma.qrCode.findFirst.mockResolvedValue(null);
    h.prisma.qrCode.create.mockResolvedValue({ id: 'q1', payload: 'SMARTWMS:PRODUCT:p1' });
    await expect(h.service.register('PRODUCT', 'p1', 'u1')).resolves.toMatchObject({ id: 'q1' });
    expect(h.prisma.qrCode.create).toHaveBeenCalledWith({ data: { productId: 'p1', payload: 'SMARTWMS:PRODUCT:p1', createdById: 'u1' } });
  });

  it('registers an existing active location with the scanner-compatible payload', async () => {
    h.prisma.warehouseLocation.findUnique.mockResolvedValue({ id: 'l1', isActive: true });
    h.prisma.qrCode.findFirst.mockResolvedValue(null);
    h.prisma.qrCode.create.mockResolvedValue({ id: 'q2', locationId: 'l1', payload: 'SMARTWMS:LOCATION:l1', isActive: true });
    await expect(h.service.register('LOCATION', 'l1', 'u1')).resolves.toMatchObject({ id: 'q2', payload: 'SMARTWMS:LOCATION:l1' });
    expect(h.prisma.qrCode.create).toHaveBeenCalledWith({ data: { locationId: 'l1', payload: 'SMARTWMS:LOCATION:l1', createdById: 'u1' } });
  });

  it('returns an active existing location QR without creating a duplicate', async () => {
    h.prisma.warehouseLocation.findUnique.mockResolvedValue({ id: 'l1', isActive: true });
    h.prisma.qrCode.findFirst.mockResolvedValue({ id: 'q2', locationId: 'l1', payload: 'SMARTWMS:LOCATION:l1', isActive: true });
    await expect(h.service.register('LOCATION', 'l1', 'u1')).resolves.toMatchObject({ id: 'q2', payload: 'SMARTWMS:LOCATION:l1' });
    expect(h.prisma.qrCode.create).not.toHaveBeenCalled();
  });

  it('propagates unexpected persistence failures instead of returning fake success', async () => {
    h.prisma.product.findUnique.mockResolvedValue({ id: 'p1', isActive: true });
    h.prisma.qrCode.findFirst.mockResolvedValue(null);
    const failure = new Error('database failure');
    h.prisma.qrCode.create.mockRejectedValue(failure);
    await expect(h.service.register('PRODUCT', 'p1', 'u1')).rejects.toBe(failure);
  });

  it('rejects missing entities and inactive duplicate labels', async () => {
    h.prisma.product.findUnique.mockResolvedValue(null);
    await expect(h.service.register('PRODUCT', 'missing', 'u1')).rejects.toBeInstanceOf(NotFoundException);
    h.prisma.warehouseLocation.findUnique.mockResolvedValue({ id: 'l1', isActive: true });
    h.prisma.qrCode.findFirst.mockResolvedValue({ id: 'q1', isActive: false });
    await expect(h.service.register('LOCATION', 'l1', 'u1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('reports a per-entity result for bulk registration', async () => {
    h.prisma.product.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => where.id === 'good' ? { id: 'good', isActive: true } : null);
    h.prisma.qrCode.findFirst.mockResolvedValue(null);
    h.prisma.qrCode.create.mockImplementation(async ({ data }: { data: { productId: string } }) => ({ id: `qr-${data.productId}` }));
    await expect(h.service.registerMany('PRODUCT', ['good', 'missing'], 'u1')).resolves.toMatchObject({ total: 2, succeeded: 1, failed: 1 });
  });

  it('logs successful resolution and updates registered scan counters', async () => {
    const registered = { id: 'q1', isActive: true, product: { id: 'p1', isActive: true, sku: 'SKU1' } };
    h.prisma.qrCode.findUnique.mockResolvedValue(registered);
    h.prismaQrScanLog.create.mockResolvedValue({ id: 's1', scannedAt: scanTimestamp });
    h.prismaQrCode.update.mockResolvedValue({ ...registered, scanCount: 1 });
    await expect(h.service.resolve('SMARTWMS:PRODUCT:p1', 'u1')).resolves.toMatchObject({
      status: 'SUCCESS',
      registered: true,
      entity: { sku: 'SKU1' },
      scannedAt: scanTimestamp.toISOString(),
    });
    expect(h.prismaQrCode.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'q1' },
      data: expect.objectContaining({ scanCount: { increment: 1 }, lastScanAt: scanTimestamp }),
    }));
  });

  it('logs malformed payloads as invalid and returns inactive registered entity details', async () => {
    h.prisma.qrScanLog.create.mockResolvedValue({ id: 's1', scannedAt: scanTimestamp });
    await expect(h.service.resolve('nope', 'u1')).rejects.toBeInstanceOf(BadRequestException);
    expect(h.prisma.qrScanLog.create).toHaveBeenCalledWith({
      data: { actorId: 'u1', status: 'INVALID', workflowReference: undefined },
    });
    h.prisma.qrCode.findUnique.mockResolvedValue({
      id: 'q1',
      isActive: false,
      product: { id: 'p1', isActive: true, sku: 'SKU1', name: 'Product', unit: 'Each' },
    });
    await expect(h.service.resolve('SMARTWMS:PRODUCT:p1', 'u1')).resolves.toMatchObject({
      status: 'INACTIVE',
      type: 'PRODUCT',
      registered: true,
      entity: { id: 'p1', sku: 'SKU1' },
      scannedAt: scanTimestamp.toISOString(),
    });
  });

  it('resolves unregistered products from the entity table and only records a read scan', async () => {
    const entity = {
      id: 'p1',
      isActive: true,
      sku: 'SKU1',
      name: 'Product',
      unit: 'Each',
      inventory: [{ id: 'stock1', quantity: 8, reserved: 3 }],
    };
    h.prisma.qrCode.findUnique.mockResolvedValue(null);
    h.prisma.product.findUnique.mockResolvedValue(entity);
    h.prismaQrScanLog.create.mockResolvedValue({ id: 'scan1', scannedAt: scanTimestamp });

    await expect(h.service.resolve('SMARTWMS:PRODUCT:p1', 'u1')).resolves.toMatchObject({
      status: 'SUCCESS',
      registered: false,
      entity,
      scannedAt: scanTimestamp.toISOString(),
    });
    expect(h.prisma.product.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'p1' },
      include: { inventory: { include: { location: { include: { warehouse: true } } } } },
    }));
    expect(h.prismaQrScanLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { actorId: 'u1', status: 'SUCCESS', workflowReference: undefined },
    }));
    expect(h.prismaQrCode.update).not.toHaveBeenCalled();
  });

  it('resolves unregistered locations with their warehouse and inventory relationships', async () => {
    const entity = {
      id: 'l1',
      isActive: true,
      code: 'A-01',
      warehouseId: 'w1',
      warehouse: { id: 'w1', code: 'WH-A', name: 'Warehouse A' },
      inventory: [{ id: 'stock1', quantity: 8, reserved: 3, product: { id: 'p1', sku: 'SKU1', name: 'Product' } }],
    };
    h.prisma.qrCode.findUnique.mockResolvedValue(null);
    h.prisma.warehouseLocation.findUnique.mockResolvedValue(entity);
    h.prismaQrScanLog.create.mockResolvedValue({ id: 'scan1', scannedAt: scanTimestamp });

    await expect(h.service.resolve('SMARTWMS:LOCATION:l1', 'u1')).resolves.toMatchObject({
      status: 'SUCCESS',
      type: 'LOCATION',
      registered: false,
      entity,
      scannedAt: scanTimestamp.toISOString(),
    });
    expect(h.prisma.warehouseLocation.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'l1' },
      include: { warehouse: true, inventory: { include: { product: true } } },
    }));
    expect(h.prismaQrCode.update).not.toHaveBeenCalled();
  });

  it('records an unknown entity scan and returns not found', async () => {
    h.prisma.qrCode.findUnique.mockResolvedValue(null);
    h.prisma.product.findUnique.mockResolvedValue(null);
    h.prismaQrScanLog.create.mockResolvedValue({ id: 'scan1' });

    await expect(h.service.resolve('SMARTWMS:PRODUCT:missing', 'u1')).rejects.toBeInstanceOf(NotFoundException);
    expect(h.prisma.qrScanLog.create).toHaveBeenCalledWith({
      data: { actorId: 'u1', status: 'UNKNOWN', workflowReference: undefined },
    });
    expect(h.prismaQrCode.update).not.toHaveBeenCalled();
  });
});
