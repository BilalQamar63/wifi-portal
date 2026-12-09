import mongoose, { Schema, type Document, type Model, Types } from 'mongoose';

export type UserRole = 'SUPER_ADMIN' | 'PROVIDER_ADMIN' | 'WORKER';
export type AccountStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
export type PaymentMethod =
  | 'CASH'
  | 'JAZZCASH'
  | 'EASYPAISA'
  | 'BANK_TRANSFER'
  | 'RAAST'
  | 'OTHER';
export type SettlementPaymentMethod = 'JAZZCASH' | 'EASYPAISA' | 'BANK_TRANSFER' | 'RAAST';
export type PaymentSource = 'CUSTOMER_PORTAL' | 'WORKER_CASH' | 'PROVIDER_MANUAL' | 'REVERSAL';
export type VerificationStatus =
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'REJECTED'
  | 'REVERSED';

export interface ICloudinaryAssetMetadata {
  storageProvider: 'cloudinary';
  publicId: string;
  assetId: string | null;
  version: number | null;
  resourceType: 'image';
  deliveryType: 'authenticated' | 'upload';
  format: string;
  mimeType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  uploadedAt: Date;
}

const CloudinaryAssetMetadataSchema = new Schema<ICloudinaryAssetMetadata>(
  {
    storageProvider: { type: String, enum: ['cloudinary'], required: true, default: 'cloudinary' },
    publicId: { type: String, required: true },
    assetId: { type: String, default: null },
    version: { type: Number, default: null },
    resourceType: { type: String, enum: ['image'], required: true, default: 'image' },
    deliveryType: { type: String, enum: ['authenticated', 'upload'], required: true },
    format: { type: String, required: true },
    mimeType: { type: String, required: true },
    bytes: { type: Number, required: true },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    uploadedAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false }
);

export interface IUser extends Document {
  _id: Types.ObjectId;
  name: string;
  phone: string;
  passwordHash: string;
  role: UserRole;
  providerId: Types.ObjectId | null;
  workerId: Types.ObjectId | null;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, unique: true, index: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['SUPER_ADMIN', 'PROVIDER_ADMIN', 'WORKER'],
      required: true,
      index: true,
    },
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', default: null, index: true },
    workerId: { type: Schema.Types.ObjectId, ref: 'Worker', default: null },
    isActive: { type: Boolean, default: true, index: true },
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export interface ISession extends Document {
  _id: Types.ObjectId;
  tokenHash: string;
  userId: Types.ObjectId;
  role: UserRole;
  providerId: Types.ObjectId | null;
  workerId: Types.ObjectId | null;
  expiresAt: Date;
  ipAddress: string;
  userAgent: string;
  createdAt: Date;
}

const SessionSchema = new Schema<ISession>(
  {
    tokenHash: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    role: { type: String, enum: ['SUPER_ADMIN', 'PROVIDER_ADMIN', 'WORKER'], required: true },
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', default: null },
    workerId: { type: Schema.Types.ObjectId, ref: 'Worker', default: null },
    expiresAt: { type: Date, required: true },
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '' },
  },
  { timestamps: true }
);
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface IProvider extends Document {
  _id: Types.ObjectId;
  name: string;
  phone: string;
  supportPhone: string;
  userId: Types.ObjectId;
  createdBySuperAdminId: Types.ObjectId | null;
  monthlySoftwareFeePaisa: number | null;
  logo: string | null;
  logoAsset: ICloudinaryAssetMetadata | null;
  status: AccountStatus;
  createdAt: Date;
  updatedAt: Date;
}

const ProviderSchema = new Schema<IProvider>(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, unique: true },
    supportPhone: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    createdBySuperAdminId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    monthlySoftwareFeePaisa: { type: Number, min: 0, default: null },
    logo: { type: String, default: null },
    logoAsset: { type: CloudinaryAssetMetadataSchema, default: null },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'], default: 'ACTIVE', index: true },
  },
  { timestamps: true }
);

export interface IArea extends Document {
  _id: Types.ObjectId;
  providerId: Types.ObjectId;
  name: string;
  description: string;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: Date;
  updatedAt: Date;
}

const AreaSchema = new Schema<IArea>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
  },
  { timestamps: true }
);
AreaSchema.index({ providerId: 1, name: 1 }, { unique: true });

