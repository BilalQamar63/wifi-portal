import { Router } from 'express';
import {
  CustomerModel,
  InvoiceModel,
  NotificationModel,
  PaymentAllocationModel,
  PaymentModel,
  ProviderModel,
} from '../db/models';
import { sha256Hex } from '../security/crypto';
import { createRateLimiter } from '../security/rateLimit';
import {
  completeUploadSchema,
  customerPaymentSubmissionSchema,
  uploadAuthRequestSchema,
} from '../../lib/validation/schemas';
import { calculateCustomerFinancialSummary } from '../../lib/billing/allocations';
import {
  removeCustomerPaymentReceipt,
  replaceCustomerPaymentReceipt,
  submitCustomerPortalPayment,
} from '../services/paymentService';
import { issueUploadTicket, serializeReceiptMetadata } from '../services/mediaService';
import { generateAuthorizedAssetUrl } from '../../lib/storage/delivery.service';
import { toPaisa } from '../../lib/utils/money';

const router = Router();

const portalRateLimit = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 90,
  keyPrefix: 'portal',
});

const portalUploadRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  keyPrefix: 'portal_upload',
});

async function resolveCustomerByToken(rawToken: string) {
  if (!rawToken || rawToken.length < 16 || rawToken.length > 128) {
    return null;
  }
  const tokenHash = sha256Hex(rawToken);
  const customer = await CustomerModel.findOne({
    portalTokenHash: tokenHash,
    portalTokenRevokedAt: null,
  })
    .populate('areaId', 'name')
    .lean();

  if (!customer) return null;
  if (customer.portalTokenExpiresAt && customer.portalTokenExpiresAt.getTime() < Date.now()) {
    return null;
  }
  const provider = await ProviderModel.findById(customer.providerId).lean();
  if (!provider || provider.status === 'SUSPENDED') return null;
  return { customer, provider };
}

