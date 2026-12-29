import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { reportDateFilter } from './date-time.js';

describe('reportDateFilter', () => {
  it('treats date-only ranges as complete Asia/Kolkata calendar days', () => {
    expect(reportDateFilter('2026-06-02', '2026-06-02')).toEqual({
      gte: new Date('2026-06-01T18:30:00.000Z'),
      lt: new Date('2026-06-02T18:30:00.000Z'),
    });
  });

  it('uses the configured time zone for date-only ranges', () => {
    expect(reportDateFilter('2026-06-02', '2026-06-02', 'America/New_York')).toEqual({
      gte: new Date('2026-06-02T04:00:00.000Z'),
      lt: new Date('2026-06-03T04:00:00.000Z'),
    });
  });

  it('keeps explicit timestamps as instants and supports legacy UTC datetimes', () => {
    expect(reportDateFilter('2026-06-02T00:00:00+05:30', '2026-06-02T23:59:59.999')).toEqual({
      gte: new Date('2026-06-01T18:30:00.000Z'),
      lte: new Date('2026-06-02T23:59:59.999Z'),
    });
  });

  it('rejects invalid calendar dates instead of issuing a misleading report', () => {
    expect(() => reportDateFilter('2026-02-30')).toThrow(BadRequestException);
  });
});
