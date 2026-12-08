import crypto from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import type { CloudinaryEnvConfig, DeliveryType, UploadCategory } from './storage.types';

const SAFE_OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
const SAFE_LEAF_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CLOUDINARY_ROOT_FOLDER = 'isp-billing';

export function getCloudinaryEnvConfig(): CloudinaryEnvConfig | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || '';
  if (!cloudName || !apiKey || !apiSecret) {
    return null;
  }
  return { cloudName, apiKey, apiSecret };
}

export function isCloudinaryConfigured(): boolean {
  return getCloudinaryEnvConfig() !== null;
}

export function requireCloudinaryConfig(): CloudinaryEnvConfig {
  const cfg = getCloudinaryEnvConfig();
  if (!cfg) {
    const err = new Error(
      'Cloudinary media storage is not configured on the server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.'
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }
  cloudinary.config({
    cloud_name: cfg.cloudName,
    api_key: cfg.apiKey,
    api_secret: cfg.apiSecret,
    secure: true,
  });
  return cfg;
}

export function getConfiguredCloudinaryClient() {
  const cfg = requireCloudinaryConfig();
  return { cloudinary, cfg };
}

export function assertSafeObjectIdSegment(value: string, label: string): string {
  const trimmed = String(value || '').trim();
  if (!SAFE_OBJECT_ID_RE.test(trimmed)) {
    throw new Error(`Invalid ${label} identifier for storage path`);
  }
  return trimmed;
}

export function getDeliveryTypeForCategory(category: UploadCategory): DeliveryType {
  if (category === 'PROVIDER_LOGO') {
    return 'upload';
  }
  return 'authenticated';
}

export function buildCloudinaryFolder(params: {
  category: UploadCategory;
  providerId: string;
  entityId?: string;
}): string {
  const safeProviderId = assertSafeObjectIdSegment(params.providerId, 'providerId');

  switch (params.category) {
    case 'PROVIDER_LOGO':
      return `${CLOUDINARY_ROOT_FOLDER}/provider-assets/${safeProviderId}`;
    case 'CUSTOMER_RECEIPT':
    case 'PAYMENT_ATTACHMENT': {
      const safePaymentId = assertSafeObjectIdSegment(params.entityId || '', 'paymentId');
      return `${CLOUDINARY_ROOT_FOLDER}/payment-receipts/${safeProviderId}/${safePaymentId}`;
    }
    case 'PROVIDER_SETTLEMENT': {
      const safeSettlementId = assertSafeObjectIdSegment(params.entityId || '', 'settlementId');
      return `${CLOUDINARY_ROOT_FOLDER}/provider-settlements/${safeProviderId}/${safeSettlementId}`;
    }
  }
}

export function generateRandomLeafPublicId(): string {
  return crypto.randomUUID();
}

export function buildFullPublicId(folder: string, leafPublicId: string): string {
  return `${folder}/${leafPublicId}`;
}

export function isValidReceiptPublicId(publicId: string, expectedFolder: string): boolean {
  if (!publicId || typeof publicId !== 'string') return false;
  if (publicId.includes('..') || publicId.includes('\\')) return false;
  if (!publicId.startsWith(`${expectedFolder}/`)) return false;
  const leaf = publicId.slice(expectedFolder.length + 1);
  return SAFE_LEAF_ID_RE.test(leaf);
}
