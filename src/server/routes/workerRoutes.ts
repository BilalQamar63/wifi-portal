import { Router } from 'express';
import type { Types } from 'mongoose';
import {
  AreaModel,
  CashHandoverModel,
  CustomerModel,
  InvoiceModel,
  PaymentAllocationModel,
  PaymentModel,
  WorkerModel,
} from '../db/models';
import { canWorkerAccessCustomer, requireAuth } from '../policies/authMiddleware';
import {
  cashHandoverSubmitSchema,
  workerCashCollectionSchema,
} from '../../lib/validation/schemas';
import {
  getWorkerCustodySummary,
  recordWorkerCashCollection,
  submitWorkerCashHandover,
} from '../services/cashCollectionService';
import { toPaisa } from '../../lib/utils/money';
import { getCurrentBillingPeriod } from '../../lib/utils/timezone';

const router = Router();

router.use(requireAuth(['WORKER']));

async function getAllocatedBillingPeriods(
  providerId: Types.ObjectId,
  paymentIds: Types.ObjectId[]
): Promise<Map<string, string[]>> {
  const periodsByPaymentId = new Map<string, string[]>();
  if (paymentIds.length === 0) return periodsByPaymentId;

  const allocations = await PaymentAllocationModel.find({
    providerId,
    paymentId: { $in: paymentIds },
  })
    .select('paymentId invoiceId')
    .lean();
  if (allocations.length === 0) return periodsByPaymentId;

  const invoices = await InvoiceModel.find({
    providerId,
    _id: { $in: allocations.map((allocation) => allocation.invoiceId) },
  })
    .select('_id billingPeriod')
    .lean();
  const billingPeriodByInvoiceId = new Map(
    invoices.map((invoice) => [String(invoice._id), invoice.billingPeriod])
  );

  for (const allocation of allocations) {
    const billingPeriod = billingPeriodByInvoiceId.get(String(allocation.invoiceId));
    if (!billingPeriod) continue;

    const paymentId = String(allocation.paymentId);
    const periods = periodsByPaymentId.get(paymentId) || [];
    if (!periods.includes(billingPeriod)) periods.push(billingPeriod);
    periodsByPaymentId.set(paymentId, periods);
  }

  for (const periods of periodsByPaymentId.values()) periods.sort();
  return periodsByPaymentId;
}

