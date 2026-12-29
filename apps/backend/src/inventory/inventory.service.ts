import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  decimal,
  effectiveMinimum,
  minimumTopUp,
  stockStatus,
} from '../stock/stock-calculations.js';
import { SettingsService } from '../settings/settings.service.js';
import { InventoryValuationService } from './inventory-valuation.service.js';

type SortBy =
  | 'productName'
  | 'sku'
  | 'warehouse'
  | 'location'
  | 'quantity'
  | 'reserved'
  | 'available'
  | 'minimumStock'
  | 'updatedAt';

type Filter = {
  search?: string;
  warehouseId?: string;
  locationId?: string;
  productId?: string;
  status?: string;
  page: number;
  pageSize: number;
  sortBy?: SortBy;
  sortDirection?: 'asc' | 'desc';
};

type AdjustInput = {
  productId: string;
  locationId: string;
  createdById: string;
  operationKey: string;
  direction: 'increase' | 'decrease';
  quantity: number | string;
  reason: string;
};

type TransferInput = {
  productId: string;
  fromLocationId: string;
  toLocationId: string;
  createdById: string;
  operationKey: string;
  quantity: number | string;
  note?: string;
};

type InventoryRow = {
  id: string;
  productId: string;
  locationId: string;
  quantity: Prisma.Decimal;
  reserved: Prisma.Decimal;
  updatedAt: Date;
  product: {
    id: string;
    sku: string;
    name: string;
    unit: string;
    minimumStock: Prisma.Decimal | null;
    costPrice: Prisma.Decimal | null;
  };
  location: {
    id: string;
    code: string;
    warehouseId: string;
    warehouse: { id: string; name: string; code: string };
  };
};

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly valuation: InventoryValuationService,
  ) {}

  async findAll(search?: string, warehouseId?: string) {
    return this.list({
      search,
      warehouseId,
      page: 1,
      pageSize: 100,
    });
  }

  async list(filter: Filter) {
    const page = Math.max(1, filter.page);
    const pageSize = Math.min(200, Math.max(1, filter.pageSize));
    const term = filter.search?.trim();
    const sortDirection = filter.sortDirection ?? 'asc';
    const sortBy = filter.sortBy ?? 'productName';
    const { lowStockThreshold } = await this.settings.getSettings();

    const where = {
      ...(filter.locationId ? { locationId: filter.locationId } : {}),
      ...(filter.productId ? { productId: filter.productId } : {}),
      ...(filter.warehouseId ? { location: { warehouseId: filter.warehouseId } } : {}),
      ...(term
        ? {
            OR: [
              { product: { sku: { contains: term, mode: 'insensitive' as const } } },
              { product: { name: { contains: term, mode: 'insensitive' as const } } },
              { product: { barcode: { contains: term, mode: 'insensitive' as const } } },
              { location: { code: { contains: term, mode: 'insensitive' as const } } },
              { location: { warehouse: { name: { contains: term, mode: 'insensitive' as const } } } },
            ],
          }
        : {}),
    };

    const statusFilter = filter.status === 'low' || filter.status === 'out';
    const inMemorySort = sortBy === 'available';
    const requiresInMemory = statusFilter || inMemorySort;

    if (requiresInMemory) {
      const [rows, total] = await Promise.all([
        this.prisma.inventory.findMany({
          where,
          orderBy: [{ product: { name: 'asc' } }, { location: { code: 'asc' } }],
          include: { product: true, location: { include: { warehouse: true } } },
        }) as Promise<InventoryRow[]>,
        this.prisma.inventory.count({ where }),
      ]);

      let filtered = rows.map((row) => {
        const available = decimal(row.quantity).minus(decimal(row.reserved));
        const minimum = effectiveMinimum(row.product.minimumStock, lowStockThreshold);
        return {
          row,
          available,
          minimum,
          status: stockStatus(available, minimum),
        };
      });

      if (filter.status === 'out') {
        filtered = filtered.filter((item) => item.status === 'OUT_OF_STOCK');
      } else if (filter.status === 'low') {
        filtered = filtered.filter((item) => item.status === 'LOW_STOCK');
      }

      filtered.sort((left, right) => {
        const direction = sortDirection === 'desc' ? -1 : 1;
        if (sortBy === 'available') {
          return left.available.cmp(right.available) * direction;
        }
        return compareInventoryRows(left.row, right.row, sortBy) * direction;
      });

      const start = (page - 1) * pageSize;
      const filteredTotal = filtered.length;
      return {
        data: filtered
          .slice(start, start + pageSize)
          .map((item) => decorateInventoryRow(item.row, item.available, item.minimum)),
        total: statusFilter ? filteredTotal : total,
        page,
        pageSize,
        pageCount: Math.ceil((statusFilter ? filteredTotal : total) / pageSize),
      };
    }

    const orderBy = inventoryOrderBy(sortBy, sortDirection);
    const [data, total] = await Promise.all([
      this.prisma.inventory.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { product: true, location: { include: { warehouse: true } } },
      }),
      this.prisma.inventory.count({ where }),
    ]);

    const decorated = data.map((row) =>
      decorateInventoryRow(
        row as InventoryRow,
        decimal(row.quantity).minus(decimal(row.reserved)),
        effectiveMinimum(row.product.minimumStock, lowStockThreshold),
      ),
    );
    return {
      data: decorated,
      total,
      page,
      pageSize,
      pageCount: Math.ceil(total / pageSize),
    };
  }

  async replenishment(filter: { warehouseId?: string; search?: string }) {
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

    const [products, rows] = await Promise.all([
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
        include: { product: true, location: { include: { warehouse: true } } },
        orderBy: [{ product: { name: 'asc' } }, { location: { warehouse: { name: 'asc' } } }],
      }),
    ]);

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

    const recommendations = [];
    for (const product of products) {
      const minimum = effectiveMinimum(product.minimumStock, lowStockThreshold);
      if (filter.warehouseId) {
        for (const [warehouseId, balance] of balances.get(product.id)?.warehouses ?? []) {
          const available = balance.gross.minus(balance.reserved);
          const status = stockStatus(available, minimum);
          if (status === 'ABOVE_MINIMUM' || status === 'AT_MINIMUM') continue;
          const topUp = minimumTopUp(available, minimum);
          const maximum = product.maximumStock === null ? null : decimal(product.maximumStock);
          const maximumGap = maximum === null ? new Prisma.Decimal(0) : maximum.minus(available);
          const recommended = maximum === null ? topUp : maximumGap.gt(0) ? maximumGap : new Prisma.Decimal(0);
          recommendations.push({
            product: {
              id: product.id,
              name: product.name,
              sku: product.sku,
              unit: product.unit,
              costPrice: product.costPrice,
              minimumStock: product.minimumStock,
              maximumStock: product.maximumStock,
            },
            warehouse: { id: warehouseId, name: balance.name, code: balance.code },
            grossQuantity: balance.gross.toString(),
            totalQuantity: balance.gross.toString(),
            reservedQuantity: balance.reserved.toString(),
            availableQuantity: available.toString(),
            minimumStock: minimum.toString(),
            maximumStock: product.maximumStock,
            targetStock: maximum === null ? null : maximum.toString(),
            minimumTopUp: topUp.toString(),
            recommendedQuantity: recommended.toString(),
            suggestedQuantity: recommended.toString(),
            status,
          });
        }
      } else {
        const balance = balances.get(product.id) ?? {
          gross: new Prisma.Decimal(0),
          reserved: new Prisma.Decimal(0),
          warehouses: new Map(),
        };
        const available = balance.gross.minus(balance.reserved);
        const status = stockStatus(available, minimum);
        if (status === 'ABOVE_MINIMUM' || status === 'AT_MINIMUM') continue;
        const topUp = minimumTopUp(available, minimum);
        const maximum = product.maximumStock === null ? null : decimal(product.maximumStock);
        const maximumGap = maximum === null ? new Prisma.Decimal(0) : maximum.minus(available);
        const recommended = maximum === null ? topUp : maximumGap.gt(0) ? maximumGap : new Prisma.Decimal(0);
        recommendations.push({
          product: {
            id: product.id,
            name: product.name,
            sku: product.sku,
            unit: product.unit,
            costPrice: product.costPrice,
            minimumStock: product.minimumStock,
            maximumStock: product.maximumStock,
          },
          warehouse: null,
          grossQuantity: balance.gross.toString(),
          totalQuantity: balance.gross.toString(),
          reservedQuantity: balance.reserved.toString(),
          availableQuantity: available.toString(),
          minimumStock: minimum.toString(),
          maximumStock: product.maximumStock,
          targetStock: maximum === null ? null : maximum.toString(),
          minimumTopUp: topUp.toString(),
          recommendedQuantity: recommended.toString(),
          suggestedQuantity: recommended.toString(),
          status,
        });
      }
    }

    return recommendations.sort((a, b) =>
      decimal(a.availableQuantity).minus(decimal(a.minimumStock)).cmp(
        decimal(b.availableQuantity).minus(decimal(b.minimumStock)),
      ),
    );
  }

  async summary() {
    const [products, rows, { lowStockThreshold }] = await Promise.all([
      this.prisma.product.findMany({
        where: { isActive: true },
        select: { id: true, minimumStock: true, costPrice: true },
      }),
      this.prisma.inventory.findMany({
        select: { productId: true, quantity: true, reserved: true },
      }),
      this.settings.getSettings(),
    ]);

    const totals = new Map<string, { quantity: Prisma.Decimal; reserved: Prisma.Decimal }>();
    let totalUnits = new Prisma.Decimal(0);
    let reservedUnits = new Prisma.Decimal(0);
    for (const row of rows) {
      const quantity = decimal(row.quantity);
      const reserved = decimal(row.reserved);
      totalUnits = totalUnits.plus(quantity);
      reservedUnits = reservedUnits.plus(reserved);
      const current = totals.get(row.productId) ?? {
        quantity: new Prisma.Decimal(0),
        reserved: new Prisma.Decimal(0),
      };
      current.quantity = current.quantity.plus(quantity);
      current.reserved = current.reserved.plus(reserved);
      totals.set(row.productId, current);
    }

    let low = 0;
    let out = 0;
    let at = 0;
    let above = 0;
    for (const product of products) {
      const total = totals.get(product.id) ?? {
        quantity: new Prisma.Decimal(0),
        reserved: new Prisma.Decimal(0),
      };
      const available = total.quantity.minus(total.reserved);
      const status = stockStatus(available, effectiveMinimum(product.minimumStock, lowStockThreshold));
      if (status === 'OUT_OF_STOCK') out++;
      else if (status === 'LOW_STOCK') low++;
      else if (status === 'AT_MINIMUM') at++;
      else above++;
    }

    const valuation = await this.valuation.calculate(
      products.map((product) => ({ id: product.id, costPrice: product.costPrice })),
      rows.map((row) => ({ productId: row.productId, quantity: decimal(row.quantity) })),
    );

    return {
      totalSkus: products.length,
      totalStockUnits: totalUnits.toString(),
      availableStock: totalUnits.minus(reservedUnits).toString(),
      reservedStock: reservedUnits.toString(),
      lowStockItems: low,
      outOfStockItems: out,
      atMinimumItems: at,
      aboveMinimumItems: above,
      inventoryValue: valuation.inventoryValue,
      knownCostSubtotal: valuation.knownCostSubtotal,
      valuedUnits: Number(valuation.valuedUnits),
      unvaluedUnits: Number(valuation.unvaluedUnits),
      unvaluedProducts: valuation.unvaluedProducts,
    };
  }

  async get(id: string, movementPage = 1, movementPageSize = 50) {
    const row = await this.prisma.inventory.findUnique({
      where: { id },
      include: {
        product: true,
        location: { include: { warehouse: true } },
      },
    });
    if (!row) throw new NotFoundException('Inventory record not found');

    const movementWhere = {
      productId: row.productId,
      OR: [{ fromLocationId: row.locationId }, { toLocationId: row.locationId }],
    };
    const [movements, movementTotal] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where: movementWhere,
        orderBy: { createdAt: 'desc' },
        skip: (movementPage - 1) * movementPageSize,
        take: movementPageSize,
        include: {
          createdBy: { select: { name: true } },
          fromLocation: true,
          toLocation: true,
        },
      }),
      this.prisma.stockMovement.count({ where: movementWhere }),
    ]);

    return {
      ...row,
      product: { ...row.product, movements },
      movementPage,
      movementPageSize,
      movementTotal,
      movementPageCount: Math.ceil(movementTotal / movementPageSize),
    };
  }

  async adjust(input: AdjustInput) {
    const qty = new Prisma.Decimal(input.quantity);
    const { negativeStockPolicy } = await this.settings.getSettings();
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const prior = await tx.stockMovement.findUnique({
            where: { operationKey: input.operationKey },
          });
          if (prior) {
            const location = await tx.warehouseLocation.findUnique({
              where: { id: input.locationId },
              select: { id: true, warehouseId: true },
            });
            const expectedFrom = input.direction === 'decrease' ? input.locationId : null;
            const expectedTo = input.direction === 'increase' ? input.locationId : null;
            const matches =
              location &&
              prior.type === 'ADJUSTMENT' &&
              prior.productId === input.productId &&
              prior.warehouseId === location.warehouseId &&
              prior.fromLocationId === expectedFrom &&
              prior.toLocationId === expectedTo &&
              new Prisma.Decimal(prior.quantity).equals(qty) &&
              prior.note === input.reason.trim();
            if (!matches) {
              throw new ConflictException(
                'Operation key was already used for a different stock adjustment payload',
              );
            }
            const existing = await tx.inventory.findUnique({
              where: {
                productId_locationId: {
                  productId: input.productId,
                  locationId: input.locationId,
                },
              },
              include: { product: true, location: true },
            });
            if (!existing) {
              throw new ConflictException(
                'The original stock adjustment has no inventory balance to return',
              );
            }
            return existing;
          }

          const actor = await tx.user.findFirst({
            where: { id: input.createdById, isActive: true },
            select: { id: true },
          });
          if (!actor) throw new ConflictException('An active user is required for stock adjustments');

          const [product, location, stock] = await Promise.all([
            tx.product.findFirst({
              where: { id: input.productId, isActive: true },
            }),
            tx.warehouseLocation.findFirst({
              where: { id: input.locationId, isActive: true },
            }),
            tx.inventory.findUnique({
              where: {
                productId_locationId: {
                  productId: input.productId,
                  locationId: input.locationId,
                },
              },
            }),
          ]);
          if (!product || !location) {
            throw new ConflictException('Product and active location must exist');
          }
          if (
            input.direction === 'decrease' &&
            !negativeStockPolicy &&
            (!stock ||
              new Prisma.Decimal(stock.quantity).minus(stock.reserved).lt(qty))
          ) {
            throw new ConflictException(
              'Adjustment would reduce available stock below zero',
            );
          }

          let updated;
          if (input.direction === 'increase') {
            updated = await tx.inventory.upsert({
              where: {
                productId_locationId: {
                  productId: input.productId,
                  locationId: input.locationId,
                },
              },
              create: {
                productId: input.productId,
                locationId: input.locationId,
                quantity: qty,
              },
              update: { quantity: { increment: qty } },
            });
          } else if (stock) {
            const result = await tx.inventory.updateMany({
              where: {
                id: stock.id,
                quantity: stock.quantity,
                reserved: stock.reserved,
              },
              data: { quantity: { decrement: qty } },
            });
            if (result.count !== 1) {
              throw new ConflictException('Stock changed during adjustment; retry');
            }
            updated = await tx.inventory.findUniqueOrThrow({ where: { id: stock.id } });
          } else {
            updated = await tx.inventory.create({
              data: {
                productId: input.productId,
                locationId: input.locationId,
                quantity: qty.negated(),
              },
            });
          }

          await tx.stockMovement.create({
            data: {
              productId: input.productId,
              warehouseId: location.warehouseId,
              ...(input.direction === 'increase'
                ? { toLocationId: location.id }
                : { fromLocationId: location.id }),
              createdById: actor.id,
              type: 'ADJUSTMENT',
              quantity: qty,
              operationKey: input.operationKey,
              note: input.reason.trim(),
            },
          });
          return updated;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.handle(error);
    }
  }

  async importRows(
    rows: Array<{
      sku: string;
      warehouseCode: string;
      locationCode: string;
      quantity: number | string;
      reason: string;
    }>,
    fileHash: string,
    createdById: string,
  ) {
    const normalized = rows.map((row) => ({
      sku: row.sku.trim(),
      warehouseCode: row.warehouseCode.trim(),
      locationCode: row.locationCode.trim(),
      quantity: new Prisma.Decimal(row.quantity),
      reason: row.reason.trim(),
    }));
    const duplicateKeys = new Set<string>();
    for (const row of normalized) {
      const key = `${row.sku.toLowerCase()}|${row.warehouseCode.toLowerCase()}|${row.locationCode.toLowerCase()}`;
      if (duplicateKeys.has(key)) {
        throw new ConflictException(`Duplicate SKU/location row: ${row.sku} at ${row.locationCode}`);
      }
      duplicateKeys.add(key);
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const actor = await tx.user.findFirst({
            where: { id: createdById, isActive: true },
            select: { id: true },
          });
          if (!actor) {
            throw new ConflictException('An active user is required for inventory import');
          }
          let imported = 0;
          let alreadyProcessed = 0;
          for (let index = 0; index < normalized.length; index++) {
            const row = normalized[index];
            const operationKey = `CSV-${fileHash}-${index + 1}`;
            const [product, location] = await Promise.all([
              tx.product.findFirst({
                where: { sku: row.sku, isActive: true },
                select: { id: true },
              }),
              tx.warehouseLocation.findFirst({
                where: {
                  code: row.locationCode,
                  isActive: true,
                  warehouse: { code: row.warehouseCode },
                },
                select: { id: true, warehouseId: true },
              }),
            ]);
            if (!product) throw new ConflictException(`Active product SKU not found: ${row.sku}`);
            if (!location) {
              throw new ConflictException(
                `Active location ${row.locationCode} not found in warehouse ${row.warehouseCode}`,
              );
            }
            const prior = await tx.stockMovement.findUnique({ where: { operationKey } });
            if (prior) {
              if (
                prior.productId !== product.id ||
                prior.toLocationId !== location.id ||
                !new Prisma.Decimal(prior.quantity).equals(row.quantity) ||
                prior.note !== row.reason
              ) {
                throw new ConflictException(
                  'This CSV fingerprint was already used with different row data',
                );
              }
              alreadyProcessed++;
              continue;
            }
            await tx.inventory.upsert({
              where: {
                productId_locationId: {
                  productId: product.id,
                  locationId: location.id,
                },
              },
              create: {
                productId: product.id,
                locationId: location.id,
                quantity: row.quantity,
              },
              update: { quantity: { increment: row.quantity } },
            });
            await tx.stockMovement.create({
              data: {
                productId: product.id,
                warehouseId: location.warehouseId,
                toLocationId: location.id,
                createdById: actor.id,
                type: 'ADJUSTMENT',
                quantity: row.quantity,
                operationKey,
                note: row.reason,
              },
            });
            imported++;
          }
          return { imported, alreadyProcessed };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.handle(error);
    }
  }

  async transfer(input: TransferInput) {
    const qty = new Prisma.Decimal(input.quantity);
    if (input.fromLocationId === input.toLocationId) {
      throw new ConflictException('Source and destination must be different locations');
    }
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const prior = await tx.stockMovement.findUnique({
            where: { operationKey: input.operationKey },
          });
          if (prior) {
            const [source, destination] = await Promise.all([
              tx.warehouseLocation.findUnique({
                where: { id: input.fromLocationId },
                select: { id: true, warehouseId: true },
              }),
              tx.warehouseLocation.findUnique({
                where: { id: input.toLocationId },
                select: { id: true, warehouseId: true },
              }),
            ]);
            const matches =
              source &&
              destination &&
              prior.type === 'TRANSFER' &&
              prior.productId === input.productId &&
              prior.warehouseId === source.warehouseId &&
              prior.fromLocationId === source.id &&
              prior.toLocationId === destination.id &&
              new Prisma.Decimal(prior.quantity).equals(qty) &&
              prior.note === (input.note ?? null);
            if (!matches) {
              throw new ConflictException(
                'Operation key was already used for a different stock transfer payload',
              );
            }
            return { alreadyProcessed: true, movement: prior };
          }

          const actor = await tx.user.findFirst({
            where: { id: input.createdById, isActive: true },
            select: { id: true },
          });
          if (!actor) throw new ConflictException('An active user is required for stock transfers');

          const [source, destination] = await Promise.all([
            tx.warehouseLocation.findFirst({
              where: { id: input.fromLocationId, isActive: true },
            }),
            tx.warehouseLocation.findFirst({
              where: { id: input.toLocationId, isActive: true },
            }),
          ]);
          if (!source || !destination) {
            throw new ConflictException('Source and destination must be active locations');
          }

          const stock = await tx.inventory.findUnique({
            where: {
              productId_locationId: {
                productId: input.productId,
                locationId: source.id,
              },
            },
          });
          if (
            !stock ||
            new Prisma.Decimal(stock.quantity).minus(stock.reserved).lt(qty)
          ) {
            throw new ConflictException('Insufficient available stock at the source location');
          }

          const changed = await tx.inventory.updateMany({
            where: {
              id: stock.id,
              quantity: stock.quantity,
              reserved: stock.reserved,
            },
            data: { quantity: { decrement: qty } },
          });
          if (changed.count !== 1) {
            throw new ConflictException('Stock changed during transfer; retry');
          }

          await tx.inventory.upsert({
            where: {
              productId_locationId: {
                productId: input.productId,
                locationId: destination.id,
              },
            },
            create: {
              productId: input.productId,
              locationId: destination.id,
              quantity: qty,
            },
            update: { quantity: { increment: qty } },
          });

          const movement = await tx.stockMovement.create({
            data: {
              productId: input.productId,
              warehouseId: source.warehouseId,
              fromLocationId: source.id,
              toLocationId: destination.id,
              createdById: actor.id,
              type: 'TRANSFER',
              quantity: qty,
              operationKey: input.operationKey,
              note: input.note,
            },
          });
          return { movement };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.handle(error);
    }
  }

  private handle(error: unknown): never {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      if (error.code === 'P2002') {
        throw new ConflictException(
          'This operation key or business identifier has already been used',
        );
      }
      if (error.code === 'P2003') {
        throw new ConflictException('A referenced record does not exist');
      }
      if (error.code === 'P2025') {
        throw new NotFoundException('Product, location, or inventory record not found');
      }
      if (error.code === 'P2034') {
        throw new ConflictException('Concurrent stock operation detected; retry the transaction');
      }
    }
    throw error;
  }
}

