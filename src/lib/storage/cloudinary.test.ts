import test from 'node:test';
import assert from 'node:assert/strict';
import { v2 as cloudinary } from 'cloudinary';
import {
  buildCloudinaryFolder,
  getDeliveryTypeForCategory,
  isCloudinaryConfigured,
  isValidReceiptPublicId,
  requireCloudinaryConfig,
} from './cloudinary';
import {
  createSignedUploadAuthorization,
  detectImageMagicBytes,
  MAX_IMAGE_UPLOAD_BYTES,
  validateUploadRequestMetadata,
} from './upload.service';
import { generateAuthorizedAssetUrl } from './delivery.service';

const ORIGINAL_ENV = {
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
};

function setTestCloudinaryEnv() {
  process.env.CLOUDINARY_CLOUD_NAME = 'demo-netbill-cloud';
  process.env.CLOUDINARY_API_KEY = '123456789012345';
  process.env.CLOUDINARY_API_SECRET = 'super_secret_never_leak_to_client';
}

function restoreCloudinaryEnv() {
  for (const [k, v] of Object.entries(ORIGINAL_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

test.after(() => {
  restoreCloudinaryEnv();
});

test('folder builders enforce strict tenant paths without PII', () => {
  const providerId = '65f1a2b3c4d5e6f708192021';
  const paymentId = '65f1a2b3c4d5e6f708192022';
  const settlementId = '65f1a2b3c4d5e6f708192023';

  assert.equal(
    buildCloudinaryFolder({ category: 'PROVIDER_LOGO', providerId }),
    `isp-billing/provider-assets/${providerId}`
  );
  assert.equal(
    buildCloudinaryFolder({ category: 'CUSTOMER_RECEIPT', providerId, entityId: paymentId }),
    `isp-billing/payment-receipts/${providerId}/${paymentId}`
  );
  assert.equal(
    buildCloudinaryFolder({ category: 'PAYMENT_ATTACHMENT', providerId, entityId: paymentId }),
    `isp-billing/payment-receipts/${providerId}/${paymentId}`
  );
  assert.equal(
    buildCloudinaryFolder({ category: 'PROVIDER_SETTLEMENT', providerId, entityId: settlementId }),
    `isp-billing/provider-settlements/${providerId}/${settlementId}`
  );

  // Reject path traversal or phone number PII in path segments
  assert.throws(() =>
    buildCloudinaryFolder({ category: 'PROVIDER_LOGO', providerId: '923001112233' })
  );
  assert.throws(() =>
    buildCloudinaryFolder({ category: 'CUSTOMER_RECEIPT', providerId, entityId: '../etc/passwd' })
  );

  const expectedFolder = `isp-billing/payment-receipts/${providerId}/${paymentId}`;
  assert.equal(
    isValidReceiptPublicId(
      `${expectedFolder}/550e8400-e29b-41d4-a716-446655440000`,
      expectedFolder
    ),
    true
  );
  assert.equal(
    isValidReceiptPublicId(`${expectedFolder}/../other/550e8400-e29b-41d4-a716-446655440000`, expectedFolder),
    false
  );
  assert.equal(isValidReceiptPublicId(`${expectedFolder}/03001112233`, expectedFolder), false);
});

test('delivery types keep receipts authenticated and only logos public', () => {
  assert.equal(getDeliveryTypeForCategory('PROVIDER_LOGO'), 'upload');
  assert.equal(getDeliveryTypeForCategory('CUSTOMER_RECEIPT'), 'authenticated');
  assert.equal(getDeliveryTypeForCategory('PAYMENT_ATTACHMENT'), 'authenticated');
  assert.equal(getDeliveryTypeForCategory('PROVIDER_SETTLEMENT'), 'authenticated');
});

test('magic-byte and metadata validation reject disguised or oversized files', () => {
  const validPng = Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001', 'hex');
  const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  const validWebp = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP'),
    Buffer.from([0x56, 0x50, 0x38, 0x20]),
  ]);

  assert.deepEqual(detectImageMagicBytes(validPng), { format: 'png', mimeType: 'image/png' });
  assert.deepEqual(detectImageMagicBytes(validJpg), { format: 'jpg', mimeType: 'image/jpeg' });
  assert.deepEqual(detectImageMagicBytes(validWebp), { format: 'webp', mimeType: 'image/webp' });

  assert.equal(detectImageMagicBytes(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectImageMagicBytes(Buffer.from('%PDF-1.7\n1 0 obj')), null);
  assert.equal(detectImageMagicBytes(Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00')), null);

  assert.throws(() =>
    validateUploadRequestMetadata({ mimeType: 'image/svg+xml', bytes: 1024, filename: 'bad.svg' })
  );
  assert.throws(() =>
    validateUploadRequestMetadata({
      mimeType: 'image/png',
      bytes: MAX_IMAGE_UPLOAD_BYTES + 1,
      filename: 'huge.png',
    })
  );
  assert.throws(() =>
    validateUploadRequestMetadata({ mimeType: 'image/png', bytes: 0, filename: 'empty.png' })
  );
  assert.throws(() =>
    validateUploadRequestMetadata({ mimeType: 'image/png', bytes: 1024, filename: 'payload.exe' })
  );
  assert.deepEqual(
    validateUploadRequestMetadata({ mimeType: 'image/webp', bytes: 2048, filename: 'receipt.webp' }),
    { mimeType: 'image/webp', format: 'webp' }
  );
});

test('requireCloudinaryConfig returns 503 error when env vars are missing', () => {
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  assert.equal(isCloudinaryConfigured(), false);
  assert.throws(
    () => requireCloudinaryConfig(),
    (err: any) => err?.status === 503 && /Cloudinary/i.test(err?.message || '')
  );
});

test('signed upload authorization and short-lived authenticated delivery never leak API secret', () => {
  setTestCloudinaryEnv();
  const providerId = '65f1a2b3c4d5e6f708192021';
  const paymentId = '65f1a2b3c4d5e6f708192022';

  const auth = createSignedUploadAuthorization({
    uploadTicketId: 'ticket-123',
    category: 'CUSTOMER_RECEIPT',
    providerId,
    reservedEntityId: paymentId,
    mimeType: 'image/png',
    bytes: 120_000,
    filename: 'receipt.png',
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });

  assert.equal(auth.deliveryType, 'authenticated');
  assert.equal(auth.folder, `isp-billing/payment-receipts/${providerId}/${paymentId}`);
  assert.equal(auth.uploadUrl, 'https://api.cloudinary.com/v1_1/demo-netbill-cloud/image/upload');
  assert.equal(isValidReceiptPublicId(auth.publicId, auth.folder), true);
  assert.equal(
    auth.signature,
    cloudinary.utils.api_sign_request(auth.uploadParams, 'super_secret_never_leak_to_client')
  );
  assert.equal(JSON.stringify(auth).includes('super_secret_never_leak_to_client'), false);

  const logoAuth = createSignedUploadAuthorization({
    uploadTicketId: 'ticket-logo',
    category: 'PROVIDER_LOGO',
    providerId,
    reservedEntityId: providerId,
    mimeType: 'image/webp',
    bytes: 42_000,
    filename: 'logo.webp',
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });
  assert.equal(logoAuth.deliveryType, 'upload');
  assert.equal(logoAuth.folder, `isp-billing/provider-assets/${providerId}`);

  // Short-lived authenticated receipt URL
  const receiptDelivery = generateAuthorizedAssetUrl({
    publicId: auth.publicId,
    deliveryType: 'authenticated',
    format: 'png',
    mimeType: 'image/png',
    bytes: 120_000,
    uploadedAt: new Date(),
    expiresInSeconds: 180,
  });
  assert.equal(receiptDelivery.deliveryType, 'authenticated');
  assert.ok(receiptDelivery.expiresAt);
  assert.match(receiptDelivery.url, /^https:\/\/api\.cloudinary\.com\//);
  assert.match(receiptDelivery.url, /expires_at=/);
  assert.match(receiptDelivery.url, /signature=/);
  assert.equal(receiptDelivery.url.includes('super_secret_never_leak_to_client'), false);

  // Public provider logo URL
  const logoDelivery = generateAuthorizedAssetUrl({
    publicId: logoAuth.publicId,
    deliveryType: 'upload',
    format: 'webp',
    mimeType: 'image/webp',
    bytes: 42_000,
    uploadedAt: new Date(),
  });
  assert.equal(logoDelivery.deliveryType, 'upload');
  assert.equal(logoDelivery.expiresAt, null);
  assert.match(logoDelivery.url, /^https:\/\/res\.cloudinary\.com\/demo-netbill-cloud\/image\/upload\//);
});
