import { Types, type ClientSession } from 'mongoose';
import { runInTransaction } from '../db/connect';
import {
  CustomerModel,
  InvoiceModel,
  PaymentAllocationModel,
  PaymentModel,
  ProviderModel,
} from '../db/models';
import {
  addMonthsToBillingPeriod,
  buildInvoiceNumber,
  computeCustomerCycleDates,
  getCurrentBillingPeriod,
  getKarachiDateParts,
  isValidBillingPeriod,
} from '../../lib/utils/timezone';
import { calculateInvoiceStatus } from '../../lib/billing/allocations';
import { createNotification, recordAuditLog } from './auditAndNotify';

export async function refreshOverdueInvoices(providerId?: Types.ObjectId | string): Promise<number> {
  const now = new Date();
  const filter: Record<string, unknown> = {
    status: 'PENDING',
    dueDate: { $lt: now },
  };
  if (providerId) {
    filter.providerId = providerId;
  }
  const res = await InvoiceModel.updateMany(filter, { $set: { status: 'OVERDUE' } });
  return res.modifiedCount;
}

async function createInvoiceWithAutoCreditInTx(params: {
  providerId: Types.ObjectId;
  customer: {
    _id: Types.ObjectId;
    packageSpeed: string;
    monthlyPricePaisa: number;
    billingStartDate: Date;
    billingCycleAnchorDay?: number | null;
    dueDay: number;
    graceDays?: number | null;
  };
  billingPeriod: string;
  now: Date;
  session: ClientSession;
}): Promise<{ created: boolean; autoAllocated: boolean; invoiceId?: Types.ObjectId }> {
  const existing = await InvoiceModel.findOne({
    providerId: params.providerId,
    customerId: params.customer._id,
    billingPeriod: params.billingPeriod,
  })
    .session(params.session)
    .lean();

  if (existing) {
    return { created: false, autoAllocated: false, invoiceId: existing._id };
  }

  const cycle = computeCustomerCycleDates({
    billingPeriod: params.billingPeriod,
    anchorDay: params.customer.billingCycleAnchorDay,
    billingStartDate: params.customer.billingStartDate,
    dueDay: params.customer.dueDay,
    graceDays: params.customer.graceDays,
  });

  const invId = new Types.ObjectId();
  const initialStatus = params.now.getTime() > cycle.dueDate.getTime() ? 'OVERDUE' : 'PENDING';

  const [invoice] = await InvoiceModel.create(
    [
      {
        _id: invId,
        providerId: params.providerId,
        customerId: params.customer._id,
        billingPeriod: params.billingPeriod,
        invoiceNumber: buildInvoiceNumber(params.billingPeriod, String(invId)),
        periodStartDate: cycle.periodStartDate,
        periodEndDate: cycle.periodEndDate,
        packageSpeedSnapshot: params.customer.packageSpeed,
        monthlyPricePaisa: params.customer.monthlyPricePaisa,
        originalAmountPaisa: params.customer.monthlyPricePaisa,
        adjustmentPaisa: 0,
        adjustmentReason: '',
        amountDuePaisa: params.customer.monthlyPricePaisa,
        dueDate: cycle.dueDate,
        status: initialStatus,
      },
    ],
    { session: params.session }
  );

  let autoAllocated = false;
  const verifiedPayments = await PaymentModel.find({
    providerId: params.providerId,
    customerId: params.customer._id,
    verificationStatus: 'VERIFIED',
    paymentSource: { $ne: 'REVERSAL' },
    amountPaisa: { $gt: 0 },
  })
    .sort({ createdAt: 1 })
    .session(params.session)
    .lean();

  if (verifiedPayments.length > 0) {
    const paymentIds = verifiedPayments.map((p) => p._id);
    const allocs = await PaymentAllocationModel.aggregate([
      { $match: { paymentId: { $in: paymentIds } } },
      { $group: { _id: '$paymentId', totalAllocated: { $sum: '$allocatedAmountPaisa' } } },
    ]).session(params.session);

    const allocByPayment = new Map<string, number>();
    for (const row of allocs) {
      allocByPayment.set(String(row._id), row.totalAllocated);
    }

    let remainingToCover = invoice.amountDuePaisa;
    let allocatedToThisInvoice = 0;

    for (const p of verifiedPayments) {
      if (remainingToCover <= 0) break;
      const alreadyUsed = allocByPayment.get(String(p._id)) || 0;
      const available = Math.max(0, p.amountPaisa - alreadyUsed);
      if (available <= 0) continue;

      const applyPaisa = Math.min(remainingToCover, available);
      await PaymentAllocationModel.create(
        [
          {
            providerId: params.providerId,
            customerId: params.customer._id,
            paymentId: p._id,
            invoiceId: invoice._id,
            allocatedAmountPaisa: applyPaisa,
          },
        ],
        { session: params.session }
      );
      remainingToCover -= applyPaisa;
      allocatedToThisInvoice += applyPaisa;
      autoAllocated = true;
    }

    if (allocatedToThisInvoice > 0) {
      const newStatus = allocatedToThisInvoice >= invoice.amountDuePaisa ? 'PAID' : 'PARTIAL';
      await InvoiceModel.updateOne(
        { _id: invoice._id },
        { $set: { status: newStatus } },
        { session: params.session }
      );
    }
  }

  return { created: true, autoAllocated, invoiceId: invoice._id };
}