function inventoryOrderBy(sortBy: SortBy, direction: 'asc' | 'desc') {
  switch (sortBy) {
    case 'sku':
      return [{ product: { sku: direction } }, { location: { code: 'asc' as const } }];
    case 'warehouse':
      return [
        { location: { warehouse: { name: direction } } },
        { location: { code: 'asc' as const } },
      ];
    case 'location':
      return [{ location: { code: direction } }];
    case 'quantity':
      return [{ quantity: direction }];
    case 'reserved':
      return [{ reserved: direction }];
    case 'minimumStock':
      return [{ product: { minimumStock: direction } }];
    case 'updatedAt':
      return [{ updatedAt: direction }];
    case 'productName':
    default:
      return [{ product: { name: direction } }, { location: { code: 'asc' as const } }];
  }
}

function compareInventoryRows(left: InventoryRow, right: InventoryRow, sortBy: SortBy): number {
  switch (sortBy) {
    case 'sku':
      return left.product.sku.localeCompare(right.product.sku);
    case 'warehouse':
      return left.location.warehouse.name.localeCompare(right.location.warehouse.name);
    case 'location':
      return left.location.code.localeCompare(right.location.code);
    case 'quantity':
      return left.quantity.cmp(right.quantity);
    case 'reserved':
      return left.reserved.cmp(right.reserved);
    case 'minimumStock':
      if (left.product.minimumStock === null) return right.product.minimumStock === null ? 0 : -1;
      if (right.product.minimumStock === null) return 1;
      return left.product.minimumStock.cmp(right.product.minimumStock);
    case 'updatedAt':
      return left.updatedAt.getTime() - right.updatedAt.getTime();
    case 'productName':
    default:
      return left.product.name.localeCompare(right.product.name);
  }

}

function decorateInventoryRow(
  row: InventoryRow,
  available: Prisma.Decimal,
  minimum: Prisma.Decimal,
) {
  return {
    ...row,
    available: available.toString(),
    minimumStockEffective: minimum.toString(),
    status: stockStatus(available, minimum),
  };
}
