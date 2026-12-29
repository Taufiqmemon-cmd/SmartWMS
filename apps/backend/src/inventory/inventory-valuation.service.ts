import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService, type SystemSettings } from '../settings/settings.service.js';

type ProductCost = { id: string; costPrice: Prisma.Decimal | null };
type InventoryBalance = { productId: string; quantity: Prisma.Decimal };
type ReceiptCost = {
  productId: string;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  goodsReceipt: { receivedAt: Date };
};

export function calculateInventoryValue(
  products: ProductCost[],
  balances: InventoryBalance[],
  receipts: ReceiptCost[],
  method: SystemSettings['valuationMethod'],
): {
  inventoryValue: string | null;
  knownCostSubtotal: string | null;
  valuedUnits: string;
  unvaluedUnits: string;
  unvaluedProducts: number;
} {
  const productBalances = new Map<string, Prisma.Decimal>();
  for (const balance of balances) {
    productBalances.set(
      balance.productId,
      (productBalances.get(balance.productId) ?? new Prisma.Decimal(0)).plus(balance.quantity),
    );
  }

  const receiptsByProduct = new Map<string, ReceiptCost[]>();
  for (const receipt of receipts) {
    const layers = receiptsByProduct.get(receipt.productId) ?? [];
    layers.push(receipt);
    receiptsByProduct.set(receipt.productId, layers);
  }

  let value = new Prisma.Decimal(0);
  let valuedUnits = new Prisma.Decimal(0);
  let totalUnits = new Prisma.Decimal(0);
  let unvaluedProducts = 0;
  const knownProducts = new Set(products.map((product) => product.id));
  for (const quantity of productBalances.values()) {
    totalUnits = totalUnits.plus(quantity.abs());
  }

  for (const product of products) {
    const quantity = productBalances.get(product.id) ?? new Prisma.Decimal(0);
    if (quantity.isZero()) continue;
    let productValuedUnits = new Prisma.Decimal(0);
    const layers = [...(receiptsByProduct.get(product.id) ?? [])]
      .sort((a, b) => a.goodsReceipt.receivedAt.getTime() - b.goodsReceipt.receivedAt.getTime());
    let productValue = new Prisma.Decimal(0);

    if (method === 'WEIGHTED_AVERAGE') {
      const receivedQuantity = layers.reduce((sum, layer) => sum.plus(layer.quantity), new Prisma.Decimal(0));
      const receivedValue = layers.reduce(
        (sum, layer) => sum.plus(layer.quantity.times(layer.unitCost)),
        new Prisma.Decimal(0),
      );
      if (receivedQuantity.gt(0)) {
        productValue = quantity.times(receivedValue).div(receivedQuantity);
        productValuedUnits = quantity.abs();
      } else if (product.costPrice !== null) {
        productValue = quantity.times(product.costPrice);
        productValuedUnits = quantity.abs();
      }
      valuedUnits = valuedUnits.plus(productValuedUnits);
      if (productValuedUnits.lt(quantity.abs())) unvaluedProducts++;
      value = value.plus(productValue);
      continue;
    }

    let remaining = quantity.abs();
    const orderedLayers = method === 'FIFO' ? [...layers].reverse() : layers;
    for (const layer of orderedLayers) {
      if (remaining.isZero()) break;
      const layerQuantity = new Prisma.Decimal(layer.quantity);
      if (layerQuantity.lte(0)) continue;
      const applied = layerQuantity.gte(remaining) ? remaining : layerQuantity;
      productValue = productValue.plus(applied.times(layer.unitCost));
      productValuedUnits = productValuedUnits.plus(applied);
      remaining = remaining.minus(applied);
    }
    if (remaining.gt(0) && product.costPrice !== null) {
      productValue = productValue.plus(remaining.times(product.costPrice));
      productValuedUnits = productValuedUnits.plus(remaining);
    }
    valuedUnits = valuedUnits.plus(productValuedUnits);
    if (productValuedUnits.lt(quantity.abs())) unvaluedProducts++;
    value = value.plus(quantity.lt(0) ? productValue.negated() : productValue);
  }

  for (const [productId, quantity] of productBalances) {
    if (!knownProducts.has(productId) && !quantity.isZero()) unvaluedProducts++;
  }

  const unvaluedUnits = totalUnits.minus(valuedUnits);
  return {
    inventoryValue: unvaluedUnits.isZero() ? value.toString() : null,
    knownCostSubtotal: valuedUnits.isZero() ? null : value.toString(),
    valuedUnits: valuedUnits.toString(),
    unvaluedUnits: unvaluedUnits.toString(),
    unvaluedProducts,
  };
}

@Injectable()
export class InventoryValuationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async calculate(
    products: ProductCost[],
    balances: InventoryBalance[],
  ): Promise<{
    inventoryValue: string | null;
    knownCostSubtotal: string | null;
    valuedUnits: string;
    unvaluedUnits: string;
    unvaluedProducts: number;
  }> {
    const [settings, receipts] = await Promise.all([
      this.settings.getSettings(),
      this.prisma.goodsReceiptItem.findMany({
        where: { product: { isActive: true } },
        orderBy: [{ goodsReceipt: { receivedAt: 'asc' } }, { id: 'asc' }],
        select: {
          productId: true,
          quantity: true,
          unitCost: true,
          goodsReceipt: { select: { receivedAt: true } },
        },
      }),
    ]);
    return calculateInventoryValue(products, balances, receipts, settings.valuationMethod);
  }
}