export interface IWorker extends Document {
  _id: Types.ObjectId;
  providerId: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  phone: string;
  assignedAreaIds: Types.ObjectId[];
  status: 'ACTIVE' | 'INACTIVE';
  lastActivityAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const WorkerSchema = new Schema<IWorker>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true },
    assignedAreaIds: [{ type: Schema.Types.ObjectId, ref: 'Area' }],
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
    lastActivityAt: { type: Date, default: null },
  },
  { timestamps: true }
);
WorkerSchema.index({ providerId: 1, phone: 1 }, { unique: true });

export interface ICustomer extends Document {
  _id: Types.ObjectId;
  providerId: Types.ObjectId;
  areaId: Types.ObjectId;
  name: string;
  phone: string;
  address: string;
  packageSpeed: string;
  monthlyPricePaisa: number;
  billingStartDate: Date;
  dueDay: number;
  assignedWorkerIds: Types.ObjectId[];
  portalTokenHash: string | null;
  portalTokenExpiresAt: Date | null;
  portalTokenRevokedAt: Date | null;
  status: AccountStatus;
  createdAt: Date;
  updatedAt: Date;
}

const CustomerSchema = new Schema<ICustomer>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    areaId: { type: Schema.Types.ObjectId, ref: 'Area', required: true, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true },
    address: { type: String, required: true, trim: true },
    packageSpeed: { type: String, required: true, trim: true },
    monthlyPricePaisa: { type: Number, required: true, min: 1 },
    billingStartDate: { type: Date, required: true },
    dueDay: { type: Number, required: true, min: 1, max: 28 },
    assignedWorkerIds: [{ type: Schema.Types.ObjectId, ref: 'Worker' }],
    portalTokenHash: { type: String, default: null },
    portalTokenExpiresAt: { type: Date, default: null },
    portalTokenRevokedAt: { type: Date, default: null },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'], default: 'ACTIVE', index: true },
  },
  { timestamps: true }
);
CustomerSchema.index({ providerId: 1, phone: 1 }, { unique: true });
CustomerSchema.index(
  { portalTokenHash: 1 },
  { unique: true, partialFilterExpression: { portalTokenHash: { $type: 'string' } } }
);

export interface IInvoice extends Document {
  _id: Types.ObjectId;
  providerId: Types.ObjectId;
  customerId: Types.ObjectId;
  billingPeriod: string;
  packageSpeedSnapshot: string;
  monthlyPricePaisa: number;
  amountDuePaisa: number;
  dueDate: Date;
  status: 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE';
  createdAt: Date;
  updatedAt: Date;
}

const InvoiceSchema = new Schema<IInvoice>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
    billingPeriod: { type: String, required: true },
    packageSpeedSnapshot: { type: String, required: true },
    monthlyPricePaisa: { type: Number, required: true, min: 0 },
    amountDuePaisa: { type: Number, required: true, min: 0 },
    dueDate: { type: Date, required: true },
    status: {
      type: String,
      enum: ['PENDING', 'PARTIAL', 'PAID', 'OVERDUE'],
      default: 'PENDING',
      index: true,
    },
  },
  { timestamps: true }
);
InvoiceSchema.index({ providerId: 1, customerId: 1, billingPeriod: 1 }, { unique: true });
InvoiceSchema.index({ providerId: 1, billingPeriod: 1, status: 1 });

export interface IPayment extends Document {
  _id: Types.ObjectId;
  providerId: Types.ObjectId;
  customerId: Types.ObjectId;
  targetBillingPeriod: string | null;
  amountPaisa: number;
  paymentMethod: PaymentMethod;
  paymentSource: PaymentSource;
  transactionReference: string;
  receiptObjectKey: string | null;
  receiptAsset: ICloudinaryAssetMetadata | null;
  attachments: ICloudinaryAssetMetadata[];
  submittedByUserId: Types.ObjectId | null;
  collectedByWorkerId: Types.ObjectId | null;
  verificationStatus: VerificationStatus;
  verifiedByUserId: Types.ObjectId | null;
  verifiedAt: Date | null;
  rejectionReason: string | null;
  reversedPaymentId: Types.ObjectId | null;
  idempotencyKey: string | null;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentSchema = new Schema<IPayment>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
    targetBillingPeriod: { type: String, default: null },
    amountPaisa: { type: Number, required: true },
    paymentMethod: {
      type: String,
      enum: ['CASH', 'JAZZCASH', 'EASYPAISA', 'BANK_TRANSFER', 'RAAST', 'OTHER'],
      required: true,
    },
    paymentSource: {
      type: String,
      enum: ['CUSTOMER_PORTAL', 'WORKER_CASH', 'PROVIDER_MANUAL', 'REVERSAL'],
      required: true,
    },
    transactionReference: { type: String, default: '' },
    receiptObjectKey: { type: String, default: null },
    receiptAsset: { type: CloudinaryAssetMetadataSchema, default: null },
    attachments: { type: [CloudinaryAssetMetadataSchema], default: [] },
    submittedByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    collectedByWorkerId: { type: Schema.Types.ObjectId, ref: 'Worker', default: null, index: true },
    verificationStatus: {
      type: String,
      enum: ['PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'REVERSED'],
      required: true,
      index: true,
    },
    verifiedByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: null },
    reversedPaymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null },
    idempotencyKey: { type: String, default: null },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);
