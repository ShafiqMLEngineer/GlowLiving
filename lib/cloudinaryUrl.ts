export const CLOUDINARY_CLOUD_NAME = 'aooyxc3d';
export const CLOUDINARY_DELIVERY_PREFIX = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/`;

export interface CloudinaryOptimizeOptions {
  width?: number;
  quality?: 'auto' | 'auto:eco' | 'auto:good' | 'auto:best';
  format?: 'auto';
  crop?: 'limit' | 'fill' | 'scale';
}

const VERSION_OR_SEGMENT_TRANSFORM_RE =
  /^[a-z]{1,3}_[^/]+(,[a-z]{1,3}_[^/]+)*$/;

/**
 * Returns a display-optimized Cloudinary delivery URL (f_auto, q_auto, c_limit, w_...)
 * without altering stored URLs or non-Cloudinary URLs. Always keep the original URL in
 * Firestore and in `data-original-src` for full-resolution lightbox and downloads.
 */
export function getOptimizedCloudinaryUrl(
  rawUrl: string | undefined | null,
  options: CloudinaryOptimizeOptions = {}
): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const url = rawUrl.trim();
  if (!url.startsWith(CLOUDINARY_DELIVERY_PREFIX)) {
    return url;
  }

  const remainder = url.slice(CLOUDINARY_DELIVERY_PREFIX.length);
  if (!remainder) return url;

  const firstSlash = remainder.indexOf('/');
  const firstSegment = firstSlash === -1 ? remainder : remainder.slice(0, firstSlash);

  // Respect URLs that already contain explicit Cloudinary transformation parameters.
  if (firstSegment && !/^v\d+$/.test(firstSegment) && VERSION_OR_SEGMENT_TRANSFORM_RE.test(firstSegment)) {
    return url;
  }

  const parts: string[] = [
    `f_${options.format || 'auto'}`,
    `q_${options.quality || 'auto'}`,
  ];

  if (typeof options.width === 'number' && Number.isFinite(options.width) && options.width > 0) {
    const safeWidth = Math.max(40, Math.min(2400, Math.round(options.width)));
    parts.push(`c_${options.crop || 'limit'}`, `w_${safeWidth}`);
  }

  return `${CLOUDINARY_DELIVERY_PREFIX}${parts.join(',')}/${remainder}`;
}

export function isOwnedCloudinaryUrl(rawUrl: string | undefined | null): boolean {
  return typeof rawUrl === 'string' && rawUrl.trim().startsWith(CLOUDINARY_DELIVERY_PREFIX);
}
