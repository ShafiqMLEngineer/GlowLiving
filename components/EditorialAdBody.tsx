import React from 'react';
import AdSlot from '@/components/AdSlot';
import { filterBannerAdsForSlot, getBetweenParagraphIndices } from '@/lib/adTargeting';
import { getResponsiveAlignmentAttrs, ResponsiveTextAlignment } from '@/lib/editorUtils';
import { splitEditorialHtmlForAds } from '@/lib/sanitize';
import { BannerAdItem } from '@/types/blog';

interface EditorialAdBodyProps {
  html: string;
  bannerAds?: BannerAdItem[];
  inArticleAdCode?: string;
  adsEnabled: boolean;
  targetType: 'post' | 'page';
  targetId: string;
  responsiveAlignment?: ResponsiveTextAlignment;
}

export default function EditorialAdBody({
  html,
  bannerAds,
  inArticleAdCode = '',
  adsEnabled,
  targetType,
  targetId,
  responsiveAlignment,
}: EditorialAdBodyProps) {
  const context = { targetType, targetId };
  const alignmentAttrs = getResponsiveAlignmentAttrs(responsiveAlignment);

  const hasMiddleTargetedOrInArticle =
    adsEnabled &&
    (filterBannerAdsForSlot(bannerAds, 'middle-content', context).length > 0 ||
      (targetType === 'post' &&
        (filterBannerAdsForSlot(bannerAds, 'in-article', context).length > 0 ||
          inArticleAdCode.trim().length > 0)));

  const paragraphIndices = adsEnabled
    ? getBetweenParagraphIndices(bannerAds, context)
    : [];

  const segments = splitEditorialHtmlForAds(html, {
    hasMiddleAd: hasMiddleTargetedOrInArticle,
    paragraphIndices,
  });

  return (
    <>
      <AdSlot
        slot="before-content"
        bannerAds={bannerAds}
        adsEnabled={adsEnabled}
        targetType={targetType}
        targetId={targetId}
        className="mb-5"
      />

      {segments.map((seg, idx) => (
        <React.Fragment key={`seg-${idx}`}>
          {seg.html && (
            <div
              className="bb-prose"
              {...alignmentAttrs}
              dangerouslySetInnerHTML={{ __html: seg.html }}
            />
          )}

          {typeof seg.afterParagraph === 'number' && (
            <AdSlot
              slot="between-paragraphs"
              paragraphIndex={seg.afterParagraph}
              bannerAds={bannerAds}
              adsEnabled={adsEnabled}
              targetType={targetType}
              targetId={targetId}
              className="my-5"
            />
          )}

          {seg.isMiddleMarker && (
            <>
              {targetType === 'post' && (
                <AdSlot
                  slot="in-article"
                  adCode={inArticleAdCode}
                  bannerAds={bannerAds}
                  adsEnabled={adsEnabled}
                  targetType={targetType}
                  targetId={targetId}
                  className="my-5"
                />
              )}
              <AdSlot
                slot="middle-content"
                bannerAds={bannerAds}
                adsEnabled={adsEnabled}
                targetType={targetType}
                targetId={targetId}
                className="my-5"
              />
            </>
          )}
        </React.Fragment>
      ))}

      <AdSlot
        slot="after-content"
        bannerAds={bannerAds}
        adsEnabled={adsEnabled}
        targetType={targetType}
        targetId={targetId}
        className="mt-5"
      />
    </>
  );
}
