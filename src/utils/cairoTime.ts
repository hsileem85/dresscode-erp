export const CAIRO_TIME_ZONE = 'Africa/Cairo';

export interface CairoDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function toValidDate(input?: Date | string | number | null): Date | null {
  if (input === null || input === undefined || input === '') return null;
  const d = input instanceof Date ? input : new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}

const cairoPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  numberingSystem: 'latn',
});

/**
 * Extracts numeric date/time components in Egypt timezone (Africa/Cairo).
 */
export function getCairoDateParts(input: Date | string | number = new Date()): CairoDateParts | null {
  const d = toValidDate(input);
  if (!d) return null;

  const parts = cairoPartsFormatter.formatToParts(d);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const part of parts) {
    if (part.type === 'year') year = Number(part.value);
    else if (part.type === 'month') month = Number(part.value);
    else if (part.type === 'day') day = Number(part.value);
    else if (part.type === 'hour') hour = Number(part.value) % 24;
    else if (part.type === 'minute') minute = Number(part.value);
    else if (part.type === 'second') second = Number(part.value);
  }

  return { year, month, day, hour, minute, second };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Returns YYYY-MM-DD for the given instant (default: now) in Egypt timezone (Africa/Cairo).
 * Replaces `new Date().toISOString().slice(0, 10)` which wrongly uses UTC.
 */
export function getCairoTodayISO(date: Date = new Date()): string {
  const p = getCairoDateParts(date);
  if (!p) return '';
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/**
 * Returns the 4-digit calendar year in Egypt timezone (Africa/Cairo).
 */
export function getCairoYear(date: Date = new Date()): number {
  const p = getCairoDateParts(date);
  return p ? p.year : date.getUTCFullYear();
}

/**
 * Returns YYYY-MM-DD shifted by `daysAgo` calendar days relative to Cairo's current date.
 */
export function getCairoDateOffsetISO(daysAgo: number, baseDate: Date = new Date()): string {
  const p = getCairoDateParts(baseDate);
  if (!p) return '';
  const shifted = new Date(Date.UTC(p.year, p.month - 1, p.day - daysAgo));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(
    shifted.getUTCDate()
  )}`;
}

/**
 * Returns YYYY-MM-01 for the Cairo month shifted back by `monthsAgo` months (0 = current month).
 */
export function getCairoMonthStartISO(monthsAgo = 0, baseDate: Date = new Date()): string {
  const p = getCairoDateParts(baseDate);
  if (!p) return '';
  const shifted = new Date(Date.UTC(p.year, p.month - 1 - monthsAgo, 1));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-01`;
}

/**
 * Returns a compact Cairo timestamp `YYYYMMDD-HHMM` for document/reconciliation numbers.
 */
export function getCairoStampCompact(date: Date = new Date()): string {
  const p = getCairoDateParts(date);
  if (!p) return '';
  return `${p.year}${pad2(p.month)}${pad2(p.day)}-${pad2(p.hour)}${pad2(p.minute)}`;
}

/**
 * Converts a timestamp (ISO/Date) to its Cairo calendar date `YYYY-MM-DD`.
 * Leaves pure `YYYY-MM-DD` date strings untouched.
 */
export function toCairoISODate(input?: string | Date | number | null): string {
  if (input === null || input === undefined) return '';
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  }
  const d = toValidDate(input);
  if (!d) return typeof input === 'string' ? input.slice(0, 10) : '';
  return getCairoTodayISO(d);
}

/**
 * Formats time (HH:MM or HH:MM:SS) in Arabic (Egypt) using Africa/Cairo timezone.
 */
export function formatCairoTime(
  input: Date | string | number = new Date(),
  options?: { includeSeconds?: boolean }
): string {
  const d = toValidDate(input);
  if (!d) return '—';
  return d.toLocaleTimeString('ar-EG', {
    timeZone: CAIRO_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    ...(options?.includeSeconds ? { second: '2-digit' } : {}),
  });
}

/**
 * Formats calendar date in Arabic (Egypt) using Africa/Cairo timezone.
 */
export function formatCairoDate(input: Date | string | number = new Date()): string {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    const [y, m, day] = input.trim().split('-').map(Number);
    const noonUtc = new Date(Date.UTC(y, m - 1, day, 12, 0, 0));
    return noonUtc.toLocaleDateString('ar-EG', { timeZone: CAIRO_TIME_ZONE });
  }
  const d = toValidDate(input);
  if (!d) return '—';
  return d.toLocaleDateString('ar-EG', { timeZone: CAIRO_TIME_ZONE });
}

/**
 * Formats date & time in Egypt timezone (Africa/Cairo).
 * - `badge` (default): `DD/MM/YYYY • HH:MM ص/م` (compact TopBar / settings style)
 * - `full`: full Arabic locale datetime (optionally with seconds for Audit Trail)
 * - `short`: short Arabic month name + time (for Reconciliation sessions)
 */
export function formatCairoDateTime(
  input?: Date | string | number | null,
  options?: { includeSeconds?: boolean; style?: 'badge' | 'full' | 'short' }
): string {
  const d = toValidDate(input);
  if (!d) return '—';

  const style = options?.style ?? 'badge';
  const includeSeconds = Boolean(options?.includeSeconds);

  if (style === 'full') {
    return d.toLocaleString('ar-EG', {
      timeZone: CAIRO_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      ...(includeSeconds ? { second: '2-digit' } : {}),
    });
  }

  if (style === 'short') {
    return new Intl.DateTimeFormat('ar-EG', {
      timeZone: CAIRO_TIME_ZONE,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      ...(includeSeconds ? { second: '2-digit' } : {}),
    }).format(d);
  }

  const p = getCairoDateParts(d);
  if (!p) return '—';
  const time = formatCairoTime(d, { includeSeconds });
  return `${pad2(p.day)}/${pad2(p.month)}/${p.year} • ${time}`;
}
