import type { AffiliateProductItem } from '@/types/blog';

export const MAX_AFFILIATE_PRODUCTS = 30;
export const MAX_AFFILIATE_URL_LENGTH = 2000;
export const MAX_AFFILIATE_TITLE_LENGTH = 240;
export const MAX_AFFILIATE_IMAGE_URL_LENGTH = 2000;
export const MAX_AFFILIATE_ASIN_LENGTH = 20;
export const MAX_AFFILIATE_MARKETPLACE_LENGTH = 64;
export const MAX_AFFILIATE_ID_LENGTH = 80;

export interface AmazonMarketplaceConfig {
  domain: string;
  paapiHost: string;
  region: string;
}

export const AMAZON_MARKETPLACES: Record<string, AmazonMarketplaceConfig> = {
  'amazon.com': { domain: 'www.amazon.com', paapiHost: 'webservices.amazon.com', region: 'us-east-1' },
  'amazon.ca': { domain: 'www.amazon.ca', paapiHost: 'webservices.amazon.ca', region: 'us-east-1' },
  'amazon.com.mx': { domain: 'www.amazon.com.mx', paapiHost: 'webservices.amazon.com.mx', region: 'us-east-1' },
  'amazon.com.br': { domain: 'www.amazon.com.br', paapiHost: 'webservices.amazon.com.br', region: 'us-east-1' },
  'amazon.co.uk': { domain: 'www.amazon.co.uk', paapiHost: 'webservices.amazon.co.uk', region: 'eu-west-1' },
  'amazon.de': { domain: 'www.amazon.de', paapiHost: 'webservices.amazon.de', region: 'eu-west-1' },
  'amazon.fr': { domain: 'www.amazon.fr', paapiHost: 'webservices.amazon.fr', region: 'eu-west-1' },
  'amazon.it': { domain: 'www.amazon.it', paapiHost: 'webservices.amazon.it', region: 'eu-west-1' },
  'amazon.es': { domain: 'www.amazon.es', paapiHost: 'webservices.amazon.es', region: 'eu-west-1' },
  'amazon.nl': { domain: 'www.amazon.nl', paapiHost: 'webservices.amazon.nl', region: 'eu-west-1' },
  'amazon.se': { domain: 'www.amazon.se', paapiHost: 'webservices.amazon.se', region: 'eu-west-1' },
  'amazon.pl': { domain: 'www.amazon.pl', paapiHost: 'webservices.amazon.pl', region: 'eu-west-1' },
  'amazon.com.tr': { domain: 'www.amazon.com.tr', paapiHost: 'webservices.amazon.com.tr', region: 'eu-west-1' },
  'amazon.ae': { domain: 'www.amazon.ae', paapiHost: 'webservices.amazon.ae', region: 'eu-west-1' },
  'amazon.sa': { domain: 'www.amazon.sa', paapiHost: 'webservices.amazon.sa', region: 'eu-west-1' },
  'amazon.in': { domain: 'www.amazon.in', paapiHost: 'webservices.amazon.in', region: 'eu-west-1' },
  'amazon.co.jp': { domain: 'www.amazon.co.jp', paapiHost: 'webservices.amazon.co.jp', region: 'us-west-2' },
  'amazon.com.au': { domain: 'www.amazon.com.au', paapiHost: 'webservices.amazon.com.au', region: 'us-west-2' },
  'amazon.sg': { domain: 'www.amazon.sg', paapiHost: 'webservices.amazon.sg', region: 'us-west-2' },
};

const AMAZON_SHORT_HOSTS = new Set(['amzn.to', 'amzn.com', 'a.co', 'link.amazon']);

