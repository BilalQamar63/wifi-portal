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
