import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProductsService } from './products.service.js';

describe('ProductsService', () => {
  const prisma = {
    product: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn().mockResolvedValue(1),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };
  const service = new ProductsService(prisma as unknown as PrismaService);
  beforeEach(() => vi.clearAllMocks());

  it('searches product name, SKU, and barcode', async () => {
    prisma.product.findMany.mockResolvedValue([]);
    await service.findAll('cable');
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: expect.arrayContaining([
            { sku: { contains: 'cable', mode: 'insensitive' } },
            { name: { contains: 'cable', mode: 'insensitive' } },
            { barcode: { contains: 'cable', mode: 'insensitive' } },
          ]),
        },
      }),
    );
  });

  it('rejects duplicate SKU or barcode', async () => {
    prisma.product.create.mockRejectedValue({ code: 'P2002' });
    await expect(
      service.create({ sku: 'SKU-1', name: 'Cable' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('derives zero totals and out-of-stock status for a product without inventory', async () => {
    prisma.product.findMany.mockResolvedValue([
      {
        id: 'p1',
        sku: 'P-1',
        name: 'Cable',
        minimumStock: '10',
        maximumStock: null,
        inventory: [],
      },
    ]);
    const result = await service.findAll({ page: 1, pageSize: 20 });
    if (Array.isArray(result))
      throw new Error('Expected paginated product results');
    expect(result.data[0]).toMatchObject({
      grossStock: '0',
      reservedStock: '0',
      availableStock: '0',
      stockStatus: 'OUT_OF_STOCK',
      minimumTopUp: '10',
    });
  });

  it('aggregates decimal inventory totals by available stock', async () => {
    prisma.product.findMany.mockResolvedValue([
      {
        id: 'p1',
        sku: 'P-1',
        name: 'Cable',
        minimumStock: '10',
        maximumStock: null,
        inventory: [{ quantity: '12.125', reserved: '4.125' }],
      },
    ]);
    const result = await service.findAll({ page: 1, pageSize: 20 });
    if (Array.isArray(result))
      throw new Error('Expected paginated product results');
    expect(result.data[0]).toMatchObject({
      grossStock: '12.125',
      reservedStock: '4.125',
      availableStock: '8',
      stockStatus: 'LOW_STOCK',
      minimumTopUp: '2',
    });
  });

  it('preserves product master fields and inventory relationships in detail results', async () => {
    prisma.product.findUnique.mockResolvedValue({
      id: 'p1',
      sku: 'P-1',
      name: 'Cable',
      productCode: 'CODE-1',
      category: 'Tools',
      brand: 'Acme',
      barcode: '0123456789012',
      costPrice: '4.25',
      sellingPrice: '7.50',
      minimumStock: null,
      inventory: [
        {
          quantity: '12',
          reserved: '2',
          location: { code: 'A-1', warehouse: { name: 'Main' } },
        },
      ],
      movements: [],
      _count: { inventory: 1, movements: 0 },
    });

    const result = await service.findOne('p1');

    expect(result).toMatchObject({
      sku: 'P-1',
      productCode: 'CODE-1',
      category: 'Tools',
      brand: 'Acme',
      barcode: '0123456789012',
      costPrice: '4.25',
      sellingPrice: '7.50',
      availableStock: '10',
      inventory: [{ location: { code: 'A-1', warehouse: { name: 'Main' } } }],
    });
  });

  it('updates only supplied fields after checking the product exists', async () => {
    prisma.product.findUnique.mockResolvedValue({
      id: 'p1',
      sku: 'P-1',
      name: 'Cable',
      minimumStock: null,
      inventory: [],
      movements: [],
      _count: { inventory: 0, movements: 0 },
    });
    prisma.product.update.mockResolvedValue({ id: 'p1', category: 'Tools' });

    await expect(service.update('p1', { category: 'Tools' })).resolves.toEqual({
      id: 'p1',
      category: 'Tools',
    });
    expect(prisma.product.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { category: 'Tools' },
    });
  });
});
