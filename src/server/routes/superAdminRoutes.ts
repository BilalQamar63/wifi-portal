import { Router } from 'express';
import { runInTransaction } from '../db/connect';
import {
  AuditLogModel,
  ProviderModel,
  ProviderSettlementInvoiceModel,
  ProviderSettlementPaymentModel,
  SessionModel,
  SuperAdminPaymentSettingsModel,
  UserModel,
} from '../db/models';
import { requireAuth } from '../policies/authMiddleware';
import { hashPassword } from '../security/crypto';
import {
  adjustSettlementInvoiceSchema,
  createProviderSchema,
  rejectPaymentSchema,
  superAdminPaymentSettingsSchema,
  updateProviderStatusSchema,
  verifyPaymentSchema,
} from '../../lib/validation/schemas';
import {
  getProviderSingleSummaryForSuperAdmin,
  getSuperAdminDashboardData,
} from '../aggregations/dashboardAggregations';
import { createNotification, recordAuditLog } from '../services/auditAndNotify';
import {
  adjustSettlementInvoice,
  decideSettlementPayment,
  generateMonthlyProviderSettlementInvoices,
} from '../services/settlementService';
import { serializeReceiptMetadata } from '../services/mediaService';
import { generateAuthorizedAssetUrl } from '../../lib/storage/delivery.service';
import { toPaisa } from '../../lib/utils/money';

const router = Router();

router.use(requireAuth(['SUPER_ADMIN']));
router.use(async (req, res, next) => {
  try {
    const superAdminCount = await UserModel.countDocuments({ role: 'SUPER_ADMIN' });
    if (superAdminCount === 1) {
      await ProviderModel.updateMany(
        { createdBySuperAdminId: null },
        { $set: { createdBySuperAdminId: req.auth!.userId } }
      );
    }
    return next();
  } catch (err) {
    return next(err);
  }
});

router.get('/dashboard', async (req, res, next) => {
  try {
    const data = await getSuperAdminDashboardData(req.auth!.userId);
    return res.json(data);
  } catch (err) {
    return next(err);
  }
});

router.get('/providers', async (req, res, next) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));

    const dashboard = await getSuperAdminDashboardData(req.auth!.userId);
    let list = dashboard.providerSummaries;

    if (search) {
      list = list.filter(
        (p) => p.name.toLowerCase().includes(search) || p.phone.includes(search)
      );
    }
    if (status !== 'ALL') {
      list = list.filter((p) => p.status === status);
    }

    const total = list.length;
    const start = (page - 1) * limit;
    const providers = list.slice(start, start + limit);

    return res.json({ providers, total, page, limit });
  } catch (err) {
    return next(err);
  }
});

