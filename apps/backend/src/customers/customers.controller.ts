import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import { CustomersService } from './customers.service.js';

const customerFields = [
  'code',
  'name',
  'contactPerson',
  'email',
  'phone',
  'address',
  'city',
  'state',
  'country',
  'taxNumber',
  'isActive',
] as const;

function validateCustomerBody(body: unknown, partial = false): asserts body is Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Request body must be a JSON object');
  }

  const data = body as Record<string, unknown>;
  if (Object.keys(data).some((key) => !customerFields.includes(key as (typeof customerFields)[number]))) {
    throw new BadRequestException('Unsupported customer field');
  }
  if (partial && !Object.keys(data).length) {
    throw new BadRequestException('At least one customer field is required');
  }
  if (!partial && (
    typeof data.code !== 'string' ||
    !data.code.trim() ||
    typeof data.name !== 'string' ||
    !data.name.trim()
  )) {
    throw new BadRequestException('Customer code and name are required');
  }

  for (const field of customerFields) {
    if (!(field in data)) continue;
    if (field === 'isActive') {
      if (typeof data.isActive !== 'boolean') {
        throw new BadRequestException('isActive must be a boolean');
      }
      continue;
    }
    if (data[field] !== null && typeof data[field] !== 'string') {
      throw new BadRequestException(`${field} must be a string or null`);
    }
    if (typeof data[field] === 'string') {
      const value = (data[field] as string).trim();
      if ((field === 'code' || field === 'name') && !value) {
        throw new BadRequestException(`Customer ${field} cannot be empty`);
      }
      data[field] = value || null;
    }
  }

  if (typeof data.email === 'string' && data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    throw new BadRequestException('email must be valid');
  }
}

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    if (status && !['active', 'inactive', 'all'].includes(status)) {
      throw new BadRequestException('status must be active, inactive, or all');
    }
    if (page === undefined && pageSize === undefined) return this.customers.list(search, status);

    const currentPage = page === undefined ? 1 : Number(page);
    const currentPageSize = pageSize === undefined ? 20 : Number(pageSize);
    if (!Number.isInteger(currentPage) || currentPage < 1) {
      throw new BadRequestException('page must be a positive integer');
    }
    if (!Number.isInteger(currentPageSize) || currentPageSize < 1 || currentPageSize > 100) {
      throw new BadRequestException('pageSize must be an integer between 1 and 100');
    }
    return this.customers.list(search, status, currentPage, currentPageSize);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.customers.get(id);
  }

  @Post()
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  create(
    @Body() body: unknown,
    @Req() request: { user: { role: string } },
  ) {
    validateCustomerBody(body);
    if (body.isActive === false && !['ADMIN', 'MANAGER'].includes(request.user.role)) {
      throw new ForbiddenException('Only administrators or managers can deactivate customers');
    }
    return this.customers.create(body);
  }

  @Patch(':id')
  @Roles('ADMIN', 'MANAGER', 'SUPERVISOR')
  update(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: { user: { role: string } },
  ) {
    validateCustomerBody(body, true);
    if ('isActive' in body && !['ADMIN', 'MANAGER'].includes(request.user.role)) {
      throw new ForbiddenException('Only administrators or managers can change customer status');
    }
    return this.customers.update(id, body);
  }

  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  deactivate(@Param('id') id: string) {
    return this.customers.deactivate(id);
  }
}
