import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_SYSTEM_SETTINGS } from '../settings/settings.service.js';
import { OrdersService } from './orders.service.js';

describe('OrdersService configured order prefixes', () => {
  const prisma = {
    purchaseOrder: { create: vi.fn().mockImplementation(({ data }) => Promise.resolve(data)) },
    salesOrder: { create: vi.fn().mockImplementation(({ data }) => Promise.resolve(data)) },
  };
  const settings = {
    getSettings: vi.fn().mockResolvedValue({
      ...DEFAULT_SYSTEM_SETTINGS,
      purchaseOrderPrefix: 'BUY',
      salesOrderPrefix: 'SALE_',
    }),
  };
  const service = new OrdersService(prisma as unknown as PrismaService, settings as never);

  it('uses the saved prefix when creating a purchase order', async () => {
    const result = await service.createPurchase({ supplierId: 'supplier-1', warehouseId: 'warehouse-1', items: [] });

    expect(result.orderNumber).toMatch(/^BUY-\d{8}-[A-F0-9]{8}$/);
  });

  it('uses the saved prefix when creating a sales order', async () => {
    const result = await service.createSales({ customerId: 'customer-1', warehouseId: 'warehouse-1', items: [] });

    expect(result.orderNumber).toMatch(/^SALE_\d{8}-[A-F0-9]{8}$/);
  });
});
