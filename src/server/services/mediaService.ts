import crypto from 'node:crypto';
import { Types } from 'mongoose';
import {
  ReceiptAttachmentModel,
  UploadTicketModel,
  type ICloudinaryAssetMetadata,
  type IUploadTicket,
} from '../db/models';
import {
  createSignedUploadAuthorization,
  verifyUploadedCloudinaryAsset,
} from '../../lib/storage/upload.service';
import { deleteCloudinaryAsset } from '../../lib/storage/delete.service';
import type {
  SignedUploadAuthorization,
  UploadCategory,
  VerifiedCloudinaryAsset,
} from '../../lib/storage/storage.types';

const TICKET_TTL_MS = 15 * 60 * 1000; // 15 minutes

export async function issueUploadTicket(params: {
  category: UploadCategory;
  providerId: Types.ObjectId | string;
  customerId?: Types.ObjectId | string | null;
  settlementInvoiceId?: Types.ObjectId | string | null;
  actorUserId?: Types.ObjectId | string | null;
  existingEntityId?: string;
  mimeType: string;
  bytes: number;
  filename?: string;
}): Promise<SignedUploadAuthorization> {
  const providerIdStr = String(params.providerId);
  const reservedEntityId =
    params.category === 'PROVIDER_LOGO'
      ? providerIdStr
      : params.existingEntityId || new Types.ObjectId().toString();

  const ticketId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + TICKET_TTL_MS);

  const authPayload = createSignedUploadAuthorization({
    uploadTicketId: ticketId,
    category: params.category,
    providerId: providerIdStr,
    reservedEntityId,
    mimeType: params.mimeType,
    bytes: params.bytes,
    filename: params.filename,
    expiresAt,
  });

  await UploadTicketModel.create({
    ticketId,
    category: params.category,
    providerId: new Types.ObjectId(providerIdStr),
    customerId: params.customerId ? new Types.ObjectId(String(params.customerId)) : null,
    settlementInvoiceId: params.settlementInvoiceId
      ? new Types.ObjectId(String(params.settlementInvoiceId))
      : null,
    actorUserId: params.actorUserId ? new Types.ObjectId(String(params.actorUserId)) : null,
    reservedEntityId,
    folder: authPayload.folder,
    publicId: authPayload.publicId,
    deliveryType: authPayload.deliveryType,
    consumedAt: null,
    expiresAt,
  });

  return authPayload;
}

export async function consumeAndVerifyUploadTicket(params: {
  uploadTicketId: string;
  publicId: string;
  expectedCategory: UploadCategory;
  expectedProviderId: Types.ObjectId | string;
  expectedCustomerId?: Types.ObjectId | string | null;
  expectedSettlementInvoiceId?: Types.ObjectId | string | null;
  verifier?: typeof verifyUploadedCloudinaryAsset;
}): Promise<{ ticket: IUploadTicket; asset: VerifiedCloudinaryAsset }> {
  const ticket = await UploadTicketModel.findOne({
    ticketId: params.uploadTicketId,
    consumedAt: null,
    expiresAt: { $gt: new Date() },
  });

  if (!ticket) {
    throw new Error('Upload authorization ticket is invalid or expired');
  }

  if (ticket.category !== params.expectedCategory) {
    throw new Error('Upload ticket category mismatch');
  }

  if (String(ticket.providerId) !== String(params.expectedProviderId)) {
    throw new Error('Upload authorization does not belong to this provider');
  }

  if (
    params.expectedCustomerId &&
    String(ticket.customerId || '') !== String(params.expectedCustomerId)
  ) {
    throw new Error('Upload authorization does not belong to this customer');
  }

  if (
    params.expectedSettlementInvoiceId &&
    String(ticket.settlementInvoiceId || '') !== String(params.expectedSettlementInvoiceId)
  ) {
    throw new Error('Upload authorization does not match this settlement invoice');
  }

  if (ticket.publicId !== params.publicId) {
    throw new Error('Uploaded asset identifier does not match authorized public ID');
  }

  const verifyFn = params.verifier || verifyUploadedCloudinaryAsset;
  const asset = await verifyFn({
    publicId: ticket.publicId,
    expectedFolder: ticket.folder,
    expectedDeliveryType: ticket.deliveryType,
  });

  const claimed = await UploadTicketModel.findOneAndUpdate(
    { _id: ticket._id, consumedAt: null },
    { $set: { consumedAt: new Date() } },
    { returnDocument: 'after' }
  );

  if (!claimed) {
    throw new Error('Upload authorization ticket has already been used');
  }

  return { ticket: claimed, asset };
}

export function toAssetMetadata(asset: VerifiedCloudinaryAsset): ICloudinaryAssetMetadata {
  return {
    storageProvider: 'cloudinary',
    publicId: asset.publicId,
    assetId: asset.assetId,
    version: asset.version,
    resourceType: 'image',
    deliveryType: asset.deliveryType,
    format: asset.format,
    mimeType: asset.mimeType,
    bytes: asset.bytes,
    width: asset.width,
    height: asset.height,
    uploadedAt: asset.uploadedAt,
  };
}

export async function recordReceiptAttachment(params: {
  category: UploadCategory;
  providerId: Types.ObjectId;
  customerId?: Types.ObjectId | null;
  paymentId?: Types.ObjectId | null;
  settlementInvoiceId?: Types.ObjectId | null;
  settlementPaymentId?: Types.ObjectId | null;
  asset: VerifiedCloudinaryAsset | ICloudinaryAssetMetadata;
}) {
  return ReceiptAttachmentModel.create({
    category: params.category,
    providerId: params.providerId,
    customerId: params.customerId || null,
    paymentId: params.paymentId || null,
    settlementInvoiceId: params.settlementInvoiceId || null,
    settlementPaymentId: params.settlementPaymentId || null,
    storageProvider: 'cloudinary',
    publicId: params.asset.publicId,
    assetId: params.asset.assetId || null,
    version: params.asset.version ?? null,
    resourceType: 'image',
    deliveryType: params.asset.deliveryType,
    format: params.asset.format,
    mimeType: params.asset.mimeType,
    bytes: params.asset.bytes,
    width: params.asset.width ?? null,
    height: params.asset.height ?? null,
    uploadedAt: params.asset.uploadedAt || new Date(),
  });
}

export async function deleteAssetSafely(asset: {
  publicId: string;
  deliveryType: 'authenticated' | 'upload';
}) {
  if (!asset?.publicId) return;
  await deleteCloudinaryAsset({
    publicId: asset.publicId,
    deliveryType: asset.deliveryType,
    resourceType: 'image',
  }).catch((err) => {
    console.warn('[Cloudinary Cleanup Warning]', err?.message || err);
  });
  await ReceiptAttachmentModel.updateOne(
    { publicId: asset.publicId, deletedAt: null },
    { $set: { deletedAt: new Date() } }
  ).catch(() => undefined);
}

export function serializeReceiptMetadata(asset: ICloudinaryAssetMetadata | null | undefined) {
  if (!asset || !asset.publicId) return null;
  return {
    storageProvider: 'cloudinary' as const,
    publicId: asset.publicId,
    resourceType: asset.resourceType,
    deliveryType: asset.deliveryType,
    format: asset.format,
    mimeType: asset.mimeType,
    bytes: asset.bytes,
    uploadedAt: asset.uploadedAt,
  };
}
