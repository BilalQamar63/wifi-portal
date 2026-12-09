import type { Types } from 'mongoose';
import { runInTransaction } from '../db/connect';
import {
  CashHandoverModel,
  CustomerModel,
  InvoiceModel,
  PaymentAllocationModel,
  PaymentModel,
  ProviderModel,
  WorkerModel,
} from '../db/models';
import { calculateWorkerCustody } from '../../lib/billing/allocations';
import { getCurrentBillingPeriod } from '../../lib/utils/timezone';
import { canWorkerAccessCustomer } from '../policies/authMiddleware';
import { createNotification, recordAuditLog } from './auditAndNotify';
import { allocateVerifiedPaymentInTx } from './paymentService';

export async function getWorkerCustodySummary(
  providerId: Types.ObjectId,
  workerId: Types.ObjectId
) {
  const [cashStats, handoverStats] = await Promise.all([
    PaymentModel.aggregate([
      {
        $match: {
          providerId,
          collectedByWorkerId: workerId,
          paymentMethod: 'CASH',
        },
      },
      {
        $group: {
          _id: '$verificationStatus',
          total: { $sum: '$amountPaisa' },
        },
      },
    ]),
    CashHandoverModel.aggregate([
      {
        $match: {
          providerId,
          workerId,
        },
      },
      {
        $group: {
          _id: '$status',
          total: { $sum: '$amountPaisa' },
        },
      },
    ]),
  ]);

  let verifiedCashCollectedPaisa = 0;
  let reversalsPaisa = 0;

  for (const row of cashStats) {
    if (row._id === 'VERIFIED') {
      // Note: reversal records also carry VERIFIED with negative amountPaisa
      if (row.total >= 0) verifiedCashCollectedPaisa += row.total;
    }
  }

  // Separate positive verified collections from negative reversal adjustments accurately
  const detailedCash = await PaymentModel.aggregate([
    {
      $match: {
        providerId,
        collectedByWorkerId: workerId,
        paymentMethod: 'CASH',
        verificationStatus: 'VERIFIED',
      },
    },
    {
      $group: {
        _id: '$paymentSource',
        total: { $sum: '$amountPaisa' },
      },
    },
  ]);

  verifiedCashCollectedPaisa = 0;
  reversalsPaisa = 0;
  for (const row of detailedCash) {
    if (row._id === 'REVERSAL') {
      reversalsPaisa += Math.abs(row.total);
    } else {
      verifiedCashCollectedPaisa += row.total;
    }
  }

  let confirmedHandoversPaisa = 0;
  let pendingHandoversPaisa = 0;
  for (const row of handoverStats) {
    if (row._id === 'CONFIRMED') confirmedHandoversPaisa = row.total;
    if (row._id === 'PENDING') pendingHandoversPaisa = row.total;
  }

  const custody = calculateWorkerCustody({
    verifiedCashCollectedPaisa,
    confirmedHandoversPaisa,
    reversalsPaisa,
  });

  return {
    ...custody,
    pendingHandoversPaisa,
    availableToHandoverPaisa: Math.max(0, custody.cashHeldPaisa - pendingHandoversPaisa),
  };
}

