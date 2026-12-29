import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { decimal, effectiveMinimum, minimumTopUp, stockStatus, type StockStatus } from '../stock/stock-calculations.js';
import { SettingsService } from '../settings/settings.service.js';
import type {
  ReplenishmentFilterDto,
  ReplenishmentRecommendationDto,
  ReplenishmentSummaryDto,
  CreateReplenishmentOrderDto,
  ReplenishmentHistoryFilterDto,
  ReplenishmentHistoryItemDto,
  ReplenishmentActionStatus,
  ReplenishmentStatus,
} from './replenishment.dto.js';

function toDecimalString(value: Prisma.Decimal | null | undefined): string | null {
  return value === null || value === undefined ? null : value.toString();
}

function toNumberString(value: Prisma.Decimal | null | undefined): string | null {
  return value === null || value === undefined ? null : value.toString();
}

function toStockStatus(status: StockStatus): ReplenishmentStatus {
  return status as ReplenishmentStatus;
}

function toActionStatus(status: string): ReplenishmentActionStatus {
  switch (status) {
    case 'DRAFT':
      return 'PENDING' as ReplenishmentActionStatus;
    case 'SUBMITTED':
    case 'CONFIRMED':
      return 'APPROVED' as ReplenishmentActionStatus;
    case 'PARTIALLY_RECEIVED':
      return 'ORDERED' as ReplenishmentActionStatus;
    case 'RECEIVED':
      return 'RECEIVED' as ReplenishmentActionStatus;
    case 'CANCELLED':
      return 'CANCELLED' as ReplenishmentActionStatus;
    default:
      return 'PENDING' as ReplenishmentActionStatus;
  }
}

