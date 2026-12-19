import crypto from 'crypto';
import {
  extractAmazonAsin,
  getAmazonMarketplaceConfig,
  isAllowedAmazonHost,
  isAmazonShortHost,
  parseSafeAffiliateHttpUrl,
  parseSafeProductImageUrl,
} from '@/lib/affiliateProducts';

export type AmazonLookupStatus = 'fetched' | 'manual_required';

export interface AmazonProductLookupResult {
  url: string;
  status: AmazonLookupStatus;
  asin?: string;
  marketplace?: string;
  title?: string;
  imageUrl?: string;
  reason?: 'api_not_configured' | 'invalid_url' | 'non_amazon_host' | 'asin_not_found' | 'api_error';
  message?: string;
}

export interface PaapiCredentials {
  accessKey: string;
  secretKey: string;
  partnerTag: string;
  regionOverride?: string;
}

const PAAPI_SERVICE = 'ProductAdvertisingAPI';
const PAAPI_TARGET = 'com.amazon.paapi5.v1.ProductAdvertisingAPIv1.GetItems';
const PAAPI_PATH = '/paapi5/getitems';
const FETCH_TIMEOUT_MS = 6000;
const MAX_REDIRECT_HOPS = 4;

export function getPaapiCredentialsFromEnv(): PaapiCredentials | null {
  const accessKey = (process.env.AMAZON_PAAPI_ACCESS_KEY || '').trim();
  const secretKey = (process.env.AMAZON_PAAPI_SECRET_KEY || '').trim();
  const partnerTag = (process.env.AMAZON_PAAPI_PARTNER_TAG || '').trim();
  const regionOverride = (process.env.AMAZON_PAAPI_REGION || '').trim() || undefined;
  if (!accessKey || !secretKey || !partnerTag) {
    return null;
  }
  return { accessKey, secretKey, partnerTag, regionOverride };
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

export function buildPaapiSignedHeaders(params: {
  host: string;
  region: string;
  body: string;
  credentials: PaapiCredentials;
  now?: Date;
}): Record<string, string> {
  const now = params.now || new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const contentType = 'application/json; charset=utf-8';
  const contentEncoding = 'amz-1.0';

  const canonicalHeaders =
    `content-encoding:${contentEncoding}\n` +
    `content-type:${contentType}\n` +
    `host:${params.host}\n` +
    `x-amz-date:${amzDate}\n` +
    `x-amz-target:${PAAPI_TARGET}\n`;

  const signedHeaders = 'content-encoding;content-type;host;x-amz-date;x-amz-target';
  const payloadHash = sha256Hex(params.body);

  const canonicalRequest = [
    'POST',
    PAAPI_PATH,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/${PAAPI_SERVICE}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.credentials.secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, PAAPI_SERVICE);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${params.credentials.accessKey}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    'content-encoding': contentEncoding,
    'content-type': contentType,
    host: params.host,
    'x-amz-date': amzDate,
    'x-amz-target': PAAPI_TARGET,
    Authorization: authorization,
  };
}

/**
 * Resolves only allowlisted Amazon short-link HTTP HEAD redirects to obtain
 * the canonical Amazon URL/ASIN. Never downloads or scrapes HTML bodies.
 */
async function resolveAmazonShortLinkLocation(
  initialUrl: URL,
  fetchImpl: typeof fetch
): Promise<URL> {
  let current = initialUrl;

  for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop += 1) {
    if (!isAmazonShortHost(current.hostname)) {
      return current;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetchImpl(current.toString(), {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: { Accept: '*/*' },
      });

      const location = res.headers.get('location');
      if (!location) return current;

      const resolved = new URL(location, current.toString());
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
        return current;
      }
      if (!isAllowedAmazonHost(resolved.hostname)) {
        return current;
      }
      const safe = parseSafeAffiliateHttpUrl(resolved.toString());
      if (!safe) return current;
      current = safe;
    } catch {
      return current;
    } finally {
      clearTimeout(timer);
    }
  }

  return current;
}

