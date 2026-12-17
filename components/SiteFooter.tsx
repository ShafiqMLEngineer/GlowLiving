import React from 'react';
import Link from 'next/link';
import AdSlot from '@/components/AdSlot';
import { getOptimizedCloudinaryUrl } from '@/lib/cloudinaryUrl';
import { getPageHref, isExternalNavUrl, sanitizeNavHref } from '@/lib/navUtils';
import { BannerAdItem, PageItem, PostItem, SiteSettings } from '@/types/blog';

interface SiteFooterProps {
  settings: SiteSettings;
  posts: PostItem[];
  pages: PageItem[];
  bannerAds?: BannerAdItem[];
}

export default function SiteFooter({
  settings,
  posts,
  pages,
  bannerAds,
}: SiteFooterProps) {
  const sections = settings.layout?.sections;
  const showFooter = sections?.footer ?? true;
  const adsEnabled = sections?.adsEnabled ?? true;

  if (!showFooter) {
    return null;
  }

  const igSlug = settings.instagramHandle.replace(/^@/, '') || 'glowlivingdecor';
  const publishedPosts = posts.filter((p) => p.status !== 'draft');
  const igGallery = publishedPosts.slice(0, 3).map((p) => ({ src: p.imageUrl, alt: p.title }));
  const footerPages = pages.filter((p) => p.showInFooter);
  const customFooterLinks = (settings.footerLinks || []).filter((l) => l.enabled);

  return (
    <footer
      style={{ backgroundColor: settings.surfaceWhite }}
      className="border-t border-[#2B2B2B]/10 mt-6"
    >
      {/* Footer Ad Slot */}
      <AdSlot
        slot="footer"
        adCode={settings.adCodes.footer}
        bannerAds={bannerAds}
        adsEnabled={adsEnabled}
        className="max-w-[1200px] mx-auto px-5 pt-6"
      />

      <div className="max-w-[1200px] mx-auto px-5 py-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-8">
          <div>
            <div className="flex items-center gap-3 mb-2.5">
              {settings.logoUrl ? (
                <img
                  src={getOptimizedCloudinaryUrl(settings.logoUrl, { width: 280 })}
                  alt={settings.siteTitle}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  style={{
                    height: `${Math.min(settings.logoSize ?? 56, 68)}px`,
                    width: 'auto',
                  }}
                  className="object-contain shrink-0"
                />
              ) : null}
              <h4 className="font-display text-lg font-semibold">
                {settings.siteTitle}
              </h4>
            </div>
            <p className="text-xs text-[#6B6266] leading-relaxed mb-3">
              {settings.tagline}
            </p>
            <p className="text-xs text-[#6B6266]">{settings.contactEmail}</p>
          </div>

          <div>
            <h4 className="font-display text-lg font-semibold mb-2">Quick Links</h4>
            <ul className="space-y-1.5 text-xs text-[#6B6266]">
              {footerPages.map((pg) => (
                <li key={pg.id}>
                  <Link
                    href={getPageHref(pg.slug)}
                    className="hover:text-[#8A9A8B] hover:underline transition-colors"
                  >
                    {pg.title}
                  </Link>
                </li>
              ))}
              {customFooterLinks.map((lnk) => {
                const href = sanitizeNavHref(lnk.url);
                const external = lnk.openInNewTab || isExternalNavUrl(href);
                return (
                  <li key={lnk.id}>
                    {external ? (
                      <a
                        href={href}
                        target={lnk.openInNewTab ? '_blank' : undefined}
                        rel={lnk.openInNewTab ? 'noopener noreferrer' : undefined}
                        className="hover:text-[#8A9A8B] hover:underline transition-colors"
                      >
                        {lnk.label}
                      </a>
                    ) : (
                      <Link
                        href={href}
                        className="hover:text-[#8A9A8B] hover:underline transition-colors"
                      >
                        {lnk.label}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <div>
            <h4 className="font-display text-lg font-semibold mb-2">Instagram</h4>
            <div className="grid grid-cols-3 gap-2">
              {igGallery.map((item, idx) => (
                <a
                  key={idx}
                  href={`https://instagram.com/${igSlug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="aspect-square rounded-lg overflow-hidden block hover:opacity-90 transition-opacity"
                >
                  <img
                    src={getOptimizedCloudinaryUrl(item.src, { width: 240 })}
                    alt={item.alt}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </a>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-5 border-t border-[#2B2B2B]/10 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B6266]">
          <span>
            {settings.footerCopyright || `© 2026 ${settings.siteTitle}. All rights reserved.`}
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <a href="/sitemap.xml" className="hover:underline">
              Sitemap
            </a>
            <a href="/rss.xml" className="hover:underline">
              RSS Feed
            </a>
            <Link href="/privacy-policy" className="hover:underline">
              Privacy Policy
            </Link>
            <Link href="/disclaimer" className="hover:underline">
              Disclaimer
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
