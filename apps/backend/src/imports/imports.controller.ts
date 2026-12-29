import { BadRequestException, Controller, Get, Post, UploadedFile, UseInterceptors, Body, Query, Param, Res, Req } from '@nestjs/common';
import type { Response } from 'express';
import { ImportsService } from './imports.service.js';
import { Roles } from '../auth/roles.decorator.js';
import type { ImportMapping } from './import-mapping.js';
import { CsvUploadInterceptor } from './csv-upload.interceptor.js';

@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get('warehouses')
  getWarehouses() {
    return this.imports.getWarehouses();
  }

  @Get('mapping-profile')
  @Roles('ADMIN', 'MANAGER')
  getMappingProfile(@Query('module') module: string, @Query('warehouseId') warehouseId?: string) {
    return this.imports.getMappingProfile(module, warehouseId);
  }

  @Post('mapping-profile')
  @Roles('ADMIN', 'MANAGER')
  saveMappingProfile(@Body() body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Mapping profile must be a JSON object');
    }
    const request = body as Record<string, unknown>;
    if (typeof request.module !== 'string' || !request.module.trim()) {
      throw new BadRequestException('Module is required');
    }
    if (request.warehouseId !== undefined && typeof request.warehouseId !== 'string') {
      throw new BadRequestException('warehouseId must be a string');
    }
    if (!request.mapping || typeof request.mapping !== 'object' || Array.isArray(request.mapping)) {
      throw new BadRequestException('Mapping must be an object of field names to CSV columns');
    }
    const mapping = request.mapping as Record<string, unknown>;
    if (Object.values(mapping).some((value) => typeof value !== 'string')) {
      throw new BadRequestException('Every mapped CSV column must be a string');
    }
    return this.imports.saveMappingProfile(
      request.module.trim(),
      request.warehouseId as string | undefined,
      mapping as ImportMapping,
    );
  }

  @Get('changes')
  getChanges(
    @Query('after') after?: string,
    @Query('afterId') afterId?: string,
    @Query('limit') limit?: string,
  ) {
    if (limit !== undefined && !/^\d+$/.test(limit)) {
      throw new BadRequestException('Import sync limit must be a positive integer');
    }
    return this.imports.getChanges(after, afterId, limit === undefined ? 100 : Number(limit));
  }

  @Get('history')
  @Roles('ADMIN', 'MANAGER')
  getHistory(@Query('limit') limit?: string) {
    return this.imports.getHistory(limit ? Number(limit) : 50);
  }

  @Get('templates/:module')
  getTemplate(@Param('module') module: string, @Res() res: Response) {
    return this.imports.getTemplate(module, res);
  }

  @Post('preview')
  @Roles('ADMIN', 'MANAGER')
  @UseInterceptors(CsvUploadInterceptor)
  async previewCsv(
    @UploadedFile() file: any,
    @Body('module') module: string,
    @Body('warehouseId') warehouseId: string | undefined,
    @Body('mapping') rawMapping: string | undefined,
  ) {
    this.validateCsvUpload(file, module);
    return this.imports.previewCsv(file, module, {
      warehouseId: this.validateWarehouseId(warehouseId),
      mapping: this.parseMapping(rawMapping),
    });
  }

  @Post('upload')
  @Roles('ADMIN', 'MANAGER')
  @UseInterceptors(CsvUploadInterceptor)
  async uploadCsv(
    @UploadedFile() file: any,
    @Body('module') module: string,
    @Body('warehouseId') warehouseId: string | undefined,
    @Body('mapping') rawMapping: string | undefined,
    @Body('confirm') confirm: string | boolean | undefined,
    @Req() request: { user: { id: string } },
  ) {
    this.validateCsvUpload(file, module);
    if (confirm !== true && confirm !== 'true') {
      throw new BadRequestException('Explicit confirmation is required before importing records');
    }
    return this.imports.processCsv(file, module, request.user.id, {
      warehouseId: this.validateWarehouseId(warehouseId),
      mapping: this.parseMapping(rawMapping),
    });
  }

  private validateCsvUpload(file: any, module: string): void {
    if (!file) throw new BadRequestException('No file uploaded');
    if (!module) throw new BadRequestException('Module is required');
    if (!file.originalname?.match(/\.csv$/i)) throw new BadRequestException('Only CSV files are supported');
  }

  private validateWarehouseId(warehouseId?: string): string | undefined {
    if (warehouseId === undefined || warehouseId === '') return undefined;
    if (typeof warehouseId !== 'string' || warehouseId.length > 100) {
      throw new BadRequestException('warehouseId must be a valid warehouse identifier');
    }
    return warehouseId;
  }

  private parseMapping(rawMapping?: string): ImportMapping | undefined {
    if (rawMapping === undefined || rawMapping === '') return undefined;
    if (typeof rawMapping !== 'string' || rawMapping.length > 10_000) {
      throw new BadRequestException('Column mapping is too large');
    }
    let value: unknown;
    try {
      value = JSON.parse(rawMapping);
    } catch {
      throw new BadRequestException('Column mapping must be valid JSON');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new BadRequestException('Column mapping must be an object');
    }
    const mapping = value as Record<string, unknown>;
    if (Object.entries(mapping).some(([field, header]) =>
      field.length > 100 || typeof header !== 'string' || header.length > 200,
    )) {
      throw new BadRequestException('Column mapping contains an invalid field or column name');
    }
    return mapping as ImportMapping;
  }
}
