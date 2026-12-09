import { Types, type ClientSession } from 'mongoose';
import { runInTransaction } from '../db/connect';
import {
  ProviderModel,
  ProviderSettlementInvoiceModel,
  ProviderSettlementPaymentModel,
  SuperAdminPaymentSettingsModel,
  UserModel,
  type PaymentMethod,
} from '../db/models';
import {
  computeDueDateForPeriod,
  getCurrentBillingPeriod,
  isValidBillingPeriod,
} from '../../lib/utils/timezone';
import { verifyUploadedCloudinaryAsset } from '../../lib/storage/upload.service';
import {
  consumeAndVerifyUploadTicket,
  deleteAssetSafely,
  recordReceiptAttachment,
  toAssetMetadata,
} from './mediaService';
import { createNotification, recordAuditLog } from './auditAndNotify';

export async function createSettlementInvoice(params: {
  providerId: string;
  billingPeriod: string;
  description: string;
  amountDuePaisa: number;
  adjustmentPaisa: number;
  adjustmentReason: string;
  dueDate: Date;
  actorUserId: Types.ObjectId | null;
  actorRole?: string;
  isRecurring?: boolean;
  session?: ClientSession;
  ipAddress?: string;
  userAgent?: string;
}) {
  const providerQuery = ProviderModel.findById(params.providerId);
  if (params.session) providerQuery.session(params.session);
  const provider = await providerQuery.lean();
  if (!provider) throw new Error('Provider not found');

  const [invoice] = await ProviderSettlementInvoiceModel.create(
    [
      {
        providerId: provider._id,
        billingPeriod: params.billingPeriod,
        description: params.description,
        amountDuePaisa: params.amountDuePaisa,
        adjustmentPaisa: params.adjustmentPaisa,
        adjustmentReason: params.adjustmentReason,
        dueDate: params.dueDate,
        status: 'PENDING',
        createdByUserId: params.actorUserId,
        isRecurring: params.isRecurring || false,
      },
    ],
    params.session ? { session: params.session } : undefined
  );

  await createNotification({
    recipientUserId: provider.userId,
    providerId: provider._id,
    type: 'SETTLEMENT_INVOICE_CREATED',
    title: `New settlement invoice (${params.billingPeriod})`,
    message: `A settlement invoice of Rs. ${((params.amountDuePaisa + params.adjustmentPaisa) / 100).toLocaleString('en-PK')} has been issued.`,
    relatedEntityType: 'ProviderSettlementInvoice',
    relatedEntityId: String(invoice._id),
    session: params.session,
  });

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorRole: params.actorRole || 'SUPER_ADMIN',
    providerId: provider._id,
    action: 'CREATE_SETTLEMENT_INVOICE',
    entityType: 'ProviderSettlementInvoice',
    entityId: String(invoice._id),
    after: {
      billingPeriod: params.billingPeriod,
      amountDuePaisa: params.amountDuePaisa,
      adjustmentPaisa: params.adjustmentPaisa,
    },
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    session: params.session,
  });

  return invoice;
}

export async function generateMonthlyProviderSettlementInvoices(params: {
  providerId?: Types.ObjectId | string;
  billingPeriod?: string;
  session?: ClientSession;
} = {}): Promise<{ createdCount: number; billingPeriod: string }> {
  const billingPeriod = params.billingPeriod || getCurrentBillingPeriod();
  if (!isValidBillingPeriod(billingPeriod)) {
    throw new Error('Invalid billing period format (expected YYYY-MM)');
  }

  const providerFilter: Record<string, unknown> = {
    status: 'ACTIVE',
    monthlySoftwareFeePaisa: { $gt: 0 },
  };
  if (params.providerId) providerFilter._id = params.providerId;

  const providersQuery = ProviderModel.find(providerFilter);
  if (params.session) providersQuery.session(params.session);
  const providers = await providersQuery.lean();
  let createdCount = 0;

  for (const provider of providers) {
    const existingQuery = ProviderSettlementInvoiceModel.exists({
      providerId: provider._id,
      billingPeriod,
    });
    if (params.session) existingQuery.session(params.session);
    const existing = await existingQuery;
    if (existing) continue;

    try {
      await createSettlementInvoice({
        providerId: String(provider._id),
        billingPeriod,
        description: `Monthly software subscription (${billingPeriod})`,
        amountDuePaisa: provider.monthlySoftwareFeePaisa || 0,
        adjustmentPaisa: 0,
        adjustmentReason: '',
        dueDate: computeDueDateForPeriod(billingPeriod, 25),
        actorUserId: null,
        actorRole: 'SYSTEM_SCHEDULER',
        isRecurring: true,
        session: params.session,
      });
      createdCount++;
    } catch (err: any) {
      if (params.session || err?.code !== 11000) throw err;
    }
  }

  return { createdCount, billingPeriod };
}

