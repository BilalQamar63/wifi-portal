export const CLIENT_MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export type ClientAllowedMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ClientSignedUploadAuth {
  uploadTicketId: string;
  uploadUrl: string;
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  leafPublicId: string;
  publicId: string;
  deliveryType: 'authenticated' | 'upload';
  resourceType: 'image';
  reservedEntityId: string;
  uploadParams: Record<string, string | number | boolean>;
  expiresAt: string;
}

export async function validateClientImageFile(file: File): Promise<{
  mimeType: ClientAllowedMime;
  bytes: number;
  filename: string;
}> {
  if (!file || file.size <= 0) {
    throw new Error('Selected file is empty.');
  }
  if (file.size > CLIENT_MAX_IMAGE_BYTES) {
    throw new Error('Image exceeds the 5 MB file size limit.');
  }

  const headBuffer = await file.slice(0, 12).arrayBuffer();
  const bytes = new Uint8Array(headBuffer);
  if (bytes.length < 12) {
    throw new Error('Invalid image file.');
  }

  let detectedMime: ClientAllowedMime | null = null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    detectedMime = 'image/jpeg';
  } else if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    detectedMime = 'image/png';
  } else {
    const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (riff === 'RIFF' && webp === 'WEBP') {
      detectedMime = 'image/webp';
    }
  }

  if (!detectedMime) {
    throw new Error('Invalid image signature. Only real JPG, JPEG, PNG, and WebP images are accepted.');
  }

  return {
    mimeType: detectedMime,
    bytes: file.size,
    filename: file.name,
  };
}

export function uploadFileToCloudinarySigned(params: {
  file: File;
  auth: ClientSignedUploadAuth;
  onProgress?: (percent: number) => void;
}): Promise<{ uploadTicketId: string; publicId: string }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    for (const [key, val] of Object.entries(params.auth.uploadParams)) {
      formData.append(key, String(val));
    }
    formData.append('api_key', params.auth.apiKey);
    formData.append('signature', params.auth.signature);
    formData.append('file', params.file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', params.auth.uploadUrl, true);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && params.onProgress) {
        const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && parsed.public_id) {
          resolve({
            uploadTicketId: params.auth.uploadTicketId,
            publicId: String(parsed.public_id),
          });
          return;
        }
        reject(new Error(parsed?.error?.message || 'Cloudinary upload failed'));
      } catch {
        reject(new Error('Unexpected response from Cloudinary upload'));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading image to Cloudinary'));
    };

    xhr.send(formData);
  });
}
