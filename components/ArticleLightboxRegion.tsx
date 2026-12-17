'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Loader2, X } from 'lucide-react';
import { downloadWatermarkedImage } from '@/lib/imageDownload';
import { getOriginalImageUrl } from '@/lib/imageProxyPolicy';

interface LightboxItem {
  src: string;
  originalSrc: string;
  alt: string;
  caption: string;
}

interface ArticleLightboxRegionProps {
  postTitle?: string;
  children: React.ReactNode;
}

const IMAGE_EXT_REGEX = /\.(?:jpe?g|png|webp|gif|avif)(?:\?.*|#.*)?$/i;

function isEligibleLightboxImage(img: HTMLImageElement): boolean {
  if (!img || img.tagName !== 'IMG') return false;
  if (img.closest('[data-ad-slot]')) return false;
  if (img.closest('[data-no-lightbox="true"]')) return false;

  const parentAnchor = img.closest('a[href]') as HTMLAnchorElement | null;
  if (parentAnchor) {
    const href = (parentAnchor.getAttribute('href') || '').trim();
    if (!IMAGE_EXT_REGEX.test(href)) {
      return false;
    }
  }

  const src = (img.getAttribute('src') || img.src || '').trim();
  if (!src) return false;
  return true;
}

function collectLightboxImages(container: HTMLElement): { el: HTMLImageElement; item: LightboxItem }[] {
  const nodes = Array.from(
    container.querySelectorAll<HTMLImageElement>('[data-lightbox-image="true"], .bb-prose img')
  );
  const seen = new Set<HTMLImageElement>();
  const results: { el: HTMLImageElement; item: LightboxItem }[] = [];

  for (const img of nodes) {
    if (seen.has(img)) continue;
    seen.add(img);
    if (!isEligibleLightboxImage(img)) continue;

    const rawSrc = (img.getAttribute('src') || img.src || '').trim();
    const dataOriginal = img.getAttribute('data-original-src');
    const originalSrc = getOriginalImageUrl(rawSrc, dataOriginal) || rawSrc;
    const figure = img.closest('figure');
    const caption = figure?.querySelector('figcaption')?.textContent?.trim() || '';
    const alt = (img.getAttribute('alt') || '').trim();

    results.push({
      el: img,
      item: {
        src: rawSrc,
        originalSrc,
        alt,
        caption,
      },
    });
  }

  return results;
}

export default function ArticleLightboxRegion({
  postTitle,
  children,
}: ArticleLightboxRegionProps) {
  const regionRef = useRef<HTMLDivElement | null>(null);
  const [items, setItems] = useState<LightboxItem[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloadDoneName, setDownloadDoneName] = useState<string | null>(null);

  const isOpen = activeIndex !== null && items[activeIndex] !== undefined;
  const activeItem = isOpen ? items[activeIndex!] : null;

  const close = useCallback(() => {
    setActiveIndex(null);
    setDownloadError(null);
    setDownloadDoneName(null);
    setDownloading(false);
  }, []);

  const goPrev = useCallback(() => {
    setActiveIndex((prev) => {
      if (prev === null || items.length <= 1) return prev;
      return (prev - 1 + items.length) % items.length;
    });
    setDownloadError(null);
    setDownloadDoneName(null);
  }, [items.length]);

  const goNext = useCallback(() => {
    setActiveIndex((prev) => {
      if (prev === null || items.length <= 1) return prev;
      return (prev + 1) % items.length;
    });
    setDownloadError(null);
    setDownloadDoneName(null);
  }, [items.length]);

  const openForImage = useCallback((img: HTMLImageElement) => {
    if (!regionRef.current || !isEligibleLightboxImage(img)) return;
    const collected = collectLightboxImages(regionRef.current);
    const idx = collected.findIndex((entry) => entry.el === img);
    if (idx < 0) return;
    setItems(collected.map((entry) => entry.item));
    setImageLoaded(false);
    setDownloadError(null);
    setDownloadDoneName(null);
    setActiveIndex(idx);
  }, []);

  // Lock background scroll while lightbox is open (suppress scrollbar-gutter gap on right edge)
  useEffect(() => {
    if (!isOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevGutter = document.documentElement.style.scrollbarGutter;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.style.scrollbarGutter = 'auto';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.documentElement.style.scrollbarGutter = prevGutter;
    };
  }, [isOpen]);

  // Reset image loaded state when navigating between photos
  useEffect(() => {
    if (activeItem) {
      setImageLoaded(false);
    }
  }, [activeItem?.originalSrc]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard navigation: Escape, ArrowLeft, ArrowRight
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, close, goPrev, goNext]);

  const handleRegionClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target || target.tagName !== 'IMG') return;
    const img = target as HTMLImageElement;
    if (!img.matches('[data-lightbox-image="true"]') && !img.closest('.bb-prose')) {
      return;
    }
    if (!isEligibleLightboxImage(img)) return;

    const parentAnchor = img.closest('a[href]');
    if (parentAnchor) {
      e.preventDefault();
    }
    openForImage(img);
  };

  const handleRegionKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target as HTMLElement | null;
    if (target && target.tagName === 'IMG' && target.getAttribute('data-lightbox-image') === 'true') {
      e.preventDefault();
      openForImage(target as HTMLImageElement);
    }
  };

  const handleDownload = async () => {
    if (!activeItem || downloading || activeIndex === null) return;
    setDownloading(true);
    setDownloadError(null);
    setDownloadDoneName(null);
    try {
      const filename = await downloadWatermarkedImage({
        src: activeItem.src,
        originalSrc: activeItem.originalSrc,
        caption: activeItem.caption,
        alt: activeItem.alt,
        postTitle,
        index: activeIndex,
      });
      setDownloadDoneName(filename);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Could not download this image.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      ref={regionRef}
      data-lightbox-region="true"
      onClick={handleRegionClick}
      onKeyDown={handleRegionKeyDown}
      className="min-w-0"
    >
      {children}

      {isOpen && activeItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image viewer"
          data-testid="image-lightbox-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
          className="fixed inset-0 z-[100] bg-black/92 backdrop-blur-sm flex flex-col justify-between p-3 sm:p-6 select-none"
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-3 text-white z-10">
            <div className="text-xs sm:text-sm font-medium text-white/85 tabular-nums">
              {items.length > 1 ? `${activeIndex! + 1} / ${items.length}` : '1 / 1'}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                aria-label="Download watermarked original image"
                className="min-h-[40px] px-3.5 py-2 rounded-lg bg-white text-[#2B2B2B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#FFF0F5] disabled:opacity-60 transition-colors"
              >
                {downloading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Preparing...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Download</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={close}
                aria-label="Close image viewer"
                className="w-10 h-10 rounded-lg bg-white/15 text-white hover:bg-white/25 inline-flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Center Image Stage */}
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) close();
            }}
            className="relative flex-1 flex items-center justify-center my-3 min-h-0"
          >
            {items.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                aria-label="Previous image"
                className="absolute left-0 sm:left-2 z-10 w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/20 inline-flex items-center justify-center cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            {!imageLoaded && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <Loader2 className="w-7 h-7 text-white/70 animate-spin" />
              </div>
            )}

            <img
              key={activeItem.originalSrc}
              src={activeItem.originalSrc}
              alt={activeItem.alt || postTitle || 'Article image'}
              referrerPolicy="no-referrer"
              onLoad={() => setImageLoaded(true)}
              onError={() => setImageLoaded(true)}
              className="max-w-[92vw] sm:max-w-[84vw] max-h-[76vh] w-auto h-auto object-contain rounded-lg shadow-2xl"
            />

            {items.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                aria-label="Next image"
                className="absolute right-0 sm:right-2 z-10 w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/20 inline-flex items-center justify-center cursor-pointer transition-colors"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>

          {/* Bottom Caption / Status Bar */}
          <div className="min-h-[28px] text-center text-xs text-white/85 px-4 space-y-1 z-10">
            {(activeItem.caption || activeItem.alt) && (
              <p className="max-w-2xl mx-auto leading-relaxed">
                {activeItem.caption || activeItem.alt}
              </p>
            )}
            {downloadError && (
              <p role="alert" className="text-rose-300 font-medium">
                {downloadError}
              </p>
            )}
            {downloadDoneName && !downloadError && (
              <p className="text-emerald-300 font-medium" data-testid="lightbox-download-done">
                Saved {downloadDoneName}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
