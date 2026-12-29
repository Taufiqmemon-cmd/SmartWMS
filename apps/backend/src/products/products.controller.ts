import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { ProductsService } from './products.service.js';
import { Roles } from '../auth/roles.decorator.js';
function validate(
  body: unknown,
  partial = false,
): asserts body is Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('Request body must be a JSON object');
  const d = body as Record<string, unknown>;
  const allowed = [
    'sku',
    'productCode',
    'barcode',
    'name',
    'description',
    'category',
    'brand',
    'unit',
    'costPrice',
    'sellingPrice',
    'minimumStock',
    'maximumStock',
    'isActive',
  ];
  const unknown = Object.keys(d).filter((k) => !allowed.includes(k));
  if (unknown.length)
    throw new BadRequestException(
      `Unsupported field(s): ${unknown.join(', ')}`,
    );
  if (!partial && (!('sku' in d) || !('name' in d)))
    throw new BadRequestException('SKU and product name are required');
  if (partial && !Object.keys(d).length)
    throw new BadRequestException('At least one field is required for update');
  for (const f of ['sku', 'name', 'unit'])
    if (f in d && (typeof d[f] !== 'string' || !(d[f] as string).trim()))
      throw new BadRequestException(`${f} must be a non-empty string`);
  for (const f of [
    'productCode',
    'barcode',
    'description',
    'category',
    'brand',
  ])
    if (f in d && d[f] !== null && typeof d[f] !== 'string')
      throw new BadRequestException(`${f} must be a string or null`);
  for (const f of [
    'costPrice',
    'sellingPrice',
    'minimumStock',
    'maximumStock',
  ]) {
    const value = d[f];
    if (f in d && value !== null) {
      const isNumericInput =
        typeof value === 'number' || typeof value === 'string';
      const isBlankString = typeof value === 'string' && !value.trim();
      if (
        !isNumericInput ||
        isBlankString ||
        !Number.isFinite(Number(value)) ||
        Number(value) < 0
      )
        throw new BadRequestException(
          `${f} must be a non-negative number or null`,
        );
    }
  }
  if (
    d.minimumStock !== undefined &&
    d.minimumStock !== null &&
    d.maximumStock !== undefined &&
    d.maximumStock !== null &&
    Number(d.maximumStock) < Number(d.minimumStock)
  )
    throw new BadRequestException(
      'maximumStock must be greater than or equal to minimumStock',
    );
  if ('isActive' in d && typeof d.isActive !== 'boolean')
    throw new BadRequestException('isActive must be a boolean');
  for (const f of [
    'sku',
    'productCode',
    'barcode',
    'name',
    'description',
    'category',
    'brand',
    'unit',
  ])
    if (typeof d[f] === 'string') d[f] = (d[f] as string).trim() || null;
}
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}
  @Get('summary') summary() {
    return this.products.summary();
  }
  @Get() findAll(
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('brand') brand?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.products.findAll({
      search,
      category,
      brand,
      status,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }
  @Get(':id') findOne(@Param('id') id: string) {
    return this.products.findOne(id);
  }
  @Post() @Roles('ADMIN', 'MANAGER', 'SUPERVISOR') create(
    @Body() body: unknown,
  ) {
    validate(body);
    return this.products.create(body as Prisma.ProductCreateInput);
  }
  @Patch(':id') @Roles('ADMIN', 'MANAGER', 'SUPERVISOR') update(
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    validate(body, true);
    return this.products.update(id, body as Prisma.ProductUpdateInput);
  }
  @Delete(':id') @Roles('ADMIN', 'MANAGER') deactivate(
    @Param('id') id: string,
  ) {
    return this.products.deactivate(id);
  }
}
