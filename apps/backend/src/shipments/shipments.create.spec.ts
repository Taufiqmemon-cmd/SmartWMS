import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ShipmentsService } from './shipments.service.js';

describe('ShipmentsService creation concurrency', () => {
  const tx = {
    salesOrder: { findUnique: vi.fn() },
    warehouseLocation: { findFirst: vi.fn() },
    shipmentItem: { aggregate: vi.fn() },
    inventory: { findUnique: vi.fn() },
    shipment: { create: vi.fn() },
    shipmentEvent: { create: vi.fn() },
  };
  const prisma = {
    $transaction: vi.fn((
      callback: (client: typeof tx) => Promise<unknown>,
      _options?: { isolationLevel?: Prisma.TransactionIsolationLevel },
    ) => callback(tx)),
  };
  const service = new ShipmentsService(
    prisma as unknown as PrismaService,
    { getSettings: vi.fn() } as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.$transaction.mockImplementation((callback, _options) =>
      callback(tx),
    );
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'order-1',
      status: 'CONFIRMED',
      warehouseId: 'warehouse-1',
      items: [{
        id: 'order-line-1',
        productId: 'product-1',
        quantity: '5',
        shippedQuantity: '0',
        reservations: [{
          inventoryId: 'inventory-1',
          quantity: '5',
          fulfilledQuantity: '0',
        }],
      }],
    });
    tx.warehouseLocation.findFirst.mockResolvedValue({ id: 'location-1' });
    tx.shipmentItem.aggregate.mockResolvedValue({ _sum: { quantity: null } });
    tx.inventory.findUnique.mockResolvedValue({ id: 'inventory-1' });
    tx.shipment.create.mockResolvedValue({ id: 'shipment-1', status: 'READY' });
    tx.shipmentEvent.create.mockResolvedValue({});
  });

  it('creates a shipment under serializable isolation to protect outstanding quantities', async () => {
    await expect(service.create({
      salesOrderId: 'order-1',
      items: [{ salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 5 }],
    })).resolves.toMatchObject({ status: 'READY' });

    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  });

  it('surfaces serialization conflicts so callers can safely retry', async () => {
    prisma.$transaction.mockRejectedValue({ code: 'P2034' });

    await expect(service.create({
      salesOrderId: 'order-1',
      items: [{ salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 5 }],
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects duplicate order lines whose combined quantity exceeds outstanding quantity', async () => {
    await expect(service.create({
      salesOrderId: 'order-1',
      items: [
        { salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 3 },
        { salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 3 },
      ],
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.shipment.create).not.toHaveBeenCalled();
  });

  it('rejects duplicate order-line and location pairs even when the combined quantity fits', async () => {
    await expect(service.create({
      salesOrderId: 'order-1',
      items: [
        { salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 1 },
        { salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 1 },
      ],
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.shipment.create).not.toHaveBeenCalled();
  });

  it('allows one order line to use distinct locations with eligible reservations', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'order-1',
      status: 'CONFIRMED',
      warehouseId: 'warehouse-1',
      items: [{
        id: 'order-line-1',
        productId: 'product-1',
        quantity: '5',
        shippedQuantity: '0',
        reservations: [
          { inventoryId: 'inventory-1', quantity: '2', fulfilledQuantity: '0' },
          { inventoryId: 'inventory-2', quantity: '2', fulfilledQuantity: '0' },
        ],
      }],
    });
    tx.warehouseLocation.findFirst
      .mockResolvedValueOnce({ id: 'location-1' })
      .mockResolvedValueOnce({ id: 'location-2' });
    tx.inventory.findUnique
      .mockResolvedValueOnce({ id: 'inventory-1' })
      .mockResolvedValueOnce({ id: 'inventory-2' });

    await expect(service.create({
      salesOrderId: 'order-1',
      items: [
        { salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 1 },
        { salesOrderItemId: 'order-line-1', locationId: 'location-2', quantity: 1 },
      ],
    })).resolves.toMatchObject({ status: 'READY' });

    expect(tx.shipment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        items: {
          create: [
            { salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: new Prisma.Decimal(1) },
            { salesOrderItemId: 'order-line-1', locationId: 'location-2', quantity: new Prisma.Decimal(1) },
          ],
        },
      }),
    }));
  });

  it('rejects orders that have not been confirmed', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'order-1',
      status: 'DRAFT',
      warehouseId: 'warehouse-1',
      items: [],
    });

    await expect(service.create({
      salesOrderId: 'order-1',
      items: [{ salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 1 }],
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.shipment.create).not.toHaveBeenCalled();
  });

  it('rejects an order line that does not belong to the selected order', async () => {
    await expect(service.create({
      salesOrderId: 'order-1',
      items: [{ salesOrderItemId: 'another-order-line', locationId: 'location-1', quantity: 1 }],
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.shipment.create).not.toHaveBeenCalled();
  });

  it('rejects inactive or foreign-warehouse locations', async () => {
    tx.warehouseLocation.findFirst.mockResolvedValue(null);

    await expect(service.create({
      salesOrderId: 'order-1',
      items: [{ salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 1 }],
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.shipment.create).not.toHaveBeenCalled();
  });

  it('rejects released or fully consumed reservations', async () => {
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'order-1',
      status: 'CONFIRMED',
      warehouseId: 'warehouse-1',
      items: [{
        id: 'order-line-1',
        productId: 'product-1',
        quantity: '5',
        shippedQuantity: '0',
        reservations: [{
          inventoryId: 'inventory-1',
          quantity: '5',
          fulfilledQuantity: '0',
          releasedAt: new Date(),
        }],
      }],
    });

    await expect(service.create({
      salesOrderId: 'order-1',
      items: [{ salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 1 }],
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.shipment.create).not.toHaveBeenCalled();
  });

  it('rejects shipment quantity beyond the unconsumed reservation quantity', async () => {
    await expect(service.create({
      salesOrderId: 'order-1',
      items: [{ salesOrderItemId: 'order-line-1', locationId: 'location-1', quantity: 6 }],
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.shipment.create).not.toHaveBeenCalled();
  });
});
