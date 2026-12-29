import { describe, expect, it } from 'vitest';
import { mapImportRow, suggestImportMapping } from './import-mapping.js';

describe('import column mapping', () => {
  it('maps common warehouse and supplier column labels independent of order', () => {
    const headers = ['Available Qty', 'Bin Location', 'WH Code', 'Item Description', 'Item Code', 'Reason'];
    const result = suggestImportMapping('inventory', headers);

    expect(result.mapping).toMatchObject({
      sku: 'Item Code',
      warehouseCode: 'WH Code',
      locationCode: 'Bin Location',
      quantity: 'Available Qty',
      reason: 'Reason',
    });
    expect(result.suggestions.find((item) => item.field === 'quantity')).toMatchObject({
      sourceHeader: 'Available Qty',
      confidence: 'alias',
    });
    expect(mapImportRow(headers, ['12', 'BIN-2', 'WH-1', 'A Widget', 'SKU-1', 'Opening'], result.mapping)).toMatchObject({
      sku: 'SKU-1',
      warehouseCode: 'WH-1',
      locationCode: 'BIN-2',
      quantity: '12',
    });
  });

  it('identifies warehouse IDs separately from warehouse codes', () => {
    const result = suggestImportMapping('inventory', ['SKU', 'Warehouse Identifier', 'Bin', 'Stock Qty', 'Reason']);

    expect(result.mapping).toMatchObject({
      sku: 'SKU',
      warehouseId: 'Warehouse Identifier',
      locationCode: 'Bin',
      quantity: 'Stock Qty',
    });
    expect(result.mapping.warehouseCode).toBeUndefined();
  });

  it('accepts explicit mappings and rejects missing or reused source columns', () => {
    const headers = ['Item', 'Description'];
    const result = suggestImportMapping('products', headers, { sku: 'Item', name: 'Description' });

    expect(result.mapping).toEqual({ sku: 'Item', name: 'Description' });
    expect(() => suggestImportMapping('products', headers, { sku: 'Missing' })).toThrow('was not found');
    expect(() => suggestImportMapping('products', headers, { sku: 'Item', name: 'Item' })).toThrow('multiple fields');
  });

  it('reports ambiguous aliases rather than silently selecting a column', () => {
    const result = suggestImportMapping('products', ['SKU', 'Product Name', 'Item Description']);
    expect(result.suggestions.find((item) => item.field === 'name')).toMatchObject({
      sourceHeader: null,
      confidence: 'ambiguous',
      candidates: ['Product Name', 'Item Description'],
    });
    expect(result.mapping.name).toBeUndefined();
  });
});
