export function toPaisa(pkrAmount: number | string): number {
  const num = typeof pkrAmount === 'string' ? Number(pkrAmount.trim()) : pkrAmount;
  if (!Number.isFinite(num) || num < 0) {
    throw new Error('Invalid PKR amount');
  }
  return Math.round(num * 100);
}

export function toPkr(paisa: number): number {
  return Math.round(paisa) / 100;
}

export function formatPkr(paisa: number, options?: { showDecimals?: boolean }): string {
  const safePaisa = Number.isFinite(paisa) ? Math.round(paisa) : 0;
  const pkr = safePaisa / 100;
  const hasRemainder = safePaisa % 100 !== 0;
  const decimals = options?.showDecimals ?? hasRemainder ? 2 : 0;
  const formatted = new Intl.NumberFormat('en-PK', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(pkr));
  return safePaisa < 0 ? `-Rs. ${formatted}` : `Rs. ${formatted}`;
}
