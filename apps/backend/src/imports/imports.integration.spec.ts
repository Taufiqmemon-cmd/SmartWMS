import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { ImportsService } from './imports.service.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
let safeTestDatabase = false;
if (testDatabaseUrl) {
  try {
    const url = new URL(testDatabaseUrl);
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    safeTestDatabase =
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      /test|integration/i.test(databaseName);
  } catch {
    safeTestDatabase = false;
  }
  if (!safeTestDatabase) {
    throw new Error('TEST_DATABASE_URL must target a local database with test or integration in its name');
  }
}

const databaseDescribe = safeTestDatabase ? describe : describe.skip;

databaseDescribe('ImportsService PostgreSQL integration', () => {
  let prisma: PrismaService;
  let imports: ImportsService;
  let userId: string;
  let productId: string;
  let warehouseId: string;
  let sku: string;
  let warehouseCode: string;
  let locationCode: string;
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    prisma = new PrismaService();
    await prisma.$connect();
    imports = new ImportsService(prisma);
  });

  beforeEach(async () => {
    const suffix = randomUUID();
    sku = `TEST-${suffix}`;
    warehouseCode = `TEST-${suffix}`;
    locationCode = `BIN-${suffix}`;

    const user = await prisma.user.create({
      data: {
        name: 'Isolated import test user',
        email: `${suffix}@example.test`,
        passwordHash: 'not-used-by-import-test',
      },
    });
    const product = await prisma.product.create({
      data: { sku, name: 'Isolated import test product' },
    });
    const warehouse = await prisma.warehouse.create({
      data: { code: warehouseCode, name: 'Isolated import test warehouse' },
    });
    await prisma.warehouseLocation.create({
      data: { warehouseId: warehouse.id, code: locationCode },
    });

    userId = user.id;
    productId = product.id;
    warehouseId = warehouse.id;
  });

  afterEach(async () => {
    await prisma.stockMovement.deleteMany({ where: { productId } });
    await prisma.inventory.deleteMany({ where: { productId } });
    await prisma.importHistory.deleteMany({ where: { uploadedById: userId } });
    await prisma.warehouseLocation.deleteMany({ where: { warehouseId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.warehouse.deleteMany({ where: { id: warehouseId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
  });

  function inventoryFile(lines: string[]) {
    return {
      originalname: 'isolated-inventory.csv',
      buffer: Buffer.from([
        'sku,warehouseCode,locationCode,quantity,reason',
        ...lines,
      ].join('\n')),
    };
  }

  it('rolls back earlier inventory and movement writes when a later row fails', async () => {
    const result = await imports.processCsv(inventoryFile([
      `${sku},${warehouseCode},${locationCode},4,First row`,
      `MISSING-${randomUUID()},${warehouseCode},${locationCode},3,Invalid row`,
    ]), 'inventory', userId);

    expect(result.status).toBe('failed');
    expect(result.successfulRows).toBe(0);
    expect(await prisma.inventory.count({ where: { productId } })).toBe(0);
    expect(await prisma.stockMovement.count({ where: { productId } })).toBe(0);
    expect(await prisma.importHistory.findUnique({ where: { id: result.importId } })).toMatchObject({
      status: 'FAILED',
      successfulRows: 0,
      failedRows: 1,
    });
  });

  it('persists import history and does not apply the same file twice', async () => {
    const file = inventoryFile([`${sku},${warehouseCode},${locationCode},4,Same file`]);
    const first = await imports.processCsv(file, 'inventory', userId);
    const retry = await imports.processCsv(file, 'inventory', userId);

    expect(first.status).toBe('completed');
    expect(retry.status).toBe('completed');
    const inventory = await prisma.inventory.findFirstOrThrow({ where: { productId } });
    expect(inventory.quantity.toString()).toBe('4');
    expect(await prisma.stockMovement.count({ where: { productId } })).toBe(1);
    expect(await prisma.importHistory.count({ where: { uploadedById: userId } })).toBe(2);
  });

  it('serializes concurrent retries without duplicating inventory or movements', async () => {
    const file = inventoryFile([`${sku},${warehouseCode},${locationCode},6,Concurrent retry`]);
    const results = await Promise.all([
      imports.processCsv(file, 'inventory', userId),
      imports.processCsv(file, 'inventory', userId),
    ]);

    expect(results.every((result) => result.status === 'completed')).toBe(true);
    const inventory = await prisma.inventory.findFirstOrThrow({ where: { productId } });
    expect(inventory.quantity.toString()).toBe('6');
    expect(await prisma.stockMovement.count({ where: { productId } })).toBe(1);
  });
});
