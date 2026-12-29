import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { calculateInventoryValue } from './inventory-valuation.service.js';

const products = [{ id: 'product-1', costPrice: new Prisma.Decimal(7) }];
const balances = [{ productId: 'product-1', quantity: new Prisma.Decimal(3) }];
const receipts = [
  {
    productId: 'product-1',
    quantity: new Prisma.Decimal(2),
    unitCost: new Prisma.Decimal(10),
    goodsReceipt: { receivedAt: new Date('2025-01-01T00:00:00Z') },
  },
  {
    productId: 'product-1',
    quantity: new Prisma.Decimal(4),
    unitCost: new Prisma.Decimal(20),
    goodsReceipt: { receivedAt: new Date('2025-02-01T00:00:00Z') },
  },
];

describe('inventory valuation', () => {
  it('uses the newest remaining receipt layers for FIFO', () => {
    expect(calculateInventoryValue(products, balances, receipts, 'FIFO')).toEqual({
      inventoryValue: '60',
      knownCostSubtotal: '60',
      valuedUnits: '3',
      unvaluedUnits: '0',
      unvaluedProducts: 0,
    });
  });

  it('uses the oldest remaining receipt layers for LIFO', () => {
    expect(calculateInventoryValue(products, balances, receipts, 'LIFO')).toEqual({
      inventoryValue: '40',
      knownCostSubtotal: '40',
      valuedUnits: '3',
      unvaluedUnits: '0',
      unvaluedProducts: 0,
    });
  });

  it('uses receipt-weighted average cost when selected', () => {
    expect(calculateInventoryValue(products, balances, receipts, 'WEIGHTED_AVERAGE')).toEqual({
      inventoryValue: '50',
      knownCostSubtotal: '50',
      valuedUnits: '3',
      unvaluedUnits: '0',
      unvaluedProducts: 0,
    });
  });

  it('uses product cost when receipt-cost history is unavailable', () => {
    expect(calculateInventoryValue(products, balances, [], 'FIFO')).toEqual({
      inventoryValue: '21',
      knownCostSubtotal: '21',
      valuedUnits: '3',
      unvaluedUnits: '0',
      unvaluedProducts: 0,
    });
  });

  it('distinguishes zero stock from stock with no available cost source', () => {
    expect(calculateInventoryValue(products, [], [], 'FIFO')).toEqual({
      inventoryValue: '0',
      knownCostSubtotal: null,
      valuedUnits: '0',
      unvaluedUnits: '0',
      unvaluedProducts: 0,
    });

    expect(calculateInventoryValue(
      [{ id: 'product-1', costPrice: null }],
      balances,
      [],
      'FIFO',
    )).toEqual({
      inventoryValue: null,
      knownCostSubtotal: null,
      valuedUnits: '0',
      unvaluedUnits: '3',
      unvaluedProducts: 1,
    });
  });

  it('treats a recorded zero unit cost as a valid zero value', () => {
    expect(calculateInventoryValue(
      [{ id: 'zero-cost', costPrice: new Prisma.Decimal(0) }],
      [{ productId: 'zero-cost', quantity: new Prisma.Decimal(1) }],
      [],
      'FIFO',
    )).toEqual({
      inventoryValue: '0',
      knownCostSubtotal: '0',
      valuedUnits: '1',
      unvaluedUnits: '0',
      unvaluedProducts: 0,
    });
  });

  it('does not present a partial known-cost subtotal as the total inventory value', () => {
    expect(calculateInventoryValue(
      [
        { id: 'priced', costPrice: new Prisma.Decimal(10) },
        { id: 'unpriced', costPrice: null },
      ],
      [
        { productId: 'priced', quantity: new Prisma.Decimal(2) },
        { productId: 'unpriced', quantity: new Prisma.Decimal(3) },
      ],
      [],
      'FIFO',
    )).toEqual({
      inventoryValue: null,
      knownCostSubtotal: '20',
      valuedUnits: '2',
      unvaluedUnits: '3',
      unvaluedProducts: 1,
    });
  });
});
