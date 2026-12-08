export type UploadCategory =
  | 'CUSTOMER_RECEIPT'
  | 'PROVIDER_SETTLEMENT'
  | 'PROVIDER_LOGO'
  | 'PAYMENT_ATTACHMENT';

export type DeliveryType = 'authenticated' | 'upload';

export type AllowedImageFormat = 'jpg' | 'jpeg' | 'png' | 'webp';

export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface CloudinaryEnvConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export interface SignedUploadAuthorization {
  uploadTicketId: string;
  uploadUrl: string;
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  leafPublicId: string;
  publicId: string;
  deliveryType: DeliveryType;
  resourceType: 'image';
  reservedEntityId: string;
  uploadParams: Record<string, string | number | boolean>;
  expiresAt: string;
}

export interface VerifiedCloudinaryAsset {
  storageProvider: 'cloudinary';
  publicId: string;
  assetId: string | null;
  version: number | null;
  resourceType: 'image';
  deliveryType: DeliveryType;
  format: AllowedImageFormat;
  mimeType: AllowedImageMime;
  bytes: number;
  width: number | null;
  height: number | null;
  secureUrl: string | null;
  uploadedAt: Date;
}

export interface ReceiptMetadataView {
  storageProvider: 'cloudinary';
  publicId: string;
  resourceType: 'image';
  deliveryType: DeliveryType;
  format: string;
  mimeType: string;
  bytes: number;
  uploadedAt: string | Date;
}

export interface AuthorizedDeliveryResult {
  url: string;
  deliveryType: DeliveryType;
  expiresAt: string | null;
  format: string;
  mimeType: string;
  bytes: number;
  uploadedAt: string | Date;
}
