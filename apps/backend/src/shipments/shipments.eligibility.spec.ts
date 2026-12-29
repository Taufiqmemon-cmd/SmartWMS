import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { ShipmentsService } from './shipments.service.js';

describe('ShipmentsService eligible order lookup', () => {
  const prisma = {
    salesOrder: { findMany: vi.fn() },
    shipmentItem: { findMany: vi.fn() },
  };
  const service = new ShipmentsService(prisma as unknown as PrismaService, { getSettings: vi.fn() } as never);

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.salesOrder.findMany.mockResolvedValue([{
      id: 'order-1',
      orderNumber: 'SO-1',
      status: 'CONFIRMED',
      warehouseId: 'warehouse-1',
      customer: { name: 'Customer' },
      warehouse: { name: 'Main warehouse' },
      items: [{
        id: 'line-1',
        productId: 'product-1',
        quantity: '10',
        shippedQuantity: '2',
        product: { id: 'product-1', name: 'Widget', sku: 'W-1' },
        reservations: [
          {
            quantity: '6',
            fulfilledQuantity: '1',
            inventory: {
              productId: 'product-1',
              location: { id: 'location-1', code: 'A-01', warehouseId: 'warehouse-1', isActive: true, warehouse: { name: 'Main warehouse' } },
            },
          },
          {
            quantity: '2',
            fulfilledQuantity: '0',
            inventory: {
              productId: 'product-1',
              location: { id: 'location-1', code: 'A-01', warehouseId: 'warehouse-1', isActive: true, warehouse: { name: 'Main warehouse' } },
            },
          },
          {
            quantity: '5',
            fulfilledQuantity: '0',
            releasedAt: new Date(),
            inventory: {
              productId: 'product-1',
              location: { id: 'location-1', code: 'A-01', warehouseId: 'warehouse-1', isActive: true, warehouse: { name: 'Main warehouse' } },
            },
          },
          {
            quantity: '9',
            fulfilledQuantity: '0',
            inventory: {
              productId: 'product-1',
              location: { id: 'inactive-location', code: 'A-02', warehouseId: 'warehouse-1', isActive: false, warehouse: { name: 'Main warehouse' } },
            },
          },
          {
            quantity: '9',
            fulfilledQuantity: '0',
            inventory: {
              productId: 'other-product',
              location: { id: 'wrong-product-location', code: 'B-01', warehouseId: 'warehouse-1', isActive: true, warehouse: { name: 'Main warehouse' } },
            },
          },
          {
            quantity: '9',
            fulfilledQuantity: '0',
            inventory: {
              productId: 'product-1',
              location: { id: 'other-warehouse-location', code: 'C-01', warehouseId: 'warehouse-2', isActive: true, warehouse: { name: 'Other warehouse' } },
            },
          },
        ],
      }],
    }]);
    prisma.shipmentItem.findMany.mockResolvedValue([
      { salesOrderItemId: 'line-1', locationId: 'location-1', quantity: '2' },
    ]);
  });

  it('returns active order lines with only valid reserved locations and their remaining quantity', async () => {
    const result = await service.eligibleOrders();

    expect(prisma.salesOrder.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: { in: ['CONFIRMED', 'PARTIALLY_SHIPPED'] } },
    }));
    expect(result).toMatchObject([{
      id: 'order-1',
      items: [{
        id: 'line-1',
        product: { name: 'Widget', sku: 'W-1' },
        orderedQuantity: '10',
        alreadyReservedQuantity: '7',
        remainingEligibleQuantity: '5',
        reservations: [{
          locationId: 'location-1',
          warehouseName: 'Main warehouse',
          code: 'A-01',
          reservedQuantity: '7',
          remainingEligibleQuantity: '5',
        }],
      }],
    }]);
    expect(result[0].items[0].reservations).toHaveLength(1);
  });

  it('omits orders with no active, unconsumed reservation', async () => {
    prisma.salesOrder.findMany.mockResolvedValue([{
      id: 'order-2',
      orderNumber: 'SO-2',
      status: 'CONFIRMED',
      warehouseId: 'warehouse-1',
      customer: { name: 'Customer' },
      warehouse: { name: 'Main warehouse' },
      items: [{
        id: 'line-2',
        productId: 'product-1',
        quantity: '2',
        shippedQuantity: '0',
        product: { id: 'product-1', name: 'Widget', sku: 'W-1' },
        reservations: [{
          quantity: '2',
          fulfilledQuantity: '2',
          inventory: {
            productId: 'product-1',
            location: { id: 'location-1', code: 'A-01', warehouseId: 'warehouse-1', isActive: true, warehouse: { name: 'Main warehouse' } },
          },
        }],
      }],
    }]);

    await expect(service.eligibleOrders()).resolves.toEqual([]);
  });

  it('uses no location lookup when there are no confirmed order lines', async () => {
    prisma.salesOrder.findMany.mockResolvedValue([]);

    await expect(service.eligibleOrders()).resolves.toEqual([]);
    expect(prisma.shipmentItem.findMany).not.toHaveBeenCalled();
  });
});