router.post('/providers', async (req, res, next) => {
  try {
    const parsed = createProviderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid provider data' });
    }

    const existingUser = await UserModel.exists({ phone: parsed.data.phone });
    if (existingUser) {
      return res.status(409).json({ error: 'A user with this phone number already exists' });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const auth = req.auth!;

    const created = await runInTransaction(async (session) => {
      const [user] = await UserModel.create(
        [
          {
            name: `${parsed.data.name} Admin`,
            phone: parsed.data.phone,
            passwordHash,
            role: 'PROVIDER_ADMIN',
            isActive: parsed.data.status === 'ACTIVE',
          },
        ],
        { session }
      );

      const [provider] = await ProviderModel.create(
        [
          {
            name: parsed.data.name,
            phone: parsed.data.phone,
            supportPhone: parsed.data.supportPhone || parsed.data.phone,
            createdBySuperAdminId: auth.userId,
            monthlySoftwareFeePaisa: toPaisa(parsed.data.monthlySoftwareFeePkr),
            userId: user._id,
            status: parsed.data.status,
          },
        ],
        { session }
      );

      user.providerId = provider._id;
      await user.save({ session });

      await generateMonthlyProviderSettlementInvoices({
        providerId: provider._id,
        session,
      });

      await createNotification({
        recipientUserId: auth.userId,
        providerId: provider._id,
        type: 'PROVIDER_CREATED',
        title: 'New provider registered',
        message: `${provider.name} was registered on the platform.`,
        relatedEntityType: 'Provider',
        relatedEntityId: String(provider._id),
        session,
      });

      await recordAuditLog({
        actorUserId: auth.userId,
        actorRole: 'SUPER_ADMIN',
        providerId: provider._id,
        action: 'CREATE_PROVIDER',
        entityType: 'Provider',
        entityId: String(provider._id),
        after: {
          name: provider.name,
          phone: provider.phone,
          status: provider.status,
          monthlySoftwareFeePaisa: provider.monthlySoftwareFeePaisa,
        },
        ipAddress: req.ip || '',
        userAgent: req.headers['user-agent'] || '',
        session,
      });

      return provider;
    });

    return res.status(201).json({
      provider: {
        id: String(created._id),
        name: created.name,
        phone: created.phone,
        supportPhone: created.supportPhone,
        monthlySoftwareFeePaisa: created.monthlySoftwareFeePaisa,
        status: created.status,
        createdAt: created.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/providers/:id/summary', async (req, res, next) => {
  try {
    const summary = await getProviderSingleSummaryForSuperAdmin(
      req.params.id,
      req.auth!.userId
    );
    if (!summary) return res.status(404).json({ error: 'Provider not found' });
    return res.json(summary);
  } catch (err) {
    return next(err);
  }
});

router.patch('/providers/:id', async (req, res, next) => {
  try {
    const parsed = updateProviderStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update' });
    }

    const provider = await ProviderModel.findOne({
      _id: req.params.id,
      createdBySuperAdminId: req.auth!.userId,
    });
    if (!provider) return res.status(404).json({ error: 'Provider not found' });

    const before = {
      status: provider.status,
      name: provider.name,
      monthlySoftwareFeePaisa: provider.monthlySoftwareFeePaisa,
    };
    if (parsed.data.status) provider.status = parsed.data.status;
    if (parsed.data.name) provider.name = parsed.data.name;
    if (parsed.data.supportPhone) provider.supportPhone = parsed.data.supportPhone;
    if (parsed.data.monthlySoftwareFeePkr !== undefined) {
      provider.monthlySoftwareFeePaisa = toPaisa(parsed.data.monthlySoftwareFeePkr);
    }
    await provider.save();

    await generateMonthlyProviderSettlementInvoices({ providerId: provider._id });

    if (parsed.data.status) {
      const isActive = parsed.data.status === 'ACTIVE';
      await UserModel.updateMany({ providerId: provider._id }, { $set: { isActive } });
      if (!isActive) {
        await SessionModel.deleteMany({ providerId: provider._id });
      }
    }

    await recordAuditLog({
      actorUserId: req.auth!.userId,
      actorRole: 'SUPER_ADMIN',
      providerId: provider._id,
      action: 'UPDATE_PROVIDER',
      entityType: 'Provider',
      entityId: String(provider._id),
      before,
      after: {
        status: provider.status,
        name: provider.name,
        monthlySoftwareFeePaisa: provider.monthlySoftwareFeePaisa,
      },
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });

    return res.json({
      provider: {
        id: String(provider._id),
        name: provider.name,
        phone: provider.phone,
        supportPhone: provider.supportPhone,
        monthlySoftwareFeePaisa: provider.monthlySoftwareFeePaisa,
        status: provider.status,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/settlements', async (_req, res, next) => {
  try {
    const providers = await ProviderModel.find({
      createdBySuperAdminId: _req.auth!.userId,
    })
      .select('name status')
      .sort({ name: 1 })
      .lean();
    const providerIds = providers.map((provider) => provider._id);
    const [invoices, payments] = await Promise.all([
      ProviderSettlementInvoiceModel.find({ providerId: { $in: providerIds } })
        .sort({ createdAt: -1 })
        .populate('providerId', 'name phone')
        .lean(),
      ProviderSettlementPaymentModel.find({ providerId: { $in: providerIds } })
        .sort({ createdAt: -1 })
        .populate('providerId', 'name')
        .populate('settlementInvoiceId', 'billingPeriod description')
        .lean(),
    ]);

    const verifiedPaidByInvoice = new Map<string, number>();
    for (const p of payments) {
      if (p.verificationStatus === 'VERIFIED') {
        const key = String(
          (p.settlementInvoiceId as unknown as { _id?: any })?._id || p.settlementInvoiceId
        );
        verifiedPaidByInvoice.set(key, (verifiedPaidByInvoice.get(key) || 0) + p.amountPaisa);
      }
    }

    return res.json({
      providers: providers.map((p) => ({ id: String(p._id), name: p.name, status: p.status })),
      invoices: invoices.map((inv) => {
        const paidPaisa = verifiedPaidByInvoice.get(String(inv._id)) || 0;
        const netDuePaisa = Math.max(0, inv.amountDuePaisa + (inv.adjustmentPaisa || 0));
        return {
          id: String(inv._id),
          providerId: String((inv.providerId as unknown as { _id?: any })?._id || inv.providerId),
          providerName: (inv.providerId as unknown as { name?: string })?.name || '',
          billingPeriod: inv.billingPeriod,
          description: inv.description,
          amountDuePaisa: inv.amountDuePaisa,
          adjustmentPaisa: inv.adjustmentPaisa || 0,
          adjustmentReason: inv.adjustmentReason || '',
          netDuePaisa,
          paidPaisa,
          remainingPaisa: Math.max(0, netDuePaisa - paidPaisa),
          dueDate: inv.dueDate,
          status: inv.status,
          createdAt: inv.createdAt,
        };
      }),
      payments: payments.map((p) => ({
        id: String(p._id),
        providerId: String((p.providerId as unknown as { _id?: any })?._id || p.providerId),
        providerName: (p.providerId as unknown as { name?: string })?.name || '',
        settlementInvoiceId: String(
          (p.settlementInvoiceId as unknown as { _id?: any })?._id || p.settlementInvoiceId
        ),
        billingPeriod:
          (p.settlementInvoiceId as unknown as { billingPeriod?: string })?.billingPeriod || '',
        amountPaisa: p.amountPaisa,
        paymentMethod: p.paymentMethod,
        transactionReference: p.transactionReference,
        hasReceipt: Boolean(p.receiptAsset?.publicId),
        receiptMetadata: serializeReceiptMetadata(p.receiptAsset),
        verificationStatus: p.verificationStatus,
        rejectionReason: p.rejectionReason,
        notes: p.notes,
        createdAt: p.createdAt,
        verifiedAt: p.verifiedAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/payment-settings', async (req, res, next) => {
  try {
    const settings = await SuperAdminPaymentSettingsModel.findOne({
      superAdminUserId: req.auth!.userId,
    })
      .select('paymentMethods')
      .lean();
    return res.json({ paymentMethods: settings?.paymentMethods || [] });
  } catch (err) {
    return next(err);
  }
});

router.put('/payment-settings', async (req, res, next) => {
  try {
    const parsed = superAdminPaymentSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid payment instructions',
      });
    }

    const superAdminUserId = req.auth!.userId;
    const before = await SuperAdminPaymentSettingsModel.findOne({
      superAdminUserId,
    }).lean();
    const updated = await SuperAdminPaymentSettingsModel.findOneAndUpdate(
      { superAdminUserId },
      { $set: { paymentMethods: parsed.data.paymentMethods } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );

    await recordAuditLog({
      actorUserId: superAdminUserId,
      actorRole: 'SUPER_ADMIN',
      action: 'UPDATE_PAYMENT_INSTRUCTIONS',
      entityType: 'SuperAdminPaymentSettings',
      entityId: String(updated?._id || ''),
      before: {
        methods: (before?.paymentMethods || []).map((item) => item.method),
      },
      after: {
        methods: (updated?.paymentMethods || []).map((item) => item.method),
      },
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });

    return res.json({ paymentMethods: updated?.paymentMethods || [] });
  } catch (err) {
    return next(err);
  }
});

router.patch('/settlements/invoices/:id/adjust', async (req, res, next) => {
  try {
    const invoice = await ProviderSettlementInvoiceModel.findById(req.params.id).select('providerId').lean();
    if (
      !invoice ||
      !(await ProviderModel.exists({
        _id: invoice.providerId,
        createdBySuperAdminId: req.auth!.userId,
      }))
    ) {
      return res.status(404).json({ error: 'Settlement invoice not found' });
    }

    const parsed = adjustSettlementInvoiceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid adjustment' });
    }
    const updated = await adjustSettlementInvoice({
      invoiceId: req.params.id,
      adjustmentPaisa: Math.round(parsed.data.adjustmentPkr * 100),
      adjustmentReason: parsed.data.adjustmentReason,
      actorUserId: req.auth!.userId,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    return res.json({ id: String(updated._id), status: updated.status });
  } catch (err) {
    return next(err);
  }
});

router.post('/settlements/payments/:id/verify', async (req, res, next) => {
  try {
    const payment = await ProviderSettlementPaymentModel.findById(req.params.id)
      .select('providerId')
      .lean();
    if (
      !payment ||
      !(await ProviderModel.exists({
        _id: payment.providerId,
        createdBySuperAdminId: req.auth!.userId,
      }))
    ) {
      return res.status(404).json({ error: 'Settlement payment not found' });
    }

    const parsed = verifyPaymentSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid verification request' });
    }
    const result = await decideSettlementPayment({
      paymentId: req.params.id,
      decision: 'VERIFIED',
      actorUserId: req.auth!.userId,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    if (result.alreadyProcessed && result.payment.verificationStatus !== 'VERIFIED') {
      return res.status(409).json({
        error: `Payment was already ${result.payment.verificationStatus.toLowerCase()}`,
      });
    }
    return res.json({ status: result.payment.verificationStatus });
  } catch (err) {
    return next(err);
  }
});

router.post('/settlements/payments/:id/reject', async (req, res, next) => {
  try {
    const payment = await ProviderSettlementPaymentModel.findById(req.params.id)
      .select('providerId')
      .lean();
    if (
      !payment ||
      !(await ProviderModel.exists({
        _id: payment.providerId,
        createdBySuperAdminId: req.auth!.userId,
      }))
    ) {
      return res.status(404).json({ error: 'Settlement payment not found' });
    }

    const parsed = rejectPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Reason required' });
    }
    const result = await decideSettlementPayment({
      paymentId: req.params.id,
      decision: 'REJECTED',
      reason: parsed.data.reason,
      actorUserId: req.auth!.userId,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    if (result.alreadyProcessed && result.payment.verificationStatus !== 'REJECTED') {
      return res.status(409).json({
        error: `Payment was already ${result.payment.verificationStatus.toLowerCase()}`,
      });
    }
    return res.json({ status: result.payment.verificationStatus });
  } catch (err) {
    return next(err);
  }
});

// Super Admin can view provider settlement receipts ONLY (strictly blocked from individual customer receipts)
router.get('/settlements/receipts/:paymentId/url', async (req, res, next) => {
  try {
    const settlementPayment = await ProviderSettlementPaymentModel.findById(
      req.params.paymentId
    ).lean();
    if (!settlementPayment || !settlementPayment.receiptAsset?.publicId) {
      return res.status(404).json({ error: 'Settlement receipt not found' });
    }
    if (
      !(await ProviderModel.exists({
        _id: settlementPayment.providerId,
        createdBySuperAdminId: req.auth!.userId,
      }))
    ) {
      return res.status(404).json({ error: 'Settlement receipt not found' });
    }
    const delivery = generateAuthorizedAssetUrl({
      publicId: settlementPayment.receiptAsset.publicId,
      deliveryType: settlementPayment.receiptAsset.deliveryType,
      format: settlementPayment.receiptAsset.format,
      mimeType: settlementPayment.receiptAsset.mimeType,
      bytes: settlementPayment.receiptAsset.bytes,
      uploadedAt: settlementPayment.receiptAsset.uploadedAt,
      expiresInSeconds: 180,
    });
    return res.json(delivery);
  } catch (err) {
    return next(err);
  }
});

router.get('/audit-logs', async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const providerIds = await ProviderModel.find({
      createdBySuperAdminId: req.auth!.userId,
    }).distinct('_id');
    const logs = await AuditLogModel.find({
      $or: [
        { providerId: { $in: providerIds } },
        {
          actorUserId: req.auth!.userId,
          entityType: 'SuperAdminPaymentSettings',
        },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('actorUserId', 'name role')
      .populate('providerId', 'name')
      .lean();

    return res.json({
      logs: logs.map((l) => ({
        id: String(l._id),
        actorName: (l.actorUserId as unknown as { name?: string } | null)?.name || 'System',
        actorRole: l.actorRole,
        providerName: (l.providerId as unknown as { name?: string } | null)?.name || null,
        action: l.action,
        entityType: l.entityType,
        entityId: l.entityId,
        createdAt: l.createdAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
