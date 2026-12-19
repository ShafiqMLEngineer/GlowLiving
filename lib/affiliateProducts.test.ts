import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractAmazonAsin,
  isAllowedAmazonHost,
  mergeAffiliateUrlsIntoList,
  normalizeAffiliateProducts,
  parseAffiliateLinkLines,
  reorderAffiliateProducts,
} from './affiliateProducts';
import { buildPaapiSignedHeaders, lookupAmazonProducts } from './amazonPaapi';
import {
  applyDraftSnapshotToPost,
  computeDraftFingerprint,
  extractDraftSnapshot,
} from './draftAutosave';

test('parseAffiliateLinkLines preserves tracking params, deduplicates, and blocks unsafe URLs', () => {
  const input = [
    'https://www.amazon.com/dp/B09XYZ1234?tag=glow-20&linkCode=ll1',
    '   ',
    'https://www.amazon.com/dp/B09XYZ1234?tag=glow-20&linkCode=ll1',
    'https://www.amazon.co.uk/gp/product/B08ABC5678?tag=glowuk-21',
    'javascript:alert(1)',
    'http://127.0.0.1:8080/internal',
    'http://localhost/secret',
    'http://169.254.169.254/latest/meta-data',
    'mailto:admin@example.com',
    'https://amzn.to/3AbCdEf',
  ].join('\n');

  const urls = parseAffiliateLinkLines(input);
  assert.deepEqual(urls, [
    'https://www.amazon.com/dp/B09XYZ1234?tag=glow-20&linkCode=ll1',
    'https://www.amazon.co.uk/gp/product/B08ABC5678?tag=glowuk-21',
    'https://amzn.to/3AbCdEf',
  ]);
});

test('extractAmazonAsin parses standard Amazon retail paths and marketplaces', () => {
  assert.deepEqual(extractAmazonAsin(new URL('https://www.amazon.com/Ceramic-Lamp/dp/B09XYZ1234/ref=sr_1_1?tag=abc-20')), {
    asin: 'B09XYZ1234',
    marketplace: 'amazon.com',
  });
  assert.deepEqual(extractAmazonAsin(new URL('https://www.amazon.co.uk/gp/product/B08ABC5678?tag=uk-21')), {
    asin: 'B08ABC5678',
    marketplace: 'amazon.co.uk',
  });
  assert.deepEqual(extractAmazonAsin(new URL('https://m.amazon.de/gp/aw/d/B07DEF9012')), {
    asin: 'B07DEF9012',
    marketplace: 'amazon.de',
  });
  assert.equal(isAllowedAmazonHost('www.amazon.com'), true);
  assert.equal(isAllowedAmazonHost('amzn.to'), true);
  assert.equal(isAllowedAmazonHost('link.amazon'), true);
  assert.equal(isAllowedAmazonHost('evil-amazon.com'), false);
  assert.equal(isAllowedAmazonHost('127.0.0.1'), false);
});

test('normalizeAffiliateProducts enforces max count, safe image URLs, and deduplication', () => {
  const input = [
    {
      id: 'item-1',
      url: 'https://www.amazon.com/dp/B09XYZ1234?tag=glow-20',
      title: '  Warm Ceramic Table Lamp  ',
      imageUrl: 'https://m.media-amazon.com/images/I/61sample._AC_SL1500_.jpg',
    },
    {
      id: 'item-dup',
      url: 'https://www.amazon.com/dp/B09XYZ1234?tag=glow-20',
      title: 'Duplicate',
    },
    {
      id: 'item-bad-img',
      url: 'https://www.amazon.com/dp/B08ABC5678?tag=glow-20',
      title: 'Safe Product With Bad Image',
      imageUrl: 'javascript:alert(1)',
    },
    ...Array.from({ length: 40 }, (_, i) => ({
      id: `bulk-${i}`,
      url: `https://www.amazon.com/dp/B000000${String(i).padStart(3, '0')}`,
    })),
  ];

  const normalized = normalizeAffiliateProducts(input);
  assert.equal(normalized.length, 30);
  assert.equal(normalized[0].title, 'Warm Ceramic Table Lamp');
  assert.equal(
    normalized[0].imageUrl,
    'https://m.media-amazon.com/images/I/61sample._AC_SL1500_.jpg'
  );
  assert.equal(normalized[0].asin, 'B09XYZ1234');
  assert.equal(normalized[1].title, 'Safe Product With Bad Image');
  assert.equal(normalized[1].imageUrl, undefined);
});

test('mergeAffiliateUrlsIntoList and reorderAffiliateProducts update items cleanly', () => {
  const { items, addedUrls } = mergeAffiliateUrlsIntoList(
    [{ id: 'p1', url: 'https://www.amazon.com/dp/B000000001?tag=glow-20', title: 'First' }],
    [
      'https://www.amazon.com/dp/B000000001?tag=glow-20',
      'https://www.amazon.com/dp/B000000002?tag=glow-20',
      'https://www.amazon.com/dp/B000000003?tag=glow-20',
    ]
  );

  assert.equal(items.length, 3);
  assert.equal(addedUrls.length, 2);

  const moved = reorderAffiliateProducts(items, 2, 0);
  assert.equal(moved[0].asin, 'B000000003');
  assert.equal(moved[1].asin, 'B000000001');
  assert.equal(moved[2].asin, 'B000000002');
});

