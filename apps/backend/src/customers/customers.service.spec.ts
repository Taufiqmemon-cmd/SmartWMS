import { ConflictException, NotFoundException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CustomersService } from './customers.service.js';

function createService() {
  const prisma = {
    customer: {
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  };
  return { prisma, service: new CustomersService(prisma as never) };
}

describe('CustomersService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps the active-customer list contract while supporting status and search filters', async () => {
    const { prisma, service } = createService();
    prisma.customer.findMany.mockResolvedValue([]);

    await service.list('north', 'inactive');

    expect(prisma.customer.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        isActive: false,
        OR: expect.arrayContaining([
          { code: { contains: 'north', mode: 'insensitive' } },
          { city: { contains: 'north', mode: 'insensitive' } },
        ]),
      },
      take: 500,
    }));

    await service.list();
    expect(prisma.customer.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { isActive: true },
    }));
  });

  it('returns server-paginated customer results when pagination is requested', async () => {
    const { prisma, service } = createService();
    prisma.customer.findMany.mockResolvedValue([{ id: 'customer-1' }]);
    prisma.customer.count.mockResolvedValue(21);

    await expect(service.list('retail', 'active', 2, 10)).resolves.toEqual({
      data: [{ id: 'customer-1' }],
      total: 21,
      page: 2,
      pageSize: 10,
      pageCount: 3,
    });
    expect(prisma.customer.findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 10,
      take: 10,
    }));
  });

  it('updates existing customers and converts duplicate codes to a conflict', async () => {
    const { prisma, service } = createService();
    prisma.customer.findUnique.mockResolvedValue({ id: 'customer-1' });
    prisma.customer.update.mockRejectedValue({ code: 'P2002' });

    await expect(service.update('customer-1', { code: 'DUPLICATE' }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(prisma.customer.update).toHaveBeenCalledWith({
      where: { id: 'customer-1' },
      data: { code: 'DUPLICATE' },
    });
  });

  it('deactivates customers without deleting rows or their order history', async () => {
    const { prisma, service } = createService();
    prisma.customer.findUnique.mockResolvedValue({ id: 'customer-1', isActive: true });
    prisma.customer.update.mockResolvedValue({ id: 'customer-1', isActive: false });

    await expect(service.deactivate('customer-1')).resolves.toMatchObject({ isActive: false });

    expect(prisma.customer.update).toHaveBeenCalledWith({
      where: { id: 'customer-1' },
      data: { isActive: false },
    });
    expect(prisma.customer).not.toHaveProperty('delete');
  });

  it('reports a missing customer when updating or deactivating', async () => {
    const { prisma, service } = createService();
    prisma.customer.findUnique.mockResolvedValue(null);

    await expect(service.update('missing', { name: 'Updated' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.deactivate('missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.customer.update).not.toHaveBeenCalled();
  });
});
