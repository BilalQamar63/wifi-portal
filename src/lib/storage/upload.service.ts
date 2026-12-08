import type { UploadApiOptions, UploadApiResponse } from 'cloudinary';
import {
  buildCloudinaryFolder,
  buildFullPublicId,
  generateRandomLeafPublicId,
  getConfiguredCloudinaryClient,
  getDeliveryTypeForCategory,
  isValidReceiptPublicId,
} from './cloudinary';
import { deleteCloudinaryAsset } from './delete.service';
import type {
  AllowedImageFormat,
  AllowedImageMime,
  DeliveryType,
  SignedUploadAuthorization,
  UploadCategory,
  VerifiedCloudinaryAsset,
} from './storage.types';

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_IMAGE_MIME_TYPES: ReadonlyArray<AllowedImageMime> = [
  'image/jpeg',
  'image/png',
  'image/webp',
];

export const ALLOWED_IMAGE_FORMATS: ReadonlyArray<AllowedImageFormat> = [
  'jpg',
  'jpeg',
  'png',
  'webp',
];

export function formatToMimeType(format: string): AllowedImageMime | null {
  const normalized = format.toLowerCase();
  if (normalized === 'jpg' || normalized === 'jpeg') return 'image/jpeg';
  if (normalized === 'png') return 'image/png';
  if (normalized === 'webp') return 'image/webp';
  return null;
}

export function mimeTypeToFormat(mimeType: string): AllowedImageFormat | null {
  const normalized = mimeType.toLowerCase().trim();
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') return 'jpg';
  if (normalized === 'image/png') return 'png';
  if (normalized === 'image/webp') return 'webp';
  return null;
}

/**
 * Inspects actual binary magic bytes instead of trusting filename or MIME header.
 */
