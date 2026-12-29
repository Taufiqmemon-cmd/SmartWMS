import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import {
  getImportFieldDefinitions,
  ImportMapping,
  mapImportRow,
  suggestImportMapping,
} from './import-mapping.js';

const MAX_STOCK_IMPORT_ROWS = 1000;

export interface ImportResult {
  importId: string;
  module: string;
  fileName: string;
  totalRows: number;
  successfulRows: number;
  failedRows: number;
  status: 'completed' | 'partial' | 'failed';
  errors: Array<{ row: number; message: string }>;
  affectedModules: string[];
  eventId: string;
  completedAt: string;
}

export interface ImportHistoryEntry extends Omit<ImportResult, 'status' | 'completedAt'> {
  status: ImportResult['status'] | 'processing';
  completedAt: string | null;
  uploadedBy: string | null;
  uploadedAt: string;
}

export interface ImportChange {
  eventId: string;
  importId: string;
  module: string;
  status: 'completed' | 'partial';
  affectedModules: string[];
  completedAt: string;
}

export interface ImportChangesPage {
  events: ImportChange[];
  cursor: { completedAt: string; importId: string };
  hasMore: boolean;
}

export interface ImportOptions {
  mapping?: ImportMapping;
  warehouseId?: string;
}

export interface ImportPreview {
  module: string;
  fileName: string;
  totalRows: number;
  headers: string[];
  fields: ReturnType<typeof getImportFieldDefinitions>;
  mapping: ImportMapping;
  suggestions: ReturnType<typeof suggestImportMapping>['suggestions'];
  sampleRows: Array<Record<string, string>>;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  errors: Array<{ row: number; message: string }>;
  errorsTruncated: boolean;
  warehouseCodes: string[];
  unknownWarehouses: Array<{ value: string; rows: number[]; reason: string }>;
}

export const IMPORT_AFFECTED_MODULES: Readonly<Record<string, readonly string[]>> = {
  products: ['products', 'inventory', 'orders', 'replenishment', 'reports', 'dashboard'],
  warehouses: ['warehouses', 'locations', 'inventory', 'orders', 'stock-audits', 'replenishment', 'reports', 'dashboard'],
  locations: ['warehouses', 'locations', 'inventory', 'orders', 'shipments', 'stock-audits'],
  suppliers: ['suppliers', 'orders', 'replenishment'],
  customers: ['orders'],
  inventory: ['warehouses', 'products', 'locations', 'inventory', 'replenishment', 'reports', 'dashboard'],
  'stock-movements': ['warehouses', 'products', 'locations', 'inventory', 'replenishment', 'reports', 'dashboard'],
};

class ImportRowError extends Error {
  constructor(public readonly row: number, message: string) {
    super(message);
  }
}

