'use client';

import React, { useMemo } from 'react';
import { validateAndProcessAdCode } from '@/lib/adSanitizer';
import { AdPlacement, BannerAdItem } from '@/types/blog';

export function AdSlotProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

interface AdSlotProps {
  slot: AdPlacement;
  adCode?: string;
  bannerAds?: BannerAdItem[];
  adsEnabled?: boolean;
  isPreview?: boolean;
  className?: string;
}

const SLOT_DIMENSIONS: Record<AdPlacement, { label: string; minHeight: number }> = {
  header: { label: 'Header Leaderboard Slot (728×90)', minHeight: 90 },
  homepage: { label: 'Homepage Mid-Feed Banner (728×90)', minHeight: 90 },
  'between-posts': { label: 'Between Posts Banner (728×90)', minHeight: 90 },
  'in-article': { label: 'In-Article Ad Slot (Responsive)', minHeight: 100 },
  sidebar: { label: 'Sidebar Ad Slot (300×250)', minHeight: 250 },
  footer: { label: 'Footer Banner Slot (728×90)', minHeight: 90 },
};

function buildSandboxedDocument(snippet: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    min-height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    font-family: system-ui, -apple-system, sans-serif;
    overflow: hidden;
  }
  img, iframe, ins { max-width: 100%; }
</style>
</head>
<body>${snippet}</body>
</html>`;
}

function RenderedAdUnit({
  code,
  placement,
  title,
  showErrorToAdmin = false,
}: {
  code: string;
  placement: AdPlacement;
  title: string;
  showErrorToAdmin?: boolean;
}) {
  const result = useMemo(() => validateAndProcessAdCode(code), [code]);
  const dims = SLOT_DIMENSIONS[placement] || SLOT_DIMENSIONS.header;

  if (!result.valid) {
    if (showErrorToAdmin) {
      return (
        <div className="w-full rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <strong>Ad Render Error:</strong> {result.error}
        </div>
      );
    }
    return null;
  }

  if (result.mode === 'sandboxed') {
    const srcDoc = buildSandboxedDocument(result.sanitizedHtml);
    return (
      <div className="w-full flex justify-center overflow-hidden rounded-xl">
        <iframe
          title={title}
          srcDoc={srcDoc}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          loading="lazy"
          className="w-full border-0 overflow-hidden rounded-xl"
          style={{ minHeight: `${dims.minHeight}px` }}
        />
      </div>
    );
  }

  return (
    <div
      className="w-full flex justify-center items-center overflow-hidden rounded-xl [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-xl [&_a]:inline-block"
      dangerouslySetInnerHTML={{ __html: result.sanitizedHtml }}
    />
  );
}

export default function AdSlot({
  slot = 'header',
  adCode = '',
  bannerAds,
  adsEnabled = true,
  isPreview = false,
  className = '',
}: AdSlotProps) {
  if (!adsEnabled) {
    return null;
  }

  const activeUnits = (bannerAds || []).filter((ad) => {
    if (!ad.enabled || ad.placement !== slot || !ad.code.trim()) return false;
    if (isPreview) return true;
    return validateAndProcessAdCode(ad.code).valid;
  });

  const fallbackCode = (adCode || '').trim();
  const hasValidFallback =
    fallbackCode.length > 0 && (isPreview || validateAndProcessAdCode(fallbackCode).valid);
  const hasContent = activeUnits.length > 0 || hasValidFallback;
  const dims = SLOT_DIMENSIONS[slot] || SLOT_DIMENSIONS.header;

  // Never render empty ad banner boxes on the public frontend; only show when ad code is configured
  if (!hasContent && !isPreview) {
    return null;
  }

  return (
    <aside
      aria-label={`Advertisement ${slot}`}
      data-ad-slot={slot}
      className={`max-w-full overflow-hidden ${className}`}
    >
      {activeUnits.length > 0 ? (
        <div className="space-y-3">
          {activeUnits.map((unit) => (
            <RenderedAdUnit
              key={unit.id}
              code={unit.code}
              placement={slot}
              title={unit.name || `${slot} advertisement`}
              showErrorToAdmin={isPreview}
            />
          ))}
        </div>
      ) : hasValidFallback ? (
        <RenderedAdUnit
          code={fallbackCode}
          placement={slot}
          title={`${slot} advertisement`}
          showErrorToAdmin={isPreview}
        />
      ) : slot === 'sidebar' ? (
        <div className="w-full rounded-xl bg-white p-5 shadow-[0_8px_22px_rgba(43,43,43,0.05)]">
          <div className="rounded-xl border border-dashed border-[#8A9A8B]/50 py-10 px-4 text-center text-xs text-[#6B6266]">
            {dims.label} — Configure in Admin &gt; Banner Ads
          </div>
        </div>
      ) : (
        <div
          className={`w-full rounded-xl border border-dashed border-[#8A9A8B]/50 ${
            slot === 'in-article' ? 'bg-[#FFF0F5]/60 my-5' : 'bg-white'
          } py-3.5 px-4 text-center text-xs text-[#6B6266]`}
        >
          {dims.label} — Configure in Admin &gt; Banner Ads
        </div>
      )}
    </aside>
  );
}
