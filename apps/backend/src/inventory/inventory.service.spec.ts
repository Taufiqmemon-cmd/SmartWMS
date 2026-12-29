import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { InventoryService } from './inventory.service.js';

describe('InventoryService', () => {
  const prisma = {
    inventory: { findMany: vi.fn(), count: vi.fn().mockResolvedValue(0), findUnique: vi.fn() },
    product: { findMany: vi.fn() },
    stockMovement: { findMany: vi.fn(), count: vi.fn() },
  };
  const settings = {
    getSettings: vi.fn().mockResolvedValue({
      negativeStockPolicy: false,
      valuationMethod: 'FIFO',
      lowStockThreshold: 10,
    }),
  };
  const valuation = {
    calculate: vi.fn().mockResolvedValue({
      inventoryValue: '0',
      knownCostSubtotal: null,
      valuedUnits: '0',
      unvaluedUnits: '0',
      unvaluedProducts: 0,
    }),
  };
  const service = new InventoryService(
    prisma as unknown as PrismaService,
    settings as never,
    valuation as never,
  );
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.inventory.findMany.mockResolvedValue([]);
    prisma.inventory.count.mockResolvedValue(0);
    prisma.inventory.findUnique.mockResolvedValue(null);
    prisma.product.findMany.mockResolvedValue([]);
    prisma.stockMovement.findMany.mockResolvedValue([]);
    prisma.stockMovement.count.mockResolvedValue(0);
    settings.getSettings.mockResolvedValue({
      negativeStockPolicy: false,
      valuationMethod: 'FIFO',
      lowStockThreshold: 10,
    });
  });

  it('returns product and warehouse location details with balances', async () => {
    prisma.inventory.findMany.mockResolvedValue([]);
    await service.findAll();
    expect(prisma.inventory.findMany).toHaveBeenCalledWith(expect.objectContaining({
      include: expect.objectContaining({ product: true, location: expect.any(Object) }),
    }));
  });

  it('applies warehouse and search filters together', async () => {
    prisma.inventory.findMany.mockResolvedValue([]);
    await service.findAll('widget', 'warehouse-1');
    const args = prisma.inventory.findMany.mock.calls[0][0];
    expect(args.where.location).toEqual(expect.objectContaining({ warehouseId: 'warehouse-1' }));
    expect(args.where.OR).toEqual(expect.arrayContaining([{ product: { sku: { contains: 'widget', mode: 'insensitive' } } }]));
  });

  it('classifies stock status per location instead of aggregating by product', async () => {
    const base = {
      product: {
        id: 'p1',
        sku: 'P1',
        name: 'Widget',
        unit: 'PCS',
        minimumStock: '10',
        costPrice: null,
      },
    };
    prisma.inventory.findMany.mockResolvedValue([
      {
        id: 'i1',
        productId: 'p1',
        locationId: 'l1',
        quantity: '5',
        reserved: '5',
        updatedAt: new Date('2026-01-01T00:00:00Z'),
        ...base,
        location: {
          id: 'l1',
          code: 'A1',
          warehouseId: 'w1',
          warehouse: { id: 'w1', name: 'Main', code: 'WH1' },
        },
      },
      {
        id: 'i2',
        productId: 'p1',
        locationId: 'l2',
        quantity: '20',
        reserved: '5',
        updatedAt: new Date('2026-01-02T00:00:00Z'),
        ...base,
        location: {
          id: 'l2',
          code: 'B1',
          warehouseId: 'w1',
          warehouse: { id: 'w1', name: 'Main', code: 'WH1' },
        },
      },
    ]);
    prisma.inventory.count.mockResolvedValue(2);

    const result = await service.list({
      status: 'out',
      page: 1,
      pageSize: 20,
    });

    expect(result.data).toHaveLength(1);
    expect(result.data[0].locationId).toBe('l1');
  });

  it('uses the global low-stock threshold in summary', async () => {
    prisma.product.findMany.mockResolvedValue([
      { id: 'p1', minimumStock: null, costPrice: null },
    ]);
    prisma.inventory.findMany.mockResolvedValue([
      { productId: 'p1', quantity: '5', reserved: '0' },
    ]);

    const result = await service.summary();

    expect(result.lowStockItems).toBe(1);
    expect(result.outOfStockItems).toBe(0);
  });

  it('returns cost coverage fields without presenting an incomplete subtotal as inventory value', async () => {
    prisma.product.findMany.mockResolvedValue([
      { id: 'p1', minimumStock: null, costPrice: null },
    ]);
    prisma.inventory.findMany.mockResolvedValue([
      { productId: 'p1', quantity: '3', reserved: '0' },
    ]);
    valuation.calculate.mockResolvedValue({
      inventoryValue: null,
      knownCostSubtotal: null,
      valuedUnits: '0',
      unvaluedUnits: '3',
      unvaluedProducts: 1,
    });

    const result = await service.summary();

    expect(result).toMatchObject({
      inventoryValue: null,
      knownCostSubtotal: null,
      valuedUnits: 0,
      unvaluedUnits: 3,
      unvaluedProducts: 1,
    });
  });

  it('uses database pagination and sorting when status filtering is not required', async () => {
    await service.list({
      page: 2,
      pageSize: 1,
      sortBy: 'productName',
      sortDirection: 'desc',
    });

    expect(prisma.inventory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 1,
        take: 1,
        orderBy: [{ product: { name: 'desc' } }, { location: { code: 'asc' } }],
      }),
    );
  });

  it('returns location-scoped movement history with pagination metadata', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'i1',
      productId: 'p1',
      locationId: 'l1',
      quantity: '10',
      reserved: '0',
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      product: { id: 'p1', sku: 'P1', name: 'Widget', unit: 'PCS' },
      location: {
        id: 'l1',
        code: 'A1',
        warehouseId: 'w1',
        warehouse: { id: 'w1', name: 'Main', code: 'WH1' },
      },
    });
    prisma.stockMovement.findMany.mockResolvedValue([{ id: 'm1' }]);
    prisma.stockMovement.count.mockResolvedValue(21);

    const result = await service.get('i1', 2, 20);

    expect(prisma.stockMovement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          productId: 'p1',
          OR: [{ fromLocationId: 'l1' }, { toLocationId: 'l1' }],
        },
        skip: 20,
        take: 20,
      }),
    );
    expect(result.movementPageCount).toBe(2);
    expect(result.movementTotal).toBe(21);
  });
});
