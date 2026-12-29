import { describe, expect, it } from 'vitest';
import { formatDateIST, formatDateTimeIST, formatTimeIST } from './date-time';

describe('Asia/Kolkata date and time formatting', () => {
  it('converts UTC instants to IST, including the previous UTC day', () => {
    const instant = '2026-12-14T20:00:00.000Z';

    expect(formatDateIST(instant)).toBe('15 Dec 2026');
    expect(formatDateTimeIST(instant)).toBe('15 Dec 2026, 01:30 IST');
    expect(formatTimeIST(instant)).toBe('01:30:00 IST');
  });

  it('formats timestamps using the configured time zone', () => {
    expect(formatDateTimeIST('2026-06-02T12:00:00.000Z', 'America/New_York'))
      .toBe('02 Jun 2026, 08:00 EDT');
  });

  it('marks missing and invalid timestamps clearly', () => {
    expect(formatDateTimeIST(null)).toBe('—');
    expect(formatDateTimeIST('not-a-timestamp')).toBe('Invalid date');
  });
});
