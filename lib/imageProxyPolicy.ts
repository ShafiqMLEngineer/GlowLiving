export const CLOUDINARY_CLOUD_NAME = 'aooyxc3d';
export const FIREBASE_STORAGE_BUCKET = 'gen-lang-client-0177027013.firebasestorage.app';

export const ALLOWED_REMOTE_IMAGE_HOSTS = new Set<string>([
  'res.cloudinary.com',
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
  FIREBASE_STORAGE_BUCKET,
  'gen-lang-client-0177027013.appspot.com',
]);

export const ALLOWED_IMAGE_MIME_TYPES = new Set<string>([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export const ALLOWED_LOCAL_IMAGE_EXTENSIONS: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
};

export const MAX_PROXY_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB

function getExtraConfiguredHosts(): string[] {
  const out: string[] = [];
  const envVals = [process.env.NEXT_PUBLIC_SITE_URL, process.env.APP_URL];
  for (const val of envVals) {
    if (!val) continue;
    try {
      const parsed = new URL(val);
      if (parsed.protocol === 'https:' && parsed.hostname) {
        out.push(parsed.hostname.toLowerCase());
      }
    } catch {
      // Ignore invalid env URL
    }
  }
  return out;
}

export function isPrivateOrLoopbackHost(rawHostname: string): boolean {
  const host = (rawHostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  // IPv6 loopback, link-local, unique-local, IPv4-mapped
  if (host.includes(':')) {
    if (
      host === '::1' ||
      host === '::' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
    return false;
  }

  // IPv4 literal (strict dotted quad or integer/hex/octal obfuscation)
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((part) => Number.parseInt(part, 10));
    if (octets.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
  }

  return false;
}

export type ProxyUrlValidationResult =
  | { ok: true; kind: 'local'; relativePath: string }
  | { ok: true; kind: 'remote'; url: string }
  | { ok: false; error: string };

export function validateProxyImageUrl(rawUrl: string): ProxyUrlValidationResult {
  const input = (rawUrl || '').trim();
  if (!input || input.length > 2048 || /[\0\r\n]/.test(input)) {
    return { ok: false, error: 'Missing or malformed image URL.' };
  }

  // Local public/images path
  if (input.startsWith('/')) {
    if (input.startsWith('//') || input.includes('\\')) {
      return { ok: false, error: 'Invalid local image path.' };
    }
    const withoutQuery = input.split('?')[0].split('#')[0];
    let decoded: string;
    try {
      decoded = decodeURIComponent(withoutQuery);
    } catch {
      return { ok: false, error: 'Malformed local image path.' };
    }
    if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes('..')) {
      return { ok: false, error: 'Invalid local image path.' };
    }
    if (!decoded.startsWith('/images/') || decoded === '/images/') {
      return { ok: false, error: 'Only local /images/ assets may be loaded.' };
    }
    const relativePath = decoded.slice('/images/'.length);
    return { ok: true, kind: 'local', relativePath };
  }

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { ok: false, error: 'Invalid image URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS image URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Credentials are not allowed in image URLs.' };
  }

  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'Custom ports are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (isPrivateOrLoopbackHost(host)) {
    return { ok: false, error: 'Private or loopback hosts are not allowed.' };
  }

  const allowedHosts = new Set<string>(ALLOWED_REMOTE_IMAGE_HOSTS);
  for (const extra of getExtraConfiguredHosts()) {
    if (!isPrivateOrLoopbackHost(extra)) {
      allowedHosts.add(extra);
    }
  }

  if (!allowedHosts.has(host)) {
    return { ok: false, error: 'Image host is not in the allowed storage list.' };
  }

  // Restrict Cloudinary strictly to this site's cloud name & image/upload path
  if (host === 'res.cloudinary.com') {
    if (!parsed.pathname.startsWith(`/${CLOUDINARY_CLOUD_NAME}/image/upload/`)) {
      return { ok: false, error: 'Only Glow Living Decor Cloudinary images are allowed.' };
    }
  }

  // Restrict Firebase/GCS bucket endpoints strictly to this project's bucket when host is shared
  if (host === 'firebasestorage.googleapis.com') {
    const validBucketPrefix =
      parsed.pathname.startsWith(`/v0/b/${FIREBASE_STORAGE_BUCKET}/`) ||
      parsed.pathname.startsWith('/v0/b/gen-lang-client-0177027013.appspot.com/');
    if (!validBucketPrefix) {
      return { ok: false, error: 'Only Glow Living Decor storage bucket images are allowed.' };
    }
  }

  if (host === 'storage.googleapis.com') {
    const validBucketPrefix =
      parsed.pathname.startsWith(`/${FIREBASE_STORAGE_BUCKET}/`) ||
      parsed.pathname.startsWith('/gen-lang-client-0177027013.appspot.com/');
    if (!validBucketPrefix) {
      return { ok: false, error: 'Only Glow Living Decor storage bucket images are allowed.' };
    }
  }

  return { ok: true, kind: 'remote', url: parsed.toString() };
}

