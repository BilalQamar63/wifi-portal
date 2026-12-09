import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInvoiceStatus,
  getInvoiceTimelineStatus,
  planPaymentAllocation,
  planCreditAllocation,
  calculateCustomerFinancialSummary,
  calculateWorkerCustody,
} from './allocations';
import {
  addMonthsToBillingPeriod,
  computeCustomerCycleDates,
  formatBillingDateRange,
} from '../utils/timezone';

test('calculateInvoiceStatus handles PAID, PARTIAL, OVERDUE, PENDING, CANCELLED', () => {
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
  assert.equal(
    calculateInvoiceStatus({
      amountDuePaisa: 200000,
      allocatedPaisa: 0,
      dueDate: pastDue,
      currentStatus: 'CANCELLED',
      now,
    }),
    'CANCELLED'
  );
});

test('computeCustomerCycleDates supports 25th-to-25th cycles, year boundary crossing, and 31-day clamping', () => {
  // Dec 25 -> Jan 25 crossing calendar year
  const decCycle = computeCustomerCycleDates({
    billingPeriod: '2026-12',
    anchorDay: 25,
    dueDay: 5, // falls in Jan 2027
  });
  assert.equal(decCycle.periodStartDate.toISOString().slice(0, 10), '2026-12-25');
  assert.equal(decCycle.periodEndDate.toISOString().slice(0, 10), '2027-01-25');
  assert.equal(decCycle.crossesMonth, true);
  assert.equal(decCycle.crossesYear, true);
  assert.equal(decCycle.dueDate.toISOString().slice(0, 10), '2027-01-05');
  assert.equal(
    formatBillingDateRange(decCycle.periodStartDate, decCycle.periodEndDate),
    '25 Dec 2026 – 25 Jan 2027'
  );

  // Month-end clamping for day 31: Jan 31 -> Feb 28 (2026 non-leap) -> Mar 31
  const jan31 = computeCustomerCycleDates({ billingPeriod: '2026-01', anchorDay: 31, graceDays: 10 });
  assert.equal(jan31.periodStartDate.toISOString().slice(0, 10), '2026-01-31');
  assert.equal(jan31.periodEndDate.toISOString().slice(0, 10), '2026-02-28');

  const febClamped = computeCustomerCycleDates({ billingPeriod: '2026-02', anchorDay: 31, graceDays: 10 });
  assert.equal(febClamped.periodStartDate.toISOString().slice(0, 10), '2026-02-28');
  assert.equal(febClamped.periodEndDate.toISOString().slice(0, 10), '2026-03-31');

  // Leap year check (2024)
  const leapFeb = computeCustomerCycleDates({ billingPeriod: '2024-02', anchorDay: 31, graceDays: 10 });
  assert.equal(leapFeb.periodStartDate.toISOString().slice(0, 10), '2024-02-29');
  assert.equal(leapFeb.periodEndDate.toISOString().slice(0, 10), '2024-03-31');
  assert.equal(addMonthsToBillingPeriod('2026-12', 1), '2027-01');
});

test('getInvoiceTimelineStatus maps PAID, PARTIALLY_PAID, UNPAID, OVERDUE, UPCOMING, CANCELLED', () => {
  const now = new Date('2026-12-10T10:00:00Z');
  assert.equal(
    getInvoiceTimelineStatus({
      status: 'PENDING',
      billingPeriod: '2026-12',
      periodStartDate: new Date('2026-12-01T00:00:00Z'),
      dueDate: new Date('2026-12-20T18:59:59Z'),
      amountDuePaisa: 200000,
      allocatedPaisa: 0,
      currentBillingPeriod: '2026-12',
      now,
    }),
    'UNPAID'
  );
  assert.equal(
    getInvoiceTimelineStatus({
      status: 'PENDING',
      billingPeriod: '2027-01',
      periodStartDate: new Date('2027-01-01T00:00:00Z'),
      dueDate: new Date('2027-01-20T18:59:59Z'),
      amountDuePaisa: 200000,
      allocatedPaisa: 0,
      currentBillingPeriod: '2026-12',
      now,
    }),
    'UPCOMING'
  );
  assert.equal(
    getInvoiceTimelineStatus({
      status: 'PENDING',
      billingPeriod: '2026-11',
      periodStartDate: new Date('2026-11-01T00:00:00Z'),
      dueDate: new Date('2026-11-20T18:59:59Z'),
      amountDuePaisa: 200000,
      allocatedPaisa: 0,
      currentBillingPeriod: '2026-12',
      now,
    }),
    'OVERDUE'
  );
  assert.equal(
    getInvoiceTimelineStatus({
      status: 'CANCELLED',
      billingPeriod: '2026-10',
      dueDate: new Date('2026-10-20T18:59:59Z'),
      amountDuePaisa: 200000,
      allocatedPaisa: 0,
      currentBillingPeriod: '2026-12',
      now,
    }),
    'CANCELLED'
  );
});

