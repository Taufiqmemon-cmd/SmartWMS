import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { ShipmentsService } from './shipments.service.js';

describe('ShipmentsService pick and pack', () => {
  const tx = {
    user: { findFirst: vi.fn() },
    shipment: { findUnique: vi.fn(), update: vi.fn(), findUniqueOrThrow: vi.fn() },
    shipmentEvent: { findUnique: vi.fn(), create: vi.fn() },
    shipmentItem: { updateMany: vi.fn(), findMany: vi.fn() },
    inventory: { findUnique: vi.fn(), updateMany: vi.fn() },
  };
  const prisma = { $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)) };
  const service = new ShipmentsService(prisma as unknown as PrismaService, { getSettings: vi.fn().mockResolvedValue({ negativeStockPolicy: false }) } as never);
  const fulfillment = (overrides = {}) => ({
    createdById: 'operator-1',
    idempotencyKey: 'operation-key-0001',
    items: [{ shipmentItemId: 'line-1', quantity: 5 }],
    ...overrides,
  });
  beforeEach(() => vi.clearAllMocks());

  it('does not dispatch a new shipment before packing is complete', async () => {
    tx.user.findFirst.mockResolvedValue({ id: 'operator-1' });
    tx.shipment.findUnique.mockResolvedValue({ id: 'shipment-1', status: 'PICKING', fulfillmentRequired: true });
    await expect(service.dispatch('shipment-1', 'operator-1')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
  });

  it('records pick quantities without deducting stock', async () => {
    tx.shipmentEvent.findUnique.mockResolvedValue(null);
    tx.user.findFirst.mockResolvedValue({ id: 'operator-1' });
    tx.shipment.findUnique.mockResolvedValue({ id: 'shipment-1', status: 'READY', fulfillmentRequired: true, items: [{ id: 'line-1', quantity: '5', pickedQuantity: '0', packedQuantity: '0' }] });
    tx.shipmentItem.updateMany.mockResolvedValue({ count: 1 });
    tx.shipmentItem.findMany.mockResolvedValue([{ id: 'line-1', quantity: '5', pickedQuantity: '5', packedQuantity: '0' }]);
    tx.shipment.update.mockResolvedValue({ id: 'shipment-1', status: 'PICKING' });
    await expect(service.pick('shipment-1', { createdById: 'operator-1', idempotencyKey: 'pick-key-0001', items: [{ shipmentItemId: 'line-1', quantity: 5 }] }))
      .resolves.toMatchObject({ status: 'PICKING' });
    expect(tx.shipmentEvent.create).toHaveBeenCalled();
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
  });

  it('returns a matching pick replay without applying quantities twice', async () => {
    tx.shipmentEvent.findUnique.mockResolvedValue(null);
    tx.user.findFirst.mockResolvedValue({ id: 'operator-1' });
    tx.shipment.findUnique.mockResolvedValue({
      id: 'shipment-1', status: 'READY', fulfillmentRequired: true,
      items: [{ id: 'line-1', quantity: '5', pickedQuantity: '0', packedQuantity: '0' }],
    });
    tx.shipmentItem.updateMany.mockResolvedValue({ count: 1 });
    tx.shipmentItem.findMany.mockResolvedValue([{ id: 'line-1', quantity: '5', pickedQuantity: '5', packedQuantity: '0' }]);
    tx.shipment.update.mockResolvedValue({ id: 'shipment-1', status: 'PICKING' });
    await service.pick('shipment-1', fulfillment());

    tx.shipmentEvent.findUnique.mockResolvedValue({
      shipmentId: 'shipment-1',
      note: tx.shipmentEvent.create.mock.calls[0][0].data.note,
    });
    tx.shipment.findUniqueOrThrow.mockResolvedValue({ id: 'shipment-1', status: 'PICKING' });
    await expect(service.pick('shipment-1', fulfillment({
      items: [{ shipmentItemId: 'line-1', quantity: '5.000' }],
    }))).resolves.toMatchObject({ status: 'PICKING' });

    expect(tx.shipmentItem.updateMany).toHaveBeenCalledOnce();
    expect(tx.shipmentEvent.create).toHaveBeenCalledOnce();
  });

  it('rejects reusing a pick key for a different action or item payload', async () => {
    tx.shipmentEvent.findUnique.mockResolvedValue({
      shipmentId: 'shipment-1',
      note: 'Picked 1 shipment line(s) [payload-sha256:' + 'a'.repeat(64) + ']',
    });

    await expect(service.pack('shipment-1', fulfillment())).rejects.toBeInstanceOf(ConflictException);
    expect(tx.shipmentItem.updateMany).not.toHaveBeenCalled();
    expect(tx.shipmentEvent.create).not.toHaveBeenCalled();
  });

  it('rejects a matching shipment action key when any line quantity changes', async () => {
    tx.shipmentEvent.findUnique.mockResolvedValue(null);
    tx.user.findFirst.mockResolvedValue({ id: 'operator-1' });
    tx.shipment.findUnique.mockResolvedValue({
      id: 'shipment-1', status: 'READY', fulfillmentRequired: true,
      items: [{ id: 'line-1', quantity: '5', pickedQuantity: '0', packedQuantity: '0' }],
    });
    tx.shipmentItem.updateMany.mockResolvedValue({ count: 1 });
    tx.shipmentItem.findMany.mockResolvedValue([{ id: 'line-1', quantity: '5', pickedQuantity: '5', packedQuantity: '0' }]);
    tx.shipment.update.mockResolvedValue({ id: 'shipment-1', status: 'PICKING' });
    await service.pick('shipment-1', fulfillment());

    tx.shipmentEvent.findUnique.mockResolvedValue({
      shipmentId: 'shipment-1',
      note: tx.shipmentEvent.create.mock.calls[0][0].data.note,
    });
    await expect(service.pick('shipment-1', fulfillment({
      items: [{ shipmentItemId: 'line-1', quantity: 4 }],
    }))).rejects.toBeInstanceOf(ConflictException);

    expect(tx.shipmentItem.updateMany).toHaveBeenCalledOnce();
    expect(tx.shipmentEvent.create).toHaveBeenCalledOnce();
  });

  it('rejects legacy shipment operation keys whose original payload cannot be verified', async () => {
    tx.shipmentEvent.findUnique.mockResolvedValue({
      shipmentId: 'shipment-1',
      note: 'Picked 1 shipment line(s)',
    });

    await expect(service.pick('shipment-1', fulfillment())).rejects.toBeInstanceOf(ConflictException);
    expect(tx.shipmentItem.updateMany).not.toHaveBeenCalled();
  });

  it('records packing separately and leaves reserved inventory for dispatch', async () => {
    tx.shipmentEvent.findUnique.mockResolvedValue(null);
    tx.user.findFirst.mockResolvedValue({ id: 'operator-1' });
    tx.shipment.findUnique.mockResolvedValue({
      id: 'shipment-1', status: 'PICKING', fulfillmentRequired: true,
      items: [{ id: 'line-1', quantity: '5', pickedQuantity: '5', packedQuantity: '0' }],
    });
    tx.shipmentItem.updateMany.mockResolvedValue({ count: 1 });
    tx.shipmentItem.findMany.mockResolvedValue([{ id: 'line-1', quantity: '5', pickedQuantity: '5', packedQuantity: '5' }]);
    tx.shipment.update.mockResolvedValue({ id: 'shipment-1', status: 'PACKED' });
    await expect(service.pack('shipment-1', {
      createdById: 'operator-1', idempotencyKey: 'pack-key-0001',
      items: [{ shipmentItemId: 'line-1', quantity: 5 }],
    })).resolves.toMatchObject({ status: 'PACKED' });
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.shipmentEvent.create).toHaveBeenCalledOnce();
  });
});
