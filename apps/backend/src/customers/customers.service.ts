import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

const customerSearchFields = ['code', 'name', 'contactPerson', 'email', 'phone', 'city'] as const;

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(search?: string, status = 'active', page?: number, pageSize?: number) {
    const term = search?.trim();
    const where = {
      ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
      ...(term
        ? {
            OR: customerSearchFields.map((field) => ({
              [field]: { contains: term, mode: 'insensitive' as const },
            })),
          }
        : {}),
    };

    const query = {
      where,
      orderBy: { name: 'asc' as const },
      include: { _count: { select: { salesOrders: true } } },
    };
    if (page === undefined || pageSize === undefined) {
      return this.prisma.customer.findMany({ ...query, take: 500 });
    }

    const size = Math.min(100, Math.max(1, pageSize));
    const currentPage = Math.max(1, page);
    const [data, total] = await Promise.all([
      this.prisma.customer.findMany({
        ...query,
        skip: (currentPage - 1) * size,
        take: size,
      }),
      this.prisma.customer.count({ where }),
    ]);
    return {
      data,
      total,
      page: currentPage,
      pageSize: size,
      pageCount: Math.max(1, Math.ceil(total / size)),
    };
  }

  async get(id: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      include: {
        salesOrders: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          include: { _count: { select: { items: true } } },
        },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async create(data: Record<string, unknown>) {
    try {
      return await this.prisma.customer.create({ data: data as never });
    } catch (error) {
      this.handle(error);
    }
  }

  async update(id: string, data: Record<string, unknown>) {
    await this.get(id);
    try {
      return await this.prisma.customer.update({ where: { id }, data: data as never });
    } catch (error) {
      this.handle(error);
    }
  }

  async deactivate(id: string) {
    await this.get(id);
    try {
      return await this.prisma.customer.update({ where: { id }, data: { isActive: false } });
    } catch (error) {
      this.handle(error);
    }
  }

  private handle(error: unknown): never {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      throw new ConflictException('Customer code is already in use');
    }
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      throw new NotFoundException('Customer not found');
    }
    throw error;
  }
}
