export interface ImportFieldDefinition {
  key: string;
  label: string;
  required: boolean;
}

interface ImportFieldSpec extends ImportFieldDefinition {
  aliases: string[];
}

const IMPORT_FIELDS: Record<string, ImportFieldSpec[]> = {
  products: [
    { key: 'sku', label: 'Product SKU', required: true, aliases: ['item code', 'item id', 'product id', 'product code'] },
    { key: 'name', label: 'Product Name', required: true, aliases: ['product name', 'item description', 'description'] },
    { key: 'barcode', label: 'Barcode', required: false, aliases: [] },
    { key: 'category', label: 'Category', required: false, aliases: [] },
    { key: 'brand', label: 'Brand', required: false, aliases: [] },
    { key: 'unit', label: 'Unit', required: false, aliases: ['uom', 'unit of measure'] },
    { key: 'costPrice', label: 'Cost Price', required: false, aliases: ['cost', 'unit cost'] },
    { key: 'sellingPrice', label: 'Selling Price', required: false, aliases: ['price', 'unit price'] },
    { key: 'minimumStock', label: 'Minimum Stock', required: false, aliases: ['min stock', 'reorder point'] },
    { key: 'maximumStock', label: 'Maximum Stock', required: false, aliases: ['max stock'] },
  ],
  warehouses: [
    { key: 'code', label: 'Warehouse Code', required: true, aliases: ['warehouse code', 'warehouse id', 'wh code', 'warehouse'] },
    { key: 'name', label: 'Warehouse Name', required: true, aliases: ['warehouse name', 'description'] },
    { key: 'address', label: 'Address', required: false, aliases: [] },
  ],
  locations: [
    { key: 'warehouseCode', label: 'Warehouse Code', required: true, aliases: ['wh code', 'warehouse'] },
    { key: 'code', label: 'Location Code', required: true, aliases: ['location code', 'bin code', 'bin location', 'storage location'] },
    { key: 'name', label: 'Location Name', required: false, aliases: ['location name', 'description'] },
    { key: 'type', label: 'Location Type', required: false, aliases: [] },
    { key: 'zone', label: 'Zone', required: false, aliases: [] },
    { key: 'aisle', label: 'Aisle', required: false, aliases: [] },
    { key: 'rack', label: 'Rack', required: false, aliases: [] },
    { key: 'shelf', label: 'Shelf', required: false, aliases: [] },
    { key: 'bin', label: 'Bin', required: false, aliases: ['bin number'] },
    { key: 'capacity', label: 'Capacity', required: false, aliases: [] },
  ],
  suppliers: [
    { key: 'code', label: 'Supplier Code', required: true, aliases: ['supplier code', 'vendor code', 'vendor id', 'supplier id'] },
    { key: 'name', label: 'Supplier Name', required: true, aliases: ['supplier name', 'vendor name'] },
    { key: 'contactPerson', label: 'Contact Person', required: false, aliases: ['contact', 'contact name'] },
    { key: 'email', label: 'Email', required: false, aliases: ['email address'] },
    { key: 'phone', label: 'Phone', required: false, aliases: ['telephone', 'mobile'] },
    { key: 'address', label: 'Address', required: false, aliases: [] },
    { key: 'city', label: 'City', required: false, aliases: [] },
    { key: 'state', label: 'State', required: false, aliases: [] },
    { key: 'country', label: 'Country', required: false, aliases: [] },
    { key: 'taxNumber', label: 'Tax Number', required: false, aliases: ['tax id', 'gstin', 'vat number'] },
    { key: 'paymentTerms', label: 'Payment Terms', required: false, aliases: [] },
    { key: 'notes', label: 'Notes', required: false, aliases: [] },
  ],
  customers: [
    { key: 'code', label: 'Customer Code', required: true, aliases: ['customer code', 'account code', 'customer id'] },
    { key: 'name', label: 'Customer Name', required: true, aliases: ['customer name', 'account name'] },
    { key: 'contactPerson', label: 'Contact Person', required: false, aliases: ['contact', 'contact name'] },
    { key: 'email', label: 'Email', required: false, aliases: ['email address'] },
    { key: 'phone', label: 'Phone', required: false, aliases: ['telephone', 'mobile'] },
    { key: 'address', label: 'Address', required: false, aliases: [] },
    { key: 'city', label: 'City', required: false, aliases: [] },
    { key: 'state', label: 'State', required: false, aliases: [] },
    { key: 'country', label: 'Country', required: false, aliases: [] },
    { key: 'taxNumber', label: 'Tax Number', required: false, aliases: ['tax id', 'gstin', 'vat number'] },
  ],
  inventory: [
    { key: 'sku', label: 'Product SKU', required: true, aliases: ['item code', 'item id', 'product id', 'product code'] },
    { key: 'warehouseCode', label: 'Warehouse Code', required: true, aliases: ['wh code', 'warehouse'] },
    { key: 'warehouseId', label: 'Warehouse Identifier', required: false, aliases: ['warehouse uuid', 'warehouse identifier'] },
    { key: 'locationCode', label: 'Location Code', required: true, aliases: ['bin', 'bin location', 'storage location', 'location'] },
    { key: 'quantity', label: 'Inventory Quantity', required: true, aliases: ['available qty', 'available quantity', 'stock qty', 'stock quantity', 'on hand qty'] },
    { key: 'reason', label: 'Adjustment Reason', required: true, aliases: ['note', 'reference', 'adjustment reason'] },
  ],
  'stock-movements': [
    { key: 'id', label: 'External Movement ID', required: false, aliases: ['movement id', 'transaction id'] },
    { key: 'item_id', label: 'Product SKU / Item ID', required: true, aliases: ['sku', 'item code', 'product id', 'product code'] },
    { key: 'movement_type', label: 'Movement Type', required: true, aliases: ['transaction type', 'type'] },
    { key: 'warehouseCode', label: 'Warehouse Code', required: false, aliases: ['wh code', 'warehouse'] },
    { key: 'warehouseId', label: 'Warehouse Identifier', required: false, aliases: ['warehouse uuid', 'warehouse identifier'] },
    { key: 'fromWarehouseCode', label: 'Source Warehouse Code', required: false, aliases: ['from warehouse', 'source warehouse code'] },
    { key: 'fromWarehouseId', label: 'Source Warehouse Identifier', required: false, aliases: ['from warehouse id', 'source warehouse id'] },
    { key: 'toWarehouseCode', label: 'Destination Warehouse Code', required: false, aliases: ['to warehouse', 'destination warehouse code'] },
    { key: 'toWarehouseId', label: 'Destination Warehouse Identifier', required: false, aliases: ['to warehouse id', 'destination warehouse id'] },
    { key: 'from_bin_id', label: 'Source Bin', required: false, aliases: ['from bin', 'source bin', 'from location'] },
    { key: 'to_bin_id', label: 'Destination Bin', required: false, aliases: ['to bin', 'destination bin', 'to location'] },
    { key: 'quantity', label: 'Movement Quantity', required: true, aliases: ['available qty', 'stock qty'] },
    { key: 'operator_code', label: 'Operator / Reference', required: false, aliases: ['operator', 'reference'] },
    { key: 'moved_at', label: 'Movement Date/Time', required: false, aliases: ['movement date', 'transaction date'] },
  ],
};

