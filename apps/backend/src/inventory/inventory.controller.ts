import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { InventoryService } from './inventory.service.js';
import { Roles } from '../auth/roles.decorator.js';

const sortValues = new Set([
  'productName',
  'sku',
  'warehouse',
  'location',
  'quantity',
  'reserved',
  'available',
  'minimumStock',
  'updatedAt',
]);

function validKey(key: unknown) {
  return typeof key === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(key);
}

function positiveInteger(value: string | undefined, fallback: number, max: number, label: string) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) throw new BadRequestException(`${label} must be a positive integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    throw new BadRequestException(`${label} must be between 1 and ${max}`);
  }
  return parsed;
}

function validSortDirection(value: string | undefined) {
  if (value === undefined) return 'asc' as const;
  if (value !== 'asc' && value !== 'desc') {
    throw new BadRequestException('sortDirection must be asc or desc');
  }
  return value;
}

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('summary')
  summary() {
    return this.inventory.summary();
  }

  @Get('replenishment')
  replenishment(
    @Query('warehouseId') warehouseId?: string,
    @Query('search') search?: string,
  ) {
    return this.inventory.replenishment({ warehouseId, search });
  }

  @Get()
  list(
    @Query('search') search?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('locationId') locationId?: string,
    @Query('productId') productId?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortDirection') sortDirection?: string,
  ) {
    if (status && status !== 'low' && status !== 'out') {
      throw new BadRequestException('status must be low or out');
    }
    if (sortBy && !sortValues.has(sortBy)) {
      throw new BadRequestException('sortBy is invalid');
    }
    return this.inventory.list({
      search,
      warehouseId,
      locationId,
      productId,
      status,
      page: positiveInteger(page, 1, 1_000_000, 'page'),
      pageSize: positiveInteger(pageSize, 20, 200, 'pageSize'),
      sortBy: sortBy as never,
      sortDirection: validSortDirection(sortDirection),
    });
  }

  @Get(':id')
  get(
    @Param('id') id: string,
    @Query('movementPage') movementPage?: string,
    @Query('movementPageSize') movementPageSize?: string,
  ) {
    return this.inventory.get(
      id,
      positiveInteger(movementPage, 1, 1_000_000, 'movementPage'),
      positiveInteger(movementPageSize, 50, 200, 'movementPageSize'),
    );
  }

  @Post('adjust')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR', 'OPERATOR')
  adjust(@Body() body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Request body must be an object');
    }
    const data = body as Record<string, unknown>;
    if (
      typeof data.productId !== 'string' ||
      typeof data.locationId !== 'string' ||
      typeof data.createdById !== 'string' ||
      !validKey(data.operationKey) ||
      !['increase', 'decrease'].includes(String(data.direction)) ||
      !Number.isFinite(Number(data.quantity)) ||
      Number(data.quantity) <= 0 ||
      typeof data.reason !== 'string' ||
      !data.reason.trim()
    ) {
      throw new BadRequestException(
        'Product, location, active user, operation key, direction, positive quantity, and reason are required',
      );
    }
    return this.inventory.adjust(data as never);
  }

  @Post('import')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR', 'OPERATOR')
  importCsv(
    @Body() body: unknown,
    @Req() request: { user: { id: string } },
  ) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Request body must be an object');
    }
    const data = body as Record<string, unknown>;
    if (
      !Array.isArray(data.rows) ||
      data.rows.length < 1 ||
      data.rows.length > 100
    ) {
      throw new BadRequestException('CSV must contain between 1 and 100 data rows');
    }
    if (typeof data.fileHash !== 'string' || !/^[a-f0-9]{64}$/i.test(data.fileHash)) {
      throw new BadRequestException('A valid CSV file fingerprint is required');
    }
    for (const row of data.rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new BadRequestException('Each CSV row must be an object');
      }
      const value = row as Record<string, unknown>;
      if (
        typeof value.sku !== 'string' ||
        !value.sku.trim() ||
        typeof value.warehouseCode !== 'string' ||
        !value.warehouseCode.trim() ||
        typeof value.locationCode !== 'string' ||
        !value.locationCode.trim() ||
        !Number.isFinite(Number(value.quantity)) ||
        Number(value.quantity) <= 0 ||
        typeof value.reason !== 'string' ||
        !value.reason.trim()
      ) {
        throw new BadRequestException(
          'Every row needs SKU, warehouseCode, locationCode, positive quantity, and reason',
        );
      }
    }
    return this.inventory.importRows(data.rows as never, data.fileHash, request.user.id);
  }

  @Post('transfer')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR', 'OPERATOR')
  transfer(@Body() body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Request body must be an object');
    }
    const data = body as Record<string, unknown>;
    if (
      typeof data.productId !== 'string' ||
      typeof data.fromLocationId !== 'string' ||
      typeof data.toLocationId !== 'string' ||
      typeof data.createdById !== 'string' ||
      !validKey(data.operationKey) ||
      !Number.isFinite(Number(data.quantity)) ||
      Number(data.quantity) <= 0
    ) {
      throw new BadRequestException(
        'Product, source, destination, active user, operation key, and positive quantity are required',
      );
    }
    return this.inventory.transfer(data as never);
  }
}
