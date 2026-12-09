import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  AreaModel,
  CustomerModel,
  InvoiceModel,
  PaymentAllocationModel,
  PaymentModel,
  ProviderModel,
  ProviderSettlementInvoiceModel,
  ReceiptAttachmentModel,
  UploadTicketModel,
  UserModel,
  WorkerModel,
} from './db/models';
import { canWorkerAccessCustomer } from './policies/authMiddleware';
import { hashPassword, sha256Hex, verifyPassword } from './security/crypto';
import {
  adjustOrCancelCustomerInvoice,
  generateCustomerBillingInvoices,
  generateMonthlyInvoices,
} from './services/billingService';
import {
  addAuthorizedPaymentAttachment,
  allocateCustomerAvailableCredit,
  recordProviderCustomerPayment,
  rejectCustomerPayment,
  removeCustomerPaymentReceipt,
  replaceCustomerPaymentReceipt,
  reverseVerifiedPayment,
  submitCustomerPortalPayment,
  verifyCustomerPayment,
} from './services/paymentService';
import {
  createSettlementInvoice,
  submitProviderSettlementPayment,
} from './services/settlementService';
import {
  decideCashHandover,
  getWorkerCustodySummary,
  recordWorkerCashCollection,
  submitWorkerCashHandover,
} from './services/cashCollectionService';
import { consumeAndVerifyUploadTicket, issueUploadTicket } from './services/mediaService';
import {
  getCustomerFullFinancialProfile,
  getProviderSingleSummaryForSuperAdmin,
  getSuperAdminDashboardData,
} from './aggregations/dashboardAggregations';
import type { DeliveryType, VerifiedCloudinaryAsset } from '../lib/storage/storage.types';
import { addMonthsToBillingPeriod, getCurrentBillingPeriod } from '../lib/utils/timezone';

let replSet: MongoMemoryReplSet;

const ORIGINAL_CLOUDINARY_ENV = {
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
};

function makeFakeVerifier(overrides?: Partial<VerifiedCloudinaryAsset>) {
  return async (params: {
    publicId: string;
    expectedFolder: string;
    expectedDeliveryType: DeliveryType;
  }): Promise<VerifiedCloudinaryAsset> => {
    if (!params.publicId.startsWith(`${params.expectedFolder}/`)) {
      throw new Error('Asset public ID does not match authorized tenant folder');
    }
    return {
      storageProvider: 'cloudinary',
      publicId: params.publicId,
      assetId: 'asset-verified-123',
      version: 1700000001,
      resourceType: 'image',
      deliveryType: params.expectedDeliveryType,
      format: 'png',
      mimeType: 'image/png',
      bytes: 48210,
      width: 800,
      height: 1200,
      secureUrl: null,
      uploadedAt: new Date(),
      ...overrides,
    };
  };
}

test.before(async () => {
  process.env.CLOUDINARY_CLOUD_NAME = 'demo-netbill-cloud';
  process.env.CLOUDINARY_API_KEY = '123456789012345';
  process.env.CLOUDINARY_API_SECRET = 'test_cloudinary_secret_key';

  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(replSet.getUri('netbill_test'));
});

