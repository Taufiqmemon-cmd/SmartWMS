import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { OrdersService } from './orders.service.js';

describe('OrdersService sales reservations', () => {
  const tx = {
    salesOrder: { findUnique: vi.fn() },
    warehouseLocation: { findFirst: vi.fn() },
    inventory: { findUnique: vi.fn(), updateMany: vi.fn() },
    inventoryReservation: { create: vi.fn() },
  };
  const prisma = {
    $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    salesOrder: { findUnique: vi.fn() },
    inventory: { findMany: vi.fn() },
  };
  const service = new OrdersService(
    prisma as unknown as PrismaService,
    { getSettings: vi.fn() } as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.$transaction.mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));
    tx.salesOrder.findUnique.mockResolvedValue({
      id: 'order-1',
      status: 'CONFIRMED',
      warehouseId: 'warehouse-1',
      items: [{
        id: 'line-1',
        productId: 'product-1',
        quantity: '5',
        shippedQuantity: '0',
        reservations: [],
      }],
    });
    tx.warehouseLocation.findFirst.mockResolvedValue({ id: 'location-1' });
    tx.inventory.findUnique.mockResolvedValue({
      id: 'inventory-1',
      quantity: new Prisma.Decimal('10'),
      reserved: new Prisma.Decimal('2'),
    });
    tx.inventory.updateMany.mockResolvedValue({ count: 1 });
    tx.inventoryReservation.create.mockResolvedValue({ id: 'reservation-1' });
  });

  it('creates a linked reservation only for the requested confirmed order line and location', async () => {
    await expect(service.createSalesReservation('order-1', {
      salesOrderItemId: 'line-1',
      locationId: 'location-1',
      quantity: '3',
    })).resolves.toEqual({ id: 'reservation-1' });

    expect(tx.inventory.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'inventory-1', quantity: expect.anything(), reserved: expect.anything() },
      data: { reserved: { increment: expect.anything() } },
    }));
    expect(tx.inventoryReservation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { salesOrderItemId: 'line-1', inventoryId: 'inventory-1', quantity: expect.anything() },
    }));
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  });

  it('rejects draft orders and lines owned by another order', async () => {
    tx.salesOrder.findUnique.mockResolvedValueOnce({
      id: 'order-1',
      status: 'DRAFT',
      warehouseId: 'warehouse-1',
      items: [],
    });
    await expect(service.createSalesReservation('order-1', {
      salesOrderItemId: 'line-1', locationId: 'location-1', quantity: 1,
    })).rejects.toBeInstanceOf(ConflictException);

    tx.salesOrder.findUnique.mockResolvedValueOnce({
      id: 'order-1',
      status: 'CONFIRMED',
      warehouseId: 'warehouse-1',
      items: [],
    });
    await expect(service.createSalesReservation('order-1', {
      salesOrderItemId: 'other-order-line', locationId: 'location-1', quantity: 1,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventoryReservation.create).not.toHaveBeenCalled();
  });

  it('rejects a location that is inactive or belongs to a different warehouse', async () => {
    tx.warehouseLocation.findFirst.mockResolvedValue(null);

    await expect(service.createSalesReservation('order-1', {
      salesOrderItemId: 'line-1', locationId: 'location-2', quantity: 1,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.findUnique).not.toHaveBeenCalled();
    expect(tx.inventoryReservation.create).not.toHaveBeenCalled();
  });

  it('enforces both available-stock and unreserved-order quantity limits', async () => {
    await expect(service.createSalesReservation('order-1', {
      salesOrderItemId: 'line-1', locationId: 'location-1', quantity: 9,
    })).rejects.toBeInstanceOf(ConflictException);

    tx.inventory.findUnique.mockResolvedValue({
      id: 'inventory-1', quantity: new Prisma.Decimal('3'), reserved: new Prisma.Decimal('2'),
    });
    await expect(service.createSalesReservation('order-1', {
      salesOrderItemId: 'line-1', locationId: 'location-1', quantity: 2,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventoryReservation.create).not.toHaveBeenCalled();
  });

  it('rejects non-positive and non-finite quantities', async () => {
    await expect(service.createSalesReservation('order-1', {
      salesOrderItemId: 'line-1', locationId: 'location-1', quantity: 0,
    })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.createSalesReservation('order-1', {
      salesOrderItemId: 'line-1', locationId: 'location-1', quantity: 'NaN',
    })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('shows active, consumed and released reservations with available stock options', async () => {
    prisma.salesOrder.findUnique.mockResolvedValue({
      id: 'order-1',
      orderNumber: 'SO-1',
      status: 'CONFIRMED',
      warehouseId: 'warehouse-1',
      customer: { name: 'Customer' },
      warehouse: { name: 'Main warehouse' },
      items: [{
        id: 'line-1',
        productId: 'product-1',
        quantity: '5',
        shippedQuantity: '0',
        product: { id: 'product-1', name: 'Widget', sku: 'W-1' },
        reservations: [
          {
            id: 'active',
            quantity: '2',
            fulfilledQuantity: '1',
            releasedAt: null,
            inventory: { locationId: 'location-1', location: { id: 'location-1', code: 'A-01', warehouse: { name: 'Main warehouse' } } },
          },
          {
            id: 'consumed',
            quantity: '1',
            fulfilledQuantity: '1',
            releasedAt: null,
            inventory: { locationId: 'location-2', location: { id: 'location-2', code: 'A-02', warehouse: { name: 'Main warehouse' } } },
          },
          {
            id: 'released',
            quantity: '1',
            fulfilledQuantity: '0',
            releasedAt: new Date(),
            inventory: { locationId: 'location-3', location: { id: 'location-3', code: 'A-03', warehouse: { name: 'Main warehouse' } } },
          },
        ],
      }],
    });
    prisma.inventory.findMany.mockResolvedValue([{
      productId: 'product-1',
      quantity: new Prisma.Decimal('8'),
      reserved: new Prisma.Decimal('3'),
      location: { id: 'location-4', code: 'B-01', warehouse: { name: 'Main warehouse' } },
    }]);

    const result = await service.salesReservationOptions('order-1');

    expect(result.items[0]).toMatchObject({
      alreadyReservedQuantity: '3',
      remainingReservedQuantity: '1',
      unreservedQuantity: '4',
      eligibleLocations: [{ id: 'location-4', availableQuantity: '5' }],
      reservations: [
        { id: 'active', status: 'PARTIALLY_FULFILLED', remainingQuantity: '1' },
        { id: 'consumed', status: 'CONSUMED', remainingQuantity: '0' },
        { id: 'released', status: 'RELEASED', remainingQuantity: '1' },
      ],
    });
  });
});
