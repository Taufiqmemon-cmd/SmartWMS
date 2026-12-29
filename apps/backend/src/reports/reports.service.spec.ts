import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReportsService } from './reports.service.js';

describe('ReportsService historical movements', () => {
  it('keeps historical movements from inactive locations in the result shape', async () => {
    const prisma = { stockMovement: { findMany: vi.fn().mockResolvedValue([]) } };
    const service = new ReportsService(prisma as unknown as PrismaService, { getSettings: vi.fn().mockResolvedValue({ lowStockAlerts: true, valuationMethod: "FIFO" }) } as never, { calculate: vi.fn().mockResolvedValue({ inventoryValue: null, valuedUnits: "0" }) } as never);
    await service.movements({});
    expect(prisma.stockMovement.findMany).toHaveBeenCalledWith(expect.objectContaining({
      include: expect.objectContaining({ fromLocation: true, toLocation: true }),
    }));
    const query = prisma.stockMovement.findMany.mock.calls[0][0];
    expect(query.where).not.toHaveProperty('fromLocation');
    expect(query.where).not.toHaveProperty('toLocation');
  });

  it('returns a paginated movement slice with the filtered total', async () => {
    const prisma = {
      stockMovement: {
        findMany: vi.fn().mockResolvedValue([{ id: 'm26' }]),
        count: vi.fn().mockResolvedValue(76),
      },
    };
    const service = new ReportsService(prisma as unknown as PrismaService, { getSettings: vi.fn().mockResolvedValue({ lowStockAlerts: true, valuationMethod: "FIFO" }) } as never, { calculate: vi.fn().mockResolvedValue({ inventoryValue: null, valuedUnits: "0" }) } as never);

    const result = await service.movementsPage({ type: 'INBOUND' }, { page: 2, pageSize: 25 });

    expect(prisma.stockMovement.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { type: 'INBOUND' },
      skip: 25,
      take: 25,
    }));
    expect(prisma.stockMovement.count).toHaveBeenCalledWith({ where: { type: 'INBOUND' } });
    expect(result).toMatchObject({ data: [{ id: 'm26' }], total: 76, page: 2, pageSize: 25 });
  });

  it('returns a paginated movement slice with the filtered total', async () => {
    const prisma = {
      stockMovement: {
        findMany: vi.fn().mockResolvedValue([{ id: 'm26' }]),
        count: vi.fn().mockResolvedValue(76),
      },
    };
    const service = new ReportsService(prisma as unknown as PrismaService, { getSettings: vi.fn().mockResolvedValue({ lowStockAlerts: true, valuationMethod: "FIFO" }) } as never, { calculate: vi.fn().mockResolvedValue({ inventoryValue: null, valuedUnits: "0" }) } as never);

    const result = await service.movementsPage({ type: 'INBOUND' }, { page: 2, pageSize: 25 });

    expect(prisma.stockMovement.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { type: 'INBOUND' },
      skip: 25,
      take: 25,
    }));
    expect(prisma.stockMovement.count).toHaveBeenCalledWith({ where: { type: 'INBOUND' } });
    expect(result).toMatchObject({ data: [{ id: 'm26' }], total: 76, page: 2, pageSize: 25 });
  });
});

describe('ReportsService paginated orders', () => {
  it('reports separate category totals for per-kind pages', async () => {
    const prisma = {
      purchaseOrder: {
        findMany: vi.fn().mockResolvedValue([{ id: 'po-1' }]),
        count: vi.fn().mockResolvedValue(71),
      },
      salesOrder: {
        findMany: vi.fn().mockResolvedValue([{ id: 'so-1' }]),
        count: vi.fn().mockResolvedValue(20),
      },
    };
    const service = new ReportsService(prisma as unknown as PrismaService, { getSettings: vi.fn().mockResolvedValue({ lowStockAlerts: true, valuationMethod: "FIFO" }) } as never, { calculate: vi.fn().mockResolvedValue({ inventoryValue: null, valuedUnits: "0" }) } as never);

    const result = await service.ordersPage(undefined, undefined, { page: 2, pageSize: 50 });

    expect(result).toMatchObject({
      purchaseOrders: [{ id: 'po-1' }],
      salesOrders: [{ id: 'so-1' }],
      purchaseOrderTotal: 71,
      salesOrderTotal: 20,
      total: 91,
      page: 2,
      pageSize: 50,
      pageCount: 2,
    });
  });
});

describe('ReportsService shipments', () => {
  it('includes locations on each paginated shipment item', async () => {
    const prisma = {
      shipment: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
    };
    const service = new ReportsService(prisma as unknown as PrismaService, { getSettings: vi.fn().mockResolvedValue({ lowStockAlerts: true, valuationMethod: "FIFO" }) } as never, { calculate: vi.fn().mockResolvedValue({ inventoryValue: null, valuedUnits: "0" }) } as never);

    await service.shipmentsPage(undefined, undefined, { page: 1, pageSize: 20 });

    expect(prisma.shipment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      include: expect.objectContaining({
        items: {
          include: expect.objectContaining({
            location: true,
            salesOrderItem: { include: { product: true } },
          }),
        },
      }),
    }));
  });
});

describe('ReportsService configured time zone', () => {
  it('uses the saved time zone when filtering report dates', async () => {
    const prisma = {
      stockMovement: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
    };
    const settings = { getSettings: vi.fn().mockResolvedValue({ timezone: 'America/New_York' }) };
    const service = new ReportsService(
      prisma as unknown as PrismaService,
      settings as never,
      { calculate: vi.fn() } as never,
    );

    await service.movementsPage({ from: '2026-06-02' }, { page: 1, pageSize: 20 });

    expect(prisma.stockMovement.findMany.mock.calls[0][0].where.createdAt).toEqual({
      gte: new Date('2026-06-02T04:00:00.000Z'),
    });
  });
});

describe('ReportsService summary consistency', () => {
  it('limits product and inventory totals to active products', async () => {
    const prisma = {
      warehouse: { count: vi.fn().mockResolvedValue(1) },
      product: {
        count: vi.fn().mockResolvedValue(1),
        findMany: vi.fn().mockResolvedValue([{ id: 'p1', minimumStock: '5' }]),
      },
      inventory: {
        findMany: vi.fn().mockResolvedValue([{
          productId: 'p1',
          quantity: '4',
          reserved: '1',
          product: { id: 'p1', sku: 'SKU-1', minimumStock: '5', costPrice: '2' },
          location: { warehouseId: 'wh1' },
        }]),
      },
      purchaseOrder: { groupBy: vi.fn().mockResolvedValue([]) },
      salesOrder: { groupBy: vi.fn().mockResolvedValue([]) },
      shipment: { groupBy: vi.fn().mockResolvedValue([]) },
      stockMovement: { count: vi.fn().mockResolvedValue(1) },
    };
    const service = new ReportsService(prisma as unknown as PrismaService, { getSettings: vi.fn().mockResolvedValue({ lowStockAlerts: true, valuationMethod: "FIFO" }) } as never, { calculate: vi.fn().mockResolvedValue({ inventoryValue: null, valuedUnits: "0" }) } as never);

    const result = await service.summary();

    expect(prisma.product.count).toHaveBeenCalledWith({ where: { isActive: true } });
    expect(prisma.inventory.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { product: { isActive: true } },
    }));
    expect(result).toMatchObject({ products: 1, totalUnits: '4', reservedUnits: '1', availableUnits: '3' });
  });
});
