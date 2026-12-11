/**
 * Normalizes Pakistani mobile and landline numbers to canonical `923XXXXXXXXX` or `92XXXXXXXXXX` form.
 * Accepts formats like `03001234567`, `0300-1234567`, `+92 300 1234567`, `923001234567`.
 */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092')) {
    return '92' + digits.slice(4);
  }
  if (digits.startsWith('92')) {
    return digits;
  }
  if (digits.startsWith('0')) {
    return '92' + digits.slice(1);
  }
  if (digits.startsWith('3') && digits.length === 10) {
    return '92' + digits;
  }
  return digits;
}

export function isValidNormalizedPhone(normalized: string): boolean {
  return /^92\d{9,11}$/.test(normalized);
}

export function formatDisplayPhone(normalized: string): string {
  if (!normalized) return '';
  if (normalized.startsWith('923') && normalized.length === 12) {
    return `0${normalized.slice(2, 5)}-${normalized.slice(5)}`;
  }
  if (normalized.startsWith('92')) {
    return `0${normalized.slice(2)}`;
  }
  return normalized;
}

export function formatPhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}
