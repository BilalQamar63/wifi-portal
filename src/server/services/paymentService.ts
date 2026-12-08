import { Types, type ClientSession } from 'mongoose';
import { runInTransaction } from '../db/connect';
import {
  CustomerModel,
  InvoiceModel,
  PaymentAllocationModel,
  PaymentModel,
  ProviderModel,
  type ICloudinaryAssetMetadata,
  type PaymentMethod,
} from '../db/models';
import {
  calculateInvoiceStatus,
  planPaymentAllocation,
  type AllocatableInvoice,
} from '../../lib/billing/allocations';
import { uploadBufferToCloudinary, verifyUploadedCloudinaryAsset } from '../../lib/storage/upload.service';
import { isCloudinaryConfigured } from '../../lib/storage/cloudinary';
import {
  consumeAndVerifyUploadTicket,
  deleteAssetSafely,
  recordReceiptAttachment,
  toAssetMetadata,
} from './mediaService';
import { createNotification, recordAuditLog } from './auditAndNotify';

export async function allocateVerifiedPaymentInTx(params: {
  providerId: Types.ObjectId;
  customerId: Types.ObjectId;
  paymentId: Types.ObjectId;
  amountPaisa: number;
  targetBillingPeriod?: string | null;
  session: ClientSession;
}): Promise<{ unallocatedCreditPaisa: number }> {
  const invoices = await InvoiceModel.find({
    providerId: params.providerId,
    customerId: params.customerId,
  })
    .sort({ billingPeriod: 1 })
    .session(params.session)
    .lean();

  if (invoices.length === 0) {
    return { unallocatedCreditPaisa: params.amountPaisa };
  }

  const invoiceIds = invoices.map((i) => i._id);
  const existingAllocRows = await PaymentAllocationModel.aggregate([
    { $match: { invoiceId: { $in: invoiceIds } } },
    { $group: { _id: '$invoiceId', totalAllocated: { $sum: '$allocatedAmountPaisa' } } },
  ]).session(params.session);

  const allocMap = new Map<string, number>();
  for (const row of existingAllocRows) {
    allocMap.set(String(row._id), row.totalAllocated);
  }

  const allocatable: AllocatableInvoice[] = invoices.map((inv) => ({
    id: String(inv._id),
    billingPeriod: inv.billingPeriod,
    amountDuePaisa: inv.amountDuePaisa,
    allocatedPaisa: allocMap.get(String(inv._id)) || 0,
    dueDate: inv.dueDate,
  }));

  const plan = planPaymentAllocation({
    paymentAmountPaisa: params.amountPaisa,
    invoices: allocatable,
    targetBillingPeriod: params.targetBillingPeriod,
  });

  if (plan.allocations.length > 0) {
    await PaymentAllocationModel.insertMany(
      plan.allocations.map((a) => ({
        providerId: params.providerId,
        customerId: params.customerId,
        paymentId: params.paymentId,
        invoiceId: a.invoiceId,
        allocatedAmountPaisa: a.allocatedAmountPaisa,
      })),
      { session: params.session }
    );

    for (const a of plan.allocations) {
      await InvoiceModel.updateOne(
        { _id: a.invoiceId },
        { $set: { status: a.newStatus } },
        { session: params.session }
      );
    }
  }

  return { unallocatedCreditPaisa: plan.unallocatedCreditPaisa };
}

