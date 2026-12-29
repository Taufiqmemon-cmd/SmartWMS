import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('parses quoted commas, escaped quotes, and multiline fields as one data row', () => {
    const parsed = parseCsv('sku,reason\r\nSKU-1,"First,\r\nsecond ""note"""');

    expect(parsed.headers).toEqual(['sku', 'reason']);
    expect(parsed.rows).toEqual([['SKU-1', 'First,\nsecond "note"']]);
    expect(parsed.totalRows).toBe(1);
  });

  it('ignores a UTF-8 BOM and standalone template comment rows', () => {
    const parsed = parseCsv('\uFEFFsku,name\nSKU-1,Widget\n# instructions are not imported');

    expect(parsed).toMatchObject({
      headers: ['sku', 'name'],
      rows: [['SKU-1', 'Widget']],
      totalRows: 1,
    });
  });

  it('rejects malformed or inconsistent CSV before upload', () => {
    expect(() => parseCsv('sku,reason\nSKU-1,"unfinished')).toThrow('unterminated quoted field');
    expect(() => parseCsv('sku,reason\nSKU-1,extra,value')).toThrow('expected 2');
  });
});