PaymentSchema.index({ providerId: 1, customerId: 1, createdAt: -1 });
PaymentSchema.index({ providerId: 1, verificationStatus: 1, createdAt: -1 });
PaymentSchema.index(
  { providerId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export interface IPaymentAllocation extends Document {
  _id: Types.ObjectId;
  providerId: Types.ObjectId;
  customerId: Types.ObjectId;
  paymentId: Types.ObjectId;
  invoiceId: Types.ObjectId;
  allocatedAmountPaisa: number;
  createdAt: Date;
}

const PaymentAllocationSchema = new Schema<IPaymentAllocation>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', required: true, index: true },
    allocatedAmountPaisa: { type: Number, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
PaymentAllocationSchema.index({ paymentId: 1, invoiceId: 1 });

export interface ICashHandover extends Document {
  _id: Types.ObjectId;
  providerId: Types.ObjectId;
  workerId: Types.ObjectId;
  amountPaisa: number;
  relatedPaymentIds: Types.ObjectId[];
  submittedAt: Date;
  confirmedAt: Date | null;
  confirmedByUserId: Types.ObjectId | null;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  notes: string;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const CashHandoverSchema = new Schema<ICashHandover>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    workerId: { type: Schema.Types.ObjectId, ref: 'Worker', required: true, index: true },
    amountPaisa: { type: Number, required: true, min: 1 },
    relatedPaymentIds: [{ type: Schema.Types.ObjectId, ref: 'Payment' }],
    submittedAt: { type: Date, default: () => new Date() },
    confirmedAt: { type: Date, default: null },
    confirmedByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: ['PENDING', 'CONFIRMED', 'REJECTED'], default: 'PENDING', index: true },
    notes: { type: String, default: '' },
    rejectionReason: { type: String, default: null },
  },
  { timestamps: true }
);
CashHandoverSchema.index({ providerId: 1, workerId: 1, status: 1 });

export interface IProviderSettlementInvoice extends Document {
  _id: Types.ObjectId;
  providerId: Types.ObjectId;
  billingPeriod: string;
  description: string;
  amountDuePaisa: number;
  adjustmentPaisa: number;
  adjustmentReason: string;
  dueDate: Date;
  status: 'PENDING' | 'PARTIAL' | 'PAID';
  createdByUserId: Types.ObjectId | null;
  isRecurring: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ProviderSettlementInvoiceSchema = new Schema<IProviderSettlementInvoice>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    billingPeriod: { type: String, required: true },
    description: { type: String, required: true },
    amountDuePaisa: { type: Number, required: true, min: 0 },
    adjustmentPaisa: { type: Number, default: 0 },
    adjustmentReason: { type: String, default: '' },
    dueDate: { type: Date, required: true },
    status: { type: String, enum: ['PENDING', 'PARTIAL', 'PAID'], default: 'PENDING', index: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    isRecurring: { type: Boolean, default: false },
  },
  { timestamps: true }
);
ProviderSettlementInvoiceSchema.index(
  { providerId: 1, billingPeriod: 1 },
  { unique: true, partialFilterExpression: { isRecurring: true } }
);

export interface IProviderSettlementPayment extends Document {
  _id: Types.ObjectId;
  providerId: Types.ObjectId;
  settlementInvoiceId: Types.ObjectId;
  amountPaisa: number;
  transactionReference: string;
  paymentMethod: PaymentMethod;
  receiptObjectKey: string | null;
  receiptAsset: ICloudinaryAssetMetadata | null;
  submittedByUserId: Types.ObjectId;
  verificationStatus: 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED';
  verifiedByUserId: Types.ObjectId | null;
  verifiedAt: Date | null;
  rejectionReason: string | null;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const ProviderSettlementPaymentSchema = new Schema<IProviderSettlementPayment>(
  {
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    settlementInvoiceId: {
      type: Schema.Types.ObjectId,
      ref: 'ProviderSettlementInvoice',
      required: true,
      index: true,
    },
    amountPaisa: { type: Number, required: true, min: 1 },
    transactionReference: { type: String, required: true },
    paymentMethod: {
      type: String,
      enum: ['CASH', 'JAZZCASH', 'EASYPAISA', 'BANK_TRANSFER', 'RAAST', 'OTHER'],
      required: true,
    },
    receiptObjectKey: { type: String, default: null },
    receiptAsset: { type: CloudinaryAssetMetadataSchema, default: null },
    submittedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    verificationStatus: {
      type: String,
      enum: ['PENDING_VERIFICATION', 'VERIFIED', 'REJECTED'],
      default: 'PENDING_VERIFICATION',
      index: true,
    },
    verifiedByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: null },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

export interface ISettlementPaymentInstruction {
  method: SettlementPaymentMethod;
  accountTitle: string;
  accountNumber: string;
  instructions: string;
}

const SettlementPaymentInstructionSchema = new Schema<ISettlementPaymentInstruction>(
  {
    method: {
      type: String,
      enum: ['JAZZCASH', 'EASYPAISA', 'BANK_TRANSFER', 'RAAST'],
      required: true,
    },
    accountTitle: { type: String, required: true, trim: true },
    accountNumber: { type: String, required: true, trim: true },
    instructions: { type: String, default: '', trim: true },
  },
  { _id: false }
);

export interface ISuperAdminPaymentSettings extends Document {
  superAdminUserId: Types.ObjectId;
  paymentMethods: ISettlementPaymentInstruction[];
  createdAt: Date;
  updatedAt: Date;
}

const SuperAdminPaymentSettingsSchema = new Schema<ISuperAdminPaymentSettings>(
  {
    superAdminUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    paymentMethods: { type: [SettlementPaymentInstructionSchema], default: [] },
  },
  { timestamps: true }
);

export interface INotification extends Document {
  _id: Types.ObjectId;
  recipientUserId: Types.ObjectId | null;
  customerId: Types.ObjectId | null;
  providerId: Types.ObjectId | null;
  type: string;
  title: string;
  message: string;
  relatedEntityType: string;
  relatedEntityId: string;
  isRead: boolean;
  createdAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    recipientUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', default: null, index: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    relatedEntityType: { type: String, default: '' },
    relatedEntityId: { type: String, default: '' },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
NotificationSchema.index({ recipientUserId: 1, isRead: 1, createdAt: -1 });

export interface IAuditLog extends Document {
  _id: Types.ObjectId;
  actorUserId: Types.ObjectId | null;
  actorRole: string;
  providerId: Types.ObjectId | null;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  ipAddress: string;
  userAgent: string;
  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, required: true },
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', default: null, index: true },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String, default: '' },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
AuditLogSchema.index({ providerId: 1, createdAt: -1 });

export interface IReceiptAttachment extends Document {
  _id: Types.ObjectId;
  category: 'CUSTOMER_RECEIPT' | 'PROVIDER_SETTLEMENT' | 'PROVIDER_LOGO' | 'PAYMENT_ATTACHMENT';
  providerId: Types.ObjectId;
  customerId: Types.ObjectId | null;
  paymentId: Types.ObjectId | null;
  settlementInvoiceId: Types.ObjectId | null;
  settlementPaymentId: Types.ObjectId | null;
  storageProvider: 'cloudinary';
  publicId: string;
  assetId: string | null;
  version: number | null;
  resourceType: 'image';
  deliveryType: 'authenticated' | 'upload';
  format: string;
  mimeType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  uploadedAt: Date;
  deletedAt: Date | null;
}

const ReceiptAttachmentSchema = new Schema<IReceiptAttachment>(
  {
    category: {
      type: String,
      enum: ['CUSTOMER_RECEIPT', 'PROVIDER_SETTLEMENT', 'PROVIDER_LOGO', 'PAYMENT_ATTACHMENT'],
      required: true,
      index: true,
    },
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null, index: true },
    settlementInvoiceId: {
      type: Schema.Types.ObjectId,
      ref: 'ProviderSettlementInvoice',
      default: null,
    },
    settlementPaymentId: {
      type: Schema.Types.ObjectId,
      ref: 'ProviderSettlementPayment',
      default: null,
      index: true,
    },
    storageProvider: { type: String, enum: ['cloudinary'], required: true, default: 'cloudinary' },
    publicId: { type: String, required: true, unique: true },
    assetId: { type: String, default: null },
    version: { type: Number, default: null },
    resourceType: { type: String, enum: ['image'], required: true, default: 'image' },
    deliveryType: { type: String, enum: ['authenticated', 'upload'], required: true },
    format: { type: String, required: true },
    mimeType: { type: String, required: true },
    bytes: { type: Number, required: true },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    uploadedAt: { type: Date, required: true, default: () => new Date() },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export interface IUploadTicket extends Document {
  _id: Types.ObjectId;
  ticketId: string;
  category: 'CUSTOMER_RECEIPT' | 'PROVIDER_SETTLEMENT' | 'PROVIDER_LOGO' | 'PAYMENT_ATTACHMENT';
  providerId: Types.ObjectId;
  customerId: Types.ObjectId | null;
  settlementInvoiceId: Types.ObjectId | null;
  actorUserId: Types.ObjectId | null;
  reservedEntityId: string;
  folder: string;
  publicId: string;
  deliveryType: 'authenticated' | 'upload';
  consumedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

const UploadTicketSchema = new Schema<IUploadTicket>(
  {
    ticketId: { type: String, required: true, unique: true, index: true },
    category: {
      type: String,
      enum: ['CUSTOMER_RECEIPT', 'PROVIDER_SETTLEMENT', 'PROVIDER_LOGO', 'PAYMENT_ATTACHMENT'],
      required: true,
    },
    providerId: { type: Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', default: null },
    settlementInvoiceId: {
      type: Schema.Types.ObjectId,
      ref: 'ProviderSettlementInvoice',
      default: null,
    },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reservedEntityId: { type: String, required: true },
    folder: { type: String, required: true },
    publicId: { type: String, required: true },
    deliveryType: { type: String, enum: ['authenticated', 'upload'], required: true },
    consumedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
UploadTicketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

function getModel<T extends Document>(name: string, schema: Schema<T>): Model<T> {
  return (mongoose.models[name] as Model<T>) || mongoose.model<T>(name, schema);
}

export const UserModel = getModel<IUser>('User', UserSchema);
export const SessionModel = getModel<ISession>('Session', SessionSchema);
export const ProviderModel = getModel<IProvider>('Provider', ProviderSchema);
export const AreaModel = getModel<IArea>('Area', AreaSchema);
export const WorkerModel = getModel<IWorker>('Worker', WorkerSchema);
export const CustomerModel = getModel<ICustomer>('Customer', CustomerSchema);
export const InvoiceModel = getModel<IInvoice>('Invoice', InvoiceSchema);
export const PaymentModel = getModel<IPayment>('Payment', PaymentSchema);
export const PaymentAllocationModel = getModel<IPaymentAllocation>(
  'PaymentAllocation',
  PaymentAllocationSchema
);
export const CashHandoverModel = getModel<ICashHandover>('CashHandover', CashHandoverSchema);
export const ProviderSettlementInvoiceModel = getModel<IProviderSettlementInvoice>(
  'ProviderSettlementInvoice',
  ProviderSettlementInvoiceSchema
);
export const ProviderSettlementPaymentModel = getModel<IProviderSettlementPayment>(
  'ProviderSettlementPayment',
  ProviderSettlementPaymentSchema
);
export const SuperAdminPaymentSettingsModel = getModel<ISuperAdminPaymentSettings>(
  'SuperAdminPaymentSettings',
  SuperAdminPaymentSettingsSchema
);
export const NotificationModel = getModel<INotification>('Notification', NotificationSchema);
export const AuditLogModel = getModel<IAuditLog>('AuditLog', AuditLogSchema);
export const ReceiptAttachmentModel = getModel<IReceiptAttachment>(
  'ReceiptAttachment',
  ReceiptAttachmentSchema
);
export const UploadTicketModel = getModel<IUploadTicket>('UploadTicket', UploadTicketSchema);