router.get('/dashboard', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const providerId = auth.providerId!;
    const workerId = auth.workerId!;

    const worker = await WorkerModel.findOne({ _id: workerId, providerId }).lean();
    if (!worker) return res.status(404).json({ error: 'Worker profile not found' });

    const [custody, assignedAreas, assignedCustomersCount, recentCollections, handovers] =
      await Promise.all([
        getWorkerCustodySummary(providerId, workerId),
        AreaModel.find({ _id: { $in: worker.assignedAreaIds }, providerId })
          .select('name')
          .lean(),
        CustomerModel.countDocuments({
          providerId,
          status: 'ACTIVE',
          $or: [
            { areaId: { $in: worker.assignedAreaIds } },
            { assignedWorkerIds: workerId },
          ],
        }),
        PaymentModel.find({
          providerId,
          collectedByWorkerId: workerId,
        })
          .sort({ createdAt: -1 })
          .limit(10)
          .populate('customerId', 'name phone')
          .lean(),
        CashHandoverModel.find({ providerId, workerId })
          .sort({ createdAt: -1 })
          .limit(20)
          .lean(),
      ]);
    const allocatedPeriodsByPaymentId = await getAllocatedBillingPeriods(
      providerId,
      recentCollections.map((payment) => payment._id)
    );

    return res.json({
      worker: {
        id: String(worker._id),
        name: worker.name,
        phone: worker.phone,
        assignedAreas: assignedAreas.map((a) => ({ id: String(a._id), name: a.name })),
      },
      custody,
      assignedCustomersCount,
      recentCollections: recentCollections.map((c) => ({
        id: String(c._id),
        customerName: (c.customerId as unknown as { name?: string })?.name || '',
        customerPhone: (c.customerId as unknown as { phone?: string })?.phone || '',
        amountPaisa: c.amountPaisa,
        targetBillingPeriod: c.targetBillingPeriod,
        allocatedBillingPeriods: allocatedPeriodsByPaymentId.get(String(c._id)) || [],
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

router.get('/customers', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const providerId = auth.providerId!;
    const workerId = auth.workerId!;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const areaId = typeof req.query.areaId === 'string' ? req.query.areaId : 'ALL';
    const currentBillingPeriod = getCurrentBillingPeriod();

    const worker = await WorkerModel.findOne({ _id: workerId, providerId }).lean();
    if (!worker) return res.status(404).json({ error: 'Worker not found' });

    const customers = await CustomerModel.find({
      providerId,
      $or: [
        { areaId: { $in: worker.assignedAreaIds } },
        { assignedWorkerIds: workerId },
      ],
    })
      .populate('areaId', 'name')
      .sort({ name: 1 })
      .lean();

    const customerIds = customers.map((c) => c._id);
    const invoiceSummary = await InvoiceModel.aggregate([
      {
        $match: {
          providerId,
          customerId: { $in: customerIds },
          billingPeriod: { $lte: currentBillingPeriod },
          status: { $ne: 'CANCELLED' },
        },
      },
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
    ]);

    const outstandingMap = new Map(
      invoiceSummary.map((r) => [String(r._id), Math.max(0, r.totalBilled - r.totalAllocated)])
    );

    let list = customers.map((c) => ({
      id: String(c._id),
      name: c.name,
      phone: c.phone,
      address: c.address,
      areaId: String((c.areaId as unknown as { _id?: any })?._id || c.areaId),
      areaName: (c.areaId as unknown as { name?: string })?.name || '',
      packageSpeed: c.packageSpeed,
      monthlyPricePaisa: c.monthlyPricePaisa,
      outstandingPaisa: outstandingMap.get(String(c._id)) || 0,
      status: c.status,
    }));

    if (areaId !== 'ALL') list = list.filter((c) => c.areaId === areaId);
    if (search) {
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(search) ||
          c.phone.includes(search) ||
          c.address.toLowerCase().includes(search)
      );
    }

    return res.json({ customers: list });
  } catch (err) {
    return next(err);
  }
});

router.get('/customers/:id', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const providerId = auth.providerId!;
    const workerId = auth.workerId!;

    const customer = await CustomerModel.findOne({ _id: req.params.id, providerId }).lean();
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const allowed = await canWorkerAccessCustomer(workerId, providerId, customer);
    if (!allowed) {
      return res.status(403).json({ error: 'Customer is outside your assigned areas' });
    }

    const [area, invoices, allocations] = await Promise.all([
      AreaModel.findOne({ _id: customer.areaId, providerId }).select('name').lean(),
      InvoiceModel.find({ providerId, customerId: customer._id })
        .sort({ billingPeriod: -1 })
        .lean(),
      PaymentAllocationModel.find({ providerId, customerId: customer._id }).lean(),
    ]);

    const allocMap = new Map<string, number>();
    for (const a of allocations) {
      const k = String(a.invoiceId);
      allocMap.set(k, (allocMap.get(k) || 0) + a.allocatedAmountPaisa);
    }

    const {
      buildInvoiceNumber,
      computeCustomerCycleDates,
      getBillingCycleAnchorDay,
    } = await import('../../lib/utils/timezone');
    const anchorDay = getBillingCycleAnchorDay(
      customer.billingStartDate,
      customer.billingCycleAnchorDay
    );

    let totalOutstandingPaisa = 0;
    const enrichedInvoices = invoices.map((inv) => {
      const id = String(inv._id);
      const paidPaisa = allocMap.get(id) || 0;
      const remainingPaisa =
        inv.status === 'CANCELLED' ? 0 : Math.max(0, inv.amountDuePaisa - paidPaisa);
      totalOutstandingPaisa += remainingPaisa;
      const cycle = computeCustomerCycleDates({
        billingPeriod: inv.billingPeriod,
        anchorDay,
        billingStartDate: customer.billingStartDate,
        dueDay: customer.dueDay,
        graceDays: customer.graceDays,
      });
      return {
        id,
        invoiceNumber: inv.invoiceNumber || buildInvoiceNumber(inv.billingPeriod, id),
        billingPeriod: inv.billingPeriod,
        periodStartDate: inv.periodStartDate || cycle.periodStartDate,
        periodEndDate: inv.periodEndDate || cycle.periodEndDate,
        amountDuePaisa: inv.amountDuePaisa,
        paidPaisa,
        remainingPaisa,
        status: inv.status,
        dueDate: inv.dueDate,
      };
    });
    const currentBillingPeriod = getCurrentBillingPeriod();
    const collectibleOutstandingPaisa = enrichedInvoices
      .filter((invoice) => invoice.billingPeriod <= currentBillingPeriod)
      .reduce((total, invoice) => total + invoice.remainingPaisa, 0);

    return res.json({
      customer: {
        id: String(customer._id),
        name: customer.name,
        phone: customer.phone,
        address: customer.address,
        areaName: area?.name || '',
        packageSpeed: customer.packageSpeed,
        monthlyPricePaisa: customer.monthlyPricePaisa,
        billingCycleAnchorDay: anchorDay,
        totalOutstandingPaisa,
        collectibleOutstandingPaisa,
        currentBillingPeriod,
      },
      invoices: enrichedInvoices,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/collections', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const collections = await PaymentModel.find({
      providerId: auth.providerId!,
      collectedByWorkerId: auth.workerId!,
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('customerId', 'name phone')
      .lean();
    const allocatedPeriodsByPaymentId = await getAllocatedBillingPeriods(
      auth.providerId!,
      collections.map((payment) => payment._id)
    );

    return res.json({
      collections: collections.map((c) => ({
        id: String(c._id),
        customerName: (c.customerId as unknown as { name?: string })?.name || '',
        customerPhone: (c.customerId as unknown as { phone?: string })?.phone || '',
        amountPaisa: c.amountPaisa,
        targetBillingPeriod: c.targetBillingPeriod,
        allocatedBillingPeriods: allocatedPeriodsByPaymentId.get(String(c._id)) || [],
        paymentSource: c.paymentSource,
        verificationStatus: c.verificationStatus,
        notes: c.notes,
        createdAt: c.createdAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/collections', async (req, res, next) => {
  try {
    const parsed = workerCashCollectionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid collection' });
    }

    const auth = req.auth!;
    const result = await recordWorkerCashCollection({
      providerId: auth.providerId!,
      workerId: auth.workerId!,
      actorUserId: auth.userId,
      customerId: parsed.data.customerId,
      amountPaisa: toPaisa(parsed.data.amountPkr),
      targetBillingPeriod: parsed.data.billingPeriod || null,
      notes: parsed.data.notes,
      idempotencyKey: parsed.data.idempotencyKey,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });

    return res.status(201).json({
      paymentId: String(result.payment._id),
      duplicate: result.duplicate,
    });
  } catch (err: any) {
    const status = err?.message?.includes('not authorized') ? 403 : 400;
    return res.status(status).json({ error: err?.message || 'Cash collection failed' });
  }
});

router.get('/cash-handovers', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const [custody, handovers] = await Promise.all([
      getWorkerCustodySummary(auth.providerId!, auth.workerId!),
      CashHandoverModel.find({
        providerId: auth.providerId!,
        workerId: auth.workerId!,
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
    ]);

    return res.json({
      custody,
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

router.post('/cash-handovers', async (req, res, next) => {
  try {
    const parsed = cashHandoverSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid handover' });
    }
    const auth = req.auth!;
    const handover = await submitWorkerCashHandover({
      providerId: auth.providerId!,
      workerId: auth.workerId!,
      actorUserId: auth.userId,
      amountPaisa: toPaisa(parsed.data.amountPkr),
      notes: parsed.data.notes,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });
    return res.status(201).json({ id: String(handover._id), status: handover.status });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Handover submission failed' });
  }
});

export default router;
