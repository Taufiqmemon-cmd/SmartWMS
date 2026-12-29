import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ReportPagination, ReportsService } from './reports.service.js';

function parsePagination(page?: string, pageSize?: string): ReportPagination | undefined {
  if (page === undefined && pageSize === undefined) return undefined;
  const parsedPage = page === undefined ? 1 : Number(page);
  const parsedPageSize = pageSize === undefined ? 50 : Number(pageSize);
  if (!Number.isSafeInteger(parsedPage) || parsedPage < 1) {
    throw new BadRequestException('page must be a positive integer');
  }
  if (!Number.isSafeInteger(parsedPageSize) || parsedPageSize < 1 || parsedPageSize > 100) {
    throw new BadRequestException('pageSize must be an integer between 1 and 100');
  }
  return { page: parsedPage, pageSize: parsedPageSize };
}

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}
  @Get('summary') summary() { return this.reports.summary(); }
  @Get('dashboard') dashboard() { return this.reports.dashboard(); }
  @Get('inventory') inventory(@Query('warehouseId') warehouseId?: string, @Query('locationId') locationId?: string, @Query('productId') productId?: string, @Query('search') search?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    const pagination = parsePagination(page, pageSize);
    return pagination
      ? this.reports.inventoryPage({ warehouseId, locationId, productId, search }, pagination)
      : this.reports.inventory({ warehouseId, locationId, productId, search });
  }
  @Get('movements') movements(@Query('warehouseId') warehouseId?: string, @Query('type') type?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    const pagination = parsePagination(page, pageSize);
    return pagination
      ? this.reports.movementsPage({ warehouseId, type, from, to }, pagination)
      : this.reports.movements({ warehouseId, type, from, to });
  }
  @Get('orders') orders(@Query('from') from?: string, @Query('to') to?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    const pagination = parsePagination(page, pageSize);
    return pagination ? this.reports.ordersPage(from, to, pagination) : this.reports.orders(from, to);
  }
  @Get('shipments') shipments(@Query('from') from?: string, @Query('to') to?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    const pagination = parsePagination(page, pageSize);
    return pagination ? this.reports.shipmentsPage(from, to, pagination) : this.reports.shipments(from, to);
  }
}
