import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { InventoryService } from './inventory.service.js';

describe('InventoryService stock mutations', () => {
  const tx = {
    stockMovement: { findUnique: vi.fn(), create: vi.fn() },
    user: { findFirst: vi.fn() },
    product: { findFirst: vi.fn() },
    warehouseLocation: { findFirst: vi.fn(), findUnique: vi.fn() },
    inventory: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), upsert: vi.fn(), updateMany: vi.fn() },
  };
  const prisma = { $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)) };
  const settings = { getSettings: vi.fn() };
  const service = new InventoryService(prisma as unknown as PrismaService, settings as never, { calculate: vi.fn().mockResolvedValue({ inventoryValue: "0", knownCostSubtotal: null, valuedUnits: "0", unvaluedUnits: "0", unvaluedProducts: 0 }) } as never);
  const adjustment = (overrides = {}) => ({
    productId: 'p1', locationId: 'l1', createdById: 'u1', operationKey: 'adjust-key-1',
    direction: 'increase' as const, quantity: '1.125', reason: 'Audit adjustment', ...overrides,
  });
  const transfer = (overrides = {}) => ({
    productId: 'p1', fromLocationId: 'l1', toLocationId: 'l2', createdById: 'u1',
    operationKey: 'transfer-key-1', quantity: '3.125', ...overrides,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    settings.getSettings.mockResolvedValue({ negativeStockPolicy: false, valuationMethod: 'FIFO' });
    tx.stockMovement.findUnique.mockResolvedValue(null);
    tx.stockMovement.create.mockResolvedValue({ id: 'm1' });
    tx.user.findFirst.mockResolvedValue({ id: 'u1' });
    tx.product.findFirst.mockResolvedValue({ id: 'p1', isActive: true });
    tx.warehouseLocation.findFirst.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve({ id: where.id, warehouseId: 'w1', isActive: true }));
    tx.warehouseLocation.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve({ id: where.id, warehouseId: where.id === 'l2' ? 'w2' : 'w1' }));
    tx.inventory.findUnique.mockResolvedValue({ id: 'stock-1', quantity: '12.125', reserved: '4.125' });
    tx.inventory.findUniqueOrThrow.mockResolvedValue({ id: 'stock-1', quantity: '13.250', reserved: '4.125' });
    tx.inventory.upsert.mockResolvedValue({ id: 'stock-1' });
    tx.inventory.updateMany.mockResolvedValue({ count: 1 });
    prisma.$transaction.mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));
  });

  it('increases inventory and records one movement', async () => {
    await service.adjust(adjustment());
    expect(tx.inventory.upsert.mock.calls[0][0].create.quantity.toString()).toBe('1.125');
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
  });

  it('decreases stock using exact decimal available quantity', async () => {
    await service.adjust(adjustment({ direction: 'decrease', quantity: '8.000' }));
    expect(tx.inventory.updateMany).toHaveBeenCalledOnce();
    const data = tx.inventory.updateMany.mock.calls[0][0].data;
    expect(data.quantity.decrement.toString()).toBe('8');
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
  });

  it('rejects a decrease that exceeds available stock', async () => {
    tx.inventory.findUnique.mockResolvedValue({ id: 'stock-1', quantity: '5', reserved: '5' });
    await expect(service.adjust(adjustment({ direction: 'decrease', quantity: '0.001' }))).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('allows a decrease below available stock only when negative stock is enabled', async () => {
    settings.getSettings.mockResolvedValue({ negativeStockPolicy: true, valuationMethod: 'FIFO' });
    tx.inventory.findUnique.mockResolvedValue({ id: 'stock-1', quantity: '5', reserved: '4' });

    await service.adjust(adjustment({ direction: 'decrease', quantity: '2' }));

    expect(tx.inventory.updateMany.mock.calls[0][0].data.quantity.decrement.toString()).toBe('2');
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
  });

  it('rejects adjustments to inactive locations', async () => {
    tx.warehouseLocation.findFirst.mockResolvedValue(null);
    await expect(service.adjust(adjustment())).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('does not apply an adjustment twice for a duplicate operation key', async () => {
    tx.stockMovement.findUnique.mockResolvedValue({
      id: 'prior-movement', type: 'ADJUSTMENT', productId: 'p1', warehouseId: 'w1',
      fromLocationId: null, toLocationId: 'l1', quantity: '1.125', note: 'Audit adjustment',
    });
    tx.inventory.findUnique.mockResolvedValue({ id: 'stock-1' });
    await service.adjust(adjustment());
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it.each([
    ['product', { input: { productId: 'p2' }, prior: {} }],
    ['location', { input: { locationId: 'l2' }, prior: {} }],
    ['warehouse', { input: {}, prior: { warehouseId: 'w2' } }],
    ['direction', { input: { direction: 'decrease' }, prior: {} }],
    ['quantity', { input: { quantity: '1.126' }, prior: {} }],
    ['reason', { input: { reason: 'Different reason' }, prior: {} }],
  ])('rejects an adjustment replay with a different %s', async (_field, change) => {
    tx.stockMovement.findUnique.mockResolvedValue({
      id: 'prior-movement', type: 'ADJUSTMENT', productId: 'p1', warehouseId: 'w1',
      fromLocationId: null, toLocationId: 'l1', quantity: '1.125', note: 'Audit adjustment',
      ...change.prior,
    });

    await expect(service.adjust(adjustment(change.input))).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('moves exact quantities from source to destination and records one movement', async () => {
    await service.transfer(transfer());
    expect(tx.inventory.updateMany.mock.calls[0][0].data.quantity.decrement.toString()).toBe('3.125');
    expect(tx.inventory.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { productId_locationId: { productId: 'p1', locationId: 'l2' } },
      update: { quantity: { increment: expect.anything() } },
    }));
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: expect.any(String) });
  });

  it('rejects transfer when available source stock is insufficient', async () => {
    tx.inventory.findUnique.mockResolvedValue({ id: 'stock-1', quantity: '5', reserved: '4' });
    await expect(service.transfer(transfer({ quantity: '2' }))).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
  });

  it('rejects transfer from an inactive source or to an inactive destination', async () => {
    tx.warehouseLocation.findFirst.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve(where.id === 'l2' ? null : { id: where.id, warehouseId: 'w1', isActive: true }));
    await expect(service.transfer(transfer())).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('rejects transfer when the source location is inactive', async () => {
    tx.warehouseLocation.findFirst.mockResolvedValue(null);
    await expect(service.transfer(transfer())).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('does not repeat a transfer on an operation-key retry', async () => {
    tx.stockMovement.findUnique.mockResolvedValue({
      id: 'm1', type: 'TRANSFER', productId: 'p1', warehouseId: 'w1',
      fromLocationId: 'l1', toLocationId: 'l2', quantity: '3.125', note: null,
    });
    await service.transfer(transfer());
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it.each([
    ['product', { input: { productId: 'p2' }, prior: {} }],
    ['source location', { input: { fromLocationId: 'l2' }, prior: {} }],
    ['destination location', { input: { toLocationId: 'l3' }, prior: {} }],
    ['source warehouse', { input: {}, prior: { warehouseId: 'w2' } }],
    ['quantity', { input: { quantity: '3.126' }, prior: {} }],
    ['note', { input: { note: 'Different note' }, prior: {} }],
  ])('rejects a transfer replay with a different %s', async (_field, change) => {
    tx.stockMovement.findUnique.mockResolvedValue({
      id: 'm1', type: 'TRANSFER', productId: 'p1', warehouseId: 'w1',
      fromLocationId: 'l1', toLocationId: 'l2', quantity: '3.125', note: null,
      ...change.prior,
    });

    await expect(service.transfer(transfer(change.input))).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('stops transfer when optimistic update loses a race', async () => {
    tx.inventory.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.transfer(transfer())).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('surfaces serializable transaction conflicts as retryable conflicts', async () => {
    prisma.$transaction.mockRejectedValue({ code: 'P2034' });
    await expect(service.transfer(transfer())).rejects.toBeInstanceOf(ConflictException);
  });

  it('imports inventory as an increment and creates one adjustment movement', async () => {
    tx.product.findFirst.mockResolvedValue({ id: 'p1', isActive: true });
    tx.warehouseLocation.findFirst.mockResolvedValue({ id: 'l1', warehouseId: 'w1', isActive: true });
    tx.inventory.upsert.mockResolvedValue({ id: 'stock-1', quantity: '13.125' });

    await service.importRows([
      { sku: 'SKU-1', warehouseCode: 'WH-1', locationCode: 'LOC-1', quantity: '1.125', reason: 'Opening correction' },
    ], 'a'.repeat(64), 'u1');

    expect(tx.inventory.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { quantity: { increment: expect.anything() } },
    }));
    expect(tx.inventory.upsert.mock.calls[0][0].update.quantity.increment.toString()).toBe('1.125');
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
  });
});
