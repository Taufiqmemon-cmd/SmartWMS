import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReplenishmentActionStatus, ReplenishmentStatus } from './replenishment.dto.js';
import { ReplenishmentService } from './replenishment.service.js';

describe('ReplenishmentService', () => {
  const prisma = {
    product: { findMany: vi.fn() },
    inventory: { findMany: vi.fn() },
    warehouse: { findUnique: vi.fn() },
    purchaseOrder: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), count: vi.fn() },
    purchaseOrderItem: { findMany: vi.fn(), count: vi.fn() },
    $transaction: vi.fn((cb) => cb(prisma)),
  };
  const settings = { getSettings: vi.fn().mockResolvedValue({ lowStockThreshold: 10 }) };
  const service = new ReplenishmentService(prisma as unknown as PrismaService, settings as never);

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.$transaction.mockImplementation((cb) => cb(prisma));
    prisma.warehouse.findUnique.mockResolvedValue({ id: 'wh1', name: 'Main', code: 'WH-1' });
  });

  describe('getRecommendations', () => {
    it('returns recommendations for products below minimum stock', async () => {
      const product = { id: 'p1', name: 'Widget', sku: 'W-1', unit: 'PCS', minimumStock: '10', maximumStock: '20', costPrice: '2.50' };
      const warehouse = { id: 'wh1', name: 'Main', code: 'WH-1' };

      prisma.product.findMany.mockResolvedValue([product]);
      prisma.inventory.findMany.mockResolvedValue([
        { productId: 'p1', quantity: '5', reserved: '1', product, location: { warehouseId: 'wh1', warehouse } },
        { productId: 'p1', quantity: '3', reserved: '1', product, location: { warehouseId: 'wh1', warehouse } },
      ]);
      prisma.purchaseOrder.findMany.mockResolvedValue([]);

      const result = await service.getRecommendations({ warehouseId: 'wh1' });

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        availableQuantity: '6',
        minimumStock: '10',
        targetStock: '20',
        minimumTopUp: '4',
        recommendedQuantity: '14',
        status: ReplenishmentStatus.LOW_STOCK,
      });
      expect(result[0].warehouse).toMatchObject({ id: 'wh1', name: 'Main', code: 'WH-1' });
    });

    it('treats NULL maximum as unlimited and returns minimum top-up', async () => {
      const product = { id: 'p1', name: 'Widget', sku: 'W-1', unit: 'PCS', minimumStock: '10', maximumStock: null, costPrice: '2.50' };
      const warehouse = { id: 'wh1', name: 'Main', code: 'WH-1' };

      prisma.product.findMany.mockResolvedValue([product]);
      prisma.inventory.findMany.mockResolvedValue([
        { productId: 'p1', quantity: '2', reserved: '0', product, location: { warehouseId: 'wh1', warehouse } },
      ]);
      prisma.purchaseOrder.findMany.mockResolvedValue([]);

      const result = await service.getRecommendations({ warehouseId: 'wh1' });

      expect(result[0]).toMatchObject({
        maximumStock: null,
        targetStock: null,
        minimumTopUp: '8',
        recommendedQuantity: '8',
        status: 'LOW_STOCK',
      });
    });

    it('includes a product without inventory at zero in global recommendations', async () => {
      const product = { id: 'p1', name: 'No Stock', sku: 'N-1', unit: 'PCS', minimumStock: '10', maximumStock: null, costPrice: null };

      prisma.product.findMany.mockResolvedValue([product]);
      prisma.inventory.findMany.mockResolvedValue([]);
      prisma.purchaseOrder.findMany.mockResolvedValue([]);

      const result = await service.getRecommendations({});

      expect(result[0]).toMatchObject({
        grossQuantity: '0',
        reservedQuantity: '0',
        availableQuantity: '0',
        minimumTopUp: '10',
        recommendedQuantity: '10',
        status: 'OUT_OF_STOCK',
        warehouse: null,
      });
    });

    it('includes zero-stock products in warehouse-filtered recommendations', async () => {
      const product = { id: 'p1', name: 'No Stock', sku: 'N-1', unit: 'PCS', minimumStock: '10', maximumStock: null, costPrice: null };
      prisma.product.findMany.mockResolvedValue([product]);
      prisma.inventory.findMany.mockResolvedValue([]);
      prisma.purchaseOrder.findMany.mockResolvedValue([]);

      const result = await service.getRecommendationsPage({ warehouseId: 'wh1' });

      expect(result.total).toBe(1);
      expect(result.data[0]).toMatchObject({
        availableQuantity: '0',
        status: 'OUT_OF_STOCK',
        warehouse: { id: 'wh1', name: 'Main', code: 'WH-1' },
      });
    });

    it('applies supplier and status filters to both results and pagination totals', async () => {
      const products = [
        { id: 'p1', name: 'Out', sku: 'O-1', unit: 'PCS', minimumStock: '10', maximumStock: null, costPrice: null },
        { id: 'p2', name: 'Low', sku: 'L-1', unit: 'PCS', minimumStock: '10', maximumStock: null, costPrice: null },
      ];
      const warehouse = { id: 'wh1', name: 'Main', code: 'WH-1' };
      prisma.product.findMany.mockResolvedValue(products);
      prisma.inventory.findMany.mockResolvedValue([
        { productId: 'p1', quantity: '0', reserved: '0', product: products[0], location: { warehouseId: 'wh1', warehouse } },
        { productId: 'p2', quantity: '5', reserved: '0', product: products[1], location: { warehouseId: 'wh1', warehouse } },
      ]);
      prisma.purchaseOrder.findMany.mockResolvedValue([
        { items: [{ productId: 'p1' }], supplier: { id: 's1', name: 'Supplier 1', code: 'S1' } },
        { items: [{ productId: 'p2' }], supplier: { id: 's2', name: 'Supplier 2', code: 'S2' } },
      ]);

      const result = await service.getRecommendationsPage({
        warehouseId: 'wh1',
        supplierId: 's2',
        status: ReplenishmentStatus.LOW_STOCK,
      });

      expect(result.total).toBe(1);
      expect(result.pageCount).toBe(1);
      expect(result.data).toHaveLength(1);
      expect(result.data[0]).toMatchObject({ product: { id: 'p2' }, supplier: { id: 's2' }, status: 'LOW_STOCK' });
    });

    it('filters by search term', async () => {
      const product = { id: 'p1', name: 'Widget Pro', sku: 'WP-1', unit: 'PCS', minimumStock: '10', maximumStock: null, costPrice: '5.00' };
      prisma.product.findMany.mockResolvedValue([product]);
      prisma.inventory.findMany.mockResolvedValue([
        { productId: 'p1', quantity: '0', reserved: '0', product, location: { warehouseId: 'wh1', warehouse: { id: 'wh1', name: 'Main', code: 'WH-1' } } },
      ]);
      prisma.purchaseOrder.findMany.mockResolvedValue([]);

      const result = await service.getRecommendations({ search: 'Pro' });

      expect(prisma.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.arrayContaining([
              expect.objectContaining({ name: expect.objectContaining({ contains: 'Pro' }) }),
            ]),
          }),
        })
      );
      expect(result).toHaveLength(1);
    });

    it('filters by status', async () => {
      const productOut = { id: 'p1', name: 'Out', sku: 'O-1', unit: 'PCS', minimumStock: '10', maximumStock: null, costPrice: null };
      const productLow = { id: 'p2', name: 'Low', sku: 'L-1', unit: 'PCS', minimumStock: '10', maximumStock: null, costPrice: null };

      prisma.product.findMany.mockResolvedValue([productOut, productLow]);
      prisma.inventory.findMany.mockResolvedValue([
        { productId: 'p1', quantity: '0', reserved: '0', product: productOut, location: { warehouseId: 'wh1', warehouse: { id: 'wh1', name: 'Main', code: 'WH-1' } } },
        { productId: 'p2', quantity: '5', reserved: '0', product: productLow, location: { warehouseId: 'wh1', warehouse: { id: 'wh1', name: 'Main', code: 'WH-1' } } },
      ]);
      prisma.purchaseOrder.findMany.mockResolvedValue([]);

      const result = await service.getRecommendations({ status: ReplenishmentStatus.OUT_OF_STOCK });

      expect(result).toHaveLength(1);
      expect(result[0].product.sku).toBe('O-1');
    });

    it('returns AT_MINIMUM recommendations with a target-stock top-up', async () => {
      const product = {
        id: 'p1',
        name: 'At Minimum',
        sku: 'AM-1',
        unit: 'PCS',
        minimumStock: '10',
        maximumStock: '20',
        costPrice: null,
      };
      prisma.product.findMany.mockResolvedValue([product]);
      prisma.inventory.findMany.mockResolvedValue([
        {
          productId: 'p1',
          quantity: '10',
          reserved: '0',
          product,
          location: {
            warehouseId: 'wh1',
            warehouse: { id: 'wh1', name: 'Main', code: 'WH-1' },
          },
        },
      ]);
      prisma.purchaseOrder.findMany.mockResolvedValue([]);

      const result = await service.getRecommendations({
        status: ReplenishmentStatus.AT_MINIMUM,
      });

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        availableQuantity: '10',
        minimumTopUp: '0',
        recommendedQuantity: '10',
        status: 'AT_MINIMUM',
      });
    });

    it('uses the global low-stock threshold when product minimum is null', async () => {
      const product = {
        id: 'p1',
        name: 'Global Threshold',
        sku: 'GT-1',
        unit: 'PCS',
        minimumStock: null,
        maximumStock: null,
        costPrice: null,
      };
      prisma.product.findMany.mockResolvedValue([product]);
      prisma.inventory.findMany.mockResolvedValue([]);
      prisma.purchaseOrder.findMany.mockResolvedValue([]);

      const result = await service.getRecommendations({});

      expect(result[0]).toMatchObject({
        minimumStock: '10',
        minimumTopUp: '10',
        recommendedQuantity: '10',
        status: 'OUT_OF_STOCK',
      });
    });
  });

  describe('getSummary', () => {
    it('calculates correct summary statistics', async () => {
      prisma.product.findMany.mockResolvedValue([
        { id: 'p1', minimumStock: '10', maximumStock: null, costPrice: '2.00' },
        { id: 'p2', minimumStock: '20', maximumStock: '30', costPrice: '5.00' },
        { id: 'p3', minimumStock: '5', maximumStock: null, costPrice: '1.00' },
      ]);
      prisma.inventory.findMany.mockResolvedValue([
        { productId: 'p1', quantity: '100', reserved: '10' },
        { productId: 'p2', quantity: '5', reserved: '0' },
        { productId: 'p3', quantity: '0', reserved: '0' },
      ]);

      const result = await service.getSummary();

      expect(result.totalProducts).toBe(3);
      expect(result.outOfStockProducts).toBe(1); // p3
      expect(result.lowStockProducts).toBe(1);  // p2
      expect(result.aboveMinimumProducts).toBe(1); // p1
    });
  });

  describe('createReplenishmentOrder', () => {
    it('creates a draft purchase order', async () => {
      const order = { id: 'po1', orderNumber: 'PO-20240101-ABC12345' };
      prisma.purchaseOrder.findFirst.mockResolvedValue(null);
      prisma.purchaseOrder.create.mockResolvedValue(order);

      const result = await service.createReplenishmentOrder(
        {
          supplierId: 'sup1',
          warehouseId: 'wh1',
          items: [{ productId: 'p1', quantity: 10, unitCost: 2.5 }],
        },
        'user1'
      );

      expect(result.orderNumber).toBe('PO-20240101-ABC12345');
      expect(prisma.purchaseOrder.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            createdById: 'user1',
            status: 'DRAFT',
            items: { create: [{ productId: 'p1', quantity: expect.any(Object), unitCost: expect.any(Object) }] },
          }),
        })
      );
    });

    it('creates a submitted order when skipDraft is true', async () => {
      const order = { id: 'po1', orderNumber: 'PO-20240101-ABC12345' };
      prisma.purchaseOrder.findFirst.mockResolvedValue(null);
      prisma.purchaseOrder.create.mockResolvedValue(order);
      prisma.purchaseOrder.update.mockResolvedValue({ ...order, status: 'CONFIRMED' });

      const result = await service.createReplenishmentOrder(
        {
          supplierId: 'sup1',
          warehouseId: 'wh1',
          skipDraft: true,
          items: [{ productId: 'p1', quantity: 10, unitCost: 2.5 }],
        },
        'user1'
      );

      expect(prisma.purchaseOrder.update).toHaveBeenCalledWith({
        where: { id: 'po1' },
        data: { status: 'CONFIRMED' },
      });
    });

    it('throws when draft already exists for same products', async () => {
      prisma.purchaseOrder.findFirst.mockResolvedValue({ id: 'existing-po' });

      await expect(
        service.createReplenishmentOrder(
          {
            supplierId: 'sup1',
            warehouseId: 'wh1',
            items: [{ productId: 'p1', quantity: 10, unitCost: 2.5 }],
          },
          'user1'
        )
      ).rejects.toThrow('A draft purchase order already exists');
    });
  });

  describe('getHistory', () => {
    const historyItem = (status: string) => ({
      id: 'item1',
      quantity: new Prisma.Decimal('10'),
      unitCost: new Prisma.Decimal('2.50'),
      product: { id: 'p1', name: 'Widget', sku: 'W-1', unit: 'PCS' },
      purchaseOrder: {
        id: 'po1',
        orderNumber: 'PO-001',
        createdAt: new Date('2024-01-15'),
        updatedAt: new Date('2024-01-20'),
        status,
        supplier: { id: 'sup1', name: 'Supplier A', code: 'SUP-A' },
        warehouse: { id: 'wh1', name: 'Main', code: 'WH-1' },
      },
    });

    it('paginates purchase-order lines and maps action status filters', async () => {
      prisma.purchaseOrderItem.findMany.mockResolvedValue([historyItem('CONFIRMED')]);
      prisma.purchaseOrderItem.count.mockResolvedValue(25);

      const result = await service.getHistory({
        page: 2,
        pageSize: 20,
        status: ReplenishmentActionStatus.APPROVED,
      });

      expect(result.data).toHaveLength(1);
      expect(result.data[0]).toMatchObject({
        purchaseOrderNumber: 'PO-001',
        product: { sku: 'W-1' },
        status: 'APPROVED',
        quantity: '10',
        unitCost: '2.5',
        totalCost: '25',
      });
      expect(prisma.purchaseOrderItem.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { purchaseOrder: { is: { status: { in: ['SUBMITTED', 'CONFIRMED'] } } } },
        skip: 20,
        take: 20,
      }));
      expect(result).toMatchObject({ page: 2, total: 25, pageCount: 2 });
    });

    it('maps DRAFT to PENDING status', async () => {
      prisma.purchaseOrderItem.findMany.mockResolvedValue([historyItem('DRAFT')]);
      prisma.purchaseOrderItem.count.mockResolvedValue(1);

      const result = await service.getHistory({ status: ReplenishmentActionStatus.PENDING });
      expect(result.data[0].status).toBe('PENDING');
      expect(prisma.purchaseOrderItem.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { purchaseOrder: { is: { status: 'DRAFT' } } },
      }));
    });

    it('maps CONFIRMED to APPROVED status', async () => {
      prisma.purchaseOrderItem.findMany.mockResolvedValue([historyItem('CONFIRMED')]);
      prisma.purchaseOrderItem.count.mockResolvedValue(1);

      const result = await service.getHistory({});
      expect(result.data[0].status).toBe('APPROVED');
    });
  });
});