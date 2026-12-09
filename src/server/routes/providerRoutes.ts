import { Router } from 'express';
import { Types } from 'mongoose';
import { runInTransaction } from '../db/connect';
import {
  AreaModel,
  CashHandoverModel,
  CustomerModel,
  InvoiceModel,
  PaymentAllocationModel,
  PaymentModel,
  ProviderModel,
  ProviderSettlementInvoiceModel,
  ProviderSettlementPaymentModel,
  SessionModel,
  UserModel,
  WorkerModel,
} from '../db/models';
import { requireAuth } from '../policies/authMiddleware';
import { createRateLimiter } from '../security/rateLimit';
import { generateSecureToken, hashPassword, sha256Hex } from '../security/crypto';
import {
  adjustInvoiceSchema,
  allocateCreditSchema,
  areaSchema,
  cashHandoverDecisionSchema,
  completeUploadSchema,
  createCustomerSchema,
  createWorkerSchema,
  generateCustomerInvoiceSchema,
  recordCustomerPaymentSchema,
  rejectPaymentSchema,
  reversePaymentSchema,
  submitSettlementPaymentSchema,
  updateCustomerSchema,
  updateWorkerSchema,
  uploadAuthRequestSchema,
  verifyPaymentSchema,
} from '../../lib/validation/schemas';
import {
  getCustomerFullFinancialProfile,
  getProviderDashboardData,
} from '../aggregations/dashboardAggregations';
import {
  adjustOrCancelCustomerInvoice,
  generateCustomerBillingInvoices,
  generateMonthlyInvoices,
} from '../services/billingService';
import {
  addAuthorizedPaymentAttachment,
  allocateCustomerAvailableCredit,
  recordProviderCustomerPayment,
  rejectCustomerPayment,
  removeAuthorizedPaymentAttachment,
  removeCustomerPaymentReceipt,
  reverseVerifiedPayment,
  verifyCustomerPayment,
} from '../services/paymentService';
import {
  decideCashHandover,
  getWorkerCustodySummary,
} from '../services/cashCollectionService';
import { submitProviderSettlementPayment } from '../services/settlementService';
import { createNotification, recordAuditLog } from '../services/auditAndNotify';
import {
  consumeAndVerifyUploadTicket,
  deleteAssetSafely,
  issueUploadTicket,
  recordReceiptAttachment,
  serializeReceiptMetadata,
  toAssetMetadata,
} from '../services/mediaService';
import { generateAuthorizedAssetUrl } from '../../lib/storage/delivery.service';
import {
  buildInvoiceNumber,
  computeCustomerCycleDates,
  getBillingCycleAnchorDay,
  getCurrentBillingPeriod,
} from '../../lib/utils/timezone';
import { toPaisa } from '../../lib/utils/money';

const router = Router();
const providerUploadRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 40,
  keyPrefix: 'provider_upload',
});

router.use(requireAuth(['PROVIDER_ADMIN']));

router.get('/dashboard', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const billingPeriod =
      typeof req.query.billingPeriod === 'string' ? req.query.billingPeriod : undefined;
    const data = await getProviderDashboardData(providerId, billingPeriod);
    return res.json(data);
  } catch (err) {
    return next(err);
  }
});

// --- AREAS ---
router.get('/areas', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const billingPeriod =
      typeof req.query.billingPeriod === 'string'
        ? req.query.billingPeriod
        : getCurrentBillingPeriod();

    const [areas, workers, customers, invoices] = await Promise.all([
      AreaModel.find({ providerId }).sort({ name: 1 }).lean(),
      WorkerModel.find({ providerId }).select('name assignedAreaIds status').lean(),
      CustomerModel.find({ providerId }).select('_id areaId').lean(),
      InvoiceModel.aggregate([
        { $match: { providerId, billingPeriod } },
        {
          $lookup: {
            from: 'customers',
            localField: 'customerId',
            foreignField: '_id',
            as: 'cust',
          },
        },
        { $unwind: '$cust' },
        {
          $lookup: {
            from: 'paymentallocations',
            localField: '_id',
            foreignField: 'invoiceId',
            as: 'allocs',
          },
        },
        { $addFields: { allocatedPaisa: { $sum: '$allocs.allocatedAmountPaisa' } } },
        {
          $group: {
            _id: '$cust.areaId',
            collectedPaisa: { $sum: { $min: ['$amountDuePaisa', '$allocatedPaisa'] } },
            pendingBills: {
              $sum: { $cond: [{ $ne: ['$status', 'PAID'] }, 1, 0] },
            },
          },
        },
      ]),
    ]);

    const custCountByArea = new Map<string, number>();
    for (const c of customers) {
      const k = String(c.areaId);
      custCountByArea.set(k, (custCountByArea.get(k) || 0) + 1);
    }

    const invStatsByArea = new Map(invoices.map((r) => [String(r._id), r]));

    return res.json({
      areas: areas.map((a) => {
        const id = String(a._id);
        const assignedWorkers = workers
          .filter((w) => w.assignedAreaIds.some((aid) => String(aid) === id))
          .map((w) => ({ id: String(w._id), name: w.name, status: w.status }));
        const inv = invStatsByArea.get(id);
        return {
          id,
          name: a.name,
          description: a.description,
          status: a.status,
          totalCustomers: custCountByArea.get(id) || 0,
          assignedWorkers,
          monthlyCollectionPaisa: inv?.collectedPaisa || 0,
          pendingBills: inv?.pendingBills || 0,
        };
      }),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/areas', async (req, res, next) => {
  try {
    const parsed = areaSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid area' });
    }
    const providerId = req.auth!.providerId!;
    const area = await AreaModel.create({
      providerId,
      name: parsed.data.name,
      description: parsed.data.description,
      status: parsed.data.status,
    });
    return res.status(201).json({
      area: {
        id: String(area._id),
        name: area.name,
        description: area.description,
        status: area.status,
      },
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'Area with this name already exists' });
    }
    return next(err);
  }
});

