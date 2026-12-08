export type InvoiceStatus = 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE';

export interface AllocatableInvoice {
  id: string;
  billingPeriod: string;
  amountDuePaisa: number;
  allocatedPaisa: number;
  dueDate: Date;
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
  now?: Date;
}): InvoiceStatus {
  const { amountDuePaisa, allocatedPaisa, dueDate, now = new Date() } = params;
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

/**
 * Deterministic payment allocation planner:
 * 1. If targetBillingPeriod (or targetInvoiceId) is provided and has remaining balance, allocate there first.
 * 2. Allocate remaining amount to oldest unpaid invoices in chronological billingPeriod order.
 * 3. Any surplus above all open invoice balances becomes unallocated customer credit.
 */
export function planPaymentAllocation(params: {
  paymentAmountPaisa: number;
  invoices: AllocatableInvoice[];
  targetBillingPeriod?: string | null;
  now?: Date;
}): AllocationPlanResult {
  const { paymentAmountPaisa, invoices, targetBillingPeriod, now = new Date() } = params;
  if (!Number.isInteger(paymentAmountPaisa) || paymentAmountPaisa <= 0) {
    throw new Error('Payment amount must be a positive integer in paisa');
  }

  const ordered = [...invoices].sort((a, b) => a.billingPeriod.localeCompare(b.billingPeriod));
  if (targetBillingPeriod) {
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

export function calculateCustomerFinancialSummary(params: {
  invoices: Array<{ amountDuePaisa: number; allocatedPaisa: number; status: InvoiceStatus }>;
  totalVerifiedPaymentsPaisa: number;
  totalAllocatedPaisa: number;
}) {
  const totalBilledPaisa = params.invoices.reduce((sum, inv) => sum + inv.amountDuePaisa, 0);
  const totalPaidAgainstInvoicesPaisa = params.invoices.reduce(
    (sum, inv) => sum + Math.min(inv.amountDuePaisa, inv.allocatedPaisa),
    0
  );
  const totalOutstandingPaisa = Math.max(0, totalBilledPaisa - totalPaidAgainstInvoicesPaisa);
  const availableCreditPaisa = Math.max(
    0,
    params.totalVerifiedPaymentsPaisa - params.totalAllocatedPaisa
  );

  let paidMonths = 0;
  let partialMonths = 0;
  let pendingMonths = 0;
  let overdueMonths = 0;

  for (const inv of params.invoices) {
    if (inv.status === 'PAID') paidMonths++;
    else if (inv.status === 'PARTIAL') partialMonths++;
    else if (inv.status === 'OVERDUE') overdueMonths++;
    else pendingMonths++;
  }

  return {
    totalBilledPaisa,
    totalPaidPaisa: params.totalVerifiedPaymentsPaisa,
    totalOutstandingPaisa,
    availableCreditPaisa,
    paidMonths,
    partialMonths,
    pendingMonths,
    overdueMonths,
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
