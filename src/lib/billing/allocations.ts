import { getCurrentBillingPeriod } from '../utils/timezone';

export type InvoiceStatus = 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'CANCELLED';

export type TimelineStatus =
  | 'PAID'
  | 'PARTIALLY_PAID'
  | 'UNPAID'
  | 'OVERDUE'
  | 'UPCOMING'
  | 'NOT_GENERATED'
  | 'CANCELLED';

export interface AllocatableInvoice {
  id: string;
  billingPeriod: string;
  amountDuePaisa: number;
  allocatedPaisa: number;
  dueDate: Date;
  status?: InvoiceStatus;
}

export interface PlannedAllocation {
  invoiceId: string;
  billingPeriod: string;
  allocatedAmountPaisa: number;
  newTotalAllocatedPaisa: number;
  newStatus: InvoiceStatus;
}

export interface AllocationPlanResult {
  allocations: PlannedAllocation[];
  unallocatedCreditPaisa: number;
}

export function calculateInvoiceStatus(params: {
  amountDuePaisa: number;
  allocatedPaisa: number;
  dueDate: Date;
  currentStatus?: InvoiceStatus;
  now?: Date;
}): InvoiceStatus {
  const { amountDuePaisa, allocatedPaisa, dueDate, currentStatus, now = new Date() } = params;
  if (currentStatus === 'CANCELLED') {
    return 'CANCELLED';
  }
  if (allocatedPaisa >= amountDuePaisa && amountDuePaisa > 0) {
    return 'PAID';
  }
  if (amountDuePaisa <= 0) {
    return 'PAID';
  }
  if (allocatedPaisa > 0) {
    return 'PARTIAL';
  }
  if (now.getTime() > dueDate.getTime()) {
    return 'OVERDUE';
  }
  return 'PENDING';
}

export function getInvoiceTimelineStatus(params: {
  status: InvoiceStatus;
  billingPeriod: string;
  periodStartDate?: Date | string | null;
  dueDate: Date | string;
  amountDuePaisa: number;
  allocatedPaisa: number;
  currentBillingPeriod?: string;
  now?: Date;
}): TimelineStatus {
  const now = params.now ?? new Date();
  const currentPeriod = params.currentBillingPeriod ?? getCurrentBillingPeriod(now);
  const dueDate = typeof params.dueDate === 'string' ? new Date(params.dueDate) : params.dueDate;
  const periodStart = params.periodStartDate
    ? typeof params.periodStartDate === 'string'
      ? new Date(params.periodStartDate)
      : params.periodStartDate
    : null;

  if (params.status === 'CANCELLED') return 'CANCELLED';
  if (
    params.status === 'PAID' ||
    params.amountDuePaisa <= 0 ||
    params.allocatedPaisa >= params.amountDuePaisa
  ) {
    return 'PAID';
  }
  if (params.status === 'PARTIAL' || params.allocatedPaisa > 0) {
    return 'PARTIALLY_PAID';
  }
  if (params.status === 'OVERDUE' || now.getTime() > dueDate.getTime()) {
    return 'OVERDUE';
  }
  const isFuturePeriod =
    (periodStart && periodStart.getTime() > now.getTime()) ||
    params.billingPeriod > currentPeriod;
  if (isFuturePeriod) {
    return 'UPCOMING';
  }
  return 'UNPAID';
}

/**
 * Deterministic payment allocation planner:
 * - Excludes CANCELLED and already-settled invoices.
 * - If selectedInvoiceIds is provided and non-empty, allocates chronologically ONLY to those invoices;
 *   any remainder becomes available customer credit.
 * - Else if targetBillingPeriod is provided and open, allocates there first, then oldest unpaid invoices.
 * - Else allocates oldest unpaid invoices chronologically.
 */
