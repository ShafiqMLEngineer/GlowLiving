'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { validateAndProcessAdCode } from '@/lib/adSanitizer';
import { filterBannerAdsForSlot, normalizeAdParagraphIndex } from '@/lib/adTargeting';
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
  targetType?: 'post' | 'page';
  targetId?: string;
  paragraphIndex?: number;
}

const SLOT_DIMENSIONS: Record<AdPlacement, { label: string; minHeight: number }> = {
  header: { label: 'Header Leaderboard Slot (728×90)', minHeight: 90 },
  homepage: { label: 'Homepage Mid-Feed Banner (728×90)', minHeight: 90 },
  'between-posts': { label: 'Between Posts Banner (728×90)', minHeight: 90 },
  'in-article': { label: 'In-Article Ad Slot (Responsive)', minHeight: 100 },
  'before-content': { label: 'Before Content Ad Slot (Responsive)', minHeight: 90 },
  'middle-content': { label: 'Middle of Content Ad Slot (Responsive)', minHeight: 100 },
  'between-paragraphs': { label: 'Between Paragraphs Ad Slot (Responsive)', minHeight: 90 },
  'after-content': { label: 'After Content Ad Slot (Responsive)', minHeight: 90 },
  sidebar: { label: 'Sidebar Ad Slot (300×250)', minHeight: 250 },
  footer: { label: 'Footer Banner Slot (728×90)', minHeight: 90 },
};

function buildSandboxedDocument(snippet: string, unitId: string): string {
  // Normalize protocol-relative external src="//..." to https:// so ad scripts work cleanly on both HTTP dev and HTTPS prod
  const normalizedSnippet = snippet.replace(
    /(<(?:script|iframe|img)\b[^>]*\bsrc\s*=\s*["']?)\/\//gi,
    '$1https://'
  );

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
    background: transparent;
    font-family: system-ui, -apple-system, sans-serif;
    overflow: hidden;
  }
  #ad-root {
    width: 100%;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    overflow: hidden;
  }
  #ad-scale {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    transform-origin: top left;
  }
  #ad-scale img {
    max-width: 100%;
    height: auto;
    display: block;
  }