router.patch('/areas/:id', async (req, res, next) => {
  try {
    const parsed = areaSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid area update' });
    }
    const providerId = req.auth!.providerId!;
    const area = await AreaModel.findOneAndUpdate(
      { _id: req.params.id, providerId },
      { $set: parsed.data },
      { new: true }
    ).lean();
    if (!area) return res.status(404).json({ error: 'Area not found' });
    return res.json({
      area: {
        id: String(area._id),
        name: area.name,
        description: area.description,
        status: area.status,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// --- WORKERS ---
router.get('/workers', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const period = getCurrentBillingPeriod();
    const [yearStr, monthStr] = period.split('-');
    const monthStart = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, 1));

    const [workers, areas, customers, monthlyCashAgg] = await Promise.all([
      WorkerModel.find({ providerId }).sort({ name: 1 }).lean(),
      AreaModel.find({ providerId }).select('name').lean(),
      CustomerModel.find({ providerId }).select('areaId assignedWorkerIds').lean(),
      PaymentModel.aggregate([
        {
          $match: {
            providerId,
            collectedByWorkerId: { $ne: null },
            paymentMethod: 'CASH',
            verificationStatus: 'VERIFIED',
            createdAt: { $gte: monthStart },
          },
        },
        { $group: { _id: '$collectedByWorkerId', totalPaisa: { $sum: '$amountPaisa' } } },
      ]),
    ]);

    const areaMap = new Map(areas.map((a) => [String(a._id), a.name]));
    const monthlyMap = new Map(monthlyCashAgg.map((r) => [String(r._id), r.totalPaisa]));

    const enriched = await Promise.all(
      workers.map(async (w) => {
        const wid = String(w._id);
        const areaSet = new Set(w.assignedAreaIds.map((id) => String(id)));
        const assignedCustomersCount = customers.filter(
          (c) =>
            areaSet.has(String(c.areaId)) ||
            c.assignedWorkerIds.some((id) => String(id) === wid)
        ).length;
        const custody = await getWorkerCustodySummary(providerId, w._id);
        return {
          id: wid,
          name: w.name,
          phone: w.phone,
          assignedAreas: w.assignedAreaIds.map((aid) => ({
            id: String(aid),
            name: areaMap.get(String(aid)) || 'Area',
          })),
          assignedAreaIds: w.assignedAreaIds.map((aid) => String(aid)),
          assignedCustomersCount,
          monthlyCashCollectionsPaisa: monthlyMap.get(wid) || 0,
          totalCashCollectedPaisa: custody.verifiedCashCollectedPaisa,
          cashHeldPaisa: custody.cashHeldPaisa,
          cashHandedOverPaisa: custody.confirmedHandoversPaisa,
          pendingHandoversPaisa: custody.pendingHandoversPaisa,
          lastActivityAt: w.lastActivityAt,
          status: w.status,
        };
      })
    );

    return res.json({ workers: enriched });
  } catch (err) {
    return next(err);
  }
});

router.post('/workers', async (req, res, next) => {
  try {
    const parsed = createWorkerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid worker' });
    }
    const providerId = req.auth!.providerId!;

    const existingUser = await UserModel.exists({ phone: parsed.data.phone });
    if (existingUser) {
      return res.status(409).json({ error: 'Phone number already belongs to another account' });
    }

    // Verify all assigned areas belong to this provider
    if (parsed.data.assignedAreaIds.length > 0) {
      const validCount = await AreaModel.countDocuments({
        _id: { $in: parsed.data.assignedAreaIds },
        providerId,
      });
      if (validCount !== parsed.data.assignedAreaIds.length) {
        return res.status(400).json({ error: 'Invalid area selection' });
      }
    }

    const passwordHash = await hashPassword(parsed.data.password);

    const created = await runInTransaction(async (session) => {
      const [user] = await UserModel.create(
        [
          {
            name: parsed.data.name,
            phone: parsed.data.phone,
            passwordHash,
            role: 'WORKER',
            providerId,
            isActive: parsed.data.status === 'ACTIVE',
          },
        ],
        { session }
      );

      const [worker] = await WorkerModel.create(
        [
          {
            providerId,
            userId: user._id,
            name: parsed.data.name,
            phone: parsed.data.phone,
            assignedAreaIds: parsed.data.assignedAreaIds,
            status: parsed.data.status,
          },
        ],
        { session }
      );

      user.workerId = worker._id;
      await user.save({ session });

      await createNotification({
        recipientUserId: user._id,
        providerId,
        type: 'WORKER_CREATED',
        title: 'Welcome to the field collection team',
        message: `Your worker account has been created with ${parsed.data.assignedAreaIds.length} assigned area(s).`,
        relatedEntityType: 'Worker',
        relatedEntityId: String(worker._id),
        session,
      });

      return worker;
    });

    return res.status(201).json({ id: String(created._id), name: created.name });
  } catch (err) {
    return next(err);
  }
});

router.patch('/workers/:id', async (req, res, next) => {
  try {
    const parsed = updateWorkerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update' });
    }
    const providerId = req.auth!.providerId!;
    const worker = await WorkerModel.findOne({ _id: req.params.id, providerId });
    if (!worker) return res.status(404).json({ error: 'Worker not found' });

    if (parsed.data.assignedAreaIds) {
      const validCount = await AreaModel.countDocuments({
        _id: { $in: parsed.data.assignedAreaIds },
        providerId,
      });
      if (validCount !== parsed.data.assignedAreaIds.length) {
        return res.status(400).json({ error: 'Invalid area assignment' });
      }
      worker.assignedAreaIds = parsed.data.assignedAreaIds.map((id) => new Types.ObjectId(id));
    }
    if (parsed.data.name) worker.name = parsed.data.name;
    if (parsed.data.phone) worker.phone = parsed.data.phone;
    if (parsed.data.status) worker.status = parsed.data.status;
    await worker.save();

    const userUpdates: Record<string, unknown> = {};
    if (parsed.data.name) userUpdates.name = parsed.data.name;
    if (parsed.data.phone) userUpdates.phone = parsed.data.phone;
    if (parsed.data.status) userUpdates.isActive = parsed.data.status === 'ACTIVE';
    if (parsed.data.newPassword) {
      userUpdates.passwordHash = await hashPassword(parsed.data.newPassword);
    }
    if (Object.keys(userUpdates).length > 0) {
      await UserModel.updateOne({ _id: worker.userId }, { $set: userUpdates });
      if (parsed.data.status === 'INACTIVE') {
        await SessionModel.deleteMany({ userId: worker.userId });
      }
    }

    return res.json({ id: String(worker._id), status: worker.status });
  } catch (err) {
    return next(err);
  }
});