export async function recordWorkerCashCollection(params: {
  providerId: Types.ObjectId;
  workerId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  customerId: string;
  amountPaisa: number;
  targetBillingPeriod?: string | null;
  notes?: string;
  idempotencyKey?: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const customer = await CustomerModel.findOne({
    _id: params.customerId,
    providerId: params.providerId,
  }).lean();

  if (!customer) {
    throw new Error('Customer not found');
  }

  const allowed = await canWorkerAccessCustomer(params.workerId, params.providerId, customer);
  if (!allowed) {
    throw new Error('You are not authorized to collect cash from this customer');
  }

  if (params.idempotencyKey) {
    const existing = await PaymentModel.findOne({
      providerId: params.providerId,
      idempotencyKey: params.idempotencyKey,
    }).lean();
    if (existing) {
      return { payment: existing, duplicate: true };
    }
  }

  return runInTransaction(async (session) => {
    const now = new Date();
    const currentBillingPeriod = getCurrentBillingPeriod();
    const dueInvoices = await InvoiceModel.find({
      providerId: params.providerId,
      customerId: customer._id,
      status: { $ne: 'CANCELLED' },
      billingPeriod: { $lte: currentBillingPeriod },
    })
      .select('_id billingPeriod amountDuePaisa')
      .session(session)
      .lean();
    const invoiceIds = dueInvoices.map((invoice) => invoice._id);
    const existingAllocations = invoiceIds.length
      ? await PaymentAllocationModel.aggregate([
          { $match: { providerId: params.providerId, invoiceId: { $in: invoiceIds } } },
          { $group: { _id: '$invoiceId', totalAllocated: { $sum: '$allocatedAmountPaisa' } } },
        ]).session(session)
      : [];
    const allocatedByInvoiceId = new Map(
      existingAllocations.map((allocation) => [String(allocation._id), allocation.totalAllocated])
    );
    const openInvoices = dueInvoices.filter(
      (invoice) =>
        invoice.amountDuePaisa > (allocatedByInvoiceId.get(String(invoice._id)) || 0)
    );
    const outstandingDuePaisa = openInvoices.reduce(
      (total, invoice) =>
        total +
        Math.max(
          0,
          invoice.amountDuePaisa - (allocatedByInvoiceId.get(String(invoice._id)) || 0)
        ),
      0
    );

    if (openInvoices.length === 0) {
      throw new Error('No current or past-due bills are available for collection');
    }
    if (params.targetBillingPeriod && params.targetBillingPeriod > currentBillingPeriod) {
      throw new Error('Workers cannot collect future billing periods');
    }
    if (
      params.targetBillingPeriod &&
      !openInvoices.some((invoice) => invoice.billingPeriod === params.targetBillingPeriod)
    ) {
      throw new Error('The selected billing month has no outstanding balance');
    }
    if (params.amountPaisa > outstandingDuePaisa) {
      throw new Error('Collection amount exceeds the current and past-due balance');
    }

    const [payment] = await PaymentModel.create(
      [
        {
          providerId: params.providerId,
          customerId: customer._id,
          targetBillingPeriod: params.targetBillingPeriod || null,
          amountPaisa: params.amountPaisa,
          paymentMethod: 'CASH',
          paymentSource: 'WORKER_CASH',
          transactionReference: `CASH-${now.getTime().toString(36).toUpperCase()}`,
          submittedByUserId: params.actorUserId,
          collectedByWorkerId: params.workerId,
          verificationStatus: 'VERIFIED',
          verifiedByUserId: params.actorUserId,
          verifiedAt: now,
          idempotencyKey: params.idempotencyKey || null,
          notes: params.notes || '',
        },
      ],
      { session }
    );

    await allocateVerifiedPaymentInTx({
      providerId: params.providerId,
      customerId: customer._id,
      paymentId: payment._id,
      amountPaisa: params.amountPaisa,
      targetBillingPeriod: params.targetBillingPeriod || null,
      selectedInvoiceIds: openInvoices.map((invoice) => String(invoice._id)),
      session,
    });

    await WorkerModel.updateOne(
      { _id: params.workerId, providerId: params.providerId },
      { $set: { lastActivityAt: now } },
      { session }
    );

    const [worker, provider] = await Promise.all([
      WorkerModel.findById(params.workerId).session(session).lean(),
      ProviderModel.findById(params.providerId).session(session).lean(),
    ]);

    if (provider) {
      await createNotification({
        recipientUserId: provider.userId,
        providerId: params.providerId,
        type: 'WORKER_CASH_COLLECTED',
        title: 'Worker cash collection recorded',
        message: `${worker?.name || 'Worker'} collected Rs. ${(params.amountPaisa / 100).toLocaleString('en-PK')} cash from ${customer.name}.`,
        relatedEntityType: 'Payment',
        relatedEntityId: String(payment._id),
        session,
      });
    }

    await createNotification({
      customerId: customer._id,
      providerId: params.providerId,
      type: 'CUSTOMER_PAYMENT_APPROVED',
      title: 'Cash payment received',
      message: `Cash payment of Rs. ${(params.amountPaisa / 100).toLocaleString('en-PK')} collected by ${worker?.name || 'field agent'}.`,
      relatedEntityType: 'Payment',
      relatedEntityId: String(payment._id),
      session,
    });

    await recordAuditLog({
      actorUserId: params.actorUserId,
      actorRole: 'WORKER',
      providerId: params.providerId,
      action: 'RECORD_WORKER_CASH_COLLECTION',
      entityType: 'Payment',
      entityId: String(payment._id),
      after: {
        customerId: String(customer._id),
        workerId: String(params.workerId),
        amountPaisa: params.amountPaisa,
      },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      session,
    });

    return { payment, duplicate: false };
  });
}

export async function submitWorkerCashHandover(params: {
  providerId: Types.ObjectId;
  workerId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  amountPaisa: number;
  notes?: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const custody = await getWorkerCustodySummary(params.providerId, params.workerId);
  if (params.amountPaisa > custody.availableToHandoverPaisa) {
    throw new Error(
      `Handover amount exceeds available cash held (Rs. ${(custody.availableToHandoverPaisa / 100).toLocaleString('en-PK')})`
    );
  }

  const handover = await CashHandoverModel.create({
    providerId: params.providerId,
    workerId: params.workerId,
    amountPaisa: params.amountPaisa,
    submittedAt: new Date(),
    status: 'PENDING',
    notes: params.notes || '',
  });

  const [worker, provider] = await Promise.all([
    WorkerModel.findById(params.workerId).lean(),
    ProviderModel.findById(params.providerId).lean(),
  ]);

  if (provider) {
    await createNotification({
      recipientUserId: provider.userId,
      providerId: params.providerId,
      type: 'CASH_HANDOVER_SUBMITTED',
      title: 'Cash handover awaiting confirmation',
      message: `${worker?.name || 'Worker'} submitted a cash handover of Rs. ${(params.amountPaisa / 100).toLocaleString('en-PK')}.`,
      relatedEntityType: 'CashHandover',
      relatedEntityId: String(handover._id),
    });
  }

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorRole: 'WORKER',
    providerId: params.providerId,
    action: 'SUBMIT_CASH_HANDOVER',
    entityType: 'CashHandover',
    entityId: String(handover._id),
    after: { amountPaisa: params.amountPaisa },
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  return handover;
}

export async function decideCashHandover(params: {
  handoverId: string;
  providerId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  decision: 'CONFIRMED' | 'REJECTED';
  reason?: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  if (params.decision === 'REJECTED' && (!params.reason || params.reason.trim().length < 3)) {
    throw new Error('Rejection reason is required');
  }

  const handover = await CashHandoverModel.findOne({
    _id: params.handoverId,
    providerId: params.providerId,
  });

  if (!handover) throw new Error('Cash handover not found');
  if (handover.status !== 'PENDING') {
    throw new Error('Cash handover has already been processed');
  }

  if (params.decision === 'CONFIRMED') {
    const custody = await getWorkerCustodySummary(params.providerId, handover.workerId);
    if (handover.amountPaisa > custody.cashHeldPaisa) {
      throw new Error('Worker does not hold enough unconfirmed cash for this handover');
    }
  }

  handover.status = params.decision;
  handover.confirmedAt = new Date();
  handover.confirmedByUserId = params.actorUserId;
  handover.rejectionReason = params.decision === 'REJECTED' ? params.reason!.trim() : null;
  await handover.save();

  const worker = await WorkerModel.findById(handover.workerId).lean();
  if (worker) {
    await createNotification({
      recipientUserId: worker.userId,
      providerId: params.providerId,
      type: params.decision === 'CONFIRMED' ? 'CASH_HANDOVER_CONFIRMED' : 'CASH_HANDOVER_REJECTED',
      title:
        params.decision === 'CONFIRMED' ? 'Cash handover confirmed' : 'Cash handover disputed',
      message:
        params.decision === 'CONFIRMED'
          ? `Your handover of Rs. ${(handover.amountPaisa / 100).toLocaleString('en-PK')} has been confirmed.`
          : `Your handover of Rs. ${(handover.amountPaisa / 100).toLocaleString('en-PK')} was rejected: ${handover.rejectionReason}`,
      relatedEntityType: 'CashHandover',
      relatedEntityId: String(handover._id),
    });
  }

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorRole: 'PROVIDER_ADMIN',
    providerId: params.providerId,
    action: params.decision === 'CONFIRMED' ? 'CONFIRM_CASH_HANDOVER' : 'REJECT_CASH_HANDOVER',
    entityType: 'CashHandover',
    entityId: String(handover._id),
    before: { status: 'PENDING' },
    after: { status: params.decision, reason: handover.rejectionReason },
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  return handover;
}