export function detectImageMagicBytes(buffer: Buffer | Uint8Array): {
  format: 'jpg' | 'png' | 'webp';
  mimeType: AllowedImageMime;
} | null {
  if (!buffer || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { format: 'jpg', mimeType: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { format: 'png', mimeType: 'image/png' };
  }

  // WebP: RIFF....WEBP
  const riff = String.fromCharCode(buffer[0], buffer[1], buffer[2], buffer[3]);
  const webp = String.fromCharCode(buffer[8], buffer[9], buffer[10], buffer[11]);
  if (riff === 'RIFF' && webp === 'WEBP') {
    return { format: 'webp', mimeType: 'image/webp' };
  }

  return null;
}

export function validateUploadRequestMetadata(params: {
  mimeType: string;
  bytes: number;
  filename?: string;
}): { mimeType: AllowedImageMime; format: AllowedImageFormat } {
  const format = mimeTypeToFormat(params.mimeType);
  const canonicalMime = format ? formatToMimeType(format) : null;
  if (!format || !canonicalMime || !ALLOWED_IMAGE_MIME_TYPES.includes(canonicalMime)) {
    throw new Error('Unsupported image format. Only JPG, JPEG, PNG, and WebP images are allowed.');
  }

  if (!Number.isFinite(params.bytes) || params.bytes <= 0) {
    throw new Error('Selected image file is empty.');
  }
  if (params.bytes > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error('Image exceeds the maximum allowed size of 5 MB.');
  }

  if (params.filename) {
    const ext = params.filename.split('.').pop()?.toLowerCase() || '';
    if (ext && !ALLOWED_IMAGE_FORMATS.includes(ext as AllowedImageFormat)) {
      throw new Error('Unsupported file extension. Only .jpg, .jpeg, .png, and .webp are allowed.');
    }
  }

  return { mimeType: canonicalMime, format };
}

export function createSignedUploadAuthorization(params: {
  uploadTicketId: string;
  category: UploadCategory;
  providerId: string;
  reservedEntityId: string;
  mimeType: string;
  bytes: number;
  filename?: string;
  expiresAt: Date;
}): SignedUploadAuthorization {
  validateUploadRequestMetadata({
    mimeType: params.mimeType,
    bytes: params.bytes,
    filename: params.filename,
  });

  const { cloudinary, cfg } = getConfiguredCloudinaryClient();
  const folder = buildCloudinaryFolder({
    category: params.category,
    providerId: params.providerId,
    entityId: params.reservedEntityId,
  });
  const leafPublicId = generateRandomLeafPublicId();
  const publicId = buildFullPublicId(folder, leafPublicId);
  const deliveryType = getDeliveryTypeForCategory(params.category);
  const timestamp = Math.floor(Date.now() / 1000);

  // Every key in paramsToSign must be sent identically in the multipart form upload to Cloudinary
  const uploadParams: Record<string, string | number | boolean> = {
    allowed_formats: 'jpg,jpeg,png,webp',
    folder,
    overwrite: 'false',
    public_id: leafPublicId,
    timestamp,
    type: deliveryType,
    unique_filename: 'false',
  };

  const signature = cloudinary.utils.api_sign_request(uploadParams, cfg.apiSecret);

  return {
    uploadTicketId: params.uploadTicketId,
    uploadUrl: `https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/upload`,
    cloudName: cfg.cloudName,
    apiKey: cfg.apiKey,
    timestamp,
    signature,
    folder,
    leafPublicId,
    publicId,
    deliveryType,
    resourceType: 'image',
    reservedEntityId: params.reservedEntityId,
    uploadParams,
    expiresAt: params.expiresAt.toISOString(),
  };
}

async function verifyRemoteMagicBytes(params: {
  publicId: string;
  format: string;
  deliveryType: DeliveryType;
}): Promise<void> {
  const { cloudinary, cfg } = getConfiguredCloudinaryClient();

  const inspectUrl =
    params.deliveryType === 'authenticated'
      ? cloudinary.utils.private_download_url(params.publicId, params.format, {
          resource_type: 'image',
          type: 'authenticated',
          expires_at: Math.floor(Date.now() / 1000) + 60,
        })
      : cloudinary.url(params.publicId, {
          cloud_name: cfg.cloudName,
          secure: true,
          resource_type: 'image',
          type: 'upload',
          format: params.format,
        });

  const resp = await fetch(inspectUrl, {
    headers: { Range: 'bytes=0-31' },
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) {
    throw new Error('Failed to inspect uploaded asset signature');
  }
  const arrBuf = await resp.arrayBuffer();
  const detected = detectImageMagicBytes(new Uint8Array(arrBuf));
  if (!detected) {
    throw new Error('Uploaded file failed binary image signature validation');
  }
}

export async function verifyUploadedCloudinaryAsset(params: {
  publicId: string;
  expectedFolder: string;
  expectedDeliveryType: DeliveryType;
  checkMagicBytes?: boolean;
}): Promise<VerifiedCloudinaryAsset> {
  if (!isValidReceiptPublicId(params.publicId, params.expectedFolder)) {
    throw new Error('Asset public ID does not match authorized tenant folder');
  }

  const { cloudinary } = getConfiguredCloudinaryClient();

  let resource: any;
  try {
    resource = await cloudinary.api.resource(params.publicId, {
      resource_type: 'image',
      type: params.expectedDeliveryType,
    });
  } catch {
    throw new Error('Uploaded image asset could not be verified on Cloudinary');
  }

  const purgeInvalidAsset = async () => {
    await deleteCloudinaryAsset({
      publicId: params.publicId,
      deliveryType: params.expectedDeliveryType,
      resourceType: 'image',
    }).catch(() => undefined);
  };

  if (!resource || resource.resource_type !== 'image') {
    await purgeInvalidAsset();
    throw new Error('Uploaded asset is not a valid image resource');
  }

  if (resource.type !== params.expectedDeliveryType) {
    await purgeInvalidAsset();
    throw new Error('Uploaded asset delivery type does not match authorization');
  }

  const format = String(resource.format || '').toLowerCase() as AllowedImageFormat;
  const mimeType = formatToMimeType(format);
  if (!ALLOWED_IMAGE_FORMATS.includes(format) || !mimeType) {
    await purgeInvalidAsset();
    throw new Error('Uploaded image format is not permitted');
  }

  const bytes = Number(resource.bytes || 0);
  if (!Number.isFinite(bytes) || bytes <= 0 || bytes > MAX_IMAGE_UPLOAD_BYTES) {
    await purgeInvalidAsset();
    throw new Error('Uploaded image exceeds the 5 MB size restriction');
  }

  if (params.checkMagicBytes !== false) {
    try {
      await verifyRemoteMagicBytes({
        publicId: params.publicId,
        format,
        deliveryType: params.expectedDeliveryType,
      });
    } catch (err) {
      await purgeInvalidAsset();
      throw err;
    }
  }

  return {
    storageProvider: 'cloudinary',
    publicId: String(resource.public_id),
    assetId: resource.asset_id ? String(resource.asset_id) : null,
    version: typeof resource.version === 'number' ? resource.version : null,
    resourceType: 'image',
    deliveryType: params.expectedDeliveryType,
    format,
    mimeType,
    bytes,
    width: typeof resource.width === 'number' ? resource.width : null,
    height: typeof resource.height === 'number' ? resource.height : null,
    // Never persist public URLs for authenticated financial receipts
    secureUrl:
      params.expectedDeliveryType === 'upload' && resource.secure_url
        ? String(resource.secure_url)
        : null,
    uploadedAt: resource.created_at ? new Date(resource.created_at) : new Date(),
  };
}

/**
 * Server-side buffer upload helper (used by demo seeding & integration tests when Cloudinary is configured).
 */
export async function uploadBufferToCloudinary(params: {
  buffer: Buffer;
  category: UploadCategory;
  providerId: string;
  entityId?: string;
}): Promise<VerifiedCloudinaryAsset> {
  if (!params.buffer || params.buffer.length === 0) {
    throw new Error('Image file is empty');
  }
  if (params.buffer.length > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error('Image exceeds 5 MB limit');
  }
  const detected = detectImageMagicBytes(params.buffer);
  if (!detected) {
    throw new Error('Invalid image file. Only JPEG, PNG, and WebP images are accepted.');
  }

  const { cloudinary } = getConfiguredCloudinaryClient();
  const folder = buildCloudinaryFolder({
    category: params.category,
    providerId: params.providerId,
    entityId: params.entityId,
  });
  const leafPublicId = generateRandomLeafPublicId();
  const deliveryType = getDeliveryTypeForCategory(params.category);

  const options: UploadApiOptions = {
    folder,
    public_id: leafPublicId,
    resource_type: 'image',
    type: deliveryType,
    overwrite: false,
    unique_filename: false,
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
  };

  const result = await new Promise<UploadApiResponse>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, res) => {
      if (error || !res) {
        reject(error || new Error('Cloudinary upload failed'));
        return;
      }
      resolve(res);
    });
    stream.end(params.buffer);
  });

  const format = (String(result.format || detected.format).toLowerCase() || detected.format) as AllowedImageFormat;
  const mimeType = formatToMimeType(format) || detected.mimeType;

  return {
    storageProvider: 'cloudinary',
    publicId: String(result.public_id),
    assetId: result.asset_id ? String(result.asset_id) : null,
    version: typeof result.version === 'number' ? result.version : null,
    resourceType: 'image',
    deliveryType,
    format,
    mimeType,
    bytes: Number(result.bytes || params.buffer.length),
    width: typeof result.width === 'number' ? result.width : null,
    height: typeof result.height === 'number' ? result.height : null,
    secureUrl: deliveryType === 'upload' && result.secure_url ? String(result.secure_url) : null,
    uploadedAt: result.created_at ? new Date(result.created_at) : new Date(),
  };
}