router.get('/:token', portalRateLimit, async (req, res, next) => {
  try {
    const resolved = await resolveCustomerByToken(req.params.token);
    if (!resolved) {
      return res.status(404).json({ error: 'Invalid or revoked payment link' });
    }
    const { customer, provider } = resolved;

    const [invoices, allocations, payments, notifications] = await Promise.all([
      InvoiceModel.find({
        providerId: customer.providerId,
        customerId: customer._id,
      })
        .sort({ billingPeriod: -1 })
        .lean(),
      PaymentAllocationModel.find({
        providerId: customer.providerId,
        customerId: customer._id,
      }).lean(),
      PaymentModel.find({
        providerId: customer.providerId,
        customerId: customer._id,
      })
        .sort({ createdAt: -1 })
        .lean(),
      NotificationModel.find({
        customerId: customer._id,
      })
        .sort({ createdAt: -1 })
        .limit(12)
        .lean(),
    ]);

    const allocMap = new Map<string, number>();
    let totalAllocatedPaisa = 0;
    for (const a of allocations) {
      const k = String(a.invoiceId);
      allocMap.set(k, (allocMap.get(k) || 0) + a.allocatedAmountPaisa);
      totalAllocatedPaisa += a.allocatedAmountPaisa;
    }

    let totalVerifiedPaymentsPaisa = 0;
    for (const p of payments) {
      if (p.verificationStatus === 'VERIFIED' && p.paymentSource !== 'REVERSAL' && p.amountPaisa > 0) {
        totalVerifiedPaymentsPaisa += p.amountPaisa;
      }
    }

    const {
      buildInvoiceNumber,
      computeCustomerCycleDates,
      getBillingCycleAnchorDay,
      getCurrentBillingPeriod,
    } = await import('../../lib/utils/timezone');
    const { getInvoiceTimelineStatus } = await import('../../lib/billing/allocations');

    const now = new Date();
    const currentPeriod = getCurrentBillingPeriod(now);
    const anchorDay = getBillingCycleAnchorDay(
      customer.billingStartDate,
      customer.billingCycleAnchorDay
    );

    const enrichedInvoices = invoices.map((inv) => {
      const id = String(inv._id);
      const paidPaisa = allocMap.get(id) || 0;
      const cycle = computeCustomerCycleDates({
        billingPeriod: inv.billingPeriod,
        anchorDay,
        billingStartDate: customer.billingStartDate,
        dueDay: customer.dueDay,
        graceDays: customer.graceDays,
      });
      const periodStartDate = inv.periodStartDate || cycle.periodStartDate;
      const periodEndDate = inv.periodEndDate || cycle.periodEndDate;
      const invoiceNumber = inv.invoiceNumber || buildInvoiceNumber(inv.billingPeriod, id);
      const timelineStatus = getInvoiceTimelineStatus({
        status: inv.status,
        billingPeriod: inv.billingPeriod,
        periodStartDate,
        dueDate: inv.dueDate,
        amountDuePaisa: inv.amountDuePaisa,
        allocatedPaisa: paidPaisa,
        currentBillingPeriod: currentPeriod,
        now,
      });
      return {
        id,
        invoiceNumber,
        billingPeriod: inv.billingPeriod,
        periodStartDate,
        periodEndDate,
        packageSpeedSnapshot: inv.packageSpeedSnapshot,
        amountDuePaisa: inv.amountDuePaisa,
        paidPaisa,
        remainingPaisa:
          inv.status === 'CANCELLED' ? 0 : Math.max(0, inv.amountDuePaisa - paidPaisa),
        dueDate: inv.dueDate,
        status: inv.status,
        timelineStatus,
      };
    });

    const summary = calculateCustomerFinancialSummary({
      invoices: enrichedInvoices.map((i) => ({
        billingPeriod: i.billingPeriod,
        periodStartDate: i.periodStartDate,
        periodEndDate: i.periodEndDate,
        dueDate: i.dueDate,
        amountDuePaisa: i.amountDuePaisa,
        allocatedPaisa: i.paidPaisa,
        status: i.status,
      })),
      totalVerifiedPaymentsPaisa,
      totalAllocatedPaisa,
      currentBillingPeriod: currentPeriod,
      now,
    });

    return res.json({
      provider: {
        name: provider.name,
        supportPhone: provider.supportPhone,
        logo: provider.logo,
      },
      customer: {
        name: customer.name,
        areaName: (customer.areaId as unknown as { name?: string })?.name || '',
        packageSpeed: customer.packageSpeed,
        monthlyPricePaisa: customer.monthlyPricePaisa,
        billingCycleAnchorDay: anchorDay,
        status: customer.status,
      },
      summary,
      invoices: enrichedInvoices,
      payments: payments.map((p) => ({
        id: String(p._id),
        amountPaisa: p.amountPaisa,
        paymentMethod: p.paymentMethod,
        targetBillingPeriod: p.targetBillingPeriod,
        transactionReference: p.transactionReference,
        hasReceipt: Boolean(p.receiptAsset?.publicId),
        receiptMetadata: serializeReceiptMetadata(p.receiptAsset),
        verificationStatus: p.verificationStatus,
        rejectionReason: p.rejectionReason,
        notes: p.notes,
        createdAt: p.createdAt,
        verifiedAt: p.verifiedAt,
      })),
      notifications: notifications.map((n) => ({
        id: String(n._id),
        type: n.type,
        title: n.title,
        message: n.message,
        createdAt: n.createdAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// Step 1-4: Authorize signed Cloudinary upload for customer receipt
router.post('/:token/payments/upload-auth', portalUploadRateLimit, async (req, res) => {
  try {
    const resolved = await resolveCustomerByToken(req.params.token);
    if (!resolved) {
      return res.status(404).json({ error: 'Invalid or revoked payment link' });
    }
    const { customer } = resolved;

    const parsed = uploadAuthRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid file metadata' });
    }

    const authPayload = await issueUploadTicket({
      category: 'CUSTOMER_RECEIPT',
      providerId: customer.providerId,
      customerId: customer._id,
      mimeType: parsed.data.mimeType,
      bytes: parsed.data.bytes,
      filename: parsed.data.filename,
    });

    return res.status(201).json(authPayload);
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 400;
    return res.status(status).json({ error: err?.message || 'Upload authorization failed' });
  }
});

// Step 6-8: Verify Cloudinary upload and create PENDING_VERIFICATION payment
router.post('/:token/payments', portalUploadRateLimit, async (req, res) => {
  try {
    const resolved = await resolveCustomerByToken(req.params.token);
    if (!resolved) {
      return res.status(404).json({ error: 'Invalid or revoked payment link' });
    }
    const { customer } = resolved;

    const parsed = customerPaymentSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message || 'Invalid submission fields' });
    }

    const payment = await submitCustomerPortalPayment({
      customerId: customer._id,
      providerId: customer.providerId,
      billingPeriod: parsed.data.billingPeriod,
      paymentMethod: parsed.data.paymentMethod,
      amountPaisa: toPaisa(parsed.data.amountPkr),
      transactionReference: parsed.data.transactionReference,
      notes: parsed.data.notes,
      uploadTicketId: parsed.data.uploadTicketId,
      publicId: parsed.data.publicId,
    });

    return res.status(201).json({
      id: String(payment._id),
      verificationStatus: payment.verificationStatus,
      receiptMetadata: serializeReceiptMetadata(payment.receiptAsset),
    });
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 400;
    return res.status(status).json({ error: err?.message || 'Payment submission failed' });
  }
});

// Authorized short-lived delivery URL for customer's own payment receipt
router.get('/:token/receipts/:paymentId/url', portalRateLimit, async (req, res) => {
  try {
    const resolved = await resolveCustomerByToken(req.params.token);
    if (!resolved) {
      return res.status(404).json({ error: 'Invalid or revoked payment link' });
    }
    const { customer } = resolved;

    const payment = await PaymentModel.findOne({
      _id: req.params.paymentId,
      providerId: customer.providerId,
      customerId: customer._id,
    }).lean();

    if (!payment || !payment.receiptAsset?.publicId) {
      return res.status(404).json({ error: 'Receipt screenshot not found' });
    }

    const delivery = generateAuthorizedAssetUrl({
      publicId: payment.receiptAsset.publicId,
      deliveryType: payment.receiptAsset.deliveryType,
      format: payment.receiptAsset.format,
      mimeType: payment.receiptAsset.mimeType,
      bytes: payment.receiptAsset.bytes,
      uploadedAt: payment.receiptAsset.uploadedAt,
      expiresInSeconds: 180,
    });

    return res.json(delivery);
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 500;
    return res.status(status).json({ error: err?.message || 'Unable to generate receipt URL' });
  }
});

// Authorize replacing a screenshot on a PENDING_VERIFICATION payment
router.post('/:token/payments/:paymentId/receipt/upload-auth', portalUploadRateLimit, async (req, res) => {
  try {
    const resolved = await resolveCustomerByToken(req.params.token);
    if (!resolved) {
      return res.status(404).json({ error: 'Invalid or revoked payment link' });
    }
    const { customer } = resolved;

    const payment = await PaymentModel.findOne({
      _id: req.params.paymentId,
      providerId: customer.providerId,
      customerId: customer._id,
    }).lean();
    if (!payment) {
      return res.status(404).json({ error: 'Payment submission not found' });
    }
    if (payment.verificationStatus !== 'PENDING_VERIFICATION') {
      return res.status(400).json({ error: 'Only pending unverified receipts can be replaced' });
    }

    const parsed = uploadAuthRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid file metadata' });
    }

    const authPayload = await issueUploadTicket({
      category: 'CUSTOMER_RECEIPT',
      providerId: customer.providerId,
      customerId: customer._id,
      existingEntityId: String(payment._id),
      mimeType: parsed.data.mimeType,
      bytes: parsed.data.bytes,
      filename: parsed.data.filename,
    });

    return res.status(201).json(authPayload);
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 400;
    return res.status(status).json({ error: err?.message || 'Upload authorization failed' });
  }
});

router.patch('/:token/payments/:paymentId/receipt', portalUploadRateLimit, async (req, res) => {
  try {
    const resolved = await resolveCustomerByToken(req.params.token);
    if (!resolved) {
      return res.status(404).json({ error: 'Invalid or revoked payment link' });
    }
    const { customer } = resolved;

    const parsed = completeUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid upload payload' });
    }

    const payment = await replaceCustomerPaymentReceipt({
      paymentId: req.params.paymentId,
      providerId: customer.providerId,
      customerId: customer._id,
      uploadTicketId: parsed.data.uploadTicketId,
      publicId: parsed.data.publicId,
      actorRole: 'CUSTOMER_PORTAL',
    });

    return res.json({
      id: String(payment._id),
      receiptMetadata: serializeReceiptMetadata(payment.receiptAsset),
    });
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 400;
    return res.status(status).json({ error: err?.message || 'Failed to replace receipt' });
  }
});

router.delete('/:token/payments/:paymentId/receipt', portalUploadRateLimit, async (req, res) => {
  try {
    const resolved = await resolveCustomerByToken(req.params.token);
    if (!resolved) {
      return res.status(404).json({ error: 'Invalid or revoked payment link' });
    }
    const { customer } = resolved;

    await removeCustomerPaymentReceipt({
      paymentId: req.params.paymentId,
      providerId: customer.providerId,
      customerId: customer._id,
      actorRole: 'CUSTOMER_PORTAL',
    });

    return res.json({ deleted: true });
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 400;
    return res.status(status).json({ error: err?.message || 'Failed to remove receipt' });
  }
});

export default router;
