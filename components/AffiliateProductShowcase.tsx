'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff } from 'lucide-react';
import {
  getDisplayTitleForAffiliateProduct,
  parseSafeProductImageUrl,
} from '@/lib/affiliateProducts';
import type { AffiliateProductItem } from '@/types/blog';

interface AffiliateProductShowcaseProps {
  products: AffiliateProductItem[];
  blushBg?: string;
  surfaceWhite?: string;
  charcoalInk?: string;
  sageAccent?: string;
  forceMobileLayout?: boolean;
}

function ProductMedia({
  imageUrl,
  alt,
  forceMobileLayout,
}: {
  imageUrl?: string;
  alt: string;
  forceMobileLayout?: boolean;
}) {
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [imageUrl]);

  const safeImageUrl = parseSafeProductImageUrl(imageUrl);
  const showImage = Boolean(safeImageUrl) && !imageError;

  return (
    <div className="relative aspect-square w-full overflow-hidden shrink-0 bg-white border-b border-[#2B2B2B]/8 flex items-center justify-center">
      {showImage ? (
        <img
          src={safeImageUrl}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImageError(true)}
          className="w-full h-full object-contain p-1.5 transition-transform duration-300 group-hover:scale-105"
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-1 px-1 text-center text-[#6B6266]">
          <ImageOff
            className={forceMobileLayout ? 'w-4 h-4 opacity-50' : 'w-4 h-4 sm:w-5 sm:h-5 opacity-50'}
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <span
            className={`leading-none opacity-75 ${
              forceMobileLayout ? 'text-[7px]' : 'text-[7px] sm:text-[9px]'
            }`}
          >
            No image
          </span>
        </div>
      )}
    </div>
  );
}

export default function AffiliateProductShowcase({
  products,
  surfaceWhite = '#FFFFFF',
  charcoalInk = '#2B2B2B',
  forceMobileLayout = false,
}: AffiliateProductShowcaseProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canScroll, setCanScroll] = useState(false);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(true);

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const overflows = maxScroll > 2;
    setCanScroll(overflows);
    setAtStart(el.scrollLeft <= 2);
    setAtEnd(el.scrollLeft >= maxScroll - 2);
  }, []);

  useEffect(() => {
    updateScrollState();
    const rafId =
      typeof window !== 'undefined' ? window.requestAnimationFrame(updateScrollState) : 0;
    const el = trackRef.current;
    if (!el) {
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }

    const handleScroll = () => updateScrollState();
    el.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', updateScrollState);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateScrollState);
      observer.observe(el);
    }

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) updateScrollState();
      });
    }

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', updateScrollState);
      observer?.disconnect();
    };
  }, [products.length, forceMobileLayout, updateScrollState]);

  const scrollTrack = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const distance = Math.max(160, Math.round(el.clientWidth * 0.8));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  if (!products || products.length === 0) {
    return null;
  }

  const cardWidthClass = forceMobileLayout
    ? 'flex-[0_0_calc((100%-18px)/4)]'
    : 'flex-[0_0_calc((100%-18px)/4)] sm:flex-[0_0_calc((100%-32px)/5)] lg:flex-[0_0_calc((100%-40px)/6)]';

  return (
    <section
      aria-label="Shop the Products Featured in This Article"
      data-testid="affiliate-product-showcase"
      className="mt-8 pt-6 border-t border-[#2B2B2B]/10 min-w-0"
    >
      <div className="flex items-center justify-between gap-3 mb-3.5">
        <h2
          style={{ color: charcoalInk }}
          className={`font-display font-semibold leading-snug ${
            forceMobileLayout ? 'text-base' : 'text-base sm:text-xl'
          }`}
        >
          Shop the Products Featured in This Article
        </h2>

        {canScroll && !forceMobileLayout && (
          <div className="hidden sm:inline-flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => scrollTrack(-1)}
              disabled={atStart}
              aria-label="Scroll products left"
              data-testid="affiliate-slider-prev"
              className="w-8 h-8 rounded-full border border-[#2B2B2B]/15 bg-white text-[#2B2B2B] inline-flex items-center justify-center transition-colors hover:border-[#8A9A8B] hover:bg-[#FFF0F5] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollTrack(1)}
              disabled={atEnd}
              aria-label="Scroll products right"
              data-testid="affiliate-slider-next"
              className="w-8 h-8 rounded-full border border-[#2B2B2B]/15 bg-white text-[#2B2B2B] inline-flex items-center justify-center transition-colors hover:border-[#8A9A8B] hover:bg-[#FFF0F5] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      <div
        ref={trackRef}
        data-testid="affiliate-slider-track"
        className={`flex overflow-x-auto scroll-smooth snap-x snap-mandatory touch-pan-x pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          forceMobileLayout ? 'gap-1.5' : 'gap-1.5 sm:gap-2'
        }`}
      >
        {products.map((product) => {
          const displayTitle = getDisplayTitleForAffiliateProduct(product);

          return (
            <article
              key={product.id}
              data-testid="affiliate-product-card"
              style={{ backgroundColor: surfaceWhite }}
              className={`group snap-start min-w-0 rounded-lg sm:rounded-xl border border-[#2B2B2B]/10 hover:border-[#8A9A8B]/70 shadow-[0_2px_8px_rgba(43,43,43,0.04)] hover:shadow-[0_6px_16px_rgba(43,43,43,0.09)] hover:-translate-y-0.5 transition-all duration-200 flex flex-col overflow-hidden ${cardWidthClass}`}
            >
              <a
                href={product.url}
                target="_blank"
                rel="noopener noreferrer nofollow sponsored"
                aria-label={`Shop ${displayTitle}`}
                className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8A9A8B]"
              >
                <ProductMedia
                  imageUrl={product.imageUrl}
                  alt={displayTitle}
                  forceMobileLayout={forceMobileLayout}
                />
              </a>

              <div
                className={`flex flex-col flex-1 min-w-0 ${
                  forceMobileLayout ? 'p-1.5' : 'p-1.5 sm:p-2'
                }`}
              >
                <p
                  title={displayTitle}
                  style={{ color: charcoalInk }}
                  className={`font-sans font-medium leading-tight mb-1.5 break-words ${
                    forceMobileLayout
                      ? 'text-[8.5px] line-clamp-2 min-h-[21px]'
                      : 'text-[8.5px] sm:text-[10.5px] line-clamp-2 sm:line-clamp-3 min-h-[21px] sm:min-h-[39px]'
                  }`}
                >
                  {displayTitle}
                </p>

                <a
                  href={product.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow sponsored"
                  data-testid="affiliate-product-cta"
                  className={`mt-auto w-full inline-flex items-center justify-center rounded-md bg-[#2B2B2B] hover:bg-[#5E6E5F] text-white font-medium transition-colors whitespace-nowrap ${
                    forceMobileLayout
                      ? 'text-[8px] py-1 px-0.5'
                      : 'text-[8px] sm:text-[10px] py-1 sm:py-1.5 px-0.5 sm:px-1.5'
                  }`}
                >
                  Shop Now
                </a>
              </div>
            </article>
          );
        })}
      </div>

      <p
        data-testid="affiliate-disclosure"
        className="mt-2.5 text-[10px] sm:text-[11px] leading-relaxed text-[#6B6266]"
      >
        Affiliate disclosure: As an Amazon Associate, we may earn a small commission from qualifying
        purchases made through links in this article, at no extra cost to you.
      </p>
    </section>
  );
}