export async function generateMonthlyInvoices(params: {
  providerId?: Types.ObjectId | string;
  billingPeriod?: string;
  actorUserId: Types.ObjectId | string | null;
  actorRole: string;
}): Promise<{ createdCount: number; autoAllocatedCount: number; billingPeriod: string }> {
  const billingPeriod = params.billingPeriod || getCurrentBillingPeriod();
  if (!isValidBillingPeriod(billingPeriod)) {
    throw new Error('Invalid billing period format (expected YYYY-MM)');
  }
  if (billingPeriod > getCurrentBillingPeriod()) {
    throw new Error('Future billing periods are not available');
  }

  const [yearStr, monthStr] = billingPeriod.split('-');
  const periodMonthEnd = new Date(Date.UTC(Number(yearStr), Number(monthStr), 0, 23, 59, 59, 999));

  const providerFilter: Record<string, unknown> = { status: 'ACTIVE' };
  if (params.providerId) {
    providerFilter._id = params.providerId;
  }

  const activeProviders = await ProviderModel.find(providerFilter).lean();
  let createdCount = 0;
  let autoAllocatedCount = 0;
  const now = new Date();

  for (const provider of activeProviders) {
    const customers = await CustomerModel.find({
      providerId: provider._id,
      status: 'ACTIVE',
      billingStartDate: { $lte: periodMonthEnd },
      $or: [{ deactivatedAt: null }, { deactivatedAt: { $exists: false } }],
    }).lean();

    let providerCreated = 0;

    for (const customer of customers) {
      await runInTransaction(async (session) => {
        const res = await createInvoiceWithAutoCreditInTx({
          providerId: provider._id,
          customer,
          billingPeriod,
          now,
          session,
        });
        if (res.created) {
          providerCreated++;
          createdCount++;
        }
        if (res.autoAllocated) {
          autoAllocatedCount++;
        }
      });
    }

    if (providerCreated > 0) {
      await createNotification({
        recipientUserId: provider.userId,
        providerId: provider._id,
        type: 'INVOICES_GENERATED',
        title: `Monthly bills generated (${billingPeriod})`,
        message: `${providerCreated} invoice${providerCreated === 1 ? '' : 's'} generated for ${billingPeriod}.`,
        relatedEntityType: 'Invoice',
        relatedEntityId: billingPeriod,
      });

      await recordAuditLog({
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        providerId: provider._id,
        action: 'GENERATE_MONTHLY_INVOICES',
        entityType: 'Invoice',
        entityId: billingPeriod,
        after: { billingPeriod, createdCount: providerCreated },
      });
    }
  }

  await refreshOverdueInvoices(params.providerId);
  return { createdCount, autoAllocatedCount, billingPeriod };
}

