const KARACHI_TZ = 'Asia/Karachi';

export function getKarachiDateParts(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  period: string;
  isoDate: string;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: KARACHI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const period = `${map.year}-${map.month}`;
  const isoDate = `${map.year}-${map.month}-${map.day}`;
  return { year, month, day, period, isoDate };
}

export function getCurrentBillingPeriod(date: Date = new Date()): string {
  return getKarachiDateParts(date).period;
}

export function isValidBillingPeriod(period: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period);
}

export function computeDueDateForPeriod(billingPeriod: string, dueDay: number): Date {
  const [yearStr, monthStr] = billingPeriod.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clampedDay = Math.max(1, Math.min(dueDay, lastDayOfMonth));
  // 23:59:59 Asia/Karachi (UTC+05:00) = 18:59:59 UTC on that day
  return new Date(Date.UTC(year, month - 1, clampedDay, 18, 59, 59, 999));
}

export function formatPeriodLabel(billingPeriod: string): string {
  if (!isValidBillingPeriod(billingPeriod)) return billingPeriod;
  const [yearStr, monthStr] = billingPeriod.split('-');
  const d = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, 15));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

export function listRecentPeriods(count: number = 6, fromDate: Date = new Date()): string[] {
  const { year, month } = getKarachiDateParts(fromDate);
  const periods: string[] = [];
  for (let i = 0; i < count; i++) {
    const totalMonths = year * 12 + (month - 1) - i;
    const y = Math.floor(totalMonths / 12);
    const m = (totalMonths % 12) + 1;
    periods.push(`${y}-${String(m).padStart(2, '0')}`);
  }
  return periods;
}

export function formatKarachiDateTime(dateInput: Date | string): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: KARACHI_TZ,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatKarachiDate(dateInput: Date | string): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: KARACHI_TZ,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  }).format(date);
}

