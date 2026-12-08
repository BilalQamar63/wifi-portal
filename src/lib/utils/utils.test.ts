import test from 'node:test';
import assert from 'node:assert/strict';
import { toPaisa, toPkr, formatPkr } from './money';
import { normalizePhone, isValidNormalizedPhone, formatDisplayPhone } from './phone';
import { computeDueDateForPeriod, isValidBillingPeriod } from './timezone';

test('money conversion avoids floating point errors', () => {
  assert.equal(toPaisa(2000), 200000);
  assert.equal(toPaisa('1999.99'), 199999);
  assert.equal(toPkr(199999), 1999.99);
  assert.equal(formatPkr(25000000), 'Rs. 250,000');
});

test('phone normalization standardizes Pakistani formats', () => {
  assert.equal(normalizePhone('0300-1234567'), '923001234567');
  assert.equal(normalizePhone('+92 321 9876543'), '923219876543');
  assert.equal(normalizePhone('00923331112222'), '923331112222');
  assert.equal(isValidNormalizedPhone('923001234567'), true);
  assert.equal(isValidNormalizedPhone('123'), false);
  assert.equal(formatDisplayPhone('923001234567'), '0300-1234567');
});

test('timezone due date clamps to end of February properly', () => {
  assert.equal(isValidBillingPeriod('2026-02'), true);
  assert.equal(isValidBillingPeriod('2026-13'), false);
  const due = computeDueDateForPeriod('2026-02', 31);
  assert.equal(due.toISOString(), '2026-02-28T18:59:59.999Z');
});
