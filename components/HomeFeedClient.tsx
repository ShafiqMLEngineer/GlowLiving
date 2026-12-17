'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import AdSlot from '@/components/AdSlot';
import Sidebar from '@/components/Sidebar';
import { getOptimizedCloudinaryUrl } from '@/lib/cloudinaryUrl';
import {
  BannerAdItem,
  CategoryItem,
  HomepageSectionId,
  PostItem,
  SiteSettings,
} from '@/types/blog';

interface HomeFeedClientProps {
  settings: SiteSettings;
  categories: (CategoryItem & { count: number })[];
  posts: PostItem[];
  bannerAds?: BannerAdItem[];
}

export default function HomeFeedClient({
  settings,
  categories,
  posts,
  bannerAds,
}: HomeFeedClientProps) {
  const layout = settings.layout;
  const sections = layout?.sections;
  const adsEnabled = sections?.adsEnabled ?? true;
  const showSidebar = sections?.sidebar ?? true;
  const initialCount = layout?.postsPerPage ?? 4;

  const publishedPosts = posts.filter((p) => p.status !== 'draft');
  const sliderPosts = publishedPosts.filter((p) => p.featuredInSlider).slice(0, 3);
  const effectiveSlider = sliderPosts.length > 0 ? sliderPosts : publishedPosts.slice(0, 3);
  const trendingPosts = publishedPosts.filter((p) => p.trending).slice(0, 6);
  const effectiveTrending = trendingPosts.length > 0 ? trendingPosts : publishedPosts.slice(0, 6);

  const [slideIndex, setSlideIndex] = useState(0);
  const [visibleCount, setVisibleCount] = useState(initialCount);
  React.useEffect(() => {
    setVisibleCount(initialCount);
  }, [initialCount]);

  const galleryImages = publishedPosts.slice(0, 6).map((p) => p.imageUrl);

  const safeSlideIndex = effectiveSlider.length > 0 ? slideIndex % effectiveSlider.length : 0;

  const order: HomepageSectionId[] = (layout?.homepageOrder || [
    'homepageBanners',
    'heroSlider',
    'trendingPosts',
    'homepageAd',
    'latestPosts',
  ]).filter((id) => id !== 'homepageNewsletter');

  // Keep Featured Banners above the 70/30 grid when it is first in order (preserving editorial hero framing),
  // or render it inside the main column if the admin explicitly reordered it below other sections.
  const bannersAtTop = order[0] === 'homepageBanners' && (sections?.homepageBanners ?? true);

  const renderBanners = () => (
    <section className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
      {[settings.banner1, settings.banner2].map((banner, idx) => (
        <Link
          key={idx}
          href={banner.url || (idx === 0 ? '/category/home-decor' : '/category/beauty-care')}
          className="group relative rounded-xl overflow-hidden text-left shadow-[0_8px_22px_rgba(43,43,43,0.06)] min-h-[140px] block"
        >
          <img
            src={getOptimizedCloudinaryUrl(banner.imageUrl, { width: 720 })}
            alt={banner.title}
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-[145px] sm:h-[155px] object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex flex-col justify-end p-4 sm:p-5 text-white">
            <span className="text-[10px] tracking-wider uppercase text-[#FCE4EC] mb-0.5">
              {banner.eyebrow}
            </span>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-white mb-0.5 leading-tight">
              {banner.title}
            </h2>
            <p className="text-[11.5px] text-white/90 line-clamp-1">{banner.subtitle}</p>
          </div>
        </Link>
      ))}
    </section>
  );

  const renderMainSection = (id: HomepageSectionId) => {
    if (id === 'homepageBanners') {
      if (bannersAtTop || sections?.homepageBanners === false) return null;
      return <div key={id}>{renderBanners()}</div>;
    }

    if (id === 'heroSlider') {
      if (sections?.heroSlider === false || effectiveSlider.length === 0) return null;
      const current = effectiveSlider[safeSlideIndex];
      return (
        <section
          key={id}
          aria-label="Featured Articles Slider"
          style={{ backgroundColor: settings.surfaceWhite }}
          className="relative rounded-xl overflow-hidden shadow-[0_10px_28px_rgba(43,43,43,0.06)]"
        >
          <div className="relative">
            <img
              src={getOptimizedCloudinaryUrl(current.imageUrl, { width: 1200 })}
              alt={current.title}
              fetchPriority="high"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-[280px] sm:h-[390px] object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent flex flex-col justify-end p-5 pt-16 sm:p-8 lg:px-16 lg:py-8 text-white">
              <span
                style={{
                  backgroundColor: settings.blushBadgeBg,
                  color: settings.charcoalInk,
                }}
                className="self-start text-[11px] font-semibold px-2.5 py-1 rounded-md mb-2"
              >
                {current.category}
              </span>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white mb-3 max-w-xl">
                {current.title}
              </h1>
              <div className="flex flex-wrap items-center gap-4">
                <Link
                  href={`/post/${current.slug}`}
                  style={{ backgroundColor: settings.charcoalInk }}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-white hover:bg-[#8A9A8B] transition-colors"
                >
                  Read Article
                </Link>
                <span className="text-xs text-white/85">
                  {current.publishedAt} · {current.readTime}
                </span>
              </div>
            </div>

            {effectiveSlider.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous slide"
                  onClick={() =>
                    setSlideIndex(
                      (i) => (i - 1 + effectiveSlider.length) % effectiveSlider.length
                    )
                  }
                  className="absolute top-3 right-14 lg:right-auto lg:left-3 lg:top-1/2 lg:-translate-y-1/2 w-9 h-9 rounded-full bg-white/90 text-[#2B2B2B] flex items-center justify-center shadow cursor-pointer hover:bg-white"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next slide"
                  onClick={() => setSlideIndex((i) => (i + 1) % effectiveSlider.length)}
                  className="absolute top-3 right-3 lg:top-1/2 lg:-translate-y-1/2 w-9 h-9 rounded-full bg-white/90 text-[#2B2B2B] flex items-center justify-center shadow cursor-pointer hover:bg-white"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </section>
      );
    }

    if (id === 'trendingPosts') {
      if (sections?.trendingPosts === false || effectiveTrending.length === 0) return null;
      return (
        <section key={id}>
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="font-display text-2xl font-semibold">
              {layout?.trendingTitle || 'Trending Now'}
            </h2>
            <span className="text-xs text-[#6B6266]">
              {effectiveTrending.length} Curated Edits
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {effectiveTrending.map((post) => (
              <Link
                key={post.id}
                href={`/post/${post.slug}`}
                style={{ backgroundColor: settings.surfaceWhite }}
                className="group rounded-xl overflow-hidden text-left shadow-[0_8px_22px_rgba(43,43,43,0.05)] hover:-translate-y-0.5 transition-transform flex flex-col"
              >
                <div className="w-full h-[176px] overflow-hidden shrink-0 bg-[#FFF0F5]">
                  <img
                    src={getOptimizedCloudinaryUrl(post.imageUrl, { width: 480 })}
                    alt={post.title}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center block"
                  />
                </div>
                <div className="p-4 flex-1 flex flex-col min-w-0">
                  <span
                    style={{
                      backgroundColor: settings.blushBadgeBg,
                      color: settings.charcoalInk,
                    }}
                    className="self-start text-[11px] font-semibold px-2.5 py-0.5 rounded-md mb-2"
                  >
                    {post.category}
                  </span>
                  <h3 className="font-display text-[15.5px] font-semibold leading-snug mb-2 line-clamp-2 group-hover:text-[#5E6E5F] transition-colors">
                    {post.title}
                  </h3>
                  <div className="mt-auto text-[11px] text-[#6B6266]">
                    {post.publishedAt} · {post.readTime}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      );
    }

    if (id === 'homepageAd') {
      return (
        <AdSlot
          key={id}
          slot="homepage"
          bannerAds={bannerAds}
          adsEnabled={adsEnabled}
        />
      );
    }

    if (id === 'latestPosts') {
      if (sections?.latestPosts === false) return null;
      const sliced = publishedPosts.slice(0, visibleCount);
      return (
        <section key={id}>
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="font-display text-2xl font-semibold">
              {layout?.latestTitle || 'Latest Stories'}
            </h2>
            <span className="text-xs text-[#6B6266]">{publishedPosts.length} Posts</span>
          </div>

          {publishedPosts.length === 0 ? (
            <div
              style={{ backgroundColor: settings.surfaceWhite }}
              className="rounded-xl p-8 text-center shadow-[0_8px_22px_rgba(43,43,43,0.05)]"
            >
              <p className="text-sm text-[#6B6266]">
                No stories published yet. New articles are coming soon.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {sliced.map((post, idx) => (
                <React.Fragment key={post.id}>
                  <article
                    style={{ backgroundColor: settings.surfaceWhite }}
                    className="rounded-xl overflow-hidden shadow-[0_8px_22px_rgba(43,43,43,0.05)] grid grid-cols-1 sm:grid-cols-[260px_1fr] sm:h-[216px]"
                  >
                    <Link
                      href={`/post/${post.slug}`}
                      className="w-full h-[200px] sm:w-[260px] sm:h-[216px] overflow-hidden shrink-0 block bg-[#FFF0F5]"
                    >
                      <img
                        src={getOptimizedCloudinaryUrl(post.imageUrl, { width: 520 })}
                        alt={post.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-center block"
                      />
                    </Link>
                    <div className="p-5 sm:p-6 flex flex-col justify-center min-w-0">
                      <Link
                        href={`/category/${post.categorySlug}`}
                        style={{
                          backgroundColor: settings.blushBadgeBg,
                          color: settings.charcoalInk,
                        }}
                        className="self-start text-[11px] font-semibold px-2.5 py-0.5 rounded-md mb-2"
                      >
                        {post.category}
                      </Link>
                      <Link href={`/post/${post.slug}`}>
                        <h3 className="font-display text-xl font-semibold leading-snug line-clamp-2 mb-1.5 hover:text-[#5E6E5F] transition-colors">
                          {post.title}
                        </h3>
                      </Link>
                      <p className="text-xs sm:text-[13.5px] text-[#6B6266] leading-relaxed line-clamp-2 mb-2.5">
                        {post.excerpt}
                      </p>
                      <div className="text-xs text-[#6B6266] mt-auto">
                        {post.author} · {post.publishedAt} · {post.readTime}
                      </div>
                    </div>
                  </article>

                  {/* Between-Posts Advertisement Slot after 2nd post */}
                  {idx === 1 && (
                    <AdSlot
                      slot="between-posts"
                      bannerAds={bannerAds}
                      adsEnabled={adsEnabled}
                    />
                  )}
                </React.Fragment>
              ))}
            </div>
          )}

          {visibleCount < publishedPosts.length && (
            <div className="text-center pt-6">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + 4)}
                style={{ backgroundColor: settings.charcoalInk }}
                className="px-6 py-2.5 rounded-xl text-xs font-medium text-white hover:bg-[#8A9A8B] transition-colors cursor-pointer"
              >
                Load More Stories
              </button>
            </div>
          )}
        </section>
      );
    }

    return null;
  };

  return (
    <div style={{ backgroundColor: settings.blushBg, color: settings.charcoalInk }}>
      {/* Below Header: 2 Featured Category Banner Cards when positioned first */}
      {bannersAtTop && (
        <div className="max-w-[1200px] mx-auto px-5 pt-5 pb-1">{renderBanners()}</div>
      )}

      {/* Ad Slot 1: Header Leaderboard */}
      <AdSlot
        slot="header"
        adCode={settings.adCodes.header}
        bannerAds={bannerAds}
        adsEnabled={adsEnabled}
        className="max-w-[1200px] mx-auto px-5 pt-4"
      />

      {/* Main Content Wrapper: 70% Content, 30% Sidebar (or 100% if Sidebar hidden) */}
      <main
        className={`max-w-[1200px] mx-auto px-5 py-6 grid grid-cols-1 gap-8 items-start ${
          showSidebar ? 'lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]' : ''
        }`}
      >
        <div className="min-w-0 space-y-8">{order.map((id) => renderMainSection(id))}</div>

        {showSidebar && (
          <Sidebar
            settings={settings}
            categories={categories}
            popularPosts={publishedPosts}
            galleryImages={galleryImages}
            bannerAds={bannerAds}
          />
        )}
      </main>
    </div>
  );
}
