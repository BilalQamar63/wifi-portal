import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { Types } from 'mongoose';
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
  UserModel,
  WorkerModel,
  type ICloudinaryAssetMetadata,
  type IPayment,
} from '../db/models';
import { hashPassword, sha256Hex } from '../security/crypto';
import { computeDueDateForPeriod, listRecentPeriods } from '../../lib/utils/timezone';
import { isCloudinaryConfigured } from '../../lib/storage/cloudinary';
import { uploadBufferToCloudinary } from '../../lib/storage/upload.service';
import { recordReceiptAttachment, toAssetMetadata } from './mediaService';
import { createNotification } from './auditAndNotify';

/**
 * Generates a valid synthetic PNG receipt image buffer (clean teal receipt graphic)
 * so seeded pending verification payments have real inspectable screenshots in private storage.
 */
function createSampleReceiptPngBuffer(): Buffer {
  const width = 240;
  const height = 140;
  const rawRows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    row[0] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const idx = 1 + x * 3;
      const isHeader = y < 34;
      const isLine = (y === 56 || y === 78 || y === 100) && x > 24 && x < 216;
      if (isHeader) {
        row[idx] = 15;
        row[idx + 1] = 118;
        row[idx + 2] = 110;
      } else if (isLine) {
        row[idx] = 148;
        row[idx + 1] = 163;
        row[idx + 2] = 184;
      } else {
        row[idx] = 248;
        row[idx + 1] = 250;
        row[idx + 2] = 252;
      }
    }
    rawRows.push(row);
  }
  const compressed = zlib.deflateSync(Buffer.concat(rawRows));

  function crc32(buf: Buffer): number {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export async function seedSampleBusinessData(superAdminUserId: string): Promise<void> {
  const existingProviders = await ProviderModel.countDocuments();
  if (existingProviders > 0) return;

  const periods = listRecentPeriods(3).reverse(); // e.g. [Oct, Nov, Dec]
  const [prev2Period, prev1Period, currentPeriod] = periods;
  const {
    addMonthsToBillingPeriod,
    buildInvoiceNumber,
    computeCustomerCycleDates,
  } = await import('../../lib/utils/timezone');
  const nextPeriod = addMonthsToBillingPeriod(currentPeriod, 1);

  // Use deterministic sample passwords for demo provider & worker accounts (user-selectable demo accounts shown on login)
  const demoProviderHash = await hashPassword('Provider@123');
  const demoWorkerHash = await hashPassword('Worker@123');

  // --- Provider 1: FiberLink Karachi ---
  const p1User = await UserModel.create({
    name: 'FiberLink Karachi Admin',
    phone: '923001112233',
    passwordHash: demoProviderHash,
    role: 'PROVIDER_ADMIN',
    isActive: true,
  });

  const p1 = await ProviderModel.create({
    name: 'FiberLink Karachi',
    phone: '923001112233',
    supportPhone: '923001112233',
    userId: p1User._id,
    status: 'ACTIVE',
  });
  p1User.providerId = p1._id;
  await p1User.save();

  const p1Areas = await AreaModel.insertMany([
    { providerId: p1._id, name: 'Gulshan-e-Iqbal Block 13', description: 'Main fiber ring', status: 'ACTIVE' },
    { providerId: p1._id, name: 'North Nazimabad Block H', description: 'Residential & cable', status: 'ACTIVE' },
    { providerId: p1._id, name: 'PECHS Block 6', description: 'FTTH + commercial', status: 'ACTIVE' },
  ]);

  const p1Worker1User = await UserModel.create({
    name: 'Ahmed Raza',
    phone: '923211110001',
    passwordHash: demoWorkerHash,
    role: 'WORKER',
    providerId: p1._id,
    isActive: true,
  });
  const p1Worker1 = await WorkerModel.create({
    providerId: p1._id,
    userId: p1Worker1User._id,
    name: 'Ahmed Raza',
    phone: '923211110001',
    assignedAreaIds: [p1Areas[0]._id, p1Areas[2]._id],
    status: 'ACTIVE',
    lastActivityAt: new Date(),
  });
  p1Worker1User.workerId = p1Worker1._id;
  await p1Worker1User.save();

  const p1Worker2User = await UserModel.create({
    name: 'Bilal Siddiqui',
    phone: '923211110002',
    passwordHash: demoWorkerHash,
    role: 'WORKER',
    providerId: p1._id,
    isActive: true,
  });
  const p1Worker2 = await WorkerModel.create({
    providerId: p1._id,
    userId: p1Worker2User._id,
    name: 'Bilal Siddiqui',
    phone: '923211110002',
    assignedAreaIds: [p1Areas[1]._id],
    status: 'ACTIVE',
    lastActivityAt: new Date(),
  });
  p1Worker2User.workerId = p1Worker2._id;
  await p1Worker2User.save();

  const p1CustomersSpec = [
    { name: 'Ali Hassan', phone: '923331000001', addr: 'House 14, Block 13-D', area: p1Areas[0]._id, w: p1Worker1._id, pkg: '20 Mbps Fiber', price: 200000, state: 'PARTIAL', anchorDay: 1, dueDay: 15 },
    { name: 'Sara Khan', phone: '923331000002', addr: 'Flat 4B, Block 13-A', area: p1Areas[0]._id, w: p1Worker1._id, pkg: '30 Mbps Fiber + Cable', price: 280000, state: 'PAID_WITH_CREDIT', anchorDay: 1, dueDay: 15 },
    { name: 'Usman Tariq', phone: '923331000003', addr: 'Plot 22, Block H', area: p1Areas[1]._id, w: p1Worker2._id, pkg: '15 Mbps Home', price: 180000, state: 'OVERDUE', anchorDay: 1, dueDay: 3 },
    { name: 'Zainab Farooq', phone: '923331000004', addr: 'House 89, Block H', area: p1Areas[1]._id, w: p1Worker2._id, pkg: '50 Mbps Pro', price: 380000, state: 'PAID', anchorDay: 1, dueDay: 15 },
    { name: 'Hamza Sheikh', phone: '923331000005', addr: 'Suite 3, PECHS Block 6', area: p1Areas[2]._id, w: p1Worker1._id, pkg: '25 Mbps + HD Cable', price: 250000, state: 'PENDING_SCREENSHOT', anchorDay: 1, dueDay: 20 },
    { name: 'Kamran Qureshi', phone: '923331000006', addr: 'House 51, Block 13-C', area: p1Areas[0]._id, w: p1Worker1._id, pkg: '10 Mbps Cable + Net', price: 150000, state: 'PAID', anchorDay: 1, dueDay: 15 },
    { name: 'Nadia Javed', phone: '923331000007', addr: 'House 7, Block H', area: p1Areas[1]._id, w: p1Worker2._id, pkg: '20 Mbps Fiber', price: 200000, state: 'PENDING', anchorDay: 25, dueDay: 5 },
    { name: 'Faisal Mahmood', phone: '923331000008', addr: 'Plot 19, PECHS Block 6', area: p1Areas[2]._id, w: p1Worker1._id, pkg: '40 Mbps Business', price: 420000, state: 'PARTIAL', anchorDay: 1, dueDay: 20 },
  ];

  const receiptPng = createSampleReceiptPngBuffer();
  const cloudinaryReady = isCloudinaryConfigured();

  const createdP1Payments: IPayment[] = [];

  for (const spec of p1CustomersSpec) {
    const portalHash = sha256Hex(crypto.randomBytes(24).toString('base64url'));
    const customer = await CustomerModel.create({
      providerId: p1._id,
      areaId: spec.area,
      name: spec.name,
      phone: spec.phone,
      address: spec.addr,
      serviceType: spec.pkg.toLowerCase().includes('cable') ? 'BOTH' : 'WIFI',
      packageSpeed: spec.pkg,
      monthlyPricePaisa: spec.price,
      billingStartDate: new Date(Date.UTC(2026, 0, spec.anchorDay)),
      billingCycleAnchorDay: spec.anchorDay,
      dueDay: spec.dueDay,
      assignedWorkerIds: [spec.w],
      portalTokenHash: portalHash,
      status: 'ACTIVE',
    });

    // Previous 2 months paid cleanly
    for (const oldPeriod of [prev2Period, prev1Period]) {
      const cycle = computeCustomerCycleDates({
        billingPeriod: oldPeriod,
        anchorDay: spec.anchorDay,
        dueDay: spec.dueDay,
      });
      const oldInvId = new Types.ObjectId();
      const oldInv = await InvoiceModel.create({
        _id: oldInvId,
        providerId: p1._id,
        customerId: customer._id,
        billingPeriod: oldPeriod,
        invoiceNumber: buildInvoiceNumber(oldPeriod, String(oldInvId)),
        periodStartDate: cycle.periodStartDate,
        periodEndDate: cycle.periodEndDate,
        packageSpeedSnapshot: spec.pkg,
        monthlyPricePaisa: spec.price,
        originalAmountPaisa: spec.price,
        adjustmentPaisa: 0,
        amountDuePaisa: spec.price,
        dueDate: cycle.dueDate,
        status: 'PAID',
      });

      const oldPay = await PaymentModel.create({
        providerId: p1._id,
        customerId: customer._id,
        targetBillingPeriod: oldPeriod,
        amountPaisa: spec.price,
        paymentMethod: spec.w === p1Worker1._id ? 'CASH' : 'EASYPAISA',
        paymentSource: spec.w === p1Worker1._id ? 'WORKER_CASH' : 'CUSTOMER_PORTAL',
        transactionReference: `TX-${oldPeriod}-${spec.phone.slice(-4)}`,
        collectedByWorkerId: spec.w === p1Worker1._id ? spec.w : null,
        verificationStatus: 'VERIFIED',
        verifiedByUserId: p1User._id,
        verifiedAt: new Date(Date.now() - 35 * 86400000),
      });

      await PaymentAllocationModel.create({
        providerId: p1._id,
        customerId: customer._id,
        paymentId: oldPay._id,
        invoiceId: oldInv._id,
        allocatedAmountPaisa: spec.price,
      });
    }

    // Current month invoice
    const curCycle = computeCustomerCycleDates({
      billingPeriod: currentPeriod,
      anchorDay: spec.anchorDay,
      dueDay: spec.dueDay,
    });
    const curStatus =
      spec.state === 'PAID' || spec.state === 'PAID_WITH_CREDIT'
        ? 'PAID'
        : spec.state === 'PARTIAL'
        ? 'PARTIAL'
        : spec.state === 'OVERDUE'
        ? 'OVERDUE'
        : 'PENDING';

    const curInvId = new Types.ObjectId();
    const curInv = await InvoiceModel.create({
      _id: curInvId,
      providerId: p1._id,
      customerId: customer._id,
      billingPeriod: currentPeriod,
      invoiceNumber: buildInvoiceNumber(currentPeriod, String(curInvId)),
      periodStartDate: curCycle.periodStartDate,
      periodEndDate: curCycle.periodEndDate,
      packageSpeedSnapshot: spec.pkg,
      monthlyPricePaisa: spec.price,
      originalAmountPaisa: spec.price,
      adjustmentPaisa: 0,
      amountDuePaisa: spec.price,
      dueDate: curCycle.dueDate,
      status: curStatus,
    });

    if (spec.state === 'PAID' || spec.state === 'PAID_WITH_CREDIT') {
      const extraCredit = spec.state === 'PAID_WITH_CREDIT' ? 100000 : 0; // Rs 1,000 advance credit
      const pay = await PaymentModel.create({
        providerId: p1._id,
        customerId: customer._id,
        targetBillingPeriod: currentPeriod,
        amountPaisa: spec.price + extraCredit,
        paymentMethod: 'CASH',
        paymentSource: 'WORKER_CASH',
        transactionReference: `CASH-${spec.phone.slice(-4)}`,
        collectedByWorkerId: spec.w,
        verificationStatus: 'VERIFIED',
        verifiedByUserId: p1Worker1User._id,
        verifiedAt: new Date(),
        notes: extraCredit > 0 ? 'Includes Rs. 1,000 advance credit' : '',
      });
      createdP1Payments.push(pay);
      await PaymentAllocationModel.create({
        providerId: p1._id,
        customerId: customer._id,
        paymentId: pay._id,
        invoiceId: curInv._id,
        allocatedAmountPaisa: spec.price,
      });

      if (spec.state === 'PAID_WITH_CREDIT') {
        // Also generate next upcoming cycle invoice as UPCOMING for demonstration
        const nextCycle = computeCustomerCycleDates({
          billingPeriod: nextPeriod,
          anchorDay: spec.anchorDay,
          dueDay: spec.dueDay,
        });
        const nextInvId = new Types.ObjectId();
        await InvoiceModel.create({
          _id: nextInvId,
          providerId: p1._id,
          customerId: customer._id,
          billingPeriod: nextPeriod,
          invoiceNumber: buildInvoiceNumber(nextPeriod, String(nextInvId)),
          periodStartDate: nextCycle.periodStartDate,
          periodEndDate: nextCycle.periodEndDate,
          packageSpeedSnapshot: spec.pkg,
          monthlyPricePaisa: spec.price,
          originalAmountPaisa: spec.price,
          adjustmentPaisa: 0,
          amountDuePaisa: spec.price,
          dueDate: nextCycle.dueDate,
          status: 'PENDING',
        });
      }
    } else if (spec.state === 'PARTIAL') {
      const partialAmt = Math.round(spec.price * 0.6);
      const pay = await PaymentModel.create({
        providerId: p1._id,
        customerId: customer._id,
        targetBillingPeriod: currentPeriod,
        amountPaisa: partialAmt,
        paymentMethod: 'CASH',
        paymentSource: 'WORKER_CASH',
        transactionReference: `PART-${spec.phone.slice(-4)}`,
        collectedByWorkerId: spec.w,
        verificationStatus: 'VERIFIED',
        verifiedByUserId: p1Worker1User._id,
        verifiedAt: new Date(),
        notes: 'Partial cash collected at doorstep',
      });
      createdP1Payments.push(pay);
      await PaymentAllocationModel.create({
        providerId: p1._id,
        customerId: customer._id,
        paymentId: pay._id,
        invoiceId: curInv._id,
        allocatedAmountPaisa: partialAmt,
      });
    } else if (spec.state === 'PENDING_SCREENSHOT') {
      const pendingPayId = new Types.ObjectId();
      let pendingReceiptAsset: ICloudinaryAssetMetadata | null = null;
      if (cloudinaryReady) {
        try {
          const uploaded = await uploadBufferToCloudinary({
            buffer: receiptPng,
            category: 'CUSTOMER_RECEIPT',
            providerId: String(p1._id),
            entityId: String(pendingPayId),
          });
          pendingReceiptAsset = toAssetMetadata(uploaded);
        } catch {
          pendingReceiptAsset = null;
        }
      }
      await PaymentModel.create({
        _id: pendingPayId,
        providerId: p1._id,
        customerId: customer._id,
        targetBillingPeriod: currentPeriod,
        amountPaisa: spec.price,
        paymentMethod: 'JAZZCASH',
        paymentSource: 'CUSTOMER_PORTAL',
        transactionReference: 'JC-99482011',
        receiptObjectKey: null,
        receiptAsset: pendingReceiptAsset,
        verificationStatus: 'PENDING_VERIFICATION',
        notes: 'Paid via JazzCash app',
      });
      if (pendingReceiptAsset) {
        await recordReceiptAttachment({
          category: 'CUSTOMER_RECEIPT',
          providerId: p1._id,
          customerId: customer._id,
          paymentId: pendingPayId,
          asset: pendingReceiptAsset,
        });
      }
    }
  }

  // Confirmed and pending cash handovers for Ahmed Raza
  await CashHandoverModel.create([
    {
      providerId: p1._id,
      workerId: p1Worker1._id,
      amountPaisa: 400000,
      submittedAt: new Date(Date.now() - 10 * 86400000),
      confirmedAt: new Date(Date.now() - 9 * 86400000),
      confirmedByUserId: p1User._id,
      status: 'CONFIRMED',
      notes: 'Weekly cash settlement',
    },
    {
      providerId: p1._id,
      workerId: p1Worker1._id,
      amountPaisa: 250000,
      submittedAt: new Date(Date.now() - 3600000),
      status: 'PENDING',
      notes: 'Evening collection handover',
    },
  ]);

  // --- Provider 2: MetroNet Lahore ---
  const p2User = await UserModel.create({
    name: 'MetroNet Lahore Admin',
    phone: '923004445566',
    passwordHash: demoProviderHash,
    role: 'PROVIDER_ADMIN',
    isActive: true,
  });
  const p2 = await ProviderModel.create({
    name: 'MetroNet Lahore',
    phone: '923004445566',
    supportPhone: '923004445566',
    userId: p2User._id,
    status: 'ACTIVE',
  });
  p2User.providerId = p2._id;
  await p2User.save();

  const p2Areas = await AreaModel.insertMany([
    { providerId: p2._id, name: 'DHA Phase 5', description: 'GPON Fiber zone', status: 'ACTIVE' },
    { providerId: p2._id, name: 'Model Town Link Road', description: 'Hybrid cable + net', status: 'ACTIVE' },
  ]);

  const p2WorkerUser = await UserModel.create({
    name: 'Sajid Mehmood',
    phone: '923224440001',
    passwordHash: demoWorkerHash,
    role: 'WORKER',
    providerId: p2._id,
    isActive: true,
  });
  const p2Worker = await WorkerModel.create({
    providerId: p2._id,
    userId: p2WorkerUser._id,
    name: 'Sajid Mehmood',
    phone: '923224440001',
    assignedAreaIds: [p2Areas[0]._id, p2Areas[1]._id],
    status: 'ACTIVE',
    lastActivityAt: new Date(),
  });
  p2WorkerUser.workerId = p2Worker._id;
  await p2WorkerUser.save();

  for (let i = 1; i <= 4; i++) {
    const cust = await CustomerModel.create({
      providerId: p2._id,
      areaId: i <= 2 ? p2Areas[0]._id : p2Areas[1]._id,
      name: `Lahore Subscriber ${i}`,
      phone: `92345200000${i}`,
      address: `Street ${i}, Block K`,
      packageSpeed: i % 2 === 0 ? '30 Mbps GPON' : '20 Mbps Cable',
      monthlyPricePaisa: i % 2 === 0 ? 300000 : 220000,
      billingStartDate: new Date(Date.UTC(2026, 0, 1)),
      dueDay: 15,
      assignedWorkerIds: [p2Worker._id],
      portalTokenHash: sha256Hex(crypto.randomBytes(24).toString('base64url')),
      status: 'ACTIVE',
    });

    const inv = await InvoiceModel.create({
      providerId: p2._id,
      customerId: cust._id,
      billingPeriod: currentPeriod,
      packageSpeedSnapshot: cust.packageSpeed,
      monthlyPricePaisa: cust.monthlyPricePaisa,
      amountDuePaisa: cust.monthlyPricePaisa,
      dueDate: computeDueDateForPeriod(currentPeriod, 15),
      status: i <= 2 ? 'PAID' : 'PENDING',
    });

    if (i <= 2) {
      const pay = await PaymentModel.create({
        providerId: p2._id,
        customerId: cust._id,
        targetBillingPeriod: currentPeriod,
        amountPaisa: cust.monthlyPricePaisa,
        paymentMethod: 'RAAST',
        paymentSource: 'CUSTOMER_PORTAL',
        transactionReference: `RAAST-LHR-${i}`,
        verificationStatus: 'VERIFIED',
        verifiedByUserId: p2User._id,
        verifiedAt: new Date(),
      });
      await PaymentAllocationModel.create({
        providerId: p2._id,
        customerId: cust._id,
        paymentId: pay._id,
        invoiceId: inv._id,
        allocatedAmountPaisa: cust.monthlyPricePaisa,
      });
    }
  }

  // Settlement invoices & pending settlement payment for Super Admin
  const settleInv1 = await ProviderSettlementInvoiceModel.create({
    providerId: p1._id,
    billingPeriod: currentPeriod,
    description: `Monthly platform subscription & operations (${currentPeriod})`,
    amountDuePaisa: 1500000, // Rs. 15,000
    adjustmentPaisa: 0,
    dueDate: computeDueDateForPeriod(currentPeriod, 25),
    status: 'PENDING',
    createdByUserId: superAdminUserId,
  });

  const settlePayId = new Types.ObjectId();
  let settleReceiptAsset: ICloudinaryAssetMetadata | null = null;
  if (cloudinaryReady) {
    try {
      const uploaded = await uploadBufferToCloudinary({
        buffer: receiptPng,
        category: 'PROVIDER_SETTLEMENT',
        providerId: String(p1._id),
        entityId: String(settlePayId),
      });
      settleReceiptAsset = toAssetMetadata(uploaded);
    } catch {
      settleReceiptAsset = null;
    }
  }

  await ProviderSettlementPaymentModel.create({
    _id: settlePayId,
    providerId: p1._id,
    settlementInvoiceId: settleInv1._id,
    amountPaisa: 1500000,
    transactionReference: 'IBFT-FBL-88412',
    paymentMethod: 'BANK_TRANSFER',
    receiptObjectKey: null,
    receiptAsset: settleReceiptAsset,
    submittedByUserId: p1User._id,
    verificationStatus: 'PENDING_VERIFICATION',
    notes: 'Meezan Bank transfer for monthly settlement',
  });
  if (settleReceiptAsset) {
    await recordReceiptAttachment({
      category: 'PROVIDER_SETTLEMENT',
      providerId: p1._id,
      settlementInvoiceId: settleInv1._id,
      settlementPaymentId: settlePayId,
      asset: settleReceiptAsset,
    });
  }

  await ProviderSettlementInvoiceModel.create({
    providerId: p2._id,
    billingPeriod: currentPeriod,
    description: `Monthly platform subscription (${currentPeriod})`,
    amountDuePaisa: 1200000,
    adjustmentPaisa: 0,
    dueDate: computeDueDateForPeriod(currentPeriod, 25),
    status: 'PENDING',
    createdByUserId: superAdminUserId,
  });

  // Notifications
  await createNotification({
    recipientUserId: p1User._id,
    providerId: p1._id,
    type: 'PAYMENT_SUBMISSION_PENDING',
    title: 'New payment screenshot awaiting verification',
    message: 'Hamza Sheikh submitted a JazzCash payment screenshot for verification.',
    relatedEntityType: 'Payment',
    relatedEntityId: 'pending',
  });

  await createNotification({
    recipientUserId: superAdminUserId,
    providerId: p1._id,
    type: 'SETTLEMENT_PAYMENT_SUBMITTED',
    title: 'Provider settlement payment submitted',
    message: 'FiberLink Karachi submitted Rs. 15,000 for verification.',
    relatedEntityType: 'ProviderSettlementInvoice',
    relatedEntityId: String(settleInv1._id),
  });
}
