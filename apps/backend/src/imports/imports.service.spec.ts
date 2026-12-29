import { describe, expect, it, vi, beforeEach } from 'vitest';
import { IMPORT_AFFECTED_MODULES, ImportsService } from './imports.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('ImportsService inventory integrity', () => {
  const tx = {
    stockMovement: { findUnique: vi.fn(), create: vi.fn() },
    user: { findFirst: vi.fn() },
    product: { findFirst: vi.fn() },
    warehouse: { findUnique: vi.fn() },
    warehouseLocation: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    inventory: { findUnique: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() },
  };
  const prisma = {
    $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    product: {
      findMany: vi.fn(),
    },
    warehouseLocation: {
      findMany: vi.fn(),
    },
    warehouse: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    systemSetting: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    importHistory: {
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
  };
  const service = new ImportsService(prisma as unknown as PrismaService);

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.$transaction.mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));
    prisma.importHistory.create.mockResolvedValue({});
    prisma.importHistory.update.mockResolvedValue({});
    prisma.importHistory.updateMany.mockResolvedValue({ count: 0 });
    prisma.importHistory.findUnique.mockResolvedValue(null);
    prisma.importHistory.findMany.mockResolvedValue([]);
    prisma.warehouse.findUnique.mockResolvedValue(null);
    prisma.warehouse.findMany.mockResolvedValue([]);
    prisma.systemSetting.findUnique.mockResolvedValue(null);
    prisma.systemSetting.upsert.mockResolvedValue({});
    prisma.product.findMany.mockResolvedValue([]);
    prisma.warehouseLocation.findMany.mockResolvedValue([]);
    prisma.warehouse.create.mockResolvedValue({ id: 'w1' });
    tx.stockMovement.findUnique.mockResolvedValue(null);
    tx.stockMovement.create.mockResolvedValue({ id: 'm1' });
    tx.user.findFirst.mockResolvedValue({ id: 'u1' });
    tx.product.findFirst.mockResolvedValue({ id: 'p1', isActive: true });
    tx.warehouse.findUnique.mockResolvedValue({ id: 'w1', code: 'WH-1' });
    tx.warehouseLocation.findUnique.mockResolvedValue({ id: 'l1', warehouseId: 'w1', isActive: true });
    tx.warehouseLocation.findFirst.mockResolvedValue({ id: 'l1', warehouseId: 'w1', isActive: true });
    tx.warehouseLocation.findMany.mockResolvedValue([{ id: 'l1', warehouseId: 'w1' }]);
    tx.inventory.findUnique.mockResolvedValue({ id: 'i1', quantity: '10', reserved: '2' });
    tx.inventory.updateMany.mockResolvedValue({ count: 1 });
    tx.inventory.upsert.mockResolvedValue({ id: 'i1' });
  });

  it('previews aliased columns and keeps multiple explicit warehouse references distinct', async () => {
    prisma.warehouse.findMany.mockResolvedValue([
      { id: 'w1', code: 'WH-1', name: 'North' },
      { id: 'w2', code: 'WH-2', name: 'South' },
    ]);
    prisma.product.findMany.mockResolvedValue([{ sku: 'SKU-1' }, { sku: 'SKU-2' }]);
    prisma.warehouseLocation.findMany.mockResolvedValue([
      { warehouseId: 'w1', code: 'BIN-1' },
      { warehouseId: 'w2', code: 'BIN-2' },
    ]);
    const preview = await service.previewCsv({
      originalname: 'warehouse-stock.csv',
      buffer: Buffer.from([
        'Available Qty,Bin Location,WH Code,Item Code,Reason',
        '4,BIN-1,WH-1,SKU-1,Count A',
        '2,BIN-2,WH-2,SKU-2,Count B',
      ].join('\n')),
    }, 'inventory');

    expect(preview.mapping).toMatchObject({
      sku: 'Item Code',
      warehouseCode: 'WH Code',
      locationCode: 'Bin Location',
      quantity: 'Available Qty',
    });
    expect(preview.warehouseCodes).toEqual(['WH-1', 'WH-2']);
    expect(preview.validRows).toBe(2);
    expect(preview.unknownWarehouses).toEqual([]);
  });

  it('reports unknown warehouses, invalid quantities and duplicate keys before execution', async () => {
    prisma.product.findMany.mockResolvedValue([{ sku: 'SKU-1' }]);
    const preview = await service.previewCsv({
      originalname: 'invalid-stock.csv',
      buffer: Buffer.from([
        'sku,warehouseCode,locationCode,quantity,reason',
        'SKU-1,UNKNOWN,BIN-1,0,First',
        'SKU-1,UNKNOWN,BIN-1,2,Duplicate',
      ].join('\n')),
    }, 'inventory');

    expect(preview.invalidRows).toBe(2);
    expect(preview.duplicateRows).toBe(1);
    expect(preview.unknownWarehouses).toMatchObject([{ value: 'UNKNOWN', rows: [2, 3] }]);
    expect(preview.errors.some((item) => item.message.includes('greater than zero'))).toBe(true);
    expect(preview.errors.some((item) => item.message.includes('Duplicate record key'))).toBe(true);
  });

  it('flags existing master-data keys during the read-only preview', async () => {
    prisma.product.findMany.mockResolvedValue([{ sku: 'SKU-1' }]);
    const preview = await service.previewCsv({
      originalname: 'products.csv',
      buffer: Buffer.from('Product ID,Product Name\nSKU-1,Existing Product\n'),
    }, 'products');

    expect(preview.validRows).toBe(0);
    expect(preview.duplicateRows).toBe(1);
    expect(preview.errors).toContainEqual({
      row: 2,
      message: 'This record key already exists in SmartWMS; existing records are never overwritten',
    });
  });

  it('uses the selected warehouse only as a default for rows without a reference', async () => {
    prisma.warehouse.findUnique.mockResolvedValue({ id: 'w1', code: 'WH-1', name: 'North' });
    prisma.warehouse.findMany.mockResolvedValue([{ id: 'w1', code: 'WH-1', name: 'North' }]);
    prisma.product.findMany.mockResolvedValue([{ sku: 'SKU-1' }]);
    prisma.warehouseLocation.findMany.mockResolvedValue([{ warehouseId: 'w1', code: 'BIN-1' }]);
    const preview = await service.previewCsv({
      originalname: 'single-warehouse.csv',
      buffer: Buffer.from([
        'sku,locationCode,quantity,reason',
        'SKU-1,BIN-1,2,Opening',
      ].join('\n')),
    }, 'inventory', { warehouseId: 'w1' });

    expect(preview.validRows).toBe(1);
    expect(preview.sampleRows[0]).toMatchObject({ warehouseCode: 'WH-1' });
    expect(preview.unknownWarehouses).toEqual([]);
  });

  it('increments inventory for CSV import instead of overwriting quantity', async () => {
    const csv = [
      'sku,warehouseCode,locationCode,quantity,reason',
      'SKU-1,WH-1,LOC-1,5,Opening correction',
    ].join('\n');
    const file = { originalname: 'inventory.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'inventory', 'u1');

    expect(result.status).toBe('completed');
    expect(tx.inventory.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { quantity: { increment: expect.anything() } },
    }));
    expect(tx.inventory.upsert.mock.calls[0][0].update.quantity.increment.toString()).toBe('5');
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
  });

  it('parses quoted multiline CSV values and persists the completed import history', async () => {
    const csv = [
      'sku,warehouseCode,locationCode,quantity,reason',
      'SKU-1,WH-1,LOC-1,5,"Opening,',
      'correction ""A"""',
    ].join('\r\n');
    const file = { originalname: 'inventory.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'inventory', 'u1');

    expect(result.status).toBe('completed');
    expect(result.totalRows).toBe(1);
    expect(tx.stockMovement.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ note: 'Opening,\ncorrection "A"' }),
    }));
    expect(prisma.importHistory.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        module: 'inventory',
        fileName: 'inventory.csv',
        totalRows: 1,
        uploadedById: 'u1',
      }),
    }));
    expect(prisma.importHistory.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'COMPLETED', successfulRows: 1, failedRows: 0 }),
    }));
  });

  it('rejects malformed quoted CSV before recording or importing it', async () => {
    const csv = [
      'sku,warehouseCode,locationCode,quantity,reason',
      'SKU-1,WH-1,LOC-1,5,"unterminated',
    ].join('\n');

    await expect(service.processCsv(
      { originalname: 'inventory.csv', buffer: Buffer.from(csv) },
      'inventory',
      'u1',
    )).rejects.toThrow('unterminated quoted field');

    expect(prisma.importHistory.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects inconsistent CSV row widths before importing any rows', async () => {
    const csv = [
      'sku,warehouseCode,locationCode,quantity,reason',
      'SKU-1,WH-1,LOC-1,5,Reason,unexpected',
    ].join('\n');

    await expect(service.processCsv(
      { originalname: 'inventory.csv', buffer: Buffer.from(csv) },
      'inventory',
      'u1',
    )).rejects.toThrow('expected 5');

    expect(prisma.importHistory.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects stock files above the bounded atomic transaction size', async () => {
    const dataRows = Array.from({ length: 1001 }, (_, index) =>
      `SKU-${index},WH-1,LOC-1,1,Reason`,
    );
    const csv = ['sku,warehouseCode,locationCode,quantity,reason', ...dataRows].join('\n');

    await expect(service.processCsv(
      { originalname: 'inventory.csv', buffer: Buffer.from(csv) },
      'inventory',
      'u1',
    )).rejects.toThrow('cannot exceed 1000 data rows');

    expect(prisma.importHistory.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('reads import history from persistent storage in newest-first order', async () => {
    prisma.importHistory.findMany.mockResolvedValue([{
      id: 'import-1',
      module: 'inventory',
      fileName: 'inventory.csv',
      totalRows: 1,
      successfulRows: 1,
      failedRows: 0,
      status: 'COMPLETED',
      errors: [],
      affectedModules: ['inventory', 'reports'],
      uploadedById: 'u1',
      uploadedAt: new Date('2026-11-20T12:00:00.000Z'),
      completedAt: new Date('2026-11-20T12:01:00.000Z'),
    }]);

    const history = await service.getHistory(200);

    expect(prisma.importHistory.findMany).toHaveBeenCalledWith({
      take: 100,
      orderBy: { uploadedAt: 'desc' },
    });
    expect(history[0]).toMatchObject({
      importId: 'import-1',
      status: 'completed',
      uploadedBy: 'u1',
      eventId: 'evt-import-1',
    });
  });

  it('uses the persisted import history as a cursor-based event stream for affected modules', async () => {
    prisma.importHistory.findMany.mockResolvedValue([{
      id: 'import-1',
      module: 'warehouses',
      status: 'PARTIAL',
      successfulRows: 1,
      affectedModules: IMPORT_AFFECTED_MODULES.warehouses,
      completedAt: new Date('2026-11-20T12:01:00.000Z'),
    }]);

    const page = await service.getChanges('2026-11-20T12:00:00.000Z', 'import-0', 20);

    expect(prisma.importHistory.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: { in: ['COMPLETED', 'PARTIAL'] },
        successfulRows: { gt: 0 },
        OR: [
          { completedAt: { gt: new Date('2026-11-20T12:00:00.000Z') } },
          { completedAt: new Date('2026-11-20T12:00:00.000Z'), id: { gt: 'import-0' } },
        ],
      }),
      orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
      take: 21,
    }));
    expect(page).toMatchObject({
      events: [{
        eventId: 'evt-import-1',
        status: 'partial',
        affectedModules: ['warehouses', 'locations', 'inventory', 'orders', 'stock-audits', 'replenishment', 'reports', 'dashboard'],
      }],
      cursor: { completedAt: '2026-11-20T12:01:00.000Z', importId: 'import-1' },
      hasMore: false,
    });
  });

  it('returns an existing import result rather than applying the same file twice', async () => {
    const existing = {
      id: 'import-existing',
      module: 'warehouses',
      fileName: 'warehouses.csv',
      totalRows: 1,
      successfulRows: 1,
      failedRows: 0,
      status: 'COMPLETED',
      errors: [],
      affectedModules: ['warehouses', 'locations'],
      completedAt: new Date('2026-11-20T12:01:00.000Z'),
    };
    prisma.importHistory.findUnique.mockResolvedValue(existing);
    const csv = 'code,name,address\nWH-1,Main,\n';

    const result = await service.processCsv(
      { originalname: 'warehouses.csv', buffer: Buffer.from(csv) },
      'warehouses',
      'u1',
    );

    expect(result).toMatchObject({ importId: 'import-existing', status: 'completed', successfulRows: 1 });
    expect(prisma.importHistory.create).not.toHaveBeenCalled();
    expect(tx.warehouse.findUnique).not.toHaveBeenCalled();
  });

  it('claims and retries an identical import only when the prior attempt failed without committed rows', async () => {
    prisma.importHistory.findUnique.mockResolvedValue({
      id: 'import-failed',
      module: 'warehouses',
      fileName: 'warehouses.csv',
      totalRows: 1,
      successfulRows: 0,
      failedRows: 1,
      status: 'FAILED',
      errors: [{ row: 2, message: 'Temporary failure' }],
      affectedModules: [],
      completedAt: new Date('2026-11-20T12:01:00.000Z'),
    });
    prisma.importHistory.updateMany.mockResolvedValue({ count: 1 });
    const result = await service.processCsv(
      { originalname: 'warehouses.csv', buffer: Buffer.from('code,name\nWH-RETRY,Retry Warehouse\n') },
      'warehouses',
      'u1',
    );

    expect(prisma.importHistory.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: expect.any(String), status: 'FAILED', successfulRows: 0 },
      data: expect.objectContaining({ status: 'PROCESSING', failedRows: 0 }),
    }));
    expect(prisma.warehouse.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ code: 'WH-RETRY', name: 'Retry Warehouse' }),
    }));
    expect(result.status).toBe('completed');
  });

  it('publishes the affected modules for partial imports after successful rows are committed', async () => {
    prisma.warehouse.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'w1' });
    const csv = [
      'code,name,address',
      'WH-1,Main Warehouse,',
      'WH-1,Duplicate Warehouse,',
    ].join('\n');

    const result = await service.processCsv(
      { originalname: 'warehouses.csv', buffer: Buffer.from(csv) },
      'warehouses',
      'u1',
    );

    expect(result).toMatchObject({
      status: 'partial',
      successfulRows: 1,
      failedRows: 1,
      affectedModules: IMPORT_AFFECTED_MODULES.warehouses,
    });
    expect(prisma.importHistory.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'PARTIAL', successfulRows: 1 }),
    }));
  });

  it('recovers a concurrent duplicate-upload race using the single persisted import result', async () => {
    const existing = {
      id: 'import-existing',
      module: 'warehouses',
      fileName: 'warehouses.csv',
      totalRows: 1,
      successfulRows: 1,
      failedRows: 0,
      status: 'COMPLETED',
      errors: [],
      affectedModules: ['warehouses', 'locations'],
      completedAt: new Date('2026-11-20T12:01:00.000Z'),
    };
    prisma.importHistory.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(existing);
    prisma.importHistory.create.mockRejectedValueOnce({ code: 'P2002' });

    const result = await service.processCsv(
      { originalname: 'warehouses.csv', buffer: Buffer.from('code,name\nWH-1,Main Warehouse\n') },
      'warehouses',
      'u1',
    );

    expect(result.importId).toBe('import-existing');
    expect(prisma.warehouse.create).not.toHaveBeenCalled();
  });

  it('does not advertise synchronization for an import with no successful rows', async () => {
    const result = await service.processCsv(
      { originalname: 'unsupported.csv', buffer: Buffer.from('code,name\nx,y\n') },
      'unsupported-module',
      'u1',
    );

    expect(result.status).toBe('failed');
    expect(result.successfulRows).toBe(0);
    expect(result.affectedModules).toEqual([]);
    expect(prisma.importHistory.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ affectedModules: [] }),
    }));
  });

  it('rejects negative outbound stock movement imports', async () => {
    tx.inventory.findUnique.mockResolvedValue({ id: 'i1', quantity: '1', reserved: '0' });
    const csv = [
      'id,item_id,movement_type,from_bin_id,to_bin_id,quantity,operator_code,moved_at',
      'move-1,SKU-1,pick,LOC-1,,2,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('failed');
    expect(result.failedRows).toBe(1);
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('updates inventory for inbound movement imports transactionally', async () => {
    const csv = [
      'id,item_id,movement_type,from_bin_id,to_bin_id,quantity,operator_code,moved_at',
      'move-2,SKU-1,receipt,,LOC-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('completed');
    expect(tx.inventory.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { quantity: { increment: expect.anything() } },
    }));
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
  });

  it('imports replenishment between bins as a transfer', async () => {
    tx.warehouseLocation.findUnique
      .mockResolvedValueOnce({ id: 'from-bin', warehouseId: 'w1', isActive: true })
      .mockResolvedValueOnce({ id: 'to-bin', warehouseId: 'w1', isActive: true });
    const csv = [
      'id,item_id,movement_type,fromWarehouseCode,from_bin_id,toWarehouseCode,to_bin_id,quantity,operator_code,moved_at',
      'move-replenishment,SKU-1,replenishment,WH-1,FROM-1,WH-1,TO-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');

    const result = await service.processCsv(
      { originalname: 'movements.csv', buffer: Buffer.from(csv) },
      'stock-movements',
      'u1',
    );

    expect(result.status).toBe('completed');
    expect(tx.inventory.updateMany.mock.calls[0][0].data.quantity.decrement.toString()).toBe('3');
    expect(tx.inventory.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { productId_locationId: { productId: 'p1', locationId: 'to-bin' } },
    }));
    expect(tx.stockMovement.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        type: 'TRANSFER',
        fromLocationId: 'from-bin',
        toLocationId: 'to-bin',
      }),
    }));
  });

  it('keeps replenishment without a source bin as inbound', async () => {
    const csv = [
      'id,item_id,movement_type,warehouseCode,from_bin_id,to_bin_id,quantity,operator_code,moved_at',
      'move-replenishment-inbound,SKU-1,replenishment,,,LOC-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');

    const result = await service.processCsv(
      { originalname: 'movements.csv', buffer: Buffer.from(csv) },
      'stock-movements',
      'u1',
    );

    expect(result.status).toBe('completed');
    expect(tx.inventory.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'INBOUND', fromLocationId: null, toLocationId: 'l1' }),
    }));
  });

  it('does not increment inventory again when the same inventory row is retried', async () => {
    tx.stockMovement.findUnique.mockResolvedValue({
      id: 'm-existing',
      operationKey: 'existing',
      productId: 'p1',
      warehouseId: 'w1',
      toLocationId: 'l1',
      type: 'ADJUSTMENT',
      quantity: '5',
      note: 'Opening correction',
    });
    const csv = [
      'sku,warehouseCode,locationCode,quantity,reason',
      'SKU-1,WH-1,LOC-1,5,Opening correction',
    ].join('\n');
    const file = { originalname: 'inventory.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'inventory', 'u1');

    expect(result.status).toBe('completed');
    expect(result.successfulRows).toBe(1);
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('rejects an inventory import retry when the payload differs', async () => {
    tx.stockMovement.findUnique.mockResolvedValue({
      id: 'm-existing',
      operationKey: 'existing',
      productId: 'p1',
      warehouseId: 'w1',
      toLocationId: 'l1',
      type: 'ADJUSTMENT',
      quantity: '5',
      note: 'Opening correction',
    });
    const csv = [
      'sku,warehouseCode,locationCode,quantity,reason',
      'SKU-1,WH-1,LOC-1,6,Opening correction',
    ].join('\n');
    const file = { originalname: 'inventory.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'inventory', 'u1');

    expect(result.status).toBe('failed');
    expect(result.errors[0].message).toContain('Idempotency conflict');
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('retries a serializable transaction conflict for an inbound movement', async () => {
    prisma.$transaction
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));
    const csv = [
      'id,item_id,movement_type,from_bin_id,to_bin_id,quantity,operator_code,moved_at',
      'move-3,SKU-1,receipt,,LOC-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('completed');
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(tx.inventory.upsert).toHaveBeenCalledOnce();
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
  });

  it('rejects ambiguous legacy location codes across warehouses', async () => {
    tx.warehouseLocation.findMany.mockResolvedValue([
      { id: 'l1', warehouseId: 'w1' },
      { id: 'l2', warehouseId: 'w2' },
    ]);
    const csv = [
      'id,item_id,movement_type,from_bin_id,to_bin_id,quantity,operator_code,moved_at',
      'move-4,SKU-1,receipt,,LOC-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('failed');
    expect(result.errors[0].message).toContain('Ambiguous');
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
  });

  it('accepts the correct warehouse and location combination', async () => {
    tx.warehouse.findUnique.mockResolvedValue({ id: 'w1', code: 'WH-1' });
    tx.warehouseLocation.findUnique.mockResolvedValue({ id: 'l1', warehouseId: 'w1', isActive: true });
    const csv = [
      'id,item_id,movement_type,warehouseCode,to_bin_id,quantity,operator_code,moved_at',
      'move-5,SKU-1,receipt,WH-1,LOC-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('completed');
    expect(tx.warehouseLocation.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { warehouseId_code: { warehouseId: 'w1', code: 'LOC-1' } },
    }));
  });

  it('rejects a location that belongs to another warehouse', async () => {
    tx.warehouse.findUnique.mockResolvedValue({ id: 'w2', code: 'WH-2' });
    tx.warehouseLocation.findUnique.mockResolvedValue(null);
    const csv = [
      'id,item_id,movement_type,fromWarehouseCode,from_bin_id,quantity,operator_code,moved_at',
      'move-6,SKU-1,pick,WH-2,LOC-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('failed');
    expect(result.errors[0].message).toContain('not found');
  });

  it('rejects missing warehouse-aware locations', async () => {
    tx.warehouse.findUnique.mockResolvedValue({ id: 'w1', code: 'WH-1' });
    tx.warehouseLocation.findUnique.mockResolvedValue(null);
    const csv = [
      'id,item_id,movement_type,warehouseCode,to_bin_id,quantity,operator_code,moved_at',
      'move-7,SKU-1,receipt,WH-1,MISSING,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('failed');
    expect(result.errors[0].message).toContain('not found');
  });

  it('rejects transfer locations across two warehouses', async () => {
    tx.warehouseLocation.findUnique.mockImplementation(({ where }: {
      where: { warehouseId_code: { warehouseId: string; code: string } };
    }) => {
      const warehouseId = where.warehouseId_code.warehouseId;
      const code = where.warehouseId_code.code;
      return Promise.resolve({
        id: code === 'FROM-1' ? 'l1' : 'l2',
        warehouseId,
        isActive: true,
      });
    });
    tx.warehouse.findUnique.mockImplementation(({ where }: { where: { code: string } }) =>
      Promise.resolve(where.code === 'WH-1'
        ? { id: 'w1', code: 'WH-1' }
        : { id: 'w2', code: 'WH-2' }));
    const csv = [
      'id,item_id,movement_type,fromWarehouseCode,toWarehouseCode,from_bin_id,to_bin_id,quantity,operator_code,moved_at',
      'move-cross,SKU-1,transfer,WH-1,WH-2,FROM-1,TO-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('failed');
    expect(result.errors[0].message).toContain('same warehouse');
  });

  it('commits multiple valid inventory rows in one file transaction', async () => {
    const csv = [
      'sku,warehouseCode,locationCode,quantity,reason',
      'SKU-1,WH-1,LOC-1,2,Reason A',
      'SKU-1,WH-1,LOC-1,3,Reason B',
    ].join('\n');
    const file = { originalname: 'inventory.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'inventory', 'u1');

    expect(result.status).toBe('completed');
    expect(result.successfulRows).toBe(2);
    expect(tx.inventory.upsert).toHaveBeenCalledTimes(2);
    expect(tx.stockMovement.create).toHaveBeenCalledTimes(2);
  });

  it('rolls back earlier rows when a later inventory row is invalid', async () => {
    prisma.$transaction.mockImplementationOnce(async (callback: (client: typeof tx) => unknown) => {
      try {
        return await callback(tx);
      } catch (error) {
        tx.inventory.upsert.mockClear();
        tx.stockMovement.create.mockClear();
        throw error;
      }
    });
    tx.product.findFirst
      .mockResolvedValueOnce({ id: 'p1', isActive: true })
      .mockResolvedValueOnce(null);
    const csv = [
      'sku,warehouseCode,locationCode,quantity,reason',
      'SKU-1,WH-1,LOC-1,2,Reason A',
      'MISSING,WH-1,LOC-1,3,Reason B',
    ].join('\n');
    const file = { originalname: 'inventory.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'inventory', 'u1');

    expect(result.status).toBe('failed');
    expect(result.successfulRows).toBe(0);
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it.each([
    ['quantity', { quantity: '9' }],
    ['product', { productId: 'p2' }],
    ['warehouse', { warehouseId: 'w2' }],
    ['location', { toLocationId: 'l2' }],
    ['movement type', { type: 'OUTBOUND' }],
  ])('rejects external movement ID replay with a different %s', async (_field, override) => {
    tx.stockMovement.findUnique.mockResolvedValue({
      id: 'm-existing',
      operationKey: 'MOV-move-8',
      productId: 'p1',
      warehouseId: 'w1',
      fromLocationId: null,
      toLocationId: 'l1',
      type: 'INBOUND',
      quantity: '3',
      reference: 'admin',
      createdAt: new Date('2026-12-10T00:00:00.000Z'),
      ...override,
    });
    const csv = [
      'id,item_id,movement_type,warehouseCode,to_bin_id,quantity,operator_code,moved_at',
      'move-8,SKU-1,receipt,WH-1,LOC-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('failed');
    expect(result.errors[0].message).toContain('Idempotency conflict');
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it.each([
    '2026-12-10T00:00:00Z',
    '2026-12-10T05:30:00.123+05:30',
    '2026-12-10T00:00:00.123456Z',
  ])('accepts a valid ISO 8601 moved_at timestamp: %s', async (timestamp) => {
    const csv = [
      'id,item_id,movement_type,warehouseCode,to_bin_id,quantity,operator_code,moved_at',
      `move-valid-time,SKU-1,receipt,WH-1,LOC-1,3,admin,${timestamp}`,
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('completed');
    expect(tx.inventory.upsert).toHaveBeenCalledOnce();
    expect(tx.stockMovement.create).toHaveBeenCalledOnce();
  });

  it.each([
    '12/10/2026 00:00:00',
    '2026-12-10',
    '2026-12-10T00:00:00',
    '2026-02-30T00:00:00Z',
    '2026-12-10T24:00:00Z',
    '2026-12-10T00:00:00+25:00',
  ])('rejects invalid or ambiguous moved_at timestamp: %s', async (timestamp) => {
    const csv = [
      'id,item_id,movement_type,warehouseCode,to_bin_id,quantity,operator_code,moved_at',
      `move-invalid-time,SKU-1,receipt,WH-1,LOC-1,3,admin,${timestamp}`,
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('failed');
    expect(result.errors[0].message).toContain('moved_at');
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('normalizes equivalent ISO timestamp representations for idempotency', async () => {
    tx.stockMovement.findUnique.mockResolvedValue({
      id: 'm-existing',
      operationKey: 'MOV-move-time',
      productId: 'p1',
      warehouseId: 'w1',
      fromLocationId: null,
      toLocationId: 'l1',
      type: 'INBOUND',
      quantity: '3',
      reference: 'admin',
      createdAt: new Date('2026-12-10T00:00:00.000Z'),
    });
    const csv = [
      'id,item_id,movement_type,warehouseCode,to_bin_id,quantity,operator_code,moved_at',
      'move-time,SKU-1,receipt,WH-1,LOC-1,3,admin,2026-12-10T05:30:00.000+05:30',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('completed');
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('accepts an external movement ID replay with identical payload', async () => {
    tx.stockMovement.findUnique.mockResolvedValue({
      id: 'm-existing',
      operationKey: 'MOV-move-9',
      productId: 'p1',
      warehouseId: 'w1',
      fromLocationId: null,
      toLocationId: 'l1',
      type: 'INBOUND',
      quantity: '3',
      reference: 'admin',
      createdAt: new Date('2026-12-10T00:00:00.000Z'),
    });
    const csv = [
      'id,item_id,movement_type,warehouseCode,to_bin_id,quantity,operator_code,moved_at',
      'move-9,SKU-1,receipt,WH-1,LOC-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('completed');
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it('handles concurrent duplicate external movement requests without double increment', async () => {
    const existing = {
      id: 'm-existing',
      operationKey: 'MOV-move-10',
      productId: 'p1',
      warehouseId: 'w1',
      fromLocationId: null,
      toLocationId: 'l1',
      type: 'INBOUND',
      quantity: '3',
      reference: 'admin',
      createdAt: new Date('2026-12-10T00:00:00.000Z'),
    };
    prisma.$transaction
      .mockRejectedValueOnce({ code: 'P2002' })
      .mockImplementation((callback: (client: typeof tx) => unknown) => callback(tx));
    tx.stockMovement.findUnique.mockResolvedValue(existing);
    const csv = [
      'id,item_id,movement_type,warehouseCode,to_bin_id,quantity,operator_code,moved_at',
      'move-10,SKU-1,receipt,WH-1,LOC-1,3,admin,2026-12-10T00:00:00Z',
    ].join('\n');
    const file = { originalname: 'movements.csv', buffer: Buffer.from(csv) };

    const result = await service.processCsv(file, 'stock-movements', 'u1');

    expect(result.status).toBe('completed');
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(tx.inventory.upsert).not.toHaveBeenCalled();
  });
});
