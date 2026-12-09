import { z } from 'zod';
import { isValidNormalizedPhone, normalizePhone } from '../utils/phone';

export const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Phone number is required')
  .max(20, 'Phone number is too long')
  .transform((val) => normalizePhone(val))
  .refine((val) => isValidNormalizedPhone(val), {
    message: 'Enter a valid Pakistani phone number (e.g., 0300-1234567)',
  });

export const loginPhoneSchema = z
  .string()
  .trim()
  .min(7, 'Phone number is required')
  .max(20, 'Phone number is too long')
  .transform((val) => normalizePhone(val))
  .refine((val) => isValidNormalizedPhone(val) || /^\d{10,15}$/.test(val), {
    message: 'Enter a valid phone number',
  });

export const loginSchema = z.object({
  phone: loginPhoneSchema,
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

export const initialSetupSchema = z.object({
  name: z.string().trim().min(2, 'Full name is required').max(100),
  phone: phoneSchema,
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  seedDemoData: z.boolean().optional().default(true),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

export const createProviderSchema = z.object({
  name: z.string().trim().min(2, 'Provider name is required').max(120),
  phone: phoneSchema,
  supportPhone: phoneSchema.optional(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  operatingAreas: z.array(z.string().trim().min(1).max(80)).optional().default([]),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).default('ACTIVE'),
});

export const updateProviderStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  supportPhone: phoneSchema.optional(),
});

export const areaSchema = z.object({
  name: z.string().trim().min(2, 'Area name is required').max(80),
  description: z.string().trim().max(300).optional().default(''),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

export const createWorkerSchema = z.object({
  name: z.string().trim().min(2, 'Worker name is required').max(100),
  phone: phoneSchema,
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  assignedAreaIds: z.array(z.string().min(1)).default([]),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

export const updateWorkerSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: phoneSchema.optional(),
  assignedAreaIds: z.array(z.string().min(1)).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  newPassword: z.string().min(6).max(128).optional(),
});

export const createCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required').max(120),
  phone: phoneSchema,
  alternatePhone: z.string().trim().max(25).optional().default(''),
  address: z.string().trim().min(3, 'Address is required').max(300),
  areaId: z.string().min(1, 'Area is required'),
  serviceType: z.enum(['WIFI', 'CABLE', 'BOTH']).optional().default('WIFI'),
  packageSpeed: z.string().trim().min(2, 'Package speed is required').max(80),
  monthlyPricePkr: z.coerce
    .number()
    .positive('Monthly price must be positive')
    .max(500000, 'Monthly price exceeds limit'),
  billingStartDate: z.string().min(1, 'Billing start date is required'),
  billingCycleAnchorDay: z.coerce.number().int().min(1).max(31).optional().nullable(),
  dueDay: z.coerce.number().int().min(1).max(31),
  graceDays: z.coerce.number().int().min(0).max(60).optional().nullable(),
  assignedWorkerIds: z.array(z.string().min(1)).optional().default([]),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).default('ACTIVE'),
});

export const updateCustomerSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: phoneSchema.optional(),
  alternatePhone: z.string().trim().max(25).optional(),
  address: z.string().trim().min(3).max(300).optional(),
  areaId: z.string().min(1).optional(),
  serviceType: z.enum(['WIFI', 'CABLE', 'BOTH']).optional(),
  packageSpeed: z.string().trim().min(2).max(80).optional(),
  monthlyPricePkr: z.coerce.number().positive().max(500000).optional(),
  billingCycleAnchorDay: z.coerce.number().int().min(1).max(31).optional().nullable(),
  dueDay: z.coerce.number().int().min(1).max(31).optional(),
  graceDays: z.coerce.number().int().min(0).max(60).optional().nullable(),
  assignedWorkerIds: z.array(z.string().min(1)).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
});

export const paymentMethodsEnum = z.enum([
  'CASH',
  'JAZZCASH',
  'EASYPAISA',
  'BANK_TRANSFER',
  'RAAST',
  'OTHER',
]);