test.after(async () => {
  for (const [k, v] of Object.entries(ORIGINAL_CLOUDINARY_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await mongoose.disconnect();
  if (replSet) await replSet.stop();
});

test('end-to-end multi-tenant billing, Cloudinary receipt lifecycle, tenant isolation, verification, reversal, and worker cash custody', async () => {
  const pwHash = await hashPassword('StrongPass!1');
  assert.equal(await verifyPassword('StrongPass!1', pwHash), true);
  assert.equal(await verifyPassword('WrongPass', pwHash), false);

  const superAdmin = await UserModel.create({
    name: 'Super Admin',
    phone: '923000000001',
    passwordHash: pwHash,
    role: 'SUPER_ADMIN',
    isActive: true,
  });

  // Provider A & Provider B
  const pAUser = await UserModel.create({
    name: 'Provider A Admin',
    phone: '923000000002',
    passwordHash: pwHash,
    role: 'PROVIDER_ADMIN',
    isActive: true,
  });
  const pA = await ProviderModel.create({
    name: 'Provider A',
    phone: '923000000002',
    supportPhone: '923000000002',
    userId: pAUser._id,
    status: 'ACTIVE',
  });
  pAUser.providerId = pA._id;
  await pAUser.save();

  const pBUser = await UserModel.create({
    name: 'Provider B Admin',
    phone: '923000000003',
    passwordHash: pwHash,
    role: 'PROVIDER_ADMIN',
    isActive: true,
  });
  const pB = await ProviderModel.create({
    name: 'Provider B',
    phone: '923000000003',
    supportPhone: '923000000003',
    userId: pBUser._id,
    status: 'ACTIVE',
  });
  pBUser.providerId = pB._id;
  await pBUser.save();

  const areaA1 = await AreaModel.create({ providerId: pA._id, name: 'Zone 1', status: 'ACTIVE' });
  const areaA2 = await AreaModel.create({ providerId: pA._id, name: 'Zone 2', status: 'ACTIVE' });
  const areaB1 = await AreaModel.create({ providerId: pB._id, name: 'Zone B', status: 'ACTIVE' });

  const workerUser = await UserModel.create({
    name: 'Worker Zone 1',
    phone: '923210000001',
    passwordHash: pwHash,
    role: 'WORKER',
    providerId: pA._id,
    isActive: true,
  });
  const worker1 = await WorkerModel.create({
    providerId: pA._id,
    userId: workerUser._id,
    name: 'Worker Zone 1',
    phone: '923210000001',
    assignedAreaIds: [areaA1._id],
    status: 'ACTIVE',
  });
  workerUser.workerId = worker1._id;
  await workerUser.save();

  const custA1 = await CustomerModel.create({
    providerId: pA._id,
    areaId: areaA1._id,
    name: 'Customer A1',
    phone: '923330000001',
    address: 'House 1',
    packageSpeed: '20 Mbps',
    monthlyPricePaisa: 200000,
    billingStartDate: new Date(Date.UTC(2026, 0, 1)),
    dueDay: 15,
    portalTokenHash: sha256Hex(crypto.randomBytes(16).toString('hex')),
    status: 'ACTIVE',
  });
  const populatedCustA1 = await CustomerModel.findById(custA1._id)
    .populate('areaId', 'name')
    .lean();
  assert.ok(populatedCustA1);
  assert.equal(await canWorkerAccessCustomer(worker1._id, pA._id, custA1), true);
  assert.equal(await canWorkerAccessCustomer(worker1._id, pA._id, populatedCustA1), true);

  const custA2 = await CustomerModel.create({
    providerId: pA._id,
    areaId: areaA2._id,
    name: 'Customer A2 (Zone 2)',
    phone: '923330000002',
    address: 'House 2',
    packageSpeed: '20 Mbps',
    monthlyPricePaisa: 200000,
    billingStartDate: new Date(Date.UTC(2026, 0, 1)),
    dueDay: 15,
    status: 'INACTIVE', // Deactivated must not receive new invoices
  });

  const custB1 = await CustomerModel.create({
    providerId: pB._id,
    areaId: areaB1._id,
    name: 'Customer B1',
    phone: '923330000003',
    address: 'House B',
    packageSpeed: '30 Mbps',
    monthlyPricePaisa: 300000,
    billingStartDate: new Date(Date.UTC(2026, 0, 1)),
    dueDay: 15,
    status: 'ACTIVE',
  });

  // Tenant isolation check: Provider B cannot read Provider A customer profile
  const crossProfile = await getCustomerFullFinancialProfile(pB._id, String(custA1._id));
  assert.equal(crossProfile, null);

  // Generate 2026-11 invoices twice -> second run creates 0 duplicates
  const gen1 = await generateMonthlyInvoices({
    providerId: pA._id,
    billingPeriod: '2026-11',
    actorUserId: pAUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });
  assert.equal(gen1.createdCount, 1);
  const gen2 = await generateMonthlyInvoices({
    providerId: pA._id,
    billingPeriod: '2026-11',
    actorUserId: pAUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });
  assert.equal(gen2.createdCount, 0);

  // Price change does NOT alter 2026-11 invoice snapshot
  await CustomerModel.updateOne({ _id: custA1._id }, { $set: { monthlyPricePaisa: 250000 } });
  const invNov = await InvoiceModel.findOne({ customerId: custA1._id, billingPeriod: '2026-11' }).lean();
  assert.equal(invNov?.amountDuePaisa, 200000);

  // Generate 2026-12 invoice uses new Rs 2,500 rate
  await generateMonthlyInvoices({
    providerId: pA._id,
    billingPeriod: '2026-12',
    actorUserId: pAUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });
  const invDec = await InvoiceModel.findOne({ customerId: custA1._id, billingPeriod: '2026-12' }).lean();
  assert.equal(invDec?.amountDuePaisa, 250000);

  const futureOnlyCustomer = await CustomerModel.create({
    providerId: pA._id,
    areaId: areaA1._id,
    name: 'Future Bill Customer',
    phone: '923330000004',
    address: 'House 4',
    packageSpeed: '20 Mbps',
    monthlyPricePaisa: 200000,
    billingStartDate: new Date(Date.UTC(2026, 0, 1)),
    dueDay: 15,
    status: 'ACTIVE',
  });
  const [currentYear, currentMonth] = getCurrentBillingPeriod().split('-').map(Number);
  const futureBillingPeriod =
    currentMonth === 12
      ? `${currentYear + 1}-01`
      : `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
  await InvoiceModel.create({
    providerId: pA._id,
    customerId: futureOnlyCustomer._id,
    billingPeriod: futureBillingPeriod,
    packageSpeedSnapshot: futureOnlyCustomer.packageSpeed,
    monthlyPricePaisa: futureOnlyCustomer.monthlyPricePaisa,
    amountDuePaisa: futureOnlyCustomer.monthlyPricePaisa,
    dueDate: new Date(Date.UTC(currentYear, currentMonth, 15)),
    status: 'PENDING',
  });
  await assert.rejects(
    () =>
      recordWorkerCashCollection({
        providerId: pA._id,
        workerId: worker1._id,
        actorUserId: workerUser._id,
        customerId: String(futureOnlyCustomer._id),
        amountPaisa: 200000,
        targetBillingPeriod: futureBillingPeriod,
      }),
    /No current or past-due bills are available/
  );
  const anchorChangePeriod = addMonthsToBillingPeriod(futureBillingPeriod, 1);
  const followingAnchorPeriod = addMonthsToBillingPeriod(anchorChangePeriod, 1);
  await assert.rejects(
    () =>
      generateCustomerBillingInvoices({
        providerId: pA._id,
        customerId: String(futureOnlyCustomer._id),
        billingPeriod: anchorChangePeriod,
        cycleStartDate: `${anchorChangePeriod}-01`,
        actorUserId: pAUser._id,
        actorRole: 'PROVIDER_ADMIN',
      }),
    /Cycle start date must be after the previous billing cycle ends/
  );
  await generateCustomerBillingInvoices({
    providerId: pA._id,
    customerId: String(futureOnlyCustomer._id),
    billingPeriod: anchorChangePeriod,
    cycleStartDate: `${anchorChangePeriod}-11`,
    actorUserId: pAUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });
  const anchorChangeInvoice = await InvoiceModel.findOne({
    customerId: futureOnlyCustomer._id,
    billingPeriod: anchorChangePeriod,
  }).lean();
  assert.equal(anchorChangeInvoice?.periodStartDate?.getUTCDate(), 11);
  const updatedCycleCustomer = await CustomerModel.findById(futureOnlyCustomer._id).lean();
  assert.equal(updatedCycleCustomer?.billingCycleAnchorDay, 11);
  await generateCustomerBillingInvoices({
    providerId: pA._id,
    customerId: String(futureOnlyCustomer._id),
    billingPeriod: followingAnchorPeriod,
    actorUserId: pAUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });
  const followingInvoice = await InvoiceModel.findOne({
    customerId: futureOnlyCustomer._id,
    billingPeriod: followingAnchorPeriod,
  }).lean();
  assert.equal(followingInvoice?.periodStartDate?.getUTCDate(), 11);

  const verifier = makeFakeVerifier();

  // Signed upload ticket workflow for Customer A1
  const ticket1 = await issueUploadTicket({
    category: 'CUSTOMER_RECEIPT',
    providerId: pA._id,
    customerId: custA1._id,
    mimeType: 'image/png',
    bytes: 48210,
    filename: 'receipt.png',
  });
  assert.equal(ticket1.deliveryType, 'authenticated');

  // Cross-tenant / cross-customer ticket hijack must fail
  await assert.rejects(
    () =>
      consumeAndVerifyUploadTicket({
        uploadTicketId: ticket1.uploadTicketId,
        publicId: ticket1.publicId,
        expectedCategory: 'CUSTOMER_RECEIPT',
        expectedProviderId: pB._id,
        expectedCustomerId: custB1._id,
        verifier,
      }),
    /does not belong to this provider/
  );
  await assert.rejects(
    () =>
      consumeAndVerifyUploadTicket({
        uploadTicketId: ticket1.uploadTicketId,
        publicId: ticket1.publicId,
        expectedCategory: 'CUSTOMER_RECEIPT',
        expectedProviderId: pA._id,
        expectedCustomerId: custA2._id,
        verifier,
      }),
    /does not belong to this customer/
  );

  // Customer screenshot submission creates PENDING_VERIFICATION and does NOT reduce balance
  const sub1 = await submitCustomerPortalPayment({
    customerId: custA1._id,
    providerId: pA._id,
    billingPeriod: '2026-11',
    paymentMethod: 'JAZZCASH',
    amountPaisa: 120000,
    transactionReference: 'JC-101',
    notes: 'Partial',
    uploadTicketId: ticket1.uploadTicketId,
    publicId: ticket1.publicId,
    verifier,
  });
  assert.equal(sub1.verificationStatus, 'PENDING_VERIFICATION');
  assert.equal(sub1.receiptAsset?.storageProvider, 'cloudinary');
  assert.equal(sub1.receiptAsset?.deliveryType, 'authenticated');
  assert.equal(sub1.receiptAsset?.publicId, ticket1.publicId);
  assert.equal(sub1.receiptObjectKey, null);

  // Verify ReceiptAttachmentModel recorded Cloudinary metadata without any public URL
  const storedAttachment = await ReceiptAttachmentModel.findOne({ paymentId: sub1._id }).lean();
  assert.ok(storedAttachment);
  assert.equal(storedAttachment?.publicId, ticket1.publicId);
  assert.equal(storedAttachment?.deliveryType, 'authenticated');

  // Ticket cannot be replayed once consumed
  await assert.rejects(
    () =>
      submitCustomerPortalPayment({
        customerId: custA1._id,
        providerId: pA._id,
        billingPeriod: '2026-11',
        paymentMethod: 'JAZZCASH',
        amountPaisa: 120000,
        transactionReference: 'JC-REPLAY',
        notes: '',
        uploadTicketId: ticket1.uploadTicketId,
        publicId: ticket1.publicId,
        verifier,
      }),
    /invalid or expired/
  );

  let prof = await getCustomerFullFinancialProfile(pA._id, String(custA1._id));
  assert.equal(prof?.summary.totalOutstandingPaisa, 450000); // 2000 + 2500

  // Pending receipt can be replaced before verification without altering financial balance
  const replaceTicket = await issueUploadTicket({
    category: 'CUSTOMER_RECEIPT',
    providerId: pA._id,
    customerId: custA1._id,
    existingEntityId: String(sub1._id),
    mimeType: 'image/png',
    bytes: 51200,
    filename: 'clearer-receipt.png',
  });
  const replaced = await replaceCustomerPaymentReceipt({
    paymentId: String(sub1._id),
    providerId: pA._id,
    customerId: custA1._id,
    uploadTicketId: replaceTicket.uploadTicketId,
    publicId: replaceTicket.publicId,
    actorRole: 'CUSTOMER_PORTAL',
    verifier,
  });
  assert.equal(replaced.receiptAsset?.publicId, replaceTicket.publicId);
  prof = await getCustomerFullFinancialProfile(pA._id, String(custA1._id));
  assert.equal(prof?.summary.totalOutstandingPaisa, 450000);

  // Provider approves partial Rs 1,200 -> 2026-11 becomes PARTIAL with Rs 800 remaining
  await verifyCustomerPayment({
    paymentId: String(sub1._id),
    providerId: pA._id,
    actorUserId: pAUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });
  prof = await getCustomerFullFinancialProfile(pA._id, String(custA1._id));
  assert.equal(prof?.summary.totalOutstandingPaisa, 330000);
  const novAfterPartial = prof?.invoices.find((i) => i.billingPeriod === '2026-11');
  assert.equal(novAfterPartial?.status, 'PARTIAL');
  assert.equal(novAfterPartial?.remainingPaisa, 80000);

  // Verified receipt CANNOT be removed or replaced
  await assert.rejects(
    () =>
      removeCustomerPaymentReceipt({
        paymentId: String(sub1._id),
        providerId: pA._id,
        customerId: custA1._id,
        actorRole: 'CUSTOMER_PORTAL',
      }),
    /cannot be deleted/
  );

  // Provider can add authenticated supplementary attachment to payment
  const attTicket = await issueUploadTicket({
    category: 'PAYMENT_ATTACHMENT',
    providerId: pA._id,
    actorUserId: pAUser._id,
    existingEntityId: String(sub1._id),
    mimeType: 'image/png',
    bytes: 20480,
    filename: 'bank-advice.png',
  });
  const addedAtt = await addAuthorizedPaymentAttachment({
    paymentId: String(sub1._id),
    providerId: pA._id,
    actorUserId: pAUser._id,
    uploadTicketId: attTicket.uploadTicketId,
    publicId: attTicket.publicId,
    verifier,
  });
  assert.equal(addedAtt.deliveryType, 'authenticated');

  // Pending receipt removal clears image while preserving Payment record and financial balances
  const pendingToClearTicket = await issueUploadTicket({
    category: 'CUSTOMER_RECEIPT',
    providerId: pA._id,
    customerId: custA1._id,
    mimeType: 'image/png',
    bytes: 33000,
    filename: 'temp.png',
  });
  const subCleared = await submitCustomerPortalPayment({
    customerId: custA1._id,
    providerId: pA._id,
    billingPeriod: '2026-11',
    paymentMethod: 'RAAST',
    amountPaisa: 50000,
    transactionReference: 'RST-900',
    notes: '',
    uploadTicketId: pendingToClearTicket.uploadTicketId,
    publicId: pendingToClearTicket.publicId,
    verifier,
  });
  await removeCustomerPaymentReceipt({
    paymentId: String(subCleared._id),
    providerId: pA._id,
    customerId: custA1._id,
    actorRole: 'CUSTOMER_PORTAL',
  });
  const clearedDoc = await PaymentModel.findById(subCleared._id).lean();
  assert.ok(clearedDoc); // Financial payment record preserved
  assert.equal(clearedDoc?.receiptAsset, null);
  prof = await getCustomerFullFinancialProfile(pA._id, String(custA1._id));
  assert.equal(prof?.summary.totalOutstandingPaisa, 330000);

  // Rejected screenshot does not change balance, and failed remote verification does not create payment
  const badTicket = await issueUploadTicket({
    category: 'CUSTOMER_RECEIPT',
    providerId: pA._id,
    customerId: custA1._id,
    mimeType: 'image/png',
    bytes: 15000,
    filename: 'fake.png',
  });
  await assert.rejects(
    () =>
      submitCustomerPortalPayment({
        customerId: custA1._id,
        providerId: pA._id,
        billingPeriod: '2026-11',
        paymentMethod: 'EASYPAISA',
        amountPaisa: 80000,
        transactionReference: 'EP-BADSIG',
        notes: '',
        uploadTicketId: badTicket.uploadTicketId,
        publicId: badTicket.publicId,
        verifier: async () => {
          throw new Error('Uploaded file failed binary image signature validation');
        },
      }),
    /binary image signature validation/
  );
  // Failed upload never alters balances
  prof = await getCustomerFullFinancialProfile(pA._id, String(custA1._id));
  assert.equal(prof?.summary.totalOutstandingPaisa, 330000);

  const rejectTicket = await issueUploadTicket({
    category: 'CUSTOMER_RECEIPT',
    providerId: pA._id,
    customerId: custA1._id,
    mimeType: 'image/png',
    bytes: 28000,
    filename: 'blurry.png',
  });
  const subRejected = await submitCustomerPortalPayment({
    customerId: custA1._id,
    providerId: pA._id,
    billingPeriod: '2026-11',
    paymentMethod: 'EASYPAISA',
    amountPaisa: 80000,
    transactionReference: 'EP-FAKE',
    notes: '',
    uploadTicketId: rejectTicket.uploadTicketId,
    publicId: rejectTicket.publicId,
    verifier,
  });
  await rejectCustomerPayment({
    paymentId: String(subRejected._id),
    providerId: pA._id,
    actorUserId: pAUser._id,
    actorRole: 'PROVIDER_ADMIN',
    reason: 'Blurred screenshot',
  });
  prof = await getCustomerFullFinancialProfile(pA._id, String(custA1._id));
  assert.equal(prof?.summary.totalOutstandingPaisa, 330000);

  // Provider settlement invoice & authenticated Cloudinary settlement receipt upload
  const settlementInv = await createSettlementInvoice({
    providerId: String(pA._id),
    billingPeriod: '2026-11',
    description: 'Platform SaaS fee',
    amountDuePaisa: 500000,
    adjustmentPaisa: 0,
    adjustmentReason: '',
    dueDate: new Date(Date.UTC(2026, 10, 25)),
    actorUserId: superAdmin._id,
  });
  const settlementTicket = await issueUploadTicket({
    category: 'PROVIDER_SETTLEMENT',
    providerId: pA._id,
    settlementInvoiceId: settlementInv._id,
    actorUserId: pAUser._id,
    mimeType: 'image/png',
    bytes: 64000,
    filename: 'settlement.png',
  });
  assert.equal(settlementTicket.deliveryType, 'authenticated');
  assert.match(settlementTicket.folder, new RegExp(`^isp-billing/provider-settlements/${String(pA._id)}/`));
  const settlementPay = await submitProviderSettlementPayment({
    providerId: pA._id,
    actorUserId: pAUser._id,
    settlementInvoiceId: String(settlementInv._id),
    amountPaisa: 500000,
    paymentMethod: 'BANK_TRANSFER',
    transactionReference: 'STL-777',
    uploadTicketId: settlementTicket.uploadTicketId,
    publicId: settlementTicket.publicId,
    verifier,
  });
  assert.equal(settlementPay.receiptAsset?.deliveryType, 'authenticated');
  assert.equal(settlementPay.receiptAsset?.publicId, settlementTicket.publicId);

  // Worker cannot collect from customer outside assigned area (Zone 2 or Provider B)
  await assert.rejects(
    () =>
      recordWorkerCashCollection({
        providerId: pA._id,
        workerId: worker1._id,
        actorUserId: workerUser._id,
        customerId: String(custA2._id),
        amountPaisa: 50000,
      }),
    /not authorized/
  );
  await assert.rejects(
    () =>
      recordWorkerCashCollection({
        providerId: pA._id,
        workerId: worker1._id,
        actorUserId: workerUser._id,
        customerId: String(custB1._id),
        amountPaisa: 50000,
      }),
    /not found/
  );

  // Worker collects Rs 2,500 cash from custA1 (allocated Rs 800 to Nov, Rs 1,700 to Dec)
  await recordWorkerCashCollection({
    providerId: pA._id,
    workerId: worker1._id,
    actorUserId: workerUser._id,
    customerId: String(custA1._id),
    amountPaisa: 250000,
    idempotencyKey: 'idem-1',
  });
  const cashDup = await recordWorkerCashCollection({
    providerId: pA._id,
    workerId: worker1._id,
    actorUserId: workerUser._id,
    customerId: String(custA1._id),
    amountPaisa: 250000,
    idempotencyKey: 'idem-1',
  });
  assert.equal(cashDup.duplicate, true);
  const autoCollectionAllocations = await PaymentAllocationModel.find({
    providerId: pA._id,
    paymentId: cashDup.payment._id,
  }).lean();
  const autoCollectionInvoices = await InvoiceModel.find({
    _id: { $in: autoCollectionAllocations.map((allocation) => allocation.invoiceId) },
  })
    .select('billingPeriod')
    .lean();
  assert.deepEqual(
    autoCollectionInvoices.map((invoice) => invoice.billingPeriod).sort(),
    ['2026-11', '2026-12']
  );

  let custody = await getWorkerCustodySummary(pA._id, worker1._id);
  assert.equal(custody.cashHeldPaisa, 250000);

  // Worker submits handover of Rs 2,000, provider confirms -> custody becomes Rs 500
  const ho1 = await submitWorkerCashHandover({
    providerId: pA._id,
    workerId: worker1._id,
    actorUserId: workerUser._id,
    amountPaisa: 200000,
  });
  await decideCashHandover({
    handoverId: String(ho1._id),
    providerId: pA._id,
    actorUserId: pAUser._id,
    decision: 'CONFIRMED',
  });
  custody = await getWorkerCustodySummary(pA._id, worker1._id);
  assert.equal(custody.cashHeldPaisa, 50000);
  assert.equal(custody.confirmedHandoversPaisa, 200000);

  // Auditable reversal of the Rs 1,200 partial payment restores Rs 1,200 outstanding
  await reverseVerifiedPayment({
    paymentId: String(sub1._id),
    providerId: pA._id,
    actorUserId: pAUser._id,
    actorRole: 'PROVIDER_ADMIN',
    reason: 'Duplicate bank entry',
  });
  prof = await getCustomerFullFinancialProfile(pA._id, String(custA1._id));
  assert.equal(prof?.summary.totalOutstandingPaisa, 200000); // 4500 - 2500 = 2000

  // Verify Super Admin aggregations strictly isolate provider earnings, customer dues, and operating areas
  const saDash = await getSuperAdminDashboardData('2026-11') as {
    kpis: Record<string, unknown>;
    providerSummaries: Array<Record<string, unknown>>;
    monthlyTrends: Array<Record<string, unknown>>;
    recentNotifications: Array<Record<string, unknown>>;
  };
  assert.equal(saDash.kpis.totalProviders, 2);
  assert.equal(saDash.kpis.activeProviders, 2);
  assert.equal(saDash.kpis.totalCustomers, 4);
  assert.equal(saDash.kpis.totalWorkers, 1);
  assert.equal(saDash.kpis.settlementBilledMonthPaisa, 500000);
  assert.equal('totalAreas' in saDash.kpis, false);
  assert.equal('totalMonthlyCollectionPaisa' in saDash.kpis, false);
  assert.equal('totalCustomerPaymentsCount' in saDash.kpis, false);
  assert.equal('totalPendingCustomerBillsCount' in saDash.kpis, false);

  const saProviderA = saDash.providerSummaries.find((p) => p.id === String(pA._id));
  assert.ok(saProviderA);
  assert.equal(saProviderA.settlementBilledPaisa, 500000);
  assert.equal(saProviderA.settlementOutstandingPaisa, 500000);
  assert.equal('totalAreas' in saProviderA, false);
  assert.equal('currentMonthCollectionPaisa' in saProviderA, false);
  assert.equal('currentMonthExpectedPaisa' in saProviderA, false);
  assert.equal('currentMonthPendingPaisa' in saProviderA, false);
  assert.equal('paidCustomers' in saProviderA, false);
  assert.equal('pendingCustomers' in saProviderA, false);

  for (const trend of saDash.monthlyTrends) {
    assert.equal('expectedPkr' in trend, false);
    assert.equal('collectedPkr' in trend, false);
    assert.equal('settlementBilledPkr' in trend, true);
    assert.equal('settlementCollectedPkr' in trend, true);
  }

  for (const note of saDash.recentNotifications) {
    assert.notEqual(note.type, 'PROVIDER_PAYMENT_ACTIVITY');
  }

  const saSingleA = await getProviderSingleSummaryForSuperAdmin(String(pA._id), '2026-11') as {
    provider: Record<string, unknown>;
    aggregates: Record<string, unknown>;
    monthlyTrends: Array<Record<string, unknown>>;
  } | null;
  assert.ok(saSingleA);
  assert.equal(saSingleA.aggregates.totalCustomers, 3);
  assert.equal(saSingleA.aggregates.totalWorkers, 1);
  assert.equal(saSingleA.aggregates.settlementBilledPaisa, 500000);
  assert.equal(saSingleA.aggregates.settlementOutstandingPaisa, 500000);
  assert.equal('totalAreas' in saSingleA.aggregates, false);
  assert.equal('expectedPaisa' in saSingleA.aggregates, false);
  assert.equal('collectedPaisa' in saSingleA.aggregates, false);
  assert.equal('pendingPaisa' in saSingleA.aggregates, false);
  assert.equal('paidCustomers' in saSingleA.aggregates, false);
  assert.equal('pendingCustomers' in saSingleA.aggregates, false);

  void ProviderSettlementInvoiceModel;
  void UploadTicketModel;
  void PaymentAllocationModel;
});

test('yearly billing tracker: custom 25th-to-25th cycles, 31st clamping, multi-month advance payments, credit allocation, invoice adjustments, and deactivation safeguards', async () => {
  const pwHash = await hashPassword('CyclePass!1');
  const provUser = await UserModel.create({
    name: 'Cycle Provider Admin',
    phone: '923009998877',
    passwordHash: pwHash,
    role: 'PROVIDER_ADMIN',
    isActive: true,
  });
  const prov = await ProviderModel.create({
    name: 'Cycle Net',
    phone: '923009998877',
    supportPhone: '923009998877',
    userId: provUser._id,
    status: 'ACTIVE',
  });
  provUser.providerId = prov._id;
  await provUser.save();

  const area = await AreaModel.create({ providerId: prov._id, name: 'DHA Phase 6', status: 'ACTIVE' });

  // Customer B: 25th-to-25th billing cycle (Dec 25 -> Jan 25 crossing year boundary)
  const cust25 = await CustomerModel.create({
    providerId: prov._id,
    areaId: area._id,
    name: 'Nadia 25th Cycle',
    phone: '923339991111',
    address: 'Lane 4',
    packageSpeed: '50 Mbps Fiber',
    monthlyPricePaisa: 300000, // Rs 3,000
    billingStartDate: new Date(Date.UTC(2026, 9, 25)),
    billingCycleAnchorDay: 25,
    dueDay: 5,
    status: 'ACTIVE',
  });

  // Customer C: 31st-to-31st cycle with month-end clamping
  const cust31 = await CustomerModel.create({
    providerId: prov._id,
    areaId: area._id,
    name: 'MonthEnd Customer',
    phone: '923339992222',
    address: 'Lane 9',
    packageSpeed: '30 Mbps',
    monthlyPricePaisa: 250000,
    billingStartDate: new Date(Date.UTC(2026, 0, 31)),
    billingCycleAnchorDay: 31,
    dueDay: 10,
    status: 'ACTIVE',
  });

  // 1. Generate 2026-12 and 2027-01 for cust25 (crossing calendar year boundary)
  await generateCustomerBillingInvoices({
    providerId: prov._id,
    customerId: String(cust25._id),
    billingPeriod: '2026-12',
    monthsAhead: 1,
    actorUserId: provUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });

  // Generate 2027-01 and 2027-02 for cust31 (verifying Jan 31 -> Feb 28 clamping)
  await generateCustomerBillingInvoices({
    providerId: prov._id,
    customerId: String(cust31._id),
    billingPeriod: '2027-01',
    monthsAhead: 1,
    actorUserId: provUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });

  let prof25 = await getCustomerFullFinancialProfile(prov._id, String(cust25._id));
  assert.ok(prof25);
  assert.equal(prof25.invoices.length, 2); // No duplicate invoices created across Dec 25 -> Jan 25
  const dec25Inv = prof25.invoices.find((i) => i.billingPeriod === '2026-12');
  assert.ok(dec25Inv);
  assert.equal(new Date(dec25Inv.periodStartDate).toISOString().slice(0, 10), '2026-12-25');
  assert.equal(new Date(dec25Inv.periodEndDate).toISOString().slice(0, 10), '2027-01-25');
  assert.ok(dec25Inv.invoiceNumber.startsWith('INV-202612-'));

  const prof31 = await getCustomerFullFinancialProfile(prov._id, String(cust31._id));
  const jan31Inv = prof31?.invoices.find((i) => i.billingPeriod === '2027-01');
  const febClampedInv = prof31?.invoices.find((i) => i.billingPeriod === '2027-02');
  assert.equal(new Date(jan31Inv!.periodStartDate).toISOString().slice(0, 10), '2027-01-31');
  assert.equal(new Date(jan31Inv!.periodEndDate).toISOString().slice(0, 10), '2027-02-28');
  assert.equal(new Date(febClampedInv!.periodStartDate).toISOString().slice(0, 10), '2027-02-28');
  assert.equal(new Date(febClampedInv!.periodEndDate).toISOString().slice(0, 10), '2027-03-31');

  // 2. Pending & Rejected screenshots MUST NOT count toward paid, prepaid, or credit
  const verifier = makeFakeVerifier();
  const pendingTicket = await issueUploadTicket({
    category: 'CUSTOMER_RECEIPT',
    providerId: prov._id,
    customerId: cust25._id,
    mimeType: 'image/png',
    bytes: 25000,
    filename: 'pending.png',
  });
  const pendingSub = await submitCustomerPortalPayment({
    customerId: cust25._id,
    providerId: prov._id,
    billingPeriod: '2026-12',
    paymentMethod: 'JAZZCASH',
    amountPaisa: 300000,
    transactionReference: 'PEND-1',
    notes: '',
    uploadTicketId: pendingTicket.uploadTicketId,
    publicId: pendingTicket.publicId,
    verifier,
  });
  prof25 = await getCustomerFullFinancialProfile(prov._id, String(cust25._id));
  assert.equal(prof25!.summary.totalVerifiedPaymentsPaisa, 0);
  assert.equal(prof25!.summary.prepaidPaisa, 0);
  assert.equal(prof25!.summary.availableCreditPaisa, 0);

  await rejectCustomerPayment({
    paymentId: String(pendingSub._id),
    providerId: prov._id,
    actorUserId: provUser._id,
    actorRole: 'PROVIDER_ADMIN',
    reason: 'Unreadable TID',
  });
  prof25 = await getCustomerFullFinancialProfile(prov._id, String(cust25._id));
  assert.equal(prof25!.summary.totalVerifiedPaymentsPaisa, 0);

  // 3. Multi-month advance payment: Rs 7,000 covers Dec (3,000) + Jan (3,000) + Rs 1,000 credit
  const jan27Inv = prof25!.invoices.find((i) => i.billingPeriod === '2027-01')!;
  const payRes = await recordProviderCustomerPayment({
    providerId: prov._id,
    customerId: String(cust25._id),
    actorUserId: provUser._id,
    amountPaisa: 700000,
    paymentMethod: 'BANK_TRANSFER',
    selectedInvoiceIds: [dec25Inv.id, jan27Inv.id],
    transactionReference: 'ADV-7000',
    notes: '2 months + advance',
    idempotencyKey: 'adv-7000-key',
  });
  assert.equal(payRes.unallocatedCreditPaisa, 100000);

  prof25 = await getCustomerFullFinancialProfile(prov._id, String(cust25._id));
  assert.equal(prof25!.summary.totalVerifiedPaymentsPaisa, 700000);
  assert.equal(prof25!.summary.availableCreditPaisa, 100000);
  assert.equal(prof25!.summary.totalOutstandingPaisa, 0);

  // 4. Generate another future invoice (2027-03 without auto-credit race by inserting directly or testing allocateCustomerAvailableCredit)
  // Let's generate 2027-03 and test both auto-credit & manual adjustment + credit allocation
  const marInv = await InvoiceModel.create({
    providerId: prov._id,
    customerId: cust25._id,
    billingPeriod: '2027-03',
    invoiceNumber: 'INV-202703-TEST1',
    periodStartDate: new Date(Date.UTC(2027, 2, 25)),
    periodEndDate: new Date(Date.UTC(2027, 3, 25)),
    packageSpeedSnapshot: '50 Mbps Fiber',
    monthlyPricePaisa: 300000,
    originalAmountPaisa: 300000,
    adjustmentPaisa: 0,
    amountDuePaisa: 300000,
    dueDate: new Date(Date.UTC(2027, 3, 5)),
    status: 'PENDING',
  });

  // Allocate available Rs 1,000 credit onto March invoice
  const credRes = await allocateCustomerAvailableCredit({
    providerId: prov._id,
    customerId: String(cust25._id),
    actorUserId: provUser._id,
    selectedInvoiceIds: [String(marInv._id)],
  });
  assert.equal(credRes.allocatedAmountPaisa, 100000);
  assert.equal(credRes.remainingCreditPaisa, 0);

  prof25 = await getCustomerFullFinancialProfile(prov._id, String(cust25._id));
  const marAfterCredit = prof25!.invoices.find((i) => i.billingPeriod === '2027-03')!;
  assert.equal(marAfterCredit.paidPaisa, 100000);
  assert.equal(marAfterCredit.remainingPaisa, 200000);
  assert.equal(marAfterCredit.timelineStatus, 'PARTIALLY_PAID');

  // 5. Authorized invoice adjustment (discount Rs 500) & historical invoice isolation on package change
  await adjustOrCancelCustomerInvoice({
    providerId: prov._id,
    invoiceId: String(marInv._id),
    action: 'ADJUST',
    adjustmentPaisa: -50000,
    reason: 'Outage SLA credit',
    actorUserId: provUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });

  // Changing customer price later NEVER modifies historical issued invoices
  await CustomerModel.updateOne({ _id: cust25._id }, { $set: { monthlyPricePaisa: 400000 } });
  prof25 = await getCustomerFullFinancialProfile(prov._id, String(cust25._id));
  const decAfterPriceChange = prof25!.invoices.find((i) => i.billingPeriod === '2026-12')!;
  const marAfterAdj = prof25!.invoices.find((i) => i.billingPeriod === '2027-03')!;
  assert.equal(decAfterPriceChange.amountDuePaisa, 300000);
  assert.equal(marAfterAdj.amountDuePaisa, 250000);
  assert.equal(marAfterAdj.remainingPaisa, 150000);

  // Cancelling an invoice with payments must fail, while cancelling an unpaid invoice succeeds
  await assert.rejects(
    () =>
      adjustOrCancelCustomerInvoice({
        providerId: prov._id,
        invoiceId: String(marInv._id),
        action: 'CANCEL',
        reason: 'Attempt cancel with payment',
        actorUserId: provUser._id,
        actorRole: 'PROVIDER_ADMIN',
      }),
    /Reverse the payment first/
  );

  // 6. Deactivation stops future invoice generation while preserving historical records
  await CustomerModel.updateOne(
    { _id: cust25._id },
    { $set: { status: 'INACTIVE', deactivatedAt: new Date() } }
  );
  await assert.rejects(
    () =>
      generateCustomerBillingInvoices({
        providerId: prov._id,
        customerId: String(cust25._id),
        billingPeriod: '2027-04',
        actorUserId: provUser._id,
        actorRole: 'PROVIDER_ADMIN',
      }),
    /deactivated or suspended/
  );
  const batchSkip = await generateMonthlyInvoices({
    providerId: prov._id,
    billingPeriod: '2027-04',
    actorUserId: provUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });
  assert.equal(batchSkip.createdCount, 1); // Only cust31 gets billed, cust25 is skipped
  prof25 = await getCustomerFullFinancialProfile(prov._id, String(cust25._id));
  assert.equal(prof25!.invoices.length, 3); // Full historical timeline intact
});

