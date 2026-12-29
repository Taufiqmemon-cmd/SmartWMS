import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { OrdersService } from './orders.service.js';

describe('OrdersService goods receipts', () => {
  const tx = {
    goodsReceipt: { findUnique: vi.fn(), create: vi.fn(), findUniqueOrThrow: vi.fn() },
    stockMovement: { findMany: vi.fn(), create: vi.fn() },
    user: { findFirst: vi.fn() },
    purchaseOrder: { findUnique: vi.fn(), update: vi.fn() },
    warehouseLocation: { findFirst: vi.fn() },
    inventory: { upsert: vi.fn() },
    purchaseOrderItem: { update: vi.fn(), findMany: vi.fn() },
  };
  const prisma = {
    $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    goodsReceipt: { findMany: vi.fn(), count: vi.fn() },
  };
  const service = new OrdersService(prisma as unknown as PrismaService, { getSettings: vi.fn().mockResolvedValue({ purchaseOrderPrefix: "PO-", salesOrderPrefix: "SO-", negativeStockPolicy: false }) } as never);
  beforeEach(() => vi.clearAllMocks());

  it('returns a prior receipt for an idempotent retry without posting stock again', async () => {
    const receipt = {
      id: 'grn-1', purchaseOrderId: 'po-1',
      items: [{ purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: '2' }],
    };
    tx.goodsReceipt.findUnique.mockResolvedValue(receipt);
    await expect(service.receivePurchase('po-1', {
      createdById: 'user-1', idempotencyKey: 'receipt-key-1',
      items: [{ purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: '2.000' }],
    })).resolves.toBe(receipt);
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it.each([
    ['quantity', { purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: '3' }],
    ['location', { purchaseOrderItemId: 'line-1', locationId: 'loc-2', quantity: '2' }],
    ['purchase-order line', { purchaseOrderItemId: 'line-2', locationId: 'loc-1', quantity: '2' }],
  ])('rejects a receipt idempotency key reused with a different %s', async (_field, item) => {
    const receipt = {
      id: 'grn-1', purchaseOrderId: 'po-1',
      items: [{ purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: '2' }],
    };
    tx.goodsReceipt.findUnique.mockResolvedValue(receipt);

    await expect(service.receivePurchase('po-1', {
      createdById: 'user-1', idempotencyKey: 'receipt-key-1', items: [item],
    })).rejects.toBeInstanceOf(ConflictException);

    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('rejects duplicate purchase-order lines in one receipt', async () => {
    tx.goodsReceipt.findUnique.mockResolvedValue(null);
    tx.stockMovement.findMany.mockResolvedValue([]);
    const line = { purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: 2 };
    await expect(service.receivePurchase('po-1', { createdById: 'user-1', idempotencyKey: 'receipt-key-2', items: [line, line] }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
  });

  it('receives stock once with a matching inbound movement', async () => {
    tx.goodsReceipt.findUnique.mockResolvedValue(null);
    tx.stockMovement.findMany.mockResolvedValue([]);
    tx.user.findFirst.mockResolvedValue({ id: 'user-1' });
    tx.purchaseOrder.findUnique.mockResolvedValue({
      id: 'po-1', orderNumber: 'PO-1', warehouseId: 'w1', status: 'CONFIRMED',
      items: [{ id: 'line-1', productId: 'p1', quantity: '10', receivedQuantity: '0', unitCost: '2' }],
    });
    tx.warehouseLocation.findFirst.mockResolvedValue({ id: 'loc-1', warehouseId: 'w1', isActive: true });
    tx.goodsReceipt.create.mockResolvedValue({ id: 'grn-1' });
    tx.inventory.upsert.mockResolvedValue({ id: 'inventory-1' });
    tx.stockMovement.create.mockResolvedValue({ id: 'movement-1' });
    tx.purchaseOrderItem.update.mockResolvedValue({});
    tx.purchaseOrderItem.findMany.mockResolvedValue([{ quantity: '10', receivedQuantity: '2.125' }]);
    tx.purchaseOrder.update.mockResolvedValue({});
    tx.goodsReceipt.findUniqueOrThrow.mockResolvedValue({ id: 'grn-1' });
    await service.receivePurchase('po-1', {
      createdById: 'user-1', idempotencyKey: 'receipt-key-3',
      items: [{ purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: '2.125' }],
    });
    expect(tx.inventory.upsert.mock.calls[0][0].create.quantity.toString()).toBe('2.125');
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
    expect(tx.stockMovement.create.mock.calls[0][0].data).toMatchObject({ type: 'INBOUND', toLocationId: 'loc-1' });
  });

  it('rejects partial receipt movement replay before applying stock', async () => {
    tx.goodsReceipt.findUnique.mockResolvedValue(null);
    tx.stockMovement.findMany.mockResolvedValue([{ operationKey: 'receipt:receipt-key-4:0' }]);
    await expect(service.receivePurchase('po-1', {
      createdById: 'user-1', idempotencyKey: 'receipt-key-4',
      items: [
        { purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: 1 },
        { purchaseOrderItemId: 'line-2', locationId: 'loc-1', quantity: 1 },
      ],
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
  });

  it('does not commit receipt stock when movement creation fails inside the transaction', async () => {
    let committedUpserts = 0;
    let stagedUpserts = 0;
    prisma.$transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => {
      stagedUpserts = committedUpserts;
      try {
        const result = await callback(tx);
        committedUpserts = stagedUpserts;
        return result;
      } catch (error) {
        throw error;
      }
    });
    tx.goodsReceipt.findUnique.mockResolvedValue(null);
    tx.stockMovement.findMany.mockResolvedValue([]);
    tx.user.findFirst.mockResolvedValue({ id: 'user-1' });
    tx.purchaseOrder.findUnique.mockResolvedValue({
      id: 'po-1', orderNumber: 'PO-1', warehouseId: 'w1', status: 'CONFIRMED',
      items: [{ id: 'line-1', productId: 'p1', quantity: '10', receivedQuantity: '0', unitCost: '2' }],
    });
    tx.warehouseLocation.findFirst.mockResolvedValue({ id: 'loc-1', warehouseId: 'w1', isActive: true });
    tx.goodsReceipt.create.mockResolvedValue({ id: 'grn-1' });
    tx.inventory.upsert.mockImplementation(async () => { stagedUpserts++; return {}; });
    tx.stockMovement.create.mockRejectedValue(new Error('injected movement failure'));
    await expect(service.receivePurchase('po-1', {
      createdById: 'user-1', idempotencyKey: 'receipt-key-5',
      items: [{ purchaseOrderItemId: 'line-1', locationId: 'loc-1', quantity: 1 }],
    })).rejects.toThrow('injected movement failure');
    expect(committedUpserts).toBe(0);
    expect(tx.purchaseOrder.update).not.toHaveBeenCalled();
  });

  it('returns paginated GRN history filtered by its search term', async () => {
    prisma.goodsReceipt.findMany.mockResolvedValue([]);
    prisma.goodsReceipt.count.mockResolvedValue(0);
    await service.listReceipts({ search: 'GRN-1', page: 1, pageSize: 20 });
    expect(prisma.goodsReceipt.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: expect.arrayContaining([{ grnNumber: { contains: 'GRN-1', mode: 'insensitive' } }]) },
    }));
  });
});
