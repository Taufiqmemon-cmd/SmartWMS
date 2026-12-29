import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductsService } from './products.service.js';
import { ProductsController } from './products.controller.js';

describe('ProductsController', () => {
  const products = {
    summary: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    deactivate: vi.fn(),
  };
  const controller = new ProductsController(
    products as unknown as ProductsService,
  );

  beforeEach(() => vi.clearAllMocks());

  it('passes list search and filters through to the product service', () => {
    const result = { data: [], total: 0, page: 2, pageSize: 25, pageCount: 0 };
    products.findAll.mockReturnValue(result);

    expect(
      controller.findAll('cable', 'Tools', 'Acme', 'active', '2', '25'),
    ).toBe(result);
    expect(products.findAll).toHaveBeenCalledWith({
      search: 'cable',
      category: 'Tools',
      brand: 'Acme',
      status: 'active',
      page: 2,
      pageSize: 25,
    });
  });

  it('forwards product detail requests by id', () => {
    const detail = { id: 'product-1', sku: 'SKU-1', inventory: [] };
    products.findOne.mockReturnValue(detail);

    expect(controller.findOne('product-1')).toBe(detail);
    expect(products.findOne).toHaveBeenCalledWith('product-1');
  });

  it('allows zero and valid numeric prices on updates', async () => {
    products.update.mockResolvedValue({ id: 'product-1' });

    await expect(
      controller.update('product-1', {
        costPrice: 0,
        sellingPrice: '12.50',
        category: ' Tools ',
      }),
    ).resolves.toEqual({ id: 'product-1' });
    expect(products.update).toHaveBeenCalledWith('product-1', {
      costPrice: 0,
      sellingPrice: '12.50',
      category: 'Tools',
    });
  });

  it('rejects non-numeric and blank prices before calling the service', () => {
    for (const value of [false, [], {}, '', '  ', '-1', Number.NaN, Infinity]) {
      expect(() =>
        controller.update('product-1', { costPrice: value }),
      ).toThrow(BadRequestException);
    }

    expect(products.update).not.toHaveBeenCalled();
  });
});
