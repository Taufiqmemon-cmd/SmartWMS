import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { decimal, stockStatus } from '../stock/stock-calculations.js';
import { reportDateFilter } from '../common/date-time.js';
import { SettingsService } from '../settings/settings.service.js';
import { InventoryValuationService } from '../inventory/inventory-valuation.service.js';

export interface ReportPagination {
  page: number;
  pageSize: number;
}

function dateKey(date: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function shiftDateKey(value: string, days: number): string {
  const date = new Date(`${value}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly valuation: InventoryValuationService,
  ) {}
  async dashboard() {
    const [products, warehouses, pendingPurchaseOrders, pendingSalesOrders, inventory, recentMovements, settings] = await Promise.all([
      this.prisma.product.findMany({ where: { isActive: true }, select: { id: true, sku: true, name: true, unit: true, minimumStock: true } }),
      this.prisma.warehouse.count(),
      this.prisma.purchaseOrder.count({ where: { status: { in: ['SUBMITTED', 'CONFIRMED', 'PARTIALLY_RECEIVED'] } } }),
      this.prisma.salesOrder.count({ where: { status: { in: ['DRAFT', 'CONFIRMED', 'PARTIALLY_SHIPPED'] } } }),
      this.prisma.inventory.findMany({ where: { product: { isActive: true } }, select: { productId: true, quantity: true, reserved: true, product: { select: { id: true, sku: true, name: true, unit: true, minimumStock: true } } } }),
      this.prisma.stockMovement.findMany({ take: 8, orderBy: { createdAt: 'desc' }, include: { product: { select: { sku: true, name: true, unit: true } }, warehouse: { select: { code: true, name: true } } } }),
      this.settings.getSettings(),
    ]);

    const productBalances = new Map<string, { product: typeof products[number]; quantity: ReturnType<typeof decimal>; reserved: ReturnType<typeof decimal> }>();
    let totalUnits = decimal(0);
    let reservedUnits = decimal(0);
    for (const row of inventory) {
      const quantity = decimal(row.quantity);
      const reserved = decimal(row.reserved);
      totalUnits = totalUnits.plus(quantity);
      reservedUnits = reservedUnits.plus(reserved);
      const balance = productBalances.get(row.productId) ?? { product: row.product, quantity: decimal(0), reserved: decimal(0) };
      balance.quantity = balance.quantity.plus(quantity);
      balance.reserved = balance.reserved.plus(reserved);
      productBalances.set(row.productId, balance);
    }

    let healthy = 0;
    let lowStock = 0;
    let outOfStock = 0;
    const lowStockProducts: Array<{ id: string; name: string; sku: string; unit: string; available: number; minimum: number }> = [];
    for (const product of products) {
      const balance = productBalances.get(product.id) ?? { product, quantity: decimal(0), reserved: decimal(0) };
      const available = balance.quantity.minus(balance.reserved);
      const threshold = product.minimumStock === null
        ? settings.lowStockThreshold
        : product.minimumStock;
      const status = stockStatus(available, threshold);
      if (status === 'OUT_OF_STOCK') outOfStock++;
      else if (status === 'LOW_STOCK') {
        lowStock++;
        lowStockProducts.push({ id: product.id, name: product.name, sku: product.sku, unit: product.unit, available: available.toNumber(), minimum: Number(threshold) });
      } else healthy++;
    }
    lowStockProducts.sort((a, b) => (a.available - a.minimum) - (b.available - b.minimum));

    const todayKey = dateKey(new Date(), settings.timezone);
    const trendDates = Array.from({ length: 7 }, (_, index) => shiftDateKey(todayKey, index - 6));
    const startDateFilter = reportDateFilter(trendDates[0], undefined, settings.timezone);
    if (!startDateFilter?.gte) throw new Error('Unable to calculate the dashboard trend date range');
    const movementRows = await this.prisma.stockMovement.findMany({
      where: { createdAt: { gte: startDateFilter.gte } },
      select: { type: true, quantity: true, fromLocationId: true, toLocationId: true, createdAt: true },
    });
    const trend = trendDates.map((key) => {
      const date = new Date(`${key}T12:00:00.000Z`);
      return { date: key, label: new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(date), inbound: 0, outbound: 0 };
    });
    const trendByDate = new Map(trend.map((row) => [row.date, row]));
    for (const movement of movementRows) {
      const bucket = trendByDate.get(dateKey(movement.createdAt, settings.timezone));
      if (!bucket) continue;
      const quantity = Number(movement.quantity);
      if (movement.type === 'INBOUND' || movement.type === 'RETURN' || (movement.type === 'ADJUSTMENT' && movement.toLocationId)) bucket.inbound += quantity;
      if (movement.type === 'OUTBOUND' || (movement.type === 'ADJUSTMENT' && movement.fromLocationId)) bucket.outbound += quantity;
    }

    return {
      generatedAt: new Date().toISOString(),
      totalProducts: products.length,
      warehouses,
      totalUnits: totalUnits.toString(),
      availableUnits: totalUnits.minus(reservedUnits).toString(),
      reservedUnits: reservedUnits.toString(),
      pendingOrders: pendingPurchaseOrders + pendingSalesOrders,
      inventoryHealth: { healthy, lowStock, outOfStock, total: products.length },
      lowStockProducts: settings.lowStockAlerts ? lowStockProducts.slice(0, 6) : [],
      movementTrend: trend,
      recentMovements,
    };
  }

  async summary() {
    const [warehouses, productCount, activeProducts, inventory, purchaseOrders, salesOrders, shipments, movements] = await Promise.all([
      this.prisma.warehouse.count(), this.prisma.product.count({ where: { isActive: true } }),
      this.prisma.product.findMany({ where: { isActive: true }, select: { id: true, minimumStock: true, costPrice: true } }),
      this.prisma.inventory.findMany({ where: { product: { isActive: true } }, include: { product: { select: { id: true, sku: true, minimumStock: true, costPrice: true } }, location: { select: { warehouseId: true } } } }),
      this.prisma.purchaseOrder.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.salesOrder.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.shipment.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.stockMovement.count(),
    ]);
    const byProduct = new Map<string, { quantity: ReturnType<typeof decimal>; reserved: ReturnType<typeof decimal>; minimum: ReturnType<typeof decimal>|null }>();
    let totalUnits = decimal(0); let reservedUnits = decimal(0);
    for (const row of inventory) {
      const quantity = decimal(row.quantity); const reserved = decimal(row.reserved);
      totalUnits = totalUnits.plus(quantity); reservedUnits = reservedUnits.plus(reserved);
      const current = byProduct.get(row.productId) ?? { quantity: decimal(0), reserved: decimal(0), minimum: row.product.minimumStock === null ? null : decimal(row.product.minimumStock) };
      current.quantity = current.quantity.plus(quantity); current.reserved = current.reserved.plus(reserved); byProduct.set(row.productId, current);
    }
    let lowStock = 0, outOfStock = 0, atMinimum = 0, aboveMinimum = 0;
    for (const product of activeProducts) {
      const item = byProduct.get(product.id) ?? { quantity: decimal(0), reserved: decimal(0), minimum: product.minimumStock === null ? null : decimal(product.minimumStock) };
      const status = stockStatus(item.quantity.minus(item.reserved),item.minimum);
      if(status==='OUT_OF_STOCK')outOfStock++; else if(status==='LOW_STOCK')lowStock++; else if(status==='AT_MINIMUM')atMinimum++; else aboveMinimum++;
    }
    const valuation = await this.valuation.calculate(
      activeProducts.map((product) => ({ id: product.id, costPrice: product.costPrice })),
      inventory.map((row) => ({ productId: row.productId, quantity: decimal(row.quantity) })),
    );
    const statusCount = (groups: Array<{ status: string; _count: { _all: number } }>) => Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
    return { warehouses, products: productCount, totalUnits: totalUnits.toString(), reservedUnits: reservedUnits.toString(), availableUnits: totalUnits.minus(reservedUnits).toString(), lowStockItems: lowStock, outOfStockItems: outOfStock, atMinimumItems: atMinimum, aboveMinimumItems: aboveMinimum, inventoryValue: valuation.inventoryValue, inventoryValueCoverage: valuation.valuedUnits, purchaseOrders: statusCount(purchaseOrders), salesOrders: statusCount(salesOrders), shipments: statusCount(shipments), stockMovements: movements };
  }
  inventory(filters: { warehouseId?: string; locationId?: string; productId?: string; search?: string }) {
    const term = filters.search?.trim();
    return this.prisma.inventory.findMany({ where: {
      ...(filters.locationId ? { locationId: filters.locationId } : {}),
      ...(filters.productId ? { productId: filters.productId } : {}),
      ...(filters.warehouseId ? { location: { warehouseId: filters.warehouseId } } : {}),
      ...(term ? { OR: [{ product: { name: { contains: term, mode: 'insensitive' } } }, { product: { sku: { contains: term, mode: 'insensitive' } } }, { location: { code: { contains: term, mode: 'insensitive' } } }] } : {}),
    }, take: 5000, orderBy: [{ product: { name: 'asc' } }, { location: { code: 'asc' } }], include: { product: true, location: { include: { warehouse: true } } } });
  }
  async movements(filters: { warehouseId?: string; type?: string; from?: string; to?: string }) {
    const { timezone } = await this.settings.getSettings();
    const createdAt = reportDateFilter(filters.from, filters.to, timezone);
    return this.prisma.stockMovement.findMany({ where: {
      ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
      ...(filters.type ? { type: filters.type as never } : {}),
      ...(createdAt ? { createdAt } : {}),
    }, take: 5000, orderBy: { createdAt: 'desc' }, include: { product: true, warehouse: true, fromLocation: true, toLocation: true } });
  }
  async orders(from?: string, to?: string) {
    const { timezone } = await this.settings.getSettings();
    const createdAt = reportDateFilter(from, to, timezone);
    const where = createdAt ? { createdAt } : undefined;
    const [purchaseOrders, salesOrders] = await Promise.all([
      this.prisma.purchaseOrder.findMany({ where, take: 2000, orderBy: { createdAt: 'desc' }, include: { supplier: true, warehouse: true, items: { include: { product: true } } } }),
      this.prisma.salesOrder.findMany({ where, take: 2000, orderBy: { createdAt: 'desc' }, include: { customer: true, warehouse: true, items: { include: { product: true } } } }),
    ]);
    return { purchaseOrders, salesOrders };
  }
  async inventoryPage(
    filters: { warehouseId?: string; locationId?: string; productId?: string; search?: string },
    pagination: ReportPagination,
  ) {
    const term = filters.search?.trim();
    const where: Prisma.InventoryWhereInput = {
      ...(filters.locationId ? { locationId: filters.locationId } : {}),
      ...(filters.productId ? { productId: filters.productId } : {}),
      ...(filters.warehouseId ? { location: { warehouseId: filters.warehouseId } } : {}),
      ...(term ? { OR: [{ product: { name: { contains: term, mode: 'insensitive' } } }, { product: { sku: { contains: term, mode: 'insensitive' } } }, { location: { code: { contains: term, mode: 'insensitive' } } }] } : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.inventory.findMany({
        where,
        skip: (pagination.page - 1) * pagination.pageSize,
        take: pagination.pageSize,
        orderBy: [{ product: { name: 'asc' } }, { location: { code: 'asc' } }],
        include: { product: true, location: { include: { warehouse: true } } },
      }),
      this.prisma.inventory.count({ where }),
    ]);
    return { data, total, page: pagination.page, pageSize: pagination.pageSize };
  }
  async movementsPage(
    filters: { warehouseId?: string; type?: string; from?: string; to?: string },
    pagination: ReportPagination,
  ) {
    const { timezone } = await this.settings.getSettings();
    const createdAt = reportDateFilter(filters.from, filters.to, timezone);
    const where = {
      ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
      ...(filters.type ? { type: filters.type as never } : {}),
      ...(createdAt ? { createdAt } : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where,
        skip: (pagination.page - 1) * pagination.pageSize,
        take: pagination.pageSize,
        orderBy: { createdAt: 'desc' },
        include: { product: true, warehouse: true, fromLocation: true, toLocation: true },
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return { data, total, page: pagination.page, pageSize: pagination.pageSize };
  }
  async ordersPage(from: string | undefined, to: string | undefined, pagination: ReportPagination) {
    const { timezone } = await this.settings.getSettings();
    const createdAt = reportDateFilter(from, to, timezone);
    const where = createdAt ? { createdAt } : undefined;
    const skip = (pagination.page - 1) * pagination.pageSize;
    const [purchaseOrders, salesOrders, purchaseTotal, salesTotal] = await Promise.all([
      this.prisma.purchaseOrder.findMany({ where, skip, take: pagination.pageSize, orderBy: { createdAt: 'desc' }, include: { supplier: true, warehouse: true, items: { include: { product: true } } } }),
      this.prisma.salesOrder.findMany({ where, skip, take: pagination.pageSize, orderBy: { createdAt: 'desc' }, include: { customer: true, warehouse: true, items: { include: { product: true } } } }),
      this.prisma.purchaseOrder.count({ where }),
      this.prisma.salesOrder.count({ where }),
    ]);
    const pageCount = Math.max(
      Math.ceil(purchaseTotal / pagination.pageSize),
      Math.ceil(salesTotal / pagination.pageSize),
      1,
    );
    return {
      purchaseOrders,
      salesOrders,
      purchaseOrderTotal: purchaseTotal,
      salesOrderTotal: salesTotal,
      total: purchaseTotal + salesTotal,
      page: pagination.page,
      pageSize: pagination.pageSize,
      pageCount,
    };
  }
  async shipmentsPage(from: string | undefined, to: string | undefined, pagination: ReportPagination) {
    const { timezone } = await this.settings.getSettings();
    const createdAt = reportDateFilter(from, to, timezone);
    const where = createdAt ? { createdAt } : undefined;
    const [data, total] = await Promise.all([
      this.prisma.shipment.findMany({
        where,
        skip: (pagination.page - 1) * pagination.pageSize,
        take: pagination.pageSize,
        orderBy: { createdAt: 'desc' },
        include: { salesOrder: { include: { customer: true } }, items: { include: { salesOrderItem: { include: { product: true } }, location: true } } },
      }),
      this.prisma.shipment.count({ where }),
    ]);
    return { data, total, page: pagination.page, pageSize: pagination.pageSize };
  }
  async shipments(from?: string, to?: string) {
    const { timezone } = await this.settings.getSettings();
    const createdAt = reportDateFilter(from, to, timezone);
    const where = createdAt ? { createdAt } : undefined;
    return this.prisma.shipment.findMany({ where, take: 5000, orderBy: { createdAt: 'desc' }, include: { salesOrder: { include: { customer: true } }, items: { include: { salesOrderItem: { include: { product: true } }, location: true } } } });
  }
}