export function addMonthsToBillingPeriod(billingPeriod: string, offsetMonths: number): string {
  if (!isValidBillingPeriod(billingPeriod)) return billingPeriod;
  const [yearStr, monthStr] = billingPeriod.split('-');
  const totalMonths = Number(yearStr) * 12 + (Number(monthStr) - 1) + offsetMonths;
  const y = Math.floor(totalMonths / 12);
  const m = (totalMonths % 12) + 1;
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function compareBillingPeriods(a: string, b: string): number {
  return a.localeCompare(b);
}

export function getBillingCycleAnchorDay(
  billingStartDate: Date | string | null | undefined,
  explicitAnchorDay?: number | null
): number {
  if (
    typeof explicitAnchorDay === 'number' &&
    Number.isInteger(explicitAnchorDay) &&
    explicitAnchorDay >= 1 &&
    explicitAnchorDay <= 31
  ) {
    return explicitAnchorDay;
  }
  if (!billingStartDate) return 1;
  const d = typeof billingStartDate === 'string' ? new Date(billingStartDate) : billingStartDate;
  if (Number.isNaN(d.getTime())) return 1;
  return getKarachiDateParts(d).day;
}

/**
 * Computes exact customer-specific billing period boundaries using [periodStartDate, periodEndDate)
 * (start-inclusive, end-exclusive) and preserves anchorDay with explicit month-end clamping
 * (e.g. Jan 31 -> Feb 28/29 -> Mar 31, or Dec 25 -> Jan 25 crossing calendar year).
 */
export function computeCustomerCycleDates(params: {
  billingPeriod: string;
  anchorDay?: number | null;
  billingStartDate?: Date | string | null;
  dueDay?: number | null;
  graceDays?: number | null;
}): {
  anchorDay: number;
  periodStartDate: Date;
  periodEndDate: Date;
  dueDate: Date;
  crossesMonth: boolean;
  crossesYear: boolean;
} {
  if (!isValidBillingPeriod(params.billingPeriod)) {
    throw new Error(`Invalid billing period: ${params.billingPeriod}`);
  }
  const anchorDay = getBillingCycleAnchorDay(params.billingStartDate, params.anchorDay);
  const [startYearStr, startMonthStr] = params.billingPeriod.split('-');
  const startYear = Number(startYearStr);
  const startMonth = Number(startMonthStr);
  const lastDayStart = new Date(Date.UTC(startYear, startMonth, 0)).getUTCDate();
  const clampedStartDay = Math.max(1, Math.min(anchorDay, lastDayStart));

  const nextPeriod = addMonthsToBillingPeriod(params.billingPeriod, 1);
  const [endYearStr, endMonthStr] = nextPeriod.split('-');
  const endYear = Number(endYearStr);
  const endMonth = Number(endMonthStr);
  const lastDayEnd = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
  const clampedEndDay = Math.max(1, Math.min(anchorDay, lastDayEnd));

  // Store at 00:00:00 UTC (= 05:00:00 Asia/Karachi) so both UTC & Asia/Karachi resolve to identical calendar dates
  const periodStartDate = new Date(Date.UTC(startYear, startMonth - 1, clampedStartDay, 0, 0, 0, 0));
  const periodEndDate = new Date(Date.UTC(endYear, endMonth - 1, clampedEndDay, 0, 0, 0, 0));

  let dueDate: Date;
  if (typeof params.graceDays === 'number' && params.graceDays >= 0) {
    const graceMs = params.graceDays * 24 * 60 * 60 * 1000;
    const target = new Date(periodStartDate.getTime() + graceMs);
    dueDate = new Date(
      Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate(), 18, 59, 59, 999)
    );
  } else {
    const dueDay = Math.max(1, Math.min(31, params.dueDay ?? Math.min(28, anchorDay + 10)));
    if (anchorDay === 1) {
      dueDate = computeDueDateForPeriod(params.billingPeriod, dueDay);
    } else if (dueDay >= clampedStartDay) {
      const clampedDue = Math.min(dueDay, lastDayStart);
      dueDate = new Date(Date.UTC(startYear, startMonth - 1, clampedDue, 18, 59, 59, 999));
    } else {
      // Due day falls in the second half of the cycle (next calendar month)
      const clampedDue = Math.min(dueDay, lastDayEnd);
      dueDate = new Date(Date.UTC(endYear, endMonth - 1, clampedDue, 18, 59, 59, 999));
    }
  }

  return {
    anchorDay,
    periodStartDate,
    periodEndDate,
    dueDate,
    crossesMonth: startYear !== endYear || startMonth !== endMonth,
    crossesYear: startYear !== endYear,
  };
}

export function formatBillingDateRange(
  startInput: Date | string,
  endInput: Date | string,
  options?: { includeYear?: 'auto' | 'always' | 'never' }
): string {
  const start = typeof startInput === 'string' ? new Date(startInput) : startInput;
  const end = typeof endInput === 'string' ? new Date(endInput) : endInput;
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';

  const sParts = getKarachiDateParts(start);
  const eParts = getKarachiDateParts(end);
  const includeYearMode = options?.includeYear ?? 'auto';
  const showYear =
    includeYearMode === 'always' || (includeYearMode === 'auto' && sParts.year !== eParts.year);

  const fmtMonth = (d: Date) =>
    new Intl.DateTimeFormat('en-US', { timeZone: KARACHI_TZ, month: 'short' }).format(d);

  const sLabel = showYear
    ? `${sParts.day} ${fmtMonth(start)} ${sParts.year}`
    : `${sParts.day} ${fmtMonth(start)}`;
  const eLabel = showYear
    ? `${eParts.day} ${fmtMonth(end)} ${eParts.year}`
    : `${eParts.day} ${fmtMonth(end)}`;

  return `${sLabel} – ${eLabel}`;
}

export function buildInvoiceNumber(billingPeriod: string, uniqueId: string): string {
  const compactPeriod = billingPeriod.replace('-', '');
  const suffix = uniqueId.slice(-5).toUpperCase();
  return `INV-${compactPeriod}-${suffix}`;
}