export async function submitCustomerPortalPayment(params: {
  customerId: Types.ObjectId;
  providerId: Types.ObjectId;
  billingPeriod: string;
  paymentMethod: PaymentMethod;
  amountPaisa: number;
  transactionReference: string;
  notes: string;
  uploadTicketId?: string;
  publicId?: string;
  receiptAsset?: ICloudinaryAssetMetadata;
  receiptBuffer?: Buffer;
  verifier?: typeof verifyUploadedCloudinaryAsset;
}) {
  let paymentId = new Types.ObjectId();
  let receiptAsset: ICloudinaryAssetMetadata | null = params.receiptAsset || null;

  if (!receiptAsset && params.uploadTicketId && params.publicId) {
    const { ticket, asset } = await consumeAndVerifyUploadTicket({
      uploadTicketId: params.uploadTicketId,
      publicId: params.publicId,
      expectedCategory: 'CUSTOMER_RECEIPT',
      expectedProviderId: params.providerId,
      expectedCustomerId: params.customerId,
      verifier: params.verifier,
    });
    paymentId = new Types.ObjectId(ticket.reservedEntityId);
    receiptAsset = toAssetMetadata(asset);
  } else if (!receiptAsset && params.receiptBuffer) {
    if (!isCloudinaryConfigured()) {
      throw new Error(
        'Cloudinary media storage is not configured on the server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.'
      );
    }
    const uploaded = await uploadBufferToCloudinary({
      buffer: params.receiptBuffer,
      category: 'CUSTOMER_RECEIPT',
      providerId: String(params.providerId),
      entityId: String(paymentId),
    });
    receiptAsset = toAssetMetadata(uploaded);
  }

  if (!receiptAsset) {
    throw new Error('Payment receipt screenshot upload is required');
  }

  let payment;
  try {
    payment = await PaymentModel.create({
      _id: paymentId,
      providerId: params.providerId,
      customerId: params.customerId,
      targetBillingPeriod: params.billingPeriod,
      amountPaisa: params.amountPaisa,
      paymentMethod: params.paymentMethod,
      paymentSource: 'CUSTOMER_PORTAL',
      transactionReference: params.transactionReference,
      receiptObjectKey: null,
      receiptAsset,
      verificationStatus: 'PENDING_VERIFICATION',
      notes: params.notes,
    });

    await recordReceiptAttachment({
      category: 'CUSTOMER_RECEIPT',
      providerId: params.providerId,
      customerId: params.customerId,
      paymentId: payment._id,
      asset: receiptAsset,
    });
  } catch (err) {
    // Prevent orphaned Cloudinary images if database persistence fails
    await deleteAssetSafely(receiptAsset);
    throw err;
  }

  const [customer, provider] = await Promise.all([
    CustomerModel.findById(params.customerId).lean(),
    ProviderModel.findById(params.providerId).lean(),
  ]);

  if (provider) {
    await createNotification({
      recipientUserId: provider.userId,
      providerId: provider._id,
      type: 'PAYMENT_SUBMISSION_PENDING',
      title: 'New payment screenshot awaiting verification',
      message: `${customer?.name || 'Customer'} submitted a payment screenshot for ${params.billingPeriod}.`,
      relatedEntityType: 'Payment',
      relatedEntityId: String(payment._id),
    });
  }

  await createNotification({
    customerId: params.customerId,
    providerId: params.providerId,
    type: 'CUSTOMER_PAYMENT_SUBMITTED',
    title: 'Payment submission received',
    message: `Your payment submission for ${params.billingPeriod} has been sent for verification.`,
    relatedEntityType: 'Payment',
    relatedEntityId: String(payment._id),
  });

  return payment;
}

