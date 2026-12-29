import { BadRequestException, Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import { ReplenishmentService } from './replenishment.service.js';
import { ReplenishmentActionStatus } from './replenishment.dto.js';
import type { ReplenishmentFilterDto, CreateReplenishmentOrderDto, ReplenishmentHistoryFilterDto } from './replenishment.dto.js';

@Controller('replenishment')
export class ReplenishmentController {
  constructor(private readonly replenishment: ReplenishmentService) {}

  @Get('summary')
  async getSummary() {
    return this.replenishment.getSummary();
  }

  @Get()
  async getRecommendations(
    @Query('search') search?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const statuses = ['OUT_OF_STOCK', 'LOW_STOCK', 'AT_MINIMUM', 'ABOVE_MINIMUM'];
    if (status && !statuses.includes(status)) throw new BadRequestException('Invalid replenishment status');
    const filter: ReplenishmentFilterDto = {
      search,
      warehouseId,
      supplierId,
      status: status as any,
      page: Number(page) || 1,
      pageSize: Number(pageSize) || 20,
    };
    return this.replenishment.getRecommendationsPage(filter);
  }

  @Post('order')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR', 'OPERATOR')
  async createReplenishmentOrder(@Body() body: unknown, @Req() req: { user: { id: string } }) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Request body must be an object');
    }
    const d = body as Record<string, unknown>;

    if (typeof d.supplierId !== 'string' || typeof d.warehouseId !== 'string') {
      throw new BadRequestException('Supplier ID and Warehouse ID are required');
    }

    if (!Array.isArray(d.items) || d.items.length === 0) {
      throw new BadRequestException('At least one item is required');
    }

    for (const item of d.items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new BadRequestException('Each item must be an object');
      }
      const v = item as Record<string, unknown>;
      if (
        typeof v.productId !== 'string' ||
        !Number.isFinite(Number(v.quantity)) ||
        Number(v.quantity) <= 0 ||
        !Number.isFinite(Number(v.unitCost)) ||
        Number(v.unitCost) < 0
      ) {
        throw new BadRequestException('Each item needs productId, positive quantity, and non-negative unitCost');
      }
    }

    const dto: CreateReplenishmentOrderDto = {
      supplierId: d.supplierId,
      warehouseId: d.warehouseId,
      notes: typeof d.notes === 'string' ? d.notes : undefined,
      skipDraft: d.skipDraft === true,
      items: d.items.map((item) => {
        const v = item as Record<string, unknown>;
        return {
          productId: v.productId as string,
          quantity: Number(v.quantity),
          unitCost: Number(v.unitCost),
        };
      }),
    };

    return this.replenishment.createReplenishmentOrder(dto, req.user.id);
  }

  @Get('history')
  async getHistory(
    @Query('search') search?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    if (status && !Object.values(ReplenishmentActionStatus).includes(status as ReplenishmentActionStatus)) {
      throw new BadRequestException('Invalid replenishment history status');
    }
    const filter: ReplenishmentHistoryFilterDto = {
      search,
      warehouseId,
      supplierId,
      status: status as ReplenishmentActionStatus | undefined,
      page: Number(page) || 1,
      pageSize: Number(pageSize) || 20,
    };
    return this.replenishment.getHistory(filter);
  }
}