@Injectable()
export class ReplenishmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async getRecommendations(filter: ReplenishmentFilterDto): Promise<ReplenishmentRecommendationDto[]> {
    return (await this.getRecommendationsPage(filter)).data;
  }

  async getRecommendationsPage(filter: ReplenishmentFilterDto): Promise<{
    data: ReplenishmentRecommendationDto[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
  }> {
    const page = Math.max(1, filter.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));
    const recommendations = await this.buildRecommendations(filter);
    const total = recommendations.length;
    const start = (page - 1) * pageSize;
    return {
      data: recommendations.slice(start, start + pageSize),
      total,
      page,
      pageSize,
      pageCount: Math.ceil(total / pageSize),
    };
  }

  async getRecommendationsCount(filter: ReplenishmentFilterDto): Promise<number> {
    return (await this.buildRecommendations(filter)).length;
  }

  private async buildRecommendations(filter: ReplenishmentFilterDto): Promise<ReplenishmentRecommendationDto[]> {
    const term = filter.search?.trim();
    const { lowStockThreshold } = await this.settings.getSettings();

    const productWhere = {
      isActive: true,
      ...(term
        ? {
            OR: [
              { name: { contains: term, mode: 'insensitive' as const } },
              { sku: { contains: term, mode: 'insensitive' as const } },
              { barcode: { contains: term, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const inventoryWhere = {
      ...(filter.warehouseId ? { location: { warehouseId: filter.warehouseId } } : {}),
      ...(term
        ? {
            OR: [
              { product: { name: { contains: term, mode: 'insensitive' as const } } },
              { product: { sku: { contains: term, mode: 'insensitive' as const } } },
              { product: { barcode: { contains: term, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };

    const [products, rows, selectedWarehouse] = await Promise.all([
      this.prisma.product.findMany({
        where: productWhere,
        select: {
          id: true,
          name: true,
          sku: true,
          unit: true,
          costPrice: true,
          minimumStock: true,
          maximumStock: true,
        },
      }),
      this.prisma.inventory.findMany({
        where: inventoryWhere,
        include: {
          product: true,
          location: { include: { warehouse: true } },
        },
        orderBy: [{ product: { name: 'asc' } }, { location: { warehouse: { name: 'asc' } } }],
      }),
      filter.warehouseId
        ? this.prisma.warehouse.findUnique({
            where: { id: filter.warehouseId },
            select: { id: true, name: true, code: true },
          })
        : Promise.resolve(null),
    ]);
    if (filter.warehouseId && !selectedWarehouse) return [];

    const balances = new Map<
      string,
      {
        gross: Prisma.Decimal;
        reserved: Prisma.Decimal;
        warehouses: Map<
          string,
          { name: string; code: string; gross: Prisma.Decimal; reserved: Prisma.Decimal }
        >;
      }
    >();

    for (const row of rows) {
      const current = balances.get(row.productId) ?? {
        gross: new Prisma.Decimal(0),
        reserved: new Prisma.Decimal(0),
        warehouses: new Map(),
      };
      const gross = decimal(row.quantity);
      const reserved = decimal(row.reserved);
      current.gross = current.gross.plus(gross);
      current.reserved = current.reserved.plus(reserved);
      const warehouse = row.location.warehouse;
      const wh = current.warehouses.get(warehouse.id) ?? {
        name: warehouse.name,
        code: warehouse.code,
        gross: new Prisma.Decimal(0),
        reserved: new Prisma.Decimal(0),
      };
      wh.gross = wh.gross.plus(gross);
      wh.reserved = wh.reserved.plus(reserved);
      current.warehouses.set(warehouse.id, wh);
      balances.set(row.productId, current);
    }

    const productIds = products.map((p) => p.id);
    const recentPurchaseOrders = await this.prisma.purchaseOrder.findMany({
      where: {
        status: { in: ['RECEIVED', 'PARTIALLY_RECEIVED', 'CONFIRMED'] },
        items: { some: { productId: { in: productIds } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        items: { where: { productId: { in: productIds } }, select: { productId: true, unitCost: true } },
        supplier: { select: { id: true, name: true, code: true } },
      },
    });

    const preferredSupplierByProduct = new Map<string, { id: string; name: string; code: string }>();
    for (const po of recentPurchaseOrders) {
      for (const item of po.items) {
        if (!preferredSupplierByProduct.has(item.productId)) {
          preferredSupplierByProduct.set(item.productId, po.supplier);
        }
      }
    }

    let recommendations: ReplenishmentRecommendationDto[] = [];

    for (const product of products) {
      const minimum = effectiveMinimum(product.minimumStock, lowStockThreshold);

      if (filter.warehouseId) {
        const balance = balances.get(product.id);
        const whBalance = balance?.warehouses.get(filter.warehouseId);
        const gross = whBalance?.gross ?? new Prisma.Decimal(0);
        const reserved = whBalance?.reserved ?? new Prisma.Decimal(0);
        const available = gross.minus(reserved);
        const status = stockStatus(available, minimum);
        if (status === 'ABOVE_MINIMUM') continue;

        const topUp = minimumTopUp(available, minimum);
        const maximum = product.maximumStock === null ? null : decimal(product.maximumStock);
        const maximumGap = maximum === null ? new Prisma.Decimal(0) : maximum.minus(available);
        const recommended = maximum === null ? topUp : (maximumGap.gt(0) ? maximumGap : new Prisma.Decimal(0));

        const preferredSupplier = preferredSupplierByProduct.get(product.id);

        recommendations.push({
          product: {
            id: product.id,
            name: product.name,
            sku: product.sku,
            unit: product.unit,
            costPrice: toDecimalString(product.costPrice),
            minimumStock: toNumberString(product.minimumStock),
            maximumStock: toNumberString(product.maximumStock),
          },
          warehouse: selectedWarehouse,
          supplier: preferredSupplier ?? null,
          grossQuantity: gross.toString(),
          totalQuantity: gross.toString(),
          reservedQuantity: reserved.toString(),
          availableQuantity: available.toString(),
          minimumStock: minimum.toString(),
          maximumStock: toNumberString(product.maximumStock),
          targetStock: maximum === null ? null : maximum.toString(),
          minimumTopUp: topUp.toString(),
          recommendedQuantity: recommended.toString(),
          suggestedQuantity: recommended.toString(),
          status: toStockStatus(status),
        });
      } else {
        const balance = balances.get(product.id) ?? {
          gross: new Prisma.Decimal(0),
          reserved: new Prisma.Decimal(0),
          warehouses: new Map(),
        };
        const available = balance.gross.minus(balance.reserved);
        const status = stockStatus(available, minimum);
        if (status === 'ABOVE_MINIMUM') continue;

        const topUp = minimumTopUp(available, minimum);
        const maximum = product.maximumStock === null ? null : decimal(product.maximumStock);
        const maximumGap = maximum === null ? new Prisma.Decimal(0) : maximum.minus(available);
        const recommended = maximum === null ? topUp : (maximumGap.gt(0) ? maximumGap : new Prisma.Decimal(0));

        const preferredSupplier = preferredSupplierByProduct.get(product.id);

        recommendations.push({
          product: {
            id: product.id,
            name: product.name,
            sku: product.sku,
            unit: product.unit,
            costPrice: toDecimalString(product.costPrice),
            minimumStock: toNumberString(product.minimumStock),
            maximumStock: toNumberString(product.maximumStock),
          },
          warehouse: null,
          supplier: preferredSupplier ?? null,
          grossQuantity: balance.gross.toString(),
          totalQuantity: balance.gross.toString(),
          reservedQuantity: balance.reserved.toString(),
          availableQuantity: available.toString(),
          minimumStock: minimum.toString(),
          maximumStock: toNumberString(product.maximumStock),
          targetStock: maximum === null ? null : maximum.toString(),
          minimumTopUp: topUp.toString(),
          recommendedQuantity: recommended.toString(),
          suggestedQuantity: recommended.toString(),
          status: toStockStatus(status),
        });
      }
    }

    recommendations.sort((a, b) =>
      decimal(a.availableQuantity).minus(decimal(a.minimumStock)).cmp(decimal(b.availableQuantity).minus(decimal(b.minimumStock)))
    );

    if (filter.supplierId) {
      recommendations = recommendations.filter((recommendation) => recommendation.supplier?.id === filter.supplierId);
    }
    if (filter.status) {
      recommendations = recommendations.filter((r) => r.status === filter.status);
    }

    return recommendations;
  }

  async getSummary(): Promise<ReplenishmentSummaryDto> {
    const [products, inventory, { lowStockThreshold }] = await Promise.all([
      this.prisma.product.findMany({
        where: { isActive: true },
        select: { id: true, minimumStock: true, maximumStock: true, costPrice: true },
      }),
      this.prisma.inventory.findMany({
        where: { product: { isActive: true } },
        select: { productId: true, quantity: true, reserved: true },
      }),
      this.settings.getSettings(),
    ]);

    const balances = new Map<string, { gross: Prisma.Decimal; reserved: Prisma.Decimal }>();
    for (const row of inventory) {
      const current = balances.get(row.productId) ?? { gross: new Prisma.Decimal(0), reserved: new Prisma.Decimal(0) };
      current.gross = current.gross.plus(decimal(row.quantity));
      current.reserved = current.reserved.plus(decimal(row.reserved));
      balances.set(row.productId, current);
    }

    let lowStockProducts = 0;
    let outOfStockProducts = 0;
    let atMinimumProducts = 0;
    let aboveMinimumProducts = 0;
    let totalRecommendedQuantity = new Prisma.Decimal(0);
    let totalRecommendedValue = new Prisma.Decimal(0);
    let hasValue = false;

    for (const product of products) {
      const balance = balances.get(product.id) ?? { gross: new Prisma.Decimal(0), reserved: new Prisma.Decimal(0) };
      const available = balance.gross.minus(balance.reserved);
      const minimum = effectiveMinimum(product.minimumStock, lowStockThreshold);
      const status = stockStatus(available, minimum);

      if (status === 'OUT_OF_STOCK') outOfStockProducts++;
      else if (status === 'LOW_STOCK') lowStockProducts++;
      else if (status === 'AT_MINIMUM') atMinimumProducts++;
      else aboveMinimumProducts++;

      if (status === 'OUT_OF_STOCK' || status === 'LOW_STOCK') {
        const topUp = minimumTopUp(available, minimum);
        const maximum = product.maximumStock === null ? null : decimal(product.maximumStock);
        const maximumGap = maximum === null ? new Prisma.Decimal(0) : maximum.minus(available);
        const recommended = maximum === null ? topUp : (maximumGap.gt(0) ? maximumGap : new Prisma.Decimal(0));

        totalRecommendedQuantity = totalRecommendedQuantity.plus(recommended);

        if (product.costPrice !== null) {
          totalRecommendedValue = totalRecommendedValue.plus(recommended.times(decimal(product.costPrice)));
          hasValue = true;
        }
      }
    }

    return {
      totalProducts: products.length,
      lowStockProducts,
      outOfStockProducts,
      atMinimumProducts,
      aboveMinimumProducts,
      totalRecommendedValue: hasValue ? totalRecommendedValue.toString() : null,
      totalRecommendedQuantity: totalRecommendedQuantity.toString(),
    };
  }

  async createReplenishmentOrder(
    dto: CreateReplenishmentOrderDto,
    createdById: string
  ): Promise<{ orderNumber: string; id: string }> {
    const { supplierId, warehouseId, notes, skipDraft, items } = dto;

    const existingDraft = await this.prisma.purchaseOrder.findFirst({
      where: {
        supplierId,
        warehouseId,
        status: 'DRAFT',
        items: {
          some: { productId: { in: items.map((i) => i.productId) } },
        },
      },
    });

    if (existingDraft && !skipDraft) {
      throw new ConflictException('A draft purchase order already exists for these products. Review or submit it first.');
    }

    const status = skipDraft ? 'SUBMITTED' : 'DRAFT';
    const orderNumber = `PO-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    const order = await this.prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.create({
        data: {
          orderNumber,
          supplierId,
          warehouseId,
          createdById,
          status,
          notes: notes?.trim(),
          items: {
            create: items.map((item) => ({
              productId: item.productId,
              quantity: new Prisma.Decimal(item.quantity),
              unitCost: new Prisma.Decimal(item.unitCost),
            })),
          },
        },
        select: { id: true, orderNumber: true },
      });

      if (status === 'SUBMITTED') {
        await tx.purchaseOrder.update({ where: { id: order.id }, data: { status: 'CONFIRMED' } });
      }

      return order;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return { orderNumber: order.orderNumber, id: order.id };
  }

  async getHistory(filter: ReplenishmentHistoryFilterDto): Promise<{ data: ReplenishmentHistoryItemDto[]; total: number; page: number; pageSize: number; pageCount: number }> {
    const page = Math.max(1, filter.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));
    const term = filter.search?.trim();
    const status: Prisma.PurchaseOrderWhereInput['status'] | undefined = filter.status === 'PENDING'
      ? 'DRAFT'
      : filter.status === 'APPROVED'
        ? { in: ['SUBMITTED', 'CONFIRMED'] }
        : filter.status === 'ORDERED'
          ? 'PARTIALLY_RECEIVED'
          : filter.status;

    const where: Prisma.PurchaseOrderItemWhereInput = {
      purchaseOrder: {
        is: {
          ...(filter.warehouseId ? { warehouseId: filter.warehouseId } : {}),
          ...(filter.supplierId ? { supplierId: filter.supplierId } : {}),
          ...(status ? { status } : {}),
          ...(term
            ? {
                OR: [
                  { orderNumber: { contains: term, mode: 'insensitive' as const } },
                  { supplier: { name: { contains: term, mode: 'insensitive' as const } } },
                  { items: { some: { product: { name: { contains: term, mode: 'insensitive' as const } } } } },
                ],
              }
            : {}),
        },
      },
    };

    const [items, total] = await Promise.all([
      this.prisma.purchaseOrderItem.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: [{ purchaseOrder: { createdAt: 'desc' } }, { id: 'asc' }],
        include: {
          product: { select: { id: true, name: true, sku: true, unit: true } },
          purchaseOrder: {
            include: {
              supplier: { select: { id: true, name: true, code: true } },
              warehouse: { select: { id: true, name: true, code: true } },
            },
          },
        },
      }),
      this.prisma.purchaseOrderItem.count({ where }),
    ]);

    const data = items.map((item): ReplenishmentHistoryItemDto => {
      const order = item.purchaseOrder;
      return {
        id: `${order.id}:${item.id}`,
        product: { id: item.product.id, name: item.product.name, sku: item.product.sku, unit: item.product.unit },
        warehouse: { id: order.warehouse.id, name: order.warehouse.name, code: order.warehouse.code },
        supplier: { id: order.supplier.id, name: order.supplier.name, code: order.supplier.code },
        quantity: item.quantity.toString(),
        unitCost: item.unitCost.toString(),
        totalCost: new Prisma.Decimal(item.quantity).times(item.unitCost).toString(),
        status: toActionStatus(order.status),
        purchaseOrderId: order.id,
        purchaseOrderNumber: order.orderNumber,
        createdAt: order.createdAt.toISOString(),
        orderedAt: order.status !== 'DRAFT' ? order.createdAt.toISOString() : null,
        receivedAt: order.status === 'RECEIVED' ? order.updatedAt.toISOString() : null,
      };
    });

    return { data, total, page, pageSize, pageCount: Math.ceil(total / pageSize) };
  }
}