router.get('/workers/:id/history', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const worker = await WorkerModel.findOne({ _id: req.params.id, providerId }).lean();
    if (!worker) return res.status(404).json({ error: 'Worker not found' });

    const [custody, collections, handovers] = await Promise.all([
      getWorkerCustodySummary(providerId, worker._id),
      PaymentModel.find({ providerId, collectedByWorkerId: worker._id })
        .sort({ createdAt: -1 })
        .limit(100)
        .populate('customerId', 'name phone')
        .lean(),
      CashHandoverModel.find({ providerId, workerId: worker._id })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
    ]);

    return res.json({
      worker: { id: String(worker._id), name: worker.name, phone: worker.phone, status: worker.status },
      custody,
      collections: collections.map((c) => ({
        id: String(c._id),
        customerName: (c.customerId as unknown as { name?: string })?.name || '',
        customerPhone: (c.customerId as unknown as { phone?: string })?.phone || '',
        amountPaisa: c.amountPaisa,
        targetBillingPeriod: c.targetBillingPeriod,
        paymentSource: c.paymentSource,
        verificationStatus: c.verificationStatus,
        notes: c.notes,
        createdAt: c.createdAt,
      })),
      handovers: handovers.map((h) => ({
        id: String(h._id),
        amountPaisa: h.amountPaisa,
        status: h.status,
        notes: h.notes,
        rejectionReason: h.rejectionReason,
        submittedAt: h.submittedAt,
        confirmedAt: h.confirmedAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// --- CUSTOMERS ---
router.get('/customers', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const areaId = typeof req.query.areaId === 'string' ? req.query.areaId : 'ALL';
    const workerId = typeof req.query.workerId === 'string' ? req.query.workerId : 'ALL';
    const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
    const billStatus = typeof req.query.billStatus === 'string' ? req.query.billStatus : 'ALL';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const currentPeriod = getCurrentBillingPeriod();

    const [customers, areas, workers, invoiceSummaryRows, currentInvoices, lastPayments] =
      await Promise.all([
        CustomerModel.find({ providerId }).sort({ createdAt: -1 }).lean(),
        AreaModel.find({ providerId }).select('name').lean(),
        WorkerModel.find({ providerId }).select('name assignedAreaIds').lean(),
        InvoiceModel.aggregate([
          { $match: { providerId, status: { $ne: 'CANCELLED' } } },
          {
            $lookup: {
              from: 'paymentallocations',
              localField: '_id',
              foreignField: 'invoiceId',
              as: 'allocs',
            },
          },
          { $addFields: { allocatedPaisa: { $sum: '$allocs.allocatedAmountPaisa' } } },
          {
            $group: {
              _id: '$customerId',
              totalBilled: { $sum: '$amountDuePaisa' },
              totalAllocated: { $sum: { $min: ['$amountDuePaisa', '$allocatedPaisa'] } },
            },
          },
        ]),
        InvoiceModel.find({ providerId, billingPeriod: currentPeriod })
          .select('customerId status')
          .lean(),
        PaymentModel.aggregate([
          {
            $match: {
              providerId,
              verificationStatus: 'VERIFIED',
              amountPaisa: { $gt: 0 },
            },
          },
          { $sort: { createdAt: -1 } },
          {
            $group: {
              _id: '$customerId',
              lastPaymentAt: { $first: '$createdAt' },
              lastPaymentAmountPaisa: { $first: '$amountPaisa' },
            },
          },
        ]),
      ]);

    const areaMap = new Map(areas.map((a) => [String(a._id), a.name]));
    const workerMap = new Map(workers.map((w) => [String(w._id), w.name]));
    const outstandingMap = new Map(
      invoiceSummaryRows.map((r) => [
        String(r._id),
        Math.max(0, r.totalBilled - r.totalAllocated),
      ])
    );
    const currentBillMap = new Map(
      currentInvoices.map((i) => [String(i.customerId), i.status])
    );
    const lastPayMap = new Map(lastPayments.map((p) => [String(p._id), p]));

    let rows = customers.map((c) => {
      const cid = String(c._id);
      const areaKey = String(c.areaId);
      const directWorkerNames = c.assignedWorkerIds
        .map((id) => workerMap.get(String(id)))
        .filter(Boolean) as string[];
      const areaWorkerIds = workers
        .filter((w) => w.assignedAreaIds.some((aid) => String(aid) === areaKey))
        .map((w) => String(w._id));
      const effectiveWorkerIds = Array.from(
        new Set([...c.assignedWorkerIds.map((id) => String(id)), ...areaWorkerIds])
      );
      const effectiveWorkerNames =
        directWorkerNames.length > 0
          ? directWorkerNames
          : areaWorkerIds.map((id) => workerMap.get(id)).filter(Boolean);

      const lastPay = lastPayMap.get(cid);
      const currentMonthBillStatus = currentBillMap.get(cid) || 'NO_INVOICE';

      return {
        id: cid,
        name: c.name,
        phone: c.phone,
        address: c.address,
        areaId: areaKey,
        areaName: areaMap.get(areaKey) || '',
        serviceType: c.serviceType || 'WIFI',
        packageSpeed: c.packageSpeed,
        monthlyPricePaisa: c.monthlyPricePaisa,
        billingStartDate: c.billingStartDate,
        billingCycleAnchorDay: getBillingCycleAnchorDay(
          c.billingStartDate,
          c.billingCycleAnchorDay
        ),
        dueDay: c.dueDay,
        currentOutstandingPaisa: outstandingMap.get(cid) || 0,
        lastPaymentAt: lastPay?.lastPaymentAt || null,
        lastPaymentAmountPaisa: lastPay?.lastPaymentAmountPaisa || 0,
        currentMonthBillStatus,
        assignedWorkerIds: effectiveWorkerIds,
        assignedWorkerName: effectiveWorkerNames.join(', ') || 'Unassigned',
        hasActivePortalLink: Boolean(c.portalTokenHash && !c.portalTokenRevokedAt),
        status: c.status,
      };
    });

    if (search) {
      rows = rows.filter(
        (r) =>
          r.name.toLowerCase().includes(search) ||
          r.phone.includes(search) ||
          r.address.toLowerCase().includes(search)
      );
    }
    if (areaId !== 'ALL') rows = rows.filter((r) => r.areaId === areaId);
    if (workerId !== 'ALL') {
      rows = rows.filter((r) => r.assignedWorkerIds.includes(workerId));
    }
    if (status !== 'ALL') rows = rows.filter((r) => r.status === status);
    if (billStatus !== 'ALL') {
      rows = rows.filter((r) => r.currentMonthBillStatus === billStatus);
    }

    const total = rows.length;
    const start = (page - 1) * limit;
    return res.json({
      customers: rows.slice(start, start + limit),
      total,
      page,
      limit,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/customers', async (req, res, next) => {
  try {
    const parsed = createCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid customer' });
    }
    const providerId = req.auth!.providerId!;

    const area = await AreaModel.findOne({ _id: parsed.data.areaId, providerId }).lean();
    if (!area) return res.status(400).json({ error: 'Selected area does not belong to your provider' });

    if (parsed.data.assignedWorkerIds.length > 0) {
      const validWorkers = await WorkerModel.countDocuments({
        _id: { $in: parsed.data.assignedWorkerIds },
        providerId,
      });
      if (validWorkers !== parsed.data.assignedWorkerIds.length) {
        return res.status(400).json({ error: 'Invalid worker selection' });
      }
    }

    const startDate = new Date(parsed.data.billingStartDate);
    const anchorDay = getBillingCycleAnchorDay(startDate, parsed.data.billingCycleAnchorDay);

    const rawPortalToken = generateSecureToken(24);
    const portalTokenHash = sha256Hex(rawPortalToken);

    const customer = await CustomerModel.create({
      providerId,
      areaId: area._id,
      name: parsed.data.name,
      phone: parsed.data.phone,
      alternatePhone: parsed.data.alternatePhone || '',
      address: parsed.data.address,
      serviceType: parsed.data.serviceType || 'WIFI',
      packageSpeed: parsed.data.packageSpeed,
      monthlyPricePaisa: toPaisa(parsed.data.monthlyPricePkr),
      billingStartDate: startDate,
      billingCycleAnchorDay: anchorDay,
      dueDay: parsed.data.dueDay,
      graceDays: parsed.data.graceDays ?? null,
      assignedWorkerIds: parsed.data.assignedWorkerIds,
      portalTokenHash,
      status: parsed.data.status,
      deactivatedAt: parsed.data.status === 'INACTIVE' ? new Date() : null,
    });

    // Generate current month's invoice if active & billingStartDate <= end of current month
    await generateMonthlyInvoices({
      providerId,
      billingPeriod: getCurrentBillingPeriod(),
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
    });

    return res.status(201).json({
      customer: { id: String(customer._id), name: customer.name },
      portalToken: rawPortalToken,
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'Customer with this phone number already exists' });
    }
    return next(err);
  }
});

router.get('/customers/:id', async (req, res, next) => {
  try {
    const profile = await getCustomerFullFinancialProfile(req.auth!.providerId!, req.params.id);
    if (!profile) return res.status(404).json({ error: 'Customer not found' });
    return res.json(profile);
  } catch (err) {
    return next(err);
  }
});

router.patch('/customers/:id', async (req, res, next) => {
  try {
    const parsed = updateCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update' });
    }
    const providerId = req.auth!.providerId!;
    const customer = await CustomerModel.findOne({ _id: req.params.id, providerId });
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    if (parsed.data.areaId) {
      const area = await AreaModel.findOne({ _id: parsed.data.areaId, providerId }).lean();
      if (!area) return res.status(400).json({ error: 'Invalid area' });
      customer.areaId = area._id;
    }
    if (parsed.data.name) customer.name = parsed.data.name;
    if (parsed.data.phone) customer.phone = parsed.data.phone;
    if (parsed.data.alternatePhone !== undefined) customer.alternatePhone = parsed.data.alternatePhone;
    if (parsed.data.address) customer.address = parsed.data.address;
    if (parsed.data.serviceType) customer.serviceType = parsed.data.serviceType;
    if (parsed.data.packageSpeed) customer.packageSpeed = parsed.data.packageSpeed;
    if (parsed.data.monthlyPricePkr !== undefined) {
      // Updating monthly price NEVER mutates previously issued historical invoices
      customer.monthlyPricePaisa = toPaisa(parsed.data.monthlyPricePkr);
    }
    if (parsed.data.billingCycleAnchorDay !== undefined) {
      customer.billingCycleAnchorDay = parsed.data.billingCycleAnchorDay;
    }
    if (parsed.data.dueDay !== undefined) customer.dueDay = parsed.data.dueDay;
    if (parsed.data.graceDays !== undefined) customer.graceDays = parsed.data.graceDays;
    if (parsed.data.assignedWorkerIds) {
      if (parsed.data.assignedWorkerIds.length > 0) {
        const validWorkers = await WorkerModel.countDocuments({
          _id: { $in: parsed.data.assignedWorkerIds },
          providerId,
        });
        if (validWorkers !== parsed.data.assignedWorkerIds.length) {
          return res.status(400).json({ error: 'Invalid worker selection' });
        }
      }
      customer.assignedWorkerIds = parsed.data.assignedWorkerIds.map((id) => new Types.ObjectId(id));
    }
    if (parsed.data.status) {
      customer.status = parsed.data.status;
      if (parsed.data.status === 'INACTIVE') {
        customer.deactivatedAt = customer.deactivatedAt || new Date();
      } else if (parsed.data.status === 'ACTIVE') {
        customer.deactivatedAt = null;
      }
    }

    await customer.save();
    return res.json({ id: String(customer._id), status: customer.status });
  } catch (err) {
    return next(err);
  }
});

router.post('/customers/:id/payments', async (req, res) => {
  try {
    const parsed = recordCustomerPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment' });
    }
    const result = await recordProviderCustomerPayment({
      providerId: req.auth!.providerId!,
      customerId: req.params.id,
      actorUserId: req.auth!.userId,
      amountPaisa: toPaisa(parsed.data.amountPkr),
      paymentMethod: parsed.data.paymentMethod,
      collectedByWorkerId: parsed.data.collectedByWorkerId || null,
      targetBillingPeriod: parsed.data.targetBillingPeriod || null,
      selectedInvoiceIds: parsed.data.selectedInvoiceIds,
      transactionReference: parsed.data.transactionReference,
      notes: parsed.data.notes,
      idempotencyKey: parsed.data.idempotencyKey,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    return res.status(201).json({
      paymentId: String(result.payment._id),
      duplicate: result.duplicate,
      unallocatedCreditPaisa: result.unallocatedCreditPaisa,
      allocations: result.allocations,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to record payment' });
  }
});

router.post('/customers/:id/allocate-credit', async (req, res) => {
  try {
    const parsed = allocateCreditSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input' });
    }
    const result = await allocateCustomerAvailableCredit({
      providerId: req.auth!.providerId!,
      customerId: req.params.id,
      actorUserId: req.auth!.userId,
      selectedInvoiceIds: parsed.data.selectedInvoiceIds,
      maxAmountPaisa: parsed.data.amountPkr ? toPaisa(parsed.data.amountPkr) : undefined,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to allocate credit' });
  }
});

router.post('/customers/:id/invoices/generate', async (req, res) => {
  try {
    const parsed = generateCustomerInvoiceSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid period' });
    }
    const result = await generateCustomerBillingInvoices({
      providerId: req.auth!.providerId!,
      customerId: req.params.id,
      billingPeriod: parsed.data.billingPeriod,
      cycleStartDate: parsed.data.cycleStartDate,
      monthsAhead: parsed.data.monthsAhead,
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
    });
    return res.status(201).json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to generate invoice' });
  }
});

router.patch('/invoices/:invoiceId/adjust', async (req, res) => {
  try {
    const parsed = adjustInvoiceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid adjustment' });
    }
    const invoice = await adjustOrCancelCustomerInvoice({
      providerId: req.auth!.providerId!,
      invoiceId: req.params.invoiceId,
      action: parsed.data.action,
      adjustmentPaisa:
        parsed.data.action === 'ADJUST' ? Math.round((parsed.data.adjustmentPkr || 0) * 100) : 0,
      reason: parsed.data.reason,
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    return res.json({
      id: String(invoice._id),
      status: invoice.status,
      amountDuePaisa: invoice.amountDuePaisa,
      adjustmentPaisa: invoice.adjustmentPaisa,
      adjustmentReason: invoice.adjustmentReason,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to update invoice' });
  }
});

router.post('/customers/:id/portal-link', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const rawToken = generateSecureToken(24);
    const tokenHash = sha256Hex(rawToken);

    const updated = await CustomerModel.findOneAndUpdate(
      { _id: req.params.id, providerId },
      { $set: { portalTokenHash: tokenHash, portalTokenRevokedAt: null } },
      { new: true }
    ).lean();
    if (!updated) return res.status(404).json({ error: 'Customer not found' });

    await recordAuditLog({
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
      providerId,
      action: 'GENERATE_CUSTOMER_PORTAL_LINK',
      entityType: 'Customer',
      entityId: String(updated._id),
    });

    return res.json({ portalToken: rawToken });
  } catch (err) {
    return next(err);
  }
});

router.delete('/customers/:id/portal-link', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const updated = await CustomerModel.findOneAndUpdate(
      { _id: req.params.id, providerId },
      { $set: { portalTokenHash: null, portalTokenRevokedAt: new Date() } },
      { new: true }
    ).lean();
    if (!updated) return res.status(404).json({ error: 'Customer not found' });
    return res.json({ revoked: true });
  } catch (err) {
    return next(err);
  }
});

// --- INVOICES ---
router.get('/invoices', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const billingPeriod =
      typeof req.query.billingPeriod === 'string'
        ? req.query.billingPeriod
        : getCurrentBillingPeriod();
    const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';

    const match: Record<string, unknown> = { providerId };
    if (billingPeriod !== 'ALL') match.billingPeriod = billingPeriod;
    if (status !== 'ALL') match.status = status;

    const invoices = await InvoiceModel.find(match)
      .sort({ billingPeriod: -1, createdAt: -1 })
      .limit(200)
      .populate('customerId', 'name phone areaId billingStartDate billingCycleAnchorDay dueDay graceDays')
      .lean();

    const invoiceIds = invoices.map((i) => i._id);
    const allocs = await PaymentAllocationModel.aggregate([
      { $match: { invoiceId: { $in: invoiceIds } } },
      { $group: { _id: '$invoiceId', paidPaisa: { $sum: '$allocatedAmountPaisa' } } },
    ]);
    const paidMap = new Map(allocs.map((a) => [String(a._id), a.paidPaisa]));

    return res.json({
      invoices: invoices.map((inv) => {
        const id = String(inv._id);
        const paidPaisa = paidMap.get(id) || 0;
        const cust = inv.customerId as unknown as {
          _id?: any;
          name?: string;
          phone?: string;
          billingStartDate?: Date;
          billingCycleAnchorDay?: number | null;
          dueDay?: number;
          graceDays?: number | null;
        };
        const cycle = computeCustomerCycleDates({
          billingPeriod: inv.billingPeriod,
          anchorDay: cust?.billingCycleAnchorDay,
          billingStartDate: cust?.billingStartDate,
          dueDay: cust?.dueDay,
          graceDays: cust?.graceDays,
        });
        return {
          id,
          invoiceNumber: inv.invoiceNumber || buildInvoiceNumber(inv.billingPeriod, id),
          customerId: String(cust?._id || inv.customerId),
          customerName: cust?.name || '',
          customerPhone: cust?.phone || '',
          billingPeriod: inv.billingPeriod,
          periodStartDate: inv.periodStartDate || cycle.periodStartDate,
          periodEndDate: inv.periodEndDate || cycle.periodEndDate,
          packageSpeedSnapshot: inv.packageSpeedSnapshot,
          amountDuePaisa: inv.amountDuePaisa,
          paidPaisa,
          remainingPaisa:
            inv.status === 'CANCELLED' ? 0 : Math.max(0, inv.amountDuePaisa - paidPaisa),
          dueDate: inv.dueDate,
          status: inv.status,
        };
      }),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/invoices/generate', async (req, res, next) => {
  try {
    const billingPeriod =
      typeof req.body?.billingPeriod === 'string' && req.body.billingPeriod
        ? req.body.billingPeriod
        : getCurrentBillingPeriod();
    const result = await generateMonthlyInvoices({
      providerId: req.auth!.providerId!,
      billingPeriod,
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

// --- PAYMENTS & VERIFICATION ---
router.get('/payments', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
    const method = typeof req.query.method === 'string' ? req.query.method : 'ALL';
    const workerId = typeof req.query.workerId === 'string' ? req.query.workerId : 'ALL';

    const filter: Record<string, unknown> = { providerId };
    if (status !== 'ALL') filter.verificationStatus = status;
    if (method !== 'ALL') filter.paymentMethod = method;
    if (workerId !== 'ALL') filter.collectedByWorkerId = workerId;

    const payments = await PaymentModel.find(filter)
      .sort({ createdAt: -1 })
      .limit(200)
      .populate('customerId', 'name phone')
      .populate('collectedByWorkerId', 'name')
      .populate('verifiedByUserId', 'name')
      .lean();

    return res.json({
      payments: payments.map((p) => {
        const cust = p.customerId as unknown as { _id?: any; name?: string; phone?: string };
        return {
          id: String(p._id),
          customerId: String(cust?._id || p.customerId),
          customerName: cust?.name || '',
          customerPhone: cust?.phone || '',
          amountPaisa: p.amountPaisa,
          paymentMethod: p.paymentMethod,
          paymentSource: p.paymentSource,
          targetBillingPeriod: p.targetBillingPeriod,
          transactionReference: p.transactionReference,
          hasReceipt: Boolean(p.receiptAsset?.publicId),
          receiptMetadata: serializeReceiptMetadata(p.receiptAsset),
          attachments: (p.attachments || []).map((a) => ({
            publicId: a.publicId,
            format: a.format,
            mimeType: a.mimeType,
            bytes: a.bytes,
            uploadedAt: a.uploadedAt,
          })),
          collectedByWorkerName:
            (p.collectedByWorkerId as unknown as { name?: string } | null)?.name || null,
          verificationStatus: p.verificationStatus,
          verifiedByName: (p.verifiedByUserId as unknown as { name?: string } | null)?.name || null,
          verifiedAt: p.verifiedAt,
          rejectionReason: p.rejectionReason,
          notes: p.notes,
          createdAt: p.createdAt,
        };
      }),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/payments/:id/verify', async (req, res, next) => {
  try {
    const parsed = verifyPaymentSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid input' });
    const result = await verifyCustomerPayment({
      paymentId: req.params.id,
      providerId: req.auth!.providerId!,
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
      notes: parsed.data.notes,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    return res.json({
      status: result.payment.verificationStatus,
      unallocatedCreditPaisa: result.unallocatedCreditPaisa,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Verification failed' });
  }
});

router.post('/payments/:id/reject', async (req, res, next) => {
  try {
    const parsed = rejectPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Reason required' });
    }
    const result = await rejectCustomerPayment({
      paymentId: req.params.id,
      providerId: req.auth!.providerId!,
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
      reason: parsed.data.reason,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    return res.json({ status: result.verificationStatus });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Rejection failed' });
  }
});

router.post('/payments/:id/reverse', async (req, res, next) => {
  try {
    const parsed = reversePaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Reason required' });
    }
    const result = await reverseVerifiedPayment({
      paymentId: req.params.id,
      providerId: req.auth!.providerId!,
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
      reason: parsed.data.reason,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    return res.json({ reversed: true, reversalId: String(result.reversal._id) });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Reversal failed' });
  }
});

router.get('/receipts/:paymentId/url', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const paymentId = req.params.paymentId;

    const [custPay, settlePay] = await Promise.all([
      PaymentModel.findOne({ _id: paymentId, providerId }).lean(),
      ProviderSettlementPaymentModel.findOne({ _id: paymentId, providerId }).lean(),
    ]);

    const asset = custPay?.receiptAsset || settlePay?.receiptAsset;
    if (!asset?.publicId) {
      return res.status(404).json({ error: 'Receipt not found' });
    }

    const delivery = generateAuthorizedAssetUrl({
      publicId: asset.publicId,
      deliveryType: asset.deliveryType,
      format: asset.format,
      mimeType: asset.mimeType,
      bytes: asset.bytes,
      uploadedAt: asset.uploadedAt,
      expiresInSeconds: 180,
    });
    return res.json(delivery);
  } catch (err) {
    return next(err);
  }
});

router.delete('/payments/:id/receipt', providerUploadRateLimit, async (req, res) => {
  try {
    await removeCustomerPaymentReceipt({
      paymentId: req.params.id,
      providerId: req.auth!.providerId!,
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
    });
    return res.json({ deleted: true });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to remove receipt' });
  }
});

// Authorized payment-related attachments
router.post('/payments/:id/attachments/upload-auth', providerUploadRateLimit, async (req, res) => {
  try {
    const providerId = req.auth!.providerId!;
    const payment = await PaymentModel.findOne({ _id: req.params.id, providerId }).lean();
    if (!payment) {
      return res.status(404).json({ error: 'Payment not found' });
    }
    const parsed = uploadAuthRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid file metadata' });
    }
    const authPayload = await issueUploadTicket({
      category: 'PAYMENT_ATTACHMENT',
      providerId,
      customerId: payment.customerId,
      actorUserId: req.auth!.userId,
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

router.post('/payments/:id/attachments', providerUploadRateLimit, async (req, res) => {
  try {
    const parsed = completeUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid attachment payload' });
    }
    const meta = await addAuthorizedPaymentAttachment({
      paymentId: req.params.id,
      providerId: req.auth!.providerId!,
      actorUserId: req.auth!.userId,
      uploadTicketId: parsed.data.uploadTicketId,
      publicId: parsed.data.publicId,
    });
    return res.status(201).json({ attachment: meta });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to attach file' });
  }
});

router.get('/payments/:id/attachments/url', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const publicId = typeof req.query.publicId === 'string' ? req.query.publicId : '';
    const payment = await PaymentModel.findOne({ _id: req.params.id, providerId }).lean();
    if (!payment) {
      return res.status(404).json({ error: 'Payment not found' });
    }
    const att = (payment.attachments || []).find((a) => a.publicId === publicId);
    if (!att) {
      return res.status(404).json({ error: 'Attachment not found' });
    }
    const delivery = generateAuthorizedAssetUrl({
      publicId: att.publicId,
      deliveryType: att.deliveryType,
      format: att.format,
      mimeType: att.mimeType,
      bytes: att.bytes,
      uploadedAt: att.uploadedAt,
      expiresInSeconds: 180,
    });
    return res.json(delivery);
  } catch (err) {
    return next(err);
  }
});

router.delete('/payments/:id/attachments', providerUploadRateLimit, async (req, res) => {
  try {
    const publicId = typeof req.body?.publicId === 'string' ? req.body.publicId : '';
    if (!publicId) {
      return res.status(400).json({ error: 'Attachment publicId is required' });
    }
    const result = await removeAuthorizedPaymentAttachment({
      paymentId: req.params.id,
      providerId: req.auth!.providerId!,
      actorUserId: req.auth!.userId,
      publicId,
    });
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to remove attachment' });
  }
});

// --- PROVIDER PROFILE & LOGO ---
router.get('/profile', async (req, res, next) => {
  try {
    const provider = await ProviderModel.findById(req.auth!.providerId!).lean();
    if (!provider) return res.status(404).json({ error: 'Provider not found' });
    return res.json({
      provider: {
        id: String(provider._id),
        name: provider.name,
        phone: provider.phone,
        supportPhone: provider.supportPhone,
        logo: provider.logo,
        logoMetadata: serializeReceiptMetadata(provider.logoAsset),
        status: provider.status,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/profile/logo/upload-auth', providerUploadRateLimit, async (req, res) => {
  try {
    const parsed = uploadAuthRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid image metadata' });
    }
    const authPayload = await issueUploadTicket({
      category: 'PROVIDER_LOGO',
      providerId: req.auth!.providerId!,
      actorUserId: req.auth!.userId,
      mimeType: parsed.data.mimeType,
      bytes: parsed.data.bytes,
      filename: parsed.data.filename,
    });
    return res.status(201).json(authPayload);
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 400;
    return res.status(status).json({ error: err?.message || 'Logo upload authorization failed' });
  }
});

router.post('/profile/logo', providerUploadRateLimit, async (req, res) => {
  try {
    const parsed = completeUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid logo payload' });
    }
    const providerId = req.auth!.providerId!;
    const provider = await ProviderModel.findById(providerId);
    if (!provider) return res.status(404).json({ error: 'Provider not found' });

    const { asset } = await consumeAndVerifyUploadTicket({
      uploadTicketId: parsed.data.uploadTicketId,
      publicId: parsed.data.publicId,
      expectedCategory: 'PROVIDER_LOGO',
      expectedProviderId: providerId,
    });

    const delivery = generateAuthorizedAssetUrl({
      publicId: asset.publicId,
      deliveryType: 'upload',
      format: asset.format,
      mimeType: asset.mimeType,
      bytes: asset.bytes,
      uploadedAt: asset.uploadedAt,
    });

    const previousLogoAsset = provider.logoAsset;
    const nextLogoAsset = toAssetMetadata(asset);

    try {
      provider.logo = asset.secureUrl || delivery.url;
      provider.logoAsset = nextLogoAsset;
      await provider.save();

      await recordReceiptAttachment({
        category: 'PROVIDER_LOGO',
        providerId: provider._id,
        asset: nextLogoAsset,
      });
    } catch (err) {
      await deleteAssetSafely(nextLogoAsset);
      throw err;
    }

    if (previousLogoAsset?.publicId) {
      await deleteAssetSafely(previousLogoAsset);
    }

    await recordAuditLog({
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
      providerId: provider._id,
      action: 'UPDATE_PROVIDER_LOGO',
      entityType: 'Provider',
      entityId: String(provider._id),
      after: { publicId: nextLogoAsset.publicId },
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });

    return res.json({
      logo: provider.logo,
      logoMetadata: serializeReceiptMetadata(provider.logoAsset),
    });
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 400;
    return res.status(status).json({ error: err?.message || 'Failed to update provider logo' });
  }
});

router.delete('/profile/logo', providerUploadRateLimit, async (req, res) => {
  try {
    const provider = await ProviderModel.findById(req.auth!.providerId!);
    if (!provider) return res.status(404).json({ error: 'Provider not found' });

    if (provider.logoAsset?.publicId) {
      await deleteAssetSafely(provider.logoAsset);
    }
    provider.logo = null;
    provider.logoAsset = null;
    await provider.save();

    await recordAuditLog({
      actorUserId: req.auth!.userId,
      actorRole: 'PROVIDER_ADMIN',
      providerId: provider._id,
      action: 'REMOVE_PROVIDER_LOGO',
      entityType: 'Provider',
      entityId: String(provider._id),
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });

    return res.json({ logo: null });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to remove logo' });
  }
});

// --- CASH HANDOVERS ---
router.get('/cash-handovers', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const handovers = await CashHandoverModel.find({ providerId })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('workerId', 'name phone')
      .populate('confirmedByUserId', 'name')
      .lean();

    return res.json({
      handovers: handovers.map((h) => ({
        id: String(h._id),
        workerId: String((h.workerId as unknown as { _id?: any })?._id || h.workerId),
        workerName: (h.workerId as unknown as { name?: string })?.name || '',
        workerPhone: (h.workerId as unknown as { phone?: string })?.phone || '',
        amountPaisa: h.amountPaisa,
        status: h.status,
        notes: h.notes,
        rejectionReason: h.rejectionReason,
        confirmedByName:
          (h.confirmedByUserId as unknown as { name?: string } | null)?.name || null,
        submittedAt: h.submittedAt,
        confirmedAt: h.confirmedAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/cash-handovers/:id/confirm', async (req, res, next) => {
  try {
    const result = await decideCashHandover({
      handoverId: req.params.id,
      providerId: req.auth!.providerId!,
      actorUserId: req.auth!.userId,
      decision: 'CONFIRMED',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    return res.json({ status: result.status });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Confirm failed' });
  }
});

router.post('/cash-handovers/:id/reject', async (req, res, next) => {
  try {
    const parsed = cashHandoverDecisionSchema.safeParse(req.body);
    if (!parsed.success || !parsed.data.reason || parsed.data.reason.length < 3) {
      return res.status(400).json({ error: 'Rejection reason is required' });
    }
    const result = await decideCashHandover({
      handoverId: req.params.id,
      providerId: req.auth!.providerId!,
      actorUserId: req.auth!.userId,
      decision: 'REJECTED',
      reason: parsed.data.reason,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    return res.json({ status: result.status });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Reject failed' });
  }
});

// --- REPORTS & CSV EXPORT ---
router.get('/reports', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const billingPeriod =
      typeof req.query.billingPeriod === 'string'
        ? req.query.billingPeriod
        : getCurrentBillingPeriod();
    const areaId = typeof req.query.areaId === 'string' ? req.query.areaId : 'ALL';
    const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
    const format = typeof req.query.format === 'string' ? req.query.format : 'json';

    const invoices = await InvoiceModel.find({ providerId, billingPeriod })
      .populate({
        path: 'customerId',
        select: 'name phone areaId packageSpeed',
        populate: { path: 'areaId', select: 'name' },
      })
      .lean();

    const invoiceIds = invoices.map((i) => i._id);
    const allocs = await PaymentAllocationModel.aggregate([
      { $match: { invoiceId: { $in: invoiceIds } } },
      { $group: { _id: '$invoiceId', paidPaisa: { $sum: '$allocatedAmountPaisa' } } },
    ]);
    const paidMap = new Map(allocs.map((a) => [String(a._id), a.paidPaisa]));

    let rows = invoices.map((inv) => {
      const cust = inv.customerId as unknown as {
        _id?: any;
        name?: string;
        phone?: string;
        areaId?: { _id?: any; name?: string };
      };
      const paidPaisa = paidMap.get(String(inv._id)) || 0;
      const remainingPaisa = Math.max(0, inv.amountDuePaisa - paidPaisa);
      return {
        customerId: String(cust?._id || ''),
        customerName: cust?.name || '',
        customerPhone: cust?.phone || '',
        areaId: String(cust?.areaId?._id || ''),
        areaName: cust?.areaId?.name || '',
        billingPeriod: inv.billingPeriod,
        packageSpeed: inv.packageSpeedSnapshot,
        amountDuePaisa: inv.amountDuePaisa,
        paidPaisa,
        remainingPaisa,
        status: inv.status,
      };
    });

    if (areaId !== 'ALL') rows = rows.filter((r) => r.areaId === areaId);
    if (status !== 'ALL') rows = rows.filter((r) => r.status === status);

    const totals = rows.reduce(
      (acc, r) => {
        acc.totalBilledPaisa += r.amountDuePaisa;
        acc.totalPaidPaisa += r.paidPaisa;
        acc.totalRemainingPaisa += r.remainingPaisa;
        return acc;
      },
      { totalBilledPaisa: 0, totalPaidPaisa: 0, totalRemainingPaisa: 0 }
    );

    if (format === 'csv') {
      const escapeCsv = (val: string) => `"${String(val).replace(/"/g, '""')}"`;
      const header = [
        'Customer Name',
        'Phone',
        'Area',
        'Billing Period',
        'Package',
        'Bill Amount (PKR)',
        'Paid Amount (PKR)',
        'Remaining (PKR)',
        'Status',
      ].join(',');
      const lines = rows.map((r) =>
        [
          escapeCsv(r.customerName),
          escapeCsv(r.customerPhone),
          escapeCsv(r.areaName),
          escapeCsv(r.billingPeriod),
          escapeCsv(r.packageSpeed),
          (r.amountDuePaisa / 100).toFixed(2),
          (r.paidPaisa / 100).toFixed(2),
          (r.remainingPaisa / 100).toFixed(2),
          escapeCsv(r.status),
        ].join(',')
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="billing-report-${billingPeriod}.csv"`
      );
      return res.send([header, ...lines].join('\n'));
    }

    return res.json({ billingPeriod, totals, rows });
  } catch (err) {
    return next(err);
  }
});

// --- PROVIDER SETTLEMENTS ---
router.get('/settlements', async (req, res, next) => {
  try {
    const providerId = req.auth!.providerId!;
    const [invoices, payments] = await Promise.all([
      ProviderSettlementInvoiceModel.find({ providerId }).sort({ createdAt: -1 }).lean(),
      ProviderSettlementPaymentModel.find({ providerId })
        .sort({ createdAt: -1 })
        .populate('settlementInvoiceId', 'billingPeriod description')
        .lean(),
    ]);

    const verifiedPaidByInvoice = new Map<string, number>();
    for (const p of payments) {
      if (p.verificationStatus === 'VERIFIED') {
        const k = String(
          (p.settlementInvoiceId as unknown as { _id?: any })?._id || p.settlementInvoiceId
        );
        verifiedPaidByInvoice.set(k, (verifiedPaidByInvoice.get(k) || 0) + p.amountPaisa);
      }
    }

    return res.json({
      invoices: invoices.map((inv) => {
        const paidPaisa = verifiedPaidByInvoice.get(String(inv._id)) || 0;
        const netDuePaisa = Math.max(0, inv.amountDuePaisa + (inv.adjustmentPaisa || 0));
        return {
          id: String(inv._id),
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
        };
      }),
      payments: payments.map((p) => ({
        id: String(p._id),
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
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/settlements/upload-auth', providerUploadRateLimit, async (req, res) => {
  try {
    const providerId = req.auth!.providerId!;
    const parsed = uploadAuthRequestSchema.safeParse(req.body);
    if (!parsed.success || !parsed.data.settlementInvoiceId) {
      return res.status(400).json({
        error: parsed.success
          ? 'Settlement invoice ID is required'
          : parsed.error.issues[0]?.message || 'Invalid file metadata',
      });
    }

    const invoice = await ProviderSettlementInvoiceModel.findOne({
      _id: parsed.data.settlementInvoiceId,
      providerId,
    }).lean();
    if (!invoice) {
      return res.status(404).json({ error: 'Settlement invoice not found' });
    }

    const authPayload = await issueUploadTicket({
      category: 'PROVIDER_SETTLEMENT',
      providerId,
      settlementInvoiceId: invoice._id,
      actorUserId: req.auth!.userId,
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

router.post('/settlements/pay', providerUploadRateLimit, async (req, res) => {
  try {
    const parsed = submitSettlementPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid submission' });
    }
    const payment = await submitProviderSettlementPayment({
      providerId: req.auth!.providerId!,
      actorUserId: req.auth!.userId,
      settlementInvoiceId: parsed.data.settlementInvoiceId,
      amountPaisa: toPaisa(parsed.data.amountPkr),
      paymentMethod: parsed.data.paymentMethod,
      transactionReference: parsed.data.transactionReference,
      notes: parsed.data.notes,
      uploadTicketId: parsed.data.uploadTicketId,
      publicId: parsed.data.publicId,
    });
    return res.status(201).json({
      id: String(payment._id),
      status: payment.verificationStatus,
      receiptMetadata: serializeReceiptMetadata(payment.receiptAsset),
    });
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 400;
    return res.status(status).json({ error: err?.message || 'Submission failed' });
  }
});

export default router;
