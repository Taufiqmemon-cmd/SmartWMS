import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { LocationsService } from './locations.service.js';

describe('LocationsService', () => {
  const tx = {
    warehouseLocation: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    inventory: { count: vi.fn() },
    stockMovement: { count: vi.fn() },
  };
  const prisma = {
    warehouseLocation: {
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
  };
  const service = new LocationsService(prisma as unknown as PrismaService);

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.$transaction.mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));
  });

  it('filters locations by warehouse and includes inventory counts', async () => {
    prisma.warehouseLocation.findMany.mockResolvedValue([]);
    prisma.warehouseLocation.count.mockResolvedValue(0);
    await service.findAll({ warehouseId: 'warehouse-1', page: 1, pageSize: 20 });
    expect(prisma.warehouseLocation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { warehouseId: 'warehouse-1' },
      include: expect.objectContaining({ _count: { select: { inventory: true, outgoing: true, incoming: true } } }),
    }));
  });

  it('searches location identifiers, rack hierarchy and warehouse names case-insensitively', async () => {
    prisma.warehouseLocation.findMany.mockResolvedValue([]);
    prisma.warehouseLocation.count.mockResolvedValue(0);
    await service.findAll({ search: '  AD  ', page: 1, pageSize: 100 });
    expect(prisma.warehouseLocation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [
        { code: { contains: 'AD', mode: 'insensitive' } },
        { name: { contains: 'AD', mode: 'insensitive' } },
        { zone: { contains: 'AD', mode: 'insensitive' } },
        { aisle: { contains: 'AD', mode: 'insensitive' } },
        { rack: { contains: 'AD', mode: 'insensitive' } },
        { shelf: { contains: 'AD', mode: 'insensitive' } },
        { bin: { contains: 'AD', mode: 'insensitive' } },
        { warehouse: { is: { name: { contains: 'AD', mode: 'insensitive' } } } },
        { warehouse: { is: { code: { contains: 'AD', mode: 'insensitive' } } } },
      ] },
    }));
  });

  it('maps duplicate location codes to a conflict', async () => {
    prisma.warehouseLocation.create.mockRejectedValue({ code: 'P2002' });
    await expect(service.create({ code: 'A-01', warehouse: { connect: { id: 'warehouse-1' } } }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('prevents deleting locations referenced by inventory or movements', async () => {
    prisma.warehouseLocation.findUnique.mockResolvedValue({ id: 'location-1' });
    prisma.warehouseLocation.delete.mockRejectedValue({ code: 'P2003' });
    await expect(service.remove('location-1')).rejects.toThrow(/referenced by inventory or stock movements/);
  });

  it('blocks warehouse reassignment when inventory references the location', async () => {
    tx.warehouseLocation.findUnique.mockResolvedValue({ id: 'location-1', warehouseId: 'warehouse-1' });
    tx.inventory.count.mockResolvedValue(1);
    tx.stockMovement.count.mockResolvedValue(0);

    await expect(service.update('location-1', { warehouse: { connect: { id: 'warehouse-2' } } }, 'warehouse-2'))
      .rejects.toThrow(/inventory records/);

    expect(tx.warehouseLocation.update).not.toHaveBeenCalled();
  });

  it('blocks warehouse reassignment when stock movement history references the location', async () => {
    tx.warehouseLocation.findUnique.mockResolvedValue({ id: 'location-1', warehouseId: 'warehouse-1' });
    tx.inventory.count.mockResolvedValue(0);
    tx.stockMovement.count.mockResolvedValue(1);

    await expect(service.update('location-1', { warehouse: { connect: { id: 'warehouse-2' } } }, 'warehouse-2'))
      .rejects.toThrow(/stock movement history/);

    expect(tx.stockMovement.count).toHaveBeenCalledWith({
      where: { OR: [{ fromLocationId: 'location-1' }, { toLocationId: 'location-1' }] },
    });
    expect(tx.warehouseLocation.update).not.toHaveBeenCalled();
  });

  it('allows warehouse reassignment when no inventory or movement references exist', async () => {
    tx.warehouseLocation.findUnique.mockResolvedValue({ id: 'location-1', warehouseId: 'warehouse-1' });
    tx.inventory.count.mockResolvedValue(0);
    tx.stockMovement.count.mockResolvedValue(0);
    tx.warehouseLocation.update.mockResolvedValue({ id: 'location-1', warehouseId: 'warehouse-2' });

    await expect(service.update('location-1', { warehouse: { connect: { id: 'warehouse-2' } } }, 'warehouse-2'))
      .resolves.toMatchObject({ warehouseId: 'warehouse-2' });
  });

  it('allows unrelated location edits without checking stock references', async () => {
    tx.warehouseLocation.findUnique.mockResolvedValue({ id: 'location-1', warehouseId: 'warehouse-1' });
    tx.warehouseLocation.update.mockResolvedValue({ id: 'location-1', name: 'Updated name' });

    await expect(service.update('location-1', { name: 'Updated name' }))
      .resolves.toMatchObject({ name: 'Updated name' });

    expect(tx.inventory.count).not.toHaveBeenCalled();
    expect(tx.stockMovement.count).not.toHaveBeenCalled();
  });
});
