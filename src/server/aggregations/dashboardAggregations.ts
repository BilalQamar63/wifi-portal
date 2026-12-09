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

export async function getSuperAdminDashboardData(superAdminUserId: Types.ObjectId | string) {
  const period = getCurrentBillingPeriod();
  const [year, month] = period.split('-').map(Number);
  const periodStart = new Date(Date.UTC(year, month - 1, 1) - 5 * 60 * 60 * 1000);
  const periodEnd = new Date(Date.UTC(year, month, 1) - 5 * 60 * 60 * 1000);

  const providers = await ProviderModel.find({ createdBySuperAdminId: superAdminUserId })
    .sort({ createdAt: -1 })
    .lean();
  const providerIds = providers.map((provider) => provider._id);

  const [
    customerCountsByProvider,
    workerCountsByProvider,
    settlementInvoices,
    recentNotifications,
  ] = await Promise.all([
    CustomerModel.aggregate([
      { $match: { providerId: { $in: providerIds } } },
      { $group: { _id: '$providerId', count: { $sum: 1 } } },
    ]),
    WorkerModel.aggregate([
      { $match: { providerId: { $in: providerIds } } },
      { $group: { _id: '$providerId', count: { $sum: 1 } } },
    ]),
    ProviderSettlementInvoiceModel.find({
      providerId: { $in: providerIds },
      billingPeriod: period,
    }).lean(),
    NotificationModel.find({
      providerId: { $in: providerIds },
      type: {
        $in: [
          'SETTLEMENT_PAYMENT_SUBMITTED',
          'PROVIDER_CREATED',
          'SETTLEMENT_INVOICE_CREATED',
        ],
      },
      createdAt: { $gte: periodStart, $lt: periodEnd },
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
  ]);

  const currentInvoiceIds = settlementInvoices.map((inv) => inv._id);
  const settlementPayments = currentInvoiceIds.length
    ? await ProviderSettlementPaymentModel.find({
        settlementInvoiceId: { $in: currentInvoiceIds },
      })
        .sort({ createdAt: -1 })
        .populate('providerId', 'name')
        .lean()
    : [];

  const customerMap = new Map(customerCountsByProvider.map((r) => [String(r._id), r.count]));
  const workerMap = new Map(workerCountsByProvider.map((r) => [String(r._id), r.count]));

  const billedByProvider = new Map<string, number>();
  let settlementBilledMonthPaisa = 0;

  for (const inv of settlementInvoices) {
    const netDue = Math.max(0, inv.amountDuePaisa + (inv.adjustmentPaisa || 0));
    const provId = String(inv.providerId);
    billedByProvider.set(provId, (billedByProvider.get(provId) || 0) + netDue);
    settlementBilledMonthPaisa += netDue;
  }

  const paidByProvider = new Map<string, number>();
  let pendingSettlementSubmissionsCount = 0;
  let verifiedSettlementPaymentsCount = 0;

  for (const pay of settlementPayments) {
    if (pay.verificationStatus === 'PENDING_VERIFICATION') {
      pendingSettlementSubmissionsCount += 1;
    } else if (pay.verificationStatus === 'VERIFIED') {
      verifiedSettlementPaymentsCount += 1;
      const provId = String(pay.providerId);
      paidByProvider.set(provId, (paidByProvider.get(provId) || 0) + pay.amountPaisa);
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
      monthlySoftwareFeePaisa: p.monthlySoftwareFeePaisa ?? null,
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
  const settlementCollectedMonthPaisa = Array.from(paidByProvider.values()).reduce(
    (total, amount) => total + amount,
    0
  );

  return {
    billingPeriod: period,
    kpis: {
      totalProviders: providers.length,
      activeProviders,
      totalCustomers,
      totalWorkers,
      settlementBilledMonthPaisa,
      settlementCollectedMonthPaisa,
      pendingSettlementSubmissionsCount,
      verifiedSettlementPaymentsCount,
      totalSettlementOutstandingPaisa,
    },
    providerSummaries,
    recentSettlementActivity: settlementPayments.slice(0, 8).map((s) => ({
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
  superAdminUserId: Types.ObjectId | string
) {
  const period = getCurrentBillingPeriod();
  const provider = await ProviderModel.findOne({
    _id: providerId,
    createdBySuperAdminId: superAdminUserId,
  }).lean();
  if (!provider) return null;

  const [totalCustomers, totalWorkers, settlementInvoices] = await Promise.all([
    CustomerModel.countDocuments({ providerId: provider._id }),
    WorkerModel.countDocuments({ providerId: provider._id }),
    ProviderSettlementInvoiceModel.find({
      providerId: provider._id,
      billingPeriod: period,
    })
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const settlementPayments = settlementInvoices.length
    ? await ProviderSettlementPaymentModel.find({
        providerId: provider._id,
        settlementInvoiceId: { $in: settlementInvoices.map((inv) => inv._id) },
      })
        .sort({ createdAt: -1 })
        .lean()
    : [];

  let settlementBilledPaisa = 0;
  for (const inv of settlementInvoices) {
    settlementBilledPaisa += Math.max(0, inv.amountDuePaisa + (inv.adjustmentPaisa || 0));
  }

  let settlementPaidPaisa = 0;
  let pendingSettlementCount = 0;

  for (const pay of settlementPayments) {
    if (pay.verificationStatus === 'PENDING_VERIFICATION') {
      pendingSettlementCount += 1;
    } else if (pay.verificationStatus === 'VERIFIED') {
      settlementPaidPaisa += pay.amountPaisa;
    }
  }

  // Strictly platform governance & SaaS settlement data — zero provider earnings, customer dues, or operating areas
  return {
    provider: {
      id: String(provider._id),
      name: provider.name,
      phone: provider.phone,
      supportPhone: provider.supportPhone,
      monthlySoftwareFeePaisa: provider.monthlySoftwareFeePaisa ?? null,
      status: provider.status,
      createdAt: provider.createdAt,
    },
    billingPeriod: period,
    aggregates: {
      totalCustomers,
      totalWorkers,
      monthlySoftwareFeePaisa: provider.monthlySoftwareFeePaisa ?? null,
      settlementBilledPaisa,
      settlementPaidPaisa,
      settlementOutstandingPaisa: Math.max(0, settlementBilledPaisa - settlementPaidPaisa),
      pendingSettlementCount,
    },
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
    pendingSettlementCount,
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
      { $match: { providerId, billingPeriod: period } },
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
      { $match: { providerId } },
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
      { $match: { providerId, billingPeriod: { $in: recentPeriods } } },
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
  const customer = await CustomerModel.findOne({ _id: customerId, providerId })
    .populate('areaId', 'name')
    .populate('assignedWorkerIds', 'name phone')
    .lean();
  if (!customer) return null;

  const [invoices, allocations, payments] = await Promise.all([
    InvoiceModel.find({ providerId, customerId: customer._id })
      .sort({ billingPeriod: -1 })
      .lean(),
    PaymentAllocationModel.find({ providerId, customerId: customer._id }).lean(),
    PaymentModel.find({ providerId, customerId: customer._id })
      .sort({ createdAt: -1 })
      .populate('collectedByWorkerId', 'name')
      .populate('verifiedByUserId', 'name')
      .lean(),
  ]);

  const allocByInvoice = new Map<string, number>();
  let totalAllocatedPaisa = 0;
  for (const a of allocations) {
    const key = String(a.invoiceId);
    allocByInvoice.set(key, (allocByInvoice.get(key) || 0) + a.allocatedAmountPaisa);
    totalAllocatedPaisa += a.allocatedAmountPaisa;
  }

  let totalVerifiedPaymentsPaisa = 0;
  for (const p of payments) {
    if (p.verificationStatus === 'VERIFIED') {
      totalVerifiedPaymentsPaisa += p.amountPaisa;
    }
  }

  const enrichedInvoices = invoices.map((inv) => {
    const paidPaisa = allocByInvoice.get(String(inv._id)) || 0;
    return {
      id: String(inv._id),
      billingPeriod: inv.billingPeriod,
      packageSpeedSnapshot: inv.packageSpeedSnapshot,
      monthlyPricePaisa: inv.monthlyPricePaisa,
      amountDuePaisa: inv.amountDuePaisa,
      paidPaisa,
      remainingPaisa: Math.max(0, inv.amountDuePaisa - paidPaisa),
      dueDate: inv.dueDate,
      status: inv.status,
    };
  });

  const summary = calculateCustomerFinancialSummary({
    invoices: enrichedInvoices.map((i) => ({
      amountDuePaisa: i.amountDuePaisa,
      allocatedPaisa: i.paidPaisa,
      status: i.status,
    })),
    totalVerifiedPaymentsPaisa,
    totalAllocatedPaisa,
  });

  return {
    customer: {
      id: String(customer._id),
      name: customer.name,
      phone: customer.phone,
      address: customer.address,
      areaId: String((customer.areaId as unknown as { _id: Types.ObjectId })?._id || customer.areaId),
      areaName: (customer.areaId as unknown as { name?: string })?.name || '',
      packageSpeed: customer.packageSpeed,
      monthlyPricePaisa: customer.monthlyPricePaisa,
      billingStartDate: customer.billingStartDate,
      dueDay: customer.dueDay,
      assignedWorkers: (
        customer.assignedWorkerIds as unknown as Array<{ _id: Types.ObjectId; name: string; phone: string }>
      ).map((w) => ({ id: String(w._id), name: w.name, phone: w.phone })),
      hasActivePortalLink: Boolean(customer.portalTokenHash && !customer.portalTokenRevokedAt),
      status: customer.status,
      createdAt: customer.createdAt,
    },
    summary,
    invoices: enrichedInvoices,
    payments: payments.map((p) => ({
      id: String(p._id),
      amountPaisa: p.amountPaisa,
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
      notes: p.notes,
      createdAt: p.createdAt,
    })),
  };
}