export async function getProviderSettlementPaymentInstructions(providerId: Types.ObjectId | string) {
  const provider = await ProviderModel.findById(providerId)
    .select('createdBySuperAdminId')
    .lean();
  if (!provider?.createdBySuperAdminId) return [];

  const settings = await SuperAdminPaymentSettingsModel.findOne({
    superAdminUserId: provider.createdBySuperAdminId,
  })
    .select('paymentMethods')
    .lean();

  return (settings?.paymentMethods || []).filter(
    (instruction) => instruction.accountTitle && instruction.accountNumber
  );
}

export async function adjustSettlementInvoice(params: {
  invoiceId: string;
  adjustmentPaisa: number;
  adjustmentReason: string;
  actorUserId: Types.ObjectId;
  ipAddress?: string;
  userAgent?: string;
}) {
  const invoice = await ProviderSettlementInvoiceModel.findById(params.invoiceId);
  if (!invoice) throw new Error('Settlement invoice not found');

  const before = {
    adjustmentPaisa: invoice.adjustmentPaisa,
    adjustmentReason: invoice.adjustmentReason,
    status: invoice.status,
  };

  invoice.adjustmentPaisa = params.adjustmentPaisa;
  invoice.adjustmentReason = params.adjustmentReason;

  const verifiedAgg = await ProviderSettlementPaymentModel.aggregate([
    { $match: { settlementInvoiceId: invoice._id, verificationStatus: 'VERIFIED' } },
    { $group: { _id: null, total: { $sum: '$amountPaisa' } } },
  ]);
  const paidPaisa = verifiedAgg[0]?.total || 0;
  const netDuePaisa = Math.max(0, invoice.amountDuePaisa + invoice.adjustmentPaisa);
  invoice.status = paidPaisa >= netDuePaisa ? 'PAID' : paidPaisa > 0 ? 'PARTIAL' : 'PENDING';
  await invoice.save();

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorRole: 'SUPER_ADMIN',
    providerId: invoice.providerId,
    action: 'ADJUST_SETTLEMENT_INVOICE',
    entityType: 'ProviderSettlementInvoice',
    entityId: String(invoice._id),
    before,
    after: {
      adjustmentPaisa: invoice.adjustmentPaisa,
      adjustmentReason: invoice.adjustmentReason,
      status: invoice.status,
    },
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  return invoice;
}

export async function submitProviderSettlementPayment(params: {
  providerId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  settlementInvoiceId: string;
  amountPaisa: number;
  paymentMethod: PaymentMethod;
  transactionReference: string;
  notes?: string;
  uploadTicketId: string;
  publicId: string;
  verifier?: typeof verifyUploadedCloudinaryAsset;
}) {
  const invoice = await ProviderSettlementInvoiceModel.findOne({
    _id: params.settlementInvoiceId,
    providerId: params.providerId,
  }).lean();
  if (!invoice) throw new Error('Settlement invoice not found');

  const { ticket, asset } = await consumeAndVerifyUploadTicket({
    uploadTicketId: params.uploadTicketId,
    publicId: params.publicId,
    expectedCategory: 'PROVIDER_SETTLEMENT',
    expectedProviderId: params.providerId,
    expectedSettlementInvoiceId: invoice._id,
    verifier: params.verifier,
  });
  const settlementPaymentId = new Types.ObjectId(ticket.reservedEntityId);
  const receiptAsset = toAssetMetadata(asset);

  let payment;
  try {
    payment = await ProviderSettlementPaymentModel.create({
      _id: settlementPaymentId,
      providerId: params.providerId,
      settlementInvoiceId: invoice._id,
      amountPaisa: params.amountPaisa,
      paymentMethod: params.paymentMethod,
      transactionReference: params.transactionReference,
      receiptObjectKey: null,
      receiptAsset,
      submittedByUserId: params.actorUserId,
      verificationStatus: 'PENDING_VERIFICATION',
      notes: params.notes || '',
    });

    await recordReceiptAttachment({
      category: 'PROVIDER_SETTLEMENT',
      providerId: params.providerId,
      settlementInvoiceId: invoice._id,
      settlementPaymentId: payment._id,
      asset: receiptAsset,
    });
  } catch (err) {
    await deleteAssetSafely(receiptAsset);
    throw err;
  }

  const provider = await ProviderModel.findById(params.providerId).lean();
  const superAdmin = provider?.createdBySuperAdminId
    ? await UserModel.findOne({
        _id: provider.createdBySuperAdminId,
        role: 'SUPER_ADMIN',
        isActive: true,
      })
        .select('_id')
        .lean()
    : null;

  if (superAdmin) {
    await createNotification({
      recipientUserId: superAdmin._id,
      providerId: params.providerId,
      type: 'SETTLEMENT_PAYMENT_SUBMITTED',
      title: 'Provider settlement payment submitted',
      message: `${provider?.name || 'Provider'} submitted Rs. ${(params.amountPaisa / 100).toLocaleString('en-PK')} for ${invoice.billingPeriod}.`,
      relatedEntityType: 'ProviderSettlementPayment',
      relatedEntityId: String(payment._id),
    });
  }

  return payment;
}

