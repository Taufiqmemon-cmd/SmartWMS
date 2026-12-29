import { Prisma } from '../generated/prisma/client.js';

export type StockStatus = 'OUT_OF_STOCK' | 'LOW_STOCK' | 'AT_MINIMUM' | 'ABOVE_MINIMUM';

export function decimal(value: unknown): Prisma.Decimal {
  return value === null || value === undefined ? new Prisma.Decimal(0) : new Prisma.Decimal(value as number | string);
}

export function availableStock(quantity: unknown, reserved: unknown): Prisma.Decimal {
  return decimal(quantity).minus(decimal(reserved));
}

export function effectiveMinimum(
  productMinimum: unknown,
  globalMinimum: unknown,
): Prisma.Decimal {
  if (productMinimum !== null && productMinimum !== undefined) {
    return decimal(productMinimum);
  }
  return decimal(globalMinimum);
}

export function stockStatus(available: unknown, minimum: unknown): StockStatus {
  const availableDecimal = decimal(available);
  const minimumDecimal = minimum === null || minimum === undefined ? null : decimal(minimum);
  if (availableDecimal.lte(0)) return 'OUT_OF_STOCK';
  if (minimumDecimal && availableDecimal.lt(minimumDecimal)) return 'LOW_STOCK';
  if (minimumDecimal && availableDecimal.eq(minimumDecimal)) return 'AT_MINIMUM';
  return 'ABOVE_MINIMUM';
}

export function minimumTopUp(available: unknown, minimum: unknown): Prisma.Decimal {
  if (minimum === null || minimum === undefined) return new Prisma.Decimal(0);
  const topUp = decimal(minimum).minus(decimal(available));
  return topUp.gt(0) ? topUp : new Prisma.Decimal(0);
}

