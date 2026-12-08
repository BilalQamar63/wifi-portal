import { getConfiguredCloudinaryClient } from './cloudinary';
import type { DeliveryType } from './storage.types';

export async function deleteCloudinaryAsset(params: {
  publicId: string;
  deliveryType: DeliveryType;
  resourceType?: 'image';
}): Promise<{ deleted: boolean; result: string }> {
  if (!params.publicId) {
    return { deleted: false, result: 'empty_public_id' };
  }

  const { cloudinary } = getConfiguredCloudinaryClient();

  const response = await cloudinary.uploader.destroy(params.publicId, {
    resource_type: params.resourceType || 'image',
    type: params.deliveryType,
    invalidate: true,
  });

  const outcome = String(response?.result || 'unknown');
  return {
    deleted: outcome === 'ok' || outcome === 'not found',
    result: outcome,
  };
}