test('lookupAmazonProducts returns clear manual fallback when PA-API credentials are absent', async () => {
  const url = 'https://www.amazon.com/dp/B09XYZ1234?tag=glow-20';
  let calledFetch = false;
  const result = await lookupAmazonProducts([url], {
    credentials: null,
    fetchImpl: async () => {
      calledFetch = true;
      throw new Error('Should not fetch when unconfigured');
    },
  });

  assert.equal(calledFetch, false);
  assert.equal(result.apiConfigured, false);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].status, 'manual_required');
  assert.equal(result.results[0].reason, 'api_not_configured');
  assert.equal(result.results[0].url, url);
  assert.equal(result.results[0].asin, 'B09XYZ1234');
  assert.equal(result.results[0].imageUrl, undefined);
});

test('lookupAmazonProducts uses signed PA-API 5.0 GetItems and resolves only allowlisted Amazon short-link HEAD redirects', async () => {
  const requests: Array<{ url: string; method: string; auth?: string; body?: string }> = [];
  const credentials = {
    accessKey: 'TESTACCESSKEY',
    secretKey: 'TESTSECRETKEY',
    partnerTag: 'glowdecor-20',
  };

  const sampleHeaders = buildPaapiSignedHeaders({
    host: 'webservices.amazon.com',
    region: 'us-east-1',
    body: '{"ItemIds":["B09XYZ1234"]}',
    credentials,
    now: new Date('2026-12-19T12:00:00.000Z'),
  });
  assert.ok(sampleHeaders.Authorization.startsWith('AWS4-HMAC-SHA256 Credential=TESTACCESSKEY/20261219/us-east-1/ProductAdvertisingAPI/aws4_request'));

  const result = await lookupAmazonProducts(
    ['https://amzn.to/shortLamp?utm_source=blog', 'https://amzn.to/evilRedirect'],
    {
      credentials,
      fetchImpl: async (input, init) => {
        const urlStr = String(input);
        const method = init?.method || 'GET';
        const headerMap = (init?.headers || {}) as Record<string, string>;
        requests.push({
          url: urlStr,
          method,
          auth: headerMap.Authorization,
          body: typeof init?.body === 'string' ? init.body : undefined,
        });

        if (method === 'HEAD' && urlStr.includes('shortLamp')) {
          return new Response(null, {
            status: 301,
            headers: { location: 'https://www.amazon.com/dp/B09XYZ1234?tag=glowdecor-20' },
          });
        }
        if (method === 'HEAD' && urlStr.includes('evilRedirect')) {
          return new Response(null, {
            status: 302,
            headers: { location: 'http://169.254.169.254/latest/meta-data/' },
          });
        }
        if (urlStr === 'https://webservices.amazon.com/paapi5/getitems') {
          return new Response(
            JSON.stringify({
              ItemsResult: {
                Items: [
                  {
                    ASIN: 'B09XYZ1234',
                    ItemInfo: { Title: { DisplayValue: 'Official Amazon Lamp' } },
                    Images: {
                      Primary: {
                        Large: {
                          URL: 'https://m.media-amazon.com/images/I/61official._AC_SL1500_.jpg',
                        },
                      },
                    },
                  },
                ],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('Not Found', { status: 404 });
      },
    }
  );

  assert.equal(result.apiConfigured, true);
  assert.equal(result.results[0].status, 'fetched');
  assert.equal(result.results[0].url, 'https://amzn.to/shortLamp?utm_source=blog');
  assert.equal(result.results[0].title, 'Official Amazon Lamp');
  assert.equal(
    result.results[0].imageUrl,
    'https://m.media-amazon.com/images/I/61official._AC_SL1500_.jpg'
  );
  assert.equal(result.results[1].status, 'manual_required');
  assert.equal(result.results[1].reason, 'asin_not_found');

  // Ensure non-Amazon redirect target was never fetched
  assert.equal(requests.some((r) => r.url.includes('169.254.169.254')), false);
  const paapiCall = requests.find((r) => r.url.includes('/paapi5/getitems'));
  assert.ok(paapiCall?.auth?.startsWith('AWS4-HMAC-SHA256 '));
});

test('draftAutosave preserves affiliateProducts and updates fingerprint on changes', () => {
  const basePost = {
    title: 'Lamp Guide',
    content: '<p>Cozy lighting ideas.</p>',
  };
  const emptySnap = extractDraftSnapshot(basePost);
  const withProductsSnap = extractDraftSnapshot({
    ...basePost,
    affiliateProducts: [
      {
        id: 'aff-1',
        url: 'https://www.amazon.com/dp/B09XYZ1234?tag=glow-20',
        title: 'Ribbed Lamp',
        imageUrl: 'https://m.media-amazon.com/images/I/61lamp.jpg',
      },
    ],
  });

  assert.notEqual(
    computeDraftFingerprint(emptySnap),
    computeDraftFingerprint(withProductsSnap)
  );

  const applied = applyDraftSnapshotToPost(withProductsSnap, basePost);
  assert.equal(applied.post.affiliateProducts?.length, 1);
  assert.equal(applied.post.affiliateProducts?.[0].title, 'Ribbed Lamp');

  const cleared = applyDraftSnapshotToPost(emptySnap, applied.post);
  assert.equal('affiliateProducts' in cleared.post, false);
});
