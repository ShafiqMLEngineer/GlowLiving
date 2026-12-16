'use client';

export const CLOUDINARY_CLOUD_NAME = 'aooyxc3d';
export const CLOUDINARY_UPLOAD_PRESET = 'glow_uploads';
export const CLOUDINARY_UPLOAD_URL = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_PREFIX = 'image/';

export interface CloudinaryUploadResponse {
  secure_url?: string;
  public_id?: string;
  error?: { message?: string };
}

/**
 * Uploads an image File to Cloudinary using the unsigned preset `glow_uploads`
 * and returns its HTTPS `secure_url`.
 */
export async function uploadToCloudinary(file: File): Promise<string> {
  if (!(file instanceof File)) {
    throw new Error('No image file selected for upload.');
  }
  if (file.type && !file.type.startsWith(ALLOWED_MIME_PREFIX) && file.type !== 'application/octet-stream') {
    throw new Error(`Unsupported file type (${file.type}). Please choose an image file.`);
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image file exceeds the 10MB Cloudinary upload limit.');
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  console.info('[Cloudinary] Uploading image:', {
    name: file.name,
    size: file.size,
    type: file.type,
    cloudName: CLOUDINARY_CLOUD_NAME,
    preset: CLOUDINARY_UPLOAD_PRESET,
  });

  const res = await fetch(CLOUDINARY_UPLOAD_URL, {
    method: 'POST',
    body: formData,
  });

  const data = (await res.json().catch(() => ({}))) as CloudinaryUploadResponse;

  if (!res.ok || !data.secure_url) {
    const errMsg =
      data.error?.message || `Cloudinary upload failed with HTTP ${res.status}.`;
    console.error('[Cloudinary] Upload failed:', errMsg, data);
    throw new Error(errMsg);
  }

  console.info('[Cloudinary] Upload succeeded:', data.secure_url);
  return data.secure_url;
}