const PRIVATE_HOST_REGEX =
  /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|169\.254\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[?::1\]?|\[?fe80:|\[?fc00:|\[?fd[0-9a-f]{2}:)/i;

const ASIN_PATTERNS: RegExp[] = [
  /\/(?:dp|gp\/product|gp\/aw\/d|gp\/offer-listing|product|exec\/obidos\/ASIN)\/([A-Z0-9]{10})(?=[/?#]|$)/i,
  /\/d\/([A-Z0-9]{10})(?=[/?#]|$)/i,
];

export function normalizeAffiliateHost(hostname: string): string {
  return (hostname || '').toLowerCase().replace(/^(www|m|smile)\./, '');
}

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const clean = (hostname || '').trim().toLowerCase();
  if (!clean) return true;
  return PRIVATE_HOST_REGEX.test(clean);
}

export function parseSafeAffiliateHttpUrl(raw: string): URL | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length > MAX_AFFILIATE_URL_LENGTH) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseSafeProductImageUrl(raw?: string): string | undefined {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length > MAX_AFFILIATE_IMAGE_URL_LENGTH) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined;
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return undefined;
    }
    return trimmed;
  } catch {
    return undefined;
  }
}

export function isAmazonShortHost(hostname: string): boolean {
  return AMAZON_SHORT_HOSTS.has(normalizeAffiliateHost(hostname));
}

export function getAmazonMarketplaceConfig(hostname: string): AmazonMarketplaceConfig | null {
  const clean = normalizeAffiliateHost(hostname);
  return AMAZON_MARKETPLACES[clean] || null;
}

export function isAllowedAmazonHost(hostname: string): boolean {
  const clean = normalizeAffiliateHost(hostname);
  return AMAZON_SHORT_HOSTS.has(clean) || clean in AMAZON_MARKETPLACES;
}

export function extractAmazonAsin(url: URL): { asin?: string; marketplace?: string } {
  const cleanHost = normalizeAffiliateHost(url.hostname);
  const marketplace = cleanHost in AMAZON_MARKETPLACES ? cleanHost : undefined;

  for (const pattern of ASIN_PATTERNS) {
    const match = pattern.exec(url.pathname);
    if (match?.[1]) {
      return { asin: match[1].toUpperCase(), marketplace };
    }
  }

  const queryAsin = (url.searchParams.get('asin') || '').trim();
  if (/^[A-Z0-9]{10}$/i.test(queryAsin)) {
    return { asin: queryAsin.toUpperCase(), marketplace };
  }

  return { marketplace };
}

export function normalizeAffiliateUrlDedupKey(parsed: URL): string {
  const cleanPath = parsed.pathname.replace(/\/+$/, '') || '';
  return `${parsed.origin.toLowerCase()}${cleanPath}${parsed.search}`;
}

export function buildAffiliateProductId(url: string, index = 0): string {
  let hash = 5381;
  for (let i = 0; i < url.length; i += 1) {
    hash = ((hash << 5) + hash) ^ url.charCodeAt(i);
  }
  const suffix = (hash >>> 0).toString(36);
  return `aff_${suffix}_${index + 1}`.slice(0, MAX_AFFILIATE_ID_LENGTH);
}

/**
 * Parses a multiline textarea into unique, valid http(s) URLs while keeping
 * original affiliate URLs and tracking query parameters completely verbatim.
 */
export function parseAffiliateLinkLines(input: string): string[] {
  if (!input || typeof input !== 'string') return [];
  const lines = input.split(/\r?\n/);
  const seen = new Set<string>();
  const urls: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const parsed = parseSafeAffiliateHttpUrl(trimmed);
    if (!parsed) continue;
    const key = normalizeAffiliateUrlDedupKey(parsed);
    if (seen.has(key)) continue;
    seen.add(key);
    urls.push(trimmed);
    if (urls.length >= MAX_AFFILIATE_PRODUCTS) break;
  }

  return urls;
}

/**
 * Defensively normalizes an array of affiliate product entries for editor state,
 * draft autosave, Firestore persistence, API routes, and published rendering.
 */
