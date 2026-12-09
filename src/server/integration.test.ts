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
  SuperAdminPaymentSettingsModel,
  UploadTicketModel,
  UserModel,
  WorkerModel,
} from './db/models';
import { hashPassword, sha256Hex, verifyPassword } from './security/crypto';
import { canWorkerAccessCustomer } from './policies/authMiddleware';
import { generateMonthlyInvoices } from './services/billingService';
import {
  addAuthorizedPaymentAttachment,
  rejectCustomerPayment,
  removeCustomerPaymentReceipt,
  replaceCustomerPaymentReceipt,
  reverseVerifiedPayment,
  submitCustomerPortalPayment,
  verifyCustomerPayment,
} from './services/paymentService';
import {
  createSettlementInvoice,
  decideSettlementPayment,
  getProviderSettlementPaymentInstructions,
  generateMonthlyProviderSettlementInvoices,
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
import {
  computeDueDateForPeriod,
  getCurrentBillingPeriod,
  listRecentPeriods,
} from '../lib/utils/timezone';
import type { DeliveryType, VerifiedCloudinaryAsset } from '../lib/storage/storage.types';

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
    createdBySuperAdminId: superAdmin._id,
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
    createdBySuperAdminId: superAdmin._id,
    status: 'ACTIVE',
  });
  pBUser.providerId = pB._id;
  await pBUser.save();

  const otherSuperAdmin = await UserModel.create({
    name: 'Other Super Admin',
    phone: '923000000004',
    passwordHash: pwHash,
    role: 'SUPER_ADMIN',
    isActive: true,
  });
  const otherProviderUser = await UserModel.create({
    name: 'Other Provider Admin',
    phone: '923000000005',
    passwordHash: pwHash,
    role: 'PROVIDER_ADMIN',
    isActive: true,
  });
  const otherProvider = await ProviderModel.create({
    name: 'Other Provider',
    phone: '923000000005',
    supportPhone: '923000000005',
    userId: otherProviderUser._id,
    createdBySuperAdminId: otherSuperAdmin._id,
    status: 'ACTIVE',
  });
  await SuperAdminPaymentSettingsModel.create([
    {
      superAdminUserId: superAdmin._id,
      paymentMethods: [
        {
          method: 'JAZZCASH',
          accountTitle: 'Platform Account',
          accountNumber: '03001234567',
          instructions: 'Use the invoice month as the payment note.',
        },
      ],
    },
    {
      superAdminUserId: otherSuperAdmin._id,
      paymentMethods: [
        {
          method: 'EASYPAISA',
          accountTitle: 'Other Platform Account',
          accountNumber: '03007654321',
          instructions: '',
        },
      ],
    },
  ]);
  const providerPaymentInstructions = await getProviderSettlementPaymentInstructions(pA._id);
  assert.equal(providerPaymentInstructions.length, 1);
  assert.equal(providerPaymentInstructions[0].method, 'JAZZCASH');
  assert.deepEqual(
    await getProviderSettlementPaymentInstructions(otherProvider._id),
    [
      {
        method: 'EASYPAISA',
        accountTitle: 'Other Platform Account',
        accountNumber: '03007654321',
        instructions: '',
      },
    ]
  );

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
  assert.equal(
    await canWorkerAccessCustomer(worker1._id, pA._id, {
      providerId: pA._id,
      areaId: { _id: areaA1._id },
      assignedWorkerIds: [],
    }),
    true
  );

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
  const historicalSettlementPeriod = listRecentPeriods(2)[1];
  const settlementInv = await createSettlementInvoice({
    providerId: String(pA._id),
    billingPeriod: historicalSettlementPeriod,
    description: 'Platform SaaS fee',
    amountDuePaisa: 500000,
    adjustmentPaisa: 0,
    adjustmentReason: '',
    dueDate: computeDueDateForPeriod(historicalSettlementPeriod, 25),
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
  const firstSettlementDecision = await decideSettlementPayment({
    paymentId: String(settlementPay._id),
    decision: 'VERIFIED',
    actorUserId: superAdmin._id,
  });
  assert.equal(firstSettlementDecision.payment.verificationStatus, 'VERIFIED');
  const repeatedSettlementDecision = await decideSettlementPayment({
    paymentId: String(settlementPay._id),
    decision: 'VERIFIED',
    actorUserId: superAdmin._id,
  });
  assert.equal(repeatedSettlementDecision.alreadyProcessed, true);
  assert.equal(repeatedSettlementDecision.payment.verificationStatus, 'VERIFIED');
  const conflictingSettlementDecision = await decideSettlementPayment({
    paymentId: String(settlementPay._id),
    decision: 'REJECTED',
    reason: 'Already approved',
    actorUserId: superAdmin._id,
  });
  assert.equal(conflictingSettlementDecision.alreadyProcessed, true);
  assert.equal(conflictingSettlementDecision.payment.verificationStatus, 'VERIFIED');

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

  await assert.rejects(
    () =>
      recordWorkerCashCollection({
        providerId: pA._id,
        workerId: worker1._id,
        actorUserId: workerUser._id,
        customerId: String(custA1._id),
        amountPaisa: 330001,
      }),
    /exceeds outstanding balance/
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

  const paidPortalPayment = await submitCustomerPortalPayment({
    customerId: custA1._id,
    providerId: pA._id,
    billingPeriod: '2026-12',
    paymentMethod: 'JAZZCASH',
    amountPaisa: 80000,
    transactionReference: 'JC-PAID-DEC',
    notes: '',
    receiptAsset: {
      storageProvider: 'cloudinary',
      publicId: 'test/customer-receipts/paid-december',
      assetId: null,
      version: null,
      resourceType: 'image',
      deliveryType: 'authenticated',
      format: 'png',
      mimeType: 'image/png',
      bytes: 1024,
      width: null,
      height: null,
      uploadedAt: new Date(),
    },
  });
  await verifyCustomerPayment({
    paymentId: String(paidPortalPayment._id),
    providerId: pA._id,
    actorUserId: pAUser._id,
    actorRole: 'PROVIDER_ADMIN',
  });
  await assert.rejects(
    () =>
      recordWorkerCashCollection({
        providerId: pA._id,
        workerId: worker1._id,
        actorUserId: workerUser._id,
        customerId: String(custA1._id),
        amountPaisa: 1000,
      }),
    /no outstanding balance/
  );
  await reverseVerifiedPayment({
    paymentId: String(paidPortalPayment._id),
    providerId: pA._id,
    actorUserId: pAUser._id,
    actorRole: 'PROVIDER_ADMIN',
    reason: 'Restore balance after duplicate-payment regression check',
  });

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

  // Configure recurring provider fees and verify current-month invoices are generated once.
  await ProviderModel.updateOne(
    { _id: pA._id },
    { $set: { monthlySoftwareFeePaisa: 625000 } }
  );
  await ProviderModel.updateOne(
    { _id: pB._id },
    { $set: { monthlySoftwareFeePaisa: 730000 } }
  );
  const currentPeriod = getCurrentBillingPeriod();
  const generatedInvoices = await generateMonthlyProviderSettlementInvoices({
    billingPeriod: currentPeriod,
  });
  assert.equal(generatedInvoices.createdCount, 2);
  assert.equal(
    (
      await generateMonthlyProviderSettlementInvoices({
        billingPeriod: currentPeriod,
      })
    ).createdCount,
    0
  );
  const generatedInvoiceA = await ProviderSettlementInvoiceModel.findOne({
    providerId: pA._id,
    billingPeriod: currentPeriod,
    isRecurring: true,
  }).lean();
  assert.equal(generatedInvoiceA?.amountDuePaisa, 625000);
  assert.equal(
    generatedInvoiceA?.dueDate.getTime(),
    computeDueDateForPeriod(currentPeriod, 25).getTime()
  );

  // Verify Super Admin aggregations strictly isolate provider earnings, customer dues, and operating areas
  const saDash = await getSuperAdminDashboardData(superAdmin._id) as {
    kpis: Record<string, unknown>;
    providerSummaries: Array<Record<string, unknown>>;
    recentNotifications: Array<Record<string, unknown>>;
  };
  assert.equal(saDash.kpis.totalProviders, 2);
  assert.equal(saDash.kpis.activeProviders, 2);
  assert.equal(saDash.kpis.totalCustomers, 3);
  assert.equal(saDash.kpis.totalWorkers, 1);
  assert.equal(saDash.kpis.settlementBilledMonthPaisa, 1355000);
  assert.equal('totalAreas' in saDash.kpis, false);
  assert.equal('totalMonthlyCollectionPaisa' in saDash.kpis, false);
  assert.equal('totalCustomerPaymentsCount' in saDash.kpis, false);
  assert.equal('totalPendingCustomerBillsCount' in saDash.kpis, false);

  const saProviderA = saDash.providerSummaries.find((p) => p.id === String(pA._id));
  assert.ok(saProviderA);
  assert.equal(saProviderA.monthlySoftwareFeePaisa, 625000);
  assert.equal(saProviderA.settlementBilledPaisa, 625000);
  assert.equal(saProviderA.settlementPaidPaisa, 0);
  assert.equal(saProviderA.settlementOutstandingPaisa, 625000);
  assert.equal('totalAreas' in saProviderA, false);
  assert.equal('currentMonthCollectionPaisa' in saProviderA, false);
  assert.equal('currentMonthExpectedPaisa' in saProviderA, false);
  assert.equal('currentMonthPendingPaisa' in saProviderA, false);
  assert.equal('paidCustomers' in saProviderA, false);
  assert.equal('pendingCustomers' in saProviderA, false);
  const otherAdminDashboard = await getSuperAdminDashboardData(otherSuperAdmin._id);
  assert.equal(otherAdminDashboard.kpis.totalProviders, 1);
  assert.equal(otherAdminDashboard.kpis.totalCustomers, 0);
  assert.equal(
    await getProviderSingleSummaryForSuperAdmin(String(pA._id), otherSuperAdmin._id),
    null
  );

  for (const note of saDash.recentNotifications) {
    assert.notEqual(note.type, 'PROVIDER_PAYMENT_ACTIVITY');
  }

  const saSingleA = await getProviderSingleSummaryForSuperAdmin(
    String(pA._id),
    superAdmin._id
  ) as {
    provider: Record<string, unknown>;
    aggregates: Record<string, unknown>;
    settlementInvoices: Array<{ billingPeriod: string }>;
  } | null;
  assert.ok(saSingleA);
  assert.equal(saSingleA.aggregates.totalCustomers, 2);
  assert.equal(saSingleA.aggregates.totalWorkers, 1);
  assert.equal(saSingleA.provider.monthlySoftwareFeePaisa, 625000);
  assert.equal(saSingleA.aggregates.settlementBilledPaisa, 625000);
  assert.equal(saSingleA.aggregates.settlementPaidPaisa, 0);
  assert.equal(saSingleA.aggregates.settlementOutstandingPaisa, 625000);
  assert.equal(saSingleA.settlementInvoices.length, 1);
  assert.equal(saSingleA.settlementInvoices[0].billingPeriod, currentPeriod);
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
