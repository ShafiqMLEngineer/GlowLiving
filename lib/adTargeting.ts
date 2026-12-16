import { AdPlacement, BannerAdItem } from '@/types/blog';

export interface AdTargetContext {
  targetType?: 'post' | 'page';
  targetId?: string;
}

/**
 * Determines whether a BannerAdItem is eligible to display on the current route.
 * - Global ads (`targetType` missing or `'global'`) match all pages/posts where `adsEnabled` is true.
 * - Targeted post/page ads only match when `context.targetType` and `context.targetId` explicitly match.
 */
export function doesAdMatchTarget(ad: BannerAdItem, context?: AdTargetContext): boolean {
  const scope = ad.targetType || 'global';
  if (scope === 'global') {
    return true;
  }
  if (!context?.targetType || !context?.targetId) {
    return false;
  }
  if (scope !== context.targetType) {
    return false;
  }
  const targetIds = Array.isArray(ad.targetIds) ? ad.targetIds : [];
  return targetIds.includes(context.targetId);
}

/**
 * Filters active banner ads for a given placement and optional post/page context.
 */
export function filterBannerAdsForSlot(
  bannerAds: BannerAdItem[] | undefined,
  slot: AdPlacement,
  context?: AdTargetContext,
  options?: { entityAdsEnabled?: boolean; globalAdsEnabled?: boolean }
): BannerAdItem[] {
  if (options?.globalAdsEnabled === false || options?.entityAdsEnabled === false) {
    return [];
  }
  return (bannerAds || []).filter((ad) => {
    if (!ad.enabled || !ad.code?.trim()) return false;
    if (ad.placement !== slot) return false;
    return doesAdMatchTarget(ad, context);
  });
}

/**
 * Normalizes a paragraph index for `between-paragraphs` placements (1..20, default 2).
 */
export function normalizeAdParagraphIndex(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 2;
  return Math.max(1, Math.min(20, Math.round(num)));
}

/**
 * Collects distinct requested paragraph indices for active `between-paragraphs` ads
 * matching the given post or page context.
 */
export function getBetweenParagraphIndices(
  bannerAds: BannerAdItem[] | undefined,
  context?: AdTargetContext,
  options?: { entityAdsEnabled?: boolean; globalAdsEnabled?: boolean }
): number[] {
  const matching = filterBannerAdsForSlot(bannerAds, 'between-paragraphs', context, options);
  const set = new Set<number>();
  for (const ad of matching) {
    set.add(normalizeAdParagraphIndex(ad.paragraphIndex));
  }
  return Array.from(set).sort((a, b) => a - b);
}