export async function decideSettlementPayment(params: {
  paymentId: string;
  decision: 'VERIFIED' | 'REJECTED';
  actorUserId: Types.ObjectId;
  reason?: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  if (params.decision === 'REJECTED' && (!params.reason || params.reason.trim().length < 3)) {
    throw new Error('Rejection reason is required');
  }

  return runInTransaction(async (session) => {
    const payment = await ProviderSettlementPaymentModel.findById(params.paymentId).session(
      session
    );
    if (!payment) throw new Error('Settlement payment not found');
    const invoice = await ProviderSettlementInvoiceModel.findById(
      payment.settlementInvoiceId
    ).session(session);
    if (!invoice) throw new Error('Settlement invoice not found');

    if (payment.verificationStatus !== 'PENDING_VERIFICATION') {
      return { payment, invoice, alreadyProcessed: true };
    }

    payment.verificationStatus = params.decision;
    payment.verifiedByUserId = params.actorUserId;
    payment.verifiedAt = new Date();
    payment.rejectionReason = params.decision === 'REJECTED' ? params.reason!.trim() : null;
    await payment.save({ session });

    if (params.decision === 'VERIFIED') {
      const verifiedAgg = await ProviderSettlementPaymentModel.aggregate([
        { $match: { settlementInvoiceId: invoice._id, verificationStatus: 'VERIFIED' } },
        { $group: { _id: null, total: { $sum: '$amountPaisa' } } },
      ]).session(session);
      const totalVerified = verifiedAgg[0]?.total || 0;
      const netDue = Math.max(0, invoice.amountDuePaisa + invoice.adjustmentPaisa);
      invoice.status = totalVerified >= netDue ? 'PAID' : totalVerified > 0 ? 'PARTIAL' : 'PENDING';
      await invoice.save({ session });
    }

    const provider = await ProviderModel.findById(payment.providerId).session(session).lean();
    if (provider) {
      await createNotification({
        recipientUserId: provider.userId,
        providerId: provider._id,
        type:
          params.decision === 'VERIFIED'
            ? 'SETTLEMENT_PAYMENT_APPROVED'
            : 'SETTLEMENT_PAYMENT_REJECTED',
        title:
          params.decision === 'VERIFIED'
            ? 'Settlement payment approved'
            : 'Settlement payment rejected',
        message:
          params.decision === 'VERIFIED'
            ? `Your settlement payment of Rs. ${(payment.amountPaisa / 100).toLocaleString('en-PK')} has been verified.`
            : `Your settlement payment was rejected: ${payment.rejectionReason}`,
        relatedEntityType: 'ProviderSettlementPayment',
        relatedEntityId: String(payment._id),
        session,
      });
    }

    await recordAuditLog({
      actorUserId: params.actorUserId,
      actorRole: 'SUPER_ADMIN',
      providerId: payment.providerId,
      action:
        params.decision === 'VERIFIED'
          ? 'VERIFY_SETTLEMENT_PAYMENT'
          : 'REJECT_SETTLEMENT_PAYMENT',
      entityType: 'ProviderSettlementPayment',
      entityId: String(payment._id),
      before: { verificationStatus: 'PENDING_VERIFICATION' },
      after: { verificationStatus: params.decision, reason: payment.rejectionReason },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      session,
    });

    return { payment, invoice, alreadyProcessed: false };
  });
}
