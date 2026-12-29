import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { OrdersService } from './orders.service.js';

describe('OrdersService sales reservation mutations', () => {
  const tx = {
    salesOrder: { findUnique: vi.fn(), update: vi.fn() },
    inventory: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    warehouseLocation: { findFirst: vi.fn() },
    inventoryReservation: { create: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  };
  const prisma = { $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)) };
  const settings = { getSettings: vi.fn() };
  const service = new OrdersService(prisma as unknown as PrismaService, settings as never);
  beforeEach(() => {
    vi.clearAllMocks();
    settings.getSettings.mockResolvedValue({ purchaseOrderPrefix: 'PO-', salesOrderPrefix: 'SO-', negativeStockPolicy: false });
    prisma.$transaction.mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));
  });

  it('reserves available stock exactly when confirming a sales order', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'so1', status: 'DRAFT', items: [{ id: 'line1', productId: 'p1', quantity: '8.125' }],
    });
    tx.inventory.findMany.mockResolvedValue([{ id: 'i1', quantity: '12.125', reserved: '4', location: { code: 'A1' } }]);
    tx.inventory.updateMany.mockResolvedValue({ count: 1 });
    tx.inventoryReservation.create.mockResolvedValue({});
    tx.salesOrder.update.mockResolvedValue({ id: 'so1', status: 'CONFIRMED' });
    await service.action('sales', 'so1', 'confirm');
    expect(tx.inventory.updateMany.mock.calls[0][0].data.reserved.increment.toString()).toBe('8.125');
    expect(tx.inventoryReservation.create).toHaveBeenCalledOnce();
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: expect.any(String) });
  });

  it('rejects confirmation when available stock is insufficient', async () => {
    let committedReservations = 0;
    let stagedReservations = 0;
    prisma.$transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => {
      stagedReservations = committedReservations;
      try {
        const result = await callback(tx);
        committedReservations = stagedReservations;
        return result;
      } catch (error) {
        throw error;
      }
    });
    tx.inventoryReservation.create.mockImplementation(async () => { stagedReservations++; return {}; });
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'so1', status: 'DRAFT', items: [{ id: 'line1', productId: 'p1', quantity: '8' }],
    });
    tx.inventory.findMany.mockResolvedValue([{ id: 'i1', quantity: '12', reserved: '5' }]);
    await expect(service.action('sales', 'so1', 'confirm')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventoryReservation.create).toHaveBeenCalledOnce();
    expect(committedReservations).toBe(0);
    expect(tx.salesOrder.update).not.toHaveBeenCalled();
  });

  it('allows a sales reservation to exceed current stock only when negative stock is enabled', async () => {
    settings.getSettings.mockResolvedValue({ purchaseOrderPrefix: 'PO-', salesOrderPrefix: 'SO-', negativeStockPolicy: true });
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'so1', status: 'DRAFT', items: [{ id: 'line1', productId: 'p1', quantity: '8' }],
    });
    tx.inventory.findMany.mockResolvedValue([]);
    tx.warehouseLocation.findFirst.mockResolvedValue({ id: 'loc1' });
    tx.inventory.findUnique.mockResolvedValue({ id: 'inventory1', quantity: '0', reserved: '0' });
    tx.inventory.updateMany.mockResolvedValue({ count: 1 });
    tx.inventoryReservation.create.mockResolvedValue({});
    tx.salesOrder.update.mockResolvedValue({ id: 'so1', status: 'CONFIRMED' });

    await service.action('sales', 'so1', 'confirm');

    expect(tx.inventory.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { reserved: { increment: expect.anything() } },
    }));
    expect(tx.inventoryReservation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ quantity: expect.anything() }),
    }));
    expect(tx.salesOrder.update).toHaveBeenCalled();
  });

  it('does not reserve twice when confirmation is replayed', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({ id: 'so1', status: 'CONFIRMED', items: [] });
    await expect(service.action('sales', 'so1', 'confirm')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
  });

  it('releases reserved stock and marks reservations released on cancellation', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'so1', status: 'CONFIRMED', notes: null,
      items: [{ id: 'line1', shippedQuantity: '0' }],
    });
    tx.inventoryReservation.findMany.mockResolvedValue([{ id: 'r1', inventoryId: 'i1', quantity: '2.125' }]);
    tx.inventory.updateMany.mockResolvedValue({ count: 1 });
    tx.inventoryReservation.update.mockResolvedValue({});
    tx.salesOrder.update.mockResolvedValue({ id: 'so1', status: 'CANCELLED' });
    await service.action('sales', 'so1', 'cancel', 'Order cancelled');
    expect(tx.inventory.updateMany.mock.calls[0][0].data.reserved.decrement.toString()).toBe('2.125');
    expect(tx.inventoryReservation.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'r1' }, data: expect.objectContaining({ releasedAt: expect.any(Date) }),
    }));
  });

  it('rejects repeated cancellation without releasing reservations twice', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'so1', status: 'CANCELLED', items: [],
    });
    await expect(service.action('sales', 'so1', 'cancel', 'Retry')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
  });

  it('rolls back a reservation when optimistic update loses a race', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'so1', status: 'DRAFT', items: [{ id: 'line1', productId: 'p1', quantity: '1' }],
    });
    tx.inventory.findMany.mockResolvedValue([{ id: 'i1', quantity: '5', reserved: '0' }]);
    tx.inventory.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.action('sales', 'so1', 'confirm')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventoryReservation.create).not.toHaveBeenCalled();
    expect(tx.salesOrder.update).not.toHaveBeenCalled();
  });
});