export async function generateCustomerBillingInvoices(params: {
  providerId: Types.ObjectId;
  customerId: string;
  billingPeriod?: string;
  cycleStartDate?: string;
  actorUserId: Types.ObjectId;
  actorRole: string;
}): Promise<{ createdPeriods: string[]; skippedPeriods: string[] }> {
  const customer = await CustomerModel.findOne({
    _id: params.customerId,
    providerId: params.providerId,
  }).lean();
  if (!customer) {
    throw new Error('Customer not found');
  }
  if (customer.status !== 'ACTIVE' || customer.deactivatedAt) {
    throw new Error('Cannot generate new bills for a deactivated or suspended customer');
  }

  const basePeriod = params.billingPeriod || getCurrentBillingPeriod();
  if (!isValidBillingPeriod(basePeriod)) {
    throw new Error('Invalid billing period format (expected YYYY-MM)');
  }
  if (basePeriod > getCurrentBillingPeriod()) {
    throw new Error('Future billing periods are not available');
  }
  let selectedAnchorDay: number | undefined;
  if (params.cycleStartDate) {
    const [yearText, monthText, dayText] = params.cycleStartDate.split('-');
    const date = new Date(
      Date.UTC(Number(yearText), Number(monthText) - 1, Number(dayText))
    );
    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== params.cycleStartDate
    ) {
      throw new Error('Invalid cycle start date');
    }
    if (params.cycleStartDate.slice(0, 7) !== basePeriod) {
      throw new Error('Cycle start date must be in the selected billing period');
    }
    selectedAnchorDay = Number(dayText);
  }
  const targetPeriods = [basePeriod];

  const createdPeriods: string[] = [];
  const skippedPeriods: string[] = [];
  const now = new Date();

  await runInTransaction(async (session) => {
    if (params.cycleStartDate) {
      const serviceStartDate = getKarachiDateParts(customer.billingStartDate).isoDate;
      if (params.cycleStartDate < serviceStartDate) {
        throw new Error(`Cycle start date cannot be before service start date (${serviceStartDate})`);
      }

      const previousInvoices = await InvoiceModel.find({
        providerId: params.providerId,
        customerId: customer._id,
        billingPeriod: { $lt: basePeriod },
        status: { $ne: 'CANCELLED' },
      })
        .select('billingPeriod periodEndDate')
        .session(session)
        .lean();
      let latestPreviousEndDate = serviceStartDate;
      for (const invoice of previousInvoices) {
        const periodEndDate =
          invoice.periodEndDate ||
          computeCustomerCycleDates({
            billingPeriod: invoice.billingPeriod,
            anchorDay: customer.billingCycleAnchorDay,
            billingStartDate: customer.billingStartDate,
            dueDay: customer.dueDay,
            graceDays: customer.graceDays,
          }).periodEndDate;
        const endDate = getKarachiDateParts(periodEndDate).isoDate;
        if (endDate > latestPreviousEndDate) latestPreviousEndDate = endDate;
      }
      if (params.cycleStartDate <= latestPreviousEndDate && previousInvoices.length > 0) {
        throw new Error(
          `Cycle start date must be after the previous billing cycle ends on ${latestPreviousEndDate}`
        );
      }
    }

    const customerForGeneration =
      selectedAnchorDay === undefined
        ? customer
        : { ...customer, billingCycleAnchorDay: selectedAnchorDay };
    for (const p of targetPeriods) {
      const res = await createInvoiceWithAutoCreditInTx({
        providerId: params.providerId,
        customer: customerForGeneration,
        billingPeriod: p,
        now,
        session,
      });
      if (res.created) createdPeriods.push(p);
      else skippedPeriods.push(p);
    }

    if (createdPeriods.length > 0 && selectedAnchorDay !== undefined) {
      await CustomerModel.updateOne(
        { _id: customer._id, providerId: params.providerId },
        { $set: { billingCycleAnchorDay: selectedAnchorDay } },
        { session }
      );
    }

    if (createdPeriods.length > 0) {
      await recordAuditLog({
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        providerId: params.providerId,
        action: 'GENERATE_CUSTOMER_INVOICES',
        entityType: 'Customer',
        entityId: String(customer._id),
        after: {
          createdPeriods,
          ...(selectedAnchorDay === undefined
            ? {}
            : { billingCycleAnchorDay: selectedAnchorDay }),
        },
        session,
      });
    }
  });

  return { createdPeriods, skippedPeriods };
}

