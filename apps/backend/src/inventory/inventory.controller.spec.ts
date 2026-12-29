import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ROLES_KEY } from '../auth/roles.decorator.js';
import { InventoryController } from './inventory.controller.js';

describe('InventoryController', () => {
  const inventory = {
    summary: vi.fn(),
    replenishment: vi.fn(),
    list: vi.fn(),
    get: vi.fn(),
    adjust: vi.fn(),
    importRows: vi.fn(),
    transfer: vi.fn(),
  };
  const controller = new InventoryController(inventory as never);

  it('validates stock status and pagination query values', () => {
    expect(() => controller.list(undefined, undefined, undefined, undefined, 'all')).toThrow(
      BadRequestException,
    );
    expect(() => controller.list(undefined, undefined, undefined, undefined, undefined, '0')).toThrow(
      BadRequestException,
    );
  });

  it('passes sorting and pagination to the inventory service', () => {
    void controller.list(
      'widget',
      'warehouse-1',
      'location-1',
      'product-1',
      'low',
      '2',
      '50',
      'available',
      'desc',
    );
    expect(inventory.list).toHaveBeenCalledWith({
      search: 'widget',
      warehouseId: 'warehouse-1',
      locationId: 'location-1',
      productId: 'product-1',
      status: 'low',
      page: 2,
      pageSize: 50,
      sortBy: 'available',
      sortDirection: 'desc',
    });
  });

  it('passes movement pagination to the location inventory detail service', () => {
    void controller.get('inventory-1', '3', '25');
    expect(inventory.get).toHaveBeenCalledWith('inventory-1', 3, 25);
  });

  it('protects inventory mutations with the existing role list', () => {
    expect(Reflect.getMetadata(ROLES_KEY, InventoryController.prototype.adjust)).toEqual([
      'ADMIN',
      'MANAGER',
      'SUPERVISOR',
      'OPERATOR',
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, InventoryController.prototype.importCsv)).toEqual([
      'ADMIN',
      'MANAGER',
      'SUPERVISOR',
      'OPERATOR',
    ]);
    expect(Reflect.getMetadata(ROLES_KEY, InventoryController.prototype.transfer)).toEqual([
      'ADMIN',
      'MANAGER',
      'SUPERVISOR',
      'OPERATOR',
    ]);
  });
});
