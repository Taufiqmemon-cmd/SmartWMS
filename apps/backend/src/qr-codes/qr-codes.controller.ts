import { BadRequestException, Body, Controller, Get, Logger, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { QrCodesService } from './qr-codes.service.js';

type AuthRequest = Request & { user: { id: string; role: string }; requestId?: string };
const types = new Set(['PRODUCT', 'LOCATION']);

function objectBody(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Request body must be an object');
  return body as Record<string, unknown>;
}

@Controller('qr-codes')
export class QrCodesController {
  private readonly logger = new Logger(QrCodesController.name);
  constructor(private readonly service: QrCodesService) {}

  @Get('stats') stats() { return this.service.stats(); }

  @Get('registry')
  list(@Query('search') search?: string, @Query('type') type?: string, @Query('status') status?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string, @Query('sort') sort?: string) {
    if (type && !types.has(type.toUpperCase())) throw new BadRequestException('type must be PRODUCT or LOCATION');
    if (status && !['active', 'inactive'].includes(status)) throw new BadRequestException('status must be active or inactive');
    if (sort && !['createdAt', 'scanCount'].includes(sort)) throw new BadRequestException('sort must be createdAt or scanCount');
    return this.service.list({ search, type: type?.toUpperCase(), status, sort: sort as 'createdAt' | 'scanCount' | undefined, page: Number(page) || 1, pageSize: Number(pageSize) || 20 });
  }

  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  @Post('registry')
  register(@Body() body: unknown, @Req() request: AuthRequest) {
    const requestId = request.requestId ?? 'unavailable';
    let data: Record<string, unknown>;
    try {
      data = objectBody(body);
      if (Object.keys(data).some((key) => !['type', 'entityId'].includes(key)) || typeof data.type !== 'string' || !types.has(data.type.toUpperCase()) || typeof data.entityId !== 'string' || !data.entityId.trim()) {
        throw new BadRequestException('type (PRODUCT or LOCATION) and entityId are required');
      }
    } catch (error) {
      this.logger.warn(JSON.stringify({ event: 'qr.registration.validation', requestId, outcome: 'rejected', errorClass: error instanceof Error ? error.name : 'unknown' }));
      throw error;
    }
    const type = data.type.toUpperCase() as 'PRODUCT' | 'LOCATION';
    this.logger.log(JSON.stringify({ event: 'qr.registration.validation', requestId, type, outcome: 'passed' }));
    return this.service.register(type, data.entityId.trim(), request.user.id, requestId);
  }

  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  @Post('registry/bulk')
  bulk(@Body() body: unknown, @Req() request: AuthRequest) {
    const data = objectBody(body);
    if (Object.keys(data).some((key) => !['type', 'entityIds'].includes(key)) || typeof data.type !== 'string' || !types.has(data.type.toUpperCase()) || !Array.isArray(data.entityIds) || data.entityIds.length < 1 || data.entityIds.length > 200 || data.entityIds.some((id) => typeof id !== 'string' || !id.trim())) {
      throw new BadRequestException('type and 1-200 entityIds are required');
    }
    return this.service.registerMany(data.type.toUpperCase() as 'PRODUCT' | 'LOCATION', data.entityIds as string[], request.user.id, request.requestId ?? 'unavailable');
  }

  @Post('resolve')
  resolve(@Body() body: unknown, @Req() request: AuthRequest) {
    const data = objectBody(body);
    if (Object.keys(data).some((key) => !['payload', 'workflowReference'].includes(key)) || typeof data.payload !== 'string' || data.payload.length > 256 || (data.workflowReference !== undefined && (typeof data.workflowReference !== 'string' || data.workflowReference.length > 100))) {
      throw new BadRequestException('A valid payload and optional workflowReference are required');
    }
    return this.service.resolve(data.payload, request.user.id, data.workflowReference as string | undefined, request.requestId ?? 'unavailable');
  }

  @Roles('ADMIN', 'MANAGER')
  @Patch('registry/:id/deactivate')
  deactivate(@Param('id') id: string) { return this.service.deactivate(id); }

  @Roles('ADMIN', 'MANAGER')
  @Get('scans')
  scans(@Query('search') search?: string, @Query('status') status?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    if (status && !['SUCCESS', 'INACTIVE', 'UNKNOWN', 'INVALID'].includes(status)) throw new BadRequestException('Invalid scan status');
    return this.service.scans({ search, status, page: Number(page) || 1, pageSize: Number(pageSize) || 20 });
  }

  @Roles('ADMIN', 'MANAGER')
  @Get('registry/:id/scans')
  scansForQr(@Param('id') id: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.service.scans({ qrCodeId: id, page: Number(page) || 1, pageSize: Number(pageSize) || 20 });
  }
}
