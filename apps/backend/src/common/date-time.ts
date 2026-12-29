import { BadRequestException } from '@nestjs/common';

const DEFAULT_TIME_ZONE = 'Asia/Kolkata';
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/;
const ZONED_DATE_TIME_PATTERN = /(?:Z|[+-]\d{2}:\d{2})$/i;

function localDateBoundary(year: number, month: number, day: number, timeZone: string): Date {
  const target = Date.UTC(year, month - 1, day);
  let timestamp = target;
  const formatter = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(timestamp)).map(({ type, value }) => [type, value]),
    );
    const localAsUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
    const correction = target - localAsUtc;
    if (correction === 0) break;
    timestamp += correction;
  }
  return new Date(timestamp);
}

function parseReportBoundary(
  value: string,
  field: 'from' | 'to',
  timeZone: string,
): { date: Date; dateOnly: boolean } {
  const dateOnly = DATE_ONLY_PATTERN.exec(value);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const calendarDate = new Date(Date.UTC(year, month - 1, day));
    if (
      calendarDate.getUTCFullYear() !== year ||
      calendarDate.getUTCMonth() !== month - 1 ||
      calendarDate.getUTCDate() !== day
    ) {
      throw new BadRequestException(`Report ${field} must be a valid calendar date.`);
    }

    const endDay = field === 'to' ? new Date(Date.UTC(year, month - 1, day + 1)) : calendarDate;
    return {
      date: localDateBoundary(
        endDay.getUTCFullYear(),
        endDay.getUTCMonth() + 1,
        endDay.getUTCDate(),
        timeZone,
      ),
      dateOnly: true,
    };
  }

  const normalized = ZONED_DATE_TIME_PATTERN.test(value)
    ? value
    : LOCAL_DATE_TIME_PATTERN.test(value)
      ? `${value}Z`
      : '';
  const date = normalized ? new Date(normalized) : new Date(Number.NaN);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`Report ${field} must be an ISO date or timestamp.`);
  }
  return { date, dateOnly: false };
}

export function reportDateFilter(from?: string, to?: string, timeZone = DEFAULT_TIME_ZONE) {
  if (!from && !to) return undefined;
  const filter: { gte?: Date; lt?: Date; lte?: Date } = {};
  if (from) filter.gte = parseReportBoundary(from, 'from', timeZone).date;
  if (to) {
    const boundary = parseReportBoundary(to, 'to', timeZone);
    if (boundary.dateOnly) filter.lt = boundary.date;
    else filter.lte = boundary.date;
  }
  return filter;
}
