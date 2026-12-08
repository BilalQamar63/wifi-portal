import type { Types } from 'mongoose';
import { runInTransaction } from '../db/connect';
import {
  CustomerModel,
  InvoiceModel,
  PaymentAllocationModel,
  PaymentModel,
  ProviderModel,
} from '../db/models';
import {
  computeDueDateForPeriod,
  getCurrentBillingPeriod,
  isValidBillingPeriod,
} from '../../lib/utils/timezone';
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

  const [yearStr, monthStr] = billingPeriod.split('-');
  const periodEnd = new Date(Date.UTC(Number(yearStr), Number(monthStr), 0, 23, 59, 59, 999));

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
      billingStartDate: { $lte: periodEnd },
    }).lean();

    let providerCreated = 0;

    for (const customer of customers) {
      const existing = await InvoiceModel.findOne({
        providerId: provider._id,
        customerId: customer._id,
        billingPeriod,
      }).lean();
      if (existing) continue;

      const dueDate = computeDueDateForPeriod(billingPeriod, customer.dueDay);

      await runInTransaction(async (session) => {
        const initialStatus = now.getTime() > dueDate.getTime() ? 'OVERDUE' : 'PENDING';
        const [invoice] = await InvoiceModel.create(
          [
            {
              providerId: provider._id,
              customerId: customer._id,
              billingPeriod,
              packageSpeedSnapshot: customer.packageSpeed,
              monthlyPricePaisa: customer.monthlyPricePaisa,
              amountDuePaisa: customer.monthlyPricePaisa,
              dueDate,
              status: initialStatus,
            },
          ],
          { session }
        );

        // Check if customer has any unallocated verified payment credit to auto-apply
        const verifiedPayments = await PaymentModel.find({
          providerId: provider._id,
          customerId: customer._id,
          verificationStatus: 'VERIFIED',
          amountPaisa: { $gt: 0 },
        })
          .sort({ createdAt: 1 })
          .session(session)
          .lean();

        if (verifiedPayments.length > 0) {
          const paymentIds = verifiedPayments.map((p) => p._id);
          const allocs = await PaymentAllocationModel.aggregate([
            { $match: { paymentId: { $in: paymentIds } } },
            { $group: { _id: '$paymentId', totalAllocated: { $sum: '$allocatedAmountPaisa' } } },
          ]).session(session);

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
                  providerId: provider._id,
                  customerId: customer._id,
                  paymentId: p._id,
                  invoiceId: invoice._id,
                  allocatedAmountPaisa: applyPaisa,
                },
              ],
              { session }
            );
            remainingToCover -= applyPaisa;
            allocatedToThisInvoice += applyPaisa;
            autoAllocatedCount++;
          }

          if (allocatedToThisInvoice > 0) {
            const newStatus =
              allocatedToThisInvoice >= invoice.amountDuePaisa ? 'PAID' : 'PARTIAL';
            await InvoiceModel.updateOne(
              { _id: invoice._id },
              { $set: { status: newStatus } },
              { session }
            );
          }
        }

        providerCreated++;
        createdCount++;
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