export function planPaymentAllocation(params: {
  paymentAmountPaisa: number;
  invoices: AllocatableInvoice[];
  targetBillingPeriod?: string | null;
  selectedInvoiceIds?: string[] | null;
  now?: Date;
}): AllocationPlanResult {
  const {
    paymentAmountPaisa,
    invoices,
    targetBillingPeriod,
    selectedInvoiceIds,
    now = new Date(),
  } = params;
  if (!Number.isInteger(paymentAmountPaisa) || paymentAmountPaisa <= 0) {
    throw new Error('Payment amount must be a positive integer in paisa');
  }

  let ordered = invoices
    .filter((inv) => inv.status !== 'CANCELLED')
    .sort((a, b) => a.billingPeriod.localeCompare(b.billingPeriod));

  if (selectedInvoiceIds && selectedInvoiceIds.length > 0) {
    const selectedSet = new Set(selectedInvoiceIds);
    ordered = ordered.filter((inv) => selectedSet.has(inv.id));
  } else if (targetBillingPeriod) {
    const idx = ordered.findIndex((inv) => inv.billingPeriod === targetBillingPeriod);
    if (idx > 0) {
      const [target] = ordered.splice(idx, 1);
      ordered.unshift(target);
    }
  }

  let remainingPayment = paymentAmountPaisa;
  const allocations: PlannedAllocation[] = [];

  for (const inv of ordered) {
    if (remainingPayment <= 0) break;
    const unpaid = Math.max(0, inv.amountDuePaisa - inv.allocatedPaisa);
    if (unpaid <= 0) continue;

    const toAllocate = Math.min(remainingPayment, unpaid);
    const newTotalAllocatedPaisa = inv.allocatedPaisa + toAllocate;
    const newStatus = calculateInvoiceStatus({
      amountDuePaisa: inv.amountDuePaisa,
      allocatedPaisa: newTotalAllocatedPaisa,
      dueDate: inv.dueDate,
      currentStatus: inv.status,
      now,
    });

    allocations.push({
      invoiceId: inv.id,
      billingPeriod: inv.billingPeriod,
      allocatedAmountPaisa: toAllocate,
      newTotalAllocatedPaisa,
      newStatus,
    });

    remainingPayment -= toAllocate;
  }

  return {
    allocations,
    unallocatedCreditPaisa: remainingPayment,
  };
}

export function planCreditAllocation(params: {
  availableCreditPaisa: number;
  maxAllocatePaisa?: number;
  invoices: AllocatableInvoice[];
  selectedInvoiceIds?: string[] | null;
  now?: Date;
}): AllocationPlanResult {
  const targetAmount =
    params.maxAllocatePaisa !== undefined
      ? Math.min(params.availableCreditPaisa, params.maxAllocatePaisa)
      : params.availableCreditPaisa;

  if (!Number.isInteger(targetAmount) || targetAmount <= 0) {
    return { allocations: [], unallocatedCreditPaisa: params.availableCreditPaisa };
  }

  const plan = planPaymentAllocation({
    paymentAmountPaisa: targetAmount,
    invoices: params.invoices,
    selectedInvoiceIds: params.selectedInvoiceIds,
    now: params.now,
  });

  const used = plan.allocations.reduce((s, a) => s + a.allocatedAmountPaisa, 0);
  return {
    allocations: plan.allocations,
    unallocatedCreditPaisa: Math.max(0, params.availableCreditPaisa - used),
  };
}