export async function adjustOrCancelCustomerInvoice(params: {
  providerId: Types.ObjectId;
  invoiceId: string;
  action: 'ADJUST' | 'CANCEL';
  adjustmentPaisa?: number;
  reason: string;
  actorUserId: Types.ObjectId;
  actorRole: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  return runInTransaction(async (session) => {
    const invoice = await InvoiceModel.findOne({
      _id: params.invoiceId,
      providerId: params.providerId,
    }).session(session);
    if (!invoice) {
      throw new Error('Invoice not found');
    }

    const allocAgg = await PaymentAllocationModel.aggregate([
      { $match: { invoiceId: invoice._id, providerId: params.providerId } },
      { $group: { _id: null, totalAllocated: { $sum: '$allocatedAmountPaisa' } } },
    ]).session(session);
    const allocatedPaisa = allocAgg[0]?.totalAllocated || 0;

    const beforeState = {
      status: invoice.status,
      amountDuePaisa: invoice.amountDuePaisa,
      adjustmentPaisa: invoice.adjustmentPaisa || 0,
      adjustmentReason: invoice.adjustmentReason || '',
    };

    if (params.action === 'CANCEL') {
      if (allocatedPaisa > 0) {
        throw new Error(
          'Cannot cancel an invoice that already has verified payments allocated. Reverse the payment first.'
        );
      }
      if (invoice.status === 'CANCELLED') {
        throw new Error('Invoice is already cancelled');
      }
      invoice.status = 'CANCELLED';
      invoice.adjustmentReason = params.reason;
      await invoice.save({ session });
    } else {
      if (invoice.status === 'CANCELLED') {
        throw new Error('Cannot adjust a cancelled invoice');
      }
      const original = invoice.originalAmountPaisa ?? invoice.monthlyPricePaisa;
      const adj = Math.round(params.adjustmentPaisa ?? 0);
      const nextDue = original + adj;
      if (nextDue < 0) {
        throw new Error('Adjusted invoice amount cannot be negative');
      }
      if (nextDue < allocatedPaisa) {
        throw new Error(
          `Cannot reduce invoice below already allocated Rs. ${(allocatedPaisa / 100).toLocaleString('en-PK')}`
        );
      }
      invoice.originalAmountPaisa = original;
      invoice.adjustmentPaisa = adj;
      invoice.adjustmentReason = params.reason;
      invoice.amountDuePaisa = nextDue;
      invoice.status = calculateInvoiceStatus({
        amountDuePaisa: nextDue,
        allocatedPaisa,
        dueDate: invoice.dueDate,
      });
      await invoice.save({ session });
    }

    await recordAuditLog({
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      providerId: params.providerId,
      action: params.action === 'CANCEL' ? 'CANCEL_CUSTOMER_INVOICE' : 'ADJUST_CUSTOMER_INVOICE',
      entityType: 'Invoice',
      entityId: String(invoice._id),
      before: beforeState,
      after: {
        status: invoice.status,
        amountDuePaisa: invoice.amountDuePaisa,
        adjustmentPaisa: invoice.adjustmentPaisa,
        adjustmentReason: invoice.adjustmentReason,
      },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      session,
    });

    return invoice;
  });
}