export async function replaceCustomerPaymentReceipt(params: {
  paymentId: string;
  providerId: Types.ObjectId;
  customerId?: Types.ObjectId;
  uploadTicketId: string;
  publicId: string;
  actorUserId?: Types.ObjectId | null;
  actorRole: string;
  verifier?: typeof verifyUploadedCloudinaryAsset;
}) {
  const filter: Record<string, any> = {
    _id: params.paymentId,
    providerId: params.providerId,
  };
  if (params.customerId) filter.customerId = params.customerId;

  const payment = await PaymentModel.findOne(filter);
  if (!payment) {
    throw new Error('Payment record not found');
  }
  if (payment.verificationStatus !== 'PENDING_VERIFICATION') {
    throw new Error('Only pending unverified payment screenshots can be replaced');
  }

  const { asset } = await consumeAndVerifyUploadTicket({
    uploadTicketId: params.uploadTicketId,
    publicId: params.publicId,
    expectedCategory: 'CUSTOMER_RECEIPT',
    expectedProviderId: params.providerId,
    expectedCustomerId: payment.customerId,
    verifier: params.verifier,
  });

  const previousAsset = payment.receiptAsset;
  const nextAsset = toAssetMetadata(asset);

  try {
    payment.receiptAsset = nextAsset;
    payment.receiptObjectKey = null;
    await payment.save();

    await recordReceiptAttachment({
      category: 'CUSTOMER_RECEIPT',
      providerId: params.providerId,
      customerId: payment.customerId,
      paymentId: payment._id,
      asset: nextAsset,
    });
  } catch (err) {
    await deleteAssetSafely(nextAsset);
    throw err;
  }

  if (previousAsset?.publicId) {
    await deleteAssetSafely(previousAsset);
  }

  await recordAuditLog({
    actorUserId: params.actorUserId || null,
    actorRole: params.actorRole,
    providerId: params.providerId,
    action: 'REPLACE_PAYMENT_RECEIPT',
    entityType: 'Payment',
    entityId: String(payment._id),
    before: previousAsset ? { publicId: previousAsset.publicId } : null,
    after: { publicId: nextAsset.publicId },
  });

  return payment;
}

export async function removeCustomerPaymentReceipt(params: {
  paymentId: string;
  providerId: Types.ObjectId;
  customerId?: Types.ObjectId;
  actorUserId?: Types.ObjectId | null;
  actorRole: string;
}) {
  const filter: Record<string, any> = {
    _id: params.paymentId,
    providerId: params.providerId,
  };
  if (params.customerId) filter.customerId = params.customerId;

  const payment = await PaymentModel.findOne(filter);
  if (!payment) {
    throw new Error('Payment record not found');
  }
  if (payment.verificationStatus !== 'PENDING_VERIFICATION') {
    throw new Error('Receipt images on verified or finalized payments cannot be deleted');
  }
  if (!payment.receiptAsset?.publicId) {
    throw new Error('No receipt screenshot is attached to this submission');
  }

  const oldAsset = payment.receiptAsset;
  await deleteAssetSafely(oldAsset);

  // Never delete the Payment record or modify invoices/allocations
  payment.receiptAsset = null;
  payment.receiptObjectKey = null;
  await payment.save();

  await recordAuditLog({
    actorUserId: params.actorUserId || null,
    actorRole: params.actorRole,
    providerId: params.providerId,
    action: 'REMOVE_PAYMENT_RECEIPT',
    entityType: 'Payment',
    entityId: String(payment._id),
    before: { publicId: oldAsset.publicId },
    after: { publicId: null },
  });

  return payment;
}

export async function addAuthorizedPaymentAttachment(params: {
  paymentId: string;
  providerId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  uploadTicketId: string;
  publicId: string;
  verifier?: typeof verifyUploadedCloudinaryAsset;
}) {
  const payment = await PaymentModel.findOne({
    _id: params.paymentId,
    providerId: params.providerId,
  });
  if (!payment) {
    throw new Error('Payment record not found');
  }

  const { asset } = await consumeAndVerifyUploadTicket({
    uploadTicketId: params.uploadTicketId,
    publicId: params.publicId,
    expectedCategory: 'PAYMENT_ATTACHMENT',
    expectedProviderId: params.providerId,
    verifier: params.verifier,
  });

  const attachmentMeta = toAssetMetadata(asset);
  try {
    payment.attachments.push(attachmentMeta);
    await payment.save();

    await recordReceiptAttachment({
      category: 'PAYMENT_ATTACHMENT',
      providerId: params.providerId,
      customerId: payment.customerId,
      paymentId: payment._id,
      asset: attachmentMeta,
    });
  } catch (err) {
    await deleteAssetSafely(attachmentMeta);
    throw err;
  }

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorRole: 'PROVIDER_ADMIN',
    providerId: params.providerId,
    action: 'ADD_PAYMENT_ATTACHMENT',
    entityType: 'Payment',
    entityId: String(payment._id),
    after: { publicId: attachmentMeta.publicId },
  });

  return attachmentMeta;
}