interface PaapiItemResponse {
  ItemsResult?: {
    Items?: Array<{
      ASIN?: string;
      ItemInfo?: { Title?: { DisplayValue?: string } };
      Images?: {
        Primary?: {
          Large?: { URL?: string };
          Medium?: { URL?: string };
        };
      };
    }>;
  };
  Errors?: Array<{ Code?: string; Message?: string }>;
}

async function fetchPaapiItemsBatch(params: {
  paapiHost: string;
  region: string;
  marketplaceDomain: string;
  asins: string[];
  credentials: PaapiCredentials;
  fetchImpl: typeof fetch;
}): Promise<{
  itemsByAsin: Map<string, { title?: string; imageUrl?: string }>;
  errorMessage?: string;
}> {
  const bodyObj = {
    ItemIds: params.asins.slice(0, 10),
    Resources: ['ItemInfo.Title', 'Images.Primary.Large', 'Images.Primary.Medium'],
    PartnerTag: params.credentials.partnerTag,
    PartnerType: 'Associates',
    Marketplace: params.marketplaceDomain,
  };
  const body = JSON.stringify(bodyObj);
  const headers = buildPaapiSignedHeaders({
    host: params.paapiHost,
    region: params.region,
    body,
    credentials: params.credentials,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await params.fetchImpl(`https://${params.paapiHost}${PAAPI_PATH}`, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });

    const itemsByAsin = new Map<string, { title?: string; imageUrl?: string }>();
    if (!res.ok) {
      return {
        itemsByAsin,
        errorMessage: `Amazon Product Advertising API returned HTTP ${res.status}. You can enter the title and original Amazon image URL manually below.`,
      };
    }

    const data = (await res.json()) as PaapiItemResponse;
    for (const item of data.ItemsResult?.Items || []) {
      const asin = (item.ASIN || '').toUpperCase();
      if (!asin) continue;
      const title = item.ItemInfo?.Title?.DisplayValue?.trim() || undefined;
      const rawImage =
        item.Images?.Primary?.Large?.URL || item.Images?.Primary?.Medium?.URL || undefined;
      const imageUrl = parseSafeProductImageUrl(rawImage);
      itemsByAsin.set(asin, { title, imageUrl });
    }

    const firstError = data.Errors?.[0]?.Message;
    return {
      itemsByAsin,
      errorMessage: firstError
        ? `Amazon API notice: ${firstError}`
        : undefined,
    };
  } catch {
    return {
      itemsByAsin: new Map(),
      errorMessage:
        'Could not reach Amazon Product Advertising API right now. Enter the title and original Amazon image URL manually below.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupAmazonProducts(
  urls: string[],
  options?: {
    credentials?: PaapiCredentials | null;
    fetchImpl?: typeof fetch;
  }
): Promise<{
  apiConfigured: boolean;
  results: AmazonProductLookupResult[];
}> {
  const credentials =
    options && 'credentials' in options ? options.credentials ?? null : getPaapiCredentialsFromEnv();
  const fetchImpl = options?.fetchImpl || fetch;

  const staged: Array<{
    originalUrl: string;
    result?: AmazonProductLookupResult;
    asin?: string;
    marketplace?: string;
  }> = [];

  for (const rawUrl of urls) {
    const trimmed = (rawUrl || '').trim();
    const parsed = parseSafeAffiliateHttpUrl(trimmed);
    if (!parsed) {
      staged.push({
        originalUrl: trimmed,
        result: {
          url: trimmed,
          status: 'manual_required',
          reason: 'invalid_url',
          message: 'Enter a valid http:// or https:// Amazon affiliate URL.',
        },
      });
      continue;
    }

    if (!isAllowedAmazonHost(parsed.hostname)) {
      staged.push({
        originalUrl: trimmed,
        result: {
          url: trimmed,
          status: 'manual_required',
          reason: 'non_amazon_host',
          message:
            'This URL is not a recognized Amazon domain. You can still add the product title and image URL manually below.',
        },
      });
      continue;
    }

    let resolvedUrl = parsed;
    if (isAmazonShortHost(parsed.hostname) && credentials) {
      resolvedUrl = await resolveAmazonShortLinkLocation(parsed, fetchImpl);
    }

    const { asin, marketplace } = extractAmazonAsin(resolvedUrl);
    if (!credentials) {
      staged.push({
        originalUrl: trimmed,
        asin,
        marketplace,
        result: {
          url: trimmed,
          status: 'manual_required',
          asin,
          marketplace,
          reason: 'api_not_configured',
          message:
            'Amazon Product Advertising API credentials are not configured on the server yet. Add AMAZON_PAAPI_ACCESS_KEY, AMAZON_PAAPI_SECRET_KEY, and AMAZON_PAAPI_PARTNER_TAG, or supply the product title and original Amazon image URL below.',
        },
      });
      continue;
    }

    if (!asin || !marketplace) {
      staged.push({
        originalUrl: trimmed,
        asin,
        marketplace,
        result: {
          url: trimmed,
          status: 'manual_required',
          asin,
          marketplace,
          reason: 'asin_not_found',
          message:
            'Could not determine the Amazon product ID (ASIN) from this link without scraping. Paste the full product link or enter the title and original Amazon image URL manually below.',
        },
      });
      continue;
    }

    staged.push({ originalUrl: trimmed, asin, marketplace });
  }

  if (credentials) {
    // Group pending ASIN lookups by marketplace
    const byMarketplace = new Map<string, string[]>();
    for (const entry of staged) {
      if (entry.result || !entry.asin || !entry.marketplace) continue;
      const list = byMarketplace.get(entry.marketplace) || [];
      if (!list.includes(entry.asin)) list.push(entry.asin);
      byMarketplace.set(entry.marketplace, list);
    }

    const fetchedByKey = new Map<string, { title?: string; imageUrl?: string }>();
    const errorByMarketplace = new Map<string, string>();

    for (const [marketplace, asins] of byMarketplace.entries()) {
      const config = getAmazonMarketplaceConfig(marketplace);
      if (!config) continue;

      for (let i = 0; i < asins.length; i += 10) {
        const chunk = asins.slice(i, i + 10);
        const batch = await fetchPaapiItemsBatch({
          paapiHost: config.paapiHost,
          region: credentials.regionOverride || config.region,
          marketplaceDomain: config.domain,
          asins: chunk,
          credentials,
          fetchImpl,
        });
        for (const [asin, meta] of batch.itemsByAsin.entries()) {
          fetchedByKey.set(`${marketplace}:${asin}`, meta);
        }
        if (batch.errorMessage && !errorByMarketplace.has(marketplace)) {
          errorByMarketplace.set(marketplace, batch.errorMessage);
        }
      }
    }

    for (const entry of staged) {
      if (entry.result) continue;
      const key = `${entry.marketplace}:${entry.asin}`;
      const found = fetchedByKey.get(key);
      if (found && (found.title || found.imageUrl)) {
        entry.result = {
          url: entry.originalUrl,
          status: 'fetched',
          asin: entry.asin,
          marketplace: entry.marketplace,
          title: found.title,
          imageUrl: found.imageUrl,
        };
      } else {
        entry.result = {
          url: entry.originalUrl,
          status: 'manual_required',
          asin: entry.asin,
          marketplace: entry.marketplace,
          reason: 'api_error',
          message:
            errorByMarketplace.get(entry.marketplace || '') ||
            'Product details were not returned by Amazon Product Advertising API. Enter the product title and original Amazon image URL manually below.',
        };
      }
    }
  }

  return {
    apiConfigured: Boolean(credentials),
    results: staged.map((s) => s.result!),
  };
}