@Injectable()
export class ImportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getWarehouses(): Promise<Array<{ id: string; code: string; name: string }>> {
    return this.prisma.warehouse.findMany({
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });
  }

  async getMappingProfile(module: string, warehouseId?: string): Promise<ImportMapping> {
    this.assertSupportedModule(module);
    const profile = await this.prisma.systemSetting.findUnique({
      where: { id: this.mappingProfileId(module, warehouseId) },
      select: { value: true },
    });
    if (!profile || !profile.value || typeof profile.value !== 'object' || Array.isArray(profile.value)) return {};
    const stored = profile.value as Record<string, unknown>;
    if (!stored.mapping || typeof stored.mapping !== 'object' || Array.isArray(stored.mapping)) return {};
    return Object.fromEntries(
      Object.entries(stored.mapping).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
  }

  async saveMappingProfile(module: string, warehouseId: string | undefined, mapping: ImportMapping): Promise<ImportMapping> {
    this.assertSupportedModule(module);
    const fields = new Set(getImportFieldDefinitions(module).map((field) => field.key));
    for (const [field, header] of Object.entries(mapping)) {
      if (!fields.has(field)) throw new BadRequestException(`Unsupported mapping field: ${field}`);
      if (typeof header !== 'string' || !header.trim() || header.length > 200) {
        throw new BadRequestException(`A valid source column is required for ${field}`);
      }
    }

    const id = this.mappingProfileId(module, warehouseId);
    const value = { module, warehouseId: warehouseId ?? null, mapping } satisfies Prisma.InputJsonObject;
    await this.prisma.systemSetting.upsert({
      where: { id },
      create: { id, value },
      update: { value },
    });
    return mapping;
  }

  private assertSupportedModule(module: string): void {
    try {
      getImportFieldDefinitions(module);
    } catch {
      throw new BadRequestException(`Unsupported import module: ${module}`);
    }
  }

  private mappingProfileId(module: string, warehouseId?: string): string {
    return `import-mapping:${module}:${warehouseId || 'default'}`;
  }

  private async resolveDefaultWarehouse(warehouseId?: string): Promise<{ id: string; code: string; name: string } | null> {
    if (!warehouseId) return null;
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id: warehouseId },
      select: { id: true, code: true, name: true },
    });
    if (!warehouse) throw new BadRequestException('The selected default warehouse does not exist');
    return warehouse;
  }

  private getMappingPlan(module: string, headers: string[], mapping?: ImportMapping) {
    if (Object.prototype.hasOwnProperty.call(IMPORT_AFFECTED_MODULES, module)) {
      try {
        return suggestImportMapping(module, headers, mapping);
      } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Unable to map CSV columns');
      }
    }
    if (mapping) throw new BadRequestException(`Unsupported import module: ${module}`);
    return {
      mapping: Object.fromEntries(headers.map((header) => [header, header])),
      suggestions: [],
    };
  }

  private applyDefaultWarehouse(record: Record<string, string>, warehouseCode?: string): void {
    if (warehouseCode && !record.warehouseCode && !record.warehouseId) {
      record.warehouseCode = warehouseCode;
    }
  }

  private async resolveWarehouseReferences(
    record: Record<string, string>,
    warehouseLookup: Pick<Prisma.TransactionClient, 'warehouse'>,
  ): Promise<void> {
    const referencePairs: Array<[string, string, string]> = [
      ['warehouseId', 'warehouseCode', 'Warehouse'],
      ['fromWarehouseId', 'fromWarehouseCode', 'Source warehouse'],
      ['toWarehouseId', 'toWarehouseCode', 'Destination warehouse'],
    ];
    for (const [idField, codeField, label] of referencePairs) {
      const id = record[idField]?.trim();
      if (!id) continue;
      const warehouse = await warehouseLookup.warehouse.findUnique({
        where: { id },
        select: { id: true, code: true },
      });
      if (!warehouse) throw new Error(`${label} identifier "${id}" was not found`);
      if (record[codeField]?.trim() && record[codeField].trim() !== warehouse.code) {
        throw new Error(`${label} code and identifier refer to different warehouses`);
      }
      record[codeField] = warehouse.code;
      delete record[idField];
    }
    for (const field of ['warehouseCode', 'fromWarehouseCode', 'toWarehouseCode']) {
      if (record[field]) record[field] = record[field].trim();
    }
  }

  private validateHeaders(headers: string[]): void {
    if (headers.some((header) => !header)) throw new BadRequestException('CSV headers cannot be empty');
    const normalizedHeaders = headers.map((header) => header.toLowerCase());
    if (new Set(normalizedHeaders).size !== headers.length) throw new BadRequestException('CSV headers must be unique');
  }

  private validateRowWidths(headers: string[], dataRows: string[][]): void {
    for (let index = 0; index < dataRows.length; index++) {
      if (dataRows[index].length !== headers.length) {
        throw new BadRequestException(`CSV row ${index + 2} has ${dataRows[index].length} columns; expected ${headers.length}`);
      }
    }
  }

  async previewCsv(file: any, module: string, options: ImportOptions = {}): Promise<ImportPreview> {
    if (!file?.buffer || !Buffer.isBuffer(file.buffer)) throw new BadRequestException('The uploaded CSV file is unavailable');
    let csvRows: string[][];
    try {
      csvRows = this.parseCsv(file.buffer.toString('utf-8').replace(/^\uFEFF/, ''));
    } catch (error) {
      throw error;
    }
    if (csvRows.length < 2) throw new BadRequestException('CSV must include a header and at least one data row');

    const headers = csvRows[0].map((header) => header.trim());
    this.validateHeaders(headers);
    const dataRows = csvRows.slice(1);
    this.validateRowWidths(headers, dataRows);
    if ((module === 'inventory' || module === 'stock-movements') && dataRows.length > MAX_STOCK_IMPORT_ROWS) {
      throw new BadRequestException(`Stock-related CSV files cannot exceed ${MAX_STOCK_IMPORT_ROWS} data rows`);
    }

    let plan: ReturnType<typeof suggestImportMapping>;
    try {
      plan = suggestImportMapping(module, headers, options.mapping);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Unable to map CSV columns');
    }
    const fields = getImportFieldDefinitions(module);
    const defaultWarehouse = await this.resolveDefaultWarehouse(options.warehouseId);
    const records = dataRows.map((values) => {
      const record = mapImportRow(headers, values, plan.mapping);
      this.applyDefaultWarehouse(record, defaultWarehouse?.code);
      return record;
    });

    const errors: Array<{ row: number; message: string }> = [];
    let totalErrors = 0;
    let duplicateRows = 0;
    const invalidRowNumbers = new Set<number>();
    const duplicateKeys = new Set<string>();
    const warehouseProblemRows = new Map<string, number[]>();
    const addError = (row: number, message: string) => {
      totalErrors++;
      invalidRowNumbers.add(row);
      if (errors.length < 100) errors.push({ row, message });
    };

    for (const field of fields.filter((item) => item.required)) {
      const warehouseColumnMapped = Boolean(plan.mapping.warehouseCode || plan.mapping.warehouseId || defaultWarehouse);
      if (!plan.mapping[field.key] && !(field.key === 'warehouseCode' && warehouseColumnMapped)) {
        addError(1, `Required column "${field.label}" is not mapped`);
      }
    }

    const duplicateKeyFields: Record<string, string[]> = {
      products: ['sku'],
      warehouses: ['code'],
      locations: ['warehouseCode', 'code'],
      suppliers: ['code'],
      customers: ['code'],
      inventory: ['sku', 'warehouseCode', 'warehouseId', 'locationCode'],
      'stock-movements': ['id'],
    };
    const warehouseFields = module === 'stock-movements'
      ? ['warehouseCode', 'warehouseId', 'fromWarehouseCode', 'fromWarehouseId', 'toWarehouseCode', 'toWarehouseId']
      : ['warehouseCode', 'warehouseId'];

    records.forEach((record, index) => {
      const row = index + 2;
      for (const field of fields.filter((item) => item.required)) {
        if (field.key === 'warehouseCode' && (defaultWarehouse || record.warehouseId) && !record.warehouseCode) continue;
        if (!record[field.key]?.trim()) addError(row, `${field.label} is required`);
      }

      const quantity = record.quantity;
      if (quantity !== undefined && quantity !== '') {
        const parsed = Number(quantity);
        if (!Number.isFinite(parsed) || parsed <= 0) addError(row, 'Quantity must be a valid number greater than zero');
      }
      for (const field of ['costPrice', 'sellingPrice', 'minimumStock', 'maximumStock', 'capacity']) {
        const value = record[field];
        if (value !== undefined && value !== '') {
          const parsed = Number(value);
          if (!Number.isFinite(parsed) || parsed < 0) addError(row, `${field} must be a valid non-negative number`);
        }
      }
      if (record.moved_at) {
        try {
          this.parseIso8601Timestamp(record.moved_at);
        } catch (error) {
          addError(row, error instanceof Error ? error.message : 'Movement date is invalid');
        }
      }

      const identityFields = duplicateKeyFields[module] ?? [];
      const identityParts = identityFields.map((field) => record[field]?.trim().toLowerCase() ?? '');
      if (identityParts.some(Boolean)) {
        const key = identityParts.join('\0');
        if (duplicateKeys.has(key)) {
          duplicateRows++;
          addError(row, 'Duplicate record key appears more than once in this CSV');
        }
        duplicateKeys.add(key);
      }

      for (const field of warehouseFields) {
        const value = record[field]?.trim();
        if (!value) continue;
        if (field === 'warehouseCode' && defaultWarehouse?.code === value) continue;
        if (!warehouseProblemRows.has(value)) warehouseProblemRows.set(value, []);
        warehouseProblemRows.get(value)?.push(row);
      }
    });

    const referencedWarehouses = [...warehouseProblemRows.keys()];
    const warehouseRecords = referencedWarehouses.length
      ? await this.prisma.warehouse.findMany({
          where: {
            OR: [
              { code: { in: referencedWarehouses } },
              { id: { in: referencedWarehouses } },
            ],
          },
          select: { id: true, code: true, name: true },
        })
      : [];
    const unknownWarehouses: ImportPreview['unknownWarehouses'] = [];
    const matchedWarehouseValues = new Set<string>();
    for (const warehouse of warehouseRecords) {
      matchedWarehouseValues.add(warehouse.id);
      matchedWarehouseValues.add(warehouse.code);
    }
    for (const [value, rows] of warehouseProblemRows) {
      if (matchedWarehouseValues.has(value)) continue;
      const nameMatches = await this.prisma.warehouse.findMany({
        where: { name: { equals: value, mode: 'insensitive' } },
        select: { id: true },
        take: 2,
      });
      const reason = nameMatches.length > 1
        ? 'This name matches multiple warehouses; use a warehouse code or identifier'
        : nameMatches.length === 1
          ? 'This matches a warehouse name, not a code or identifier; map an explicit code or identifier'
          : 'No warehouse matches this code or identifier';
      unknownWarehouses.push({ value, rows, reason });
      for (const row of rows) addError(row, `Unknown warehouse "${value}": ${reason}`);
    }

    if (module === 'inventory') {
      await this.validateInventoryReferences(records, warehouseRecords, addError);
    }

    const existingDuplicateRows = await this.findExistingDuplicateRows(module, records, warehouseRecords);
    for (const row of existingDuplicateRows) {
      duplicateRows++;
      addError(row, 'This record key already exists in SmartWMS; existing records are never overwritten');
    }

    const warehouseCodes = [...new Set(records.flatMap((record) => warehouseFields
      .map((field) => record[field]?.trim())
      .filter((value): value is string => Boolean(value))
      .map((value) => warehouseRecords.find((warehouse) => warehouse.id === value)?.code ?? value)))].sort();
    const sampleRows = records.slice(0, 20).map((record) => ({ ...record }));
    return {
      module,
      fileName: file.originalname,
      totalRows: dataRows.length,
      headers,
      fields,
      mapping: plan.mapping,
      suggestions: plan.suggestions,
      sampleRows,
      validRows: invalidRowNumbers.has(1)
        ? 0
        : dataRows.length - [...invalidRowNumbers].filter((row) => row > 1).length,
      invalidRows: invalidRowNumbers.has(1)
        ? dataRows.length
        : [...invalidRowNumbers].filter((row) => row > 1).length,
      duplicateRows,
      errors,
      errorsTruncated: totalErrors > errors.length,
      warehouseCodes,
      unknownWarehouses,
    };
  }

  private async validateInventoryReferences(
    records: Record<string, string>[],
    warehouses: Array<{ id: string; code: string; name: string }>,
    addError: (row: number, message: string) => void,
  ): Promise<void> {
    const productSkus = [...new Set(records.map((record) => record.sku).filter(Boolean))];
    const activeSkus = new Set<string>();
    for (let offset = 0; offset < productSkus.length; offset += 500) {
      const products = await this.prisma.product.findMany({
        where: { sku: { in: productSkus.slice(offset, offset + 500) }, isActive: true },
        select: { sku: true },
      });
      for (const product of products) activeSkus.add(product.sku);
    }

    const warehouseIds = new Map<string, string>();
    for (const warehouse of warehouses) {
      warehouseIds.set(warehouse.code, warehouse.id);
      warehouseIds.set(warehouse.id, warehouse.id);
    }
    const pairs = records.flatMap((record, index) => {
      const reference = record.warehouseCode || record.warehouseId;
      const warehouseId = reference ? warehouseIds.get(reference) : undefined;
      return warehouseId && record.locationCode
        ? [{ warehouseId, code: record.locationCode, row: index + 2 }]
        : [];
    });
    const activeLocations = new Set<string>();
    for (let offset = 0; offset < pairs.length; offset += 300) {
      const chunk = pairs.slice(offset, offset + 300);
      const locations = await this.prisma.warehouseLocation.findMany({
        where: {
          OR: chunk.map(({ warehouseId, code }) => ({ warehouseId, code })),
          isActive: true,
        },
        select: { warehouseId: true, code: true },
      });
      for (const location of locations) activeLocations.add(`${location.warehouseId}\0${location.code}`);
    }

    records.forEach((record, index) => {
      const row = index + 2;
      if (record.sku && !activeSkus.has(record.sku)) {
        addError(row, `Active product with SKU "${record.sku}" was not found`);
      }
      const reference = record.warehouseCode || record.warehouseId;
      const warehouseId = reference ? warehouseIds.get(reference) : undefined;
      if (warehouseId && record.locationCode && !activeLocations.has(`${warehouseId}\0${record.locationCode}`)) {
        addError(row, `Active location "${record.locationCode}" was not found in the selected warehouse`);
      }
    });
  }

  private async findExistingDuplicateRows(
    module: string,
    records: Record<string, string>[],
    warehouses: Array<{ id: string; code: string; name: string }>,
  ): Promise<number[]> {
    const duplicateKeys = new Set<string>();
    const chunkSize = 500;
    const collect = async <T,>(
      values: string[],
      query: (chunk: string[]) => Promise<T[]>,
      getKey: (row: T) => string | null,
    ) => {
      for (let offset = 0; offset < values.length; offset += chunkSize) {
        const found = await query(values.slice(offset, offset + chunkSize));
        for (const row of found) {
          const value = getKey(row);
          if (value) duplicateKeys.add(value);
        }
      }
    };

    if (module === 'products') {
      const skus = [...new Set(records.map((record) => record.sku).filter(Boolean))];
      await collect(skus, (chunk) => this.prisma.product.findMany({
        where: { sku: { in: chunk } },
        select: { sku: true },
      }), (row) => row.sku);
    } else if (module === 'warehouses') {
      const codes = [...new Set(records.map((record) => record.code).filter(Boolean))];
      await collect(codes, (chunk) => this.prisma.warehouse.findMany({
        where: { code: { in: chunk } },
        select: { code: true },
      }), (row) => row.code);
    } else if (module === 'suppliers') {
      const codes = [...new Set(records.map((record) => record.code).filter(Boolean))];
      await collect(codes, (chunk) => this.prisma.supplier.findMany({
        where: { code: { in: chunk } },
        select: { code: true },
      }), (row) => row.code);
    } else if (module === 'customers') {
      const codes = [...new Set(records.map((record) => record.code).filter(Boolean))];
      await collect(codes, (chunk) => this.prisma.customer.findMany({
        where: { code: { in: chunk } },
        select: { code: true },
      }), (row) => row.code);
    } else if (module === 'locations') {
      const warehouseIds = new Map<string, string>();
      for (const warehouse of warehouses) {
        warehouseIds.set(warehouse.code, warehouse.id);
        warehouseIds.set(warehouse.id, warehouse.id);
      }
      const pairs = records.flatMap((record) => {
        const warehouseRef = record.warehouseCode || record.warehouseId;
        const warehouseId = warehouseRef ? warehouseIds.get(warehouseRef) : undefined;
        return warehouseId && record.code ? [{ warehouseId, code: record.code }] : [];
      });
      for (let offset = 0; offset < pairs.length; offset += 300) {
        const chunk = pairs.slice(offset, offset + 300);
        const found = await this.prisma.warehouseLocation.findMany({
          where: { OR: chunk },
          select: { warehouseId: true, code: true },
        });
        for (const row of found) duplicateKeys.add(`${row.warehouseId}\0${row.code}`);
      }
      return records.flatMap((record, index) => {
        const warehouseRef = record.warehouseCode || record.warehouseId;
        const warehouseId = warehouseRef ? warehouseIds.get(warehouseRef) : undefined;
        return warehouseId && duplicateKeys.has(`${warehouseId}\0${record.code}`) ? [index + 2] : [];
      });
    } else {
      return [];
    }

    const keyField = module === 'products' ? 'sku' : 'code';
    return records.flatMap((record, index) => {
      const key = record[keyField];
      return key && duplicateKeys.has(key) ? [index + 2] : [];
    });
  }

  async getHistory(limit: number): Promise<ImportHistoryEntry[]> {
    const safeLimit = Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.trunc(limit))) : 50;
    const records = await this.prisma.importHistory.findMany({
      take: safeLimit,
      orderBy: { uploadedAt: 'desc' },
    });
    return records.map((record) => ({
      importId: record.id,
      module: record.module,
      fileName: record.fileName,
      totalRows: record.totalRows,
      successfulRows: record.successfulRows,
      failedRows: record.failedRows,
      status: record.status === 'PROCESSING' ? 'processing' : record.status.toLowerCase() as ImportResult['status'],
      errors: Array.isArray(record.errors) ? record.errors as ImportResult['errors'] : [],
      affectedModules: Array.isArray(record.affectedModules) ? record.affectedModules as string[] : [],
      eventId: `evt-${record.id}`,
      completedAt: record.completedAt?.toISOString() ?? null,
      uploadedBy: record.uploadedById,
      uploadedAt: record.uploadedAt.toISOString(),
    }));
  }

  async getChanges(after: string | undefined, afterId: string | undefined, limit: number): Promise<ImportChangesPage> {
    const safeLimit = Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.trunc(limit))) : 100;
    const cursorDate = after ? new Date(after) : new Date(Date.now() - 30_000);
    if (Number.isNaN(cursorDate.getTime())) throw new BadRequestException('Import sync cursor must be a valid timestamp');

    const cursorId = after ? afterId ?? '' : '';
    if (cursorId.length > 100) throw new BadRequestException('Import sync cursor identifier is too long');
    const records = await this.prisma.importHistory.findMany({
      where: {
        status: { in: ['COMPLETED', 'PARTIAL'] },
        successfulRows: { gt: 0 },
        completedAt: { not: null },
        OR: [
          { completedAt: { gt: cursorDate } },
          { completedAt: cursorDate, id: { gt: cursorId } },
        ],
      },
      orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
      take: safeLimit + 1,
      select: {
        id: true,
        module: true,
        status: true,
        successfulRows: true,
        affectedModules: true,
        completedAt: true,
      },
    });

    const hasMore = records.length > safeLimit;
    const pageRecords = records.slice(0, safeLimit);
    const events = pageRecords.flatMap((record): ImportChange[] => {
      if (!record.completedAt || record.successfulRows < 1) return [];
      const affectedModules = Array.isArray(record.affectedModules)
        ? record.affectedModules.filter((item): item is string => typeof item === 'string')
        : [];
      if (!affectedModules.length) return [];
      return [{
        eventId: `evt-${record.id}`,
        importId: record.id,
        module: record.module,
        status: record.status === 'PARTIAL' ? 'partial' : 'completed',
        affectedModules,
        completedAt: record.completedAt.toISOString(),
      }];
    });
    const lastRecord = pageRecords[pageRecords.length - 1];
    return {
      events,
      cursor: lastRecord?.completedAt
        ? { completedAt: lastRecord.completedAt.toISOString(), importId: lastRecord.id }
        : { completedAt: cursorDate.toISOString(), importId: cursorId },
      hasMore,
    };
  }

  async getTemplate(module: string, res: any) {
    const templates: Record<string, { headers: string[]; example: string[]; instructions: string }> = {
      products: {
        headers: ['sku', 'name', 'barcode', 'category', 'brand', 'unit', 'costPrice', 'sellingPrice', 'minimumStock', 'maximumStock'],
        example: ['SKU-001', 'Sample Product', '123456789012', 'Electronics', 'BrandA', 'PCS', '10.50', '15.00', '5', '100'],
        instructions: 'Required: sku, name. Optional: barcode, category, brand, unit (default: PCS), costPrice, sellingPrice, minimumStock, maximumStock',
      },
      warehouses: {
        headers: ['code', 'name', 'address'],
        example: ['WH-001', 'Main Warehouse', '123 Main St'],
        instructions: 'Required: code, name. Optional: address',
      },
      locations: {
        headers: ['warehouseCode', 'code', 'name', 'type', 'zone', 'aisle', 'rack', 'shelf', 'bin', 'capacity'],
        example: ['WH-001', 'LOC-001', 'Storage Location 1', 'STORAGE', 'A', '1', '2', '3', '4', '100'],
        instructions: 'Required: warehouseCode, code. Optional: name, type (default: STORAGE), zone, aisle, rack, shelf, bin, capacity',
      },
      suppliers: {
        headers: ['code', 'name', 'contactPerson', 'email', 'phone', 'address', 'city', 'state', 'country', 'taxNumber', 'paymentTerms', 'notes'],
        example: ['SUP-001', 'Supplier A', 'John Doe', 'john@supplier.com', '+1234567890', '123 Supplier St', 'City', 'State', 'Country', 'TAX123', 'Net 30', 'Notes'],
        instructions: 'Required: code, name. Optional: contactPerson, email, phone, address, city, state, country, taxNumber, paymentTerms, notes',
      },
      customers: {
        headers: ['code', 'name', 'contactPerson', 'email', 'phone', 'address', 'city', 'state', 'country', 'taxNumber'],
        example: ['CUST-001', 'Customer A', 'Jane Doe', 'jane@customer.com', '+1234567890', '123 Customer St', 'City', 'State', 'Country', 'TAX456'],
        instructions: 'Required: code, name. Optional: contactPerson, email, phone, address, city, state, country, taxNumber',
      },
      'stock-movements': {
        headers: ['id', 'item_id', 'movement_type', 'warehouseCode', 'fromWarehouseCode', 'toWarehouseCode', 'from_bin_id', 'to_bin_id', 'quantity', 'operator_code', 'moved_at'],
        example: ['1', 'ITEM-001', 'receipt', 'WH-001', '', 'WH-001', '', 'BIN-001', '10', 'OP001', '2024-01-01T00:00:00Z'],
        instructions: 'Required: item_id, movement_type, quantity. Optional: id (idempotency), warehouseCode, fromWarehouseCode, toWarehouseCode, from_bin_id, to_bin_id, operator_code, moved_at. Legacy location-only files remain supported only when location codes are unique. Types: pick, receipt, replenishment, putaway, adjustment, transfer',
      },
      inventory: {
        headers: ['sku', 'warehouseCode', 'locationCode', 'quantity', 'reason'],
        example: ['SKU-001', 'WH-001', 'LOC-001', '100', 'Opening stock import'],
        instructions: 'Required: sku, warehouseCode, locationCode, quantity, reason. Quantity is an increase amount and must be greater than zero.',
      },
    };

    const template = templates[module];
    if (!template) {
      throw new BadRequestException(`No template available for module: ${module}`);
    }

    const csv = [template.headers.join(','), template.example.join(','), `# ${template.instructions}`].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${module}-template.csv"`);
    res.send(csv);
  }

  async processCsv(file: any, module: string, uploadedBy: string, options: ImportOptions = {}): Promise<ImportResult> {
    if (!file?.buffer || !Buffer.isBuffer(file.buffer)) throw new BadRequestException('The uploaded CSV file is unavailable');
    const content = file.buffer.toString('utf-8').replace(/^\uFEFF/, '');
    const csvRows = this.parseCsv(content);
    if (csvRows.length < 2) throw new BadRequestException('CSV must include a header and at least one data row');

    const headers = csvRows[0].map((header) => header.trim());
    this.validateHeaders(headers);
    const dataRows = csvRows.slice(1);
    if ((module === 'inventory' || module === 'stock-movements') && dataRows.length > MAX_STOCK_IMPORT_ROWS) {
      throw new BadRequestException(`Stock-related CSV files cannot exceed ${MAX_STOCK_IMPORT_ROWS} data rows`);
    }
    this.validateRowWidths(headers, dataRows);

    const mapping = this.getMappingPlan(module, headers, options.mapping).mapping;
    const defaultWarehouse = await this.resolveDefaultWarehouse(options.warehouseId);
    const records = dataRows.map((values) => {
      const record = mapImportRow(headers, values, mapping);
      this.applyDefaultWarehouse(record, defaultWarehouse?.code);
      return record;
    });

    const stableMapping = Object.fromEntries(
      Object.entries(mapping).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0),
    );
    const requestIdentity = `${module}\0${options.warehouseId ?? ''}\0${JSON.stringify(stableMapping)}\0${content}`;
    const importId = `import-${createHash('sha256').update(requestIdentity).digest('hex')}`;
    const fileHash = createHash('sha256').update(requestIdentity).digest('hex');
    const existing = await this.prisma.importHistory.findUnique({ where: { id: importId } });
    if (existing) {
      if (existing.status !== 'FAILED' || existing.successfulRows !== 0) {
        return this.resultFromHistory(existing);
      }
      const retryClaim = await this.prisma.importHistory.updateMany({
        where: { id: importId, status: 'FAILED', successfulRows: 0 },
        data: {
          status: 'PROCESSING',
          failedRows: 0,
          errors: [],
          affectedModules: [],
          completedAt: null,
        },
      });
      if (retryClaim.count !== 1) {
        const current = await this.prisma.importHistory.findUnique({ where: { id: importId } });
        if (current) return this.resultFromHistory(current);
        throw new ConflictException('The failed import could not be claimed for retry');
      }
    } else {
      try {
        await this.prisma.importHistory.create({
          data: {
            id: importId,
            module,
            fileName: file.originalname,
            totalRows: dataRows.length,
            uploadedById: uploadedBy,
          },
        });
      } catch (error) {
        if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 'P2002') throw error;
        const duplicate = await this.prisma.importHistory.findUnique({ where: { id: importId } });
        if (!duplicate) throw error;
        return this.resultFromHistory(duplicate);
      }
    }

    const errors: Array<{ row: number; message: string }> = [];
    let successCount = 0;
    const affectedModules = [...(IMPORT_AFFECTED_MODULES[module] || [])];

    if (module === 'inventory' || module === 'stock-movements') {
      try {
        await this.withSerializableRetry(async (tx) => {
          for (let index = 0; index < records.length; index++) {
            const record = { ...records[index] };
            const row = index + 2;
            try {
              await this.resolveWarehouseReferences(record, tx);
              if (module === 'inventory') {
                await this.importInventory(record, uploadedBy, fileHash, row - 1, tx);
              } else {
                await this.importStockMovement(record, uploadedBy, fileHash, row - 1, tx);
              }
            } catch (error) {
              throw new ImportRowError(row, error instanceof Error ? error.message : 'Unknown row error');
            }
          }
          successCount = records.length;
        });
      } catch (error) {
        successCount = 0;
        if (error instanceof ImportRowError) {
          errors.push({ row: error.row, message: error.message });
        } else {
          errors.push({
            row: 2,
            message: error instanceof Error ? error.message : 'The file could not be imported',
          });
        }
      }
    } else {

      for (let i = 0; i < dataRows.length; i++) {
        const row = i + 2; // 1-indexed, +1 for header
        const record = { ...records[i] };

        try {
          await this.validateAndImport(module, record, i + 1, uploadedBy, fileHash);
          successCount++;
        } catch (e) {
          errors.push({ row, message: e instanceof Error ? e.message : 'Unknown error' });
        }
      }
    }

    const result: ImportResult = {
      importId,
      module,
      fileName: file.originalname,
      totalRows: dataRows.length,
      successfulRows: successCount,
      failedRows: errors.length,
      status: errors.length === 0
        ? 'completed'
        : (module === 'inventory' || module === 'stock-movements')
          ? 'failed'
          : errors.length === dataRows.length
            ? 'failed'
            : 'partial',
      errors,
      affectedModules: successCount > 0 ? affectedModules : [],
      eventId: `evt-${importId}`,
      completedAt: new Date().toISOString(),
    };

    await this.prisma.importHistory.update({
      where: { id: importId },
      data: {
        successfulRows: successCount,
        failedRows: errors.length,
        status: result.status.toUpperCase() as 'COMPLETED' | 'PARTIAL' | 'FAILED',
        errors,
        affectedModules: result.affectedModules,
        completedAt: new Date(result.completedAt),
      },
    });

    return result;
  }

  private resultFromHistory(record: {
    id: string;
    module: string;
    fileName: string;
    totalRows: number;
    successfulRows: number;
    failedRows: number;
    status: string;
    errors: unknown;
    affectedModules: unknown;
    completedAt: Date | null;
  }): ImportResult {
    if (record.status === 'PROCESSING') {
      throw new ConflictException('An identical import is already processing');
    }
    if (!record.completedAt) {
      throw new ConflictException('The matching import has no completion record and requires reconciliation');
    }
    return {
      importId: record.id,
      module: record.module,
      fileName: record.fileName,
      totalRows: record.totalRows,
      successfulRows: record.successfulRows,
      failedRows: record.failedRows,
      status: record.status.toLowerCase() as ImportResult['status'],
      errors: Array.isArray(record.errors) ? record.errors as ImportResult['errors'] : [],
      affectedModules: Array.isArray(record.affectedModules)
        ? record.affectedModules.filter((item): item is string => typeof item === 'string')
        : [],
      eventId: `evt-${record.id}`,
      completedAt: record.completedAt.toISOString(),
    };
  }

  private parseCsv(content: string): string[][] {
    const records: string[][] = [];
    let fields: string[] = [];
    let field = '';
    let quoted = false;
    let quoteClosed = false;
    let hasContent = false;
    let skippingComment = false;
    const pushRecord = () => {
      fields.push(field);
      if (hasContent) records.push(fields);
      fields = [];
      field = '';
      quoteClosed = false;
      hasContent = false;
    };

    for (let index = 0; index < content.length; index++) {
      const character = content[index];
      const isLineBreak = character === '\r' || character === '\n';
      if (skippingComment) {
        if (isLineBreak) {
          if (character === '\r' && content[index + 1] === '\n') index++;
          skippingComment = false;
          fields = [];
          field = '';
          quoteClosed = false;
          hasContent = false;
        }
        continue;
      }

      if (quoted) {
        if (character === '"' && content[index + 1] === '"') {
          field += '"';
          index++;
        } else if (character === '"') {
          quoted = false;
          quoteClosed = true;
        } else if (isLineBreak) {
          if (character === '\r' && content[index + 1] === '\n') index++;
          field += '\n';
        } else {
          field += character;
        }
        continue;
      }

      if (quoteClosed) {
        if (character === ',') {
          fields.push(field);
          field = '';
          quoteClosed = false;
          hasContent = true;
        } else if (isLineBreak) {
          if (character === '\r' && content[index + 1] === '\n') index++;
          pushRecord();
        } else if (character !== ' ' && character !== '\t') {
          throw new BadRequestException('CSV contains unexpected characters after a quoted field');
        }
        continue;
      }

      if (fields.length === 0 && field.length === 0 && character === '#') {
        skippingComment = true;
      } else if (character === '"') {
        if (field.length > 0) throw new BadRequestException('CSV contains a quote inside an unquoted field');
        quoted = true;
        hasContent = true;
      } else if (character === ',') {
        fields.push(field);
        field = '';
        hasContent = true;
      } else if (isLineBreak) {
        if (character === '\r' && content[index + 1] === '\n') index++;
        pushRecord();
      } else {
        field += character;
        if (character.trim()) hasContent = true;
      }
    }

    if (quoted) throw new BadRequestException('CSV contains an unterminated quoted field');
    if (hasContent || fields.length > 0 || field.length > 0 || quoteClosed) pushRecord();
    return records;
  }

  private async validateAndImport(module: string, record: Record<string, string>, rowIndex: number, uploadedBy: string, fileHash: string) {
    await this.resolveWarehouseReferences(record, this.prisma);
    switch (module) {
      case 'products': return this.importProduct(record);
      case 'warehouses': return this.importWarehouse(record);
      case 'locations': return this.importLocation(record);
      case 'suppliers': return this.importSupplier(record);
      case 'customers': return this.importCustomer(record);
      case 'inventory': return this.importInventory(record, uploadedBy, fileHash, rowIndex);
      case 'stock-movements': return this.importStockMovement(record, uploadedBy, fileHash, rowIndex);
      default: throw new Error(`Unsupported module: ${module}`);
    }
  }

  private async importProduct(record: Record<string, string>) {
    if (!record.sku) throw new Error('SKU is required');
    if (!record.name) throw new Error('Name is required');

    const existing = await this.prisma.product.findUnique({ where: { sku: record.sku } });
    if (existing) throw new Error(`Product with SKU "${record.sku}" already exists`);

    await this.prisma.product.create({
      data: {
        sku: record.sku,
        name: record.name,
        barcode: record.barcode || null,
        category: record.category || null,
        brand: record.brand || null,
        unit: record.unit || 'PCS',
        costPrice: record.costPrice ? Number(record.costPrice) : null,
        sellingPrice: record.sellingPrice ? Number(record.sellingPrice) : null,
        minimumStock: record.minimumStock ? Number(record.minimumStock) : null,
        maximumStock: record.maximumStock ? Number(record.maximumStock) : null,
      },
    });
  }

  private async importWarehouse(record: Record<string, string>) {
    if (!record.code) throw new Error('Code is required');
    if (!record.name) throw new Error('Name is required');

    const existing = await this.prisma.warehouse.findUnique({ where: { code: record.code } });
    if (existing) throw new Error(`Warehouse with code "${record.code}" already exists`);

    await this.prisma.warehouse.create({
      data: {
        code: record.code,
        name: record.name,
        address: record.address || null,
      },
    });
  }

  private async importLocation(record: Record<string, string>) {
    if (!record.warehouseCode) throw new Error('Warehouse code is required');
    if (!record.code) throw new Error('Location code is required');

    const warehouse = await this.prisma.warehouse.findUnique({ where: { code: record.warehouseCode } });
    if (!warehouse) throw new Error(`Warehouse with code "${record.warehouseCode}" not found`);

    const existing = await this.prisma.warehouseLocation.findUnique({
      where: { warehouseId_code: { warehouseId: warehouse.id, code: record.code } },
    });
    if (existing) throw new Error(`Location with code "${record.code}" already exists in warehouse "${record.warehouseCode}"`);

    const validTypes = ['RECEIVING', 'STORAGE', 'PICKING', 'PACKING', 'SHIPPING', 'RETURNS'];
    const type = record.type?.toUpperCase() || 'STORAGE';
    if (!validTypes.includes(type)) throw new Error(`Invalid location type: ${record.type}`);

    await this.prisma.warehouseLocation.create({
      data: {
        warehouseId: warehouse.id,
        code: record.code,
        name: record.name || null,
        type: type as any,
        zone: record.zone || null,
        aisle: record.aisle || null,
        rack: record.rack || null,
        shelf: record.shelf || null,
        bin: record.bin || null,
        capacity: record.capacity ? Number(record.capacity) : null,
        isActive: true,
      },
    });
  }

  private async importSupplier(record: Record<string, string>) {
    if (!record.code) throw new Error('Code is required');
    if (!record.name) throw new Error('Name is required');

    const existing = await this.prisma.supplier.findUnique({ where: { code: record.code } });
    if (existing) throw new Error(`Supplier with code "${record.code}" already exists`);

    await this.prisma.supplier.create({
      data: {
        code: record.code,
        name: record.name,
        contactPerson: record.contactPerson || null,
        email: record.email || null,
        phone: record.phone || null,
        address: record.address || null,
        city: record.city || null,
        state: record.state || null,
        country: record.country || null,
        taxNumber: record.taxNumber || null,
        paymentTerms: record.paymentTerms || null,
        notes: record.notes || null,
        isActive: true,
      },
    });
  }

  private async importCustomer(record: Record<string, string>) {
    if (!record.code) throw new Error('Code is required');
    if (!record.name) throw new Error('Name is required');

    const existing = await this.prisma.customer.findUnique({ where: { code: record.code } });
    if (existing) throw new Error(`Customer with code "${record.code}" already exists`);

    await this.prisma.customer.create({
      data: {
        code: record.code,
        name: record.name,
        contactPerson: record.contactPerson || null,
        email: record.email || null,
        phone: record.phone || null,
        address: record.address || null,
        city: record.city || null,
        state: record.state || null,
        country: record.country || null,
        taxNumber: record.taxNumber || null,
        isActive: true,
      },
    });
  }

  private async importStockMovement(record: Record<string, string>, uploadedBy: string, fileHash: string, rowIndex: number, transaction?: Prisma.TransactionClient) {
    // CSV columns: id, item_id, movement_type, from_bin_id, to_bin_id, quantity, operator_code, moved_at
    if (!record.item_id) throw new Error('item_id is required');
    if (!record.movement_type) throw new Error('movement_type is required');
    if (!record.quantity) throw new Error('quantity is required');
    
    const quantity = new Prisma.Decimal(record.quantity);
    if (!quantity.isFinite() || quantity.lte(0)) throw new Error('Quantity must be greater than zero');

    const typeMap: Record<string, 'INBOUND' | 'OUTBOUND' | 'TRANSFER' | 'ADJUSTMENT'> = {
      pick: 'OUTBOUND',
      receipt: 'INBOUND',
      replenishment: 'INBOUND',
      putaway: 'TRANSFER',
      adjustment: 'ADJUSTMENT',
      transfer: 'TRANSFER',
    };
    const movementTypeKey = record.movement_type.toLowerCase();
    const movementType = movementTypeKey === 'replenishment' && record.from_bin_id?.trim()
      ? 'TRANSFER'
      : typeMap[movementTypeKey];
    if (!movementType) throw new Error(`Invalid movement_type: ${record.movement_type}`);

    const operationKey = record.id?.trim()
      ? `MOV-${record.id.trim()}`
      : `CSV-${fileHash}-${rowIndex}`;

    const apply = async (tx: Prisma.TransactionClient) => {
      const prior = await tx.stockMovement.findUnique({ where: { operationKey } });

      const actor = await tx.user.findFirst({ where: { id: uploadedBy, isActive: true }, select: { id: true } });
      if (!actor) throw new Error('An active user is required for stock movement import');

      let product = await tx.product.findFirst({ where: { productCode: record.item_id, isActive: true } });
      if (!product) product = await tx.product.findFirst({ where: { sku: record.item_id, isActive: true } });
      if (!product) throw new Error(`Active product with item_id "${record.item_id}" not found`);

      let fromLocation: { id: string; warehouseId: string } | null = null;
      if (record.from_bin_id?.trim()) {
        fromLocation = await this.resolveWarehouseLocation(
          tx,
          record.from_bin_id,
          record.fromWarehouseCode || record.warehouseCode,
          'from',
        );
      }
      let toLocation: { id: string; warehouseId: string } | null = null;
      if (record.to_bin_id?.trim()) {
        toLocation = await this.resolveWarehouseLocation(
          tx,
          record.to_bin_id,
          record.toWarehouseCode || record.warehouseCode,
          'to',
        );
      }

      if (movementType === 'INBOUND' && !toLocation) throw new Error('Inbound movement requires to_bin_id');
      if (movementType === 'OUTBOUND' && !fromLocation) throw new Error('Outbound movement requires from_bin_id');
      if (movementType === 'TRANSFER' && (!fromLocation || !toLocation)) throw new Error('Transfer requires from_bin_id and to_bin_id');
      if (movementType === 'ADJUSTMENT' && !fromLocation && !toLocation) throw new Error('Adjustment requires at least one bin reference');
      if (movementType === 'TRANSFER' && fromLocation && toLocation && fromLocation.warehouseId !== toLocation.warehouseId) {
        throw new Error('Transfer locations must belong to the same warehouse');
      }
      if (movementType === 'ADJUSTMENT' && fromLocation && toLocation) {
        throw new Error('Adjustment requires only one bin reference');
      }

      const warehouseId = (toLocation || fromLocation)?.warehouseId;
      if (!warehouseId) throw new Error('Warehouse not found for bin');

      let createdAt = new Date();
      if (record.moved_at) {
        createdAt = this.parseIso8601Timestamp(record.moved_at);
      }

      if (prior) {
        this.assertMatchingMovement(prior, {
          productId: product.id,
          warehouseId,
          fromLocationId: fromLocation?.id || null,
          toLocationId: toLocation?.id || null,
          type: movementType,
          quantity,
          reference: record.operator_code?.trim() || null,
          createdAt: record.moved_at ? createdAt : undefined,
        });
        return;
      }

      if (movementType === 'OUTBOUND' || (movementType === 'TRANSFER') || (movementType === 'ADJUSTMENT' && fromLocation)) {
        const source = fromLocation;
        if (!source) throw new Error('Source bin is required');
        const stock = await tx.inventory.findUnique({
          where: { productId_locationId: { productId: product.id, locationId: source.id } },
        });
        if (!stock || new Prisma.Decimal(stock.quantity).minus(stock.reserved).lt(quantity)) {
          throw new Error('Insufficient available stock at source bin');
        }
        const changed = await tx.inventory.updateMany({
          where: { id: stock.id, quantity: stock.quantity, reserved: stock.reserved },
          data: { quantity: { decrement: quantity } },
        });
        if (changed.count !== 1) throw new Error('Stock changed during import; retry');
      }

      if (movementType === 'INBOUND' || movementType === 'TRANSFER' || (movementType === 'ADJUSTMENT' && toLocation)) {
        const destination = toLocation;
        if (!destination) throw new Error('Destination bin is required');
        await tx.inventory.upsert({
          where: { productId_locationId: { productId: product.id, locationId: destination.id } },
          create: { productId: product.id, locationId: destination.id, quantity },
          update: { quantity: { increment: quantity } },
        });
      }

      await tx.stockMovement.create({
        data: {
          productId: product.id,
          warehouseId,
          fromLocationId: fromLocation?.id || null,
          toLocationId: toLocation?.id || null,
          createdById: actor.id,
          type: movementType,
          quantity,
          reference: record.operator_code || null,
          note: record.id ? `External ID: ${record.id}` : null,
          operationKey,
          createdAt,
        },
      });
    };

    if (transaction) {
      await apply(transaction);
      return;
    }
    await this.withSerializableRetry(apply);
  }
  private async importInventory(record: Record<string, string>, uploadedBy: string, fileHash: string, rowIndex: number, transaction?: Prisma.TransactionClient) {
    if (!record.sku) throw new Error('SKU is required');
    if (!record.warehouseCode) throw new Error('Warehouse code is required');
    if (!record.locationCode) throw new Error('Location code is required');
    if (!record.quantity) throw new Error('Quantity is required');
    if (!record.reason?.trim()) throw new Error('Reason is required for inventory import');

    const quantity = new Prisma.Decimal(record.quantity);
    if (!quantity.isFinite() || quantity.lte(0)) throw new Error('Quantity must be greater than zero');

    const operationKey = `CSV-${fileHash}-${rowIndex}`;
    const apply = async (tx: Prisma.TransactionClient) => {
      const prior = await tx.stockMovement.findUnique({ where: { operationKey } });
      if (prior) {
        await this.assertMatchingInventoryAdjustment(prior, {
          productSku: record.sku,
          warehouseCode: record.warehouseCode,
          locationCode: record.locationCode,
          quantity,
          note: record.reason.trim(),
        }, tx);
        return;
      }

      const actor = await tx.user.findFirst({
        where: { id: uploadedBy, isActive: true },
        select: { id: true },
      });
      if (!actor) throw new Error('An active user is required for inventory import');

      const product = await tx.product.findFirst({ where: { sku: record.sku, isActive: true } });
      if (!product) throw new Error('Active product with SKU ' + record.sku + ' not found');

      const warehouse = await tx.warehouse.findUnique({ where: { code: record.warehouseCode } });
      if (!warehouse) throw new Error('Warehouse with code ' + record.warehouseCode + ' not found');

      const location = await tx.warehouseLocation.findUnique({
        where: { warehouseId_code: { warehouseId: warehouse.id, code: record.locationCode } },
        select: { id: true, warehouseId: true, isActive: true },
      });
      if (!location?.isActive) throw new Error('Active location ' + record.locationCode + ' not found in warehouse ' + record.warehouseCode);

      if (quantity.gt(0)) {
        await tx.inventory.upsert({
          where: { productId_locationId: { productId: product.id, locationId: location.id } },
          create: { productId: product.id, locationId: location.id, quantity },
          update: { quantity: { increment: quantity } },
        });
      }

      await tx.stockMovement.create({
        data: {
          productId: product.id,
          warehouseId: location.warehouseId,
          toLocationId: location.id,
          createdById: actor.id,
          type: 'ADJUSTMENT',
          quantity,
          operationKey,
          note: record.reason.trim(),
        },
      });
    };

    if (transaction) {
      await apply(transaction);
      return;
    }
    await this.withSerializableRetry(apply);
  }

  private async resolveWarehouseLocation(
    tx: Prisma.TransactionClient,
    locationCode: string,
    warehouseCode: string | undefined,
    role: 'from' | 'to',
  ): Promise<{ id: string; warehouseId: string }> {
    const code = locationCode.trim();
    if (!code) throw new Error(`${role} location code is required`);

    if (warehouseCode?.trim()) {
      const warehouse = await tx.warehouse.findUnique({ where: { code: warehouseCode.trim() } });
      if (!warehouse) throw new Error(`Warehouse "${warehouseCode.trim()}" not found for ${role} location "${code}"`);
      const location = await tx.warehouseLocation.findUnique({
        where: { warehouseId_code: { warehouseId: warehouse.id, code } },
        select: { id: true, warehouseId: true, isActive: true },
      });
      if (!location) throw new Error(`Location "${code}" not found in warehouse "${warehouseCode.trim()}"`);
      if (!location.isActive) throw new Error(`Location "${code}" in warehouse "${warehouseCode.trim()}" is inactive`);
      return location;
    }

    const matches = await tx.warehouseLocation.findMany({
      where: { code, isActive: true },
      select: { id: true, warehouseId: true },
    });
    if (matches.length === 0) throw new Error(`Active ${role} location "${code}" not found`);
    if (matches.length > 1) {
      throw new Error(`Ambiguous ${role} location "${code}": it exists in multiple warehouses; provide warehouseCode or ${role}WarehouseCode`);
    }
    return matches[0];
  }

  private parseIso8601Timestamp(value: string): Date {
    const timestamp = value.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})$/.exec(timestamp);
    if (!match) {
      throw new Error('moved_at must be a valid ISO 8601 timestamp with timezone');
    }

    const [, yearText, monthText, dayText, hourText, minuteText, secondText, _fractionText, zone] = match;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const hour = Number(hourText);
    const minute = Number(minuteText);
    const second = Number(secondText);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
      throw new Error('moved_at must be a valid ISO 8601 timestamp');
    }
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day > daysInMonth) {
      throw new Error('moved_at must contain a valid calendar date');
    }

    let offsetMinutes = 0;
    if (zone !== 'Z') {
      const zoneMatch = /^([+-])(\d{2})(:?)(\d{2})$/.exec(zone);
      if (!zoneMatch) throw new Error('moved_at has an invalid timezone offset');
      const offsetHour = Number(zoneMatch[2]);
      const offsetMinute = Number(zoneMatch[4]);
      if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) {
        throw new Error('moved_at has an invalid timezone offset');
      }
      offsetMinutes = (zoneMatch[1] === '+' ? 1 : -1) * (offsetHour * 60 + offsetMinute);
    }
    const fraction = _fractionText ? _fractionText.slice(0, 3).padEnd(3, '0') : '0';
    const localMilliseconds = Date.UTC(year, month - 1, day, hour, minute, second, Number(fraction));
    return new Date(localMilliseconds - offsetMinutes * 60 * 1000);
  }

  private assertMatchingMovement(
    prior: {
      productId: string;
      warehouseId: string;
      fromLocationId: string | null;
      toLocationId: string | null;
      type: string;
      quantity: Prisma.Decimal;
      reference: string | null;
      createdAt: Date;
    },
    incoming: {
      productId: string;
      warehouseId: string;
      fromLocationId: string | null;
      toLocationId: string | null;
      type: string;
      quantity: Prisma.Decimal;
      reference: string | null;
      createdAt?: Date;
    },
  ): void {
    const mismatches: string[] = [];
    if (prior.productId !== incoming.productId) mismatches.push('product');
    if (prior.warehouseId !== incoming.warehouseId) mismatches.push('warehouse');
    if (prior.fromLocationId !== incoming.fromLocationId) mismatches.push('from location');
    if (prior.toLocationId !== incoming.toLocationId) mismatches.push('to location');
    if (prior.type !== incoming.type) mismatches.push('movement type');
    if (!new Prisma.Decimal(prior.quantity).equals(incoming.quantity)) mismatches.push('quantity');
    if (incoming.reference !== null && prior.reference !== incoming.reference) mismatches.push('operator/reference');
    if (incoming.createdAt && prior.createdAt.getTime() !== incoming.createdAt.getTime()) mismatches.push('moved_at');
    if (mismatches.length) {
      throw new Error(`Idempotency conflict: existing movement differs in ${mismatches.join(', ')}`);
    }
  }

  private async assertMatchingInventoryAdjustment(
    prior: {
      productId: string;
      warehouseId: string;
      toLocationId: string | null;
      type: string;
      quantity: Prisma.Decimal;
      note: string | null;
    },
    incoming: {
      productSku: string;
      warehouseCode: string;
      locationCode: string;
      quantity: Prisma.Decimal;
      note: string;
    },
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const [product, warehouse] = await Promise.all([
      tx.product.findFirst({ where: { sku: incoming.productSku, isActive: true }, select: { id: true } }),
      tx.warehouse.findUnique({ where: { code: incoming.warehouseCode }, select: { id: true } }),
    ]);
    const location = warehouse
      ? await tx.warehouseLocation.findUnique({
          where: { warehouseId_code: { warehouseId: warehouse.id, code: incoming.locationCode } },
          select: { id: true },
        })
      : null;
    if (!product || !warehouse || !location) throw new Error('Idempotency conflict: imported inventory payload no longer resolves');
    const mismatches: string[] = [];
    if (prior.productId !== product.id) mismatches.push('product');
    if (prior.warehouseId !== warehouse.id) mismatches.push('warehouse');
    if (prior.toLocationId !== location.id) mismatches.push('location');
    if (prior.type !== 'ADJUSTMENT') mismatches.push('movement type');
    if (!new Prisma.Decimal(prior.quantity).equals(incoming.quantity)) mismatches.push('quantity');
    if (prior.note !== incoming.note) mismatches.push('reason');
    if (mismatches.length) throw new Error(`Idempotency conflict: existing inventory adjustment differs in ${mismatches.join(', ')}`);
  }

  private async withSerializableRetry<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await this.prisma.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 10_000,
          timeout: 120_000,
        });
      } catch (error) {
        const code = typeof error === 'object' && error !== null && 'code' in error
          ? (error as { code?: string }).code
          : undefined;
        if (!['P2034', 'P2002'].includes(code || '') || attempt === 3) throw error;
      }
    }
    throw new Error('Serializable import transaction failed');
  }
}
