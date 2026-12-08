import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInvoiceStatus,
  planPaymentAllocation,
  calculateCustomerFinancialSummary,
  calculateWorkerCustody,
} from './allocations';

test('calculateInvoiceStatus handles PAID, PARTIAL, OVERDUE, PENDING', () => {
  const pastDue = new Date('2026-10-10T18:59:59Z');
  const futureDue = new Date('2026-12-28T18:59:59Z');
  const now = new Date('2026-12-07T10:00:00Z');

  assert.equal(
    calculateInvoiceStatus({ amountDuePaisa: 200000, allocatedPaisa: 200000, dueDate: pastDue, now }),
    'PAID'
  );
  assert.equal(
    calculateInvoiceStatus({ amountDuePaisa: 200000, allocatedPaisa: 120000, dueDate: pastDue, now }),
    'PARTIAL'
  );
  assert.equal(
    calculateInvoiceStatus({ amountDuePaisa: 200000, allocatedPaisa: 0, dueDate: pastDue, now }),
    'OVERDUE'
  );
  assert.equal(
    calculateInvoiceStatus({ amountDuePaisa: 200000, allocatedPaisa: 0, dueDate: futureDue, now }),
    'PENDING'
  );
});

test('planPaymentAllocation allocates to target month first, then oldest unpaid, then credit', () => {
  const now = new Date('2026-12-07T10:00:00Z');
  const invoices = [
    {
      id: 'inv-sep',
      billingPeriod: '2026-09',
      amountDuePaisa: 200000,
      allocatedPaisa: 0,
      dueDate: new Date('2026-09-10T18:59:59Z'),
    },
    {
      id: 'inv-oct',
      billingPeriod: '2026-10',
      amountDuePaisa: 200000,
      allocatedPaisa: 120000,
      dueDate: new Date('2026-10-10T18:59:59Z'),
    },
    {
      id: 'inv-nov',
      billingPeriod: '2026-11',
      amountDuePaisa: 200000,
      allocatedPaisa: 0,
      dueDate: new Date('2026-11-10T18:59:59Z'),
    },
  ];

  // Pay Rs 1,000 targeting Oct -> Rs 800 finishes Oct, Rs 200 goes to oldest unpaid (Sep)
  const res = planPaymentAllocation({
    paymentAmountPaisa: 100000,
    invoices,
    targetBillingPeriod: '2026-10',
    now,
  });

  assert.equal(res.allocations.length, 2);
  assert.equal(res.allocations[0].invoiceId, 'inv-oct');
  assert.equal(res.allocations[0].allocatedAmountPaisa, 80000);
  assert.equal(res.allocations[0].newStatus, 'PAID');
  assert.equal(res.allocations[1].invoiceId, 'inv-sep');
  assert.equal(res.allocations[1].allocatedAmountPaisa, 20000);
  assert.equal(res.allocations[1].newStatus, 'PARTIAL');
  assert.equal(res.unallocatedCreditPaisa, 0);

  // Overpayment leaves credit
  const overRes = planPaymentAllocation({
    paymentAmountPaisa: 600000,
    invoices,
    now,
  });
  assert.equal(overRes.allocations.length, 3);
  assert.equal(overRes.unallocatedCreditPaisa, 120000);
});

test('calculateCustomerFinancialSummary and calculateWorkerCustody compute exact paisa totals', () => {
  const summary = calculateCustomerFinancialSummary({
    invoices: [
      { amountDuePaisa: 200000, allocatedPaisa: 200000, status: 'PAID' },
      { amountDuePaisa: 200000, allocatedPaisa: 120000, status: 'PARTIAL' },
      { amountDuePaisa: 200000, allocatedPaisa: 0, status: 'PENDING' },
    ],
    totalVerifiedPaymentsPaisa: 350000,
    totalAllocatedPaisa: 320000,
  });

  assert.equal(summary.totalBilledPaisa, 600000);
  assert.equal(summary.totalOutstandingPaisa, 280000);
  assert.equal(summary.availableCreditPaisa, 30000);
  assert.equal(summary.paidMonths, 1);
  assert.equal(summary.partialMonths, 1);
  assert.equal(summary.pendingMonths, 1);

  const custody = calculateWorkerCustody({
    verifiedCashCollectedPaisa: 2500000,
    confirmedHandoversPaisa: 2000000,
    reversalsPaisa: 100000,
  });
  assert.equal(custody.cashHeldPaisa, 400000);
});
