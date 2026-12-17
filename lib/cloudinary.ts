'use client';

import {
  CLOUDINARY_CLOUD_NAME,
  isOwnedCloudinaryUrl,
} from '@/lib/cloudinaryUrl';

export { CLOUDINARY_CLOUD_NAME };
export const CLOUDINARY_UPLOAD_PRESET = 'glow_uploads';
export const CLOUDINARY_UPLOAD_URL = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_PREFIX = 'image/';
const UPLOAD_TIMEOUT_MS = 30_000;
const HASH_CACHE_STORAGE_KEY = 'glow_cloudinary_hash_cache_v1';
const HASH_CACHE_MAX_ENTRIES = 200;

export interface CloudinaryUploadResponse {
  secure_url?: string;
  public_id?: string;
  error?: { message?: string };
}

export interface CloudinaryUploadResult {
  url: string;
  reused: boolean;
}

const memoryHashCache = new Map<string, string>();
const inFlightUploads = new Map<string, Promise<string>>();
let storageHydrated = false;

function hydrateHashCache(): void {
  if (storageHydrated || typeof window === 'undefined') return;
  storageHydrated = true;
  try {
    const raw = window.localStorage.getItem(HASH_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    const entries = Object.entries(parsed as Record<string, unknown>);
    for (const [hash, url] of entries.slice(-HASH_CACHE_MAX_ENTRIES)) {
      if (
        typeof hash === 'string' &&
        /^[a-f0-9]{64}$/.test(hash) &&
        typeof url === 'string' &&
        isOwnedCloudinaryUrl(url)
      ) {
        memoryHashCache.set(hash, url);
      }
    }
  } catch {
    // Ignore storage read errors in restricted browsing contexts
  }
}

function persistHashCache(): void {
  if (typeof window === 'undefined') return;
  try {
    while (memoryHashCache.size > HASH_CACHE_MAX_ENTRIES) {
      const oldestKey = memoryHashCache.keys().next().value;
      if (!oldestKey) break;
      memoryHashCache.delete(oldestKey);
    }
    window.localStorage.setItem(
      HASH_CACHE_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(memoryHashCache.entries()))
    );
  } catch {
    // Ignore storage quota errors
  }
}

async function computeFileSha256(file: File): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle || typeof file.arrayBuffer !== 'function') {
    return null;
  }
  try {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

async function performUpload(file: File): Promise<string> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS) : null;

  try {
    const res = await fetch(CLOUDINARY_UPLOAD_URL, {
      method: 'POST',
      body: formData,
      signal: controller?.signal,
    });

    const data = (await res.json().catch(() => ({}))) as CloudinaryUploadResponse;

    if (!res.ok || !data.secure_url) {
      const errMsg =
        data.error?.message || `Cloudinary upload failed with HTTP ${res.status}.`;
      throw new Error(errMsg);
    }

    return data.secure_url;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Image upload timed out after 30 seconds. Please try again.');
    }
    throw err;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

/**
 * Uploads an image File to Cloudinary using the unsigned preset `glow_uploads`,
 * deduplicating identical file bytes via SHA-256 hash caching and in-flight
 * request coalescing to avoid storing duplicate copies of the same image.
 */
export async function uploadToCloudinaryWithMeta(file: File): Promise<CloudinaryUploadResult> {
  if (!(file instanceof File)) {
    throw new Error('No image file selected for upload.');
  }
  if (
    file.type &&
    !file.type.startsWith(ALLOWED_MIME_PREFIX) &&
    file.type !== 'application/octet-stream'
  ) {
    throw new Error(`Unsupported file type (${file.type}). Please choose an image file.`);
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image file exceeds the 10MB Cloudinary upload limit.');
  }

  hydrateHashCache();
  const hash = await computeFileSha256(file);

  if (hash) {
    const cachedUrl = memoryHashCache.get(hash);
    if (cachedUrl && isOwnedCloudinaryUrl(cachedUrl)) {
      return { url: cachedUrl, reused: true };
    }

    const pending = inFlightUploads.get(hash);
    if (pending) {
      const url = await pending;
      return { url, reused: true };
    }
  }

  const uploadPromise = performUpload(file);
  if (hash) {
    inFlightUploads.set(hash, uploadPromise);
  }

  try {
    const secureUrl = await uploadPromise;
    if (hash && isOwnedCloudinaryUrl(secureUrl)) {
      memoryHashCache.set(hash, secureUrl);
      persistHashCache();
    }
    return { url: secureUrl, reused: false };
  } finally {
    if (hash) {
      inFlightUploads.delete(hash);
    }
  }
}

/**
 * Uploads an image File to Cloudinary and returns its HTTPS `secure_url`.
 * Reuses the existing URL when the exact same image file has already been uploaded.
 */
export async function uploadToCloudinary(file: File): Promise<string> {
  const { url } = await uploadToCloudinaryWithMeta(file);
  return url;
}