export async function removeAuthorizedPaymentAttachment(params: {
  paymentId: string;
  providerId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  publicId: string;
}) {
  const payment = await PaymentModel.findOne({
    _id: params.paymentId,
    providerId: params.providerId,
  });
  if (!payment) {
    throw new Error('Payment record not found');
  }

  const idx = payment.attachments.findIndex((a) => a.publicId === params.publicId);
  if (idx === -1) {
    throw new Error('Attachment not found on payment');
  }

  const [removed] = payment.attachments.splice(idx, 1);
  await deleteAssetSafely(removed);
  await payment.save();

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorRole: 'PROVIDER_ADMIN',
    providerId: params.providerId,
    action: 'REMOVE_PAYMENT_ATTACHMENT',
    entityType: 'Payment',
    entityId: String(payment._id),
    before: { publicId: removed.publicId },
  });

  return { removed: true };
}

export async function verifyCustomerPayment(params: {
  paymentId: string;
  providerId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  actorRole: string;
  notes?: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  return runInTransaction(async (session) => {
    const payment = await PaymentModel.findOne({
      _id: params.paymentId,
      providerId: params.providerId,
    }).session(session);

    if (!payment) {
      throw new Error('Payment record not found');
    }
    if (payment.verificationStatus !== 'PENDING_VERIFICATION') {
      throw new Error('Payment has already been processed');
    }

    const now = new Date();
    payment.verificationStatus = 'VERIFIED';
    payment.verifiedByUserId = params.actorUserId;
    payment.verifiedAt = now;
    if (params.notes) {
      payment.notes = params.notes;
    }
    await payment.save({ session });

    const { unallocatedCreditPaisa } = await allocateVerifiedPaymentInTx({
      providerId: params.providerId,
      customerId: payment.customerId,
      paymentId: payment._id,
      amountPaisa: payment.amountPaisa,
      targetBillingPeriod: payment.targetBillingPeriod,
      session,
    });

    await createNotification({
      customerId: payment.customerId,
      providerId: params.providerId,
      type: 'CUSTOMER_PAYMENT_APPROVED',
      title: 'Payment approved',
      message: `Your payment of Rs. ${(payment.amountPaisa / 100).toLocaleString('en-PK')} has been verified and applied to your account.`,
      relatedEntityType: 'Payment',
      relatedEntityId: String(payment._id),
      session,
    });

    await recordAuditLog({
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      providerId: params.providerId,
      action: 'VERIFY_CUSTOMER_PAYMENT',
      entityType: 'Payment',
      entityId: String(payment._id),
      before: { verificationStatus: 'PENDING_VERIFICATION' },
      after: {
        verificationStatus: 'VERIFIED',
        amountPaisa: payment.amountPaisa,
        unallocatedCreditPaisa,
      },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      session,
    });

    return { payment, unallocatedCreditPaisa };
  });
}

export async function rejectCustomerPayment(params: {
  paymentId: string;
  providerId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  actorRole: string;
  reason: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  return runInTransaction(async (session) => {
    const payment = await PaymentModel.findOne({
      _id: params.paymentId,
      providerId: params.providerId,
    }).session(session);

    if (!payment) {
      throw new Error('Payment record not found');
    }
    if (payment.verificationStatus !== 'PENDING_VERIFICATION') {
      throw new Error('Payment has already been processed');
    }

    payment.verificationStatus = 'REJECTED';
    payment.verifiedByUserId = params.actorUserId;
    payment.verifiedAt = new Date();
    payment.rejectionReason = params.reason;
    await payment.save({ session });

    await createNotification({
      customerId: payment.customerId,
      providerId: params.providerId,
      type: 'CUSTOMER_PAYMENT_REJECTED',
      title: 'Payment submission rejected',
      message: `Your payment submission was rejected: ${params.reason}`,
      relatedEntityType: 'Payment',
      relatedEntityId: String(payment._id),
      session,
    });

    await recordAuditLog({
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      providerId: params.providerId,
      action: 'REJECT_CUSTOMER_PAYMENT',
      entityType: 'Payment',
      entityId: String(payment._id),
      before: { verificationStatus: 'PENDING_VERIFICATION' },
      after: { verificationStatus: 'REJECTED', reason: params.reason },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      session,
    });

    return payment;
  });
}

export async function reverseVerifiedPayment(params: {
  paymentId: string;
  providerId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  actorRole: string;
  reason: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  return runInTransaction(async (session) => {
    const original = await PaymentModel.findOne({
      _id: params.paymentId,
      providerId: params.providerId,
    }).session(session);

    if (!original) throw new Error('Payment not found');
    if (original.verificationStatus !== 'VERIFIED') {
      throw new Error('Only verified payments can be reversed');
    }

    original.verificationStatus = 'REVERSED';
    await original.save({ session });

    // Create negative reversal record for full audit trail
    const [reversal] = await PaymentModel.create(
      [
        {
          providerId: params.providerId,
          customerId: original.customerId,
          targetBillingPeriod: original.targetBillingPeriod,
          amountPaisa: -Math.abs(original.amountPaisa),
          paymentMethod: original.paymentMethod,
          paymentSource: 'REVERSAL',
          transactionReference: `REV-${String(original._id).slice(-6)}`,
          submittedByUserId: params.actorUserId,
          collectedByWorkerId: original.collectedByWorkerId,
          verificationStatus: 'VERIFIED',
          verifiedByUserId: params.actorUserId,
          verifiedAt: new Date(),
          reversedPaymentId: original._id,
          notes: params.reason,
        },
      ],
      { session }
    );

    // Find affected allocations, delete those allocations, and recompute affected invoice statuses
    const allocs = await PaymentAllocationModel.find({
      paymentId: original._id,
      providerId: params.providerId,
    })
      .session(session)
      .lean();

    const affectedInvoiceIds = allocs.map((a) => a.invoiceId);
    await PaymentAllocationModel.deleteMany({
      paymentId: original._id,
      providerId: params.providerId,
    }).session(session);

    if (affectedInvoiceIds.length > 0) {
      const invoices = await InvoiceModel.find({ _id: { $in: affectedInvoiceIds } }).session(
        session
      );
      const remainingAllocRows = await PaymentAllocationModel.aggregate([
        { $match: { invoiceId: { $in: affectedInvoiceIds } } },
        { $group: { _id: '$invoiceId', totalAllocated: { $sum: '$allocatedAmountPaisa' } } },
      ]).session(session);

      const allocMap = new Map<string, number>();
      for (const row of remainingAllocRows) {
        allocMap.set(String(row._id), row.totalAllocated);
      }

      for (const inv of invoices) {
        const allocatedPaisa = allocMap.get(String(inv._id)) || 0;
        inv.status = calculateInvoiceStatus({
          amountDuePaisa: inv.amountDuePaisa,
          allocatedPaisa,
          dueDate: inv.dueDate,
        });
        await inv.save({ session });
      }
    }

    await recordAuditLog({
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      providerId: params.providerId,
      action: 'REVERSE_VERIFIED_PAYMENT',
      entityType: 'Payment',
      entityId: String(original._id),
      before: { verificationStatus: 'VERIFIED', amountPaisa: original.amountPaisa },
      after: {
        verificationStatus: 'REVERSED',
        reversalPaymentId: String(reversal._id),
        reason: params.reason,
      },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      session,
    });

    return { original, reversal };
  });
}
