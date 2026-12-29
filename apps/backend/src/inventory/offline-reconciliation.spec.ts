import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';

function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[index + 1] === '\n') index++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

function evidenceRows() {
  const csvPath = new URL(
    '../../test/fixtures/SMARTWMS_INVENTORY_LEDGER_PAIR_EVIDENCE.csv',
    import.meta.url,
  );
  const parsed = parseCsv(readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, ''));
  const headers = parsed.shift() ?? [];
  return parsed.filter((row) => row.some(Boolean)).map((row) =>
    Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ''])),
  );
}

function movementEvidence(row: Record<string, string>) {
  return JSON.parse(row.movement_evidence) as Array<{
    movementId: string;
    type: 'INBOUND' | 'OUTBOUND' | 'TRANSFER' | 'ADJUSTMENT' | 'RETURN';
    quantity: string;
    fromLocationId?: string | null;
    toLocationId?: string | null;
  }>;
}

describe('offline inventory reconciliation evidence', () => {
  it('reproduces the Phase 1 pair and residual metrics', () => {
    const rows = evidenceRows();
    const residuals = rows.map((row) =>
      new Prisma.Decimal(row.residual_if_opening_zero),
    );
    const positive = residuals.filter((value) => value.gt(0));
    const negative = residuals.filter((value) => value.lt(0));
    const zero = residuals.filter((value) => value.isZero());

    expect(rows).toHaveLength(1042);
    expect(zero).toHaveLength(110);
    expect(positive).toHaveLength(540);
    expect(negative).toHaveLength(392);
    expect(
      residuals.reduce(
        (sum, value) => sum.plus(value.abs()),
        new Prisma.Decimal(0),
      ).toString(),
    ).toBe('55570');
    expect(
      positive.reduce((sum, value) => sum.plus(value), new Prisma.Decimal(0)).toString(),
    ).toBe('40256');
    expect(
      negative.reduce((sum, value) => sum.plus(value), new Prisma.Decimal(0)).toString(),
    ).toBe('-15314');
  });

  it('reproduces distinct movement and INBOUND source/destination counts', () => {
    const rows = evidenceRows();
    const movementIds = new Set<string>();
    let inboundBoth = 0;
    let inboundDestinationOnly = 0;
    let inboundSourceOnly = 0;

    for (const row of rows) {
      for (const movement of movementEvidence(row)) {
        movementIds.add(movement.movementId);
        if (movement.type === 'INBOUND') {
          if (movement.fromLocationId && movement.toLocationId) inboundBoth++;
          else if (movement.toLocationId) inboundDestinationOnly++;
          else if (movement.fromLocationId) inboundSourceOnly++;
        }
      }
    }

    expect(movementIds.size).toBe(800);
    expect(inboundBoth).toBe(228);
    expect(inboundDestinationOnly).toBe(134);
    expect(inboundSourceOnly).toBe(0);
  });

  it('distinguishes 114 distinct INBOUND rows with both locations', () => {
    const rows = evidenceRows();
    const distinct = new Set<string>();
    for (const row of rows) {
      for (const movement of movementEvidence(row)) {
        if (
          movement.type === 'INBOUND' &&
          movement.fromLocationId &&
          movement.toLocationId
        ) {
          distinct.add(movement.movementId);
        }
      }
    }
    expect(distinct.size).toBe(114);
  });

  it('keeps opening-balance modes explicit', () => {
    const current = new Prisma.Decimal('10');
    const movementEffect = new Prisma.Decimal('4');
    const zeroOpening = current.minus(movementEffect);
    const approvedOpening = new Prisma.Decimal('12');
    const approvedExpected = approvedOpening.plus(movementEffect);

    expect(zeroOpening.toString()).toBe('6');
    expect(approvedExpected.toString()).toBe('16');
    expect(approvedExpected.minus(current).toString()).toBe('6');
  });
});