export function normalizeAffiliateProducts(input: unknown): AffiliateProductItem[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: AffiliateProductItem[] = [];

  for (let i = 0; i < input.length; i += 1) {
    const raw = input[i];
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const rawUrl = typeof rec.url === 'string' ? rec.url.trim() : '';
    const parsed = parseSafeAffiliateHttpUrl(rawUrl);
    if (!parsed) continue;

    const dedupKey = normalizeAffiliateUrlDedupKey(parsed);
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const rawId = typeof rec.id === 'string' ? rec.id.trim().replace(/[^a-zA-Z0-9_\-]/g, '_') : '';
    const id = (rawId || buildAffiliateProductId(rawUrl, out.length)).slice(0, MAX_AFFILIATE_ID_LENGTH);

    const title =
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim().slice(0, MAX_AFFILIATE_TITLE_LENGTH)
        : undefined;

    const imageUrl =
      typeof rec.imageUrl === 'string' ? parseSafeProductImageUrl(rec.imageUrl) : undefined;

    const parsedMeta = extractAmazonAsin(parsed);
    const rawAsin = typeof rec.asin === 'string' ? rec.asin.trim().toUpperCase() : '';
    const asin = /^[A-Z0-9]{10}$/.test(rawAsin)
      ? rawAsin
      : parsedMeta.asin;

    const rawMarketplace =
      typeof rec.marketplace === 'string' ? normalizeAffiliateHost(rec.marketplace) : '';
    const marketplace =
      rawMarketplace && rawMarketplace in AMAZON_MARKETPLACES
        ? rawMarketplace
        : parsedMeta.marketplace;

    const item: AffiliateProductItem = { id, url: rawUrl };
    if (title) item.title = title;
    if (imageUrl) item.imageUrl = imageUrl;
    if (asin) item.asin = asin.slice(0, MAX_AFFILIATE_ASIN_LENGTH);
    if (marketplace) item.marketplace = marketplace.slice(0, MAX_AFFILIATE_MARKETPLACE_LENGTH);

    out.push(item);
    if (out.length >= MAX_AFFILIATE_PRODUCTS) break;
  }

  return out;
}

export function reorderAffiliateProducts(
  items: AffiliateProductItem[],
  fromIndex: number,
  toIndex: number
): AffiliateProductItem[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function mergeAffiliateUrlsIntoList(
  existing: AffiliateProductItem[],
  pastedUrls: string[]
): { items: AffiliateProductItem[]; addedUrls: string[] } {
  const normalizedExisting = normalizeAffiliateProducts(existing);
  const seen = new Set<string>();
  for (const item of normalizedExisting) {
    const parsed = parseSafeAffiliateHttpUrl(item.url);
    if (parsed) seen.add(normalizeAffiliateUrlDedupKey(parsed));
  }

  const next = [...normalizedExisting];
  const addedUrls: string[] = [];

  for (const rawUrl of pastedUrls) {
    if (next.length >= MAX_AFFILIATE_PRODUCTS) break;
    const trimmed = (rawUrl || '').trim();
    const parsed = parseSafeAffiliateHttpUrl(trimmed);
    if (!parsed) continue;
    const key = normalizeAffiliateUrlDedupKey(parsed);
    if (seen.has(key)) continue;
    seen.add(key);

    const meta = extractAmazonAsin(parsed);
    const entry: AffiliateProductItem = {
      id: buildAffiliateProductId(trimmed, next.length),
      url: trimmed,
    };
    if (meta.asin) entry.asin = meta.asin;
    if (meta.marketplace) entry.marketplace = meta.marketplace;
    next.push(entry);
    addedUrls.push(trimmed);
  }

  return { items: next, addedUrls };
}

export function getDisplayTitleForAffiliateProduct(product: AffiliateProductItem): string {
  if (product.title && product.title.trim()) return product.title.trim();
  if (product.asin) return `Amazon Product (${product.asin})`;
  return 'Amazon Product';
}
