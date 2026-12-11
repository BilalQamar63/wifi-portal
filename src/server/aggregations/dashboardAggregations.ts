import type { Types } from 'mongoose';
import {
  AreaModel,
  CashHandoverModel,
  CustomerModel,
  InvoiceModel,
  NotificationModel,
  PaymentAllocationModel,
  PaymentModel,
  ProviderModel,
  ProviderSettlementInvoiceModel,
  ProviderSettlementPaymentModel,
  WorkerModel,
} from '../db/models';
import { getCurrentBillingPeriod, listRecentPeriods } from '../../lib/utils/timezone';
import { calculateCustomerFinancialSummary } from '../../lib/billing/allocations';
import { getWorkerCustodySummary } from '../services/cashCollectionService';

export async function getSuperAdminDashboardData(billingPeriod?: string) {
  const period = billingPeriod || getCurrentBillingPeriod();
  const recentPeriods = listRecentPeriods(6).reverse();

  const [
    providers,
    customerCountsByProvider,
    workerCountsByProvider,
    settlementInvoices,
    settlementPayments,
    recentSettlementActivity,
    recentNotifications,
  ] = await Promise.all([
    ProviderModel.find({}).sort({ createdAt: -1 }).lean(),
    CustomerModel.aggregate([{ $group: { _id: '$providerId', count: { $sum: 1 } } }]),
    WorkerModel.aggregate([{ $group: { _id: '$providerId', count: { $sum: 1 } } }]),
    ProviderSettlementInvoiceModel.find({}).lean(),
    ProviderSettlementPaymentModel.find({}).lean(),
    ProviderSettlementPaymentModel.find({})
      .sort({ createdAt: -1 })
      .limit(8)
      .populate('providerId', 'name')
      .lean(),
    NotificationModel.find({
      type: {
        $in: [
          'SETTLEMENT_PAYMENT_SUBMITTED',
          'PROVIDER_CREATED',
          'SETTLEMENT_INVOICE_CREATED',
        ],
      },
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
  ]);

  const customerMap = new Map(customerCountsByProvider.map((r) => [String(r._id), r.count]));
  const workerMap = new Map(workerCountsByProvider.map((r) => [String(r._id), r.count]));

  const invoiceById = new Map(settlementInvoices.map((inv) => [String(inv._id), inv]));
  const billedByProvider = new Map<string, number>();
  const billedByPeriod = new Map<string, number>();

  for (const inv of settlementInvoices) {
    const netDue = Math.max(0, inv.amountDuePaisa + (inv.adjustmentPaisa || 0));
    const provId = String(inv.providerId);
    billedByProvider.set(provId, (billedByProvider.get(provId) || 0) + netDue);
    billedByPeriod.set(inv.billingPeriod, (billedByPeriod.get(inv.billingPeriod) || 0) + netDue);
  }

  const paidByProvider = new Map<string, number>();
  const paidByPeriod = new Map<string, number>();
  let pendingSettlementSubmissionsCount = 0;
  let verifiedSettlementPaymentsCount = 0;

  for (const pay of settlementPayments) {
    if (pay.verificationStatus === 'PENDING_VERIFICATION') {
      pendingSettlementSubmissionsCount += 1;
    } else if (pay.verificationStatus === 'VERIFIED') {
      verifiedSettlementPaymentsCount += 1;
      const provId = String(pay.providerId);
      paidByProvider.set(provId, (paidByProvider.get(provId) || 0) + pay.amountPaisa);
      const inv = invoiceById.get(String(pay.settlementInvoiceId));
      const invPeriod = inv?.billingPeriod || period;
      paidByPeriod.set(invPeriod, (paidByPeriod.get(invPeriod) || 0) + pay.amountPaisa);
    }
  }

  const providerSummaries = providers.map((p) => {
    const id = String(p._id);
    const settlementBilledPaisa = billedByProvider.get(id) || 0;
    const settlementPaidPaisa = paidByProvider.get(id) || 0;
    return {
      id,
      name: p.name,
      phone: p.phone,
      supportPhone: p.supportPhone,
      status: p.status,
      createdAt: p.createdAt,
      totalCustomers: customerMap.get(id) || 0,
      totalWorkers: workerMap.get(id) || 0,
      settlementBilledPaisa,
      settlementPaidPaisa,
      settlementOutstandingPaisa: Math.max(0, settlementBilledPaisa - settlementPaidPaisa),
    };
  });

  const activeProviders = providers.filter((p) => p.status === 'ACTIVE').length;
  const totalCustomers = providerSummaries.reduce((s, p) => s + p.totalCustomers, 0);
  const totalWorkers = providerSummaries.reduce((s, p) => s + p.totalWorkers, 0);
  const totalSettlementOutstandingPaisa = providerSummaries.reduce(
    (s, p) => s + p.settlementOutstandingPaisa,
    0
  );

  const monthlyTrends = recentPeriods.map((p) => ({
    period: p,
    settlementBilledPkr: (billedByPeriod.get(p) || 0) / 100,
    settlementCollectedPkr: (paidByPeriod.get(p) || 0) / 100,
  }));

  return {
    billingPeriod: period,
    kpis: {
      totalProviders: providers.length,
      activeProviders,
      totalCustomers,
      totalWorkers,
      settlementBilledMonthPaisa: billedByPeriod.get(period) || 0,
      settlementCollectedMonthPaisa: paidByPeriod.get(period) || 0,
      pendingSettlementSubmissionsCount,
      verifiedSettlementPaymentsCount,
      totalSettlementOutstandingPaisa,
    },
    providerSummaries,
    monthlyTrends,
    recentSettlementActivity: recentSettlementActivity.map((s) => ({
      id: String(s._id),
      providerName: (s.providerId as unknown as { name?: string })?.name || 'Provider',
      amountPaisa: s.amountPaisa,
      paymentMethod: s.paymentMethod,
      verificationStatus: s.verificationStatus,
      createdAt: s.createdAt,
    })),
    recentNotifications: recentNotifications.map((n) => ({
      id: String(n._id),
      type: n.type,
      title: n.title,
      message: n.message,
      createdAt: n.createdAt,
    })),
  };
}

export async function getProviderSingleSummaryForSuperAdmin(
  providerId: string,
  billingPeriod?: string
) {
  const period = billingPeriod || getCurrentBillingPeriod();
  const provider = await ProviderModel.findById(providerId).lean();
  if (!provider) return null;

  const recentPeriods = listRecentPeriods(6).reverse();

  const [
    totalCustomers,
    totalWorkers,
    settlementInvoices,
    settlementPayments,
  ] = await Promise.all([
    CustomerModel.countDocuments({ providerId: provider._id }),
    WorkerModel.countDocuments({ providerId: provider._id }),
    ProviderSettlementInvoiceModel.find({ providerId: provider._id }).sort({ createdAt: -1 }).lean(),
    ProviderSettlementPaymentModel.find({ providerId: provider._id }).sort({ createdAt: -1 }).lean(),
  ]);

  const invoiceById = new Map(settlementInvoices.map((inv) => [String(inv._id), inv]));
  const billedByPeriod = new Map<string, number>();
  let settlementBilledPaisa = 0;

  for (const inv of settlementInvoices) {
    const netDue = Math.max(0, inv.amountDuePaisa + (inv.adjustmentPaisa || 0));
    settlementBilledPaisa += netDue;
    billedByPeriod.set(inv.billingPeriod, (billedByPeriod.get(inv.billingPeriod) || 0) + netDue);
  }

  const paidByPeriod = new Map<string, number>();
  let settlementPaidPaisa = 0;
  let pendingSettlementCount = 0;

  for (const pay of settlementPayments) {
    if (pay.verificationStatus === 'PENDING_VERIFICATION') {
      pendingSettlementCount += 1;
    } else if (pay.verificationStatus === 'VERIFIED') {
      settlementPaidPaisa += pay.amountPaisa;
      const inv = invoiceById.get(String(pay.settlementInvoiceId));
      const invPeriod = inv?.billingPeriod || period;
      paidByPeriod.set(invPeriod, (paidByPeriod.get(invPeriod) || 0) + pay.amountPaisa);
    }
  }

  // Strictly platform governance & SaaS settlement data — zero provider earnings, customer dues, or operating areas
  return {
    provider: {
      id: String(provider._id),
      name: provider.name,
      phone: provider.phone,
      supportPhone: provider.supportPhone,
      status: provider.status,
      createdAt: provider.createdAt,
    },
    billingPeriod: period,
    aggregates: {
      totalCustomers,
      totalWorkers,
      settlementBilledPaisa,
      settlementPaidPaisa,
      settlementOutstandingPaisa: Math.max(0, settlementBilledPaisa - settlementPaidPaisa),
      pendingSettlementCount,
    },
    monthlyTrends: recentPeriods.map((p) => ({
      period: p,
      settlementBilledPkr: (billedByPeriod.get(p) || 0) / 100,
      settlementCollectedPkr: (paidByPeriod.get(p) || 0) / 100,
    })),
    settlementInvoices: settlementInvoices.map((inv) => ({
      id: String(inv._id),
      billingPeriod: inv.billingPeriod,
      description: inv.description,
      amountDuePaisa: inv.amountDuePaisa,
      adjustmentPaisa: inv.adjustmentPaisa,
      status: inv.status,
      dueDate: inv.dueDate,
    })),
    settlementPaymentsCount: settlementPayments.length,
  };
}

export async function getProviderDashboardData(
  providerId: Types.ObjectId,
  billingPeriod?: string
) {
  const period = billingPeriod || getCurrentBillingPeriod();
  const recentPeriods = listRecentPeriods(6).reverse();

  const [
    totalCustomers,
    totalWorkers,
    totalAreas,
    periodInvoicesAgg,
    allOutstandingAgg,
    pendingVerificationsCount,
    workers,
    areas,
    customerAreaDistribution,
    monthlyTrendsAgg,
    paymentMethodAgg,
    workerCollectionAgg,
  ] = await Promise.all([
    CustomerModel.countDocuments({ providerId }),
    WorkerModel.countDocuments({ providerId }),
    AreaModel.countDocuments({ providerId }),
    InvoiceModel.aggregate([
      { $match: { providerId, billingPeriod: period, status: { $ne: 'CANCELLED' } } },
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
          _id: null,
          expectedPaisa: { $sum: '$amountDuePaisa' },
          collectedPaisa: { $sum: { $min: ['$amountDuePaisa', '$allocatedPaisa'] } },
          paidCustomers: { $sum: { $cond: [{ $eq: ['$status', 'PAID'] }, 1, 0] } },
          partialCustomers: { $sum: { $cond: [{ $eq: ['$status', 'PARTIAL'] }, 1, 0] } },
          pendingCustomers: {
            $sum: { $cond: [{ $in: ['$status', ['PENDING', 'OVERDUE']] }, 1, 0] },
          },
        },
      },
    ]),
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
          _id: null,
          totalBilled: { $sum: '$amountDuePaisa' },
          totalAllocated: { $sum: { $min: ['$amountDuePaisa', '$allocatedPaisa'] } },
        },
      },
    ]),
    PaymentModel.countDocuments({ providerId, verificationStatus: 'PENDING_VERIFICATION' }),
    WorkerModel.find({ providerId }).lean(),
    AreaModel.find({ providerId }).lean(),
    CustomerModel.aggregate([
      { $match: { providerId } },
      { $group: { _id: '$areaId', count: { $sum: 1 } } },
    ]),
    InvoiceModel.aggregate([
      { $match: { providerId, billingPeriod: { $in: recentPeriods }, status: { $ne: 'CANCELLED' } } },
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
          _id: '$billingPeriod',
          expectedPaisa: { $sum: '$amountDuePaisa' },
          collectedPaisa: { $sum: { $min: ['$amountDuePaisa', '$allocatedPaisa'] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    PaymentModel.aggregate([
      {
        $match: {
          providerId,
          verificationStatus: 'VERIFIED',
          paymentSource: { $ne: 'REVERSAL' },
          amountPaisa: { $gt: 0 },
        },
      },
      { $group: { _id: '$paymentMethod', totalPaisa: { $sum: '$amountPaisa' }, count: { $sum: 1 } } },
    ]),
    PaymentModel.aggregate([
      {
        $match: {
          providerId,
          verificationStatus: 'VERIFIED',
          paymentSource: { $ne: 'REVERSAL' },
          collectedByWorkerId: { $ne: null },
          amountPaisa: { $gt: 0 },
        },
      },
      { $group: { _id: '$collectedByWorkerId', totalPaisa: { $sum: '$amountPaisa' } } },
    ]),
  ]);

  let totalCashHeldByWorkersPaisa = 0;
  for (const w of workers) {
    const custody = await getWorkerCustodySummary(providerId, w._id);
    totalCashHeldByWorkersPaisa += custody.cashHeldPaisa;
  }

  const periodStats = periodInvoicesAgg[0] || {
    expectedPaisa: 0,
    collectedPaisa: 0,
    paidCustomers: 0,
    partialCustomers: 0,
    pendingCustomers: 0,
  };
  const allOut = allOutstandingAgg[0] || { totalBilled: 0, totalAllocated: 0 };
  const totalOutstandingDuesPaisa = Math.max(0, allOut.totalBilled - allOut.totalAllocated);

  const areaNameMap = new Map(areas.map((a) => [String(a._id), a.name]));
  const workerNameMap = new Map(workers.map((w) => [String(w._id), w.name]));
  const trendMap = new Map(monthlyTrendsAgg.map((r) => [r._id, r]));

  return {
    billingPeriod: period,
    kpis: {
      totalCustomers,
      totalWorkers,
      totalAreas,
      currentMonthCollectionPaisa: periodStats.collectedPaisa,
      currentMonthExpectedPaisa: periodStats.expectedPaisa,
      paidCustomers: periodStats.paidCustomers,
      partialCustomers: periodStats.partialCustomers,
      pendingCustomers: periodStats.pendingCustomers,
      totalOutstandingDuesPaisa,
      cashHeldByWorkersPaisa: totalCashHeldByWorkersPaisa,
      pendingPaymentVerifications: pendingVerificationsCount,
    },
    charts: {
      monthlyCollections: recentPeriods.map((p) => ({
        period: p,
        expectedPkr: (trendMap.get(p)?.expectedPaisa || 0) / 100,
        collectedPkr: (trendMap.get(p)?.collectedPaisa || 0) / 100,
      })),
      paidVsPending: [
        { name: 'Paid', value: periodStats.paidCustomers },
        { name: 'Partial', value: periodStats.partialCustomers },
        { name: 'Pending / Overdue', value: periodStats.pendingCustomers },
      ],
      areaDistribution: customerAreaDistribution.map((r) => ({
        name: areaNameMap.get(String(r._id)) || 'Unassigned',
        customers: r.count,
      })),
      workerCollections: workerCollectionAgg.map((r) => ({
        name: workerNameMap.get(String(r._id)) || 'Worker',
        collectedPkr: r.totalPaisa / 100,
      })),
      paymentMethods: paymentMethodAgg.map((r) => ({
        method: r._id,
        totalPkr: r.totalPaisa / 100,
        count: r.count,
      })),
    },
  };
}

export async function getCustomerFullFinancialProfile(
  providerId: Types.ObjectId,
  customerId: string
) {
  const {
    buildInvoiceNumber,
    computeCustomerCycleDates,
    getBillingCycleAnchorDay,
    getKarachiDateParts,
  } = await import('../../lib/utils/timezone');
  const { getInvoiceTimelineStatus } = await import('../../lib/billing/allocations');

  const customer = await CustomerModel.findOne({ _id: customerId, providerId })
    .populate('areaId', 'name')
    .populate('assignedWorkerIds', 'name phone')
    .lean();
  if (!customer) return null;

  const [invoices, allocations, payments] = await Promise.all([
    InvoiceModel.find({ providerId, customerId: customer._id })
      .sort({ billingPeriod: -1 })
      .lean(),
    PaymentAllocationModel.find({ providerId, customerId: customer._id })
      .sort({ createdAt: 1 })
      .lean(),
    PaymentModel.find({ providerId, customerId: customer._id })
      .sort({ createdAt: -1 })
      .populate('collectedByWorkerId', 'name')
      .populate('verifiedByUserId', 'name')
      .lean(),
  ]);

  const now = new Date();
  const currentPeriod = getCurrentBillingPeriod(now);
  const anchorDay = getBillingCycleAnchorDay(
    customer.billingStartDate,
    customer.billingCycleAnchorDay
  );

  const invoiceLookup = new Map(invoices.map((inv) => [String(inv._id), inv]));
  const paymentLookup = new Map(payments.map((p) => [String(p._id), p]));
  const reversalsByOriginalId = new Map<string, { id: string; reason: string; createdAt: Date }>();

  let totalVerifiedPaymentsPaisa = 0;
  for (const p of payments) {
    if (p.verificationStatus === 'VERIFIED' && p.paymentSource !== 'REVERSAL' && p.amountPaisa > 0) {
      totalVerifiedPaymentsPaisa += p.amountPaisa;
    }
    if (p.reversedPaymentId) {
      reversalsByOriginalId.set(String(p.reversedPaymentId), {
        id: String(p._id),
        reason: p.notes,
        createdAt: p.createdAt,
      });
    }
  }

  const allocByInvoice = new Map<string, number>();
  const allocDetailsByInvoice = new Map<string, any[]>();
  const allocDetailsByPayment = new Map<string, any[]>();
  const allocSumByPayment = new Map<string, number>();
  let totalAllocatedPaisa = 0;

  for (const a of allocations) {
    const invId = String(a.invoiceId);
    const payId = String(a.paymentId);
    allocByInvoice.set(invId, (allocByInvoice.get(invId) || 0) + a.allocatedAmountPaisa);
    allocSumByPayment.set(payId, (allocSumByPayment.get(payId) || 0) + a.allocatedAmountPaisa);
    totalAllocatedPaisa += a.allocatedAmountPaisa;

    const p = paymentLookup.get(payId);
    const inv = invoiceLookup.get(invId);

    const invList = allocDetailsByInvoice.get(invId) || [];
    invList.push({
      id: String(a._id),
      paymentId: payId,
      allocatedAmountPaisa: a.allocatedAmountPaisa,
      paymentMethod: p?.paymentMethod || 'OTHER',
      paymentSource: p?.paymentSource || 'PROVIDER_MANUAL',
      transactionReference: p?.transactionReference || '',
      collectedByWorkerName:
        (p?.collectedByWorkerId as unknown as { name?: string } | null)?.name || null,
      verifiedByName: (p?.verifiedByUserId as unknown as { name?: string } | null)?.name || null,
      verifiedAt: p?.verifiedAt || null,
      verificationStatus: p?.verificationStatus || 'PENDING_VERIFICATION',
      hasReceipt: Boolean(p?.receiptAsset?.publicId),
      notes: p?.notes || '',
      createdAt: a.createdAt,
      paymentCreatedAt: p?.createdAt || a.createdAt,
    });
    allocDetailsByInvoice.set(invId, invList);

    const payList = allocDetailsByPayment.get(payId) || [];
    payList.push({
      invoiceId: invId,
      billingPeriod: inv?.billingPeriod || '',
      invoiceNumber:
        inv?.invoiceNumber || (inv ? buildInvoiceNumber(inv.billingPeriod, invId) : ''),
      allocatedAmountPaisa: a.allocatedAmountPaisa,
    });
    allocDetailsByPayment.set(payId, payList);
  }

  const yearSet = new Set<number>([2025, 2026, 2027, getKarachiDateParts(now).year]);

  const enrichedInvoices = invoices.map((inv) => {
    const id = String(inv._id);
    const paidPaisa = allocByInvoice.get(id) || 0;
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
    const originalAmountPaisa = inv.originalAmountPaisa ?? inv.monthlyPricePaisa;
    const adjustmentPaisa = inv.adjustmentPaisa ?? 0;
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
    const invYear = Number(inv.billingPeriod.slice(0, 4));
    if (Number.isInteger(invYear)) yearSet.add(invYear);

    const isPrepaid =
      timelineStatus === 'PAID' &&
      ((periodStartDate instanceof Date && periodStartDate.getTime() > now.getTime()) ||
        inv.billingPeriod > currentPeriod);

    return {
      id,
      invoiceNumber,
      billingPeriod: inv.billingPeriod,
      periodStartDate,
      periodEndDate,
      packageSpeedSnapshot: inv.packageSpeedSnapshot,
      monthlyPricePaisa: inv.monthlyPricePaisa,
      originalAmountPaisa,
      adjustmentPaisa,
      adjustmentReason: inv.adjustmentReason || '',
      amountDuePaisa: inv.amountDuePaisa,
      paidPaisa,
      remainingPaisa:
        inv.status === 'CANCELLED' ? 0 : Math.max(0, inv.amountDuePaisa - paidPaisa),
      dueDate: inv.dueDate,
      status: inv.status,
      timelineStatus,
      isPrepaid,
      allocations: allocDetailsByInvoice.get(id) || [],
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

  const availableYears = Array.from(yearSet).sort((a, b) => a - b);

  return {
    customer: {
      id: String(customer._id),
      name: customer.name,
      phone: customer.phone,
      alternatePhone: customer.alternatePhone || '',
      address: customer.address,
      areaId: String((customer.areaId as unknown as { _id: Types.ObjectId })?._id || customer.areaId),
      areaName: (customer.areaId as unknown as { name?: string })?.name || '',
      serviceType: customer.serviceType || 'WIFI',
      packageSpeed: customer.packageSpeed,
      monthlyPricePaisa: customer.monthlyPricePaisa,
      billingStartDate: customer.billingStartDate,
      billingCycleAnchorDay: anchorDay,
      dueDay: customer.dueDay,
      graceDays: customer.graceDays ?? null,
      assignedWorkers: (
        customer.assignedWorkerIds as unknown as Array<{ _id: Types.ObjectId; name: string; phone: string }>
      ).map((w) => ({ id: String(w._id), name: w.name, phone: w.phone })),
      hasActivePortalLink: Boolean(customer.portalTokenHash && !customer.portalTokenRevokedAt),
      status: customer.status,
      deactivatedAt: customer.deactivatedAt || null,
      createdAt: customer.createdAt,
    },
    currentBillingPeriod: currentPeriod,
    availableYears,
    summary,
    invoices: enrichedInvoices,
    payments: payments.map((p) => {
      const pid = String(p._id);
      const allocatedTotalPaisa = allocSumByPayment.get(pid) || 0;
      const isActiveVerified =
        p.verificationStatus === 'VERIFIED' && p.paymentSource !== 'REVERSAL' && p.amountPaisa > 0;
      return {
        id: pid,
        amountPaisa: p.amountPaisa,
        allocatedTotalPaisa,
        unallocatedCreditPaisa: isActiveVerified
          ? Math.max(0, p.amountPaisa - allocatedTotalPaisa)
          : 0,
        allocations: allocDetailsByPayment.get(pid) || [],
        paymentMethod: p.paymentMethod,
        paymentSource: p.paymentSource,
        targetBillingPeriod: p.targetBillingPeriod,
        transactionReference: p.transactionReference,
        hasReceipt: Boolean(p.receiptAsset?.publicId),
        receiptMetadata: p.receiptAsset?.publicId
          ? {
              storageProvider: p.receiptAsset.storageProvider,
              publicId: p.receiptAsset.publicId,
              resourceType: p.receiptAsset.resourceType,
              deliveryType: p.receiptAsset.deliveryType,
              format: p.receiptAsset.format,
              mimeType: p.receiptAsset.mimeType,
              bytes: p.receiptAsset.bytes,
              uploadedAt: p.receiptAsset.uploadedAt,
            }
          : null,
        attachments: (p.attachments || []).map((a) => ({
          publicId: a.publicId,
          format: a.format,
          mimeType: a.mimeType,
          bytes: a.bytes,
          uploadedAt: a.uploadedAt,
        })),
        verificationStatus: p.verificationStatus,
        collectedByWorkerName:
          (p.collectedByWorkerId as unknown as { name?: string } | null)?.name || null,
        verifiedByName: (p.verifiedByUserId as unknown as { name?: string } | null)?.name || null,
        verifiedAt: p.verifiedAt,
        rejectionReason: p.rejectionReason,
        reversal: reversalsByOriginalId.get(pid) || null,
        reversedPaymentId: p.reversedPaymentId ? String(p.reversedPaymentId) : null,
        notes: p.notes,
        createdAt: p.createdAt,
      };
    }),
  };
}

