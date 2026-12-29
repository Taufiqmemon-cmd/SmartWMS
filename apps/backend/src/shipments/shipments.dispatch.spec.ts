import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { ShipmentsService } from './shipments.service.js';

describe('ShipmentsService dispatch stock mutations', () => {
  const tx = {
    user: { findFirst: vi.fn() },
    shipment: { findUnique: vi.fn(), update: vi.fn() },
    shipmentEvent: { create: vi.fn() },
    inventory: { findUnique: vi.fn(), updateMany: vi.fn() },
    inventoryReservation: { findMany: vi.fn(), update: vi.fn() },
    stockMovement: { create: vi.fn() },
    salesOrderItem: { update: vi.fn(), findMany: vi.fn() },
    salesOrder: { update: vi.fn() },
  };
  const prisma = { $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)) };
  const settings = { getSettings: vi.fn() };
  const service = new ShipmentsService(prisma as unknown as PrismaService, settings as never);
  const line = (active = true) => ({
    id: 'shipment-line-1', salesOrderItemId: 'sales-line-1', locationId: 'loc1', quantity: '2.125',
    location: { id: 'loc1', isActive: active },
    salesOrderItem: { id: 'sales-line-1', productId: 'p1' },
  });
  const shipment = (status = 'READY', active = true) => ({
    id: 'shipment1', shipmentNumber: 'SHP-1', status, fulfillmentRequired: false, salesOrderId: 'so1',
    salesOrder: { warehouseId: 'w1' }, items: [line(active)],
  });

  beforeEach(() => {
    vi.clearAllMocks();
    settings.getSettings.mockResolvedValue({ negativeStockPolicy: false });
    prisma.$transaction.mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));
    tx.user.findFirst.mockResolvedValue({ id: 'user1' });
    tx.shipment.findUnique.mockResolvedValue(shipment());
    tx.inventory.findUnique.mockResolvedValue({ id: 'inventory1', quantity: '5', reserved: '2.125' });
    tx.inventoryReservation.findMany.mockResolvedValue([{ id: 'reservation1', quantity: '2.125', fulfilledQuantity: '0' }]);
    tx.inventory.updateMany.mockResolvedValue({ count: 1 });
    tx.inventoryReservation.update.mockResolvedValue({});
    tx.stockMovement.create.mockResolvedValue({});
    tx.salesOrderItem.update.mockResolvedValue({});
    tx.salesOrderItem.findMany.mockResolvedValue([{ quantity: '2.125', shippedQuantity: '2.125' }]);
    tx.salesOrder.update.mockResolvedValue({});
    tx.shipment.update.mockResolvedValue({ status: 'DISPATCHED' });
    tx.shipmentEvent.create.mockResolvedValue({});
  });

  it('deducts gross and reserved quantities equally and records outbound movement', async () => {
    await service.dispatch('shipment1', 'user1');
    const change = tx.inventory.updateMany.mock.calls[0][0].data;
    expect(change.quantity.decrement.toString()).toBe('2.125');
    expect(change.reserved.decrement.toString()).toBe('2.125');
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
    expect(tx.stockMovement.create.mock.calls[0][0].data.type).toBe('OUTBOUND');
    expect(tx.inventoryReservation.update).toHaveBeenCalledOnce();
  });

  it('rejects dispatch against an inactive historical location', async () => {
    tx.shipment.findUnique.mockResolvedValue(shipment('READY', false));
    await expect(service.dispatch('shipment1', 'user1')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.findUnique).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('rejects insufficient stock or reservation without creating movement', async () => {
    tx.inventory.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.dispatch('shipment1', 'user1')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
    expect(tx.salesOrderItem.update).not.toHaveBeenCalled();
  });

  it('permits dispatch below zero only when negative stock is enabled', async () => {
    settings.getSettings.mockResolvedValue({ negativeStockPolicy: true });
    tx.inventory.findUnique.mockResolvedValue({ id: 'inventory1', quantity: '1', reserved: '2.125' });

    await service.dispatch('shipment1', 'user1');

    const where = tx.inventory.updateMany.mock.calls[0][0].where;
    expect(where).not.toHaveProperty('quantity');
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
  });

  it('does not consume stock again for a duplicate dispatch request', async () => {
    tx.shipment.findUnique.mockResolvedValue(shipment('DISPATCHED'));
    await expect(service.dispatch('shipment1', 'user1')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('does not commit inventory changes when movement creation fails', async () => {
    const committed = { quantity: 5, reserved: 2.125 };
    let staged = { ...committed };
    tx.inventory.updateMany.mockImplementation(async (args: { data: { quantity: { decrement: { toString(): string } }; reserved: { decrement: { toString(): string } } } }) => {
      staged.quantity -= Number(args.data.quantity.decrement.toString());
      staged.reserved -= Number(args.data.reserved.decrement.toString());
      return { count: 1 };
    });
    tx.stockMovement.create.mockRejectedValue(new Error('injected movement failure'));
    prisma.$transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => {
      staged = { ...committed };
      const result = await callback(tx);
      Object.assign(committed, staged);
      return result;
    });
    await expect(service.dispatch('shipment1', 'user1')).rejects.toThrow('injected movement failure');
    expect(committed).toEqual({ quantity: 5, reserved: 2.125 });
    expect(tx.salesOrderItem.update).not.toHaveBeenCalled();
  });
});