/**
 * Resolves the highest-quality original image URL for lightbox display and download.
 * Prefers explicit `data-original-src`, and strips inline resize/crop transformation
 * segments from Glow Living Decor Cloudinary URLs when no separate original is set.
 */
export function getOriginalImageUrl(src: string, dataOriginalSrc?: string | null): string {
  const candidate = (dataOriginalSrc || '').trim();
  const base = candidate || (src || '').trim();
  if (!base) return '';

  // Reject unsafe schemes
  const lower = base.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:')) {
    return '';
  }

  if (!base.startsWith('https://res.cloudinary.com/')) {
    return base;
  }

  try {
    const parsed = new URL(base);
    if (!parsed.pathname.startsWith(`/${CLOUDINARY_CLOUD_NAME}/image/upload/`)) {
      return base;
    }
    const prefix = `/${CLOUDINARY_CLOUD_NAME}/image/upload/`;
    const rest = parsed.pathname.slice(prefix.length);
    const segments = rest.split('/');
    // Remove leading transformation segments like "w_400,h_300,c_fill,q_auto" before version/publicId
    while (segments.length > 1) {
      const seg = segments[0];
      const isVersion = /^v\d+$/.test(seg);
      const looksLikeTransform =
        !isVersion &&
        /(^|,)(w_|h_|c_|q_|f_|dpr_|ar_|g_|fl_|e_|b_|r_|t_)/.test(seg);
      if (looksLikeTransform) {
        segments.shift();
      } else {
        break;
      }
    }
    parsed.pathname = `${prefix}${segments.join('/')}`;
    return parsed.toString();
  } catch {
    return base;
  }
}

export function slugifyFilenamePart(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function extensionFromMimeOrUrl(mimeType?: string, url?: string): 'jpg' | 'png' | 'webp' {
  const mime = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';

  const cleanUrl = (url || '').split('?')[0].split('#')[0].toLowerCase();
  if (cleanUrl.endsWith('.png')) return 'png';
  if (cleanUrl.endsWith('.webp')) return 'webp';
  return 'jpg';
}

export function buildDownloadFilename(options: {
  caption?: string;
  alt?: string;
  postTitle?: string;
  index?: number;
  mimeType?: string;
  url?: string;
}): string {
  const captionSlug = slugifyFilenamePart(options.caption || '');
  const altSlug = slugifyFilenamePart(options.alt || '');
  const titleSlug = slugifyFilenamePart(options.postTitle || '');

  const genericAlts = new Set(['image', 'editorial-image', 'photo', 'picture', 'img', 'featured-image']);
  let base = '';
  if (captionSlug) {
    base = captionSlug;
  } else if (altSlug && !genericAlts.has(altSlug)) {
    base = altSlug;
  } else if (titleSlug) {
    base = typeof options.index === 'number' && options.index >= 0
      ? `${titleSlug}-${options.index + 1}`
      : titleSlug;
  } else {
    base = 'image';
  }

  if (!base.startsWith('glowlivingdecor')) {
    base = `glowlivingdecor-${base}`;
  }

  const ext = extensionFromMimeOrUrl(options.mimeType, options.url);
  return `${base}.${ext}`;
}
