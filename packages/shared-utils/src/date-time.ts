const DEFAULT_TIME_ZONE = 'Asia/Kolkata';
const formatterCache = new Map<string, {
  date: Intl.DateTimeFormat;
  dateTime: Intl.DateTimeFormat;
  time: Intl.DateTimeFormat;
  zoneName: Intl.DateTimeFormat;
}>();

function getFormatters(timeZone: string) {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;

  const formatters = {
    date: new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone,
    }),
    dateTime: new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone,
    }),
    time: new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZone,
    }),
    zoneName: new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'short' }),
  };
  formatterCache.set(timeZone, formatters);
  return formatters;
}

function timeZoneLabel(date: Date, timeZone: string): string {
  if (timeZone === 'Asia/Kolkata') return 'IST';
  return getFormatters(timeZone).zoneName
    .formatToParts(date)
    .find((part) => part.type === 'timeZoneName')?.value ?? timeZone;
}

function parseDate(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateIST(value: string | Date | null | undefined, timeZone = DEFAULT_TIME_ZONE): string {
  const date = parseDate(value);
  if (!date) return value == null ? '—' : 'Invalid date';
  return getFormatters(timeZone).date.format(date);
}

export function formatDateTimeIST(value: string | Date | null | undefined, timeZone = DEFAULT_TIME_ZONE): string {
  const date = parseDate(value);
  if (!date) return value == null ? '—' : 'Invalid date';
  return `${getFormatters(timeZone).dateTime.format(date)} ${timeZoneLabel(date, timeZone)}`;
}

export function formatTimeIST(value: string | Date | null | undefined, timeZone = DEFAULT_TIME_ZONE): string {
  const date = parseDate(value);
  if (!date) return value == null ? '—' : 'Invalid date';
  return `${getFormatters(timeZone).time.format(date)} ${timeZoneLabel(date, timeZone)}`;
}
