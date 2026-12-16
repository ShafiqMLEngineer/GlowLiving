import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAndProcessAdCode } from './adSanitizer';
import {
  doesAdMatchTarget,
  filterBannerAdsForSlot,
  getBetweenParagraphIndices,
  normalizeAdParagraphIndex,
} from './adTargeting';
import { BannerAdItem } from '@/types/blog';

const sampleAds: BannerAdItem[] = [
  {
    id: 'ad-global-header',
    name: 'Global Header',
    placement: 'header',
    code: '<div><a href="https://example.com"><img src="/images/a.jpg" alt="ad" /></a></div>',
    enabled: true,
    updatedAt: '2026-12-01',
  },
  {
    id: 'ad-post-1-before',
    name: 'Post 1 Before Content',
    placement: 'before-content',
    code: '<div>Post 1 Top Offer</div>',
    enabled: true,
    updatedAt: '2026-12-01',
    targetType: 'post',
    targetIds: ['post-1'],
  },
  {
    id: 'ad-post-1-p3',
    name: 'Post 1 After P3',
    placement: 'between-paragraphs',
    code: '<div>Post 1 P3</div>',
    enabled: true,
    updatedAt: '2026-12-01',
    targetType: 'post',
    targetIds: ['post-1'],
    paragraphIndex: 3,
  },
  {
    id: 'ad-about-after',
    name: 'About Page Bottom Ad',
    placement: 'after-content',
    code: '<div>About Bottom</div>',
    enabled: true,
    updatedAt: '2026-12-01',
    targetType: 'page',
    targetIds: ['page-about'],
  },
  {
    id: 'ad-disabled',
    name: 'Disabled Unit',
    placement: 'sidebar',
    code: '<div>Hidden</div>',
    enabled: false,
    updatedAt: '2026-12-01',
  },
];

test('doesAdMatchTarget isolates post-specific and page-specific ads from other routes', () => {
  const globalAd = sampleAds[0];
  const post1Ad = sampleAds[1];
  const aboutAd = sampleAds[3];

  assert.equal(doesAdMatchTarget(globalAd), true);
  assert.equal(doesAdMatchTarget(globalAd, { targetType: 'post', targetId: 'post-2' }), true);

  assert.equal(doesAdMatchTarget(post1Ad), false);
  assert.equal(doesAdMatchTarget(post1Ad, { targetType: 'post', targetId: 'post-1' }), true);
  assert.equal(doesAdMatchTarget(post1Ad, { targetType: 'post', targetId: 'post-2' }), false);
  assert.equal(doesAdMatchTarget(post1Ad, { targetType: 'page', targetId: 'post-1' }), false);

  assert.equal(doesAdMatchTarget(aboutAd, { targetType: 'page', targetId: 'page-about' }), true);
  assert.equal(doesAdMatchTarget(aboutAd, { targetType: 'page', targetId: 'page-contact' }), false);
});

test('filterBannerAdsForSlot respects global toggle, per-entity toggle, placement, and enabled state', () => {
  const post1Header = filterBannerAdsForSlot(sampleAds, 'header', {
    targetType: 'post',
    targetId: 'post-1',
  });
  assert.equal(post1Header.length, 1);

  const post1Before = filterBannerAdsForSlot(sampleAds, 'before-content', {
    targetType: 'post',
    targetId: 'post-1',
  });
  assert.equal(post1Before.length, 1);

  const post2Before = filterBannerAdsForSlot(sampleAds, 'before-content', {
    targetType: 'post',
    targetId: 'post-2',
  });
  assert.equal(post2Before.length, 0);

  const pausedGlobally = filterBannerAdsForSlot(
    sampleAds,
    'before-content',
    { targetType: 'post', targetId: 'post-1' },
    { globalAdsEnabled: false }
  );
  assert.equal(pausedGlobally.length, 0);

  const disabledOnEntity = filterBannerAdsForSlot(
    sampleAds,
    'header',
    { targetType: 'post', targetId: 'post-1' },
    { entityAdsEnabled: false }
  );
  assert.equal(disabledOnEntity.length, 0);
});

test('getBetweenParagraphIndices returns sorted valid indices for active targeted paragraph ads', () => {
  assert.equal(normalizeAdParagraphIndex(undefined), 2);
  assert.equal(normalizeAdParagraphIndex(99), 20);
  assert.equal(normalizeAdParagraphIndex(0), 1);

  assert.deepEqual(
    getBetweenParagraphIndices(sampleAds, { targetType: 'post', targetId: 'post-1' }),
    [3]
  );
  assert.deepEqual(
    getBetweenParagraphIndices(sampleAds, { targetType: 'post', targetId: 'post-2' }),
    []
  );
});

test('validateAndProcessAdCode accepts Google AdSense and Adsterra snippets in sandboxed mode', () => {
  const adsense = `
    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1234567890123456" crossorigin="anonymous"></script>
    <ins class="adsbygoogle" style="display:block" data-ad-client="ca-pub-1234567890123456" data-ad-slot="1234567890" data-ad-format="auto" data-full-width-responsive="true"></ins>
    <script>(adsbygoogle = window.adsbygoogle || []).push({});</script>
  `;
  const res = validateAndProcessAdCode(adsense);
  assert.equal(res.valid, true);
  assert.equal(res.mode, 'sandboxed');
});
