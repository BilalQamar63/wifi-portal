import { getConfiguredCloudinaryClient } from './cloudinary';
import type { AuthorizedDeliveryResult, DeliveryType } from './storage.types';

const DEFAULT_RECEIPT_TTL_SECONDS = 180; // 3 minutes short-lived URL

export function generateAuthorizedAssetUrl(params: {
  publicId: string;
  deliveryType: DeliveryType;
  format: string;
  mimeType: string;
  bytes: number;
  uploadedAt: Date | string;
  expiresInSeconds?: number;
}): AuthorizedDeliveryResult {
  const { cloudinary, cfg } = getConfiguredCloudinaryClient();

  if (params.deliveryType === 'upload') {
    const url = cloudinary.url(params.publicId, {
      cloud_name: cfg.cloudName,
      secure: true,
      resource_type: 'image',
      type: 'upload',
      format: params.format,
    });
    return {
      url,
      deliveryType: 'upload',
      expiresAt: null,
      format: params.format,
      mimeType: params.mimeType,
      bytes: params.bytes,
      uploadedAt: params.uploadedAt,
    };
  }

  const ttl = Math.min(600, Math.max(30, params.expiresInSeconds || DEFAULT_RECEIPT_TTL_SECONDS));
  const expiresAtEpoch = Math.floor(Date.now() / 1000) + ttl;

  const signedDownloadUrl = cloudinary.utils.private_download_url(
    params.publicId,
    params.format,
    {
      resource_type: 'image',
      type: 'authenticated',
      expires_at: expiresAtEpoch,
      attachment: false,
    }
  );

  return {
    url: signedDownloadUrl,
    deliveryType: 'authenticated',
    expiresAt: new Date(expiresAtEpoch * 1000).toISOString(),
    format: params.format,
    mimeType: params.mimeType,
    bytes: params.bytes,
    uploadedAt: params.uploadedAt,
  };
}