export type ImportMapping = Record<string, string>;

export interface ImportMappingSuggestion {
  field: string;
  label: string;
  required: boolean;
  sourceHeader: string | null;
  confidence: 'exact' | 'alias' | 'manual' | 'ambiguous' | 'unmatched';
  candidates?: string[];
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function getImportFieldDefinitions(module: string): ImportFieldDefinition[] {
  const fields = IMPORT_FIELDS[module];
  if (!fields) throw new Error(`Unsupported import module: ${module}`);
  return fields.map(({ key, label, required }) => ({ key, label, required }));
}

export function suggestImportMapping(
  module: string,
  headers: string[],
  manualMapping: ImportMapping = {},
): { mapping: ImportMapping; suggestions: ImportMappingSuggestion[] } {
  const fields = IMPORT_FIELDS[module];
  if (!fields) throw new Error(`Unsupported import module: ${module}`);

  const normalizedHeaders = headers.map(normalizeHeader);
  if (new Set(normalizedHeaders).size !== normalizedHeaders.length) {
    throw new Error('CSV headers must be unique after normalization');
  }

  const validFieldKeys = new Set(fields.map((field) => field.key));
  const unknownFields = Object.keys(manualMapping).filter((key) => !validFieldKeys.has(key));
  if (unknownFields.length) throw new Error(`Unsupported mapping field(s): ${unknownFields.join(', ')}`);

  const mapping: ImportMapping = {};
  const suggestions: ImportMappingSuggestion[] = [];
  const usedHeaders = new Set<string>();

  for (const field of fields) {
    const manualHeader = manualMapping[field.key];
    if (manualHeader !== undefined && manualHeader !== '') {
      if (!headers.includes(manualHeader)) {
        throw new Error(`Mapped column "${manualHeader}" was not found in the CSV`);
      }
      if (usedHeaders.has(manualHeader)) {
        throw new Error(`CSV column "${manualHeader}" cannot be mapped to multiple fields`);
      }
      mapping[field.key] = manualHeader;
      usedHeaders.add(manualHeader);
      suggestions.push({
        field: field.key,
        label: field.label,
        required: field.required,
        sourceHeader: manualHeader,
        confidence: 'manual',
      });
      continue;
    }

    const exactCandidates = headers.filter((header) => normalizeHeader(header) === normalizeHeader(field.key));
    const aliases = new Set(field.aliases.map(normalizeHeader));
    const aliasCandidates = headers.filter((header, index) =>
      aliases.has(normalizedHeaders[index]) && !exactCandidates.includes(header),
    );
    const candidates = exactCandidates.length ? exactCandidates : aliasCandidates;
    const available = candidates.filter((header) => !usedHeaders.has(header));

    if (available.length === 1) {
      const sourceHeader = available[0];
      mapping[field.key] = sourceHeader;
      usedHeaders.add(sourceHeader);
      suggestions.push({
        field: field.key,
        label: field.label,
        required: field.required,
        sourceHeader,
        confidence: exactCandidates.length ? 'exact' : 'alias',
      });
    } else {
      suggestions.push({
        field: field.key,
        label: field.label,
        required: field.required,
        sourceHeader: null,
        confidence: available.length > 1 ? 'ambiguous' : 'unmatched',
        ...(available.length > 1 ? { candidates: available } : {}),
      });
    }
  }

  return { mapping, suggestions };
}

export function mapImportRow(
  headers: string[],
  values: string[],
  mapping: ImportMapping,
): Record<string, string> {
  const record: Record<string, string> = {};
  for (const [field, header] of Object.entries(mapping)) {
    const index = headers.indexOf(header);
    if (index >= 0) record[field] = (values[index] ?? '').trim();
  }
  return record;
}