export const uploadAuthRequestSchema = z.object({
  mimeType: z.enum(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']),
  bytes: z.coerce
    .number()
    .int()
    .positive('Image file cannot be empty')
    .max(5 * 1024 * 1024, 'Image file cannot exceed 5 MB'),
  filename: z.string().trim().max(200).optional(),
  settlementInvoiceId: z.string().trim().optional(),
  paymentId: z.string().trim().optional(),
});

export const completeUploadSchema = z.object({
  uploadTicketId: z.string().trim().min(10, 'Upload authorization ticket is required'),
  publicId: z.string().trim().min(10, 'Uploaded asset identifier is required'),
});

export const customerPaymentSubmissionSchema = z.object({
  billingPeriod: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Select a valid billing month'),
  paymentMethod: paymentMethodsEnum,
  amountPkr: z.coerce
    .number()
    .positive('Amount must be greater than zero')
    .max(1000000, 'Amount exceeds limit'),
  transactionReference: z
    .string()
    .trim()
    .min(3, 'Transaction reference is required')
    .max(120),
  notes: z.string().trim().max(300).optional().default(''),
  uploadTicketId: z.string().trim().min(10, 'Upload authorization ticket is required'),
  publicId: z.string().trim().min(10, 'Payment screenshot upload is required'),
});

export const workerCashCollectionSchema = z.object({
  customerId: z.string().min(1, 'Customer is required'),
  amountPkr: z.coerce
    .number()
    .positive('Amount must be greater than zero')
    .max(500000, 'Amount exceeds limit'),
  billingPeriod: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional()
    .or(z.literal('')),
  collectionDate: z.string().optional(),
  notes: z.string().trim().max(300).optional().default(''),
  idempotencyKey: z.string().trim().max(100).optional(),
});

export const verifyPaymentSchema = z.object({
  notes: z.string().trim().max(300).optional().default(''),
});

export const rejectPaymentSchema = z.object({
  reason: z.string().trim().min(3, 'Rejection reason is required').max(300),
});

export const reversePaymentSchema = z.object({
  reason: z.string().trim().min(5, 'Reversal reason is required').max(300),
});

export const cashHandoverSubmitSchema = z.object({
  amountPkr: z.coerce.number().positive('Handover amount must be greater than zero').max(5000000),
  notes: z.string().trim().max(300).optional().default(''),
});

export const cashHandoverDecisionSchema = z.object({
  reason: z.string().trim().max(300).optional().default(''),
});

export const createSettlementInvoiceSchema = z.object({
  providerId: z.string().min(1, 'Provider is required'),
  billingPeriod: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Billing period must be YYYY-MM'),
  description: z.string().trim().min(3, 'Description is required').max(300),
  amountDuePkr: z.coerce.number().positive('Amount due must be positive').max(50000000),
  adjustmentPkr: z.coerce.number().min(-10000000).max(10000000).optional().default(0),
  adjustmentReason: z.string().trim().max(300).optional().default(''),
  dueDate: z.string().min(1, 'Due date is required'),
});

export const adjustSettlementInvoiceSchema = z.object({
  adjustmentPkr: z.coerce.number().min(-10000000).max(10000000),
  adjustmentReason: z.string().trim().min(3, 'Adjustment reason is required').max(300),
});

export const submitSettlementPaymentSchema = z.object({
  settlementInvoiceId: z.string().min(1, 'Settlement invoice is required'),
  amountPkr: z.coerce.number().positive('Amount must be positive').max(50000000),
  paymentMethod: paymentMethodsEnum,
  transactionReference: z.string().trim().min(3, 'Transaction reference is required').max(120),
  notes: z.string().trim().max(300).optional().default(''),
  uploadTicketId: z.string().trim().optional(),
  publicId: z.string().trim().optional(),
});

export const recordCustomerPaymentSchema = z.object({
  amountPkr: z.coerce
    .number()
    .positive('Amount must be greater than zero')
    .max(5000000, 'Amount exceeds limit'),
  paymentMethod: paymentMethodsEnum,
  collectedByWorkerId: z.string().trim().optional().nullable(),
  targetBillingPeriod: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional()
    .nullable()
    .or(z.literal('')),
  selectedInvoiceIds: z.array(z.string().min(1)).optional().default([]),
  transactionReference: z.string().trim().max(120).optional().default(''),
  paymentDate: z.string().optional(),
  notes: z.string().trim().max(300).optional().default(''),
  idempotencyKey: z.string().trim().max(100).optional(),
});

export const allocateCreditSchema = z.object({
  selectedInvoiceIds: z.array(z.string().min(1)).optional().default([]),
  amountPkr: z.coerce.number().positive('Amount must be positive').max(5000000).optional(),
});

export const generateCustomerInvoiceSchema = z.object({
  billingPeriod: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Billing period must be YYYY-MM')
    .optional(),
  cycleStartDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Cycle start date must be YYYY-MM-DD')
    .optional(),
  monthsAhead: z.coerce.number().int().min(0).max(12).optional().default(0),
});

export const adjustInvoiceSchema = z.object({
  action: z.enum(['ADJUST', 'CANCEL']),
  adjustmentPkr: z.coerce.number().min(-500000).max(500000).optional().default(0),
  reason: z.string().trim().min(3, 'Reason is required').max(300),
});

