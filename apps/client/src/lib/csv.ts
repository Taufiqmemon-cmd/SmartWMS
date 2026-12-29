export interface ParsedCsv {
  headers: string[];
  rows: string[][];
  totalRows: number;
}

export function parseCsv(text: string): ParsedCsv {
  const content = text.replace(/^\uFEFF/, '');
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
        throw new Error('CSV contains unexpected characters after a quoted field');
      }
      continue;
    }

    if (fields.length === 0 && field.length === 0 && character === '#') {
      skippingComment = true;
    } else if (character === '"') {
      if (field.length > 0) throw new Error('CSV contains a quote inside an unquoted field');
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

  if (quoted) throw new Error('CSV contains an unterminated quoted field');
  if (hasContent || fields.length > 0 || field.length > 0 || quoteClosed) pushRecord();
  if (records.length < 2) throw new Error('CSV must include a header and at least one data row');

  const headers = records[0].map((header) => header.trim());
  if (headers.some((header) => !header)) throw new Error('CSV headers cannot be empty');
  if (new Set(headers.map((header) => header.toLowerCase())).size !== headers.length) {
    throw new Error('CSV headers must be unique');
  }

  const dataRows = records.slice(1).map((row, index) => {
    if (row.length !== headers.length) {
      throw new Error(`CSV row ${index + 2} has ${row.length} columns; expected ${headers.length}`);
    }
    return row.map((value) => value.trim());
  });
  return { headers, rows: dataRows.slice(0, 100), totalRows: dataRows.length };
}
