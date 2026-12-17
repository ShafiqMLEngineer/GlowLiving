'use client';

import React from 'react';
import Link from 'next/link';
import AdSlot from '@/components/AdSlot';
import NewsletterBox from '@/components/NewsletterBox';
import { getOptimizedCloudinaryUrl } from '@/lib/cloudinaryUrl';
import { BannerAdItem, CategoryItem, PostItem, SiteSettings } from '@/types/blog';

interface SidebarProps {
  settings: SiteSettings;
  categories: (CategoryItem & { count: number })[];
  popularPosts: PostItem[];
  galleryImages: string[];
  bannerAds?: BannerAdItem[];
  targetType?: 'post' | 'page';
  targetId?: string;
  entityAdsEnabled?: boolean;
}

export default function Sidebar({
  settings,
  categories,
  popularPosts,
  galleryImages,
  bannerAds,
  targetType,
  targetId,
  entityAdsEnabled = true,
}: SidebarProps) {
  const igSlug = settings.instagramHandle.replace(/^@/, '') || 'glowlivingdecor';

  const layout = settings.layout;
  const sections = layout?.sections;
  if (sections?.sidebar === false) {
    return null;
  }

  const showAuthor = sections?.sidebarAuthor ?? true;
  const showCategories = sections?.sidebarCategories ?? true;
  const showPopular = sections?.sidebarPopular ?? true;
  const showInstagram = sections?.sidebarInstagram ?? true;
  const showNewsletter = sections?.sidebarNewsletter ?? true;
  const adsEnabled = sections?.adsEnabled ?? true;

  const publishedPopular = popularPosts.filter((p) => p.status !== 'draft');

  return (
    <aside className="space-y-6 min-w-0">
      {/* About Me Widget */}
      {showAuthor && (
        <div
          style={{ backgroundColor: settings.surfaceWhite }}
          className="rounded-xl p-6 text-center shadow-[0_8px_22px_rgba(43,43,43,0.05)]"
        >
          <img
            src={getOptimizedCloudinaryUrl(
              settings.authorAvatar || '/images/bloom_author_portrait_1797197932818.jpg',
              { width: 200 }
            )}
            alt={settings.authorName}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-24 h-24 rounded-full object-cover mx-auto mb-3"
          />
          <h3 className="font-display text-lg font-semibold mb-1">{settings.authorName}</h3>
          <div className="text-[11px] text-[#8A9A8B] font-medium mb-2">
            {settings.authorRole}
          </div>
          <p className="text-xs text-[#6B6266] leading-relaxed">{settings.authorBio}</p>
        </div>
      )}

      {/* Categories List (with Counts) */}
      {showCategories && (
        <div
          style={{ backgroundColor: settings.surfaceWhite }}
          className="rounded-xl p-6 shadow-[0_8px_22px_rgba(43,43,43,0.05)]"
        >
          <h3 className="font-display text-lg font-semibold mb-3">
            {layout?.sidebarCategoriesTitle || 'Categories'}
          </h3>
          <ul className="divide-y divide-[#2B2B2B]/10 text-xs">
            {categories.map((cat) => (
              <li key={cat.id}>
                <Link
                  href={`/category/${cat.slug}`}
                  className="w-full py-2.5 flex items-center justify-between hover:text-[#8A9A8B] transition-colors"
                >
                  <span>{cat.name}</span>
                  <span className="tabular-nums text-[#6B6266]">({cat.count})</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Popular Posts Widget */}
      {showPopular && (
        <div
          style={{ backgroundColor: settings.surfaceWhite }}
          className="rounded-xl p-6 shadow-[0_8px_22px_rgba(43,43,43,0.05)]"
        >
          <h3 className="font-display text-lg font-semibold mb-4">
            {layout?.sidebarPopularTitle || 'Popular Posts'}
          </h3>
          <div className="space-y-3.5">
            {publishedPopular.slice(0, 4).map((post) => (
              <Link
                key={post.id}
                href={`/post/${post.slug}`}
                className="flex items-center gap-3 text-left group"
              >
                <img
                  src={getOptimizedCloudinaryUrl(post.imageUrl, { width: 140 })}
                  alt={post.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-xl object-cover shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-[11px] text-[#8A9A8B]">{post.category}</div>
                  <div className="text-xs font-medium leading-snug line-clamp-2 group-hover:underline">
                    {post.title}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Instagram Gallery Widget */}
      {showInstagram && (
        <div
          style={{ backgroundColor: settings.surfaceWhite }}
          className="rounded-xl p-6 shadow-[0_8px_22px_rgba(43,43,43,0.05)]"
        >
          <h3 className="font-display text-lg font-semibold mb-3">Instagram</h3>
          <div className="grid grid-cols-3 gap-2">
            {galleryImages.slice(0, 6).map((src, i) => (
              <a
                key={i}
                href={`https://instagram.com/${igSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="aspect-square rounded-lg overflow-hidden block hover:opacity-90 transition-opacity"
              >
                <img
                  src={getOptimizedCloudinaryUrl(src, { width: 240 })}
                  alt="Instagram gallery preview"
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </a>
            ))}
          </div>
          <div className="mt-2.5 text-center text-[11px] text-[#6B6266]">
            {settings.instagramHandle}
          </div>
        </div>
      )}

      {/* Newsletter Subscription Box */}
      {showNewsletter && (
        <NewsletterBox
          title={layout?.newsletterTitle}
          subtitle={layout?.newsletterSubtitle}
          surfaceWhite={settings.surfaceWhite}
          blushBg={settings.blushBg}
          charcoalInk={settings.charcoalInk}
        />
      )}

      {/* Sidebar Ad Slot */}
      <AdSlot
        slot="sidebar"
        adCode={settings.adCodes.sidebar}
        bannerAds={bannerAds}
        adsEnabled={adsEnabled && entityAdsEnabled}
        targetType={targetType}
        targetId={targetId}
      />
    </aside>
  );
}