export function calculateCustomerFinancialSummary(params: {
  invoices: Array<{
    amountDuePaisa: number;
    allocatedPaisa: number;
    status: InvoiceStatus;
    billingPeriod?: string;
    periodStartDate?: Date | string | null;
    periodEndDate?: Date | string | null;
    dueDate?: Date | string;
  }>;
  totalVerifiedPaymentsPaisa: number;
  totalAllocatedPaisa: number;
  currentBillingPeriod?: string;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const currentPeriod = params.currentBillingPeriod ?? getCurrentBillingPeriod(now);
  const activeInvoices = params.invoices.filter((inv) => inv.status !== 'CANCELLED');

  const totalBilledPaisa = activeInvoices.reduce((sum, inv) => sum + inv.amountDuePaisa, 0);
  const totalPaidAgainstInvoicesPaisa = activeInvoices.reduce(
    (sum, inv) => sum + Math.min(inv.amountDuePaisa, inv.allocatedPaisa),
    0
  );
  const totalOutstandingPaisa = Math.max(0, totalBilledPaisa - totalPaidAgainstInvoicesPaisa);
  const availableCreditPaisa = Math.max(
    0,
    params.totalVerifiedPaymentsPaisa - params.totalAllocatedPaisa
  );

  let previousOutstandingPaisa = 0;
  let currentOutstandingPaisa = 0;
  let upcomingInvoicesPaisa = 0;
  let prepaidPaisa = 0;

  let paidMonths = 0;
  let partialMonths = 0;
  let pendingMonths = 0;
  let overdueMonths = 0;
  let upcomingMonths = 0;
  let cancelledMonths = 0;

  for (const inv of params.invoices) {
    if (inv.status === 'CANCELLED') {
      cancelledMonths++;
      continue;
    }

    const paidTowardInv = Math.min(inv.amountDuePaisa, inv.allocatedPaisa);
    const remaining = Math.max(0, inv.amountDuePaisa - paidTowardInv);

    const periodStart = inv.periodStartDate
      ? typeof inv.periodStartDate === 'string'
        ? new Date(inv.periodStartDate)
        : inv.periodStartDate
      : null;

    const isUpcomingPeriod =
      (periodStart && periodStart.getTime() > now.getTime()) ||
      (inv.billingPeriod !== undefined && inv.billingPeriod > currentPeriod);

    const isCurrentPeriod =
      !isUpcomingPeriod &&
      ((periodStart &&
        inv.periodEndDate &&
        periodStart.getTime() <= now.getTime() &&
        now.getTime() <
          (typeof inv.periodEndDate === 'string'
            ? new Date(inv.periodEndDate)
            : inv.periodEndDate
          ).getTime()) ||
        inv.billingPeriod === currentPeriod);

    if (isUpcomingPeriod) {
      upcomingInvoicesPaisa += remaining;
      prepaidPaisa += paidTowardInv;
    } else if (isCurrentPeriod) {
      currentOutstandingPaisa += remaining;
    } else {
      previousOutstandingPaisa += remaining;
    }

    const timelineStatus = inv.dueDate && inv.billingPeriod
      ? getInvoiceTimelineStatus({
          status: inv.status,
          billingPeriod: inv.billingPeriod,
          periodStartDate: inv.periodStartDate,
          dueDate: inv.dueDate,
          amountDuePaisa: inv.amountDuePaisa,
          allocatedPaisa: inv.allocatedPaisa,
          currentBillingPeriod: currentPeriod,
          now,
        })
      : inv.status === 'PARTIAL'
      ? 'PARTIALLY_PAID'
      : inv.status === 'PENDING'
      ? 'UNPAID'
      : inv.status;

    if (timelineStatus === 'PAID') paidMonths++;
    else if (timelineStatus === 'PARTIALLY_PAID') partialMonths++;
    else if (timelineStatus === 'OVERDUE') overdueMonths++;
    else if (timelineStatus === 'UPCOMING') upcomingMonths++;
    else pendingMonths++;
  }

  return {
    totalBilledPaisa,
    totalPaidPaisa: params.totalVerifiedPaymentsPaisa,
    totalVerifiedPaymentsPaisa: params.totalVerifiedPaymentsPaisa,
    totalOutstandingPaisa,
    previousOutstandingPaisa,
    currentOutstandingPaisa,
    upcomingInvoicesPaisa,
    prepaidPaisa,
    availableCreditPaisa,
    paidMonths,
    partialMonths,
    pendingMonths,
    overdueMonths,
    upcomingMonths,
    cancelledMonths,
  };
}

export function calculateWorkerCustody(params: {
  verifiedCashCollectedPaisa: number;
  confirmedHandoversPaisa: number;
  reversalsPaisa: number;
}) {
  const cashHeldPaisa =
    params.verifiedCashCollectedPaisa - params.confirmedHandoversPaisa - params.reversalsPaisa;
  return {
    verifiedCashCollectedPaisa: params.verifiedCashCollectedPaisa,
    confirmedHandoversPaisa: params.confirmedHandoversPaisa,
    reversalsPaisa: params.reversalsPaisa,
    cashHeldPaisa: Math.max(0, cashHeldPaisa),
  };
}