</style>
</head>
<body>
<div id="ad-root"><div id="ad-scale">${normalizedSnippet}</div></div>
<script>
(function () {
  var UNIT_ID = ${JSON.stringify(unitId)};
  var root = document.getElementById('ad-root');
  var scaleEl = document.getElementById('ad-scale');
  var lastKey = '';

  function measure() {
    if (!root || !scaleEl) return;

    root.style.height = '';
    root.style.justifyContent = 'center';
    scaleEl.style.transform = '';
    scaleEl.style.width = '100%';

    var naturalW = 0;
    var naturalH = 0;
    var hasVisible = false;

    var nodes = scaleEl.querySelectorAll('*');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'META' || tag === 'LINK') continue;

      var rect = el.getBoundingClientRect();
      var attrW = parseInt(el.getAttribute('width') || '0', 10) || 0;
      var attrH = parseInt(el.getAttribute('height') || '0', 10) || 0;
      var isEmbed =
        tag === 'IFRAME' ||
        tag === 'IMG' ||
        tag === 'INS' ||
        tag === 'CANVAS' ||
        tag === 'SVG' ||
        tag === 'VIDEO';

      var w = isEmbed ? Math.max(rect.width || 0, attrW) : Math.max(rect.width || 0, el.scrollWidth || 0, attrW);
      var h = isEmbed ? Math.max(rect.height || 0, attrH) : Math.max(rect.height || 0, el.scrollHeight || 0, attrH);

      if (w > naturalW && (isEmbed || el.scrollWidth > root.clientWidth)) {
        naturalW = w;
      }
      if (h > naturalH) {
        naturalH = h;
      }

      if (isEmbed && w > 4 && h > 4) {
        hasVisible = true;
      } else if ((el.textContent || '').trim().length > 0 && rect.height > 8 && rect.width > 8) {
        hasVisible = true;
      }
    }

    var boxRect = scaleEl.getBoundingClientRect();
    naturalH = Math.max(naturalH, boxRect.height || 0, scaleEl.scrollHeight || 0);

    var availW = root.clientWidth || document.documentElement.clientWidth || window.innerWidth || 0;
    var finalH = naturalH;

    if (naturalW > availW && availW > 0 && naturalW > 0) {
      var ratio = availW / naturalW;
      scaleEl.style.width = naturalW + 'px';
      scaleEl.style.transform = 'scale(' + ratio + ')';
      root.style.justifyContent = 'flex-start';
      finalH = Math.ceil(naturalH * ratio);
      root.style.height = finalH + 'px';
    }

    var roundedH = hasVisible ? Math.max(1, Math.ceil(finalH)) : 0;
    var key = (hasVisible ? '1' : '0') + ':' + roundedH;
    if (key !== lastKey) {
      lastKey = key;
      try {
        window.parent.postMessage(
          { type: 'glow-ad-resize', unitId: UNIT_ID, height: roundedH, hasContent: hasVisible },
          '*'
        );
      } catch (e) {}
    }
  }

  if (typeof ResizeObserver !== 'undefined') {
    try {
      var ro = new ResizeObserver(measure);
      ro.observe(scaleEl);
    } catch (e) {}
  }
  if (typeof MutationObserver !== 'undefined') {
    try {
      var mo = new MutationObserver(function () {
        setTimeout(measure, 60);
        setTimeout(measure, 350);
      });
      mo.observe(scaleEl, { childList: true, subtree: true, attributes: true });
    } catch (e) {}
  }

  window.addEventListener('message', function (ev) {
    if (ev && ev.data === 'glow-ad-measure') {
      lastKey = '';
      measure();
    }
  });

  window.addEventListener('resize', measure);
  window.addEventListener('load', function () {
    measure();
    setTimeout(measure, 300);
    setTimeout(measure, 1000);
    setTimeout(measure, 2400);
  });

  setTimeout(measure, 50);
  setTimeout(measure, 300);
  setTimeout(measure, 1000);
})();
</script>
</body>
</html>`;
}

function RenderedAdUnit({
  unitKey,
  code,
  placement,
  title,
  showErrorToAdmin = false,
  onEmpty,
}: {
  unitKey: string;
  code: string;
  placement: AdPlacement;
  title: string;
  showErrorToAdmin?: boolean;
  onEmpty?: (unitKey: string) => void;
}) {
  const unitId = useId();
  const result = useMemo(() => validateAndProcessAdCode(code), [code]);
  const dims = SLOT_DIMENSIONS[placement] || SLOT_DIMENSIONS.header;

  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const [hasVisibleAd, setHasVisibleAd] = useState(false);
  const [collapsedEmpty, setCollapsedEmpty] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const hasVisibleRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const srcDoc = useMemo(() => {
    if (!result.valid || result.mode !== 'sandboxed') return '';
    return buildSandboxedDocument(result.sanitizedHtml, unitId);
  }, [result, unitId]);

  useEffect(() => {
    setMeasuredHeight(null);
    setHasVisibleAd(false);
    setCollapsedEmpty(false);
    hasVisibleRef.current = false;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [code, unitId]);

  const scheduleCollapseIfEmpty = useCallback(() => {
    if (showErrorToAdmin || hasVisibleRef.current) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (!hasVisibleRef.current) {
        setCollapsedEmpty(true);
        onEmpty?.(unitKey);
      }
    }, 5500);
  }, [showErrorToAdmin, onEmpty, unitKey]);

  useEffect(() => {
    if (!result.valid || result.mode !== 'sandboxed') return;

    const handleMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; unitId?: string; height?: number; hasContent?: boolean }
        | null
        | undefined;
      if (!data || data.type !== 'glow-ad-resize' || data.unitId !== unitId) return;

      if (data.hasContent && typeof data.height === 'number' && data.height > 0) {
        hasVisibleRef.current = true;
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        setHasVisibleAd(true);
        setCollapsedEmpty(false);
        setMeasuredHeight(data.height);
      }
    };

    window.addEventListener('message', handleMessage);

    // Re-sync in case the SSR srcDoc iframe already loaded before React hydrated
    const pingIframe = () => {
      try {
        iframeRef.current?.contentWindow?.postMessage('glow-ad-measure', '*');
      } catch {
        // Ignore cross-origin edge cases
      }
    };
    pingIframe();
    const tPing = setTimeout(pingIframe, 200);
    scheduleCollapseIfEmpty();

    return () => {
      clearTimeout(tPing);
      window.removeEventListener('message', handleMessage);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [result.valid, result.mode, unitId, scheduleCollapseIfEmpty]);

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

  if (collapsedEmpty && !showErrorToAdmin) {
    return null;
  }

  if (result.mode === 'sandboxed') {
    const heightPx = measuredHeight ?? dims.minHeight;
    return (
      <div className="w-full flex justify-center overflow-hidden rounded-xl">
        <iframe
          ref={iframeRef}
          title={title}
          srcDoc={srcDoc}
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-forms"
          referrerPolicy="no-referrer-when-downgrade"
          scrolling="no"
          onLoad={() => {
            try {
              iframeRef.current?.contentWindow?.postMessage('glow-ad-measure', '*');
            } catch {
              // Ignore
            }
            scheduleCollapseIfEmpty();
          }}
          className="w-full border-0 overflow-hidden rounded-xl block"
          style={{
            height: `${heightPx}px`,
            minHeight: hasVisibleAd || showErrorToAdmin ? `${heightPx}px` : undefined,
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="w-full flex justify-center items-center overflow-hidden rounded-xl [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-xl [&_a]:inline-block [&_a]:max-w-full"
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
  targetType,
  targetId,
  paragraphIndex,
}: AdSlotProps) {
  const [emptyKeys, setEmptyKeys] = useState<Record<string, boolean>>({});

  const activeUnits = useMemo(() => {
    const matched = filterBannerAdsForSlot(bannerAds, slot, { targetType, targetId });
    return matched.filter((ad) => {
      if (slot === 'between-paragraphs' && typeof paragraphIndex === 'number') {
        if (normalizeAdParagraphIndex(ad.paragraphIndex) !== paragraphIndex) {
          return false;
        }
      }
      if (isPreview) return true;
      return validateAndProcessAdCode(ad.code).valid;
    });
  }, [bannerAds, slot, targetType, targetId, paragraphIndex, isPreview]);

  const fallbackCode = (adCode || '').trim();
  const hasValidFallback =
    fallbackCode.length > 0 && (isPreview || validateAndProcessAdCode(fallbackCode).valid);
  const hasContent = activeUnits.length > 0 || hasValidFallback;
  const dims = SLOT_DIMENSIONS[slot] || SLOT_DIMENSIONS.header;

  useEffect(() => {
    setEmptyKeys({});
  }, [slot, fallbackCode, activeUnits.length]);

  const handleUnitEmpty = useCallback((key: string) => {
    setEmptyKeys((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  if (!adsEnabled) {
    return null;
  }

  // Never render empty ad banner boxes on the public frontend; only show when ad code is configured
  if (!hasContent && !isPreview) {
    return null;
  }

  // If all configured units collapsed empty (e.g. blocked or no-fill), hide the outer container cleanly
  if (!isPreview) {
    if (activeUnits.length > 0) {
      const allCollapsed = activeUnits.every((u) => Boolean(emptyKeys[u.id]));
      if (allCollapsed) return null;
    } else if (hasValidFallback && emptyKeys['fallback']) {
      return null;
    }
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
              unitKey={unit.id}
              code={unit.code}
              placement={slot}
              title={unit.name || `${slot} advertisement`}
              showErrorToAdmin={isPreview}
              onEmpty={handleUnitEmpty}
            />
          ))}
        </div>
      ) : hasValidFallback ? (
        <RenderedAdUnit
          unitKey="fallback"
          code={fallbackCode}
          placement={slot}
          title={`${slot} advertisement`}
          showErrorToAdmin={isPreview}
          onEmpty={handleUnitEmpty}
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