test('planPaymentAllocation allocates to target month, selectedInvoiceIds, or oldest unpaid, and leaves credit', () => {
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
    {
      id: 'inv-jan',
      billingPeriod: '2027-01',
      amountDuePaisa: 200000,
      allocatedPaisa: 0,
      dueDate: new Date('2027-01-10T18:59:59Z'),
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

  // Explicit multi-month selection (e.g. Nov + future Jan) with excess leaving customer credit
  const multiMonthRes = planPaymentAllocation({
    paymentAmountPaisa: 500000, // Rs 5,000
    invoices,
    selectedInvoiceIds: ['inv-nov', 'inv-jan'],
    now,
  });
  assert.equal(multiMonthRes.allocations.length, 2);
  assert.equal(multiMonthRes.allocations[0].invoiceId, 'inv-nov');
  assert.equal(multiMonthRes.allocations[0].allocatedAmountPaisa, 200000);
  assert.equal(multiMonthRes.allocations[1].invoiceId, 'inv-jan');
  assert.equal(multiMonthRes.allocations[1].allocatedAmountPaisa, 200000);
  assert.equal(multiMonthRes.unallocatedCreditPaisa, 100000);

  // Allocate credit cleanly to Sep
  const creditPlan = planCreditAllocation({
    availableCreditPaisa: 100000,
    invoices,
    selectedInvoiceIds: ['inv-sep'],
    now,
  });
  assert.equal(creditPlan.allocations.length, 1);
  assert.equal(creditPlan.allocations[0].invoiceId, 'inv-sep');
  assert.equal(creditPlan.allocations[0].allocatedAmountPaisa, 100000);
  assert.equal(creditPlan.unallocatedCreditPaisa, 0);
});

test('calculateCustomerFinancialSummary separates Old, Current, Upcoming, Prepaid, and Credit accurately', () => {
  const now = new Date('2026-12-10T10:00:00Z');
  const summary = calculateCustomerFinancialSummary({
    invoices: [
      {
        billingPeriod: '2026-10',
        periodStartDate: new Date('2026-10-01T00:00:00Z'),
        periodEndDate: new Date('2026-11-01T00:00:00Z'),
        dueDate: new Date('2026-10-15T18:59:59Z'),
        amountDuePaisa: 200000,
        allocatedPaisa: 120000,
        status: 'PARTIAL',
      },
      {
        billingPeriod: '2026-11',
        periodStartDate: new Date('2026-11-01T00:00:00Z'),
        periodEndDate: new Date('2026-12-01T00:00:00Z'),
        dueDate: new Date('2026-11-15T18:59:59Z'),
        amountDuePaisa: 200000,
        allocatedPaisa: 0,
        status: 'CANCELLED', // Excluded from active dues
      },
      {
        billingPeriod: '2026-12',
        periodStartDate: new Date('2026-12-01T00:00:00Z'),
        periodEndDate: new Date('2027-01-01T00:00:00Z'),
        dueDate: new Date('2026-12-20T18:59:59Z'),
        amountDuePaisa: 200000,
        allocatedPaisa: 0,
        status: 'PENDING',
      },
      {
        billingPeriod: '2027-01',
        periodStartDate: new Date('2027-01-01T00:00:00Z'),
        periodEndDate: new Date('2027-02-01T00:00:00Z'),
        dueDate: new Date('2027-01-20T18:59:59Z'),
        amountDuePaisa: 200000,
        allocatedPaisa: 200000, // Prepaid!
        status: 'PAID',
      },
      {
        billingPeriod: '2027-02',
        periodStartDate: new Date('2027-02-01T00:00:00Z'),
        periodEndDate: new Date('2027-03-01T00:00:00Z'),
        dueDate: new Date('2027-02-20T18:59:59Z'),
        amountDuePaisa: 200000,
        allocatedPaisa: 0, // Upcoming generated bill
        status: 'PENDING',
      },
    ],
    totalVerifiedPaymentsPaisa: 370000,
    totalAllocatedPaisa: 320000,
    currentBillingPeriod: '2026-12',
    now,
  });

  assert.equal(summary.previousOutstandingPaisa, 80000); // Oct remaining Rs 800
  assert.equal(summary.currentOutstandingPaisa, 200000); // Dec remaining Rs 2,000
  assert.equal(summary.upcomingInvoicesPaisa, 200000); // Feb upcoming Rs 2,000
  assert.equal(summary.prepaidPaisa, 200000); // Jan prepaid Rs 2,000
  assert.equal(summary.availableCreditPaisa, 50000); // Rs 500 unallocated verified credit
  assert.equal(summary.totalOutstandingPaisa, 480000); // 80k + 200k + 200k
  assert.equal(summary.cancelledMonths, 1);
  assert.equal(summary.upcomingMonths, 1);

  const custody = calculateWorkerCustody({
    verifiedCashCollectedPaisa: 2500000,
    confirmedHandoversPaisa: 2000000,
    reversalsPaisa: 100000,
  });
  assert.equal(custody.cashHeldPaisa, 400000);
});

